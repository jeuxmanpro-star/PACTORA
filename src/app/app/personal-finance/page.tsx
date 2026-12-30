import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PersonalFinanceStudio } from "./personal-finance-studio";
import "./personal-finance.css";

export const dynamic="force-dynamic";
export default async function PersonalFinancePage(){
 let supabase;try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 const {data:entries,error}=await supabase.from("personal_financial_entries")
  .select("id,entry_type,amount_minor,currency_code,category,description,merchant,payment_method,occurred_on,created_at")
  .eq("user_id",auth.user.id).order("occurred_on",{ascending:false}).order("created_at",{ascending:false}).limit(1000);
 return <WorkspaceShell active="personalFinance"><main className="workspace-content">
  {error?<section className="workspace-section"><p className="auth-error">Le journal personnel n’est pas encore initialisé. La migration doit être appliquée à la base de développement.</p></section>:<PersonalFinanceStudio initialEntries={(entries??[]) as never}/>}
 </main></WorkspaceShell>;
}
