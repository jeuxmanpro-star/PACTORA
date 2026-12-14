import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_ANON_KEY from the local Supabase CLI status.");
}

const parsedUrl = new URL(url);
if (!["127.0.0.1", "localhost", "::1"].includes(parsedUrl.hostname) || parsedUrl.port !== "54321") {
  throw new Error("Safety stop: this integration test only accepts the local Supabase API at port 54321.");
}

const createUserClient = () =>
  createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
const password = `Pactora-Local-${randomUUID()}-Aa1!`;
const owner = createUserClient();
const outsider = createUserClient();

async function signUp(client, label) {
  const { data, error } = await client.auth.signUp({
    email: `pactora-${label}-${suffix}@example.test`,
    password,
    options: { data: { full_name: `PACTORA ${label}` } },
  });
  if (error) throw new Error(`Auth sign-up failed for ${label}: ${error.message}`);
  assert(data.user?.id, `Auth did not create the ${label} user.`);
  assert(data.session, `Local email confirmation must be disabled for the ${label} test user.`);
  return data.user.id;
}

const ownerId = await signUp(owner, "owner");
const outsiderId = await signUp(outsider, "outsider");
console.log("PASS Auth: two independent local users signed up.");

const { data: profile, error: profileError } = await owner
  .from("profiles")
  .select("user_id")
  .eq("user_id", ownerId)
  .single();
if (profileError) throw new Error(`Auth profile bootstrap failed: ${profileError.message}`);
assert(profile.user_id === ownerId, "Auth user profile was not bootstrapped.");
console.log("PASS Auth trigger: profile created for a new account.");

const { data: organizationId, error: organizationError } = await owner.rpc("create_organization", {
  organization_name: "PACTORA Local Integration",
  organization_slug: `pactora-local-${suffix}`,
});
if (organizationError) throw new Error(`Organization RPC failed: ${organizationError.message}`);
assert(organizationId, "Organization RPC returned no identifier.");

const { data: ownerOrganizations, error: ownerOrgError } = await owner
  .from("organizations")
  .select("id")
  .eq("id", organizationId);
if (ownerOrgError) throw new Error(`Owner organization query failed: ${ownerOrgError.message}`);
assert(ownerOrganizations?.length === 1, "Organization owner cannot read the organization.");

const { data: outsiderOrganizations, error: outsiderOrgError } = await outsider
  .from("organizations")
  .select("id")
  .eq("id", organizationId);
if (outsiderOrgError) throw new Error(`Outsider RLS query failed: ${outsiderOrgError.message}`);
assert(outsiderOrganizations?.length === 0, "RLS exposed an organization to an unrelated user.");
console.log("PASS RLS: organization is visible to its owner and hidden from an unrelated account.");

const invitee = createUserClient();
const inviteeId = await signUp(invitee, "invitee");
const invitationTokenHash = createHash("sha256")
  .update(`pactora-local-invitation-${randomUUID()}`)
  .digest("hex");
const { data: invitation, error: invitationError } = await owner.rpc("create_org_invitation", {
  target_organization_id: organizationId,
  target_email: `pactora-invitee-${suffix}@example.test`,
  target_role: "viewer",
  target_token_hash: invitationTokenHash,
});
if (invitationError) throw new Error(`Invitation creation failed: ${invitationError.message}`);
assert(invitation?.[0]?.invitation_id, "Invitation RPC returned no invitation identifier.");

const { data: acceptedOrganizationId, error: acceptError } = await invitee.rpc("accept_org_invitation", {
  provided_token_hash: invitationTokenHash,
});
if (acceptError) throw new Error(`Invitation acceptance failed: ${acceptError.message}`);
assert(acceptedOrganizationId === organizationId, "Invitation accepted into the wrong organization.");

const { data: viewerOrganization, error: viewerReadError } = await invitee
  .from("organizations")
  .select("id")
  .eq("id", organizationId)
  .single();
if (viewerReadError) throw new Error(`Invited viewer cannot read organization: ${viewerReadError.message}`);
assert(viewerOrganization.id === organizationId, "Invited viewer did not receive organization read access.");

const { error: viewerWriteError } = await invitee.from("business_contacts").insert({
  organization_id: organizationId,
  kind: "customer",
  display_name: "Must remain blocked",
  created_by: inviteeId,
});
assert(viewerWriteError, "A viewer unexpectedly created a business contact.");

const { data: storedInvitation, error: storedInvitationError } = await owner
  .from("organization_invitations")
  .select("status, invited_role")
  .eq("id", invitation[0].invitation_id)
  .single();
if (storedInvitationError) throw new Error(`Invitation audit read failed: ${storedInvitationError.message}`);
assert(storedInvitation.status === "accepted" && storedInvitation.invited_role === "viewer",
  "Invitation lifecycle did not persist the accepted viewer role.");

const { error: replayError } = await invitee.rpc("accept_org_invitation", {
  provided_token_hash: invitationTokenHash,
});
assert(replayError, "An already accepted invitation was replayed successfully.");
console.log("PASS Invitations: one-time acceptance grants viewer read access and preserves the write boundary.");

const documentId = randomUUID();
const versionId = randomUUID();
const storagePath = `${organizationId}/${documentId}/${versionId}/smoke.txt`;

const { error: documentError } = await owner.from("documents").insert({
  id: documentId,
  organization_id: organizationId,
  title: "Local Storage smoke test",
  document_type: "other",
  created_by: ownerId,
});
if (documentError) throw new Error(`Document metadata insert failed: ${documentError.message}`);

const payload = new Blob(["PACTORA local Supabase integration test"], { type: "text/plain" });
const { error: uploadError } = await owner.storage
  .from("pactora-private-documents")
  .upload(storagePath, payload, { contentType: "text/plain", upsert: false });
if (uploadError) throw new Error(`Private Storage upload failed: ${uploadError.message}`);

const { error: versionError } = await owner.from("document_versions").insert({
  id: versionId,
  document_id: documentId,
  organization_id: organizationId,
  version_number: 1,
  storage_path: storagePath,
  original_filename: "smoke.txt",
  mime_type: "text/plain",
  byte_size: Buffer.byteLength("PACTORA local Supabase integration test"),
  created_by: ownerId,
});
if (versionError) throw new Error(`Document version registration failed: ${versionError.message}`);

const { data: downloaded, error: downloadError } = await owner.storage
  .from("pactora-private-documents")
  .download(storagePath);
if (downloadError) throw new Error(`Authorized private download failed: ${downloadError.message}`);
assert(downloaded?.size > 0, "Authorized download returned an empty object.");

const { data: forbiddenDownload, error: forbiddenError } = await outsider.storage
  .from("pactora-private-documents")
  .download(storagePath);
assert(forbiddenError || !forbiddenDownload, "An unrelated account downloaded a private document.");
console.log("PASS Storage: registered private object downloads for its member and denies an unrelated account.");

console.log("PASS Supabase local smoke suite completed. The local database contains disposable test records; reset it before another isolated run.");
