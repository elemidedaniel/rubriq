/* Browser storage that never throws. The key is kept apart: this tab only, unless the person opts in. */

import type { ProviderId } from "../api/types";
import { emptyCriterion, emptyDraft, type DraftCriterion, type DraftRubric } from "./rubric";

const WORK = "rubriq-work";
const SETTINGS = "rubriq-settings";
const KEY = "rubriq-key";

function read(store: Storage | undefined, name: string): string | null {
  try {
    return store?.getItem(name) ?? null;
  } catch {
    return null;
  }
}
function write(store: Storage | undefined, name: string, value: string | null): void {
  try {
    if (value === null) store?.removeItem(name);
    else store?.setItem(name, value);
  } catch {
    /* storage can be blocked or full; the app still works for this visit */
  }
}
const local = (): Storage | undefined => (typeof localStorage === "undefined" ? undefined : localStorage);
const session = (): Storage | undefined => (typeof sessionStorage === "undefined" ? undefined : sessionStorage);

export interface Candidate {
  label: string;
  answer: string;
}

export interface Work {
  rubric: DraftRubric;
  question: string;
  answer: string;
  reference: string;
  runs: number;
  candidates: Candidate[];
}

export const emptyCandidates = (): Candidate[] => [
  { label: "A", answer: "" },
  { label: "B", answer: "" },
];

export const emptyWork = (): Work => ({ rubric: emptyDraft(), question: "", answer: "", reference: "", runs: 3, candidates: emptyCandidates() });

function readCandidates(v: unknown): Candidate[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > 4) return emptyCandidates();
  const ok = v.every((c) => typeof c === "object" && c !== null && typeof (c as Candidate).label === "string" && typeof (c as Candidate).answer === "string");
  return ok ? (v as Candidate[]) : emptyCandidates();
}

/** Keep each stored field only if it still has the right type; a bad draft must not break the app. */
function like<T>(blank: T, stored: unknown): T {
  if (typeof blank !== "object" || blank === null) return typeof stored === typeof blank ? (stored as T) : blank;
  const from = (typeof stored === "object" && stored !== null ? stored : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(blank).map(([k, v]) => [k, like(v, from[k])])) as T;
}

const repair = (c: unknown): DraftCriterion => like(emptyCriterion(), c);

export function loadWork(): Work {
  const raw = read(local(), WORK);
  if (!raw) return emptyWork();
  try {
    const w = JSON.parse(raw) as Partial<Work>;
    if (!w.rubric || !Array.isArray(w.rubric.criteria) || w.rubric.criteria.length === 0) return emptyWork();
    return {
      rubric: {
        name: like("", w.rubric.name),
        description: like("", w.rubric.description),
        criteria: w.rubric.criteria.map(repair),
        ...(w.rubric.thresholds && { thresholds: like({ excellent: 85, good: 70, needs_work: 50 }, w.rubric.thresholds) }),
      },
      question: typeof w.question === "string" ? w.question : "",
      answer: typeof w.answer === "string" ? w.answer : "",
      reference: typeof w.reference === "string" ? w.reference : "",
      runs: [1, 3, 5].includes(Number(w.runs)) ? Number(w.runs) : 3,
      candidates: readCandidates(w.candidates),
    };
  } catch {
    return emptyWork();
  }
}

export const saveWork = (w: Work): void => write(local(), WORK, JSON.stringify(w));

export interface Settings {
  provider: ProviderId;
  model: string;
  baseUrl: string;
  remember: boolean;
}

export const defaultSettings = (): Settings => ({ provider: "groq", model: "", baseUrl: "", remember: false });

export function loadSettings(): Settings {
  const raw = read(local(), SETTINGS);
  if (!raw) return defaultSettings();
  try {
    const s = JSON.parse(raw) as Partial<Settings>;
    const provider = s.provider === "mock" || s.provider === "openai-compatible" ? s.provider : "groq";
    return {
      provider,
      model: typeof s.model === "string" ? s.model : "",
      baseUrl: typeof s.baseUrl === "string" ? s.baseUrl : "",
      remember: s.remember === true,
    };
  } catch {
    return defaultSettings();
  }
}

export const saveSettings = (s: Settings): void => write(local(), SETTINGS, JSON.stringify(s));

export function loadKey(): string {
  return read(session(), KEY) ?? read(local(), KEY) ?? "";
}

/** Session only by default. With `remember`, also kept on this device. Empty clears both. */
export function saveKey(key: string, remember: boolean): void {
  write(session(), KEY, key && !remember ? key : null);
  write(local(), KEY, key && remember ? key : null);
}
