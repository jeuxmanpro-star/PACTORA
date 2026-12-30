# PACTORA DUAL-APPROVAL — Current controls

## Expense register: four-eyes control

The expense approval path now enforces separation between the person who creates a draft expense and the manager who approves it.

- A manager/owner/admin may approve a positive, still-draft expense only when their authenticated user ID differs from `expenses.created_by`.
- The approval RPC locks the organization-scoped expense row before checking and recording the decision.
- A database trigger independently checks the transition, authenticated approver identity, creator/approver separation and approval timestamp. Direct table updates cannot bypass the rule.
- Approval metadata cannot be rewritten after approval.
- Existing approved expenses are not retroactively changed by this migration.
- The user interface explains the independent-review requirement; the database remains authoritative.

## Contract register: existing control

The contract approval workflow already uses an independent owner/admin decision, records request and decision events, and prevents the requester from approving their own request. Internal approval is not represented as a counterparty signature.

## Boundaries and next steps

This migration applies the four-eyes rule to expense approval and documents the existing contract control. It does not yet add a separate approval queue for each individual outgoing payment, configurable monetary thresholds, substitute approvers, escalation timers, or multi-stage approval chains. Those require a dedicated payment-intent lifecycle and must not be simulated by a front-end-only confirmation.
