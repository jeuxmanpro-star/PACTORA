"use client";
import { useEffect } from "react";
export default function GlobalError({error,reset}:{error:Error & {digest?:string};reset:()=>void}) {
 useEffect(()=>{console.error("PACTORA global application error",error)},[error]);
 return <html lang="fr"><body style={{margin:0,minHeight:"100vh",background:"radial-gradient(ellipse at 14% 12%,rgba(103,61,230,.16),transparent 38%),radial-gradient(ellipse at 88% 84%,rgba(37,99,235,.12),transparent 42%),#f7f6fc",color:"#191a24",fontFamily:"Arial,sans-serif"}}>
 <main style={{minHeight:"100svh",display:"grid",placeItems:"center",padding:"clamp(20px,5vw,48px)",boxSizing:"border-box"}}>
 <section role="alert" aria-live="assertive" style={{width:"min(100%,580px)",padding:"clamp(26px,6vw,54px)",border:"1px solid #e5e0f5",borderRadius:28,background:"rgba(255,255,255,.96)",boxShadow:"0 28px 90px rgba(45,35,100,.12)"}}>
 <div style={{display:"inline-flex",alignItems:"center",gap:11,color:"#202034",fontWeight:800,letterSpacing:".13em"}}><span aria-hidden="true" style={{display:"grid",placeItems:"center",width:42,height:42,borderRadius:14,background:"linear-gradient(135deg,#673de6 0%,#4d38bd 58%,#1747b9 100%)",color:"#fff",fontSize:19,boxShadow:"0 8px 22px rgba(82,57,190,.24)"}}>P</span>PACTORA</div>
 <p style={{margin:"clamp(30px,6vw,46px) 0 12px",color:"#603bd2",fontSize:11,fontWeight:800,letterSpacing:".16em"}}>INCIDENT INATTENDU</p>
 <h1 style={{margin:0,fontSize:"clamp(32px,7vw,49px)",lineHeight:1.07,letterSpacing:"-.045em"}}>Un instant. On reprend.</h1>
 <p style={{margin:"18px 0 28px",color:"#626276",fontSize:16,lineHeight:1.75}}>Une erreur empêche cet écran de s’afficher correctement. Réessayez ou revenez à l’accueil ; cette erreur ne signifie pas que vos données enregistrées ont été supprimées.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:12}}>
 <button type="button" onClick={()=>reset()} style={{minHeight:48,padding:"0 22px",border:"1px solid #5732c5",borderRadius:999,background:"linear-gradient(110deg,#673de6 0%,#4d38bd 58%,#1747b9 100%)",color:"#fff",fontWeight:750,cursor:"pointer",boxShadow:"0 10px 24px rgba(82,57,190,.2)"}}>Réessayer</button>
 <button type="button" onClick={()=>window.location.assign("/")} style={{minHeight:48,padding:"0 22px",border:"1px solid #ded9ee",borderRadius:999,background:"#fff",color:"#30245e",fontWeight:700,cursor:"pointer"}}>Retour à l’accueil</button></div>
 {error.digest?<p style={{margin:"24px 0 0",color:"#77758b",fontSize:12}}>Référence technique : {error.digest}</p>:null}
 </section></main></body></html>;
}
