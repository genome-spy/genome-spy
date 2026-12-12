import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        name: "packed-cli",
        include: ["src/*.packed.test.js"],
        hookTimeout: 120_000,
        testTimeout: 20_000,
    },
});
