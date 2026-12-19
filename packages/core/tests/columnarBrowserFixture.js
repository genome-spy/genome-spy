import process from "node:process";

/** @param {import("playwright/test").PlaywrightTestArgs["playwright"]} playwright @param {string} renderer */
export function launchRendererBrowser(playwright, renderer) {
    const softwareWebGpu =
        renderer === "webgpu" && process.platform === "linux";
    return playwright.chromium.launch({
        channel: renderer === "webgpu" ? "chrome" : undefined,
        args: [
            "--enable-unsafe-webgpu",
            "--ignore-gpu-blocklist",
            softwareWebGpu
                ? "--enable-features=Vulkan"
                : "--enable-features=WebGPU",
            ...(softwareWebGpu
                ? [
                      "--use-angle=swiftshader",
                      "--enable-unsafe-swiftshader",
                      "--use-vulkan=swiftshader",
                      "--use-webgpu-adapter=swiftshader",
                      "--disable-vulkan-surface",
                  ]
                : process.platform === "darwin"
                  ? ["--use-angle=metal"]
                  : []),
        ],
    });
}
export async function launchBrowserFixture({
    spec,
    renderer = "webgl",
    worker = false,
}) {
    if (renderer === "webgpu") {
        await import("/rendering/webgpu/register.js");
    }
    const { embed } = await import("/index.js");
    globalThis.browserFixture = await embed("#host", spec, {
        renderer,
        dataflowWorkerFactory: worker
            ? () => new globalThis.Worker("/worker.js", { type: "module" })
            : undefined,
    });
}
