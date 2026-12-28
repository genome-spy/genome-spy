# Linearize Genomic Coordinate

![Linearization](../../img/coordinate-linearization.svg){ align=right }

The `linearizeGenomicCoordinate` transform maps the \(chromosome, position\)
pairs into a linear coordinate space using the chromosome sizes of the resolved
[genome assembly](../genomic-coordinates.md) of the channel's locus scale. Each
position must be finite.
[Filter incomplete records](../genomic-coordinates.md#encoding-genomic-coordinates)
before this transform.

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
