/* The rubric as the person edits it (all text fields), plus checks and conversion to the API shape. */

import type { Criterion, Kind, RuleSpec, Rubric, Thresholds } from "../api/types";

export type RuleType = RuleSpec["type"];

export interface DraftRule {
  type: RuleType;
  minWords: string;
  maxWords: string;
  terms: string; // one per line or comma separated
  mode: "all" | "any";
  pattern: string;
  mustMatch: boolean;
}

export interface DraftCriterion {
  key: string;
  title: string;
  description: string;
  kind: Kind;
  weight: number;
  critical: boolean;
  anchors: Record<"1" | "2" | "3" | "4" | "5", string>;
  rule: DraftRule;
}

export interface DraftRubric {
  name: string;
  description: string;
  criteria: DraftCriterion[];
  thresholds?: Thresholds;
}

export const LIMITS = { name: 120, title: 120, description: 1000, criteria: 30, terms: 50, term: 100, pattern: 200 };

let counter = 0;
export const newKey = (): string => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

export const emptyRule = (): DraftRule => ({
  type: "word_count",
  minWords: "",
  maxWords: "",
  terms: "",
  mode: "all",
  pattern: "",
  mustMatch: true,
});

export const emptyCriterion = (kind: Kind = "binary"): DraftCriterion => ({
  key: newKey(),
  title: "",
  description: "",
  kind,
  weight: 1,
  critical: false,
  anchors: { "1": "", "2": "", "3": "", "4": "", "5": "" },
  rule: emptyRule(),
});

export const emptyDraft = (): DraftRubric => ({ name: "", description: "", criteria: [emptyCriterion()] });

export function addCriterion(d: DraftRubric, kind: Kind = "binary"): DraftRubric {
  if (d.criteria.length >= LIMITS.criteria) return d;
  return { ...d, criteria: [...d.criteria, emptyCriterion(kind)] };
}

export function updateCriterion(d: DraftRubric, key: string, patch: Partial<DraftCriterion>): DraftRubric {
  return { ...d, criteria: d.criteria.map((c) => (c.key === key ? { ...c, ...patch } : c)) };
}

export function removeCriterion(d: DraftRubric, key: string): DraftRubric {
  return { ...d, criteria: d.criteria.filter((c) => c.key !== key) };
}

export function moveCriterion(d: DraftRubric, key: string, by: -1 | 1): DraftRubric {
  const i = d.criteria.findIndex((c) => c.key === key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= d.criteria.length) return d;
  const next = [...d.criteria];
  const a = next[i];
  const b = next[j];
  if (!a || !b) return d;
  next[i] = b;
  next[j] = a;
  return { ...d, criteria: next };
}

export function slugify(title: string): string {
  const s = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return s || "criterion";
}

