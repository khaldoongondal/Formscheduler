-- Only a verified initial payment through a server-issued checkout may bind a membership.
-- The event journal contains identifiers and outcomes, never buyer emails or complete payloads.
begin;
create table public.whop_memberships (
  environment text not null check (environment in ('sandbox', 'production')),
  membership_id text not null,
  seller_id text not null,
  variant_id text not null,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  account_ref text not null,
  configuration_id text not null,
  lease_token uuid,
  lease_until timestamptz,
  primary key (environment, membership_id),
  foreign key (environment, configuration_id) references public.whop_checkout_bindings(environment, configuration_id)
);

create table public.whop_webhook_events (
  environment text not null check (environment in ('sandbox', 'production')),
  event_id text not null,
  event_type text not null,
  seller_id text not null,
  variant_id text not null,
  membership_id text,
  payment_id text,
  account_ref text,
  outcome text not null,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (environment, event_id)
);
create index whop_event_pending on public.whop_webhook_events
  (environment, membership_id, next_attempt_at) where outcome = 'pending';

alter table public.whop_memberships enable row level security;
alter table public.whop_webhook_events enable row level security;
revoke all on public.whop_memberships, public.whop_webhook_events from public, anon, authenticated;
grant select, insert, update, delete on public.whop_memberships, public.whop_webhook_events to service_role;

