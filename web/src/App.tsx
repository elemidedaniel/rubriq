/* Phase 0 shell: proves the layout, tokens and fonts. The real workspace is built in Phase 4. */

const PANELS = [
  { id: "rubric", title: "Rubric", hint: "What good looks like. Add criteria and weights." },
  { id: "answer", title: "Answer", hint: "Paste the AI answer you want to check." },
  { id: "results", title: "Results", hint: "Scores, reasons and evidence appear here." },
] as const;

export default function App() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1400px] flex-col px-4 sm:px-6">
      <header className="flex items-center justify-between py-5">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-md bg-accent font-semibold text-on-accent"
          >
            R
          </span>
          <h1 className="text-[1.0625rem] font-semibold tracking-tight">Rubriq</h1>
        </div>
        <p className="hidden text-sm text-muted sm:block">
          Score an AI answer. Check the evidence.
        </p>
      </header>

      <main className="grid flex-1 gap-4 pb-6 lg:grid-cols-[1fr_1.3fr_1fr]">
        {PANELS.map((p) => (
          <section
            key={p.id}
            aria-labelledby={`${p.id}-title`}
            className="flex min-h-56 flex-col rounded-lg border border-line bg-surface p-5 shadow-card"
          >
            <h2 id={`${p.id}-title`} className="text-sm font-semibold uppercase tracking-wider text-muted">
              {p.title}
            </h2>
            <p className="mt-2 text-muted">{p.hint}</p>
          </section>
        ))}
      </main>
    </div>
  );
}
