import { useEffect, useState } from "react";
import type { Rubric } from "../api/types";
import { newId, type Db, type SavedRubric } from "../state/history";
import { TEMPLATES } from "../state/templates";
import { Modal } from "./Modal";
import { Button, inputCls } from "./ui";

/** Start from a built-in template, or from a rubric the person saved earlier in this browser. */
export function TemplatesDialog(props: Props) {
  return (
    <Modal open={props.open} title="Templates" onClose={props.onClose} wide>
      <Body {...props} />
    </Modal>
  );
}

interface Props {
  open: boolean;
  db: Db | null;
  hasWork: boolean;
  current: () => Rubric | null;
  onUse: (r: Rubric) => void;
  onClose: () => void;
}

/** Mounted only while the dialog is open, so its state starts fresh every time. */
function Body({
  db,
  hasWork,
  current,
  onUse,
  onClose,
}: Props) {
  const [saved, setSaved] = useState<SavedRubric[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (db) void db.rubrics().then(setSaved);
  }, [db]);

  const use = (id: string, rubric: Rubric) => {
    if (hasWork && confirm !== id) {
      setConfirm(id);
      return;
    }
    onUse(rubric);
  };
  const save = async () => {
    const rubric = current();
    if (!db) return;
    if (!rubric) {
      setNote("Finish the rubric first (every criterion needs a title), then save it.");
      return;
    }
    const label = name.trim() || rubric.name || "Untitled rubric";
    await db.putRubric({ id: newId(), at: Date.now(), name: label, rubric: { ...rubric, name: rubric.name || label } });
    setSaved(await db.rubrics());
    setName("");
    setNote(db.persistent ? `Saved “${label}” on this device.` : `Saved “${label}” for this visit only. This browser is not keeping data.`);
  };
  const ask = (id: string) => (confirm === id ? "Replace my rubric" : "Use");

  return (
      <div className="flex flex-col gap-5">
        <p className="m-0 text-[0.875rem] text-muted">Start from a rubric that already works, then change it to fit. Your question and answer stay as they are.</p>
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
          {TEMPLATES.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 rounded-md border border-line bg-surface-2 p-3.5">
              <h3 className="m-0 text-[0.9375rem] font-semibold">{t.name}</h3>
              <p className="m-0 flex-1 text-[0.8125rem] text-muted">{t.use}</p>
              <p className="m-0 text-[0.75rem] text-muted">{t.rubric.criteria.length} criteria</p>
              <Button size="sm" variant={confirm === t.id ? "primary" : "secondary"} onClick={() => use(t.id, t.rubric)} aria-label={`${ask(t.id)}: ${t.name}`}>
                {ask(t.id)}
              </Button>
            </li>
          ))}
        </ul>

        <section aria-labelledby="mine-title" className="flex flex-col gap-3">
          <h3 id="mine-title" className="m-0 text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-muted">
            My rubrics
          </h3>
          {saved.length === 0 ? (
            <p className="m-0 text-[0.875rem] text-muted">Nothing saved yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {saved.map((s) => (
                <li key={s.id} className="flex items-center gap-2 rounded-md border border-line p-2.5">
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  <span className="text-[0.75rem] text-muted">{s.rubric.criteria.length} criteria</span>
                  <Button size="sm" variant={confirm === s.id ? "primary" : "secondary"} onClick={() => use(s.id, s.rubric)} aria-label={`${ask(s.id)}: ${s.name}`}>
                    {ask(s.id)}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Delete saved rubric ${s.name}`}
                    onClick={async () => {
                      await db?.deleteRubric(s.id);
                      setSaved(await (db?.rubrics() ?? Promise.resolve([])));
                    }}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label htmlFor="save-name" className="sr-only">
              Name for the rubric you are saving
            </label>
            <input id="save-name" className={`${inputCls} min-w-0 flex-1`} placeholder="Name this rubric to save it" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            <Button type="submit" disabled={!db}>
              Save current rubric
            </Button>
          </form>
          {note && (
            <p role="status" className="m-0 text-[0.8125rem] text-muted">
              {note}
            </p>
          )}
        </section>

        <div className="flex justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
  );
}
