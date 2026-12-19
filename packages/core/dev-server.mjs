/* global console, process */
// Vite dev server entrypoint.

import { createServer as createViteServer } from "vite";

async function createServer() {
    const vite = await createViteServer();

    await vite.listen();
    vite.printUrls();
}

void createServer().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
