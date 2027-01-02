-- Persist client operation identity on manual customer payments.
-- One intended payment gets one UUID; network retries must reuse it.
alter table public.sales_payments
  add column idempotency_key uuid,
  add column request_fingerprint text;

alter table public.sales_payments
  add constraint sales_payments_idempotency_pair_check
  check (
    (idempotency_key is null and request_fingerprint is null)
    or (
      idempotency_key is not null
      and request_fingerprint is not null
      and request_fingerprint ~ '^[a-f0-9]{64}
    )
  );

create unique index sales_payments_org_idempotency_key_uidx
  on public.sales_payments (organization_id, idempotency_key)
  where idempotency_key is not null;

comment on column public.sales_payments.idempotency_key is
  'Client-generated UUID identifying one intended manual payment; retries reuse it.';
comment on column public.sales_payments.request_fingerprint is
  'SHA-256 fingerprint of the normalized payment payload bound to the idempotency key.';

    )
  );

create unique index sales_payments_org_idempotency_key_uidx
  on public.sales_payments (organization_id, idempotency_key)
  where idempotency_key is not null;

comment on column public.sales_payments.idempotency_key is
  'Client-generated UUID identifying one intended manual payment; retries reuse it.';
comment on column public.sales_payments.request_fingerprint is
  'SHA-256 fingerprint of the normalized payment payload bound to the idempotency key.';
