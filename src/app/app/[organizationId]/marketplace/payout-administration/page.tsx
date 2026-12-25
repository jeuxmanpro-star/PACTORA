import {notFound,redirect} from "next/navigation";
import {WorkspaceShell} from "@/app/app/workspace-shell";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {MarketplacePayoutAdministration} from "./marketplace-payout-administration";
import {MarketplaceCommercePolicy} from "./marketplace-commerce-policy";
export const dynamic="force-dynamic";
export default async function MarketplacePayoutAdministrationPage({params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;let supabase;try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/auth/sign-in");
 if(user.app_metadata?.role!=="platform_admin")notFound();
 const [{data:organization},{data:membership}]=await Promise.all([
  supabase.from("organizations").select("id,name").eq("id",organizationId).maybeSingle(),
  supabase.from("organization_memberships").select("status,role").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle()
 ]);
 if(!organization||membership?.status!=="active")notFound();
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="marketplace" canManageFinance={true}>
  <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA / MARKETPLACE</p><h1>Administration des reversements</h1><p>Validation des demandes, suivi des transferts et écritures de débit du portefeuille créateur.</p></section><MarketplaceCommercePolicy/><MarketplacePayoutAdministration organizationId={organizationId}/></main>
 </WorkspaceShell>;
}
