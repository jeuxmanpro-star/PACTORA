# Pactora Automation — condition evaluator

The automation planner only creates an execution for a published rule version when both its allow-listed event trigger and its condition tree match.

## Condition tree format

A rule version stores an immutable JSON condition tree. Logical nodes use `and` or `or` with a `children` array. Leaf nodes use a payload field path, an allow-listed operator and (except for `exists`) a JSON value.

```json
{
  "op": "and",
  "children": [
    { "field": "invoice.total_minor", "operator": "gte", "value": 10000 },
    { "field": "invoice.currency", "operator": "eq", "value": "XOF" },
    {
      "op": "or",
      "children": [
        { "field": "customer.segment", "operator": "eq", "value": "business" },
        { "field": "tags", "operator": "contains", "value": "priority" }
      ]
    }
  ]
}
```

## Supported operators

| Operator | Semantics |
|---|---|
| `exists` | Payload path exists |
| `eq`, `neq` | JSON value equality / inequality |
| `contains` | JSON array/object containment, or substring for strings |
| `gt`, `gte`, `lt`, `lte` | Numeric comparison only |
| `in` | Actual JSON value is an element of the expected array |

## Safety limits

- Maximum nesting depth: 5.
- Maximum children per logical node: 20.
- Maximum field path length: 160 characters and four path segments.
- Field paths are parsed as JSON path segments; they are never interpolated into SQL.
- Unknown operators, malformed nodes, invalid paths and unsupported value types fail closed.
- Empty `and` matches (unconditional rule); empty `or` does not match.
- Evaluation is a bounded, immutable database function executable only by `service_role`.

The dispatcher applies this evaluator before inserting an execution. Non-matching events are acknowledged by the outbox worker but do not create execution or action rows. Action delivery remains a separate subsequent worker phase.
