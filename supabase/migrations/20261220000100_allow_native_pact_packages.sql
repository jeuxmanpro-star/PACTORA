-- Allow the native PACTORA package in the existing private document vault.
-- The package remains an opaque, versioned file; parsing still happens in the
-- dedicated .pact validator before it is registered in the vault.

update storage.buckets
set allowed_mime_types = array(
  select distinct mime_type
  from unnest(coalesce(allowed_mime_types, '{}'::text[]) || array['application/vnd.pactora.document']) as mime_type
)
where id = 'pactora-private-documents';
