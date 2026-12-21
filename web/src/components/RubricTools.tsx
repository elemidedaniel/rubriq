import { useRef, useState } from "react";
import { checkRubric } from "../state/check";
import type { DraftRubric } from "../state/rubric";
import { Button } from "./ui";

/** Templates, check, import and export for the rubric. Check lists advice and never blocks scoring. */
export function RubricTools({
  draft,
  message,
  onTemplates,
  onImport,
  onExport,
}: {
  draft: DraftRubric;
  message: { tone: "ok" | "bad"; text: string } | null;
  onTemplates: () => void;
  onImport: (file: File) => void;
  onExport: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [checked, setChecked] = useState(false);
  const found = checked ? checkRubric(draft) : [];
  const titleOf = (key: string | null) => draft.criteria.find((c) => c.key === key)?.title.trim();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onTemplates}>
          Templates
        </Button>
        <Button size="sm" onClick={() => setChecked(true)} aria-expanded={checked}>
          Check rubric
        </Button>
        <Button size="sm" onClick={() => file.current?.click()}>
          Import
        </Button>
        <Button size="sm" onClick={onExport}>
          Export
        </Button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a rubric file to import"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport(f);
            e.target.value = "";
          }}
        />
      </div>

      {message && (
        <p role="status" className={`m-0 rounded-md border px-3 py-2 text-[0.8125rem] ${message.tone === "ok" ? "border-pass/60" : "border-fail/60"} bg-surface-2`}>
          {message.text}
        </p>
      )}

      {checked && (
        <div className="rounded-md border border-line bg-surface-2 p-3" role="region" aria-label="Rubric check">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="m-0 text-[0.8125rem] font-semibold">{found.length === 0 ? "No problems found" : `${found.length} suggestion${found.length === 1 ? "" : "s"}`}</h3>
            <button type="button" className="text-[0.8125rem] text-muted underline hover:text-ink" onClick={() => setChecked(false)}>
              Hide
            </button>
          </div>
          {found.length === 0 ? (
            <p className="m-0 text-[0.8125rem] text-muted">The rubric looks balanced. Scoring is still your call.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[0.8125rem]">
              {found.map((s) => (
                <li key={s.id} className="flex gap-2">
                  <span aria-hidden="true" className="text-warn">
                    •
                  </span>
                  <span>
                    {s.message}
                    {s.key && !s.message.includes('"') && titleOf(s.key) ? <span className="text-muted"> ({titleOf(s.key)})</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
