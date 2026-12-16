-- Automatic recalculation hooks for the existing immutable Trust Engine.
create or replace function public.assess_organization_trust(target_organization_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 actor_id uuid:=auth.uid(); actor_role text:=coalesce(current_setting('request.jwt.claim.role',true),''); p public.organization_verification_profiles%rowtype; has_profile boolean:=false;
 total_fields integer:=8; completed_fields integer:=0; total_docs integer:=0; accepted_docs integer:=0; blocked_docs integer:=0; expired_docs integer:=0;
 latest_provider public.organization_verification_provider_events%rowtype; has_provider boolean:=false;
 computed_status text; previous_status text; blockers jsonb:='[]'::jsonb; payload jsonb; digest_value text; new_id uuid;
begin
 if not ((actor_id is not null and public.is_org_admin(target_organization_id)) or actor_role='service_role') then raise exception 'Active organization administrator or trusted service required' using errcode='42501'; end if;
 select * into p from public.organization_verification_profiles where organization_id=target_organization_id; has_profile:=found;
 if has_profile then
  completed_fields:=(case when char_length(trim(coalesce(p.legal_name,'')))>=2 then 1 else 0 end)+
   (case when p.entity_type is not null then 1 else 0 end)+(case when p.registration_country ~ '^[A-Z]{2}$' then 1 else 0 end)+
   (case when char_length(trim(coalesce(p.registration_number,'')))>=2 then 1 else 0 end)+
   (case when char_length(trim(coalesce(p.registered_address,'')))>=5 then 1 else 0 end)+
   (case when p.contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then 1 else 0 end)+
   (case when p.contact_phone is null or char_length(trim(p.contact_phone))>=6 then 1 else 0 end)+
   (case when p.website_url is null or p.website_url ~* '^https://[^[:space:]]+$' then 1 else 0 end);
  if completed_fields<total_fields then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','profile_incomplete','message','Le profil déclaré comporte des champs manquants ou incomplets.')); end if;
 else blockers:=blockers||jsonb_build_array(jsonb_build_object('code','profile_missing','message','Le profil institutionnel n’a pas encore été créé.')); end if;
 select count(*),count(*) filter(where d.status='accepted' and d.latest_version_id is not null and (d.expires_at is null or d.expires_at>=current_date)),
  count(*) filter(where d.status in('rejected','replacement_requested','expired') or (d.expires_at is not null and d.expires_at<current_date)),
  count(*) filter(where d.status='expired' or (d.expires_at is not null and d.expires_at<current_date))
 into total_docs,accepted_docs,blocked_docs,expired_docs from public.organization_verification_documents d where d.organization_id=target_organization_id;
 if total_docs=0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','evidence_missing','message','Aucune pièce institutionnelle n’a été déposée.')); end if;
 if blocked_docs>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','evidence_blocked','message','Certaines pièces sont refusées, à remplacer ou expirées.','count',blocked_docs)); end if;
 if total_docs>accepted_docs then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','evidence_pending','message','Toutes les pièces déposées ne disposent pas d’une décision d’acceptation valide.','accepted',accepted_docs,'total',total_docs)); end if;
 select * into latest_provider from public.organization_verification_provider_events where organization_id=target_organization_id order by received_at desc limit 1; has_provider:=found;
 if not has_provider then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','provider_missing','message','Aucune attestation de vérification externe authentifiée n’est enregistrée.'));
 elsif latest_provider.decision<>'verified' then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','provider_not_verified','message','La dernière décision externe ne confirme pas l’identité institutionnelle.','decision',latest_provider.decision)); end if;
 if not has_profile then computed_status:='draft';
 elsif p.verification_status='rejected' then computed_status:='rejected';
 elsif p.verification_status='needs_information' then computed_status:='needs_information';
 elsif total_docs>0 and expired_docs=total_docs then computed_status:='expired';
 elsif p.verification_status='submitted' and total_docs>0 and accepted_docs=total_docs and blocked_docs=0 then computed_status:='provider_pending';
 elsif p.verification_status='submitted' then computed_status:='in_review';
 elsif completed_fields<total_fields then computed_status:='incomplete';
 elsif total_docs>0 and accepted_docs=total_docs and blocked_docs=0 and has_provider and latest_provider.decision='verified' and p.verification_status='verified' then computed_status:='verified';
 elsif total_docs>0 and accepted_docs=total_docs and blocked_docs=0 then computed_status:='evidence_accepted';
 else computed_status:='incomplete'; end if;
 payload:=jsonb_build_object('organization_id',target_organization_id,'status',computed_status,
  'profile',jsonb_build_object('exists',has_profile,'status',case when has_profile then p.verification_status else 'missing' end,'completed_fields',completed_fields,'required_fields',total_fields),
  'evidence',jsonb_build_object('total',total_docs,'accepted',accepted_docs,'blockers',blocked_docs),
  'provider',case when has_provider then jsonb_build_object('decision',latest_provider.decision,'assurance_level',latest_provider.assurance_level,'provider_key',latest_provider.provider_key,'checked_at',latest_provider.checked_at,'evidence_sha256',latest_provider.evidence_sha256) else jsonb_build_object('decision','missing') end,
  'blockers',blockers,'disclaimer','Évaluation opérationnelle de complétude et de cohérence. Ne constitue ni une certification juridique ni une validation réglementaire.');
 digest_value:=encode(public.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex');
 select assessment_status into previous_status from public.organization_trust_assessments where organization_id=target_organization_id order by assessed_at desc limit 1;
 insert into public.organization_trust_assessments(organization_id,assessment_status,completeness_percent,profile_complete,evidence_total,evidence_accepted,evidence_blockers,provider_decision,blockers,assessment_payload,assessment_sha256,assessed_by)
 values(target_organization_id,computed_status,round(completed_fields::numeric/total_fields*100)::integer,has_profile and completed_fields=total_fields,total_docs,accepted_docs,blocked_docs,case when has_provider then latest_provider.decision else null end,blockers,payload,digest_value,actor_id) returning id into new_id;
 insert into public.organization_trust_assessment_events(organization_id,assessment_id,previous_status,next_status,assessment_sha256,actor_user_id)
 values(target_organization_id,new_id,previous_status,computed_status,digest_value,actor_id);
 return payload||jsonb_build_object('assessment_id',new_id,'assessment_sha256',digest_value,'assessed_at',now(),'completeness_percent',round(completed_fields::numeric/total_fields*100)::integer);
end; $$;

create or replace function public.recompute_organization_trust_after_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform public.assess_organization_trust(new.organization_id);
 return new;
end; $$;
revoke all on function public.recompute_organization_trust_after_change() from public,anon,authenticated;

create trigger trust_recompute_after_profile_change
 after insert or update on public.organization_verification_profiles
 for each row execute function public.recompute_organization_trust_after_change();
create trigger trust_recompute_after_evidence_change
 after insert or update on public.organization_verification_documents
 for each row execute function public.recompute_organization_trust_after_change();
create trigger trust_recompute_after_provider_event
 after insert on public.organization_verification_provider_events
 for each row execute function public.recompute_organization_trust_after_change();

comment on function public.assess_organization_trust(uuid) is
 'Creates an immutable operational trust snapshot. Authorized organization admins or trusted service-role domain workflows only.';
