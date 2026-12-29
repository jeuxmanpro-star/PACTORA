"use client";
import { useEffect } from "react";
import Link from "next/link";
export default function RouteError({error,reset}:{error:Error & {digest?:string};reset:()=>void}) {
 useEffect(()=>{console.error("PACTORA route error",error)},[error]);
 return <main role="alert" aria-live="assertive" style={{minHeight:"100svh",display:"grid",placeItems:"center",padding:"clamp(20px,5vw,48px)",boxSizing:"border-box",background:"radial-gradient(ellipse at 14% 12%,rgba(103,61,230,.12),transparent 38%),var(--surface,#f7f6fc)",color:"var(--foreground,#202034)"}}>
 <section style={{width:"min(100%,580px)",padding:"clamp(26px,6vw,54px)",border:"1px solid var(--border,#e5e0f5)",borderRadius:28,background:"var(--card,#fff)",boxShadow:"0 24px 75px rgba(45,35,100,.09)"}}>
 <Link href="/" style={{display:"inline-flex",alignItems:"center",gap:11,color:"inherit",textDecoration:"none",fontWeight:800,letterSpacing:".13em"}}><span aria-hidden="true" style={{display:"grid",placeItems:"center",width:42,height:42,borderRadius:14,background:"linear-gradient(135deg,#7428f7 0%,#572bf2 58%,#0550e8 100%)",color:"#fff",fontSize:19}}>P</span>PACTORA</Link>
 <p style={{margin:"clamp(30px,6vw,46px) 0 12px",color:"#572bf2",fontSize:11,fontWeight:800,letterSpacing:".16em"}}>ÉCRAN TEMPORAIREMENT INDISPONIBLE</p>
 <h1 style={{margin:0,fontSize:"clamp(32px,7vw,49px)",lineHeight:1.07,letterSpacing:"-.045em"}}>Reprenons là où vous en étiez.</h1>
 <p style={{margin:"18px 0 28px",color:"var(--muted-foreground,#626276)",fontSize:16,lineHeight:1.75}}>Cet écran a rencontré un problème. Réessayez ; si cela persiste, revenez à votre espace de travail.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:12}}>
 <button type="button" onClick={()=>reset()} style={{minHeight:48,padding:"0 22px",border:"1px solid #4520d2",borderRadius:999,background:"linear-gradient(110deg,#7428f7 0%,#572bf2 58%,#0550e8 100%)",color:"#fff",fontWeight:750,cursor:"pointer"}}>Réessayer</button>
 <Link href="/app" style={{display:"inline-flex",alignItems:"center",minHeight:48,padding:"0 22px",border:"1px solid var(--border,#ded9ee)",borderRadius:999,color:"inherit",background:"var(--card,#fff)",textDecoration:"none",fontWeight:700}}>Mon espace</Link></div>
 {error.digest?<p style={{margin:"24px 0 0",color:"#77758b",fontSize:12}}>Référence technique : {error.digest}</p>:null}
 </section></main>;
}
