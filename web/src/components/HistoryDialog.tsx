import { useCallback, useEffect, useRef, useState } from "react";
import { makeBackup, parseBackup, restoreBackup, type Db, type RunRecord } from "../state/history";
import { download, ImportError, readFile } from "../state/transfer";
import { Modal } from "./Modal";
import { Button, Tag } from "./ui";

const fmt = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const snippet = (s: string) => (s.length > 90 ? `${s.slice(0, 90).trimEnd()}…` : s) || "(empty answer)";

/** Earlier runs, kept in this browser. Open one to bring its rubric, answer and result back. */
export function HistoryDialog(props: Props) {
  return (
    <Modal open={props.open} title="History" onClose={props.onClose} wide>
      <Body {...props} />
    </Modal>
  );
}

interface Props {
  open: boolean;
  db: Db | null;
  onOpen: (r: RunRecord) => void;
  onClose: () => void;
}

/** Mounted only while the dialog is open, so its state starts fresh every time. */
function Body({ db, onOpen, onClose }: Props) {
  const [runs, setRuns] = useState<RunRecord[] | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => setRuns(db ? await db.runs() : []), [db]);
  useEffect(() => {
    let live = true;
    void (db ? db.runs() : Promise.resolve([])).then((r) => live && setRuns(r));
    return () => {
      live = false;
    };
  }, [db]);

  const importBackup = async (f: File) => {
    try {
      const done = await restoreBackup(db as Db, parseBackup(await readFile(f)));
      setNote({ tone: "ok", text: `Imported ${done.runs} run${done.runs === 1 ? "" : "s"} and ${done.rubrics} saved rubric${done.rubrics === 1 ? "" : "s"}.` });
      await refresh();
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof ImportError ? e.message : "Could not read that file." });
    }
  };

  return (
      <div className="flex flex-col gap-4">
        {db && !db.persistent && (
          <p role="status" className="m-0 rounded-md border border-warn/60 bg-surface-2 px-3 py-2 text-[0.8125rem]">
            History is turned off in this browser, so runs are kept only until you close this tab.
          </p>
        )}
        {runs === null ? (
          <p className="m-0 text-muted">Loading…</p>
        ) : runs.length === 0 ? (
          <p className="m-0 text-[0.9375rem] text-muted">No saved runs yet. Every finished score is kept here, on this device only.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Saved runs">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-line p-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="m-0 truncate font-medium">{r.evaluation.rubric_name || r.request.rubric.name || "Untitled rubric"}</p>
                  <p className="m-0 truncate text-[0.8125rem] text-muted">{snippet(r.request.submission.answer)}</p>
                  <p className="m-0 mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.75rem] text-muted">
                    {fmt(r.at)} · {r.evaluation.meta?.judge ?? "unknown judge"}
                    {r.evaluation.agreement.reviewed > 0 && <Tag>Reviewed</Tag>}
                  </p>
                </div>
                <div className="text-right">
                  <p className="m-0 font-mono text-[1rem] font-semibold tabular-nums">{r.evaluation.overall_display === null ? "–" : r.evaluation.overall_display.toFixed(1)}</p>
                  <p className="m-0 text-[0.75rem] text-muted">{r.evaluation.verdict}</p>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => onOpen(r)} aria-label={`Open the run from ${fmt(r.at)}`}>
                    Open
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Delete the run from ${fmt(r.at)}`}
                    onClick={async () => {
                      await db?.deleteRun(r.id);
                      await refresh();
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {note && (
          <p role="status" className={`m-0 rounded-md border px-3 py-2 text-[0.8125rem] ${note.tone === "ok" ? "border-pass/60" : "border-fail/60"} bg-surface-2`}>
            {note.text}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={!db}
              onClick={async () => db && download(`rubriq-backup-${new Date().toISOString().slice(0, 10)}.json`, `${JSON.stringify(await makeBackup(db))}\n`)}
            >
              Export backup
            </Button>
            <Button size="sm" disabled={!db} onClick={() => file.current?.click()}>
              Import backup
            </Button>
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose a backup file to import"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importBackup(f);
                e.target.value = "";
              }}
            />
            {runs && runs.length > 0 &&
              (confirmClear ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    await db?.clearRuns();
                    setConfirmClear(false);
                    await refresh();
                  }}
                >
                  Yes, delete all {runs.length}
                </Button>
              ) : (
                <Button size="sm" variant="danger" onClick={() => setConfirmClear(true)}>
                  Clear all
                </Button>
              ))}
          </div>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
  );
}
