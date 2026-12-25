-- Pin every newly added privileged API function to an empty search_path.
alter function public.api_v1_begin_idempotent_request(text,text,text,text,text) set search_path = '';
alter function public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb) set search_path = '';
alter function public.api_v1_create_business_contact(text,text,text,text,text,text,text) set search_path = '';
alter function public.api_v1_create_business_contact_idempotent(text,text,text,text,text,text,text,text,text) set search_path = '';
alter function public.consume_organization_api_rate_limit(text,integer,integer) set search_path = '';
