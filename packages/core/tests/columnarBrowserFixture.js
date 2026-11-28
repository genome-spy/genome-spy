export async function launchBrowserFixture({ spec, columnar = true }) {
    const { GenomeSpy, embed } = await import("/index.js");
    let launch = embed;
    if (columnar) {
        const { initializeColumnarViewData } =
            await import("/data/columnarViewBinding.js");
        const { createEmbed } = await import("/embedFactory.js");
        launch = createEmbed(
            class extends GenomeSpy {
                async initializeData(root, onDataFlowBuilt) {
                    await initializeColumnarViewData(root, onDataFlowBuilt);
                }
            }
        );
    }
    globalThis.browserFixture = await launch("#host", spec, {
        renderer: "webgl",
    });
}
