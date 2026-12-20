"use client";
import {useMemo,useState} from "react";
import {formatMinorAmount} from "@/lib/money";
type Item={id:string;label:string;partner:string;dueDate:string;amountMinor:string;direction:"in"|"out";currency:string};
export function CashForecast({items,startingBalance,currency,today}:{items:Item[];startingBalance:string;currency:string;today:string}){
 const [horizon,setHorizon]=useState(13);
 const [view,setView]=useState<"weekly"|"monthly">("weekly");
 const [inFactor,setInFactor]=useState(100);
 const [outFactor,setOutFactor]=useState(100);
 const [delay,setDelay]=useState(0);
 const buckets=useMemo(()=>{
  const count=view==="weekly"?horizon:Math.ceil(horizon/4.33);
  const start=new Date(today+"T12:00:00");
  const result=Array.from({length:count},(_,i)=>{const a=new Date(start);const b=new Date(start);if(view==="weekly"){a.setDate(a.getDate()+i*7);b.setDate(b.getDate()+i*7+6);}else{a.setDate(1);a.setMonth(a.getMonth()+i);b.setTime(a.getTime());b.setMonth(b.getMonth()+1);b.setDate(0);}return {key:i,start:a,end:b,inflow:0,outflow:0,balance:0};});
  for(const item of items){if(!item.dueDate)continue;const d=new Date(item.dueDate+"T12:00:00");d.setDate(d.getDate()+(item.direction==="in"?delay:0));const index=result.findIndex(b=>d>=b.start&&d<=b.end);if(index<0)continue;const value=Number(BigInt(item.amountMinor))*((item.direction==="in"?inFactor:outFactor)/100);if(item.direction==="in")result[index].inflow+=value;else result[index].outflow+=value;}
  let balance=Number(BigInt(startingBalance));for(const b of result){balance+=b.inflow-b.outflow;b.balance=balance;}return result;
 },[items,startingBalance,today,horizon,view,inFactor,outFactor,delay]);
 const min=buckets.reduce((m,b)=>Math.min(m,b.balance),Number(BigInt(startingBalance)));
 const final=buckets.at(-1)?.balance??Number(BigInt(startingBalance));
 const max=Math.max(1,...buckets.flatMap(b=>[b.inflow,b.outflow]));
 const low=Math.min(Number(BigInt(startingBalance)),...buckets.map(b=>b.balance));
 const high=Math.max(Number(BigInt(startingBalance)),...buckets.map(b=>b.balance));
 const balancePoints=buckets.map((b,i)=>{const x=buckets.length===1?50:i/(buckets.length-1)*100;const y=92-((b.balance-low)/Math.max(1,high-low))*78;return x+","+y;}).join(" ");
 const exportCsv=()=>{
  const rows=[
   ["Période","Entrées prévues","Sorties prévues","Solde projeté"],
   ...buckets.map(b=>[b.start.toISOString().slice(0,10),Math.round(b.inflow),Math.round(b.outflow),Math.round(b.balance)])
  ];
  const csv=String.fromCharCode(0xfeff)+rows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(";")).join(String.fromCharCode(13,10));
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement("a");
  anchor.href=url; anchor.download="pactora-prevision-tresorerie.csv";
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  URL.revokeObjectURL(url);
 };
 const dateLabel=(d:Date)=>d.toLocaleDateString("fr-FR",{day:"2-digit",month:"short"});
 return <div className="forecast-workspace">
  <section className="forecast-controls">
   <div><span className="eyebrow">HORIZON</span><div className="forecast-segments">{[4,13,26].map(n=><button key={n} className={horizon===n?"selected":""} aria-pressed={horizon===n} onClick={()=>setHorizon(n)}>{n} semaines</button>)}</div></div>
   <div><span className="eyebrow">GRANULARITÉ</span><div className="forecast-segments"><button className={view==="weekly"?"selected":""} onClick={()=>setView("weekly")}>Semaines</button><button className={view==="monthly"?"selected":""} onClick={()=>setView("monthly")}>Mois</button></div></div>
   <button className="forecast-export" onClick={exportCsv}>Exporter CSV ↓</button>
  </section>
  <section className="forecast-chart-card"><div className="forecast-heading"><div><p className="eyebrow">TRAJECTOIRE DE LIQUIDITÉ</p><h2>Solde projeté</h2></div><strong>{formatMinorAmount(BigInt(Math.round(final)),currency)}</strong></div>
   <div className="forecast-chart">{buckets.map(b=><div className="forecast-period" key={b.key}><div className="forecast-columns"><i className="forecast-in" style={{height:Math.max(2,b.inflow/max*100)+"%"}}/><i className="forecast-out" style={{height:Math.max(2,b.outflow/max*100)+"%"}}/></div><span>{view==="weekly"?dateLabel(b.start):b.start.toLocaleDateString("fr-FR",{month:"short"})}</span><small>{formatMinorAmount(BigInt(Math.round(b.balance)),currency)}</small></div>)}<svg className="forecast-balance-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Courbe du solde cumulé"><polyline points={balancePoints}/></svg></div>
   <div className="forecast-legend"><span><i className="forecast-in"/>Entrées</span><span><i className="forecast-out"/>Sorties</span><span><i className="forecast-balance"/>Solde cumulé</span></div>
  </section>
  <section className="forecast-scenario"><div><p className="eyebrow">SIMULATION « ET SI… »</p><h2>Testez vos hypothèses</h2><p>Ces réglages modifient uniquement la projection affichée. Rien n’est enregistré dans vos comptes.</p></div>
   <label>Encaissements attendus <b>{inFactor}%</b><input type="range" min="50" max="120" step="5" value={inFactor} onChange={e=>setInFactor(Number(e.target.value))}/></label>
   <label>Décaissements attendus <b>{outFactor}%</b><input type="range" min="80" max="150" step="5" value={outFactor} onChange={e=>setOutFactor(Number(e.target.value))}/></label>
   <label>Retard client simulé <b>{delay} jours</b><input type="range" min="0" max="30" step="5" value={delay} onChange={e=>setDelay(Number(e.target.value))}/></label>
  </section>
  <section className="forecast-table-card"><div className="forecast-heading"><div><p className="eyebrow">DÉTAIL PAR PÉRIODE</p><h2>Plan de trésorerie</h2></div><span>{buckets.length} périodes</span></div><div className="forecast-table-wrap"><table><thead><tr><th>Période</th><th>Entrées</th><th>Sorties</th><th>Flux net</th><th>Solde de clôture</th></tr></thead><tbody>{buckets.map(b=><tr key={b.key}><th>{dateLabel(b.start)} – {dateLabel(b.end)}</th><td className="forecast-positive">{formatMinorAmount(BigInt(Math.round(b.inflow)),currency)}</td><td className="forecast-negative">{formatMinorAmount(BigInt(Math.round(b.outflow)),currency)}</td><td>{formatMinorAmount(BigInt(Math.round(b.inflow-b.outflow)),currency)}</td><td><strong>{formatMinorAmount(BigInt(Math.round(b.balance)),currency)}</strong></td></tr>)}</tbody></table></div></section>
  <section className="forecast-risk"><div><p className="eyebrow">ALERTE DE LIQUIDITÉ</p><h3>{min<0?"Risque de solde négatif détecté": "Aucun solde négatif dans ce scénario"}</h3><p>{min<0?"Le scénario actuel fait passer le solde projeté sous zéro. Réexaminez les échéances, les retards et les décaissements.":"Le solde cumulé reste positif sur l’horizon affiché, selon les échéances enregistrées et les hypothèses sélectionnées."}</p></div><strong>{formatMinorAmount(BigInt(Math.round(min)),currency)}<small>Point bas projeté</small></strong></section>
 </div>;
}
