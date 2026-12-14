# Pairwise statistics in Core

Let a spec compare vectors in each record while keeping data loading and
layout independent. The columnar operator computes shared counts, sums,
squares and products. Reuse the formula compiler so expressions can use
parameters and facets. Expanding pairs into separate records would duplicate
input fields and complicate grouping.

## One milestone

Implement `feat(core): compute pairwise statistics with expressions` in the
columnar operators and transform grammar. Document the packed lower triangle
with a sensor example. Verify it against known distances, missing observations,
selected rows and a parameter update through a view. No migration is required.

The pair count grows quadratically. The draft rejects more than 1,024 vectors
per record. Review whether that limit and the available statistics suit other
uses. Expressions are responsible for symmetry and for handling zero counts.
