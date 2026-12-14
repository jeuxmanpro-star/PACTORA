# Electronic signature workflow

PACTORA's first electronic-signature foundation binds each request to one exact immutable document version.

## Current database contract

- A signature request belongs to one organization, one document and one registered document version.
- Only organization managers (as defined by `can_manage_org`) can create requests.
- The request records the signer's normalized name and email, expiry, creator and lifecycle state.
- Request creation generates a 256-bit random bearer token. Only its SHA-256 hash is stored; the raw token is returned once by the creation RPC and must be delivered through a trusted channel.
- Completion requires the bearer token and a SHA-256 digest of the captured signature artifact. The token is single-use and expires automatically for completion after its deadline.
- Signature events are append-only and record request creation and completion without storing the raw bearer token.
- Requests and event history are visible only to active members of the owning organization.

## Lifecycle

`pending -> signed` is currently the only public completion transition. Expired requests cannot be completed. Cancellation, explicit decline, reminder delivery, signature-canvas capture, private artifact storage, evidence export and verification UI are follow-up implementation blocks.

## Important legal boundary

This workflow is an electronic-signature evidence mechanism, not a claim of qualified or advanced electronic-signature status. Legal effect, identity assurance, consent wording, timestamps, retention and admissibility must be assessed for the jurisdictions in which PACTORA is deployed. A SHA-256 digest detects byte-level changes; it does not independently prove signer identity or legal validity.
