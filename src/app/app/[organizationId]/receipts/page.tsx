import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { ReceiptRegister, type ReceiptRegisterRow } from "./receipt-register";

export const dynamic = "force-dynamic";

export default async function OrganizationReceiptsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: membership }, { data: organization }] = await Promise.all([
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
  ]);
  if (membership?.status !== "active" || !organization) notFound();

  const { data: receipts, error } = await supabase.from("payment_receipts")
    .select("id,receipt_number,issue_date,amount_minor,currency,payment_method,payment_reference,document_number,payer_name,issued_at,sales_document_id")
    .eq("organization_id", organizationId)
    .order("issue_date", { ascending: false })
    .order("issued_at", { ascending: false })
    .limit(500);

  const rows: ReceiptRegisterRow[] = (receipts ?? []).map(receipt => ({
    id: receipt.id,
    receiptNumber: receipt.receipt_number,
    issueDate: receipt.issue_date,
    amount: formatMinorAmount(BigInt(String(receipt.amount_minor)), receipt.currency),
    amountMinor: String(receipt.amount_minor),
    currency: receipt.currency,
    method: receipt.payment_method,
    reference: receipt.payment_reference,
    invoiceNumber: receipt.document_number,
    invoiceId: receipt.sales_document_id,
    payerName: receipt.payer_name,
    issuedAt: receipt.issued_at,
  }));
  const totals = new Map<string, bigint>();
  for (const receipt of receipts ?? []) {
    totals.set(receipt.currency, (totals.get(receipt.currency) ?? 0n) + BigInt(String(receipt.amount_minor)));
  }
  const totalSummaries = [...totals.entries()].map(([currency, amount]) => ({
    currency, amount: formatMinorAmount(amount, currency),
  }));

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="receipts"
    canViewAudit={["owner","admin"].includes(membership.role)}
    canManageTeam={["owner","admin"].includes(membership.role)}
    canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <WorkspaceModuleRail organizationId={organizationId} active="receipts" showOperations={["owner","admin"].includes(membership.role)} />
      <section className="workspace-intro">
        <p className="eyebrow">{organization.name} / FINANCES</p>
        <h1>Reçus de paiement.</h1>
        <p>Un registre des encaissements réellement enregistrés. Chaque reçu est un justificatif historique, lié à son paiement et à sa facture.</p>
      </section>
      {error
        ? <section className="workspace-section"><p className="auth-error">Le registre des reçus est indisponible. Vérifiez les politiques d’accès et les migrations de reçus.</p></section>
        : <ReceiptRegister rows={rows} totalCount={rows.length} totalSummaries={totalSummaries} organizationId={organizationId} />}
    </main>
  </WorkspaceShell>;
}
