import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, getUser, from, rpc, revalidate } = vi.hoisted(() => ({
  createClient: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import {
  createCustomAccountingAccount,
  postManualAccountingJournal,
  reverseAccountingJournalEntry,
} from "./actions";

const org = "11111111-1111-4111-8111-111111111111";
const accountA = "22222222-2222-4222-8222-222222222222";
const accountB = "33333333-3333-4333-8333-333333333333";
const journalId = "44444444-4444-4444-8444-444444444444";

function membershipBuilder(result: { data: unknown; error: unknown }) {
  const q = {
    select: vi.fn(() => q),
    eq: vi.fn(() => q),
    maybeSingle: vi.fn(async () => result),
  };
  return q;
}

function manualForm() {
  const form = new FormData();
  form.set("organizationId", org);
  form.set("entryDate", "2026-12-26");
  form.set("currency", "EUR");
  form.set("description", "Écriture manuelle");
  form.set("idempotencyKey", "55555555-5555-4555-8555-555555555555");
  for (const item of [accountA, accountB]) form.append("lineAccountId", item);
  for (const side of ["debit", "credit"]) form.append("lineSide", side);
  for (const amount of ["10,50", "10.50"]) form.append("lineAmount", amount);
  for (const memo of ["", ""]) form.append("lineMemo", memo);
  return form;
}

async function captureRedirect(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    throw new Error("Expected redirect");
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.startsWith("REDIRECT:")) throw error;
    return message.slice("REDIRECT:".length);
  }
}

describe("accounting server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    from.mockReturnValue(membershipBuilder({ data: { role: "manager", status: "active" }, error: null }));
    rpc.mockResolvedValue({ data: "ok", error: null });
    createClient.mockResolvedValue({ auth: { getUser }, from, rpc });
  });

  it("refuses a non-manager before calling any accounting RPC", async () => {
    from.mockReturnValue(membershipBuilder({ data: { role: "viewer", status: "active" }, error: null }));
    const url = await captureRedirect(postManualAccountingJournal(manualForm()));
    expect(url).toBe("/app");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects an unbalanced manual journal before RPC and preserves the currency filter", async () => {
    const form = manualForm();
    form.set("currency", "EUR");
    const unbalanced = new FormData();
    for (const [key, value] of form.entries()) if (key !== "lineAmount") unbalanced.append(key, value);
    unbalanced.append("lineAmount", "10");
    unbalanced.append("lineAmount", "9");
    const url = await captureRedirect(postManualAccountingJournal(unbalanced));
    expect(url).toContain("error=journalUnbalanced");
    expect(url).toContain("currency=EUR");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("posts a validated manual journal through the user-scoped RPC with an idempotency key", async () => {
    const url = await captureRedirect(postManualAccountingJournal(manualForm()));
    expect(rpc).toHaveBeenCalledWith("post_accounting_journal", expect.objectContaining({
      target_organization_id: org,
      target_currency: "EUR",
      target_source_type: "manual",
      target_idempotency_key: "55555555-5555-4555-8555-555555555555",
      target_lines: [
        expect.objectContaining({ side: "debit", amount_minor: "1050" }),
        expect.objectContaining({ side: "credit", amount_minor: "1050" }),
      ],
    }));
    expect(url).toContain("posted=1");
    expect(url).toContain("currency=EUR");
    expect(revalidate).toHaveBeenCalledWith(`/app/${org}/accounting`);
  });

  it("does not report a journal as posted when the database rejects it", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "23514 internal detail" } });
    const url = await captureRedirect(postManualAccountingJournal(manualForm()));
    expect(url).toContain("error=journal");
    expect(url).not.toContain("23514");
    expect(url).not.toContain("posted=1");
  });

  it("creates a custom account with typed class and reverses a journal with a reason", async () => {
    const accountForm = new FormData();
    accountForm.set("organizationId", org);
    accountForm.set("accountCode", "571100");
    accountForm.set("accountName", "Orange Money");
    accountForm.set("accountClass", "5");
    accountForm.set("accountType", "asset");
    accountForm.set("normalSide", "debit");
    const createdUrl = await captureRedirect(createCustomAccountingAccount(accountForm));
    expect(rpc).toHaveBeenCalledWith("create_accounting_account", expect.objectContaining({
      target_code: "571100",
      target_class: 5,
      target_is_postable: true,
    }));
    expect(createdUrl).toContain("accountCreated=1");

    const reverseForm = new FormData();
    reverseForm.set("organizationId", org);
    reverseForm.set("journalId", journalId);
    reverseForm.set("entryDate", "2026-12-26");
    reverseForm.set("reason", "Erreur de compte");
    const reversedUrl = await captureRedirect(reverseAccountingJournalEntry(reverseForm));
    expect(rpc).toHaveBeenCalledWith("reverse_accounting_journal", {
      target_organization_id: org,
      target_journal_id: journalId,
      target_entry_date: "2026-12-26",
      target_reason: "Erreur de compte",
    });
    expect(reversedUrl).toContain("reversed=1");
  });
});
