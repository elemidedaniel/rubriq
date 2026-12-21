import {
  addCriterion,
  LIMITS,
  moveCriterion,
  removeCriterion,
  updateCriterion,
  type DraftCriterion,
  type DraftRubric,
  type Problems,
  type RuleType,
} from "../state/rubric";
import type { Kind } from "../api/types";
import { DownIcon, PlusIcon, TrashIcon, UpIcon } from "./icons";
import { Button, Field, IconButton, inputCls, Segmented, Switch } from "./ui";

const KINDS: { value: Kind; label: string }[] = [
  { value: "binary", label: "Yes / No" },
  { value: "scale", label: "1 to 5" },
  { value: "rule", label: "Rule" },
];
const KIND_HELP: Record<Kind, string> = {
  binary: "The AI decides yes or no.",
  scale: "The AI scores from 1 (worst) to 5 (best).",
  rule: "Checked by code, not by AI. Same answer every time.",
};
const RULES: { value: RuleType; label: string }[] = [
  { value: "word_count", label: "Word count" },
  { value: "includes", label: "Must include" },
  { value: "excludes", label: "Must not include" },
  { value: "pattern", label: "Pattern (regex)" },
  { value: "json", label: "Valid JSON" },
];

function RuleFields({ c, onChange, id }: { c: DraftCriterion; onChange: (p: Partial<DraftCriterion>) => void; id: string }) {
  const r = c.rule;
  const set = (p: Partial<typeof r>) => onChange({ rule: { ...r, ...p } });
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-surface-2 p-3">
      <Field label="Check">
        {(fid) => (
          <select id={fid} className={inputCls} value={r.type} onChange={(e) => set({ type: e.target.value as RuleType })}>
            {RULES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      {r.type === "word_count" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="At least (words)">
            {(fid) => <input id={fid} inputMode="numeric" className={inputCls} value={r.minWords} placeholder="none" onChange={(e) => set({ minWords: e.target.value })} />}
          </Field>
          <Field label="At most (words)">
            {(fid) => <input id={fid} inputMode="numeric" className={inputCls} value={r.maxWords} placeholder="none" onChange={(e) => set({ maxWords: e.target.value })} />}
          </Field>
        </div>
      )}
      {(r.type === "includes" || r.type === "excludes") && (
        <>
          {r.type === "includes" && (
            <Segmented
              small
              name={`${id}-mode`}
              label="Which words are needed"
              value={r.mode}
              onChange={(mode) => set({ mode })}
              options={[
                { value: "all", label: "All of them" },
                { value: "any", label: "Any one" },
              ]}
            />
          )}
          <Field label="Words or phrases" hint="One per line. Capitals and spacing are ignored.">
            {(fid, d) => <textarea id={fid} aria-describedby={d} rows={3} className={inputCls} value={r.terms} onChange={(e) => set({ terms: e.target.value })} />}
          </Field>
        </>
      )}
      {r.type === "pattern" && (
        <>
          <Field label="Pattern" hint="A regular expression, checked with a time limit.">
            {(fid, d) => <input id={fid} aria-describedby={d} className={`${inputCls} font-mono`} value={r.pattern} onChange={(e) => set({ pattern: e.target.value })} />}
          </Field>
          <Segmented
            small
            name={`${id}-must`}
            label="Pass when"
            value={r.mustMatch ? "yes" : "no"}
            onChange={(v) => set({ mustMatch: v === "yes" })}
            options={[
              { value: "yes", label: "It matches" },
              { value: "no", label: "It does not match" },
            ]}
          />
        </>
      )}
      {r.type === "json" && <p className="m-0 text-[0.8125rem] text-muted">Passes when the whole answer is valid JSON.</p>}
    </div>
  );
}

function CriterionCard({
  c,
  index,
  count,
  errors,
  onChange,
  onRemove,
  onMove,
}: {
  c: DraftCriterion;
  index: number;
  count: number;
  errors: string[];
  onChange: (p: Partial<DraftCriterion>) => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
}) {
  const n = index + 1;
  return (
    <li className="flex flex-col gap-3 rounded-md border border-line bg-surface p-3.5" data-testid="criterion">
      <div className="flex items-center gap-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 font-mono text-[0.75rem] font-semibold text-muted" aria-hidden="true">
          {n}
        </span>
        <span className="flex-1 text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-muted">Criterion {n}</span>
        <div className="flex shrink-0">
          <IconButton label={`Move criterion ${n} up`} onClick={() => onMove(-1)} disabled={index === 0}>
            <UpIcon />
          </IconButton>
          <IconButton label={`Move criterion ${n} down`} onClick={() => onMove(1)} disabled={index === count - 1}>
            <DownIcon />
          </IconButton>
          <IconButton label={`Remove criterion ${n}`} onClick={onRemove}>
            <TrashIcon />
          </IconButton>
        </div>
      </div>
      <Field label="Title" error={errors.find((e) => /title/i.test(e))}>
        {(fid, d) => <input id={fid} aria-describedby={d} aria-invalid={errors.some((e) => /title/i.test(e))} className={inputCls} value={c.title} placeholder="For example: Answers the question" onChange={(e) => onChange({ title: e.target.value })} maxLength={LIMITS.title + 20} />}
      </Field>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Segmented name={`${c.key}-kind`} label={`Type of criterion ${n}`} value={c.kind} options={KINDS} onChange={(kind) => onChange({ kind })} small />
        <label className="inline-flex items-center gap-2 text-[0.8125rem] font-medium">
          Weight
          <select className={`${inputCls} !w-auto !py-1`} value={c.weight} onChange={(e) => onChange({ weight: Number(e.target.value) })}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <Switch checked={c.critical} onChange={(critical) => onChange({ critical })} label="Critical" />
      </div>
      <p className="m-0 text-[0.8125rem] text-muted">
        {KIND_HELP[c.kind]}
        {c.critical ? " If this fails, the verdict is Fail." : ""}
      </p>

      {c.kind === "rule" ? (
        <RuleFields c={c} onChange={onChange} id={c.key} />
      ) : (
        <Field label="What to look for" hint="Optional. Tell the AI what counts.">
          {(fid, d) => <textarea id={fid} aria-describedby={d} rows={2} className={inputCls} value={c.description} onChange={(e) => onChange({ description: e.target.value })} />}
        </Field>
      )}

      {c.kind === "scale" && (
        <details className="rounded-md border border-line px-3 py-2">
          <summary className="cursor-pointer text-[0.8125rem] font-medium text-muted">Describe the scale (optional)</summary>
          <div className="mt-3 flex flex-col gap-2.5">
            {(["1", "3", "5"] as const).map((k) => (
              <Field key={k} label={k === "1" ? "A 1 means" : k === "3" ? "A 3 means" : "A 5 means"}>
                {(fid) => <input id={fid} className={inputCls} value={c.anchors[k]} onChange={(e) => onChange({ anchors: { ...c.anchors, [k]: e.target.value } })} />}
              </Field>
            ))}
          </div>
        </details>
      )}

      {errors.filter((e) => !/title/i.test(e)).map((e) => (
        <p key={e} role="alert" className="m-0 text-[0.8125rem] text-fail">
          {e}
        </p>
      ))}
    </li>
  );
}

export function RubricEditor({
  draft,
  problems,
  onChange,
  onExample,
}: {
  draft: DraftRubric;
  problems: Problems | null;
  onChange: (d: DraftRubric) => void;
  onExample: () => void;
}) {
  const nameError = problems?.rubric.find((p) => /name/i.test(p));
  const listError = problems?.rubric.filter((p) => !/name/i.test(p)) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <Field label="Rubric name" error={nameError}>
        {(fid, d) => <input id={fid} aria-describedby={d} aria-invalid={Boolean(nameError)} className={inputCls} value={draft.name} placeholder="For example: Customer support reply" onChange={(e) => onChange({ ...draft, name: e.target.value })} />}
      </Field>
      <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Criteria">
        {draft.criteria.map((c, i) => (
          <CriterionCard
            key={c.key}
            c={c}
            index={i}
            count={draft.criteria.length}
            errors={problems?.byKey[c.key] ?? []}
            onChange={(p) => onChange(updateCriterion(draft, c.key, p))}
            onRemove={() => onChange(removeCriterion(draft, c.key))}
            onMove={(by) => onChange(moveCriterion(draft, c.key, by))}
          />
        ))}
      </ol>
      {listError.map((e) => (
        <p key={e} role="alert" className="m-0 text-[0.8125rem] text-fail">
          {e}
        </p>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onChange(addCriterion(draft))} disabled={draft.criteria.length >= LIMITS.criteria}>
          <PlusIcon /> Add criterion
        </Button>
        <Button variant="ghost" onClick={onExample}>
          Load the example
        </Button>
      </div>
    </div>
  );
}
