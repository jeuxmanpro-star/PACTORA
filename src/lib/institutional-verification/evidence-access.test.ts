import {describe,expect,it} from "vitest";
import {isInstitutionalEvidenceAccessAllowed} from "./evidence-access";
const valid={authenticatedUserId:"reviewer-1",reviewerActive:true,requestedDocumentId:"document-1",
 assignment:{documentId:"document-1",reviewerUserId:"reviewer-1",status:"active"}};
describe("isInstitutionalEvidenceAccessAllowed",()=>{
 it("allows only the active reviewer assigned to the exact document",()=>{
  expect(isInstitutionalEvidenceAccessAllowed(valid)).toBe(true);
 });
 it("denies an unauthenticated request",()=>{
  expect(isInstitutionalEvidenceAccessAllowed({...valid,authenticatedUserId:null})).toBe(false);
 });
 it("denies an inactive reviewer",()=>{
  expect(isInstitutionalEvidenceAccessAllowed({...valid,reviewerActive:false})).toBe(false);
 });
 it("denies a missing assignment",()=>{
  expect(isInstitutionalEvidenceAccessAllowed({...valid,assignment:null})).toBe(false);
 });
 it("denies a released or completed assignment",()=>{
  expect(isInstitutionalEvidenceAccessAllowed({...valid,assignment:{...valid.assignment,status:"released"}})).toBe(false);
 });
 it("denies an assignment for another document",()=>{
  expect(isInstitutionalEvidenceAccessAllowed({...valid,assignment:{...valid.assignment,documentId:"other-document"}})).toBe(false);
 });
 it("denies an assignment belonging to another reviewer",()=>{
  expect(isInstitutionalEvidenceAccessAllowed({...valid,assignment:{...valid.assignment,reviewerUserId:"reviewer-2"}})).toBe(false);
 });
});
