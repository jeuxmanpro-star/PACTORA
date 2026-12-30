"use client";
import { useId, type CSSProperties, type ReactNode } from "react";

export type PactoraChartDatum = { label: string; value: number; color?: string };
const COLORS = ["#4722D9","#174FDC","#7185C8","#8B78D5","#3B6F91","#9AA7C5"];
const n = (v:number) => Number.isFinite(v) ? v : 0;
const number = (v:number) => new Intl.NumberFormat("fr-FR",{maximumFractionDigits:1}).format(n(v));
const color = (i:number, c?:string) => c || COLORS[i % COLORS.length]!;
const hidden = "pc-sr-only";
const safeHeight = (value:number) => Math.max(120, Math.min(720, Number.isFinite(value) ? Math.round(value) : 250));
const safeSize = (value:number) => Math.max(40, Math.min(320, Number.isFinite(value) ? Math.round(value) : 112));

function Frame({ label, rows, children }: { label: string; rows: (string | number)[][]; children: ReactNode }) {
  const id = useId();
  return (
    <figure className="pc-frame" aria-labelledby={id}>
      <figcaption id={id} className={hidden}>{label}</figcaption>
      {children}
      <div className={hidden}>
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>{(rows[0] || []).map((value, index) => <th key={index} scope="col">{value}</th>)}</tr>
          </thead>
          <tbody>
            {rows.slice(1).map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((value, columnIndex) => (
                  columnIndex === 0
                    ? <th key={columnIndex} scope="row">{value}</th>
                    : <td key={columnIndex}>{value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function PactoraWaterfallChart({items,ariaLabel,valueFormat=number,height=250}:{items:(PactoraChartDatum&{total?:boolean})[];ariaLabel:string;valueFormat?:(v:number)=>string;height?:number}) {
  if (!items.length) return <PactoraChartState state="empty" />;
  const chartHeight=safeHeight(height);
  let running=0;
  const bars=items.map((item,i)=>{const start=item.total?0:running,end=item.total?n(item.value):running+n(item.value);running=end;return {item,start,end,low:Math.min(start,end),high:Math.max(start,end),i};});
  const min=Math.min(0,...bars.map(x=>x.low)),max=Math.max(1,...bars.map(x=>x.high)),y=(v:number)=>16+(max-v)/(max-min||1)*(chartHeight-48),step=930/Math.max(1,items.length),bw=Math.min(58,step*.58);
  return <Frame label={ariaLabel} rows={[["Étape","Variation","Cumul"],...bars.map(b=>[b.item.label,valueFormat(b.item.value),valueFormat(b.end)])]}>
    <svg viewBox={`0 0 1000 ${chartHeight}`} className="pc-svg" role="img" aria-label={ariaLabel}>{[0,.25,.5,.75,1].map(t=><line key={t} x1="40" x2="985" y1={16+t*(chartHeight-48)} y2={16+t*(chartHeight-48)} className="pc-grid"/>)}
    {bars.map(b=>{const x=48+b.i*step+(step-bw)/2,top=y(b.high),h=Math.max(2,y(b.low)-top);return <g key={b.item.label}><rect x={x} y={top} width={bw} height={h} rx="5" fill={b.item.color||(b.item.total?"#111B38":b.item.value>=0?"#4722D9":"#B45B65")}/><text x={x+bw/2} y={Math.max(12,top-5)} textAnchor="middle" className="pc-value">{valueFormat(b.item.value)}</text><text x={x+bw/2} y={chartHeight-7} textAnchor="middle" className="pc-label">{b.item.label}</text></g>;})}</svg>
  </Frame>;
}

export function PactoraFunnelChart({stages,ariaLabel,valueFormat=number}:{stages:PactoraChartDatum[];ariaLabel:string;valueFormat?:(v:number)=>string}) {
  if (!stages.length) return <PactoraChartState state="empty" />;
  const max=Math.max(1,...stages.map(x=>Math.max(0,n(x.value))));
  const conversion=(current:number,previous:number)=>previous>0?`${Math.round(Math.max(0,n(current))/previous*100)} %`:"—";
  return <Frame label={ariaLabel} rows={[["Étape","Volume","Conversion précédente"],...stages.map((s,i)=>[s.label,valueFormat(s.value),i?conversion(s.value,stages[i-1]!.value):"100 %"])]}>
    <div className="pc-funnel" role="img" aria-label={ariaLabel}>{stages.map((s,i)=><div className="pc-funnel-row" key={s.label}><span>{s.label}</span><div><i style={{width:`${Math.max(0,n(s.value))/max*100}%`,background:color(i,s.color)}}/></div><b>{valueFormat(s.value)}</b><small>{i?conversion(s.value,stages[i-1]!.value):"100 %"}</small></div>)}</div>
  </Frame>;
}

export function PactoraHeatmap({rows,columns,values,ariaLabel,valueFormat=number}:{rows:string[];columns:string[];values:number[][];ariaLabel:string;valueFormat?:(v:number)=>string}) {
  if (!rows.length || !columns.length) return <PactoraChartState state="empty" />;
  const max=Math.max(1,...values.flat().map(n));
  return <Frame label={ariaLabel} rows={[["Catégorie",...columns],...rows.map((r,i)=>[r,...columns.map((_,j)=>valueFormat(values[i]?.[j]??0))])]}>
    <div className="pc-heatmap" role="img" aria-label={ariaLabel} style={{"--pc-columns":columns.length} as CSSProperties}><div className="pc-heatmap-row pc-heatmap-head"><b/>{columns.map(c=><span key={c}>{c}</span>)}</div>
    {rows.map((r,i)=><div className="pc-heatmap-row" key={r}><b>{r}</b>{columns.map((c,j)=>{const v=n(values[i]?.[j]??0);return <span key={c} title={`${r} · ${c}: ${valueFormat(v)}`} style={{backgroundColor:`rgba(71,34,217,${Math.max(0,Math.min(1,v/max))})`,color:v/max>.55?"#fff":"var(--ink,#17191d)"}}>{v?valueFormat(v):"—"}</span>;})}</div>)}</div>
  </Frame>;
}

type Rect={x:number;y:number;w:number;h:number;item:PactoraChartDatum;i:number};
function layoutTreemap(items:PactoraChartDatum[],W:number,H:number):Rect[] {
  const a=items.map((item,i)=>({item,i,area:Math.max(0,n(item.value))})).filter(x=>x.area>0).sort((x,y)=>y.area-x.area),sum=a.reduce((s,x)=>s+x.area,0);
  if(!sum)return [];a.forEach(x=>x.area=x.area/sum*W*H);
  const out:Rect[]=[];let x=0,y=0,w=W,h=H,row:typeof a=[];
  const worst=(r:typeof a,side:number)=>{if(!r.length)return Infinity;const s=r.reduce((v,e)=>v+e.area,0),mx=Math.max(...r.map(e=>e.area)),mn=Math.min(...r.map(e=>e.area));return Math.max(side*side*mx/(s*s),(s*s)/(side*side*mn));};
  const flush=(r:typeof a)=>{const s=r.reduce((v,e)=>v+e.area,0);if(w>=h){const rw=s/h;let cy=y;for(const q of r){const rh=q.area/rw;out.push({x,y:cy,w:rw,h:rh,item:q.item,i:q.i});cy+=rh;}x+=rw;w-=rw;}else{const rh=s/w;let cx=x;for(const q of r){const rw=q.area/rh;out.push({x:cx,y,w:rw,h:rh,item:q.item,i:q.i});cx+=rw;}y+=rh;h-=rh;}};
  for(const q of a){const side=Math.min(w,h);if(!row.length||worst([...row,q],side)<=worst(row,side))row.push(q);else{flush(row);row=[q];}}if(row.length)flush(row);return out;
}
export function PactoraTreemap({items,ariaLabel,valueFormat=number,height=280}:{items:PactoraChartDatum[];ariaLabel:string;valueFormat?:(v:number)=>string;height?:number}) {
  if (!items.length) return <PactoraChartState state="empty" />;
  const chartHeight=safeHeight(height);
  const rects=layoutTreemap(items,1000,chartHeight),total=items.reduce((s,x)=>s+Math.max(0,n(x.value)),0);
  return <Frame label={ariaLabel} rows={[["Catégorie","Valeur","Part"],...items.map(x=>[x.label,valueFormat(x.value),`${Math.round(Math.max(0,x.value)/Math.max(1,total)*100)} %`])]}>
    <svg viewBox={`0 0 1000 ${chartHeight}`} className="pc-svg" role="img" aria-label={ariaLabel}>{rects.map(r=><g key={r.item.label}><rect x={r.x+3} y={r.y+3} width={Math.max(0,r.w-6)} height={Math.max(0,r.h-6)} rx="8" fill={color(r.i,r.item.color)}/>{r.w>110&&r.h>34?<text x={r.x+12} y={r.y+24} className="pc-tile">{r.item.label}</text>:null}{r.w>110&&r.h>56?<text x={r.x+12} y={r.y+44} className="pc-tile-value">{valueFormat(r.item.value)}</text>:null}<title>{r.item.label}: {valueFormat(r.item.value)}</title></g>)}</svg>
  </Frame>;
}

export type PactoraSankeyNode={id:string;label:string;column:number};
export type PactoraSankeyLink={source:string;target:string;value:number;displayValue?:string};
const MAX_SANKEY_COLUMNS = 12;
const MAX_SANKEY_NODES = 120;
const MAX_SANKEY_LINKS = 240;
const MAX_SANKEY_TEXT_LENGTH = 120;

export function PactoraSankey({nodes,links,ariaLabel,valueFormat=number,height=300}:{nodes:PactoraSankeyNode[];links:PactoraSankeyLink[];ariaLabel:string;valueFormat?:(v:number)=>string;height?:number}) {
  // Bound both dimensions before allocating layout arrays; malformed imported data
  // must never turn a chart into an unbounded memory/CPU workload.
  const chartHeight = safeHeight(height);
  const maxNodesPerColumn = Math.max(1, Math.floor((chartHeight - 24 + 12) / 30));
  const nodeCountsByColumn = new Map<number, number>();
  const seenIds = new Set<string>();
  // Cap input cardinality before filtering/layout so imported or generated data
  // cannot create an unbounded number of SVG elements or accessible table rows.
  const safeNodes = nodes.slice(0, MAX_SANKEY_NODES).filter((node): node is PactoraSankeyNode => {
    if (
      !node ||
      typeof node.id !== "string" ||
      !node.id ||
      node.id.length > MAX_SANKEY_TEXT_LENGTH ||
      typeof node.label !== "string" ||
      !node.label ||
      seenIds.has(node.id) ||
      !Number.isInteger(node.column) ||
      node.column < 0 ||
      node.column >= MAX_SANKEY_COLUMNS ||
      (nodeCountsByColumn.get(node.column) ?? 0) >= maxNodesPerColumn
    ) return false;
    seenIds.add(node.id);
    nodeCountsByColumn.set(node.column, (nodeCountsByColumn.get(node.column) ?? 0) + 1);
    return true;
  }).map((node) => ({ ...node, label: node.label.slice(0, MAX_SANKEY_TEXT_LENGTH) }));
  const nodeIds = new Set(safeNodes.map((node) => node.id));
  const safeLinks = links.slice(0, MAX_SANKEY_LINKS).filter((link): link is PactoraSankeyLink =>
    Boolean(
      link &&
      typeof link.source === "string" &&
      typeof link.target === "string" &&
      nodeIds.has(link.source) &&
      nodeIds.has(link.target) &&
      Number.isFinite(link.value) &&
      link.value > 0 &&
      (link.displayValue === undefined || typeof link.displayValue === "string")
    )
  ).map((link) => ({
    ...link,
    displayValue: link.displayValue?.slice(0, MAX_SANKEY_TEXT_LENGTH),
  }));
  if (!safeNodes.length || !safeLinks.length) return <PactoraChartState state="empty" />;

  const cols = Math.max(1, ...safeNodes.map((node) => node.column + 1));
  const outgoing = new Map<string, number>();
  const incoming = new Map<string, number>();
  for (const link of safeLinks) {
    outgoing.set(link.source, (outgoing.get(link.source) || 0) + link.value);
    incoming.set(link.target, (incoming.get(link.target) || 0) + link.value);
  }
  const totals = new Map(safeNodes.map((node) => [node.id, Math.max(outgoing.get(node.id) || 0, incoming.get(node.id) || 0)]));
  const columnGroups = Array.from({ length: cols }, () => [] as PactoraSankeyNode[]);
  for (const node of safeNodes) columnGroups[node.column]!.push(node);

  const largestColumn = Math.max(1, ...columnGroups.map((group) => group.reduce((sum, node) => sum + (totals.get(node.id) || 0), 0)));
  const tallestColumn = Math.max(1, ...columnGroups.map((group) => group.length));
  const scale = Math.min((chartHeight - 24) / largestColumn, (chartHeight - 24) / (18 * tallestColumn));
  const nodeHeight = (id: string) => Math.max(18, (totals.get(id) || 0) * scale);
  const laid: (PactoraSankeyNode & { x: number; y: number; h: number })[] = [];
  for (let column = 0; column < columnGroups.length; column += 1) {
    const group = columnGroups[column]!;
    const gap = 12;
    const totalHeight = group.reduce((sum, node) => sum + nodeHeight(node.id), 0) + gap * Math.max(0, group.length - 1);
    let y = (chartHeight - totalHeight) / 2;
    for (const node of group) {
      const h = nodeHeight(node.id);
      laid.push({ ...node, x: 25 + column * 950 / Math.max(1, cols - 1), y, h });
      y += h + gap;
    }
  }
  const byId = new Map(laid.map((node) => [node.id, node]));
  const columnSpacing = 950 / Math.max(1, cols - 1);
  return <Frame label={ariaLabel} rows={[[ "Origine", "Destination", "Valeur" ], ...safeLinks.map((link) => [byId.get(link.source)?.label || link.source, byId.get(link.target)?.label || link.target, link.displayValue ?? valueFormat(link.value)])]}>
    <svg viewBox={`0 0 1000 ${chartHeight}`} className="pc-svg" role="img" aria-label={ariaLabel}>
      {safeLinks.map((link, index) => {
        const source = byId.get(link.source);
        const target = byId.get(link.target);
        if (!source || !target) return null;
        return <path key={index} d={`M ${source.x + 12} ${source.y + source.h / 2} C ${(source.x + target.x) / 2} ${source.y + source.h / 2}, ${(source.x + target.x) / 2} ${target.y + target.h / 2}, ${target.x} ${target.y + target.h / 2}`} fill="none" stroke={color(index)} strokeWidth={Math.max(2, Math.min(28, link.value * scale))} opacity=".35"><title>{`${source.label} → ${target.label}: ${link.displayValue ?? valueFormat(link.value)}`}</title></path>;
      })}
      {laid.map((node) => {
        // Keep labels inside the SVG even for the final column, and shorten
        // dense multi-column labels without losing the full text in the tooltip.
        const isRightmost = cols > 1 && node.column === cols - 1;
        const labelWidth = isRightmost
          ? Math.min(180, Math.max(32, node.x - 20))
          : Math.min(180, Math.max(32, columnSpacing - 30));
        const maxLabelCharacters = Math.max(4, Math.floor(labelWidth / 7));
        const visibleLabel = node.label.length > maxLabelCharacters
          ? node.label.slice(0, maxLabelCharacters - 1) + "…"
          : node.label;
        return <g key={node.id}>
          <rect x={node.x} y={node.y} width="12" height={node.h} rx="4" fill="#4722D9"/>
          <text
            x={isRightmost ? node.x - 8 : node.x + 18}
            y={node.y + node.h / 2 + 4}
            textAnchor={isRightmost ? "end" : "start"}
            textLength={Math.min(visibleLabel.length * 7, labelWidth)}
            lengthAdjust="spacingAndGlyphs"
            className="pc-label"
          >{visibleLabel}</text>
          <title>{node.label}</title>
        </g>;
      })}
    </svg>
  </Frame>;
}

export function PactoraTimeline({items,ariaLabel}:{items:{id:string;title:string;date:string;description?:string;tone?:"brand"|"success"|"warning"|"danger"}[];ariaLabel:string}) {
  if (!items.length) return <PactoraChartState state="empty" />;
  return <Frame label={ariaLabel} rows={[["Date","Événement","Détail"],...items.map(x=>[x.date,x.title,x.description||"—"])]}><ol className="pc-timeline">{items.map(x=><li key={x.id} data-tone={x.tone||"brand"}><time>{x.date}</time><strong>{x.title}</strong>{x.description&&<p>{x.description}</p>}</li>)}</ol></Frame>;
}

export function PactoraSparkline({values,ariaLabel="Tendance",color:stroke="#4722D9"}:{values:number[];ariaLabel?:string;color?:string}) {
  if (!values.length) return <PactoraChartState state="empty" />;
  const vals=values.map(n),min=Math.min(0,...vals),max=Math.max(1,...vals),range=max-min||1,points=vals.map((v,i)=>[values.length<2?50:i/(values.length-1)*100,28-(v-min)/range*24]),d=points.map((p,i)=>`${i?"L":"M"}${p[0]},${p[1]}`).join(" ");
  return <svg className="pc-sparkline" viewBox="0 0 100 32" role="img" aria-label={ariaLabel}><path d={d} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

export function PactoraProgressRing({value,label,size=112,tone="brand"}:{value:number;label?:string;size?:number;tone?:"brand"|"success"|"warning"|"danger"}) {
  const safeRingSize=safeSize(size);
  const pct=Math.max(0,n(value)*100),shown=Math.min(100,pct),r=(safeRingSize-12)/2,c=2*Math.PI*r;
  return <div className="pc-progress" data-tone={pct>100?"danger":tone} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown)} aria-valuetext={`${Math.round(pct)} %`} style={{width:safeRingSize,height:safeRingSize}}><svg viewBox={`0 0 ${safeRingSize} ${safeRingSize}`} aria-hidden="true"><circle cx={safeRingSize/2} cy={safeRingSize/2} r={r} className="pc-progress-track"/><circle cx={safeRingSize/2} cy={safeRingSize/2} r={r} className="pc-progress-value" strokeDasharray={c} strokeDashoffset={c*(1-shown/100)} transform={`rotate(-90 ${safeRingSize/2} ${safeRingSize/2})`}/></svg><strong>{label||`${Math.round(pct)} %`}</strong></div>;
}

export function PactoraChartState({state,message,action}:{state:"loading"|"empty"|"error";message?:string;action?:ReactNode}) {
  return <div className="pc-chart-state" role={state==="error"?"alert":"status"}><span aria-hidden="true">{state==="loading"?"◌":state==="empty"?"—":"!"}</span><p>{message||({loading:"Chargement des données…",empty:"Aucune donnée à afficher pour cette période.",error:"Impossible de charger ce graphique."}[state])}</p>{action}</div>;
}
