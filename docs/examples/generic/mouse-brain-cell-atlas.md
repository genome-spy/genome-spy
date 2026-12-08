---
og_description: >-
  Explore MERFISH spatial transcriptomics from the Allen Brain Cell Atlas. Link
  gene expression and tissue location for 120,065 cells in mouse brain section
  38.
---

# Mouse Brain Cell Atlas with MERFISH

Explore single-cell spatial transcriptomics from the Allen Brain Cell Atlas in
GenomeSpy. This example links gene expression and tissue location for 120,065
cells from coronal section 38 of an adult mouse brain. MERFISH (multiplexed
error-robust fluorescence _in situ_ hybridization) measures RNA while retaining
its location in the tissue.
[Chen et al. (2015)](https://doi.org/10.1126/science.aaa6090)

The UMAP on the left groups cells by expression similarity across the 500
measured genes. The tissue map on the right shows where those same cells were
measured.

<!-- prettier-ignore -->
EXAMPLE examples/docs/examples/generic/mouse-brain-cell-atlas.json height=auto spechidden

!!! disclaimer ""

    The Allen Institute’s [Allen Brain Cell Atlas MERFISH dataset](https://alleninstitute.github.io/abc_atlas_access/descriptions/MERFISH-C57BL6J-638850.html),
    described by [Yao et al. (2023)](https://doi.org/10.1038/s41586-023-06812-z),
    supplies section `C57BL6J-638850.38`.
    GenomeSpy hosts a [processed Arrow table](https://data.genomespy.app/datasets/allen-dentate-gyrus-merfish/v9/whole-section-cells.arrow.gz)
    that joins expression and annotation records by cell label, adds UMAP
    coordinates computed from the 500 measured genes, and groups
    [Allen Mouse Common Coordinate Framework assignments](https://alleninstitute.github.io/abc_atlas_access/descriptions/MERFISH-C57BL6J-638850-CCF.html)
    into broad anatomical regions. The
    [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/d22235338ba6753c575c1d81eb4b793b8818b604/recipes/allen-dentate-gyrus-merfish/)
    records the processing steps. The data are licensed for noncommercial reuse
    under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
    See the [Allen Institute terms of use](https://alleninstitute.org/legal/terms-of-use).

## Exploring the section

Shift-drag over a group of cells in either scatter plot to highlight those cells
in both views. Double-click a scatter plot to clear its brush. Click a broad
cell group in the legend to narrow the selection, or Shift-click to toggle
multiple groups. When both brushes and the legend are active, a cell must match
all three to be selected.

The left bar chart ranks the ten most abundant subclasses among the selected
cells. Hover over a bar to highlight that subclass in both scatter plots. The
right bar chart compares each anatomical region’s share of the selected cells
with its share of all cells in the section.

## Explore the full mouse brain

The full-brain yearbook loads all 3,936,337 expression-matched MERFISH cells
from 59 coronal sections of the same mouse. It links one expression UMAP to a
grid of tissue sections.

To keep the overview responsive, the yearbook uses a fixed random rank as its
[semantic zoom](../../grammar/mark/point.md#semantic-zoom) score. This lets it
draw a sample in the overview and increase the fraction eligible to draw as you
zoom in. Brushing can reveal a larger share of the selected cells, with a
greater boost for smaller selections.

The compressed Arrow download is about 109 MB.
[Open the full-brain yearbook in Playground](/playground/?spec=/docs/example-specs/core/complex/merfish-full-section-yearbook.json)

## How the views stay linked

Each cell row carries both UMAP coordinates (`umapX` and `umapY`) and tissue
coordinates (`spatialX` and `spatialY`). When you brush the UMAP, the selection
stores a range for each UMAP axis. The tissue plot draws each cell at its
position in millimeters. This predicate checks the cell's UMAP coordinates
against the brush ranges.

```json
{ "param": "expressionBrush", "project": "source" }
```

`"project": "source"` tells the condition to use the fields from the plot where
the brush was drawn. Brushing the tissue view works the same way, using tissue
coordinates to highlight cells in both plots. Each brush uses `"push": "outer"`
to update a parameter available to both plots. See
[linking different embeddings](../../grammar/conditional-encoding.md#linking-different-embeddings).

Hovering over a subclass bar uses an explicit field projection. The mapping
`"project": { "x": { "field": "subclass" } }` compares the category picked on
the bar chart's x axis with each cell's `subclass` field. See
[matching categories across views](../../grammar/conditional-encoding.md#matching-categories-across-views).

Each scatter plot combines both brushes, the legend selection, and subclass
hover in its `highlighted` predicate. The `color` encoding uses it to give
matching cells their group color, and the `order` encoding draws them on top of
muted points. See
[reusing tests in a unit view](../../grammar/conditional-encoding.md#reusing-tests-in-a-unit-view).

The `hconcat` that contains the bar charts owns their shared
[`branch` transform](../../grammar/transform/branch.md). The branch applies both
brushes and the legend selection once, then
[publishes](../../grammar/transform/publish.md) `selectedCells` for the subclass
ranking and `selectedRegionCounts` for the anatomical comparison. The Anatomical
regions chart counts cells in the full table it inherits from the `hconcat` and
looks up the selected counts by region. This includes regions with zero selected
cells in the **All cells** baseline.
