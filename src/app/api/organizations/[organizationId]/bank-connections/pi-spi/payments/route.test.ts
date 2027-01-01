import { beforeEach, describe, expect, it, vi } from "vitest";

const { createSupabase, createPispi, membershipQuery } = vi.hoisted(() => ({
  createSupabase: vi.fn(),
  createPispi: vi.fn(),
  membershipQuery: { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() },
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createSupabase }));
vi.mock("@/lib/pispi/server-connection", () => ({ createOrganizationPispiClient: createPispi }));
vi.mock("@/lib/pispi/client", () => ({ PispiError: class PispiError extends Error {} }));

import { GET } from "./route";

describe("PI-SPI payment list query validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    membershipQuery.select.mockReturnValue(membershipQuery);
    membershipQuery.eq.mockReturnValue(membershipQuery);
    membershipQuery.maybeSingle.mockResolvedValue({ data: { role: "owner", status: "active" }, error: null });
    createSupabase.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }) },
      from: vi.fn(() => membershipQuery),
    });
  });

  it.each(["2027-02-30", "2027-1-01", "not-a-date", ""])(
    "rejects invalid sentDate %j before opening the PI-SPI connection",
    async (sentDate) => {
      const response = await GET(
        new Request("https://pactora.test/api/payments?sentDate=" + encodeURIComponent(sentDate)),
        { params: Promise.resolve({ organizationId: "11111111-1111-4111-8111-111111111111" }) },
      );

      expect(response.status).toBe(422);
      expect(createPispi).not.toHaveBeenCalled();
    },
  );
});
