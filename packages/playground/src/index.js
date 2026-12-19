import { html, render } from "lit";
import { ref, createRef } from "lit/directives/ref.js";
import { icon } from "@fortawesome/fontawesome-svg-core";
import {
    faArrowUpRightFromSquare,
    faBug,
    faColumns,
    faFileCode,
    faFileImage,
    faQuestionCircle,
    faIndent,
} from "@fortawesome/free-solid-svg-icons";
import favIcon from "@genome-spy/core/img/genomespy-favicon.svg";
import { embed } from "@genome-spy/core";
import DataflowWorker from "@genome-spy/core/worker?worker";
import "@genome-spy/core/rendering/webgpu/register.js";
import { createInspectorPanel } from "@genome-spy/inspector";
import { debounce } from "@genome-spy/core/utils/debounce.js";
import inferSpecBaseUrl, {
    getCuratedExampleBaseUrl,
} from "@genome-spy/core/utils/inferSpecBaseUrl.js";
import defaultSpec from "./defaultspec.json?raw";

import packageJson from "../package.json";
import "@genome-spy/ui-components/define/imageExportDialog";
import "@genome-spy/ui-components/define/splitPanel";
import "./editor/codeEditor.js";
import "./examplePicker.js";
import "./filePane.js";
import "./playground.css";
import "./toolbar.js";
import "./workspace.js";
import { asArray } from "@genome-spy/core/utils/arrayUtils.js";
import { createEditorState } from "./editorState.js";
import { indexSpecOrigins } from "./editor/loadingDiagnostics.js";
import { getRendererFromUrl } from "./rendererMenu.js";
import { clearErrorDisplay, showError } from "./errorDisplay.js";
import {
    addUploadedDatasets,
    findMissingNamedData,
} from "./uploadedDatasets.js";

const STORAGE_KEY = "playgroundSpec";
const EXAMPLE_CATALOG_URL = "example-catalog.json";
const genomeSpyContainerRef = createRef();
const inspectorPaneRef = createRef();
/** @type {import("lit/directives/ref.js").Ref<HTMLElement>} */
const inputBindingsPaneRef = createRef();
/** @type {import("./workspace.js").WorkspaceState} */
const workspaceState = {
    filesOpen: false,
    auxiliaryWidth: 400,
    filesHeight: 300,
};
let revealMissingFilesOnNextUpdate = false;

/** @type {import("lit/directives/ref.js").Ref<import("./filePane.js").default>} */
const filePaneRef = createRef();

/** @type {import("lit/directives/ref.js").Ref<import("@genome-spy/ui-components/imageExportDialog").PngExportDialog>} */
const pngExportDialogRef = createRef();

/** @type {import("lit/directives/ref.js").Ref<import("@genome-spy/ui-components/imageExportDialog").SvgExportDialog>} */
const svgExportDialogRef = createRef();

/** @type {import("lit/directives/ref.js").Ref<import("./editor/codeEditor.js").default>} */
const editorRef = createRef();

/** @type {Record<string, import("./filePane.js").FileEntry>} */
const files = {};

/** @type {Set<string>} */
let missingFiles = new Set();

/** @type {import("@genome-spy/core/types/embedApi.js").EmbedResult | undefined} */
let embedResult;

/**
 * Returns the active embed API for browser automation and developer tooling.
 *
 * @returns {import("@genome-spy/core/types/embedApi.js").EmbedResult | undefined}
 */
export function getCurrentEmbedResult() {
    return embedResult;
}

let previousStringifiedSpec = "";
let applyingLoadedSpec = false;
let autosaveUnavailable = false;
const editorState = createEditorState();

/** @type {AbortController | undefined} */
let specRequest;
let specLoadError = "";

let renderer = getRendererFromUrl(new URL(window.location.href));
let updateInProgress = false;
let pendingUpdate = false;
let pendingForce = false;

const layouts = ["vertical", "horizontal"];
let layout = layouts[0];

const sidePanes = ["editor", "inspector"];
let sidePane = sidePanes[0];

/** @type {Awaited<ReturnType<typeof createInspectorPanel>> | undefined} */
let inspectorHandle;

/** @type {string | undefined} */
let inheritedBaseUrl;

