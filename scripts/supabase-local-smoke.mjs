import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_ANON_KEY from the local Supabase CLI status.");
}

const parsedUrl = new URL(url);
if (!["127.0.0.1", "localhost", "::1"].includes(parsedUrl.hostname) || parsedUrl.port !== "54321") {
  throw new Error("Safety stop: this integration test only accepts the local Supabase API at port 54321.");
}

const createUserClient = () =>
  createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
const password = `Pactora-Local-${randomUUID()}-Aa1!`;
const owner = createUserClient();
const outsider = createUserClient();

async function signUp(client, label, email = `pactora-${label}-${suffix}@example.test`) {
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { full_name: `PACTORA ${label}` } },
  });
  if (error) throw new Error(`Auth sign-up failed for ${label}: ${error.message}`);
  assert(data.user?.id, `Auth did not create the ${label} user.`);
  assert(data.session, `Local email confirmation must be disabled for the ${label} test user.`);
  return data.user.id;
}

const ownerId = await signUp(owner, "owner");
const outsiderId = await signUp(outsider, "outsider");
console.log("PASS Auth: two independent local users signed up.");

const { data: profile, error: profileError } = await owner
  .from("profiles")
  .select("user_id")
  .eq("user_id", ownerId)
  .single();
if (profileError) throw new Error(`Auth profile bootstrap failed: ${profileError.message}`);
assert(profile.user_id === ownerId, "Auth user profile was not bootstrapped.");
console.log("PASS Auth trigger: profile created for a new account.");

const { data: organizationId, error: organizationError } = await owner.rpc("create_organization", {
  organization_name: "PACTORA Local Integration",
  organization_slug: `pactora-local-${suffix}`,
});
if (organizationError) throw new Error(`Organization RPC failed: ${organizationError.message}`);
assert(organizationId, "Organization RPC returned no identifier.");

const { data: ownerOrganizations, error: ownerOrgError } = await owner
  .from("organizations")
  .select("id")
  .eq("id", organizationId);
if (ownerOrgError) throw new Error(`Owner organization query failed: ${ownerOrgError.message}`);
assert(ownerOrganizations?.length === 1, "Organization owner cannot read the organization.");

const { data: outsiderOrganizations, error: outsiderOrgError } = await outsider
  .from("organizations")
  .select("id")
  .eq("id", organizationId);
if (outsiderOrgError) throw new Error(`Outsider RLS query failed: ${outsiderOrgError.message}`);
assert(outsiderOrganizations?.length === 0, "RLS exposed an organization to an unrelated user.");
console.log("PASS RLS: organization is visible to its owner and hidden from an unrelated account.");

const invitee = createUserClient();
const inviteeEmail = `pactora-invitee-${suffix}@example.test`;
const inviteeId = await signUp(invitee, "invitee", inviteeEmail);
const invitationTokenHash = createHash("sha256")
  .update(`pactora-local-invitation-${randomUUID()}`)
  .digest("hex");
const { data: invitation, error: invitationError } = await owner.rpc("create_org_invitation", {
  target_organization_id: organizationId,
  target_email: inviteeEmail,
  target_role: "viewer",
  target_token_hash: invitationTokenHash,
});
if (invitationError) throw new Error(`Invitation creation failed: ${invitationError.message}`);
assert(invitation?.[0]?.invitation_id, "Invitation RPC returned no invitation identifier.");

const { error: wrongIdentityError } = await outsider.rpc("accept_org_invitation", {
  provided_token_hash: invitationTokenHash,
});
assert(wrongIdentityError, "An account using a different email accepted the invitation.");

const { data: acceptedOrganizationId, error: acceptError } = await invitee.rpc("accept_org_invitation", {
  provided_token_hash: invitationTokenHash,
});
if (acceptError) throw new Error(`Invitation acceptance failed: ${acceptError.message}`);
assert(acceptedOrganizationId === organizationId, "Invitation accepted into the wrong organization.");

const { data: viewerOrganization, error: viewerReadError } = await invitee
  .from("organizations")
  .select("id")
  .eq("id", organizationId)
  .single();
