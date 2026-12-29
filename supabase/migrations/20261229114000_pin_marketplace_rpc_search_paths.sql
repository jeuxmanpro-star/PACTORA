-- Pin marketplace SECURITY DEFINER RPCs to trusted schemas.
-- Function overloads evolve across migrations; only alter signatures that exist
-- in this schema snapshot. Execute each DDL statement independently so both
-- PostgreSQL's migration runner and Supabase's local reset can apply it safely.
do $migration$
declare
  v_signature text;
  v_signatures text[] := array[
    'public.advance_marketplace_pact_install(uuid,text,text,uuid)',
    'public.advance_marketplace_pact_install_atomic(uuid,text,text,text,text,bigint,uuid,text,text)',
    'public.cancel_marketplace_creator_payout_request(uuid)',
    'public.create_marketplace_creator_payout_request(bigint,text)',
    'public.create_marketplace_pact_order(uuid,uuid,text)',
    'public.get_marketplace_creator_balance(text)',
    'public.increment_marketplace_pact_download(uuid)',
    'public.is_marketplace_moderator()',
    'public.list_marketplace_creator_payout_requests(integer)',
    'public.list_marketplace_pact_reports(integer)',
    'public.moderate_marketplace_pact_report(uuid,text,text)',
    'public.publish_marketplace_pact_package(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint)',
    'public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint)',
    'public.publish_marketplace_pact_package_with_pricing(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,bigint,text)',
    'public.publish_marketplace_pact_version(uuid,text,text,text,bigint,text)',
    'public.register_marketplace_pact_install(uuid,uuid,uuid,uuid,text,text,bigint,text,text)',
    'public.register_marketplace_pact_payment_attempt(uuid,text,text)',
    'public.review_marketplace_creator_payout_request(uuid,text,text,text,text)',
    'public.set_marketplace_commerce_policy(integer)',
    'public.set_marketplace_pact_checkout_url(uuid,text)',
    'public.set_marketplace_pact_offer(uuid,text,text,bigint)',
    'public.set_marketplace_pact_pricing(uuid,text,bigint,text)'
  ];
begin
  foreach v_signature in array v_signatures loop
    if to_regprocedure(v_signature) is not null then
      execute format(
        'alter function %s set search_path = pg_catalog, public',
        to_regprocedure(v_signature)
      );
    end if;
  end loop;
end;
$migration$;
