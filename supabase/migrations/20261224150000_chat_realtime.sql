do $function$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'organization_chat_messages'
     ) then
    alter publication supabase_realtime add table public.organization_chat_messages;
  end if;
end;
$function$;
