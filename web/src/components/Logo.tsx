/* The Rubriq mark: a rubric (three rows) with the middle row highlighted, as evidence is in the app. */

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="var(--rq-brand)" />
      <rect x="7" y="9" width="18" height="3.4" rx="1.7" fill="var(--rq-brand-fg)" opacity="0.6" />
      <rect x="7" y="14.3" width="18" height="3.4" rx="1.7" fill="var(--rq-mark)" />
      <rect x="7" y="19.6" width="11" height="3.4" rx="1.7" fill="var(--rq-brand-fg)" opacity="0.6" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[1.25rem] font-semibold leading-none tracking-[-0.03em]">Rubriq</span>
    </span>
  );
}
