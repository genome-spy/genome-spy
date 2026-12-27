/**
 * Only the source owner's fixed prefix can bound a read for future children.
 * A static filter reads extra fields without changing the expansion's header.
 * @param {import("./operator.js").Operator[]} operators In source order.
 * @returns {import("./operator.js").HeaderProjection | undefined}
 */
export function planHeaderProjection(operators) {
    const [first, second, third] = operators;
    const filter = first?.name === "filter" ? first : undefined;
    const expansion = filter ? second : first;
    const project = filter ? third : second;
    if (!expansion?.projectHeader || project?.name !== "project") return;

    const fields = project.inputFields?.("*") ?? "*";
    if (fields === "*") return;
    const plan = expansion.projectHeader(fields);
    if (!plan || !filter) return plan;
    const required = filter.inputFields?.(plan.required) ?? "*";
    if (required !== "*") return { ...plan, required };
}
