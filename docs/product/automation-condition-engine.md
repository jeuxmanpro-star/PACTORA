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
