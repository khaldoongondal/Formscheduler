-- Trusted checkout configurations originate on the server. Keep old bindings for
-- reconciliation even when an abandoned checkout is replaced.
create table public.whop_checkout_bindings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  owner_user_id uuid not null,
  owner_email text not null,
  account_ref text not null check (account_ref ~ '^fba_[0-9a-f]{24}$'),
  environment text not null check (environment in ('sandbox','production')),
  seller_account_id text not null,
  variant_id text not null,
  return_url text not null,
  tab_id uuid not null,
  configuration_id text,
  payment_id text,
  payment_status text check (payment_status in ('paid','failed')),
  open boolean not null default true,
  created_at timestamptz not null default now(),
  lease_expires_at timestamptz not null default (now() + interval '30 minutes'),
  unique (environment, configuration_id)
);
create unique index whop_checkout_open_tenant_idx
  on public.whop_checkout_bindings (environment, tenant_id) where open;
alter table public.whop_checkout_bindings enable row level security;
revoke all on public.whop_checkout_bindings from public, anon, authenticated;
grant select, insert, update, delete on public.whop_checkout_bindings to service_role;

create function public.reserve_whop_checkout(
  p_tenant_id uuid, p_user_id uuid, p_environment text, p_tab_id uuid,
  p_seller text, p_variant text, p_return_url text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_account_ref text;
  v_plan text;
  v_email text;
  v_previous public.whop_checkout_bindings%rowtype;
  v_id uuid;
begin
  select t.plan, t.account_ref into v_plan, v_account_ref
    from public.tenants t where t.id = p_tenant_id for update;
  if v_plan is distinct from 'free' then raise exception 'CHECKOUT_PLAN'; end if;
  select u.email into v_email from auth.users u join public.tenant_members m on m.user_id = u.id
    where u.id = p_user_id and m.tenant_id = p_tenant_id and m.role = 'owner' and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'CHECKOUT_OWNER'; end if;

  select * into v_previous from public.whop_checkout_bindings
    where tenant_id = p_tenant_id and environment = p_environment and open for update;
  if found then
    if v_previous.payment_status = 'paid' then raise exception 'CHECKOUT_PAID'; end if;
    if v_previous.lease_expires_at > now() and v_previous.payment_status is null then
      if v_previous.tab_id = p_tab_id and v_previous.owner_user_id = p_user_id
         and v_previous.owner_email = v_email and v_previous.variant_id = p_variant
         and v_previous.seller_account_id = p_seller and v_previous.return_url = p_return_url then
        return v_previous.id;
      end if;
      raise exception 'CHECKOUT_IN_PROGRESS';
    end if;
    update public.whop_checkout_bindings set open = false where id = v_previous.id;
  end if;
  insert into public.whop_checkout_bindings
    (tenant_id, owner_user_id, owner_email, account_ref, environment, tab_id, seller_account_id, variant_id, return_url)
    values (p_tenant_id, p_user_id, v_email, v_account_ref, p_environment, p_tab_id, p_seller, p_variant, p_return_url)
    returning id into v_id;
  return v_id;
end;
$$;

create function public.attach_whop_checkout(p_binding uuid, p_configuration text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.whop_checkout_bindings where id = p_binding;
  perform 1 from public.tenants where id = v_tenant and plan = 'free' for update;
  if not found then return false; end if;
  update public.whop_checkout_bindings b set configuration_id = p_configuration
    where b.id = p_binding and b.open and b.lease_expires_at > now() and b.payment_status is null
      and (b.configuration_id is null or b.configuration_id = p_configuration)
      and exists (select 1 from public.tenant_members m join auth.users u on u.id = m.user_id
        where m.tenant_id = b.tenant_id and m.user_id = b.owner_user_id and m.role = 'owner'
          and u.email_confirmed_at is not null and u.email = b.owner_email);
  return found;
end;
$$;
revoke all on function public.reserve_whop_checkout(uuid,uuid,text,uuid,text,text,text),
  public.attach_whop_checkout(uuid,text) from public, anon, authenticated;
grant execute on function public.reserve_whop_checkout(uuid,uuid,text,uuid,text,text,text),
  public.attach_whop_checkout(uuid,text) to service_role;
