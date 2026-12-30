import Link from "next/link";
import {notFound,redirect} from "next/navigation";
import {WorkspaceShell} from "@/app/app/workspace-shell";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {MarketplacePayoutAdminStudio} from "./payout-admin-studio";
export const dynamic="force-dynamic";
export default async function MarketplacePayoutAdminPage({params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;let supabase;try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 const [{data:organization},{data:membership}]=await Promise.all([
  supabase.from("organizations").select("id,name").eq("id",organizationId).maybeSingle(),
  supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle()
 ]);
 if(!organization||membership?.status!=="active")notFound();
 const {data:requests,error}=await supabase.rpc("list_marketplace_creator_payout_requests",{p_limit:100});
 if(error)notFound();
 type PayoutRequestRow={request_id:string;creator_user_id:string;creator_name:string|null;currency:string;amount_minor:number|string;status:string;provider_code:string|null;provider_transfer_ref:string|null;admin_note:string|null;requested_at:string};
 const payoutRows=(requests??[]) as PayoutRequestRow[];
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="marketplace" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
  <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA / MARKETPLACE</p><h1>Reversements créateurs</h1><p>Examen et rapprochement des demandes de reversement du Marketplace.</p><Link href={"/app/"+organizationId+"/marketplace"} className="quiet-button mt-4 inline-flex">Retour au Marketplace</Link></section>
  <MarketplacePayoutAdminStudio organizationId={organizationId} initialRequests={payoutRows.map(item=>({...item,amount_minor:Number(item.amount_minor)}))}/>
  </main>
 </WorkspaceShell>;
}
