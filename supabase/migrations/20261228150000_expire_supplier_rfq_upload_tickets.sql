-- One-time supplier RFQ upload tickets must stop authorizing writes after use or expiry.
-- Storage's anonymous INSERT policy calls this helper, so its API grant remains intact.
create or replace function public.can_upload_supplier_rfq_object(target_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.supplier_rfq_attachment_upload_tickets t
    where t.object_path = target_path
      and t.consumed_at is null
      and t.expires_at > now()
  );
$function$;
