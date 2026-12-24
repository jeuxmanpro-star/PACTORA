-- Harden developer API SECURITY DEFINER functions against caller-controlled search_path.
-- All referenced application objects are schema-qualified in these functions.
alter function public.authenticate_organization_api_key(text) set search_path = '';
alter function public.api_v1_list_organization_forms(text, integer, integer) set search_path = '';
alter function public.api_v1_get_organization_form(text, uuid) set search_path = '';
alter function public.api_v1_list_form_submissions(text, uuid, integer, integer) set search_path = '';
alter function public.api_v1_list_events(text, integer, integer) set search_path = '';
alter function public.api_v1_list_sales_documents(text, integer, integer) set search_path = '';
alter function public.api_v1_get_sales_document(text, uuid) set search_path = '';
alter function public.api_v1_list_business_contacts(text, integer, integer) set search_path = '';
