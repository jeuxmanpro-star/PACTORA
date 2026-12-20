export const PACT_FORMAT_ID="PACTORA.PACT" as const;
export const PACT_FORMAT_VERSION="1.0.0";
export const PACT_FORMAT_MIME="application/vnd.pactora.pact+json";
export type PactBlock={id:string;type:"heading"|"paragraph"|"list"|"table"|"image"|"signature"|"stamp"|"field";data:Record<string,unknown>};
export type PactPackage={format:typeof PACT_FORMAT_ID;version:string;packageId:string;createdAt:string;updatedAt:string;metadata:{title:string;description:string;locale:string;documentType:string;author?:string;tags:string[]};document:{page:{size:"A4"|"A5"|"LETTER"|"LEGAL";orientation:"portrait"|"landscape";unit:"mm"};blocks:PactBlock[]};resources:{id:string;name:string;mimeType:string;dataUrl:string}[]};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown,n:number)=>typeof v==="string"&&v.length<=n;
export function validatePactPackage(v:unknown):{ok:true;value:PactPackage}|{ok:false;error:string}{
 if(!obj(v)||v.format!==PACT_FORMAT_ID)return {ok:false,error:"Signature de format invalide : fichier .PACT attendu."};
 if(typeof v.version!=="string"||!/^1\.\d+\.\d+$/.test(v.version))return {ok:false,error:"Version .PACT non prise en charge."};
 if(!str(v.packageId,100)||!str(v.createdAt,40)||!str(v.updatedAt,40)||!obj(v.metadata)||!str(v.metadata.title,240)||!str(v.metadata.description??"",4000)||!str(v.metadata.locale,20)||!str(v.metadata.documentType,60)||!Array.isArray(v.metadata.tags)||v.metadata.tags.length>40||!v.metadata.tags.every(t=>str(t,60)))return {ok:false,error:"Métadonnées invalides."};
 if(!obj(v.document)||!obj(v.document.page)||!Array.isArray(v.document.blocks)||v.document.blocks.length>10000)return {ok:false,error:"Structure documentaire invalide."};
 const p=v.document.page;if(!["A4","A5","LETTER","LEGAL"].includes(String(p.size))||!["portrait","landscape"].includes(String(p.orientation))||p.unit!=="mm")return {ok:false,error:"Format de page invalide."};
 const types=["heading","paragraph","list","table","image","signature","stamp","field"];
 if(!v.document.blocks.every(b=>obj(b)&&str(b.id,100)&&types.includes(String(b.type))&&obj(b.data)))return {ok:false,error:"Un bloc documentaire est invalide."};
 if(!Array.isArray(v.resources)||v.resources.length>100||!v.resources.every(r=>obj(r)&&str(r.id,100)&&str(r.name,240)&&str(r.mimeType,120)&&str(r.dataUrl,28_000_000)&&String(r.dataUrl).startsWith("data:")))return {ok:false,error:"Ressources embarquées invalides."};
 return {ok:true,value:v as unknown as PactPackage};
}
export function createPactPackage(title:string,description:string,documentType:string):PactPackage{const now=new Date().toISOString();return {format:PACT_FORMAT_ID,version:PACT_FORMAT_VERSION,packageId:crypto.randomUUID(),createdAt:now,updatedAt:now,metadata:{title:title.trim().slice(0,240),description:description.trim().slice(0,4000),locale:"fr-BF",documentType:documentType.slice(0,60),tags:[]},document:{page:{size:"A4",orientation:"portrait",unit:"mm"},blocks:[]},resources:[]};}
export function serializePactPackage(v:PactPackage){const r=validatePactPackage(v);if(!r.ok)throw new Error(r.error);return JSON.stringify(r.value,null,2);}
export function parsePactPackage(s:string):{ok:true;value:PactPackage}|{ok:false;error:string}{if(new TextEncoder().encode(s).byteLength>20*1024*1024)return {ok:false,error:"Fichier trop volumineux (20 Mo maximum)."};let v:unknown;try{v=JSON.parse(s);}catch{return {ok:false,error:"Le fichier n'est pas un paquet JSON .PACT valide."};}return validatePactPackage(v);}
