/* Saved runs and rubrics, kept in this browser (IndexedDB, decision D3).
   If the browser blocks storage we fall back to memory, so scoring always works; `persistent` says which. */

import type { Evaluation, Rubric, ScoreRequest } from "../api/types";
import { ImportError, MAX_IMPORT_BYTES } from "./transfer";

export const MAX_RUNS = 200;

export interface RunRecord {
  id: string;
  at: number;
  request: ScoreRequest;
  evaluation: Evaluation;
}

export interface SavedRubric {
  id: string;
  at: number;
  name: string;
  rubric: Rubric;
}

export interface Backup {
  rubriq: 1;
  kind: "backup";
  runs: RunRecord[];
  rubrics: SavedRubric[];
}

export interface Db {
  persistent: boolean;
  runs(): Promise<RunRecord[]>;
  putRun(r: RunRecord): Promise<void>;
  deleteRun(id: string): Promise<void>;
  clearRuns(): Promise<void>;
  rubrics(): Promise<SavedRubric[]>;
  putRubric(r: SavedRubric): Promise<void>;
  deleteRubric(id: string): Promise<void>;
}

export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const newest = <T extends { at: number }>(list: T[]): T[] => [...list].sort((a, b) => b.at - a.at);

async function trim(db: Db): Promise<void> {
  const all = newest(await db.runs());
  for (const old of all.slice(MAX_RUNS)) await db.deleteRun(old.id);
}

export function memoryDb(): Db {
  const runs = new Map<string, RunRecord>();
  const rubrics = new Map<string, SavedRubric>();
  const db: Db = {
    persistent: false,
    runs: async () => newest([...runs.values()]),
    putRun: async (r) => {
      runs.set(r.id, r);
      await trim(db);
    },
    deleteRun: async (id) => void runs.delete(id),
    clearRuns: async () => runs.clear(),
    rubrics: async () => newest([...rubrics.values()]),
    putRubric: async (r) => void rubrics.set(r.id, r),
    deleteRubric: async (id) => void rubrics.delete(id),
  };
  return db;
}

const done = <T,>(req: IDBRequest<T>): Promise<T> => new Promise((ok, no) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => no(req.error);
});

function idb(handle: IDBDatabase): Db {
  const tx = (store: "runs" | "rubrics", mode: IDBTransactionMode) => handle.transaction(store, mode).objectStore(store);
  const db: Db = {
    persistent: true,
    runs: async () => newest(await done(tx("runs", "readonly").getAll() as IDBRequest<RunRecord[]>)),
    putRun: async (r) => {
      await done(tx("runs", "readwrite").put(r));
      await trim(db);
    },
    deleteRun: async (id) => void (await done(tx("runs", "readwrite").delete(id))),
    clearRuns: async () => void (await done(tx("runs", "readwrite").clear())),
    rubrics: async () => newest(await done(tx("rubrics", "readonly").getAll() as IDBRequest<SavedRubric[]>)),
    putRubric: async (r) => void (await done(tx("rubrics", "readwrite").put(r))),
    deleteRubric: async (id) => void (await done(tx("rubrics", "readwrite").delete(id))),
  };
  return db;
}

export async function openDb(name = "rubriq"): Promise<Db> {
  try {
    if (typeof indexedDB === "undefined") return memoryDb();
    const handle = await new Promise<IDBDatabase>((ok, no) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("runs", { keyPath: "id" });
        req.result.createObjectStore("rubrics", { keyPath: "id" });
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => no(req.error);
      req.onblocked = () => no(new Error("blocked"));
    });
    return idb(handle);
  } catch {
    return memoryDb();
  }
}

let shared: Promise<Db> | null = null;
export const getDb = (): Promise<Db> => (shared ??= openDb());
export const resetDbForTests = (): void => {
  shared = null;
};

export async function makeBackup(db: Db): Promise<Backup> {
  return { rubriq: 1, kind: "backup", runs: await db.runs(), rubrics: await db.rubrics() };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseBackup(text: string): Backup {
  if (text.length > MAX_IMPORT_BYTES * 10) throw new ImportError("That backup is too large.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("That file is not valid JSON.");
  }
  if (!isObj(data) || data.kind !== "backup" || !Array.isArray(data.runs) || !Array.isArray(data.rubrics)) throw new ImportError("That is not a Rubriq backup file.");
  const runs = data.runs.filter((r): r is RunRecord => isObj(r) && typeof r.id === "string" && typeof r.at === "number" && isObj(r.request) && isObj(r.evaluation));
  const rubrics = data.rubrics.filter((r): r is SavedRubric => isObj(r) && typeof r.id === "string" && typeof r.at === "number" && typeof r.name === "string" && isObj(r.rubric));
  if (runs.length !== data.runs.length || rubrics.length !== data.rubrics.length) throw new ImportError("Some entries in that backup are damaged, so nothing was imported.");
  return { rubriq: 1, kind: "backup", runs, rubrics };
}

/** Merge a backup into the store. An entry with the same id replaces the old one. */
export async function restoreBackup(db: Db, b: Backup): Promise<{ runs: number; rubrics: number }> {
  for (const r of b.runs) await db.putRun(r);
  for (const r of b.rubrics) await db.putRubric(r);
  return { runs: b.runs.length, rubrics: b.rubrics.length };
}
