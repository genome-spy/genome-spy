# Flatten Sequence

The `"flattenSequence"` transform expands a string into one row per character,
preserving case. By default, positions start at zero for each string.

## Parameters

SCHEMA FlattenSequenceParams

## Example

For [indexed FASTA and 2bit](../data/lazy/sequence.md) chunks, use the chunk's
`start` field to get positions on the chromosome.

```json
{
  "type": "flattenSequence",
  "start": "start",
  "as": ["pos", "base"]
}
```

A chunk with `start` 100 and sequence `aCG` produces three rows.

| start | sequence | pos | base |
| ----- | -------- | --- | ---- |
| 100   | aCG      | 100 | a    |
| 100   | aCG      | 101 | C    |
| 100   | aCG      | 102 | G    |
