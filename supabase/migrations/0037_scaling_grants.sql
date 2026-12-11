-- Keep the source of every entitlement, even when the displayed plan stays the same.
begin;
lock table public.tenants in share row exclusive mode;

create table if not exists public.tenant_scaling_grants (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  source text not null check (source in ('agency', 'complimentary', 'legacy', 'whop')),
  grant_key text not null default '',
  active boolean not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, source, grant_key),
  check (case when source = 'whop' then char_length(grant_key) between 1 and 255 else grant_key = '' end)
);
alter table public.tenant_scaling_grants enable row level security;
revoke all on public.tenant_scaling_grants from public, anon, authenticated;
grant select, insert, update, delete on public.tenant_scaling_grants to service_role;

-- A tenant's entry point is not proof of who still covers its plan. Seed existing
-- access once. Inactive rows survive revocation so reruns cannot revive access.
insert into public.tenant_scaling_grants (tenant_id, source, active)
select t.id, 'legacy', true from public.tenants t
where (t.plan = 'scaling' or (t.plan = 'suspended' and t.plan_before_suspension = 'scaling'))
  and not exists (select 1 from public.tenant_scaling_grants g where g.tenant_id = t.id)
on conflict do nothing;

-- An agency-created paid tenant and its grant must be committed together.
create or replace function public.seed_new_scaling_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tenant_scaling_grants(tenant_id, source, active)
  values (new.id, case when new.signup_source = 'provisioned' then 'agency' else 'legacy' end, true);
  return new;
end;
$$;
drop trigger if exists tenants_seed_scaling_grant on public.tenants;
create trigger tenants_seed_scaling_grant after insert on public.tenants
for each row when (new.plan = 'scaling' or (new.plan = 'suspended' and new.plan_before_suspension = 'scaling'))
execute function public.seed_new_scaling_grant();

-- All grant writers take the tenant lock before changing a source. Read the
-- union under that lock, then call the existing atomic freeze/restore RPC.
create or replace function public.reconcile_scaling_grants(
  p_tenant_id uuid, p_origin text, p_actor text, p_restorable_form_ids uuid[], p_restore boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tenant public.tenants%rowtype;
  v_target text;
  v_forms uuid[];
  v_pixels uuid[];
  v_keep integer;
begin
  select * into strict v_tenant from public.tenants where id = p_tenant_id for update;
  select case when exists (select 1 from public.tenant_scaling_grants
    where tenant_id = p_tenant_id and active) then 'scaling' else 'free' end into v_target;
  if v_tenant.plan = 'suspended' and not p_restore then
    update public.tenants set plan_before_suspension = v_target
    where id = p_tenant_id and plan_before_suspension is distinct from v_target;
    return jsonb_build_object('from', 'suspended', 'to', 'suspended', 'changed', false);
  end if;
  if v_tenant.plan = v_target then
    return jsonb_build_object('from', v_target, 'to', v_target, 'changed', false);
  end if;
  -- An unrelated grant or a suspended tenant needs no connection reads. On a
  -- real change with frozen forms, ask the app to check publish readiness and retry.
  if p_restorable_form_ids is null and exists (
    select 1 from public.funnels where tenant_id = p_tenant_id and frozen_at is not null
      and not is_published and taken_down_at is null
  ) then
    raise exception 'FORMBOOK_PLAN:restore_snapshot_required';
  end if;

  select max_active_forms into strict v_keep from public.plan_limits where plan = v_target;
  select coalesce(array_agg(a.funnel_id order by a.last_lead_at desc nulls last, a.created_at desc, a.funnel_id), '{}')
    into v_forms from public.tenant_form_activity(p_tenant_id) a
    where a.is_published and a.frozen_at is null;
  select coalesce(array_agg(p.pixel_id order by exists (
      select 1 from public.funnels f where f.id = any(v_forms[1:v_keep]) and f.meta_pixel_id = p.pixel_id
    ) desc, p.last_event_at desc nulls last, p.created_at desc, p.pixel_id), '{}')
    into v_pixels from public.tenant_pixel_activity(p_tenant_id) p where p.frozen_at is null;

  return public.apply_tenant_plan_change(p_tenant_id, v_tenant.plan, v_target, null, null, null,
    v_forms, v_pixels, p_restorable_form_ids, p_origin, p_actor, null) || jsonb_build_object('changed', true);
end;
$$;

create or replace function public.set_scaling_grant(
  p_tenant_id uuid, p_source text, p_active boolean, p_actor text,
  p_restorable_form_ids uuid[] default '{}', p_grant_key text default ''
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tenant public.tenants%rowtype;
begin
  select * into strict v_tenant from public.tenants where id = p_tenant_id for update;
  if p_source = 'legacy' and p_active then raise exception 'Legacy access can only be seeded.'; end if;
  insert into public.tenant_scaling_grants (tenant_id, source, grant_key, active)
    values (p_tenant_id, p_source, p_grant_key, p_active)
  on conflict (tenant_id, source, grant_key) do update set active = excluded.active, updated_at = now()
    where tenant_scaling_grants.active is distinct from excluded.active;
  return public.reconcile_scaling_grants(p_tenant_id,
    case when p_source in ('agency','whop') then 'provision' else 'owner' end,
    p_actor, p_restorable_form_ids,
    coalesce(p_source = 'agency' and v_tenant.suspension_reason = 'Suspended by the billing automation.', false));
end;
$$;

-- Review never drops a legacy hold between removing it and assigning its replacement.
create or replace function public.review_legacy_scaling(
  p_tenant_id uuid, p_resolution text, p_actor text, p_restorable_form_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.tenants where id = p_tenant_id for update;
  if p_resolution is null or p_resolution not in ('agency','complimentary','end') then
    raise exception 'Choose how to resolve this grant.';
  end if;
  if not exists (select 1 from public.tenant_scaling_grants
    where tenant_id = p_tenant_id and source = 'legacy' and active) then
    raise exception 'This grant has already been reviewed.';
  end if;
  if p_resolution <> 'end' then
    insert into public.tenant_scaling_grants(tenant_id, source, active)
      values (p_tenant_id, p_resolution, true)
    on conflict (tenant_id, source, grant_key) do update set active = true, updated_at = now();
  end if;
  return public.set_scaling_grant(p_tenant_id, 'legacy', false, p_actor, p_restorable_form_ids);
end;
$$;

revoke all on function public.seed_new_scaling_grant() from public, anon, authenticated;
revoke all on function public.reconcile_scaling_grants(uuid,text,text,uuid[],boolean) from public, anon, authenticated;
revoke all on function public.set_scaling_grant(uuid,text,boolean,text,uuid[],text) from public, anon, authenticated;
revoke all on function public.review_legacy_scaling(uuid,text,text,uuid[]) from public, anon, authenticated;
grant execute on function public.reconcile_scaling_grants(uuid,text,text,uuid[],boolean) to service_role;
grant execute on function public.set_scaling_grant(uuid,text,boolean,text,uuid[],text) to service_role;
grant execute on function public.review_legacy_scaling(uuid,text,text,uuid[]) to service_role;
commit;
