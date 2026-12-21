create or replace function public.list_supplier_rfq_attachments_by_invitation(target_token_hash text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.supplier_rfq_invitation_links%rowtype; result jsonb;
begin
 if target_token_hash !~ '^[0-9a-f]{64}$' then return '[]'::jsonb; end if;
 select * into l from public.supplier_rfq_invitation_links where token_hash=target_token_hash and revoked_at is null and expires_at>now();
 if not found then return '[]'::jsonb; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.original_name,'mime_type',a.mime_type,'byte_size',a.byte_size,'uploaded_at',a.uploaded_at) order by a.uploaded_at),'[]'::jsonb)
 into result from public.supplier_rfq_attachments a where a.rfq_id=l.rfq_id and a.supplier_contact_id=l.supplier_contact_id;
 return result;
end;
$$;
revoke all on function public.list_supplier_rfq_attachments_by_invitation(text) from public,authenticated;
grant execute on function public.list_supplier_rfq_attachments_by_invitation(text) to anon;
do $$
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime')
    and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='supplier_rfq_messages') then
  alter publication supabase_realtime add table public.supplier_rfq_messages;
 end if;
end;
$$;
