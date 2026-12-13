"use client";

import { useActionState } from "react";
import {
  createOrganizationInvitationAction,
  revokeOrganizationInvitationAction,
  updateOrganizationMemberAction,
  type TeamActionState,
} from "./team-actions";

type Member = {
  user_id: string;
  display_name: string | null;
  role: string;
  status: string;
  joined_at: string;
};

type Invitation = {
  id: string;
  invited_email: string;
  invited_role: string;
  status: string;
  created_at: string;
  expires_at: string;
};

function MemberAccessForm({ organizationId, member, canManage }: {
  organizationId: string;
  member: Member;
  canManage: boolean;
}) {
  const [state, action, pending] = useActionState(updateOrganizationMemberAction, {} as TeamActionState);
  const protectedRole = member.role === "owner" || member.role === "admin";
  const isSelf = !canManage;

  return (
    <div className="team-member-access">
      <form action={action} className="team-member-form">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="userId" value={member.user_id} />
        <label>
          <span className="sr-only">Rôle de {member.display_name ?? "ce membre"}</span>
          <select name="role" defaultValue={member.role} disabled={protectedRole || isSelf}>
            <option value="owner" disabled>Propriétaire</option>
            <option value="admin" disabled>Administrateur</option>
            <option value="manager">Gestionnaire</option>
            <option value="member">Membre</option>
            <option value="viewer">Lecteur</option>
          </select>
        </label>
        <label>
          <span className="sr-only">État de {member.display_name ?? "ce membre"}</span>
          <select name="status" defaultValue={member.status} disabled={protectedRole || isSelf}>
            <option value="active">Actif</option>
            <option value="suspended">Suspendu</option>
          </select>
        </label>
        <button type="submit" disabled={pending || protectedRole || isSelf}>
          {pending ? "…" : "Appliquer"}
        </button>
      </form>
      {protectedRole && <small className="team-protected-note">Rôle protégé</small>}
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
    </div>
  );
}

function RevokeInvitationForm({ organizationId, invitationId }: { organizationId: string; invitationId: string }) {
  const [state, action, pending] = useActionState(revokeOrganizationInvitationAction, {} as TeamActionState);
  return (
    <form action={action} className="team-revoke-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="invitationId" value={invitationId} />
      <button type="submit" disabled={pending}>{pending ? "…" : "Révoquer"}</button>
      {state.error && <small className="auth-error" role="alert">{state.error}</small>}
      {state.success && <small className="auth-success" role="status">{state.success}</small>}
    </form>
  );
}

export function OrganizationTeamPanel({
  organizationId,
  members,
  invitations,
}: {
  organizationId: string;
  members: Member[];
  invitations: Invitation[];
}) {
  const [inviteState, inviteAction, invitePending] = useActionState(
    createOrganizationInvitationAction,
    {} as TeamActionState,
  );

  return (
    <div className="team-panel-stack">
      <section className="workspace-section team-invite-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">INVITATION SÉCURISÉE</p><h2>Ajouter un collaborateur</h2></div>
          <span>Validité : 7 jours</span>
        </div>
        <form action={inviteAction} className="team-invite-form">
          <input type="hidden" name="organizationId" value={organizationId} />
          <label>Adresse e-mail<input type="email" name="email" required maxLength={254} placeholder="collaborateur@entreprise.com" /></label>
          <label>Rôle initial
            <select name="role" defaultValue="member">
              <option value="manager">Gestionnaire — opérations</option>
              <option value="member">Membre — collaboration</option>
              <option value="viewer">Lecteur — consultation</option>
            </select>
          </label>
          <button type="submit" disabled={invitePending}>{invitePending ? "Génération…" : "Générer le lien d’invitation"}</button>
        </form>
        {inviteState.error && <p className="auth-error" role="alert">{inviteState.error}</p>}
        {inviteState.success && <div className="team-invite-result" role="status">
          <strong>{inviteState.success}</strong>
          {inviteState.invitationUrl && <><a href={inviteState.invitationUrl}>{inviteState.invitationUrl}</a><small>Copiez ce lien et transmettez-le à la personne invitée. PACTORA ne lui envoie pas encore d’e-mail automatiquement.</small></>}
        </div>}
      </section>

      <section className="workspace-section team-members-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">ACCÈS À L’ORGANISATION</p><h2>Membres</h2></div>
          <span>{members.length} compte(s)</span>
        </div>
        <div className="team-member-list">
          {members.map((member) => (
            <article className="team-member-card" key={member.user_id}>
              <span className="organization-mark">{(member.display_name?.slice(0, 1) ?? "M").toUpperCase()}</span>
              <div className="team-member-identity">
                <strong>{member.display_name || "Membre PACTORA"}</strong>
                <small>{member.role === "owner" ? "Propriétaire" : member.role === "admin" ? "Administrateur" : member.role === "manager" ? "Gestionnaire" : member.role === "viewer" ? "Lecteur" : "Membre"} · {member.status === "active" ? "Actif" : member.status === "suspended" ? "Suspendu" : "Invitation en attente"}</small>
                <small>Depuis le {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(member.joined_at))}</small>
              </div>
              <MemberAccessForm organizationId={organizationId} member={member} canManage={member.role !== "owner" && member.role !== "admin"} />
            </article>
          ))}
        </div>
        <p className="team-governance-note">Les rôles propriétaire et administrateur sont protégés dans cette interface. Leur transfert nécessite un processus de gouvernance distinct pour éviter la perte d’accès à l’organisation.</p>
      </section>

      <section className="workspace-section team-pending-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">INVITATIONS SORTANTES</p><h2>Invitations en attente</h2></div>
          <span>{invitations.length} en attente</span>
        </div>
        {invitations.length ? <div className="team-invitation-list">
          {invitations.map((invitation) => (
            <article className="team-invitation-card" key={invitation.id}>
              <div><strong>{invitation.invited_email}</strong><small>{invitation.invited_role === "manager" ? "Gestionnaire" : invitation.invited_role === "viewer" ? "Lecteur" : "Membre"} · expire le {new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(invitation.expires_at))}</small></div>
              <RevokeInvitationForm organizationId={organizationId} invitationId={invitation.id} />
            </article>
          ))}
        </div> : <div className="workspace-empty"><h3>Aucune invitation en attente.</h3><p>Les liens créés apparaîtront ici jusqu’à leur acceptation, leur révocation ou leur expiration.</p></div>}
      </section>
    </div>
  );
}