/** @type {string | undefined} */
let sourceExampleId;

let visTitle = "";
let hasInputBindings = false;
let isExamplePickerOpen = false;
let isExampleCatalogLoading = false;
let exampleCatalogError = "";

/** @type {Promise<void> | undefined} */
let exampleCatalogPromise;

/** @typedef {import("./examplePicker.js").ExampleCatalogEntry} ExampleCatalogEntry */

/** @type {ExampleCatalogEntry[]} */
let exampleCatalog = [];

function shouldAutoOpenExamplePicker() {
    return window.location.hash === "#examples";
}

/**
 * @param {boolean} open
 */
function setExamplePickerHash(open) {
    const url = new URL(window.location.href);
    const nextHash = open ? "#examples" : "";
    if (url.hash === nextHash) {
        return;
    }

    url.hash = nextHash;
    window.history.replaceState({}, "", formatPlaygroundUrl(url));
}

/**
 * @param {string | null} specParam
 * @param {boolean} pushHistory
 */
async function loadSpec(
    specParam = new URLSearchParams(window.location.search).get("spec"),
    pushHistory = false
) {
    specRequest?.abort();
    const request = new AbortController();
    specRequest = request;
    clearSpecLoadError();

    let state;
    try {
        state = specParam
            ? await loadSpecFromUrl(specParam, request.signal)
            : loadLocalSpec();
    } catch (error) {
        if (request.signal.aborted) return;
        if (!editorState.getCurrent(editorRef.value)) {
            setEditorSpec(loadLocalSpec());
        }
        specLoadError = error instanceof Error ? error.message : String(error);
        renderLayout();
        return;
    } finally {
        if (specRequest === request) specRequest = undefined;
    }

    if (request.signal.aborted) return;
    if (pushHistory) {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("spec", specParam);
        window.history.pushState({}, "", formatPlaygroundUrl(nextUrl));
    }
    setEditorSpec(state);
}

function loadLocalSpec() {
    const storedState = loadStoredState();
    return storedState?.specText ? storedState : { specText: defaultSpec };
}

function clearSpecLoadError() {
    if (specLoadError) {
        specLoadError = "";
        renderLayout();
    }
}

async function ensureExampleCatalogLoaded() {
    if (exampleCatalog.length > 0) {
        return Promise.resolve();
    }

    if (exampleCatalogPromise) {
        return exampleCatalogPromise;
    }

    isExampleCatalogLoading = true;
    exampleCatalogError = "";
    renderLayout();

    exampleCatalogPromise = fetch(EXAMPLE_CATALOG_URL)
        .then((response) => {
            if (!response.ok) {
                throw new Error(
                    `Could not load example catalog: ${response.status} ${response.statusText}`
                );
            }

            return response.json();
        })
        .then((catalog) => {
            exampleCatalog = catalog;
        })
        .catch((error) => {
            exampleCatalogError = error.message;
        })
        .finally(() => {
            isExampleCatalogLoading = false;
            exampleCatalogPromise = undefined;
            renderLayout();
        });

    return exampleCatalogPromise;
}

function toggleLayout() {
    layout = layouts[(layouts.indexOf(layout) + 1) % layouts.length];
    renderLayout();
    window.dispatchEvent(new Event("resize"));
}

function toggleInspector() {
    editorState.syncFromEditor(editorRef.value);
    sidePane =
        sidePane === "inspector"
            ? sidePanes[0]
            : /** @type {"inspector"} */ ("inspector");
    renderLayout();
}

async function ensureInspectorPanel() {
    if (sidePane !== "inspector") {
        return;
    }

    const pane = inspectorPaneRef.value;
    if (!pane) {
        return;
    }

    if (!inspectorHandle) {
        if (!embedResult) {
            return;
        }

        inspectorHandle = await createInspectorPanel(
            {
                // Follow the current embed when the spec or renderer changes.
                getViewRoot: () => embedResult?.debug.getViewRoot(),
                getModules: () => import("@genome-spy/core/debug/index.js"),
            },
            { activePanel: "elements" }
        );
        inspectorHandle.panel.addEventListener("close", () => {
            editorState.syncFromEditor(editorRef.value);
            sidePane = sidePanes[0];
            renderLayout();
        });
    }

    if (inspectorHandle.panel.parentElement !== pane) {
        pane.append(inspectorHandle.panel);
    }
}