-- Handling the signed initial payment and enqueuing reconciliation are one transaction.
-- A failed first payment may have no membership yet. It can only update its own bound checkout.
create function public.record_whop_event(
  p_environment text, p_seller_id text, p_variant_id text, p_event_id text, p_type text,
  p_ref text, p_membership text, p_payment text, p_configuration text, p_email text,
  p_initial boolean, p_ignored text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  binding public.whop_checkout_bindings%rowtype;
  known public.whop_memberships%rowtype;
  result text := coalesce(p_ignored, 'pending');
begin
  insert into public.whop_webhook_events
    (environment, event_id, event_type, seller_id, variant_id, membership_id, payment_id, account_ref, outcome)
  values (p_environment, p_event_id, p_type, p_seller_id, p_variant_id, p_membership, p_payment, p_ref, result)
  on conflict (environment, event_id) do nothing;
  if not found then return 'duplicate'; end if;
  if p_ignored is not null then return result; end if;

  if p_initial then
    -- The configuration is immutable once issued. All checkout/plan writers lock the tenant first.
    select * into binding from public.whop_checkout_bindings
      where environment = p_environment and configuration_id = p_configuration;
    if not found then
      result := 'unknown_checkout';
    else
      perform 1 from public.tenants where id = binding.tenant_id for update;
      if binding.seller_account_id is distinct from p_seller_id or binding.variant_id is distinct from p_variant_id then
        result := 'checkout_mismatch';
      elsif binding.account_ref is distinct from p_ref then
        result := 'reference_mismatch';
      elsif p_email is null or lower(binding.owner_email) is distinct from p_email or not exists (
        select 1 from public.tenant_members tm join auth.users u on u.id = tm.user_id
        where tm.tenant_id = binding.tenant_id and tm.user_id = binding.owner_user_id
          and tm.role = 'owner' and u.email_confirmed_at is not null and lower(u.email) = p_email
      ) then
        result := 'owner_mismatch';
      elsif p_type = 'payment.succeeded' then
        insert into public.whop_memberships
          (environment, membership_id, seller_id, variant_id, tenant_id, account_ref, configuration_id)
        values (p_environment, p_membership, p_seller_id, p_variant_id, binding.tenant_id, p_ref, p_configuration)
        on conflict (environment, membership_id) do nothing;
        select * into strict known from public.whop_memberships
          where environment = p_environment and membership_id = p_membership;
        if known.configuration_id <> p_configuration or known.tenant_id <> binding.tenant_id or
           known.seller_id <> p_seller_id or known.variant_id <> p_variant_id then
          result := 'membership_conflict';
        else
          update public.whop_checkout_bindings set payment_status = 'paid', payment_id = p_payment
            where environment = p_environment and configuration_id = p_configuration;
        end if;
      elsif p_type = 'payment.failed' then
        update public.whop_checkout_bindings set payment_status = 'failed', payment_id = p_payment
          where environment = p_environment and configuration_id = p_configuration
            and payment_status is distinct from 'paid';
      end if;
    end if;
  end if;
  if result = 'pending' and p_type = 'payment.failed' then result := 'payment_failed'; end if;
  if result <> 'pending' then
    update public.whop_webhook_events set outcome = result where environment = p_environment and event_id = p_event_id;
  end if;
  return result;
end;
$$;

-- Claim one member, not just one notice. A delayed worker can never write after another
-- worker takes its lease. Unbound notices wait for the correlated payment without guessing.
create function public.claim_whop_event(
  p_environment text, p_seller_id text, p_variant_id text, p_token uuid, p_membership text default null
) returns table (event_id text, event_type text, membership_id text, tenant_id uuid, account_ref text, receipt_ref text)
language plpgsql set search_path = '' as $$
declare
  job record;
begin
  select e.event_id, e.event_type, m.membership_id, m.tenant_id, m.account_ref, e.account_ref as receipt_ref into job
    from public.whop_webhook_events e join public.whop_memberships m
      on m.environment = e.environment and m.membership_id = e.membership_id
      and m.seller_id = e.seller_id and m.variant_id = e.variant_id
    where e.environment = p_environment and e.seller_id = p_seller_id and e.variant_id = p_variant_id
      and e.outcome = 'pending' and e.next_attempt_at <= now()
      and (p_membership is null or m.membership_id = p_membership)
      and (m.lease_until is null or m.lease_until <= now())
    order by e.next_attempt_at, e.created_at, e.event_id
    limit 1 for update of m skip locked;
  if not found then return; end if;
  update public.whop_memberships m set lease_token = p_token, lease_until = now() + interval '45 seconds'
    where m.environment = p_environment and m.membership_id = job.membership_id;
  update public.whop_webhook_events e set attempts = e.attempts + 1
    where e.environment = p_environment and e.event_id = job.event_id;
  return query select job.event_id, job.event_type, job.membership_id, job.tenant_id, job.account_ref, job.receipt_ref;
end;
$$;

-- The grant, freeze or restore, outcome and release of the claim commit together.
create function public.finish_whop_event(
  p_environment text, p_event_id text, p_token uuid, p_decision text, p_restore_ids uuid[] default '{}'
) returns text language plpgsql set search_path = '' as $$
declare
  job public.whop_webhook_events%rowtype;
  member public.whop_memberships%rowtype;
begin
  if p_decision not in ('activate','end','preserve','review','retry') or p_decision is null then
    raise exception 'Invalid Whop event decision';
  end if;
  select * into strict job from public.whop_webhook_events where environment = p_environment and event_id = p_event_id;
  select * into strict member from public.whop_memberships where environment = p_environment and membership_id = job.membership_id;
  perform 1 from public.tenants where id = member.tenant_id for update;
  select * into strict member from public.whop_memberships where environment = p_environment and membership_id = job.membership_id for update;
  if p_token is null or member.lease_token is distinct from p_token or member.lease_until is null or
     member.lease_until <= now() or job.outcome <> 'pending' then return 'lease_lost'; end if;
  if member.account_ref is distinct from job.account_ref then p_decision := 'review'; end if;
  if p_decision in ('activate','end') then
    perform public.set_scaling_grant(member.tenant_id, 'whop', p_decision = 'activate', 'Whop', p_restore_ids, member.membership_id);
  end if;
  if p_decision = 'end' then
    update public.whop_checkout_bindings set open = false
      where environment = p_environment and configuration_id = member.configuration_id;
  end if;
  if p_decision = 'retry' then
    update public.whop_webhook_events set next_attempt_at = now() +
      make_interval(secs => least(900, 5 * (2 ^ least(8,job.attempts))::integer))
      where environment = p_environment and event_id = p_event_id;
  else
    update public.whop_webhook_events set outcome = p_decision where environment = p_environment and event_id = p_event_id;
  end if;
  update public.whop_memberships set lease_token = null, lease_until = null where environment = p_environment and membership_id = member.membership_id;
  return p_decision;
end;
$$;

revoke all on function public.record_whop_event(text,text,text,text,text,text,text,text,text,text,boolean,text),
  public.claim_whop_event(text,text,text,uuid,text), public.finish_whop_event(text,text,uuid,text,uuid[]) from public, anon, authenticated;
grant execute on function public.record_whop_event(text,text,text,text,text,text,text,text,text,text,boolean,text),
  public.claim_whop_event(text,text,text,uuid,text), public.finish_whop_event(text,text,uuid,text,uuid[]) to service_role;
commit;
