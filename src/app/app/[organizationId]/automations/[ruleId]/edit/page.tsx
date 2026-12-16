import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AutomationRuleEditor } from "../../rule-editor";
import styles from "../../rule-editor.module.css";

export const dynamic = "force-dynamic";
type Member = { user_id: string; role: string; display_name: string | null };
type JsonObject = Record<string, unknown>;

export default async function EditAutomationPage({ params }: { params: Promise<{ organizationId: string; ruleId: string }> }) {
  const { organizationId, ruleId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const [{ data: organization }, { data: rule }, { data: memberships }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("automation_rules").select("id,name,description,enabled,current_version_id")
      .eq("id", ruleId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("user_id,role").eq("organization_id", organizationId).eq("status", "active"),
  ]);
  if (!organization || !rule?.current_version_id) notFound();
  const [{ data: version }, profilesResult] = await Promise.all([
    supabase.from("automation_rule_versions").select("trigger_config,condition_tree,actions")
      .eq("id", rule.current_version_id).eq("organization_id", organizationId).maybeSingle(),
    (async () => {
      const userIds = (memberships ?? []).map((member) => member.user_id);
      return userIds.length
        ? supabase.from("profiles").select("user_id,display_name").in("user_id", userIds)
        : { data: [] as { user_id: string; display_name: string | null }[] };
    })(),
  ]);
  if (!version) notFound();
  const profileNames = new Map((profilesResult.data ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const members: Member[] = (memberships ?? []).map((member) => ({
    user_id: member.user_id, role: member.role, display_name: profileNames.get(member.user_id) ?? null,
  }));

  const tree = version.condition_tree as JsonObject;
  const conditionNegate = tree.op === "not";
  const innerTree = conditionNegate && Array.isArray(tree.children) ? tree.children[0] as JsonObject : tree;
  const children = Array.isArray(innerTree?.children) ? innerTree.children as JsonObject[] : [];
  const conditions = children.filter((item) => typeof item.field === "string" && typeof item.operator === "string")
    .map((item) => ({ field: String(item.field), operator: String(item.operator), value: item.value === undefined ? "" : typeof item.value === "string" ? item.value : JSON.stringify(item.value) }));
  const rawActions = Array.isArray(version.actions) ? version.actions as JsonObject[] : [];
  const actions = rawActions.map((item) => ({
    type: String(item.type ?? "create_task") as "create_task" | "in_app_notice" | "request_approval",
    title: String(item.title ?? ""),
    description: String(item.body ?? item.description ?? ""),
    priority: String(item.priority ?? "normal"),
    recipient: String(item.assignee_id ?? item.user_id ?? item.approver_user_id ?? ""),
  }));
  const trigger = version.trigger_config as JsonObject;

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations"
      canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={true}>
      <main className={"workspace-content " + styles.page}>
        <section className="workspace-intro">
          <p className="eyebrow">AUTOMATISATIONS / VERSIONNEMENT</p>
          <h1>Modifier la règle.</h1>
          <p>Chaque enregistrement crée une nouvelle version immuable. L’historique des exécutions conserve la version qui a été utilisée.</p>
        </section>
        <AutomationRuleEditor organizationId={organizationId} members={members} initial={{
          id: rule.id, name: rule.name, description: rule.description ?? "", enabled: rule.enabled,
          eventType: String(trigger.event_type ?? "invoice.issued"), conditionJoin: innerTree?.op === "or" ? "or" : "and", conditionNegate, conditions, actions,
        }} />
      </main>
    </WorkspaceShell>
  );
}