if (viewerReadError) throw new Error(`Invited viewer cannot read organization: ${viewerReadError.message}`);
assert(viewerOrganization.id === organizationId, "Invited viewer did not receive organization read access.");

const { error: viewerWriteError } = await invitee.from("business_contacts").insert({
  organization_id: organizationId,
  kind: "customer",
  display_name: "Must remain blocked",
  created_by: inviteeId,
});
assert(viewerWriteError, "A viewer unexpectedly created a business contact.");

const { data: storedInvitation, error: storedInvitationError } = await owner
  .from("organization_invitations")
  .select("status, invited_role")
  .eq("id", invitation[0].invitation_id)
  .single();
if (storedInvitationError) throw new Error(`Invitation audit read failed: ${storedInvitationError.message}`);
assert(storedInvitation.status === "accepted" && storedInvitation.invited_role === "viewer",
  "Invitation lifecycle did not persist the accepted viewer role.");

const { error: replayError } = await invitee.rpc("accept_org_invitation", {
  provided_token_hash: invitationTokenHash,
});
assert(replayError, "An already accepted invitation was replayed successfully.");

const revokedInvitee = createUserClient();
const revokedInviteeEmail = `pactora-revoked-${suffix}@example.test`;
const revokedInviteeId = await signUp(revokedInvitee, "revoked-invitee", revokedInviteeEmail);
const revokedTokenHash = createHash("sha256")
  .update(`pactora-local-revoked-invitation-${randomUUID()}`)
  .digest("hex");
const { data: revokedInvitation, error: revokedCreateError } = await owner.rpc("create_org_invitation", {
  target_organization_id: organizationId,
  target_email: revokedInviteeEmail,
  target_role: "member",
  target_token_hash: revokedTokenHash,
});
if (revokedCreateError) throw new Error(`Revocable invitation creation failed: ${revokedCreateError.message}`);
assert(revokedInvitation?.[0]?.invitation_id, "Revocable invitation RPC returned no identifier.");

const { error: revokeError } = await owner.rpc("revoke_org_invitation", {
  target_organization_id: organizationId,
  target_invitation_id: revokedInvitation[0].invitation_id,
});
if (revokeError) throw new Error(`Invitation revocation failed: ${revokeError.message}`);

const { error: revokedAcceptError } = await revokedInvitee.rpc("accept_org_invitation", {
  provided_token_hash: revokedTokenHash,
});
assert(revokedAcceptError, "A revoked invitation was accepted successfully.");

const { data: revokedMembership, error: revokedMembershipError } = await revokedInvitee
  .from("organization_memberships")
  .select("user_id")
  .eq("organization_id", organizationId)
  .eq("user_id", revokedInviteeId);
if (revokedMembershipError) throw new Error(`Revoked invitee membership check failed: ${revokedMembershipError.message}`);
assert(revokedMembership?.length === 0, "A revoked invitee unexpectedly received organization membership.");

console.log("PASS Invitations: email binding, one-time acceptance, revocation, viewer read access and write denial.");

const { data: contact, error: contactError } = await owner
  .from("business_contacts")
  .insert({
    organization_id: organizationId,
    kind: "customer",
    display_name: "PACTORA Financial Smoke Customer",
    created_by: ownerId,
  })
  .select("id")
  .single();
if (contactError) throw new Error(`Financial smoke contact creation failed: ${contactError.message}`);

const issueDate = new Date().toISOString().slice(0, 10);
const quoteLines = [{
  description: "Financial integration test service",
  quantity: 1,
  unit_price_minor: 25000,
  tax_rate: 0,
}];
const { data: quoteId, error: quoteError } = await owner.rpc("create_sales_document_with_lines", {
  target_organization_id: organizationId,
  target_contact_id: contact.id,
  target_document_number: "AUTO",
  target_document_type: "quote",
  target_currency: "XOF",
  target_issue_date: issueDate,
  target_due_date: null,
  target_notes: "Disposable Supabase financial workflow test",
  target_lines: quoteLines,
});
if (quoteError) throw new Error(`Quote creation failed: ${quoteError.message}`);
assert(quoteId, "Quote creation returned no identifier.");

