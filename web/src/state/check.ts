/* Offline, instant advice on a rubric before scoring. It never blocks scoring. */

import { slugify, type DraftCriterion, type DraftRubric } from "./rubric";

export interface Suggestion {
  id: string;
  /** Draft key of the criterion the advice is about, if there is one. */
  key: string | null;
  message: string;
}

const VAGUE = /\b(good|nice|better|best|quality|proper|properly|appropriate|decent|great)\b/i;
const SERIOUS = /\b(accura|correct|true|safe|safety|legal|harm|false|honest|factual)/i;
const label = (c: DraftCriterion): string => `"${c.title.trim() || "Untitled"}"`;

function near(a: string, b: string): boolean {
  const x = slugify(a);
  const y = slugify(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const xs = new Set(x.split("_"));
  const ys = new Set(y.split("_"));
  const shared = [...xs].filter((w) => ys.has(w)).length;
  return shared / Math.max(xs.size, ys.size) >= 0.8 && Math.min(xs.size, ys.size) >= 2;
}

export function checkRubric(d: DraftRubric): Suggestion[] {
  const out: Suggestion[] = [];
  const cs = d.criteria.filter((c) => c.title.trim());
  const add = (id: string, key: string | null, message: string) => out.push({ id: `${id}:${key ?? ""}`, key, message });

  if (cs.length > 0 && cs.length < 3) add("few", null, "Fewer than 3 criteria. The score will be coarse, so add the points a good answer must hit.");
  if (cs.length > 12) add("many", null, "More than 12 criteria. Long checklists are tiring to read and dilute the important points. Merge or drop the minor ones.");

  const total = cs.reduce((s, c) => s + c.weight, 0);
  for (const c of cs) {
    if (cs.length > 1 && c.weight / total > 0.5) add("heavy", c.key, `${label(c)} holds more than half of the total weight. The other criteria barely move the score.`);
  }
  if (cs.length >= 4 && cs.every((c) => c.weight === cs[0]?.weight)) {
    add("flat", null, "Every criterion has the same weight. Give more weight to what matters most.");
  }
  if (cs.length > 1 && cs.every((c) => c.critical)) {
    add("allcritical", null, "Every criterion is critical, so any single miss fails the whole answer. Keep critical for the must-haves only.");
  }
  if (cs.length > 0 && !cs.some((c) => c.critical)) {
    const serious = cs.find((c) => SERIOUS.test(c.title));
    if (serious) add("nocritical", serious.key, `${label(serious)} sounds like a must-have. Mark it critical so a failure cannot be hidden by other good scores.`);
  }

  for (const c of cs) {
    if (/\band\b/i.test(c.title) && c.kind !== "rule") add("two", c.key, `${label(c)} seems to check two things. Split it so a score tells you which one failed.`);
    if (VAGUE.test(c.title) && !c.description.trim() && c.kind !== "rule") add("vague", c.key, `${label(c)} is a vague word. Add a description of what good looks like.`);
    else if (c.kind !== "rule" && !c.description.trim()) add("nodesc", c.key, `${label(c)} has no description. The AI judge scores more consistently with one.`);
  }

  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i];
      const b = cs[j];
      if (a && b && near(a.title, b.title)) add("dup", b.key, `${label(b)} is almost the same as ${label(a)}. Keep one, or make them clearly different.`);
    }
  }
  return out;
}
