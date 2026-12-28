# Linearize Genomic Coordinate

![Linearization](../../img/coordinate-linearization.svg){ align=right }

The `linearizeGenomicCoordinate` transform maps the \(chromosome, position\)
pairs into a linear coordinate space using the chromosome sizes of the resolved
[genome assembly](../genomic-coordinates.md) of the channel's locus scale.

The transform
[skips rows with missing positions](../genomic-coordinates.md#encoding-genomic-coordinates).
If you specify several positions, the row must have a finite value for each one.

## Parameters

SCHEMA LinearizeGenomicCoordinateParams

## Example

```json
{
  "type": "linearizeGenomicCoordinate",
  "chrom": "chrom",
  "pos": "start",
  "as": "_start"
}
```
