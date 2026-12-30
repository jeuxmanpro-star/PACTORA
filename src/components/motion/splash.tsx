"use client";
import { useEffect, useState } from "react";
import { PactoraMark } from "@/app/pactora-mark";

/**
 * Lightweight first-visit brand reveal. It never blocks input, is skipped for
 * reduced-motion / data-saver / low-memory devices, and is shown at most once
 * per 30 days. The application is already rendered beneath the overlay.
 */
export function PactoraSplash() {
  const [phase,setPhase]=useState<"hidden"|"enter"|"leave">("hidden");
  useEffect(()=>{
    const root=document.documentElement;
    let explicitReduced = false;
    try {
      explicitReduced = window.localStorage.getItem("pactora-motion") === "reduced";
    } catch {
      // Storage may be unavailable in private browsing contexts.
    }
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches||root.dataset.motion==="reduced"||explicitReduced;
    const nav=window.navigator as Navigator&{connection?:{saveData?:boolean};deviceMemory?:number};
    if(reduced||nav.connection?.saveData||(typeof nav.deviceMemory==="number"&&nav.deviceMemory<=2))return;
    const now=Date.now(),key="pactora-splash-last",session="pactora-splash-session";
    try{
      if(window.sessionStorage.getItem(session))return;
      const last=Number(window.localStorage.getItem(key)||0);
      if(last>0&&now-last<30*24*60*60*1000){window.sessionStorage.setItem(session,"1");return;}
      window.sessionStorage.setItem(session,"1");
      window.localStorage.setItem(key,String(now));
    }catch{
      // Storage can be blocked: still show this one short, non-blocking reveal.
    }
    setPhase("enter");
    const leave=window.setTimeout(()=>setPhase("leave"),1050);
    const hide=window.setTimeout(()=>setPhase("hidden"),1390);
    return()=>{window.clearTimeout(leave);window.clearTimeout(hide);};
  },[]);
  if(phase==="hidden")return null;
  return <div className="pactora-startup-splash" data-phase={phase} aria-hidden="true">
    <div className="pactora-startup-splash__brand"><PactoraMark size={76} animated/><span>PACTORA</span></div>
  </div>;
}
