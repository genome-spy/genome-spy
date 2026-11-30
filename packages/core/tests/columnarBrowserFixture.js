export async function launchBrowserFixture({ spec, renderer = "webgl" }) {
    if (renderer === "webgpu") {
        await import("/rendering/webgpu/register.js");
    }
    const { embed } = await import("/index.js");
    globalThis.browserFixture = await embed("#host", spec, {
        renderer,
    });
}