function openExamplePicker() {
    isExamplePickerOpen = true;
    setExamplePickerHash(true);
    renderLayout();
    void ensureExampleCatalogLoaded();
}

function closeExamplePicker() {
    isExamplePickerOpen = false;
    setExamplePickerHash(false);
    renderLayout();
}

/**
 * @param {StoredState} state
 */
function setEditorSpec(state) {
    const { specText } = state;
    inheritedBaseUrl = state.inheritedBaseUrl;
    sourceExampleId = state.sourceExampleId;
    revealMissingFilesOnNextUpdate = true;
    editorState.set(specText);
    const editor = editorRef.value;
    if (editor) {
        // The editor emits its change event synchronously during assignment.
        applyingLoadedSpec = true;
        try {
            editor.value = specText;
        } finally {
            applyingLoadedSpec = false;
        }
    }
    void update(true);
    if (sourceExampleId) {
        void ensureExampleCatalogLoaded();
    }
}

/**
 * @param {string} value
 */
function encodeSpecQueryValue(value) {
    return encodeURIComponent(value)
        .replace(/%2F/giu, "/")
        .replace(/%3A/giu, ":");
}

/**
 * @param {URL} url
 */
function formatPlaygroundUrl(url) {
    /** @type {string[]} */
    const queryParts = [];

    for (const [key, value] of url.searchParams.entries()) {
        const encodedKey = encodeURIComponent(key);
        const encodedValue =
            key === "spec"
                ? encodeSpecQueryValue(value)
                : encodeURIComponent(value);
        queryParts.push(`${encodedKey}=${encodedValue}`);
    }

    const query = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
    return `${url.pathname}${query}${url.hash}`;
}

function clearSpecQueryParam() {
    const nextUrl = new URL(window.location.href);
    if (!nextUrl.searchParams.has("spec")) {
        return;
    }

    nextUrl.searchParams.delete("spec");
    window.history.replaceState({}, "", formatPlaygroundUrl(nextUrl));
}

/**
 * @param {ExampleCatalogEntry} entry
 */
async function openCatalogEntry(entry) {
    closeExamplePicker();
    await loadSpec(entry.specUrl, true);
}

/**
 * @typedef {{ specText: string, inheritedBaseUrl?: string, sourceExampleId?: string }} StoredState
 */

/**
 * @returns {StoredState | undefined}
 */
function loadStoredState() {
    let storedValue;
    try {
        storedValue = window.localStorage.getItem(STORAGE_KEY);
    } catch {
        return undefined;
    }

    if (!storedValue) {
        return undefined;
    }

    try {
        const parsed = JSON.parse(storedValue);
        if (typeof parsed === "string") {
            return {
                specText: parsed,
            };
        }

        if (typeof parsed?.specText === "string") {
            return parsed;
        }
    } catch {
        return {
            specText: storedValue,
        };
    }
}

/**
 * @param {string} specText
 */
function storeState(specText) {
    let unavailable = false;
    try {
        window.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ specText, inheritedBaseUrl, sourceExampleId })
        );
    } catch {
        unavailable = true;
    }

    if (autosaveUnavailable !== unavailable) {
        autosaveUnavailable = unavailable;
        renderLayout();
    }
}

/**
 * @param {string} specParam
 * @param {AbortSignal} signal
 * @returns {Promise<StoredState>}
 */
async function loadSpecFromUrl(specParam, signal) {
    const specUrl = new URL(specParam, window.location.href);
    const response = await fetch(specUrl, { signal });
    if (!response.ok) {
        throw new Error(
            `Could not load specification: ${response.status} ${response.statusText}`
        );
    }
    const specText = await response.text();
    const sourceBaseUrl = inferSpecBaseUrl(specUrl.href);
    // Keep the original example identity after editing removes the spec query.
    const sourceExampleId =
        specUrl.origin === window.location.origin
            ? specUrl.pathname.match(
                  /^\/(?:examples|docs\/example-specs)\/((?:docs|core|app)\/.+)\.json$/
              )?.[1]
            : undefined;

    if (shouldInjectBaseUrl(specUrl)) {
        return {
            specText: injectBaseUrl(specText, sourceBaseUrl),
            sourceExampleId,
        };
    }

    return { specText, inheritedBaseUrl: sourceBaseUrl, sourceExampleId };
}

