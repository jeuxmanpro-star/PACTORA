"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PDFViewer } from "@embedpdf/viewer-react";
import { DocxEditorViewer, useDocxEditor } from "@extend-ai/react-docx";
import { XlsxViewer } from "@extend-ai/react-xlsx";
import { ReactPptxViewer } from "@extend-ai/react-pptx";
import "@extend-ai/react-pptx/styles.css";
import styles from "./document-file-preview.module.css";
import { readPreviewBytes, PreviewSizeLimitError } from "@/lib/preview-bytes";

type Props = { organizationId: string; documentId: string; versionId: string; filename: string; mimeType: string; byteSize: number };
type Kind = "pdf" | "image" | "docx" | "text" | "video" | "audio" | "spreadsheet" | "presentation" | "native" | "unsupported";
const MAX_TEXT_PREVIEW = 2 * 1024 * 1024;
const MAX_IMAGE_PREVIEW = 20 * 1024 * 1024;
const MAX_OFFICE_PREVIEW = 30 * 1024 * 1024;
function getKind(mime: string, filename: string): Kind {
 const ext=filename.split(".").pop()?.toLowerCase()||"";
 if(mime==="application/pdf"||ext==="pdf")return "pdf";
 if(mime.startsWith("image/")||["jpg","jpeg","png","webp"].includes(ext))return "image";
 if(mime==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"||ext==="docx")return "docx";
 if(mime==="text/plain"||["txt","md","json","xml","csv","log"].includes(ext))return "text";
 if(mime.startsWith("video/")||["mp4","webm"].includes(ext))return "video";
 if(mime.startsWith("audio/")||["mp3","wav","ogg"].includes(ext))return "audio";
 if(mime==="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"||["xlsx","xls"].includes(ext))return "spreadsheet";
 if(mime==="application/vnd.openxmlformats-officedocument.presentationml.presentation"||["pptx","ppt"].includes(ext))return "presentation";
 if(mime==="application/vnd.pactora.document"||ext==="pact")return "native";
 return "unsupported";
}
function formatBytes(bytes:number){if(bytes<1024)return bytes+" octets";if(bytes<1024*1024)return (bytes/1024).toFixed(0)+" Ko";return (bytes/1024/1024).toFixed(1)+" Mio";}
function WordPreview({url,filename,byteSize}:{url:string;filename:string;byteSize:number}){
 const editor=useDocxEditor({loadExternalImages:false,loadEmbeddedFonts:false});const [state,setState]=useState<"loading"|"ready"|"error"|"large">("loading");
 useEffect(()=>{let active=true;const controller=new AbortController();if(byteSize>MAX_OFFICE_PREVIEW){setState("large");return()=>{active=false;controller.abort();};}fetch(url,{cache:"no-store",credentials:"same-origin",signal:controller.signal}).then(async response=>{if(!response.ok)throw new Error("Document indisponible");const bytes=await readPreviewBytes(response,MAX_OFFICE_PREVIEW);const file=new File([bytes],filename,{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});await editor.importDocxFile(file);if(active)setState("ready")}).catch(error=>{if(active&&!controller.signal.aborted)setState(error instanceof PreviewSizeLimitError?"large":"error")});return()=>{active=false;controller.abort()}},[url,filename,editor,byteSize]);
 if(state==="loading")return <div className={styles.loading}>Ouverture du document Word…</div>;
 if(state==="large")return <div className={styles.message}>Ce document Word dépasse la limite de prévisualisation de 30 Mio. Téléchargez l’original pour le consulter intégralement.</div>;
 if(state==="error")return <div className={styles.message} role="alert">La prévisualisation Word n’a pas pu être chargée. Le fichier original reste disponible au téléchargement.</div>;
 return <div className={styles.word}><DocxEditorViewer editor={editor} mode="read-only"/></div>;
}
export function DocumentFilePreview({organizationId,documentId,versionId,filename,mimeType,byteSize}:Props){
 const [expanded,setExpanded]=useState(false);const [objectUrl,setObjectUrl]=useState("");const [text,setText]=useState("");const [binary,setBinary]=useState<ArrayBuffer|null>(null);const [state,setState]=useState<"idle"|"loading"|"ready"|"error"|"large">("idle");
 const kind=useMemo(()=>getKind(mimeType,filename),[mimeType,filename]);
 const url=`/app/${organizationId}/files/${documentId}/versions/${versionId}`;
 const load=useCallback(async(force=false)=>{setExpanded(true);if(state!=="idle"&&!force)return;if(force){setObjectUrl((current)=>{if(current)URL.revokeObjectURL(current);return "";});setBinary(null);setText("");}setState("loading");try{if((kind==="spreadsheet"||kind==="presentation")&&byteSize>MAX_OFFICE_PREVIEW){setState("large");return;}if(kind==="spreadsheet"||kind==="presentation"){const response=await fetch(url,{cache:"no-store",credentials:"same-origin"});if(!response.ok)throw new Error("Fichier inaccessible");setBinary(await readPreviewBytes(response,MAX_OFFICE_PREVIEW));setState("ready");return;}if(kind==="text"){if(byteSize>MAX_TEXT_PREVIEW){setState("large");return;}const response=await fetch(url,{cache:"no-store",credentials:"same-origin"});if(!response.ok)throw new Error("Fichier inaccessible");const bytes=await readPreviewBytes(response,MAX_TEXT_PREVIEW);setText(new TextDecoder("utf-8",{fatal:false}).decode(bytes));setState("ready");return;}if(kind==="image"){if(byteSize>MAX_IMAGE_PREVIEW){setState("large");return;}const response=await fetch(url,{cache:"no-store",credentials:"same-origin"});if(!response.ok)throw new Error("Fichier inaccessible");const bytes=await readPreviewBytes(response,MAX_IMAGE_PREVIEW);setObjectUrl(URL.createObjectURL(new Blob([bytes],{type:mimeType||"application/octet-stream"})));setState("ready");return;}if(kind==="video"||kind==="audio"){setState("ready");return;}setState("ready");}catch(error){setState(error instanceof PreviewSizeLimitError?"large":"error")}},[state,kind,byteSize,url,mimeType]);
 useEffect(()=>()=>{if(objectUrl)URL.revokeObjectURL(objectUrl)},[objectUrl]);
 const label:Record<Kind,string>={pdf:"PDF · document paginé",image:"IMAGE · aperçu haute fidélité",docx:"WORD · document mis en page",text:"TEXTE · contenu lisible",video:"VIDÉO · lecture intégrée",audio:"AUDIO · lecteur intégré",spreadsheet:"TABLEUR · fichier Excel",presentation:"PRÉSENTATION · fichier PowerPoint",native:"PACT · document natif PACTORA",unsupported:"FORMAT · aperçu non disponible"};
 return <section className={styles.panel} aria-label="Prévisualisation du fichier">
  <div className={styles.heading}><div><span className={styles.eyebrow}>LECTEUR PACTORA</span><h2>Prévisualisation du fichier</h2><p>{label[kind]} · {formatBytes(byteSize)}</p></div><button type="button" onClick={()=>load(expanded)} className={styles.open}>{expanded?"Recharger l’aperçu":"Ouvrir l’aperçu"} <span aria-hidden="true">↗</span></button></div>
  {expanded&&<div className={styles.stage}>
   {state==="loading"&&<div className={styles.loading}>Préparation de l’aperçu sécurisé…</div>}
   {state==="error"&&<div className={styles.message} role="alert">Le fichier n’a pas pu être chargé. Vérifiez votre accès ou téléchargez la version originale.</div>}
   {state==="large"&&<div className={styles.message}>Ce fichier dépasse la limite de prévisualisation autorisée pour ce lecteur. Téléchargez-le pour le consulter intégralement.</div>}
   {state==="ready"&&kind==="pdf"&&<div className={styles.pdf}><PDFViewer src={url} style={{height:"min(76vh,820px)",width:"100%"}}/></div>}
   {state==="ready"&&kind==="docx"&&<WordPreview url={url} filename={filename} byteSize={byteSize}/>}
   {state==="ready"&&kind==="image"&&<div className={styles.imageStage}><img src={objectUrl} alt={filename} loading="lazy"/></div>}
   {state==="ready"&&kind==="video"&&<div className={styles.mediaStage}><video src={url} controls playsInline preload="metadata"/></div>}
   {state==="ready"&&kind==="audio"&&<div className={styles.audioStage}><div className={styles.audioDisc} aria-hidden="true">♫</div><strong>{filename}</strong><audio src={url} controls preload="metadata"/></div>}
   {state==="ready"&&kind==="text"&&<pre className={styles.text}>{text}</pre>}
   {state==="ready"&&kind==="spreadsheet"&&binary&&<div className={styles.office}><XlsxViewer file={binary} fileName={filename} height={650} readOnly locale="fr-FR" maxFileSizeBytes={30*1024*1024} readOnlyAboveBytes={10*1024*1024}/></div>}{state==="ready"&&kind==="presentation"&&binary&&<div className={styles.office}><ReactPptxViewer source={binary} defaultZoom="fit-width" showThumbnails showToolbar showDiagnostics onWarning={(warning)=>console.warn("PACTORA PPTX preview:",warning.code,warning.message)}/></div>}
   {state==="ready"&&kind==="native"&&<div className={styles.message}>Ce document utilise le format natif PACTORA. Son éditeur dédié est disponible dans l’espace documentaire.</div>}
   {state==="ready"&&kind==="unsupported"&&<div className={styles.message}>Ce format n’est pas encore pris en charge par le lecteur PACTORA. Le fichier original reste intact.</div>}
  </div>}
 </section>;
}