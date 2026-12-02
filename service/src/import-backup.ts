import { readFile } from "node:fs/promises";
import { DynamoBattleStationStore } from "./dynamo-store.js";
import { normalizeAssignments, validWorkspace } from "../../ui/src/model.js";

interface Options {
  file: string;
  stage: "local" | "preview" | "production";
  table: string;
  endpoint?: string;
  baseRevision: number;
  dryRun: boolean;
  allowAws: boolean;
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}

function options(): Options {
  const file = argument("file");
  const stageValue = argument("stage") ?? "local";
  if (!["local", "preview", "production"].includes(stageValue)) {
    throw new Error("--stage must be local, preview, or production.");
  }
  if (!file) throw new Error("Pass --file <validated-backup.json>.");
  const baseRevision = Number(argument("base-revision") ?? "0");
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) {
    throw new Error("--base-revision must be a non-negative safe integer.");
  }
  const endpoint = argument("endpoint");
  const allowAws = process.argv.includes("--allow-aws");
  if (allowAws && endpoint) {
    throw new Error("Do not combine --allow-aws with a local endpoint.");
  }
  if (!allowAws && stageValue !== "local") {
    throw new Error("AWS imports require --allow-aws and an explicitly selected stage.");
  }
  const table = argument("table") ?? "frc7028-manufacturing-local";
  if (allowAws && argument("table") === undefined) {
    throw new Error("AWS imports require --table <deployed-table-name>.");
  }
  if (!allowAws && endpoint) process.env.DYNAMODB_ENDPOINT = endpoint;
  if (!allowAws) process.env.DYNAMODB_ENDPOINT ??= "http://127.0.0.1:8765";
  return {
    file,
    stage: stageValue as Options["stage"],
    table,
    endpoint,
    baseRevision,
    dryRun: process.argv.includes("--dry-run"),
    allowAws,
  };
}

const selected = options();
const bytes = await readFile(selected.file);
if (bytes.length > 8_000_000) throw new Error("Backup exceeds the 8 MB workspace limit.");
let parsed: unknown;
try {
  parsed = JSON.parse(bytes.toString("utf8"));
} catch {
  throw new Error("Backup is not valid JSON.");
}
const candidate =
  parsed &&
  typeof parsed === "object" &&
  "workspace" in parsed &&
  (parsed as { workspace?: unknown }).workspace
    ? (parsed as { workspace: unknown }).workspace
    : parsed;
if (!validWorkspace(candidate)) {
  throw new Error("Backup is not a valid BattleStation workspace.");
}
const workspace = normalizeAssignments(candidate);
const summary = {
  stage: selected.stage,
  schemaVersion: workspace.schemaVersion ?? 2,
  parts: workspace.parts.length,
  cots: workspace.cots?.length ?? 0,
  materials: workspace.materials.length,
  projects: workspace.projects?.length ?? 0,
  prototypes: workspace.prototypes?.length ?? 0,
  designs: workspace.designs?.length ?? 0,
  bytes: bytes.length,
  dryRun: selected.dryRun,
};
console.log(JSON.stringify(summary, null, 2));
if (!selected.dryRun) {
  const store = new DynamoBattleStationStore(selected.table, selected.stage);
  const saved = await store.saveWorkspace(
    selected.baseRevision,
    JSON.stringify(workspace),
  );
  console.log(`Published workspace revision ${saved.revision}.`);
}
