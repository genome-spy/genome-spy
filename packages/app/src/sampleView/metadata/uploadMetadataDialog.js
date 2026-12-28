import { readFileRows } from "@genome-spy/core/data/formats/builtInReader.js";
import {
    faCaretLeft,
    faCaretRight,
    faExclamationCircle,
    faInfoCircle,
    faTimesCircle,
} from "@fortawesome/free-solid-svg-icons";
import { html, css } from "lit";
import BaseDialog, {
    showDialogAndMap,
} from "../../components/generic/baseDialog.js";
import "../../components/generic/dataGrid.js";
import "../../components/generic/uploadDropZone.js";
import "../../components/generic/customSelect.js";
import "./metadataHierarchyConfigurator.js";
import { icon } from "@fortawesome/fontawesome-svg-core";
import { showMessageDialog } from "../../components/generic/messageDialog.js";
import DialogWizardController from "../../components/generic/dialogWizardController.js";
import { buildSetMetadataPayload } from "./metadataUtils.js";
import { inferMetadataFileType, readTextFile } from "./metadataFileUtils.js";
import { validateMetadata } from "./metadataValidation.js";

/**
 * A multi-step dialog for uploading sample metadata, validating it against
 * existing samples, previewing parsed rows, and configuring attribute
 * types/scales before committing to state.
 *
 * It wires together the upload drop zone, validation/preview views, and the
 * metadata hierarchy configurator, then builds the final set-metadata payload
 * (columnar metadata + attribute definitions) on finish.
 */
class UploadMetadataDialog extends BaseDialog {
    static properties = {
        ...super.properties,
        existingSampleIds: {},
        _fileName: { state: true },
        _parsedItems: { state: true },
        _page: { state: true },
    };

    /** @type {ReturnType<typeof validateMetadata>} */
    #validationResult;

    /** @type {import("./metadataUtils.js").MetadataConfig} */
    #metadataConfig;

    /** @type {DialogWizardController} */
    #wizard;

    constructor() {
        super();

        /** @type {Set<string>} */
        this.existingSampleIds = new Set();

        this.dialogTitle = "Load Custom Metadata";

        /** @type {Record<string, any>[]} */
        this._parsedItems = null;

        /** @type {string} */
        this._fileName = null;

        this._page = 0;

        this.#wizard = new DialogWizardController(this, [
            {
                render: () => this.#renderUpload(),
                canAdvance: () => this._parsedItems != null,
            },
            {
                render: () => this.#renderPreview(),
                canAdvance: () =>
                    this.#validationResult?.statistics?.samplesInBoth?.size > 0,
            },
            {
                render: () => this.#renderConfiguration(),
                onAdvance: () => this.#submit(),
            },
        ]);
    }

    static styles = [
        ...super.styles,
        css`
            dialog {
                width: 600px;
            }

            .upload-stats {
                margin-top: var(--gs-basic-spacing, 10px);
                font-size: 90%;
            }
        `,
    ];

    #submit() {
        const metadataConfig = this.#metadataConfig;
        if (!metadataConfig) {
            throw new Error("Metadata configuration is missing");
        }
        if (metadataConfig.invalidInheritLeafNodes.length > 0) {
            showMessageDialog(
                "Some leaf attributes are set to inherit a type, but no ancestor defines one. Select a concrete type for those leaves or define a type higher in the hierarchy.",
                { title: "Warning", type: "warning", mount: this.parentElement }
            );
            return false;
        }

        const columnarMetadata = buildSetMetadataPayload(
            this._parsedItems,
            this.existingSampleIds,
            metadataConfig
        );

        this.finish({
            ok: true,
            data: columnarMetadata,
        });
        this.triggerClose();
        return false;
    }

    /**
     * @param {File} file
     */
    async #processFile(file) {
        const textContent = await readTextFile(file);

        // TODO: Do all sorts of validation. There must be a sample column, etc.

        const type = inferMetadataFileType(textContent, file.name);

        this._parsedItems =
            /** @type {import("@genome-spy/core/data/dataReadout.js").Datum[]} */
            (readFileRows(textContent, { type, parse: "auto" }));
        this._fileName = file.name;

        this.#validationResult = validateMetadata(
            this.existingSampleIds,
            this._parsedItems
        );

        this.#wizard.advance(1);
    }

    /**
     * @param {import("@genome-spy/ui-components/filePicker").FilesChosenEvent} e
     */
    async #onFilesChosen(e) {
        const file = e.detail.files[0];
        await this.#processFile(file);
    }

    #renderUpload() {
        return html`${INTRO_TEXT}

            <gs-upload-drop-zone
                accept=".csv,.tsv,.json"
                @gs-files-chosen=${(
                    /** @type {import("@genome-spy/ui-components/filePicker").FilesChosenEvent} */ e
                ) => this.#onFilesChosen(e)}
            ></gs-upload-drop-zone>`;
    }

    #renderValidationResults() {
        if (this.#validationResult.error) {
            return html`<div class="gs-alert danger">
                ${icon(faTimesCircle).node[0]}
                <div>
                    <p>Errors found in metadata:</p>
                    <ul>
                        ${this.#validationResult.error.map(
                            (err) => html`<li>${formatErrorEntry(err)}</li>`
                        )}
                    </ul>
                    <p>Please fix the errors and try again.</p>
                </div>
            </div>`;
        } else if (this.#validationResult.statistics) {
            const stats = this.#validationResult.statistics;
            const caveats =
                stats.unknownSamples.size > 0 ||
                stats.notCoveredSamples.size > 0;
            return html`<div
                class="${caveats ? "gs-alert warning" : "gs-alert info"}"
            >
                ${icon(caveats ? faExclamationCircle : faInfoCircle).node[0]}
                <div>
                    <p>
                        ${
                            caveats
                                ? "Metadata loaded (with caveats)!"
                                : "Metadata loaded successfully!"
                        }
                    </p>
                    <ul>
                        <li>
                            Unknown samples to be ignored:
                            <span>${stats.unknownSamples.size}</span
                            >${formatCases(stats.unknownSamples)}
                        </li>
                        <li>
                            Existing samples not covered by loaded metadata:
                            <span>${stats.notCoveredSamples.size}</span
                            >${formatCases(stats.notCoveredSamples)}
                        </li>
                        <li>
                            Matching samples:
                            <span>${stats.samplesInBoth.size}</span>
                        </li>
                    </ul>
                </div>
            </div>`;
        }
    }

    #renderPreview() {
        return html`
            ${this.#renderValidationResults()}

            <p>Data preview (<code>${this._fileName}</code>):</p>

            <div style="margin-top: var(--gs-basic-spacing, 10px)">
                <gs-data-grid
                    .items=${this._parsedItems}
                    style="height: 240px"
                ></gs-data-grid>
            </div>
        `;
    }

    #renderConfiguration() {
        return html`<gs-metadata-hierarchy-configurator
            .metadataRecords=${this._parsedItems}
            @metadata-config-change=${(/** @type {CustomEvent} */ e) => {
                this.#metadataConfig = e.detail;
            }}
        ></gs-metadata-hierarchy-configurator>`;
    }

    renderBody() {
        return this.#wizard.currentPage.render();
    }

    renderButtons() {
        const next = this.#wizard.isLastPage
            ? { label: "Finish", icon: null }
            : { label: "Next", icon: faCaretRight };

        return [
            this.makeCloseButton("Cancel"),
            this.makeButton("Previous", () => this.#wizard.advance(-1), {
                iconDef: faCaretLeft,
                disabled: this.#wizard.isFirstPage,
            }),
            this.makeButton(next.label, () => this.#wizard.advance(1), {
                iconDef: next.icon ?? undefined,
                disabled: !this.#wizard.canAdvance(),
                isPrimary: true,
            }),
        ];
    }

    resetWizard() {
        this.#wizard.reset();
        this._parsedItems = null;
        this._fileName = null;
    }
}

