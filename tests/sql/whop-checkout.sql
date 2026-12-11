-- Run against an isolated test database with 0038 installed.
begin;
do $$
declare
  t uuid;
  u uuid := gen_random_uuid();
  tab uuid := gen_random_uuid();
  binding uuid;
  same_binding uuid;
  ref text;
begin
  insert into public.tenants(name,slug,plan) values ('Checkout fixture','checkout-' || u,'free') returning id,account_ref into t,ref;
  insert into auth.users(id,email,email_confirmed_at) values (u,'checkout-owner-' || u || '@example.test',now());
  insert into public.tenant_members(tenant_id,user_id,role) values (t,u,'owner');

  binding := public.reserve_whop_checkout(t,u,'sandbox',tab,'biz_Test','plan_Test','https://example.test/return');
  same_binding := public.reserve_whop_checkout(t,u,'sandbox',tab,'biz_Test','plan_Test','https://example.test/return');
  if binding is distinct from same_binding then raise exception 'Duplicate click produced a second reservation'; end if;
  if not exists (select 1 from public.whop_checkout_bindings
    where id=binding and tenant_id=t and account_ref=ref and owner_user_id=u) then
    raise exception 'Missing trusted owner binding';
  end if;
  begin
    perform public.reserve_whop_checkout(t,u,'sandbox',gen_random_uuid(),'biz_Test','plan_Test','https://example.test/return');
    raise exception 'Second checkout tab must wait';
  exception when raise_exception then
    if sqlerrm <> 'CHECKOUT_IN_PROGRESS' then raise; end if;
  end;
  if not public.attach_whop_checkout(binding,'ch_Test') or public.attach_whop_checkout(binding,'ch_Other') then
    raise exception 'Configuration must be immutable';
  end if;
  update public.whop_checkout_bindings set payment_status='paid' where id=binding;
  begin
    perform public.reserve_whop_checkout(t,u,'sandbox',tab,'biz_Test','plan_Test','https://example.test/return');
    raise exception 'Confirmed payment must block another charge while activating';
  exception when raise_exception then
    if sqlerrm <> 'CHECKOUT_PAID' then raise; end if;
  end;
  update public.tenant_members set role='admin' where tenant_id=t and user_id=u;
  begin
    perform public.reserve_whop_checkout(t,u,'sandbox',tab,'biz_Test','plan_Test','https://example.test/return');
    raise exception 'Only the owner can reserve a checkout';
  exception when raise_exception then
    if sqlerrm <> 'CHECKOUT_OWNER' then raise; end if;
  end;
  if has_table_privilege('authenticated','public.whop_checkout_bindings','select') or
     has_function_privilege('anon','public.attach_whop_checkout(uuid,text)','execute') then
    raise exception 'Checkout bindings must be private';
  end if;
end;
$$;
rollback;
