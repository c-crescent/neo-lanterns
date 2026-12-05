/** Deep copy via JSON: core state must be plain JSON anyway, so this also enforces that. */
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
