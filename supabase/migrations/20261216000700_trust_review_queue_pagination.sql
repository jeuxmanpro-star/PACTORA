-- Support stable server-side paging for the institutional trust review queue.
create index if not exists organization_verification_documents_review_page_idx
 on public.organization_verification_documents(created_at asc,id asc);
