import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, getUser, from, revalidate } = vi.hoisted(() => ({
 createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

import { recordDispute, recordPromise, recordReminder, resolveFollowup } from "./actions";

const org = "11111111-1111-4111-8111-111111111111";
const invoiceId = "22222222-2222-4222-8222-222222222222";
const followupId = "33333333-3333-4333-8333-333333333333";

function builder(result: { data?: unknown; error?: unknown }) {
 const q: Record<string, any> = {};
 for (const method of ["select","eq","in","is","insert","update"]) q[method] = vi.fn(() => q);
 q.maybeSingle = vi.fn(async () => result);
 q.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
 return q;
}
function form(documentId = invoiceId) {
 const data = new FormData();
 data.set("organizationId", org); data.set("documentId", documentId);
 data.set("promiseDate", "2027-01-15"); data.set("amountMinor", "6000");
 return data;
}

describe("receivables server actions", () => {
 let inserted: ReturnType<typeof vi.fn>;
 let salesDocumentsCalls: number;
 beforeEach(() => {
  vi.clearAllMocks();
  salesDocumentsCalls = 0;
  getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  inserted = vi.fn();
  from.mockImplementation((table: string) => {
   if (table === "organization_memberships") return builder({ data: { role: "manager", status: "active" } });
   if (table === "sales_documents") {
    salesDocumentsCalls += 1;
    return salesDocumentsCalls === 1
     ? builder({ data: { id: invoiceId, total_minor: "10000", document_type: "invoice", status: "sent" } })
     : builder({ data: [] });
   }
   if (table === "receivable_followups") {
    const q = builder({ data: { id: followupId } });
    q.insert = inserted;
    return q;
   }
   return builder({ data: table === "sales_payments" || table === "sales_refunds" || table === "sales_documents" ? [] : null });
  });
  createClient.mockResolvedValue({ auth: { getUser }, from });
 });

 it("rejects a forged invoice ID before inserting a follow-up", async () => {
  from.mockImplementation((table: string) => table === "organization_memberships"
   ? builder({ data: { role: "manager", status: "active" } })
   : table === "sales_documents" ? builder({ data: null }) : builder({ data: [] }));
  await expect(recordReminder(form("44444444-4444-4444-8444-444444444444"))).rejects.toThrow(/Facture introuvable/);
  expect(inserted).not.toHaveBeenCalled();
 });

 it("rejects a payment promise above the current net balance", async () => {
  const excessive = form(); excessive.set("amountMinor", "11000");
  await expect(recordPromise(excessive)).rejects.toThrow(/dépasse le solde dû/);
  expect(inserted).not.toHaveBeenCalled();
 });

 it("accepts a promise within the net balance and records it for the same tenant", async () => {
  const data = form(); data.set("amountMinor", "6000");
  // A 10,000 invoice less 2,000 paid leaves 8,000 due.
  from.mockImplementation((table: string) => {
   if (table === "organization_memberships") return builder({ data: { role: "manager", status: "active" } });
   if (table === "sales_documents") {
    salesDocumentsCalls += 1;
    return salesDocumentsCalls === 1
     ? builder({ data: { id: invoiceId, total_minor: "10000", document_type: "invoice", status: "sent" } })
     : builder({ data: [] });
   }
   if (table === "sales_payments") return builder({ data: [{ amount_minor: "2000" }] });
   if (table === "receivable_followups") { const q = builder({ data: null }); q.insert = inserted; return q; }
   return builder({ data: [] });
  });
  inserted.mockResolvedValue({ error: null });
  await expect(recordPromise(data)).resolves.toBeUndefined();
  expect(inserted).toHaveBeenCalledWith(expect.objectContaining({
   organization_id: org, sales_document_id: invoiceId, followup_type: "promise", promise_amount_minor: "6000",
  }));
  expect(revalidate).toHaveBeenCalledWith(`/app/${org}/receivables`);
 });

 it("rejects impossible calendar dates and malformed follow-up IDs", async () => {
  const invalidDate = form(); invalidDate.set("promiseDate", "2027-02-30");
  await expect(recordPromise(invalidDate)).rejects.toThrow(/invalide/);
  const invalidFollowup = new FormData(); invalidFollowup.set("organizationId", org); invalidFollowup.set("followupId", "not-a-uuid");
  await expect(resolveFollowup(invalidFollowup)).rejects.toThrow(/invalide/);
 });
});
