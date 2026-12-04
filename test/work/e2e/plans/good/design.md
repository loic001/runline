# Design

## Context

The invoices are read from `db`; the page lives in `web`.

## Decisions

- The writer lives beside the invoices table, so the page only asks for text.
- The columns are the ones of the spec, in its order.

## Owners

```yaml
"1": [db/csv]
"2": [web/export]
waits:
  "2.1": "1.2"
```
