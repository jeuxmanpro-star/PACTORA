import { describe, expect, it } from "vitest";
import {
  invitationTokenSchema,
  normalizeInvitationEmail,
  organizationMemberRoleSchema,
  teamInvitationRevokeSchema,
  teamInvitationSchema,
  teamMemberUpdateSchema,
} from "./team";

const organizationId = "2b9f0d68-6a8d-4b7d-9f3c-7bde6a7a2c01";
const userId = "d8f80f1b-4e0a-4d4d-9c9e-6b6d3a5e7f10";
const invitationId = "8a7b6c5d-4e3f-4210-9abc-def012345678";

describe("organization collaboration schemas", () => {
  it("allows only non-privileged invitation roles", () => {
    for (const role of ["manager", "member", "viewer"]) {
      expect(organizationMemberRoleSchema.safeParse(role).success).toBe(true);
    }
    for (const role of ["owner", "admin", "root", "guest"]) {
      expect(organizationMemberRoleSchema.safeParse(role).success).toBe(false);
    }
  });

  it("normalizes and validates invitation addresses", () => {
    expect(normalizeInvitationEmail("  TEAM@Example.COM ")).toBe("team@example.com");
    expect(teamInvitationSchema.safeParse({ organizationId, email: "team@example.com", role: "member" }).success).toBe(true);
    expect(teamInvitationSchema.safeParse({ organizationId, email: "not-an-email", role: "member" }).success).toBe(false);
  });

  it("rejects privileged role changes and invalid member status", () => {
    expect(teamMemberUpdateSchema.safeParse({ organizationId, userId, role: "viewer", status: "suspended" }).success).toBe(true);
    expect(teamMemberUpdateSchema.safeParse({ organizationId, userId, role: "admin", status: "active" }).success).toBe(false);
    expect(teamMemberUpdateSchema.safeParse({ organizationId, userId, role: "member", status: "deleted" }).success).toBe(false);
  });

  it("validates revocation identifiers", () => {
    expect(teamInvitationRevokeSchema.safeParse({ organizationId, invitationId }).success).toBe(true);
    expect(teamInvitationRevokeSchema.safeParse({ organizationId, invitationId: "bad" }).success).toBe(false);
  });

  it("accepts only 32-byte base64url invitation tokens", () => {
    expect(invitationTokenSchema.safeParse("A".repeat(43)).success).toBe(true);
    expect(invitationTokenSchema.safeParse("short").success).toBe(false);
    expect(invitationTokenSchema.safeParse("A".repeat(42) + "!").success).toBe(false);
  });
});