customElements.define("gs-upload-metadata-dialog", UploadMetadataDialog);

const INTRO_TEXT = html`<p>
        This wizard helps you load custom metadata for samples in the current
        visualization.
    </p>

    <p>
        Select a metadata file (CSV, TSV, or JSON). The file must include a
        header row and a <em>sample</em> column that uniquely identifies each
        sample. Additional columns will be added as new metadata fields.
    </p>

    <p>
        After upload, you can preview the rows, configure attribute types and
        scales, and only samples that match existing IDs will be kept.
    </p>`;

/**
 * @param {import("../sampleView.js").default} sampleView
 * @param {HTMLElement} [mount]
 */
export function showUploadMetadataDialog(sampleView, mount) {
    if (sampleView.disposed) {
        return Promise.resolve(false);
    }
    return showDialogAndMap(
        "gs-upload-metadata-dialog",
        (/** @type {UploadMetadataDialog} */ el) => {
            el.existingSampleIds = new Set(
                sampleView.sampleHierarchy.sampleData.ids
            );
            el.resetWizard();
        },
        (result) => {
            if (!result.ok || sampleView.disposed) {
                return false;
            }

            const uploadResult =
                /** @type {import("../state/payloadTypes.js").SetMetadata} */ (
                    result.data
                );
            return sampleView.runCohortOperation(() => {
                sampleView.intentExecutor.dispatch(
                    sampleView.actions.addMetadata(uploadResult)
                );
                return true;
            });
        },
        { mount }
    );
}

/**
 * @param {Iterable<string>} cases
 * @param {number} [maxCasesToShow]
 */
function formatCases(cases, maxCasesToShow = 3) {
    const caseArr = Array.from(cases);

    /**
     * @param {string[]} arr
     * @param {string} [sep]
     */
    const join = (arr, sep = ", ") =>
        arr.map((c, i) => html`${i > 0 ? sep : ""}<code>${c}</code>`);

    if (caseArr.length === 0) {
        return "";
    } else if (caseArr.length <= maxCasesToShow) {
        return html` (e.g., ${join(caseArr)})`;
    } else {
        const shownCases = caseArr.slice(0, maxCasesToShow);
        return html` (e.g., ${join(shownCases)} and
        ${caseArr.length - maxCasesToShow} more)`;
    }
}

/**
 *
 * @param {{message: string, count: number, cases: string[]}} entry
 */
function formatErrorEntry(entry) {
    if (entry.cases.length > 0) {
        return html`${entry.message}${formatCases(entry.cases)}`;
    } else if (entry.count > 1) {
        return html`${entry.message} (occurred ${entry.count} times)`;
    } else {
        return entry.message;
    }
}
