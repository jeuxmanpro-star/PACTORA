import type {PactManifest} from "@/lib/pact-package";
export {PACT_LIMITS,PactFormatError,importPactPackage,exportPactPackage} from "@/lib/pact-package";
export type {PactManifest,PactAsset,PactPackage} from "@/lib/pact-package";
export const PACT_FORMAT_ID="pactora.document" as const;
export const PACT_FORMAT_VERSION=1;
export const PACT_FORMAT_MIME="application/vnd.pactora.document";
export function createEmptyPactManifest(title:string,kind:string,locale="fr-BF"):PactManifest{
 const now=new Date().toISOString();
 return {format:"pactora.document",formatVersion:1,createdAt:now,producer:{name:"PACTORA",version:"1.0.0"},document:{id:crypto.randomUUID(),title:title.trim().slice(0,240),kind,locale,pages:[{id:crypto.randomUUID(),widthPt:595.28,heightPt:841.89,orientation:"portrait",background:"#FFFFFF"}],elements:[]},assets:[]};
}

export {inspectPactManifest} from "@/lib/pact-validation";
export type {PactValidationIssue,PactValidationReport} from "@/lib/pact-validation";

export { comparePactManifests } from "@/lib/pact-version-diff";
export type { PactVersionComparison, PactElementChange, PactPageChange, PactChangeCategory } from "@/lib/pact-version-diff";
