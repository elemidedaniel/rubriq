/* Reading and writing files: rubric, result and backup. Reading never changes anything until the file is accepted. */

import type { Criterion, Evaluation, Rubric, ScoreRequest } from "../api/types";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const KINDS = ["binary", "scale", "rule"];
const RULES = ["word_count", "includes", "excludes", "pattern", "json"];

export class ImportError extends Error {}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function criterion(v: unknown, i: number): Criterion {
  const at = `Criterion ${i + 1}`;
  if (!obj(v)) throw new ImportError(`${at} is not an object.`);
  if (typeof v.title !== "string" || !v.title.trim()) throw new ImportError(`${at} has no title.`);
  if (typeof v.kind !== "string" || !KINDS.includes(v.kind)) throw new ImportError(`${at} (${v.title}) has an unknown kind. Use binary, scale or rule.`);
  const weight = v.weight === undefined ? 1 : v.weight;
  if (typeof weight !== "number" || !Number.isInteger(weight) || weight < 1 || weight > 10) throw new ImportError(`${at} (${v.title}) needs a weight from 1 to 10.`);
  let rule: Criterion["rule"] = null;
  if (v.kind === "rule") {
    if (!obj(v.rule) || typeof v.rule.type !== "string" || !RULES.includes(v.rule.type)) throw new ImportError(`${at} (${v.title}) is a rule but has no valid rule setting.`);
    rule = v.rule as unknown as Criterion["rule"];
  }
  return {
    id: typeof v.id === "string" && v.id ? v.id : `c${i + 1}`,
    title: v.title,
    description: typeof v.description === "string" ? v.description : "",
    kind: v.kind as Criterion["kind"],
    weight,
    critical: v.critical === true,
    anchors: obj(v.anchors) ? (v.anchors as Record<string, string>) : null,
    rule,
  };
}

/** Parse rubric JSON text. Accepts a bare rubric or a Rubriq result/export file that contains one. */
export function parseRubric(text: string): Rubric {
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError("That file is larger than 2 MB, so it is probably not a rubric.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("That file is not valid JSON.");
  }
  if (obj(data) && obj(data.rubric)) data = data.rubric;
  if (!obj(data) || !Array.isArray(data.criteria)) throw new ImportError("That file does not look like a rubric. It needs a list called criteria.");
  if (data.criteria.length === 0) throw new ImportError("The rubric has no criteria.");
  if (data.criteria.length > 30) throw new ImportError("A rubric can have at most 30 criteria.");
  const criteria = data.criteria.map(criterion);
  const ids = new Set(criteria.map((c) => c.id));
  if (ids.size !== criteria.length) throw new ImportError("Two criteria share the same id.");
  return {
    name: typeof data.name === "string" ? data.name : "",
    description: typeof data.description === "string" ? data.description : "",
    criteria,
  };
}

export const fileSafe = (name: string, fallback: string): string => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || fallback;

export const rubricFile = (r: Rubric): { name: string; text: string } => ({ name: `${fileSafe(r.name, "rubric")}.rubric.json`, text: `${JSON.stringify(r, null, 2)}\n` });

export const resultFile = (request: ScoreRequest, evaluation: Evaluation): { name: string; text: string } => ({
  name: `${fileSafe(evaluation.rubric_name, "result")}.result.json`,
  text: `${JSON.stringify({ rubriq: 1, rubric: request.rubric, submission: request.submission, evaluation }, null, 2)}\n`,
});

/** Save text as a file in the browser. */
export function download(name: string, text: string, type = "application/json"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readFile(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportError("That file is larger than 2 MB.");
  return file.text();
}
