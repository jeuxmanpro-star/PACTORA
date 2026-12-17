export type InstitutionalEvidenceAssignment = {
 documentId:string;
 reviewerUserId:string;
 status:string;
};
export function isInstitutionalEvidenceAccessAllowed(input:{
 authenticatedUserId:string|null;
 reviewerActive:boolean;
 requestedDocumentId:string;
 assignment:InstitutionalEvidenceAssignment|null;
}):boolean {
 const {authenticatedUserId,reviewerActive,requestedDocumentId,assignment}=input;
 return Boolean(
  authenticatedUserId &&
  reviewerActive &&
  assignment &&
  assignment.status==="active" &&
  assignment.documentId===requestedDocumentId &&
  assignment.reviewerUserId===authenticatedUserId
 );
}
