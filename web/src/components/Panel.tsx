import type { ReactNode } from "react";

export function Panel({ id, title, meta, children }: { id: string; title: string; meta?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="flex min-w-0 flex-col rounded-lg border border-line bg-surface shadow-card">
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 id={`${id}-title`} className="text-[0.8125rem] font-semibold uppercase tracking-[0.08em] text-muted">
          {title}
        </h2>
        {meta ? <span className="text-[0.8125rem] text-muted">{meta}</span> : null}
      </header>
      <div className="flex flex-1 flex-col gap-3 p-5">{children}</div>
    </section>
  );
}
