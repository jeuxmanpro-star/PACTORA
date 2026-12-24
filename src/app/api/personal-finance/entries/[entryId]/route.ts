import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context={params:Promise<{entryId:string}>};
export async function DELETE(_request:Request,{params}:Context){
 const {entryId}=await params;if(!/^[0-9a-f-]{36}$/i.test(entryId))return NextResponse.json({error:"Opération introuvable."},{status:404});
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const {error,count}=await supabase.from("personal_financial_entries").delete({count:"exact"}).eq("id",entryId).eq("user_id",auth.user.id);
 if(error||count===0)return NextResponse.json({error:"Suppression impossible."},{status:404});
 return NextResponse.json({success:true});
}
