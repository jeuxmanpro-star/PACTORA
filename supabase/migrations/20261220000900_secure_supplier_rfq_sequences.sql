-- Internal tenant-scoped number allocator; never expose its rows to client roles.
alter table public.supplier_rfq_sequences enable row level security;
revoke all on table public.supplier_rfq_sequences from public, anon, authenticated;