export function splitTerms(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function fromRubric(r: Rubric): DraftRubric {
  return {
    name: r.name,
    description: r.description,
    ...(r.thresholds && { thresholds: r.thresholds }),
    criteria: r.criteria.map((c) => {
      const rule = emptyRule();
      if (c.rule) {
        rule.type = c.rule.type;
        if (c.rule.type === "word_count") {
          rule.minWords = c.rule.min_words ? String(c.rule.min_words) : "";
          rule.maxWords = c.rule.max_words ? String(c.rule.max_words) : "";
        } else if (c.rule.type === "includes") {
          rule.terms = c.rule.terms.join("\n");
          rule.mode = c.rule.mode;
        } else if (c.rule.type === "excludes") {
          rule.terms = c.rule.terms.join("\n");
        } else if (c.rule.type === "pattern") {
          rule.pattern = c.rule.pattern;
          rule.mustMatch = c.rule.must_match;
        }
      }
      return {
        key: newKey(),
        title: c.title,
        description: c.description,
        kind: c.kind,
        weight: c.weight,
        critical: c.critical,
        anchors: { "1": "", "2": "", "3": "", "4": "", "5": "", ...(c.anchors ?? {}) },
        rule,
      };
    }),
  };
}

export interface Problems {
  rubric: string[];
  byKey: Record<string, string[]>;
}

function toRule(r: DraftRule, problems: string[]): RuleSpec | null {
  switch (r.type) {
    case "word_count": {
      const min = r.minWords.trim() === "" ? 0 : Number(r.minWords);
      const max = r.maxWords.trim() === "" ? null : Number(r.maxWords);
      if (!Number.isInteger(min) || min < 0) problems.push("Minimum words must be a whole number, 0 or more.");
      if (max !== null && (!Number.isInteger(max) || max < 1)) problems.push("Maximum words must be a whole number, 1 or more.");
      if (max !== null && Number.isInteger(max) && Number.isInteger(min) && max < min) problems.push("Maximum words must be at least the minimum.");
      if (min === 0 && max === null) problems.push("Set a minimum or a maximum number of words.");
      return { type: "word_count", min_words: min, max_words: max };
    }
    case "includes":
    case "excludes": {
      const terms = splitTerms(r.terms);
      if (!terms.length) problems.push("Add at least one word or phrase, one per line.");
      if (terms.length > LIMITS.terms) problems.push(`Use at most ${LIMITS.terms} words or phrases.`);
      if (terms.some((t) => t.length > LIMITS.term)) problems.push(`Each phrase must be ${LIMITS.term} characters or fewer.`);
      return r.type === "includes" ? { type: "includes", terms, mode: r.mode } : { type: "excludes", terms };
    }
    case "pattern":
      if (!r.pattern.trim()) problems.push("Enter a pattern.");
      if (r.pattern.length > LIMITS.pattern) problems.push(`The pattern must be ${LIMITS.pattern} characters or fewer.`);
      return { type: "pattern", pattern: r.pattern, must_match: r.mustMatch };
    case "json":
      return { type: "json" };
  }
}

/** Check the draft. `rubric` is set only when there are no problems. */
export function validate(d: DraftRubric): { rubric: Rubric | null; problems: Problems } {
  const problems: Problems = { rubric: [], byKey: {} };
  if (!d.name.trim()) problems.rubric.push("Give the rubric a name.");
  if (d.name.length > LIMITS.name) problems.rubric.push(`The name must be ${LIMITS.name} characters or fewer.`);
  if (d.criteria.length === 0) problems.rubric.push("Add at least one criterion.");
  if (d.criteria.length > LIMITS.criteria) problems.rubric.push(`Use at most ${LIMITS.criteria} criteria.`);

  const used = new Set<string>();
  const criteria: Criterion[] = [];
  for (const c of d.criteria) {
    const list: string[] = [];
    if (!c.title.trim()) list.push("Give this criterion a title.");
    if (c.title.length > LIMITS.title) list.push(`The title must be ${LIMITS.title} characters or fewer.`);
    if (c.description.length > LIMITS.description) list.push(`The description must be ${LIMITS.description} characters or fewer.`);
    const rule = c.kind === "rule" ? toRule(c.rule, list) : null;

    let id = slugify(c.title);
    for (let n = 2; used.has(id); n++) id = `${slugify(c.title)}_${n}`.slice(0, 64);
    used.add(id);

    const anchors =
      c.kind === "scale"
        ? Object.fromEntries(Object.entries(c.anchors).filter(([, v]) => v.trim() !== ""))
        : {};
    if (list.length) problems.byKey[c.key] = list;
    criteria.push({
      id,
      title: c.title.trim(),
      description: c.description.trim(),
      kind: c.kind,
      weight: Math.min(10, Math.max(1, Math.round(c.weight))),
      critical: c.critical,
      anchors: Object.keys(anchors).length ? anchors : null,
      rule,
    });
  }
  const ok = problems.rubric.length === 0 && Object.keys(problems.byKey).length === 0;
  return {
    rubric: ok ? { name: d.name.trim(), description: d.description.trim(), criteria, ...(d.thresholds && { thresholds: d.thresholds }) } : null,
    problems,
  };
}
