---
"@genome-spy/core": minor
---

<!-- category: feature -->

Use explicit line breaks in text marks, titles, subtitles, axis labels, legend
labels and facet headers. Set `lineHeight` on text marks, titles and facet
headers, or `subtitleLineHeight` on subtitles, to control baseline spacing
relative to font size. Text measurement uses the widest line and truncation
fits each line independently. Replace embedded newlines with spaces to keep
labels or sequence logos on one line. Stacked legends now reserve the actual
title dimension along the stack, which can change spacing for single-line
titles too.

Wrap labels at word boundaries with `wrapText`. Share named text styles with
`truncateText` and use expressions for its font size and width limit. For
example, `{"expr": "width - 16"}` leaves room for eight pixels of padding on
each side as the plot resizes.

WebGL and WebGPU reuse measured text as each line grows during word wrapping.
WebGPU also reuses kerning adjustments across labels.