for (const status of ["sent", "accepted"]) {
  const { error } = await owner
    .from("sales_documents")
    .update({ status })
    .eq("id", quoteId)
    .eq("organization_id", organizationId);
  if (error) throw new Error(`Quote transition to ${status} failed: ${error.message}`);
}

const { data: invoiceId, error: conversionError } = await owner.rpc("convert_accepted_quote_to_invoice", {
  target_organization_id: organizationId,
  target_quote_id: quoteId,
  target_issue_date: issueDate,
  target_due_date: null,
});
if (conversionError) throw new Error(`Accepted quote conversion failed: ${conversionError.message}`);
assert(invoiceId, "Quote conversion returned no invoice identifier.");

const { error: issueInvoiceError } = await owner
  .from("sales_documents")
  .update({ status: "sent" })
  .eq("id", invoiceId)
  .eq("organization_id", organizationId);
if (issueInvoiceError) throw new Error(`Invoice issue failed: ${issueInvoiceError.message}`);

const { error: viewerPaymentError } = await invitee.from("sales_payments").insert({
  organization_id: organizationId,
  sales_document_id: invoiceId,
  amount_minor: 1,
  currency: "XOF",
  payment_date: issueDate,
  method: "cash",
  recorded_by: inviteeId,
});
assert(viewerPaymentError, "A viewer unexpectedly recorded an invoice payment.");

const { data: creditNoteId, error: creditNoteError } = await owner.rpc("create_credit_note_from_invoice", {
  target_organization_id: organizationId,
  target_invoice_id: invoiceId,
  target_issue_date: issueDate,
  target_notes: "Disposable financial smoke credit",
  target_lines: [{
    description: "Commercial credit",
    quantity: 1,
    unit_price_minor: 5000,
    tax_rate: 0,
  }],
});
if (creditNoteError) throw new Error(`Credit note creation failed: ${creditNoteError.message}`);
assert(creditNoteId, "Credit note creation returned no identifier.");

const { error: issueCreditError } = await owner
  .from("sales_documents")
  .update({ status: "sent" })
  .eq("id", creditNoteId)
  .eq("organization_id", organizationId);
if (issueCreditError) throw new Error(`Credit note issuance failed: ${issueCreditError.message}`);

async function recordPayment(amountMinor) {
  const { error } = await owner.from("sales_payments").insert({
    organization_id: organizationId,
    sales_document_id: invoiceId,
    amount_minor: amountMinor,
    currency: "XOF",
    payment_date: issueDate,
    method: "bank_transfer",
    recorded_by: ownerId,
  });
  if (error) throw new Error(`Invoice payment of ${amountMinor} failed: ${error.message}`);
}

await recordPayment(1000);
const { error: viewerRefundError } = await invitee.from("sales_refunds").insert({
  organization_id: organizationId,
  sales_document_id: invoiceId,
  amount_minor: 1,
  currency: "XOF",
  refund_date: issueDate,
  method: "cash",
  recorded_by: inviteeId,
});
assert(viewerRefundError, "A viewer unexpectedly recorded a refund against an invoice with received cash.");

await recordPayment(19000);
const { data: settledInvoice, error: settledError } = await owner
  .from("sales_documents")
  .select("status, total_minor")
  .eq("id", invoiceId)
  .single();
if (settledError) throw new Error(`Settled invoice read failed: ${settledError.message}`);
assert(settledInvoice.total_minor === 25000 && settledInvoice.status === "paid",
  "Issued 5,000 XOF credit plus 20,000 XOF cash did not settle the 25,000 XOF invoice.");

const { error: refundError } = await owner.from("sales_refunds").insert({
  organization_id: organizationId,
  sales_document_id: invoiceId,
  amount_minor: 1000,
  currency: "XOF",
  refund_date: issueDate,
  method: "bank_transfer",
  recorded_by: ownerId,
});
if (refundError) throw new Error(`Invoice refund failed: ${refundError.message}`);

