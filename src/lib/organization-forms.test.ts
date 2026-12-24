import { describe, expect, it } from "vitest";
import {
  createPublicFormSlug,
  evaluateFormCondition,
  getVisibleFormFields,
  validateOrganizationFormAnswers,
  validateOrganizationFormSchema,
} from "./organization-forms";

const schema = {
  version: 1,
  fields: [
    { id: "name", type: "text", label: "Nom", required: true },
    { id: "email", type: "email", label: "E-mail", required: false },
    { id: "kind", type: "single_choice", label: "Type", required: true, options: ["Client", "Fournisseur"] },
    { id: "topics", type: "multiple_choice", label: "Sujets", required: false, options: ["Prix", "Qualité"] },
  ],
};

describe("organization form schema", () => {
  it("accepts a valid versioned schema", () => {
    expect(validateOrganizationFormSchema(schema)).toEqual(schema);
  });

  it("rejects duplicate or malformed field identifiers", () => {
    expect(validateOrganizationFormSchema({ version: 1, fields: [
      { id: "same", type: "text", label: "A", required: false },
      { id: "same", type: "text", label: "B", required: false },
    ] })).toBeNull();
  });

  it("rejects unsupported question types and excessive field counts", () => {
    expect(validateOrganizationFormSchema({ version: 1, fields: [
      { id: "x", type: "script", label: "X", required: false },
    ] })).toBeNull();
    expect(validateOrganizationFormSchema({ version: 1, fields: Array.from({ length: 51 }, (_, i) => ({
      id: `q_${i}`, type: "text", label: "Question", required: false,
    })) })).toBeNull();
  });

  it("validates required fields, e-mail and choice membership", () => {
    const valid = validateOrganizationFormSchema(schema);
    expect(valid).not.toBeNull();
    expect(validateOrganizationFormAnswers(valid!, { name: "Ada", email: "ada@example.com", kind: "Client", topics: ["Prix"] })).not.toBeNull();
    expect(validateOrganizationFormAnswers(valid!, { email: "not-an-email", kind: "Autre" })).toBeNull();
    expect(validateOrganizationFormAnswers(valid!, { name: "Ada", kind: "Client", extra: "unexpected" })).toBeNull();
  });

  it("requires at least one selection for a required multi-choice question", () => {
    const requiredMulti = validateOrganizationFormSchema({ version: 1, fields: [
      { id: "topics", type: "multiple_choice", label: "Sujets", required: true, options: ["A", "B"] },
    ] });
    expect(validateOrganizationFormAnswers(requiredMulti!, { topics: [] })).toBeNull();
    expect(validateOrganizationFormAnswers(requiredMulti!, { topics: ["A"] })).toEqual({ topics: ["A"] });
  });

  it("supports ordered pages and conditional question visibility", () => {
    const conditional = validateOrganizationFormSchema({
      version: 1,
      pages: [{ id: "intro", title: "Introduction" }, { id: "details", title: "Détails" }],
      fields: [
        { id: "kind", type: "single_choice", label: "Type", required: true, options: ["Entreprise", "Particulier"], pageId: "intro" },
        { id: "company", type: "text", label: "Nom de l’entreprise", required: true, pageId: "details", visibleWhen: { fieldId: "kind", operator: "equals", value: "Entreprise" } },
      ],
    });
    expect(conditional).not.toBeNull();
    expect(getVisibleFormFields(conditional!, { kind: "Particulier" }).map((field) => field.id)).toEqual(["kind"]);
    expect(getVisibleFormFields(conditional!, { kind: "Entreprise" }).map((field) => field.id)).toEqual(["kind", "company"]);
    expect(validateOrganizationFormAnswers(conditional!, { kind: "Particulier" })).toEqual({ kind: "Particulier" });
    expect(validateOrganizationFormAnswers(conditional!, { kind: "Entreprise", company: "PACTORA" })).toEqual({ kind: "Entreprise", company: "PACTORA" });
  });

  it("rejects a condition that references a later or unknown field", () => {
    expect(validateOrganizationFormSchema({ version: 1, fields: [
      { id: "first", type: "text", label: "Premier", required: false, visibleWhen: { fieldId: "later", operator: "answered" } },
      { id: "later", type: "text", label: "Suivant", required: false },
    ] })).toBeNull();
  });

  it("evaluates condition operators safely", () => {
    expect(evaluateFormCondition({ fieldId: "choice", operator: "contains", value: "B" }, { choice: ["A", "B"] })).toBe(true);
    expect(evaluateFormCondition({ fieldId: "name", operator: "answered" }, { name: "Ada" })).toBe(true);
    expect(evaluateFormCondition({ fieldId: "name", operator: "answered" }, { name: "" })).toBe(false);
  });

  it("validates phone, web URL, ISO date and bounded rating answers", () => {
    const extended = validateOrganizationFormSchema({ version: 1, fields: [
      { id: "phone", type: "phone", label: "Téléphone", required: true },
      { id: "site", type: "url", label: "Site web", required: false },
      { id: "birthday", type: "date", label: "Date", required: false },
      { id: "score", type: "rating", label: "Note", required: true, ratingMax: 7 },
    ] });
    expect(extended).not.toBeNull();
    expect(validateOrganizationFormAnswers(extended!, { phone: "+226 70 12 34 56", site: "https://pactora.app", birthday: "2026-12-24", score: "7" })).not.toBeNull();
    expect(validateOrganizationFormAnswers(extended!, { phone: "       ", site: "javascript:alert(1)", birthday: "2026-02-31", score: "8" })).toBeNull();
    expect(validateOrganizationFormSchema({ version: 1, fields: [
      { id: "score", type: "rating", label: "Note", required: true, ratingMax: 20 },
    ] })).toBeNull();
  });

  it("evaluates equality and inequality rules for branching forms", () => {
    expect(evaluateFormCondition({ fieldId: "choice", operator: "equals", value: "Oui" }, { choice: "Oui" })).toBe(true);
    expect(evaluateFormCondition({ fieldId: "choice", operator: "not_equals", value: "Oui" }, { choice: "Non" })).toBe(true);
    expect(evaluateFormCondition({ fieldId: "choice", operator: "contains", value: "Oui" }, { choice: ["Oui", "Peut-être"] })).toBe(true);
  });

  it("generates an unguessable-format public slug", () => {
    expect(createPublicFormSlug()).toMatch(/^[a-f0-9]{36}$/);
  });
});
