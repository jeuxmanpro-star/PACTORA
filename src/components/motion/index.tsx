"use client";
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from "react";
type MotionPreference="system"|"full"|"reduced";
type MotionContextValue={preference:MotionPreference;reduced:boolean;setPreference:(value:MotionPreference)=>void};
const MotionContext=createContext<MotionContextValue>({preference:"system",reduced:false,setPreference:()=>{}});
export function PactoraMotionProvider({children}:{children:ReactNode}){const[preference,setPreferenceState]=useState<MotionPreference>("system"),[systemReduced,setSystemReduced]=useState(false);useEffect(()=>{try{const saved=localStorage.getItem("pactora-motion");if(saved==="full"||saved==="reduced")setPreferenceState(saved)}catch{}const query=window.matchMedia("(prefers-reduced-motion: reduce)"),sync=()=>setSystemReduced(query.matches);sync();query.addEventListener("change",sync);return()=>query.removeEventListener("change",sync)},[]);const setPreference=useCallback((value:MotionPreference)=>{setPreferenceState(value);try{if(value==="system")localStorage.removeItem("pactora-motion");else localStorage.setItem("pactora-motion",value)}catch{}document.documentElement.dataset.motion=value},[]);const reduced=preference==="reduced"||(preference==="system"&&systemReduced);useEffect(()=>{document.documentElement.dataset.motion=preference},[preference]);const value=useMemo(()=>({preference,reduced,setPreference}),[preference,reduced,setPreference]);return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>}
export const usePactoraMotion=()=>useContext(MotionContext);
export function PactoraLoader({label="Chargement",size="md"}:{label?:string;size?:"sm"|"md"|"lg"}){return <span className={`pm-loader pm-loader--${size}`} role="status" aria-label={label}><i/><i/><i/></span>}
export function PactoraSkeleton({width="100%",height=16}:{width?:number|string;height?:number}){return <span className="pm-skeleton" aria-hidden="true" style={{width,height}}/>}
export function PactoraStatusBadge({status,children}:{status:"success"|"warning"|"danger"|"info"|"neutral";children:ReactNode}){return <span className={`pm-status pm-status--${status}`}><i/>{children}</span>}
export function PactoraKpi({label,value,delta,trend="neutral"}:{label:string;value:string|number;delta?:string;trend?:"up"|"down"|"neutral"}){return <article className="pm-kpi"><span>{label}</span><strong>{value}</strong>{delta&&<small className={`pm-delta pm-delta--${trend}`}>{trend==="up"?"↗":trend==="down"?"↘":"•"} {delta}</small>}</article>}
type Point={label:string;value:number};const format=(n:number)=>new Intl.NumberFormat("fr-FR").format(Number.isFinite(n)?n:0);
export function PactoraLineChart({data,label="Évolution"}:{data:Point[];label?:string}){const values=data.map(p=>Number.isFinite(p.value)?p.value:0),min=Math.min(0,...values),max=Math.max(1,...values),range=max-min||1,points=values.map((n,i)=>[18+(data.length<2?0:i*264/(data.length-1)),12+(1-(n-min)/range)*150]),path=points.map((p,i)=>`${i?"L":"M"}${p[0]},${p[1]}`).join(" ");return <figure className="pm-chart"><figcaption>{label}</figcaption><svg viewBox="0 0 300 190" role="img" aria-label={data.map(p=>p.label+" "+format(p.value)).join(", ")}>{[50,100,150].map(y=><line key={y} x1="18" x2="282" y1={y} y2={y} className="pm-chart__grid"/>)}<path d={path} fill="none" stroke="var(--pm-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="pm-chart__path"/>{points.map((p,i)=><circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill="var(--pm-panel)" stroke="var(--pm-accent)" strokeWidth="2"/>)}</svg><div className="pm-chart__labels"><span>{data[0]?.label}</span><span>{data.at(-1)?.label}</span></div></figure>}
export function PactoraBarChart({data,label="Répartition"}:{data:Point[];label?:string}){const max=Math.max(1,...data.map(p=>p.value));return <figure className="pm-chart"><figcaption>{label}</figcaption><div className="pm-bars">{data.map((p,i)=><div className="pm-bar-row" key={p.label}><span>{p.label}</span><div className="pm-bar-track"><i style={{width:`${Math.max(0,p.value)/max*100}%`,animationDelay:`${i*45}ms`}}/></div><b>{format(p.value)}</b></div>)}</div></figure>}
export function PactoraDonutChart({data,label="Répartition"}:{data:{label:string;value:number;color:string}[];label?:string}){const total=data.reduce((s,p)=>s+Math.max(0,p.value),0);let cursor=0;return <div className="pm-donut-wrap"><svg width="150" height="150" viewBox="0 0 120 120" role="img" aria-label={label}>{data.map((p,i)=>{const share=total?Math.max(0,p.value)/total*100:0,start=cursor;cursor+=share;return <circle key={i} cx="60" cy="60" r="46" fill="none" stroke={p.color} strokeWidth="13" strokeDasharray={`${share*2.89} 289`} strokeDashoffset={-start*2.89} transform="rotate(-90 60 60)"/>})}<text x="60" y="58" textAnchor="middle" className="pm-donut__total">{format(total)}</text><text x="60" y="72" textAnchor="middle" className="pm-donut__caption">TOTAL</text></svg><ul className="pm-legend">{data.map(p=><li key={p.label}><i style={{background:p.color}}/><span>{p.label}</span><b>{total?Math.round(p.value/total*100):0}%</b></li>)}</ul></div>}
export function PactoraToast({title,message,tone="success",onClose}:{title:string;message?:string;tone?:"success"|"error"|"info";onClose?:()=>void}){return <div className={`pm-toast pm-toast--${tone}`} role={tone==="error"?"alert":"status"}><b>{tone==="success"?"✓":tone==="error"?"!":"i"}</b><span><strong>{title}</strong>{message&&<small>{message}</small>}</span>{onClose&&<button onClick={onClose} aria-label="Fermer">×</button>}</div>}

export {
  PactoraWaterfallChart,
  PactoraFunnelChart,
  PactoraHeatmap,
  PactoraTreemap,
  PactoraSankey,
  PactoraTimeline,
  PactoraSparkline,
  PactoraProgressRing,
  PactoraChartState,
  type PactoraChartDatum,
  type PactoraSankeyNode,
  type PactoraSankeyLink,
} from "./chart-suite";

export { PactoraSplash } from "./splash";
