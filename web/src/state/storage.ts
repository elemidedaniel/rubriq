/* Browser storage that never throws. The key is kept apart: this tab only, unless the person opts in. */

import type { ProviderId } from "../api/types";
import { emptyDraft, type DraftRubric } from "./rubric";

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

export interface Work {
  rubric: DraftRubric;
  question: string;
  answer: string;
  reference: string;
  runs: number;
}

export const emptyWork = (): Work => ({ rubric: emptyDraft(), question: "", answer: "", reference: "", runs: 3 });

export function loadWork(): Work {
  const raw = read(local(), WORK);
  if (!raw) return emptyWork();
  try {
    const w = JSON.parse(raw) as Partial<Work>;
    if (!w.rubric || !Array.isArray(w.rubric.criteria) || w.rubric.criteria.length === 0) return emptyWork();
    return {
      rubric: w.rubric,
      question: typeof w.question === "string" ? w.question : "",
      answer: typeof w.answer === "string" ? w.answer : "",
      reference: typeof w.reference === "string" ? w.reference : "",
      runs: [1, 3, 5].includes(Number(w.runs)) ? Number(w.runs) : 3,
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
