import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TaskCommentForm, TaskCreateForm, TaskReassignForm, TaskStatusForm } from "./task-forms";
import { isOrganizationTaskOverdue } from "@/lib/organization-task";
import styles from "./tasks.module.css";

export const dynamic = "force-dynamic";
type Member = { user_id: string; display_name: string | null; role: string };
type Task = { id:string; title:string; description:string|null; status:string; priority:string; creator_id:string; assignee_id:string; due_at:string|null; timezone:string; created_at:string; completed_at:string|null; cancelled_at:string|null; linked_object_type:string|null; linked_object_id:string|null };
type TaskComment = { id:string; task_id:string; author_id:string; body:string; created_at:string };
type LinkedOption = { id:string; label:string };
type LinkedRecords = { documents:LinkedOption[]; salesDocuments:LinkedOption[]; contracts:LinkedOption[]; obligations:LinkedOption[]; contacts:LinkedOption[] };
const linkedTypeLabels:Record<string,string>={document:"Document",sales_document:"Document commercial",contract:"Contrat",obligation:"Obligation",contact:"Contact"};
const statusLabels:Record<string,string>={open:"À faire",in_progress:"En cours",blocked:"Bloquée",completed:"Terminée",cancelled:"Annulée"};
const priorityLabels:Record<string,string>={low:"Basse",normal:"Normale",high:"Haute",urgent:"Urgente"};
const priorityOrder:Record<string,number>={urgent:0,high:1,normal:2,low:3};
function formatDue(value:string,timezone:string){const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:timezone}).format(date):"Date invalide";}

