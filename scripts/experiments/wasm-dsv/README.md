# Experimental CSV and TSV Wasm scanner

Use this repository-only experiment to compare byte scanning with the ordinary
D3 reader. It has no spec option or package entry point. Core and App builds
exclude the scanner, and callers build and load the Wasm module explicitly.

The scanner accepts one complete UTF-8 CSV or TSV file at a time. It compacts
quoted fields in private Wasm memory and decodes the entire token buffer in one
call. Both paths use Core's column conversion, including `parse: "auto"`,
missing values, and compact integer storage.

## Build and test

Install the workspace dependencies and a WebAssembly-capable Clang with LLD.
Emscripten provides both through its LLVM directory. Run from the repository
root with Emscripten on your PATH.

```sh
mkdir -p tmp/wasm-dsv
compiler_dir=$(em-config LLVM_ROOT)
"$compiler_dir/clang" --target=wasm32 -std=c17 -O3 -flto \
  -Wall -Wextra -Werror -ffreestanding -nostdlib \
  -Wl,--no-entry,--export=scan,--export=__heap_base,--strip-all \
  scripts/experiments/wasm-dsv/scanner.c -o tmp/wasm-dsv/scanner.wasm
node --test scripts/experiments/wasm-dsv/scanner.test.mjs
```

## Try it from Node.js

```sh
node --input-type=module - path/to/data.tsv <<'JS'
import { readFile } from "node:fs/promises";
import { createWasmDelimitedReader } from "./scripts/experiments/wasm-dsv/scanner.mjs";

const reader = await createWasmDelimitedReader(
    await readFile("tmp/wasm-dsv/scanner.wasm")
);
const block = reader.read(await readFile(process.argv[2]), {
    type: "tsv",
    parse: "auto",
});
console.log(block.length, Object.keys(block.columns));
JS
```

`read` uses the D3-backed reader when the scanner declines an input, including
ragged records, malformed quotes, literal NUL bytes, authored headers, and
custom date patterns. Use `tryRead` to measure the scanner alone. It returns
`undefined` for those inputs. Each instance retains its largest scratch buffer.
Read results own their values and survive later reads.

For browser experiments, load the module from an explicit Worker entry point if
parsing large files would block UI work. Include module startup, input transfer,
column transfer, and peak memory when comparing with the ordinary reader. The
[restart journal](../../../plans/columnar-restart/journal.md#optional-wasm-delimited-scanner)
records the measured tradeoffs.
reader.

In the Chrome 158 Worker benchmark, the warm median for 180,000 rows of
quoted Unicode CSV fell from 69.4 ms with D3 to 40.7 ms with Wasm. The first
parse rose from about 72 to 83 ms. A 320,000-row ASCAT TSV showed a smaller
warm gain, from 66.8 to 62.5 ms. Those tests started with preloaded bytes
and an instantiated module and included column publication. They excluded
network, thread transfer, and rendering.
