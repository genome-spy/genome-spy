/** Bind verified UCSC fields to one portable native BigBed view. */
import definitions from "./interval-profiles.json" with { type: "json" };
import base from "./templates/annotation-interval-v1.json" with { type: "json" };

const downloadHost = "https://hgdownload.soe.ucsc.edu";
const profiles = new Map(
    definitions.profiles.flatMap(({ files, ...profile }) =>
        Object.entries(files).map(([id, path]) => [
            id,
            { ...profile, url: downloadHost + path },
        ])
    )
);

/** Build a native BigBed spec for a checked track ID and exact source URL.
 * @param {string | undefined} id UCSC track ID
 * @param {string} url Original hg38 file address
 */
export function intervalView(id, url) {
    const profile = id && profiles.get(id);
    if (!profile || profile.url !== url) return undefined;

    const [detail, hint] = base.layer;
    if (!("layer" in detail) || !detail.layer || !detail.transform)
        throw new Error("Missing packed interval view");
    const [blocks, labels] = detail.layer;
    const category = profile.category;
    const palette =
        category &&
        definitions.palettes[
            /** @type {keyof typeof definitions.palettes} */ (category.palette)
        ];
    const swatch =
        category && palette
            ? {
                  field: "intervalCategory",
                  type: "nominal",
                  scale: {
                      domain: Object.keys(palette.colors),
                      range: Object.values(palette.colors),
                  },
                  legend: {
                      title: palette.title,
                      orient: "bottom",
                      direction: "horizontal",
                      columns: 3,
                  },
              }
            : undefined;

    // Unknown source values keep their original tooltip text and a neutral fill.
    const transform = [...detail.transform];
    if (category && swatch) {
        const field = "datum[" + JSON.stringify(category.field) + "]";
        transform.push({
            type: "formula",
            as: "intervalCategory",
            expr: `indexof(${JSON.stringify(swatch.scale.domain)}, ${field}) >= 0 ? ${field} : 'Other'`,
        });
    }
    const rectangles = {
        ...blocks,
        encoding: {
            ...blocks.encoding,
            ...(swatch ? { color: swatch } : {}),
        },
    };
    const label = profile.label && {
        ...labels,
        encoding: {
            ...labels.encoding,
            text: { type: "nominal", field: profile.label },
        },
    };
    const fields = profile.fields.map((field) => ({
        field: field.field,
        title: field.title,
        type: "numeric" in field && field.numeric ? "quantitative" : "nominal",
    }));
    return {
        ...base,
        params: [
            { name: "trackUrl", value: url },
            { name: "detailWindow", value: profile.window },
        ],
        layer: [
            {
                ...detail,
                layer: label ? [rectangles, label] : [rectangles],
                transform,
                encoding: {
                    tooltip: [...fields, ...(detail.encoding.tooltip ?? [])],
                },
            },
            hint,
        ],
    };
}
