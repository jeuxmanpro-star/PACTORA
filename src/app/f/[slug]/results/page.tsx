import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic="force-dynamic";
export default async function PublicFormResultsPage({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;if(!/^[a-f0-9]{36}$/.test(slug))notFound();
 let admin;try{admin=createSupabaseAdminClient();}catch{notFound();}
 const {data:form}=await admin.from("organization_forms").select("id,title,form_schema,status").eq("public_slug",slug).eq("status","published").maybeSingle();
 if(!form)notFound();
 const {data:submissions}=await admin.from("organization_form_submissions").select("answers").eq("form_id",form.id).limit(10000);
 const answers=(submissions??[]).map(row=>row.answers as Record<string,unknown>);
 const total=answers.length;
 const fields=Array.isArray(form.form_schema?.fields)?form.form_schema.fields as Array<{id:string;label:string;type:string;options?:string[]}>:[];
 const results=fields.map(field=>{
  const values=answers.map(a=>a[field.id]).filter(v=>v!==undefined&&v!==null&&v!=="");
  if(field.type==="single_choice"||field.type==="multiple_choice"){
   const counts=new Map<string,number>();
   for(const value of values)for(const choice of(Array.isArray(value)?value:[value]))if(typeof choice==="string")counts.set(choice,(counts.get(choice)??0)+1);
   return {id:field.id,label:field.label,type:"choices" as const,values:(field.options??[]).map(option=>({label:option,count:counts.get(option)??0}))};
  }
  return {id:field.id,label:field.label,type:"text" as const,count:values.length};
 });
 return <main className="mx-auto min-h-screen max-w-3xl px-5 py-12 text-[var(--ink)]"><header className="mb-7 flex items-center justify-between"><span className="text-xs font-extrabold tracking-[.18em]">PACTORA / RÉSULTATS</span><Link href={"/f/"+slug} className="text-xs underline">Retour au formulaire ↗</Link></header><section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-9"><p className="eyebrow">RÉSULTATS PUBLICS</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{form.title}</h1><div className="mt-8 border-b border-[var(--line)] pb-6"><strong className="block text-5xl font-bold tracking-tight">{total}</strong><span className="text-sm text-[var(--muted)]">participation(s) enregistrée(s)</span></div>{results.map(result=><article key={result.id} className="border-b border-[var(--line)] py-6"><h2 className="mb-4 font-semibold">{result.label}</h2>{result.type==="choices"?result.values.map(value=><div key={value.label} className="mb-3"><div className="mb-1 flex justify-between gap-3 text-sm"><span>{value.label}</span><strong>{value.count} <small className="font-normal text-[var(--muted)]">({total?Math.round(value.count/total*100):0} %)</small></strong></div><div className="h-2 overflow-hidden rounded-full bg-[var(--surface-raised,var(--line))]"><div className="h-full rounded-full bg-[#6848d8]" style={{width:(total?value.count/total*100:0)+"%"}}/></div></div>):<p className="text-sm text-[var(--muted)]">{result.count} réponse(s) textuelle(s) reçue(s). Le contenu des réponses libres reste réservé à l’organisateur.</p>}</article>)}{total===0&&<p className="py-6 text-sm text-[var(--muted)]">Aucune réponse n’a encore été enregistrée.</p>}<p className="mt-5 text-xs text-[var(--muted)]">Les résultats présentent uniquement des statistiques agrégées. Les réponses individuelles et les données des participants ne sont pas affichées ici.</p></section></main>;
}