/**
 * @param {URL} specUrl
 */
function shouldInjectBaseUrl(specUrl) {
    if (!specUrl.pathname.startsWith("/examples/")) {
        return false;
    }

    return !getCuratedExampleBaseUrl(specUrl.href);
}

/**
 * @param {string} specText
 * @param {string} baseUrl
 */
function injectBaseUrl(specText, baseUrl) {
    const parsedSpec = JSON.parse(specText);
    parsedSpec.baseUrl ??= baseUrl;

    return JSON.stringify(parsedSpec, null, 2) + "\n";
}

async function formatWithPrettier() {
    const [prettier, prettierPluginBabel, prettierPluginEstree] =
        await Promise.all([
            import("prettier/standalone"),
            import("prettier/plugins/babel"),
            import("prettier/plugins/estree"),
        ]);

    const formatted = await prettier.format(
        editorState.getCurrent(editorRef.value),
        {
            parser: "json",
            // @ts-ignore
            plugins: [prettierPluginBabel, prettierPluginEstree],
        }
    );
    editorState.set(formatted);
    if (editorRef.value) {
        editorRef.value.value = formatted;
    }
}

/** @param {import("./rendererMenu.js").Renderer} value */
function selectRenderer(value) {
    if (renderer === value) {
        return;
    }
    renderer = value;
    const url = new URL(window.location.href);
    if (renderer === "webgl") {
        url.searchParams.delete("renderer");
    } else {
        url.searchParams.set("renderer", renderer);
    }
    window.history.replaceState({}, "", formatPlaygroundUrl(url));
    renderLayout();
    void update(true);
}

async function update(force = false) {
    // Embeds share a container. Finish each one before replacing it, coalescing
    // edits and renderer switches that arrive while data or code is loading.
    pendingUpdate = true;
    pendingForce ||= force;
    if (updateInProgress) {
        return;
    }
    updateInProgress = true;
    try {
        while (pendingUpdate) {
            pendingUpdate = false;
            const force = pendingForce;
            pendingForce = false;
            await updateVisualization(force);
        }
    } finally {
        updateInProgress = false;
    }
}

/** @param {boolean} force */
async function updateVisualization(force) {
    const selectedRenderer = renderer;
    const previousMissingFiles = missingFiles;

    const value = editorState.getCurrent(editorRef.value);
    if (value) {
        editorState.set(value);
        storeState(value);
    }

    try {
        const parsedSpec = JSON.parse(value);
        const origins = indexSpecOrigins(parsedSpec);
        const explicitBaseUrl =
            typeof parsedSpec.baseUrl === "string"
                ? parsedSpec.baseUrl
                : undefined;
        const effectiveBaseUrl = explicitBaseUrl || inheritedBaseUrl;

        // Don't update if the the new spec is equivalent
        if (effectiveBaseUrl && !explicitBaseUrl) {
            parsedSpec.baseUrl = effectiveBaseUrl;
        }

        const stringifiedSpec = JSON.stringify(parsedSpec);
        if (stringifiedSpec === previousStringifiedSpec && !force) {
            return;
        }

        previousStringifiedSpec = stringifiedSpec;
        const editor = editorRef.value;
        const runtimeAttempt = editor.beginRuntimeDiagnostics(value);
        const container = /** @type {HTMLElement} */ (
            genomeSpyContainerRef.value
        );
        clearErrorDisplay(container);

        missingFiles = findMissingNamedData(parsedSpec, files);
        if (
            missingFiles.size > 0 &&
            (revealMissingFilesOnNextUpdate ||
                Array.from(missingFiles).some(
                    (name) => !previousMissingFiles.has(name)
                ))
        ) {
            workspaceState.filesOpen = true;
            filePaneRef.value.showUpload();
        }
        revealMissingFilesOnNextUpdate = false;
        addUploadedDatasets(parsedSpec, files);

        if (embedResult) {
            embedResult.finalize();
            embedResult = undefined;
        }

        if (missingFiles.size > 0) {
            hasInputBindings = false;
        }

        visTitle = asArray(parsedSpec.description)?.[0];
        renderLayout();

        // Wait for uploaded datasets before starting the visualization.
        if (missingFiles.size > 0) {
            return;
        }

        // Lit updates the split-panel geometry asynchronously. Let that
        // update reach the browser before GenomeSpy measures its container.
        await new Promise((resolve) => requestAnimationFrame(resolve));

        try {
            embedResult = await embed(container, parsedSpec, {
                dataflowWorkerFactory: () => new DataflowWorker(),
                inputBindingContainer: inputBindingsPaneRef.value,
                powerPreference: "high-performance",
                renderer: selectedRenderer,
                getSpecOrigin: (fragment) => origins.get(fragment),
                onError: (error, element) => {
                    if (
                        editor.reportRuntimeError(error, runtimeAttempt) !==
                        true
                    ) {
                        showError(
                            element,
                            error,
                            () =>
                                void editor.revealRuntimeError(
                                    error,
                                    runtimeAttempt
                                )
                        );
                    }
                    return true;
                },
            });
        } catch {
            // Embed already reported the error to the UI and console.
            return;
        }
        editor.observeDataLoading(embedResult, runtimeAttempt);
        hasInputBindings = Boolean(
            inputBindingsPaneRef.value.querySelector(".gs-input-bindings")
        );
        if (inspectorHandle) {
            await inspectorHandle.session.refresh();
        }

        // To ensure that missing files are shown in file pane
        renderLayout();
    } catch (e) {
        console.log(e);
    }
}

