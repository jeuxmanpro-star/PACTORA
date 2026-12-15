-- Automated follow-up reminders for still-pending signature invitations.
alter table public.signature_email_deliveries
  add column email_kind text not null default 'invitation'
    check (email_kind in ('invitation','reminder')),
  add column reminder_sequence smallint not null default 0
    check (reminder_sequence between 0 and 2),
  add constraint signature_email_delivery_reminder_sequence_check
    check ((email_kind = 'invitation' and reminder_sequence = 0)
      or (email_kind = 'reminder' and reminder_sequence between 1 and 2));

create unique index signature_email_delivery_reminder_active_uidx
  on public.signature_email_deliveries(signer_id,reminder_sequence)
  where email_kind = 'reminder' and status not in ('failed','cancelled');

create or replace function public.queue_signature_email_reminders()
returns integer
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  candidate record;
  sequence_no smallint;
  inserted_count integer;
  total_inserted integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  for candidate in
    select s.id as signer_id,s.organization_id,s.signature_request_id,s.email,
      latest.encrypted_payload,latest.sent_at,latest.created_at,
      (
        select count(*)::integer
        from public.signature_email_deliveries reminders
        where reminders.signer_id = s.id
          and reminders.email_kind = 'reminder'
          and reminders.status <> 'cancelled'
      ) as reminder_count
    from public.signature_signers s
    join public.signature_requests r
      on r.id = s.signature_request_id and r.organization_id = s.organization_id
    join lateral (
      select d.encrypted_payload,d.sent_at,d.created_at
      from public.signature_email_deliveries d
      where d.signer_id = s.id and d.status in ('sent','delivered')
      order by d.created_at desc limit 1
    ) latest on true
    where s.signer_type = 'external'
      and s.status in ('pending','viewed')
      and s.invitation_expires_at > now() + interval '12 hours'
      and r.status in ('pending','partially_signed')
      and r.expires_at > now() + interval '12 hours'
      and coalesce(latest.sent_at,latest.created_at) <= now() - interval '48 hours'
      and (
        select count(*) from public.signature_email_deliveries reminders
        where reminders.signer_id = s.id
          and reminders.email_kind = 'reminder'
          and reminders.status <> 'cancelled'
      ) < 2
      and not exists (
        select 1 from public.signature_email_deliveries failed_reminder
        where failed_reminder.signer_id = s.id
          and failed_reminder.email_kind = 'reminder'
          and failed_reminder.status = 'failed'
      )
      and not exists (
        select 1 from public.signature_signers earlier
        where earlier.signature_request_id = s.signature_request_id
          and earlier.signing_order < s.signing_order
          and earlier.status <> 'signed'
      )
      and not exists (
        select 1 from public.signature_email_deliveries active
        where active.signer_id = s.id and active.status in ('queued','sending','retry_wait')
      )
    order by latest.created_at,s.id
  loop
    sequence_no := candidate.reminder_count + 1;
    insert into public.signature_email_deliveries(
      organization_id,signature_request_id,signer_id,recipient_email,
      encrypted_payload,email_kind,reminder_sequence
    ) values (
      candidate.organization_id,candidate.signature_request_id,candidate.signer_id,
      candidate.email,candidate.encrypted_payload,'reminder',sequence_no
    ) on conflict do nothing;
    get diagnostics inserted_count = row_count;
    total_inserted := total_inserted + inserted_count;
  end loop;
  return total_inserted;
end;
$$;
revoke all on function public.queue_signature_email_reminders() from public, anon, authenticated;
grant execute on function public.queue_signature_email_reminders() to service_role;