const { data: reopenedInvoice, error: reopenedError } = await owner
  .from("sales_documents")
  .select("status")
  .eq("id", invoiceId)
  .single();
if (reopenedError) throw new Error(`Reopened invoice read failed: ${reopenedError.message}`);
assert(reopenedInvoice.status === "partially_paid",
  "A refund did not reopen the previously paid invoice to partially_paid.");

await recordPayment(1000);
const { data: finalInvoice, error: finalInvoiceError } = await owner
  .from("sales_documents")
  .select("status")
  .eq("id", invoiceId)
  .single();
if (finalInvoiceError) throw new Error(`Final invoice read failed: ${finalInvoiceError.message}`);
assert(finalInvoice.status === "paid", "A later payment did not settle the reopened invoice.");

const { data: refundRows, error: refundReadError } = await owner
  .from("sales_refunds")
  .select("amount_minor")
  .eq("sales_document_id", invoiceId);
if (refundReadError) throw new Error(`Refund ledger read failed: ${refundReadError.message}`);
assert(refundRows?.length === 1 && Number(refundRows[0].amount_minor) === 1000,
  "The append-only refund ledger did not preserve the expected refund.");


console.log("PASS Financial workflow: quote acceptance, one-time invoice conversion, credit note, payment, refund reopening and final settlement.");

const { data: supplier, error: supplierError } = await owner
  .from("business_contacts")
  .insert({
    organization_id: organizationId,
    kind: "supplier",
    display_name: "PACTORA Local Smoke Supplier",
    created_by: ownerId,
  })
  .select("id")
  .single();
if (supplierError) throw new Error(`Expense supplier creation failed: ${supplierError.message}`);

const { data: expenseId, error: expenseError } = await owner.rpc("create_expense_with_lines", {
  target_organization_id: organizationId,
  target_supplier_contact_id: supplier.id,
  target_category: "supplies",
  target_description: "Local office supplies expense",
  target_issue_date: issueDate,
  target_due_date: issueDate,
  target_currency: "XOF",
  target_notes: "Disposable outgoing payment test",
  target_lines: [
    { description: "Paper", quantity: 2, unit_price_minor: 5000, tax_rate: 0 },
    { description: "Ink", quantity: 1, unit_price_minor: 5000, tax_rate: 0 },
  ],
});
if (expenseError) throw new Error(`Expense creation failed: ${expenseError.message}`);
assert(expenseId, "Expense creation returned no identifier.");

const { data: expenseDraft, error: expenseReadError } = await owner
  .from("expenses")
  .select("expense_number, status, total_minor")
  .eq("id", expenseId)
  .single();
if (expenseReadError) throw new Error(`Expense draft read failed: ${expenseReadError.message}`);
assert(expenseDraft.status === "draft" && Number(expenseDraft.total_minor) === 15000
  && /^DEP-\\d{4}-\\d{5}$/.test(expenseDraft.expense_number),
  "Expense numbering or database-derived total is incorrect.");

const { error: viewerApproveError } = await invitee.rpc("approve_expense", {
  target_organization_id: organizationId,
  target_expense_id: expenseId,
});
assert(viewerApproveError, "A viewer unexpectedly approved an expense.");

const { error: viewerOutgoingPaymentError } = await invitee.rpc("record_expense_payment", {
  target_organization_id: organizationId,
  target_expense_id: expenseId,
  target_amount_minor: 1,
  target_payment_date: issueDate,
  target_method: "cash",
  target_reference: null,
  target_notes: null,
});
assert(viewerOutgoingPaymentError, "A viewer unexpectedly recorded an outgoing payment.");

const { error: approveExpenseError } = await owner.rpc("approve_expense", {
  target_organization_id: organizationId,
  target_expense_id: expenseId,
});
if (approveExpenseError) throw new Error(`Expense approval failed: ${approveExpenseError.message}`);

