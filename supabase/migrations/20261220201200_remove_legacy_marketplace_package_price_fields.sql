-- Versioned marketplace offers are the single source of truth for sale terms.
drop function if exists public.set_marketplace_pact_pricing(uuid,text,bigint,text);
alter table public.marketplace_pact_packages
 drop constraint if exists marketplace_pact_packages_price_pair,
 drop column if exists pricing_model,
 drop column if exists price_amount_minor,
 drop column if exists price_currency;
