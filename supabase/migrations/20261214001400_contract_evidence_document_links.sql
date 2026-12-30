-- Bind contract evidence to an actual active private document in the same tenant.
-- Existing free-form legacy references remain readable; new references are validated.

create unique index documents_id_organization_uidx
  on public.documents(id, organization_id);

alter table public.contract_evidence
  add column document_id uuid;

alter table public.contract_evidence
  add constraint contract_evidence_document_fk
  foreign key (document_id, organization_id)
  references public.documents(id, organization_id) on delete restrict;

create index contract_evidence_document_idx
  on public.contract_evidence(document_id) where document_id is not null;

create or replace function public.add_contract_evidence(
  target_organization_id uuid,
  target_contract_id uuid,
  target_obligation_id uuid,
  target_evidence_type text,
  target_label text,
  target_reference text
)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  evidence_id uuid;
  linked_document_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to add evidence' using errcode = '42501';
  end if;
  if target_evidence_type not in ('note','url','document_reference')
     or target_label is null or char_length(btrim(target_label)) not between 2 and 180
     or target_reference is null or char_length(btrim(target_reference)) not between 1 and 2048
     or (target_evidence_type = 'url' and target_reference !~ '^https?://') then
    raise exception 'Invalid evidence details' using errcode = '22023';
  end if;
  if not exists(select 1 from public.contracts c where c.id = target_contract_id and c.organization_id = target_organization_id) then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  if target_obligation_id is not null and not exists(
    select 1 from public.contract_obligations o
    where o.id = target_obligation_id and o.contract_id = target_contract_id and o.organization_id = target_organization_id
  ) then
    raise exception 'Obligation does not belong to this contract' using errcode = '23503';
  end if;
  if target_evidence_type = 'document_reference' then
    if target_reference !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'A valid private document identifier is required' using errcode = '22023';
    end if;
    linked_document_id := target_reference::uuid;
    if not exists (
      select 1 from public.documents d
      where d.id = linked_document_id
        and d.organization_id = target_organization_id
        and d.status = 'active' and d.archived_at is null
        and exists (select 1 from public.document_versions v where v.document_id = d.id and v.organization_id = d.organization_id)
    ) then
      raise exception 'The document must be active, belong to this organization and have a registered version' using errcode = '23503';
    end if;
  end if;
  insert into public.contract_evidence(
    organization_id, contract_id, obligation_id, evidence_type, label, reference, document_id, added_by
  ) values (
    target_organization_id, target_contract_id, target_obligation_id,
    target_evidence_type, btrim(target_label), btrim(target_reference), linked_document_id, auth.uid()
  ) returning id into evidence_id;
  insert into public.contract_events(organization_id, contract_id, obligation_id, event_type, actor_user_id, details)
  values (target_organization_id, target_contract_id, target_obligation_id, 'evidence.added', auth.uid(),
    jsonb_build_object('evidence_id', evidence_id, 'evidence_type', target_evidence_type, 'label', btrim(target_label), 'document_id', linked_document_id));
  insert into public.audit_logs(organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (target_organization_id, auth.uid(), 'contract.evidence_added', 'contract_evidence', evidence_id,
    jsonb_build_object('contract_id', target_contract_id, 'obligation_id', target_obligation_id, 'evidence_type', target_evidence_type, 'document_id', linked_document_id));
  return evidence_id;
end;
$$;
revoke all on function public.add_contract_evidence(uuid,uuid,uuid,text,text,text) from public;
grant execute on function public.add_contract_evidence(uuid,uuid,uuid,text,text,text) to authenticated;
