-- An expired bearer link must not disclose signer identity or document metadata.
-- Keep this token-scoped public RPC available, but return no row after expiry.
create or replace function public.get_public_signature_request(provided_token text)
returns table(
  envelope_id uuid,
  title text,
  message text,
  document_title text,
  signer_name text,
  signer_email text,
  status text,
  expires_at timestamptz,
  can_sign boolean
)
language plpgsql
security definer
set search_path=pg_catalog,public
as $function$
declare
  token_digest text;
begin
  if provided_token is null
    or char_length(provided_token)<32
    or char_length(provided_token)>200 then
    return;
  end if;

  token_digest:=encode(digest(provided_token,'sha256'),'hex');

  return query
  select
    e.id,
    e.title,
    e.message,
    d.title,
    p.display_name,
    p.email,
    p.status,
    e.expires_at,
    (
      e.status in ('sent','in_progress')
      and e.expires_at>now()
      and p.status in ('pending','viewed')
      and (
        e.signing_order='parallel'
        or p.signing_order=(
          select min(p2.signing_order)
          from public.signature_participants p2
          where p2.envelope_id=e.id and p2.status<>'signed'
        )
      )
    )
  from public.signature_participants p
  join public.signature_envelopes e on e.id=p.envelope_id
  join public.documents d on d.id=e.document_id
  where p.token_hash=token_digest
    and e.status in ('sent','in_progress')
    and e.expires_at>now();
end;
$function$;
