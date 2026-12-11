-- Run only in the isolated synthetic database after migrations 0037 through 0039.
-- The entire fixture rolls back. No external request or credential is required.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  tenant uuid := gen_random_uuid();
  tab uuid := gen_random_uuid();
  lease uuid := gen_random_uuid();
  old_lease uuid;
  binding uuid;
  ref text;
  receipt text;
  result text;
  v_plan text;
  n integer;
begin
  insert into auth.users (id, email, email_confirmed_at) values (owner_id, 'receipt@example.test', now());
  insert into public.tenants (id, name, slug, plan) values (tenant, 'Receipt probe', tenant::text, 'free') returning account_ref into ref;
  insert into public.tenant_members (tenant_id,user_id,role) values (tenant,owner_id,'owner');
  set local role service_role;
  binding := public.reserve_whop_checkout(tenant,owner_id,'sandbox',tab,'biz_probe','plan_probe','https://example.test/return');
  if not public.attach_whop_checkout(binding,'ch_probe') then raise exception 'could not attach'; end if;

  -- The membership arrives first. Its metadata alone gives no authority to grant access.
  result := public.record_whop_event('sandbox','biz_probe','plan_probe','msg_01','membership.updated',ref,'mem_probe',null,null,null,false,null);
  if result <> 'pending' then raise exception 'membership was lost'; end if;
  select count(*) into n from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  if n <> 0 then raise exception 'unbound claim'; end if;

  result := public.record_whop_event('sandbox','biz_probe','plan_probe','msg_wrong','payment.succeeded',ref,'mem_other','pay_other','ch_probe','other@example.test',true,null);
  if result <> 'owner_mismatch' then raise exception 'invalid owner'; end if;
  result := public.record_whop_event('sandbox','biz_probe','plan_probe','msg_wrong_ref','payment.succeeded','fba_aaaaaaaaaaaaaaaaaaaaaaaa','mem_other','pay_other','ch_probe','receipt@example.test',true,null);
  if result <> 'reference_mismatch' then raise exception 'invalid binding'; end if;
  result := public.record_whop_event('sandbox','biz_probe','plan_probe','msg_02','payment.succeeded',ref,'mem_probe','pay_probe','ch_probe','receipt@example.test',true,null);
  if result <> 'pending' then raise exception 'initial payment rejected'; end if;
  -- While the receiver is disabled it records notices but never claims them.
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'free' then raise exception 'intake changed plan'; end if;
  perform public.record_whop_event('sandbox','biz_probe','plan_probe','msg_late_failure','payment.failed',ref,'mem_probe','pay_old','ch_probe','receipt@example.test',true,null);
  if (select payment_status from public.whop_checkout_bindings where id = binding) <> 'paid' then
    raise exception 'an old failure overrode success';
  end if;
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  select count(*) into n from public.claim_whop_event('sandbox','biz_probe','plan_probe',gen_random_uuid(),'mem_probe');
  if n <> 0 then raise exception 'concurrent claim'; end if;
  old_lease := lease;
  lease := gen_random_uuid();
  update public.whop_memberships set lease_until = now() - interval '1 second' where membership_id = 'mem_probe';
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  result := public.finish_whop_event('sandbox',receipt,old_lease,'activate','{}');
  if result <> 'lease_lost' then raise exception 'stale worker'; end if;

  result := public.finish_whop_event('sandbox',receipt,lease,'activate','{}');
  if result <> 'activate' then raise exception 'activation'; end if;
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'scaling' then raise exception 'missing paid grant'; end if;
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  perform public.finish_whop_event('sandbox',receipt,lease,'activate','{}');
  select count(*) into n from public.tenant_plan_changes where tenant_id=tenant and to_plan='scaling';
  if n <> 1 then raise exception 'activation applied twice'; end if;
  result := public.record_whop_event('sandbox','biz_probe','plan_probe','msg_02','payment.succeeded',ref,'mem_probe','pay_probe','ch_probe','receipt@example.test',true,null);
  if result <> 'duplicate' then raise exception 'duplicate payment'; end if;

  result := public.record_whop_event('sandbox','biz_probe','plan_probe','msg_03','payment.failed',ref,'mem_probe','pay_failed',null,null,false,null);
  if result <> 'payment_failed' then raise exception 'failed notice missing'; end if;
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'scaling' then raise exception 'failed payment removed grant'; end if;

  perform public.set_scaling_grant(tenant,'complimentary',true,'probe');
  perform public.record_whop_event('sandbox','biz_probe','plan_probe','msg_04','membership.updated',ref,'mem_probe',null,null,null,false,null);
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  perform public.finish_whop_event('sandbox',receipt,lease,'end','{}');
  if (select open from public.whop_checkout_bindings where id=binding) then raise exception 'ended checkout still open'; end if;
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'scaling' then raise exception 'complimentary grant lost'; end if;
  perform public.set_scaling_grant(tenant,'complimentary',false,'probe');
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'free' then raise exception 'ended grant still active'; end if;

  -- An old success after membership end reconciles to the current terminal state.
  perform public.record_whop_event('sandbox','biz_probe','plan_probe','msg_05','payment.succeeded',ref,'mem_probe','pay_late',null,null,false,null);
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  perform public.finish_whop_event('sandbox',receipt,lease,'end','{}');
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'free' then raise exception 'stale reactivation'; end if;

  -- Unfinished work must remain recoverable and suspension must survive activation.
  update public.tenants set plan='suspended', plan_before_suspension='free', suspended_at=now(), suspension_reason='Owner hold' where id=tenant;
  perform public.record_whop_event('sandbox','biz_probe','plan_probe','msg_06','membership.updated',ref,'mem_probe',null,null,null,false,null);
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  if public.finish_whop_event('sandbox',receipt,lease,'retry','{}') <> 'retry' then raise exception 'retry lost'; end if;
  select count(*) into n from public.claim_whop_event('sandbox','biz_probe','plan_probe',gen_random_uuid(),'mem_probe');
  if n <> 0 then raise exception 'retry pacing'; end if;
  update public.whop_webhook_events set next_attempt_at=now() where environment='sandbox' and event_id=receipt;
  select event_id into strict receipt from public.claim_whop_event('sandbox','biz_probe','plan_probe',lease,'mem_probe');
  perform public.finish_whop_event('sandbox',receipt,lease,'activate','{}');
  select plan into v_plan from public.tenants where id = tenant;
  if v_plan <> 'suspended' then raise exception 'suspension removed'; end if;
end;
$$;
rollback;
