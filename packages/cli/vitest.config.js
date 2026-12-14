import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        name: "@genome-spy/cli",
        exclude: [...configDefaults.exclude, "**/*.packed.test.js"],
    },
});
