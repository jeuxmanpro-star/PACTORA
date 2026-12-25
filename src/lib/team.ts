import { z } from "zod";

export const organizationMemberRoleSchema = z.enum(["manager", "member", "viewer"]);
export const organizationMemberStatusSchema = z.enum(["active", "suspended"]);

export const teamInvitationSchema = z.object({
  organizationId: z.string().uuid(),
  email: z.string().trim().email().max(254),
  role: organizationMemberRoleSchema,
});

export const teamMemberUpdateSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
  role: organizationMemberRoleSchema,
  status: organizationMemberStatusSchema,
});

export const teamInvitationRevokeSchema = z.object({
  organizationId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

export const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export function normalizeInvitationEmail(email: string): string {
  return email.trim().toLowerCase();
}
