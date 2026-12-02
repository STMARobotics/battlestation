import { normalizeAssignments } from "../src/model.js";

export function memoryStore(initial = null) {
  let record = initial
    ? {
        revision: initial.revision,
        workspace: structuredClone(initial.workspace),
        stateJson: JSON.stringify(initial.workspace),
      }
    : null;
  return {
    stage: "local",
    async loadWorkspace() {
      return record ? structuredClone(record) : null;
    },
    async saveWorkspace(baseRevision, stateJson) {
      if ((record?.revision ?? 0) !== baseRevision) {
        throw Object.assign(new Error("Workspace conflict."), { status: 409 });
      }
      const workspace = normalizeAssignments(JSON.parse(stateJson));
      record = {
        workspace,
        stateJson: JSON.stringify(workspace),
        revision: baseRevision + 1,
      };
      return structuredClone(record);
    },
  };
}
