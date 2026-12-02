# WebGPU renderer

`@genome-spy/webgpu-renderer` draws visualization marks from columnar data. It
is an unpublished prototype used by GenomeSpy Core. The API is still evolving.

## Rendering model

The host supplies data, layout, and frame order. The renderer owns the WebGPU
resources. Create a mark once, then reuse its handle in later frames and update
its data, scale domains, or dynamic values through that handle.

A mark can draw from typed-array channels and use constant values. Scales map
channel inputs on the GPU, so changing a domain can reposition existing data
without uploading the arrays again. Each frame lists the marks to draw in paint
order. Several draws can reference the same mark with different viewports or
data ranges.

## Quick start

In a WebGPU-capable browser, run this module on a page with a `<canvas>` and
resolve the imports through the repository workspace. The canvas backing size
uses physical pixels. The scale ranges use logical pixels local to the draw
viewport.

```js
import { createRenderer } from "@genome-spy/webgpu-renderer";
import { pointMark } from "@genome-spy/webgpu-renderer/marks/point";
import { linearScale } from "@genome-spy/webgpu-renderer/scales/linear";

const canvas = document.querySelector("canvas");
if (!canvas) throw new Error("The page must contain a canvas.");

const width = 640;
const height = 440;
const dpr = window.devicePixelRatio;
canvas.style.width = `${width}px`;
canvas.style.height = `${height}px`;
canvas.width = Math.round(width * dpr);
canvas.height = Math.round(height * dpr);

const renderer = await createRenderer(canvas);
renderer.updateGlobals({ width, height, dpr });

const points = renderer.createMark(pointMark, {
  channels: {
    x: {
      data: new Float32Array([0, 0.5, 1]),
      type: "f32",
      scale: linearScale({ domain: [0, 1], range: [20, 620] }),
    },
    y: {
      data: new Float32Array([0.2, 0.8, 0.4]),
      type: "f32",
      scale: linearScale({ domain: [0, 1], range: [420, 20] }),
    },
    size: { value: 100 },
  },
});

const frame = { draws: [{ mark: points }] };
renderer.render(frame);
```

To zoom out later, update the x domain and submit the same frame again.

```js
points.scales.x.setDomain([-0.5, 1.5]);
renderer.render(frame);
```

Call `renderer.destroy()` when removing the canvas integration.

## Examples and guides

Run `npm -w @genome-spy/webgpu-renderer run storybook` from the repository root
for interactive examples with source. To try the standalone examples, run
`npm -w @genome-spy/webgpu-renderer run dev` and open `/examples/basic.html` on
the dev server. [Basic browser example](examples/basic.html)

- Arrange marks across panels, handle hit testing, and draw to an export canvas.
  [Frames and picking](docs/frames-and-picking.md)
- Replace data, highlight selected points, and prepare text or raster data.
  [Retained updates](docs/retained-updates.md)
- Keep tracks aligned during navigation and preserve gaps between groups.
  [Scales and navigation](docs/scales-and-navigation.md)
- [API types](src/index.d.ts) and [package entry points](package.json)
- [Development scripts](scripts/README.md)
