import {NextResponse} from "next/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";
async function getAdmin(){const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();return {supabase,user,allowed:user?.app_metadata?.role==="platform_admin"};}
export async function GET(){
 const {user,allowed}=await getAdmin();if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});if(!allowed)return NextResponse.json({error:"Accès réservé aux administrateurs de la plateforme."},{status:403});
 const admin=createSupabaseAdminClient();const {data,error}=await admin.from("marketplace_commerce_policy").select("platform_fee_bps,updated_at").eq("singleton",true).maybeSingle();
 if(error)return NextResponse.json({error:"Lecture de la politique commerciale impossible."},{status:500});
 return NextResponse.json({configured:Boolean(data),platformFeeBps:data?.platform_fee_bps??null,platformFeePercent:data?data.platform_fee_bps/100:null,updatedAt:data?.updated_at??null},{headers:{"Cache-Control":"private, no-store"}});
}
export async function PUT(request:Request){
 const {supabase,user,allowed}=await getAdmin();if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});if(!allowed)return NextResponse.json({error:"Accès réservé aux administrateurs de la plateforme."},{status:403});
 let body:{platformFeePercent?:number};try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 const percent=Number(body.platformFeePercent);
 if(!Number.isFinite(percent)||percent<0||percent>100||Math.abs(percent*100-Math.round(percent*100))>0.000001)return NextResponse.json({error:"La commission doit être comprise entre 0 et 100 %, avec deux décimales maximum."},{status:400});
 const bps=Math.round(percent*100);
 const {error}=await supabase.rpc("set_marketplace_commerce_policy",{p_platform_fee_bps:bps});
 if(error)return NextResponse.json({error:"La politique de commission n’a pas pu être enregistrée."},{status:403});
 return NextResponse.json({success:true,platformFeeBps:bps,platformFeePercent:percent,message:"Politique commerciale enregistrée. Les nouvelles commandes utiliseront ce taux."},{headers:{"Cache-Control":"no-store"}});
}
