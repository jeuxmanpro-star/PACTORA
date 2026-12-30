import {notFound,redirect} from "next/navigation";
import {WorkspaceShell} from "@/app/app/workspace-shell";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {sendCustomerEmail,saveCommunicationTemplate,deleteCommunicationTemplate} from "./actions";
import "./communications.css";
export const dynamic="force-dynamic";
export default async function CommunicationsPage({params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/auth/sign-in");
 const {data:m}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(m?.status!=="active"||!["owner","admin","manager"].includes(m.role))notFound();
 const {data:org}=await supabase.from("organizations").select("name").eq("id",organizationId).maybeSingle();if(!org)notFound();
 const [{data:contacts},{data:messages},{data:templates}]=await Promise.all([
 supabase.from("business_contacts").select("id,display_name,email,phone").eq("organization_id",organizationId).is("archived_at",null).order("display_name").limit(1000),
 supabase.from("customer_messages").select("id,contact_id,channel,direction,recipient,subject,body,status,provider,error_message,sent_at,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100),
 supabase.from("communication_templates").select("id,name,channel,subject,body,created_at").eq("organization_id",organizationId).order("name")
 ]);
 const ready=Boolean(process.env.RESEND_API_KEY&&process.env.EMAIL_FROM);
 const contactMap=new Map((contacts??[]).map(c=>[c.id,c]));
 return <WorkspaceShell organizationId={organizationId} organizationName={org.name} active="communications" canManageFinance canManageTeam={["owner","admin"].includes(m?.role??"")}>
 <main className="workspace-content communications-page">
 <section className="workspace-intro"><p className="eyebrow">RELATION CLIENT / MESSAGERIE</p><h1>Centre de communication.</h1><p>Préparez vos échanges, envoyez vos e-mails professionnels et conservez chaque interaction dans l'historique de votre organisation.</p></section>
 <section className="communications-status"><div><span className={`communications-dot ${ready ? "is-ready" : "is-off"}`}/><div><strong>Passerelle e-mail · Resend</strong><small>{ready?"Configuration détectée dans l'environnement":"Configuration API à renseigner pour activer l'envoi"}</small></div></div><span className="communications-channel">WhatsApp · À connecter</span></section>
 <div className="communications-layout">
 <section className="communications-compose"><p className="eyebrow">NOUVEAU MESSAGE</p><h2>Envoyer un e-mail</h2><form action={sendCustomerEmail}>
 <input type="hidden" name="organizationId" value={organizationId}/>
 <label>Contact<select name="contactId" id="communication-contact" defaultValue=""><option value="">Saisie libre du destinataire</option>{(contacts??[]).filter(c=>c.email).map(c=><option key={c.id} value={c.id}>{c.display_name} · {c.email}</option>)}</select></label>
 <label>Adresse e-mail<input name="to" type="email" required placeholder="client@entreprise.com"/></label>
 <label>Objet<input name="subject" required maxLength={240} placeholder="Objet de votre message"/></label>
 <label>Modèle<select id="communication-template" defaultValue=""><option value="">Rédiger un message</option>{(templates??[]).filter(t=>t.channel==="email").map(t=><option key={t.id} value={t.id} data-subject={t.subject??""} data-body={t.body}>{t.name}</option>)}</select></label>
 <label>Message<textarea name="body" rows={9} required maxLength={20000} placeholder="Bonjour…"/></label>
 <button type="submit" className="communications-primary">Envoyer l'e-mail ↗</button>
 </form><p className="communications-footnote">Le message est enregistré avant l'envoi. Les échecs et identifiants du fournisseur sont conservés dans l'historique.</p></section>
 <section className="communications-history"><div className="communications-heading"><div><p className="eyebrow">JOURNAL UNIFIÉ</p><h2>Derniers échanges</h2></div><span>{messages?.length??0} messages</span></div>
 {(messages??[]).map(msg=><article className="communications-message" key={msg.id}><div className="communications-message-top"><strong>{msg.subject||"Message WhatsApp"}</strong><span className={"communications-state state-"+msg.status}>{msg.status==="sent"?"Envoyé":msg.status==="failed"?"Échec":msg.status==="delivered"?"Délivré":msg.status==="received"?"Reçu":"En attente"}</span></div><p>{contactMap.get(msg.contact_id??"")?.display_name??msg.recipient}</p><small>{msg.channel.toUpperCase()} · {new Date(msg.sent_at??msg.created_at).toLocaleString("fr-FR")}</small>{msg.error_message&&<small className="communications-error">{msg.error_message}</small>}<details><summary>Voir le contenu</summary><p className="communications-message-body">{msg.body}</p></details></article>)}
 {(!messages||messages.length===0)&&<div className="workspace-empty"><h3>Aucun échange enregistré.</h3><p>Les messages envoyés apparaîtront ici.</p></div>}
 </section></div>
 <section className="communications-templates"><div className="communications-heading"><div><p className="eyebrow">RÉUTILISATION</p><h2>Bibliothèque de modèles</h2></div><span>{templates?.length??0} modèles</span></div>
 <form action={saveCommunicationTemplate} className="communications-template-form"><input type="hidden" name="organizationId" value={organizationId}/><label>Nom<input name="name" required maxLength={100} placeholder="Ex. Relance de facture"/></label><label>Canal<select name="channel"><option value="email">E-mail</option><option value="whatsapp">WhatsApp (modèle de préparation)</option></select></label><label>Objet e-mail<input name="subject" maxLength={240} placeholder="Objet du message"/></label><label>Contenu<textarea name="body" required rows={3} maxLength={10000} placeholder="Bonjour {{client}}, …"/></label><button>Enregistrer le modèle</button></form>
 <div className="communications-template-list">{(templates??[]).map(t=><article key={t.id}><div><strong>{t.name}</strong><span>{t.channel.toUpperCase()} {t.subject?"· "+t.subject:""}</span></div><form action={deleteCommunicationTemplate}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="templateId" value={t.id}/><button aria-label={"Supprimer "+t.name}>Supprimer</button></form></article>)}</div></section>
 <p className="communications-footnote">L'envoi d'e-mails utilise l'API Resend lorsqu'elle est configurée. WhatsApp est en préparation : aucun message WhatsApp n'est envoyé par cette page pour le moment.</p>
 </main>
 <script dangerouslySetInnerHTML={{__html:`document.addEventListener('change',function(e){if(e.target&&e.target.id==='communication-template'){var o=e.target.selectedOptions[0];var f=e.target.form;if(!f)return;f.elements.subject.value=o.dataset.subject||'';f.elements.body.value=o.dataset.body||'';}});document.addEventListener('change',function(e){if(e.target&&e.target.id==='communication-contact'){var o=e.target.selectedOptions[0];var f=e.target.form;if(!f)return;f.elements.to.value=o.textContent.split('·').pop().trim();}});`}}/>
 </WorkspaceShell>;
}