const { data: firstExpensePayment, error: firstExpensePaymentError } = await owner.rpc("record_expense_payment", {
  target_organization_id: organizationId,
  target_expense_id: expenseId,
  target_amount_minor: 5000,
  target_payment_date: issueDate,
  target_method: "mobile_money",
  target_reference: "LOCAL-EXP-001",
  target_notes: "First instalment",
});
if (firstExpensePaymentError) throw new Error(`First outgoing payment failed: ${firstExpensePaymentError.message}`);
assert(firstExpensePayment, "First outgoing payment returned no identifier.");

const { data: partiallyPaidExpense, error: partialExpenseReadError } = await owner
  .from("expenses")
  .select("status")
  .eq("id", expenseId)
  .single();
if (partialExpenseReadError) throw new Error(`Partially paid expense read failed: ${partialExpenseReadError.message}`);
assert(partiallyPaidExpense.status === "partially_paid", "Outgoing instalment did not set partially_paid status.");

const { error: finalExpensePaymentError } = await owner.rpc("record_expense_payment", {
  target_organization_id: organizationId,
  target_expense_id: expenseId,
  target_amount_minor: 10000,
  target_payment_date: issueDate,
  target_method: "bank_transfer",
  target_reference: "LOCAL-EXP-002",
  target_notes: "Final instalment",
});
if (finalExpensePaymentError) throw new Error(`Final outgoing payment failed: ${finalExpensePaymentError.message}`);

const { data: paidExpense, error: paidExpenseReadError } = await owner
  .from("expenses")
  .select("status")
  .eq("id", expenseId)
  .single();
if (paidExpenseReadError) throw new Error(`Paid expense read failed: ${paidExpenseReadError.message}`);
assert(paidExpense.status === "paid", "Final outgoing payment did not settle the expense.");

const { data: outgoingRows, error: outgoingReadError } = await owner
  .from("expense_payments")
  .select("amount_minor")
  .eq("expense_id", expenseId);
if (outgoingReadError) throw new Error(`Outgoing payment ledger read failed: ${outgoingReadError.message}`);
assert(outgoingRows?.length === 2
  && outgoingRows.reduce((sum, row) => sum + Number(row.amount_minor), 0) === 15000,
  "Outgoing payment ledger does not reconcile to the approved expense.");
console.log("PASS Expense workflow: supplier, atomic lines, approval boundary, partial and final outgoing payments.");

const documentId = randomUUID();
const versionId = randomUUID();
const storagePath = `${organizationId}/${documentId}/${versionId}/smoke.txt`;

const { error: documentError } = await owner.from("documents").insert({
  id: documentId,
  organization_id: organizationId,
  title: "Local Storage smoke test",
  document_type: "other",
  created_by: ownerId,
});
if (documentError) throw new Error(`Document metadata insert failed: ${documentError.message}`);

const payload = new Blob(["PACTORA local Supabase integration test"], { type: "text/plain" });
const { error: uploadError } = await owner.storage
  .from("pactora-private-documents")
  .upload(storagePath, payload, { contentType: "text/plain", upsert: false });
if (uploadError) throw new Error(`Private Storage upload failed: ${uploadError.message}`);

const { error: versionError } = await owner.from("document_versions").insert({
  id: versionId,
  document_id: documentId,
  organization_id: organizationId,
  version_number: 1,
  storage_path: storagePath,
  original_filename: "smoke.txt",
  mime_type: "text/plain",
  byte_size: Buffer.byteLength("PACTORA local Supabase integration test"),
  created_by: ownerId,
});
if (versionError) throw new Error(`Document version registration failed: ${versionError.message}`);

const { data: downloaded, error: downloadError } = await owner.storage
  .from("pactora-private-documents")
  .download(storagePath);
if (downloadError) throw new Error(`Authorized private download failed: ${downloadError.message}`);
assert(downloaded?.size > 0, "Authorized download returned an empty object.");

const { data: forbiddenDownload, error: forbiddenError } = await outsider.storage
  .from("pactora-private-documents")
  .download(storagePath);
assert(forbiddenError || !forbiddenDownload, "An unrelated account downloaded a private document.");
console.log("PASS Storage: registered private object downloads for its member and denies an unrelated account.");

console.log("PASS Supabase local smoke suite completed. The local database contains disposable test records; reset it before another isolated run.");
