# Collect

The `"collect"` transform groups or sorts rows. When you specify both, it sorts
rows within each group.

Strings sort lexicographically, even when they contain digits. In ascending
order, `"10"` comes before `"2"`. For numeric order, convert the field to a
number with [Formula](formula.md) before sorting.

## Parameters

SCHEMA CollectParams

## Example

```json
{
  "type": "collect",
  "sort": {
    "field": ["score"],
    "order": ["descending"]
  }
}
```
