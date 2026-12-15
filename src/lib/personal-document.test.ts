import { describe, expect, it } from "vitest";
import {
  buildPersonalDocumentStoragePath,
  personalDocumentCategorySchema,
  personalDocumentExpirySchema,
  personalDocumentTitleSchema,
} from "./personal-document";

const userId="10000000-0000-4000-8000-000000000001";
const documentId="20000000-0000-4000-8000-000000000002";
const versionId="30000000-0000-4000-8000-000000000003";

describe("personal document vault contracts",()=>{
  it("builds owner-scoped paths with three immutable UUID levels",()=>{
    expect(buildPersonalDocumentStoragePath({userId,documentId,versionId,filename:"diplome.pdf"}))
      .toBe(`${userId}/${documentId}/${versionId}/diplome.pdf`);
  });
  it("rejects path traversal and invalid identifiers",()=>{
    expect(()=>buildPersonalDocumentStoragePath({userId,documentId,versionId,filename:"../private.pdf"})).toThrow();
    expect(()=>buildPersonalDocumentStoragePath({userId:"not-a-uuid",documentId,versionId,filename:"file.pdf"})).toThrow();
    expect(()=>buildPersonalDocumentStoragePath({userId,documentId,versionId,filename:"folder/file.pdf"})).toThrow();
  });
  it("accepts only the declared personal categories",()=>{
    expect(personalDocumentCategorySchema.safeParse("identity").success).toBe(true);
    expect(personalDocumentCategorySchema.safeParse("payroll_admin").success).toBe(false);
  });
  it("validates bounded titles and ISO calendar date shape",()=>{
    expect(personalDocumentTitleSchema.safeParse("Diplôme du bac").success).toBe(true);
    expect(personalDocumentTitleSchema.safeParse("x").success).toBe(false);
    expect(personalDocumentExpirySchema.safeParse("2027-06-30").success).toBe(true);
    expect(personalDocumentExpirySchema.safeParse("30/06/2027").success).toBe(false);
    expect(personalDocumentExpirySchema.safeParse("2027-02-31").success).toBe(false);
    expect(personalDocumentExpirySchema.safeParse("").success).toBe(true);
  });
});