const toolbarTemplate = () => {
    /** @type {import("@genome-spy/ui-components/contextMenu").MenuItem[]} */
    const actions = [
        { label: "Toggle layout", icon: faColumns, callback: toggleLayout },
        {
            label: "Format code",
            icon: faIndent,
            callback: () => void formatWithPrettier(),
        },
        {
            label: "Inspector",
            type: "checkbox",
            icon: faBug,
            callback: toggleInspector,
            checked: sidePane === "inspector",
        },
        {
            label: "Docs",
            type: "link",
            icon: faQuestionCircle,
            href: "https://genomespy.app/docs/",
            target: "_blank",
        },
    ];
    /** @type {import("@genome-spy/ui-components/contextMenu").MenuItem[]} */
    const exportActions = [
        {
            label: "Save PNG",
            icon: faFileImage,
            callback: () => void pngExportDialogRef.value.show(),
            disabled: !embedResult,
        },
        {
            label: "Save SVG",
            icon: faFileCode,
            callback: () => void svgExportDialogRef.value.show(),
            disabled: !embedResult,
        },
    ];
    const releaseUrl =
        "https://github.com/genome-spy/genome-spy/releases/tag/v" +
        packageJson.version;

    return html`<gs-playground-toolbar
        .actions=${actions}
        .exportActions=${exportActions}
        .renderer=${renderer}
        .visTitle=${visTitle}
        .version=${packageJson.version}
        .releaseUrl=${releaseUrl}
        @open-examples=${openExamplePicker}
        @select-renderer=${(/** @type {CustomEvent<{renderer: import("./rendererMenu.js").Renderer}>} */ event) => selectRenderer(event.detail.renderer)}
    ></gs-playground-toolbar>`;
};

const debouncedUpdate = debounce(() => update(), 500, false);

function handleEditorChange() {
    if (applyingLoadedSpec) {
        return;
    }

    specRequest?.abort();
    editorState.syncFromEditor(editorRef.value);
    clearSpecQueryParam();
    clearSpecLoadError();
    debouncedUpdate();
}

const editorPaneTemplate = () => html`
    <section id="editor-pane" slot="editor">
        <p
            class="editor-notice"
            role="alert"
            ?data-visible=${Boolean(specLoadError)}
        >
            ${specLoadError}
        </p>
        <p
            class="editor-notice"
            role="status"
            ?data-visible=${autosaveUnavailable}
        >
            ${autosaveUnavailable ? "Local autosave is unavailable. Your changes may be lost when you leave this page." : ""}
        </p>
        ${documentationTemplate()}
        <code-editor
            ${ref(editorRef)}
            .value=${editorState.get()}
            @change=${handleEditorChange}
        ></code-editor>
    </section>
`;