export default async function TasksPage({params}:{params:Promise<{organizationId:string}>}) {
  const {organizationId}=await params;
  let supabase; try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
  const {data:auth}=await supabase.auth.getUser(); if(!auth.user)redirect("/auth/sign-in");
  const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active")notFound();
  const canManage=["owner","admin","manager"].includes(membership.role);
  const [{data:organization,error:organizationError},{data:memberships,error:membersError},{data:tasks,error:tasksError},{count:openTaskCount,error:openTaskCountError},{count:overdueTaskCount,error:overdueTaskCountError},{count:completedTaskCount,error:completedTaskCountError},{data:documents},{data:salesDocuments},{data:contracts},{data:obligations},{data:contacts}]=await Promise.all([
    supabase.from("organizations").select("id,name,timezone").eq("id",organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("user_id,role").eq("organization_id",organizationId).eq("status","active").order("role") as unknown as Promise<{data:Array<{user_id:string;role:string}>|null;error:{message:string}|null}>,
    supabase.from("organization_tasks").select("id,title,description,status,priority,creator_id,assignee_id,due_at,timezone,created_at,completed_at,cancelled_at,linked_object_type,linked_object_id").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(200) as unknown as Promise<{data:Task[]|null;error:{message:string}|null}>,
    supabase.from("organization_tasks").select("id",{count:"exact",head:true}).eq("organization_id",organizationId).in("status",["open","in_progress","blocked"]),
    supabase.from("organization_tasks").select("id",{count:"exact",head:true}).eq("organization_id",organizationId).in("status",["open","in_progress","blocked"]).lt("due_at",new Date().toISOString()),
    supabase.from("organization_tasks").select("id",{count:"exact",head:true}).eq("organization_id",organizationId).eq("status","completed"),
    supabase.from("documents").select("id,title,document_type").eq("organization_id",organizationId).eq("status","active").is("archived_at",null).order("created_at",{ascending:false}).limit(100),
    supabase.from("sales_documents").select("id,document_number,document_type").eq("organization_id",organizationId).is("archived_at",null).order("created_at",{ascending:false}).limit(100),
    supabase.from("contracts").select("id,contract_number,title").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100),
    supabase.from("contract_obligations").select("id,title").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100),
    supabase.from("business_contacts").select("id,display_name").eq("organization_id",organizationId).is("archived_at",null).order("display_name").limit(100),
  ]);
  if(organizationError||!organization)notFound();
  const taskIds=(tasks??[]).map(task=>task.id);
  const {data:taskComments}=taskIds.length
    ? await supabase.from("organization_task_comments").select("id,task_id,author_id,body,created_at").in("task_id",taskIds).order("created_at",{ascending:false}).limit(1000) as unknown as {data:TaskComment[]|null}
    : {data:[] as TaskComment[]};
  const commentsByTask=new Map<string,TaskComment[]>();
  for(const comment of taskComments??[]) commentsByTask.set(comment.task_id,[...(commentsByTask.get(comment.task_id)??[]),comment]);
  for(const comments of commentsByTask.values()) comments.reverse();
  const linkedRecords:LinkedRecords={
    documents:(documents??[]).map(item=>({id:item.id,label:item.title})),
    salesDocuments:(salesDocuments??[]).map(item=>({id:item.id,label:item.document_number+" · "+item.document_type})),
    contracts:(contracts??[]).map(item=>({id:item.id,label:item.contract_number+" · "+item.title})),
    obligations:(obligations??[]).map(item=>({id:item.id,label:item.title})),
    contacts:(contacts??[]).map(item=>({id:item.id,label:item.display_name})),
  };
  const linkedRecordNames=new Map<string,string>();
  for(const [type,items] of Object.entries(linkedRecords)) for(const item of items) linkedRecordNames.set(type+":"+item.id,item.label);
  const userIds=(memberships??[]).map(member=>member.user_id);
  const {data:profiles}=userIds.length?await supabase.from("profiles").select("user_id,display_name").in("user_id",userIds):{data:[] as {user_id:string;display_name:string|null}[]};
  const profileNames=new Map((profiles??[]).map(profile=>[profile.user_id,profile.display_name]));
  const activeMembers:Member[]=(memberships??[]).map(member=>({user_id:member.user_id,role:member.role,display_name:profileNames.get(member.user_id)??null}));
  const memberNames=new Map(activeMembers.map(member=>[member.user_id,member.display_name||"Membre de l’équipe"]));
  const rows=[...(tasks??[])].sort((a,b)=>{
    const terminalA=["completed","cancelled"].includes(a.status)?1:0,terminalB=["completed","cancelled"].includes(b.status)?1:0;
    if(terminalA!==terminalB)return terminalA-terminalB;
    const priorityDelta=(priorityOrder[a.priority]??9)-(priorityOrder[b.priority]??9); if(priorityDelta)return priorityDelta;
    if(!a.due_at)return b.due_at?1:0; if(!b.due_at)return -1;
    return new Date(a.due_at).getTime()-new Date(b.due_at).getTime();
  });
  const statsError=Boolean(openTaskCountError||overdueTaskCountError||completedTaskCountError);
  const openCount=statsError?null:openTaskCount??0;
  const overdueCount=statsError?null:overdueTaskCount??0;
  const completedCount=statsError?null:completedTaskCount??0;
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="tasks" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={canManage}>
    <main className={"workspace-content "+styles.page}>
      <section className="workspace-intro"><p className="eyebrow">ORGANISATION / PILOTAGE OPÉRATIONNEL</p><h1>Tâches & responsabilités.</h1><p>Attribuez clairement le travail, suivez les échéances et conservez l’historique des décisions.</p></section>
      {statsError?<p className="auth-error">Les indicateurs exacts des tâches ne sont pas disponibles.</p>:null}
      <section className={styles.metrics} aria-label="Indicateurs des tâches">
        <article><span>À traiter</span><strong>{openCount??"—"}</strong><small>Total exact dans votre périmètre</small></article>
        <article className={overdueCount?styles.warning:""}><span>En retard</span><strong>{overdueCount??"—"}</strong><small>Total exact dans votre périmètre</small></article>
        <article><span>Terminées</span><strong>{completedCount??"—"}</strong><small>Total exact dans votre périmètre</small></article>
        <article><span>Équipe active</span><strong>{activeMembers.length}</strong><small>Membres attribuables</small></article>
      </section>
      {canManage?<section className={"workspace-section "+styles.createSection}>
        <div className="workspace-section-heading"><div><p className="eyebrow">NOUVELLE ACTION</p><h2>Créer une tâche</h2></div><span>Attribution à un membre actif</span></div>
        {membersError?<p className="auth-error">Impossible de charger les membres de l’organisation.</p>:<TaskCreateForm organizationId={organizationId} timezone={organization.timezone||"UTC"} members={activeMembers} linkedRecords={linkedRecords}/>}
      </section>:<section className={"workspace-section "+styles.memberNotice}><p>Vous pouvez faire avancer les tâches qui vous sont attribuées. La création et la réattribution sont réservées aux responsables.</p></section>}
      <section className={"workspace-section "+styles.listSection}>
        <div className="workspace-section-heading"><div><p className="eyebrow">SUIVI DE L’ÉQUIPE</p><h2>Registre des tâches</h2></div><span>{rows.length} affichée(s)</span></div>
        {tasksError?<p className="auth-error">Le registre des tâches n’a pas pu être chargé.</p>:null}
        {!rows.length&&!tasksError?<div className="workspace-empty"><p>Aucune tâche dans cet espace. Les tâches qui vous seront attribuées apparaîtront ici.</p></div>:null}
        <div className={styles.list}>{rows.map(task=>{
          const overdue=isOrganizationTaskOverdue(task.due_at,task.status as "open"|"in_progress"|"blocked"|"completed"|"cancelled");
          return <article className={styles.taskCard} key={task.id}>
            <div className={styles.taskMain}>
              <div className={styles.taskBadges}><span className={styles["priority_"+task.priority]}>{priorityLabels[task.priority]??task.priority}</span><span className={styles["status_"+task.status]}>{statusLabels[task.status]??task.status}</span>{overdue?<span className={styles.overdue}>En retard</span>:null}</div>
              <h3>{task.title}</h3>{task.description?<p>{task.description}</p>:null}
              {task.linked_object_type&&task.linked_object_id?<p className={styles.linkedRecord}>Dossier lié · {linkedTypeLabels[task.linked_object_type]??"Enregistrement"} : <strong>{linkedRecordNames.get((task.linked_object_type==="sales_document"?"salesDocuments":task.linked_object_type==="document"?"documents":task.linked_object_type==="contract"?"contracts":task.linked_object_type==="obligation"?"obligations":"contacts")+":"+task.linked_object_id)??"Enregistrement associé"}</strong></p>:null}
              <div className={styles.meta}><span>Responsable : <strong>{memberNames.get(task.assignee_id)??"Membre inactif"}</strong></span><span>Créée le {new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeZone:organization.timezone||"UTC"}).format(new Date(task.created_at))}</span>{task.due_at?<span className={overdue?styles.dueOverdue:""}>Échéance : {formatDue(task.due_at,task.timezone)}</span>:<span>Sans échéance</span>}</div>
              <section className={styles.discussion} aria-label={"Discussion de la tâche "+task.title}>
                <div className={styles.discussionHeading}><strong>Discussion</strong><span>{(commentsByTask.get(task.id)??[]).length} commentaire(s) chargés</span></div>
                {(commentsByTask.get(task.id)??[]).length?
                  <ol className={styles.commentList}>{(commentsByTask.get(task.id)??[]).map(comment=><li key={comment.id}>
                    <div><strong>{memberNames.get(comment.author_id)??"Membre de l’équipe"}</strong><time dateTime={comment.created_at}>{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:organization.timezone||"UTC"}).format(new Date(comment.created_at))}</time></div>
                    <p>{comment.body}</p>
                  </li>)}</ol>
                  :<p className={styles.emptyDiscussion}>Aucun commentaire pour le moment.</p>}
                {task.status!=="cancelled"?<TaskCommentForm organizationId={organizationId} taskId={task.id}/>:<p className={styles.emptyDiscussion}>La tâche est annulée : la discussion est en lecture seule.</p>}
              </section>
            </div>
            <div className={styles.taskActions}>
              <TaskStatusForm organizationId={organizationId} taskId={task.id} status={task.status} canReopen={canManage}/>
              {canManage&&!["cancelled","completed"].includes(task.status)?<TaskReassignForm organizationId={organizationId} taskId={task.id} assigneeId={task.assignee_id} members={activeMembers}/>:null}
            </div>
          </article>;
        })}</div>
        {rows.length===200?<p className={styles.limit}>Les 200 tâches les plus récentes sont affichées. L’historique complet reste conservé.</p>:null}
      </section>
    </main>
  </WorkspaceShell>;
}
