# Synthetic GWAS data

Both tables use GRCh38 (`hg38`).

- `associations.tsv` contains one-based positions in `position`. The current
  export uses `variant_id` for the identifier and `p_value` for the raw p-value.
- `reference-loci.tsv` uses zero-based, half-open `start` and `end` intervals.
  Match each annotated association to the start of its interval by `variant_id`.
