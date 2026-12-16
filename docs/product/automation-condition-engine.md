# Pactora Automation — condition engine

A published automation rule version stores a bounded JSON condition tree. The dispatcher evaluates the tree before creating execution/action rows; the action runner reuses the same evaluator immediately before side effects.

## Example

```json
{
  "op": "and",
  "children": [
    { "field": "event_type", "operator": "eq", "value": "invoice.issued" },
    { "field": "payload.invoice.total_minor", "operator": "gte", "value": 10000 },
    {
      "op": "or",
      "children": [
        { "field": "payload.customer.segment", "operator": "eq", "value": "business" },
        { "field": "payload.tags", "operator": "contains", "value": "priority" }
      ]
    }
  ]
}
```

## Supported operators

| Operator | Semantics |
|---|---|
| `exists` | Event-context path exists |
| `eq`, `neq` | JSON value equality / inequality |
| `contains` | JSON array/object containment or string substring |
| `gt`, `gte`, `lt`, `lte` | Strict numeric comparison |
| `in` | Actual JSON value is in the expected array |

Logical nodes support `and`, `or` and unary `not`; `not` requires exactly one child.

## Safety limits

- Maximum nesting depth: 5.
- Maximum children per logical node: 20 (`not` requires exactly one child).
- Maximum path length: 160 characters and four path segments.
- Paths are validated and evaluated with JSON operators, never interpolated as SQL.
- Numeric operators accept JSON numbers only.
- Unknown operators, malformed nodes, invalid paths and incompatible types fail closed.
- Empty `and` matches (unconditional rule); empty `or` does not match.
- The evaluator is immutable and not executable by browser roles.

The same evaluator is used by both dispatcher and action runner, preventing different interpretations of a rule between planning and execution.


# Automation approval lifecycle

The `request_approval` action is a durable execution gate. When an action enters `awaiting_approval`, a database trigger creates exactly one tenant-scoped approval request.

- `approver_user_id` is optional. If set, it must identify an active owner, admin or manager in the same organization. If omitted, all active organization managers can review.
- `title` and `description` provide the review context. `expires_in_days` defaults to 7 and is bounded to 1–30.
- Eligible reviewers receive an in-app notification. Request creation and human decisions are written to the audit log.
- Browser roles cannot write approval rows directly. The authenticated decision RPC checks active manager membership, tenant, assigned reviewer and pending state.
- Row locking serializes competing decisions. A request can be decided only once.
- Approval marks only the gate action successful and returns its execution to `queued`; the runner resumes at the next pending action without replaying completed actions.
- Rejection fails the gate, skips later actions and terminates the execution as failed.
- The service-role-only expiry worker uses bounded batches and `FOR UPDATE SKIP LOCKED`; expiry skips remaining actions and marks the execution expired.
