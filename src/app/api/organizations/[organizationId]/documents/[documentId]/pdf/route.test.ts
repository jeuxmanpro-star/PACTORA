import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

const { createClient, getUser, from } = vi.hoisted(() => ({ createClient: vi.fn(), getUser: vi.fn(), from: vi.fn() }));
vi.mock("../../../../../../../lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
import { GET } from "./route";

const ids = { organizationId: "11111111-1111-4111-8111-111111111111", documentId: "22222222-2222-4222-8222-222222222222" };
const request = new Request("https://pactora.test/pdf");
const call = (params = ids) => GET(request, { params: Promise.resolve(params) });

type Filters = Record<string, unknown>;
const queries: { table: string; filters: Filters }[] = [];
function query(table: string, result: unknown) {
  const filters: Filters = {};
  queries.push({ table, filters });
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn((column: string, value: unknown) => { filters[column] = value; return builder; }),
    order: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
  };
  return builder;
}

const document = { id: ids.documentId, contact_id: "33333333-3333-4333-8333-333333333333", document_number: "FAC/2026 0042", document_type: "invoice", status: "sent", source_document_id: null, credited_invoice_id: null, issue_date: "2026-12-20", due_date: null, currency: "XOF", subtotal_minor: 1000, tax_minor: 180, total_minor: 1180, notes: null };
let tables: Record<string, unknown>;

function assertPrivate(response: Response) {
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
}

describe("téléchargement PDF d'un document commercial", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queries.length = 0;
    tables = {
      sales_documents: { data: document, error: null },
      sales_document_lines: { data: [{ position: 1, description: "Prestation", quantity: 1, unit_price_minor: 1000, tax_rate: 18, line_total_minor: 1180 }], error: null },
      organizations: { data: { name: "Atelier Sahel", legal_name: null, contact_email: null, contact_phone: null, address_line1: null, address_line2: null, city: "Ouagadougou", region: null, postal_code: null, country_code: "BF" }, error: null },
      business_contacts: { data: { display_name: "Client", email: null, phone: null, address: null }, error: null },
    };
    getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    from.mockImplementation((table: string) => query(table, tables[table]));
    createClient.mockResolvedValue({ auth: { getUser }, from });
  });

  it("renvoie un PDF privé en pièce jointe avec un nom de fichier sûr", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="FAC_2026_0042.pdf"');
    assertPrivate(response);
    const pdf = await PDFDocument.load(new Uint8Array(await response.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(1);
  });

  it("restreint chaque lecture à l'organisation de l'URL", async () => {
    await call();
    expect(queries.map(entry => entry.table).sort()).toEqual(["business_contacts", "organizations", "sales_document_lines", "sales_documents"]);
    for (const { table, filters } of queries) {
      expect(filters[table === "organizations" ? "id" : "organization_id"]).toBe(ids.organizationId);
    }
  });

  it("rejette les identifiants malformés avant toute lecture", async () => {
    const response = await call({ ...ids, documentId: "not-a-uuid" });
    expect(response.status).toBe(404);
    expect(createClient).not.toHaveBeenCalled();
    assertPrivate(response);
  });

  it("exige un utilisateur authentifié", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await call();
    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
    assertPrivate(response);
  });

  it("répond 404 pour un document d'une autre organisation ou inexistant", async () => {
    tables.sales_documents = { data: null, error: null };
    const response = await call();
    expect(response.status).toBe(404);
    expect(queries.map(entry => entry.table)).toEqual(["sales_documents"]);
    assertPrivate(response);
  });

  it("ne produit pas de PDF incomplet si les lignes sont illisibles", async () => {
    tables.sales_document_lines = { data: null, error: { message: "secret-detail" } };
    const response = await call();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret-detail");
    assertPrivate(response);
  });

  it("gère une panne ou une configuration absente sans fuite", async () => {
    getUser.mockRejectedValue(new Error("secret-network"));
    const failed = await call();
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("secret-network");
    createClient.mockRejectedValue(new Error("secret-config"));
    const unconfigured = await call();
    expect(unconfigured.status).toBe(503);
    assertPrivate(unconfigured);
  });
});