function documentationTemplate() {
    const links = exampleCatalog.find(
        (entry) => entry.id === sourceExampleId
    )?.documentation;
    return links?.length
        ? html`<nav
              class="example-documentation"
              aria-label="Example documentation"
          >
              <span>Described in documentation:</span>
              ${links.map(({ title, url }) => html`<a href=${url} target="_blank" rel="noreferrer">${title}${icon(faArrowUpRightFromSquare).node[0]}</a>`)}
          </nav>`
        : null;
}

const workspaceTemplate = () => html`
    <gs-playground-workspace
        ?hidden=${sidePane === "inspector"}
        .layout=${layout}
        .hasInputBindings=${hasInputBindings}
        .viewState=${workspaceState}
        .fileCount=${Object.keys(files).length}
        .missingFiles=${missingFiles}
    >
        ${editorPaneTemplate()}
        <section
            id="input-bindings-pane"
            ${ref(inputBindingsPaneRef)}
            slot="bindings"
        ></section>
        <section id="file-pane" slot="files">
            <file-pane
                ${ref(filePaneRef)}
                @upload=${() => update(true)}
                .files=${files}
                .missingFiles=${missingFiles}
            ></file-pane>
        </section>
    </gs-playground-workspace>
`;

const layoutTemplate = () => html`
    <section id="playground-layout" class="${layout}">
        <gs-example-picker
            ?open=${isExamplePickerOpen}
            .loading=${isExampleCatalogLoading}
            .error=${exampleCatalogError}
            .entries=${exampleCatalog}
            @close=${closeExamplePicker}
            @open-example=${(
                /** @type {CustomEvent<{ entry: ExampleCatalogEntry }>} */ event
            ) => openCatalogEntry(event.detail.entry)}
        ></gs-example-picker>
        <gs-save-image-dialog
            ${ref(pngExportDialogRef)}
            .openOnConnect=${false}
            .source=${embedResult}
            .roundDimensions=${false}
            background-mode="visualization"
        ></gs-save-image-dialog>
        <gs-save-svg-dialog
            ${ref(svgExportDialogRef)}
            .openOnConnect=${false}
            .source=${embedResult}
            .resizeTarget=${genomeSpyContainerRef.value}
        ></gs-save-svg-dialog>
        ${toolbarTemplate()}
        <gs-split-panel
            .orientation=${layout}
            .reverse=${layout != "vertical"}
            id="main-panel"
        >
            <div
                id="genome-spy-container"
                data-pane-label="Visualization"
                ${ref(genomeSpyContainerRef)}
                slot="1"
            ></div>
            <section id="workspace-pane" data-pane-label="Workspace" slot="2">
                ${workspaceTemplate()}
                <section
                    id="inspector-pane"
                    ${ref(inspectorPaneRef)}
                    ?hidden=${sidePane !== "inspector"}
                ></section>
            </section>
        </gs-split-panel>
    </section>
`;

function renderLayout() {
    render(layoutTemplate(), document.body);
    void ensureInspectorPanel();
}

function syncExamplePickerFromUrl() {
    if (shouldAutoOpenExamplePicker()) {
        openExamplePicker();
    } else if (isExamplePickerOpen) {
        closeExamplePicker();
    }
}

setFavicon(favIcon);
renderLayout();
syncExamplePickerFromUrl();

void loadSpec();

window.addEventListener("popstate", () => {
    renderer = getRendererFromUrl(new URL(window.location.href));
    syncExamplePickerFromUrl();
    void loadSpec();
});

window.addEventListener("hashchange", () => {
    syncExamplePickerFromUrl();
});

/**
 * https://spemer.com/articles/set-favicon-with-javascript.html
 *
 * @param {string} favImg
 */
function setFavicon(favImg) {
    const headTitle = document.querySelector("head");
    const setFavicon = document.createElement("link");
    setFavicon.setAttribute("rel", "shortcut icon");
    setFavicon.setAttribute("href", favImg);
    headTitle.appendChild(setFavicon);
}
