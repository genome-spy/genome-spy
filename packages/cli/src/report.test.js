import { expect, test } from "vitest";
import { addDiagnostic, createReport } from "./report.js";

test("the first diagnostic survives when many checks report long findings", () => {
    const report = createReport();
    addDiagnostic(report, {
        stage: "schema",
        message: "Invalid encoding type.",
        file: "spec.json",
        pointer: "/encoding/x/type",
    });
    for (let index = 0; index < 20; index++) {
        addDiagnostic(report, {
            stage: "schema",
            message: "field ".repeat(1000),
        });
    }
    expect(report.diagnostics[0].pointer).toBe("/encoding/x/type");
    expect(report.diagnostics.at(-1).message.length).toBeLessThan(6000);
    expect(report.diagnostics.length).toBeLessThan(21);
    expect(report.truncated).toBe(true);
});
