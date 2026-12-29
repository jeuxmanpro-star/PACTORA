-- Pin remaining marketplace SECURITY DEFINER RPCs to trusted schemas.
-- Their bodies use schema-qualified public/auth objects and pg_catalog built-ins.
-- Putting pg_catalog first prevents public objects from shadowing built-ins.
alter function public.advance_marketplace_pact_install(uuid,text,text,uuid) set search_path = pg_catalog, public;
alter function public.advance_marketplace_pact_install_atomic(uuid,text,text,text,text,bigint,uuid,text,text) set search_path = pg_catalog, public;
alter function public.cancel_marketplace_creator_payout_request(uuid) set search_path = pg_catalog, public;
alter function public.create_marketplace_creator_payout_request(bigint,text) set search_path = pg_catalog, public;
alter function public.create_marketplace_pact_order(uuid,uuid,text) set search_path = pg_catalog, public;
alter function public.get_marketplace_creator_balance(text) set search_path = pg_catalog, public;
alter function public.increment_marketplace_pact_download(uuid) set search_path = pg_catalog, public;
alter function public.is_marketplace_moderator() set search_path = pg_catalog, public;
alter function public.list_marketplace_creator_payout_requests(integer) set search_path = pg_catalog, public;
alter function public.list_marketplace_pact_reports(integer) set search_path = pg_catalog, public;
alter function public.moderate_marketplace_pact_report(uuid,text,text) set search_path = pg_catalog, public;
alter function public.publish_marketplace_pact_package(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint) set search_path = pg_catalog, public;
alter function public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint) set search_path = pg_catalog, public;
alter function public.publish_marketplace_pact_package_with_pricing(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,bigint,text) set search_path = pg_catalog, public;
alter function public.publish_marketplace_pact_version(uuid,text,text,text,bigint,text) set search_path = pg_catalog, public;
alter function public.register_marketplace_pact_install(uuid,uuid,uuid,uuid,text,text,bigint,text,text) set search_path = pg_catalog, public;
alter function public.register_marketplace_pact_payment_attempt(uuid,text,text) set search_path = pg_catalog, public;
alter function public.review_marketplace_creator_payout_request(uuid,text,text,text,text) set search_path = pg_catalog, public;
alter function public.set_marketplace_commerce_policy(integer) set search_path = pg_catalog, public;
alter function public.set_marketplace_pact_checkout_url(uuid,text) set search_path = pg_catalog, public;
alter function public.set_marketplace_pact_offer(uuid,text,text,bigint) set search_path = pg_catalog, public;
alter function public.set_marketplace_pact_pricing(uuid,text,bigint,text) set search_path = pg_catalog, public;
