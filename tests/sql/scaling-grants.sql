-- Run against a local or disposable branch database after migration 0037.
-- Every fixture and change is rolled back, including on a failing assertion.
begin;
do $$
declare
  t uuid;
  s uuid;
  first_form uuid;
  outcome jsonb;
begin
  insert into public.tenants(name, slug, plan, signup_source)
    values ('Fixture agency', 'fixture-agency-' || gen_random_uuid(), 'scaling', 'provisioned') returning id into t;
  if not exists (select 1 from public.tenant_scaling_grants where tenant_id=t and source='agency' and active)
    then raise exception 'A new paid agency account needs a grant'; end if;

  perform public.set_scaling_grant(t, 'whop', true, 'Whop', '{}', 'fixture-membership');
  perform public.set_scaling_grant(t, 'complimentary', true, 'Fixture');
  perform public.set_scaling_grant(t, 'agency', false, 'Fixture');
  perform public.set_scaling_grant(t, 'whop', false, 'Whop', '{}', 'fixture-membership');
  if (select plan from public.tenants where id=t) <> 'scaling'
    then raise exception 'An independent grant still covers this account'; end if;

  -- Both grant calls above happened while Scaling was already effective.
  if exists (select 1 from public.tenant_plan_changes where tenant_id=t)
    then raise exception 'Adding other grant sources must not fabricate a plan change'; end if;

  insert into public.funnels(tenant_id,name,slug,is_published) values (t,'Older','fixture-a-' || t,true)
    returning id into first_form;
  insert into public.funnels(tenant_id,name,slug,is_published,created_at)
    select t, 'Newer ' || i, 'fixture-b-' || i || t, true, now() + i * interval '1 minute'
    from generate_series(1, (select max_active_forms from public.plan_limits where plan='free')) i;
  outcome := public.set_scaling_grant(t, 'complimentary', false, 'Fixture');
  if outcome->>'to' <> 'free' or (outcome->>'frozen_forms')::int <> 1
    or not exists(select 1 from public.funnels where id=first_form and frozen_at is not null and not is_published)
    then raise exception 'Ending the final grant must run the ranked downgrade freeze'; end if;

  begin
    perform public.set_scaling_grant(t,'whop',true,'Whop',null,'fixture-a');
    raise exception 'Upgrade must request publish readiness before restoring a frozen form';
  exception when raise_exception then
    if sqlerrm <> 'FORMBOOK_PLAN:restore_snapshot_required' then raise; end if;
  end;
  if exists (select 1 from public.tenant_scaling_grants where tenant_id=t and grant_key='fixture-a' and active) then
    raise exception 'A failed readiness attempt must leave no partial grant';
  end if;
  outcome := public.set_scaling_grant(t,'whop',true,'Whop',array[first_form],'fixture-a');
  if (outcome->>'restored_forms')::int <> 1 then raise exception 'A ready frozen form should be restored'; end if;
  perform public.set_scaling_grant(t,'whop',true,'Whop','{}','fixture-b');
  perform public.set_scaling_grant(t,'whop',false,'Whop','{}','fixture-a');
  perform public.set_scaling_grant(t,'agency',false,'Fixture');
  if (select plan from public.tenants where id=t) <> 'scaling'
    then raise exception 'A second paid membership must survive'; end if;

  update public.tenants set plan='suspended', plan_before_suspension='scaling',
    suspended_at=now(), suspension_reason='Owner decision' where id=t;
  perform public.set_scaling_grant(t,'whop',false,'Whop','{}','fixture-b');
  perform public.set_scaling_grant(t,'agency',true,'Fixture');
  perform public.set_scaling_grant(t,'agency',false,'Fixture');
  if not exists (select 1 from public.tenants where id=t and plan='suspended' and plan_before_suspension='free')
    then raise exception 'Suspension must survive changes to the plan on restore'; end if;
  outcome := public.reconcile_scaling_grants(t,'owner','Fixture','{}',true);
  if outcome->>'to' <> 'free' then raise exception 'Restore must reflect remaining grants'; end if;

  insert into public.tenants(name, slug, plan) values ('Fixture legacy','fixture-legacy-' || gen_random_uuid(),'scaling') returning id into s;
  perform public.set_scaling_grant(s,'agency',false,'Fixture');
  if (select plan from public.tenants where id=s) <> 'scaling' then raise exception 'Unreviewed legacy must keep access'; end if;
  perform public.review_legacy_scaling(s,'complimentary','Fixture','{}');
  if (select count(*) from public.tenant_scaling_grants where tenant_id=s and active and source='complimentary') <> 1
    or exists(select 1 from public.tenant_scaling_grants where tenant_id=s and active and source='legacy')
    then raise exception 'Review must replace legacy coverage'; end if;

  if has_function_privilege('authenticated', 'public.set_scaling_grant(uuid,text,boolean,text,uuid[],text)', 'execute')
    or has_table_privilege('anon','public.tenant_scaling_grants','insert') then
    raise exception 'Only the service role may write grants';
  end if;
end;
$$;
rollback;
