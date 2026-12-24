import { describe, expect, it } from "vitest";
import {
  createPublicFormSlug,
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

  it("generates an unguessable-format public slug", () => {
    expect(createPublicFormSlug()).toMatch(/^[a-f0-9]{36}$/);
  });
});
