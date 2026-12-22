/* global self */
import { prepareSeries } from "../src/series.js";

const x = new Uint32Array([0, 1, 2, 3]);
const y = new Float32Array([1, 2, 3, 4]);

self.onmessage = ({ data: layout }) => {
    // Both edges use the same band index. Only the packed copy is transferred.
    const packet = prepareSeries(layout, { x, x2: x, y });
    self.postMessage(packet, packet.transferables);
    y.reverse();
};
