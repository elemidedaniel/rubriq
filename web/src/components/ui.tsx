import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useId } from "react";

export const inputCls =
  "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-[0.9375rem] text-ink placeholder:text-muted " +
  "transition-colors hover:border-ink/60 focus-visible:border-accent disabled:opacity-60";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-on-accent hover:brightness-110 active:brightness-95 border border-transparent",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-surface-2",
  ghost: "border border-transparent text-muted hover:bg-surface-2 hover:text-ink",
  danger: "border border-transparent text-muted hover:bg-surface-2 hover:text-fail",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  const pad = size === "sm" ? "px-2.5 py-1.5 text-[0.8125rem]" : size === "lg" ? "px-5 py-3 text-[1rem]" : "px-3.5 py-2 text-[0.875rem]";
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition-[background,filter,color] duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${pad} ${VARIANT[variant]} ${className}`}
    />
  );
}

export function IconButton({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className="grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const note = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children(id, note)}
      {error ? (
        <p id={`${id}-err`} className="m-0 text-[0.8125rem] text-fail">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="m-0 text-[0.8125rem] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A row of exclusive choices built from real radio inputs, so keyboard and screen readers just work. */
export function Segmented<T extends string | number>({
  name,
  label,
  value,
  options,
  onChange,
  small = false,
}: {
  name: string;
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  small?: boolean;
}) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="sr-only">{label}</legend>
      <div className="inline-flex flex-wrap rounded-md border border-line-strong bg-surface p-0.5">
        {options.map((o) => (
          <label key={String(o.value)} className="relative">
            <input type="radio" name={name} value={String(o.value)} checked={o.value === value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span
              className={
                "block cursor-pointer select-none rounded-[5px] font-medium text-muted transition-colors hover:text-ink " +
                "peer-checked:bg-accent peer-checked:text-on-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent " +
                (small ? "px-2.5 py-1 text-[0.8125rem]" : "px-3 py-1.5 text-[0.875rem]")
              }
            >
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-[0.8125rem] font-medium text-ink">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-5 w-9 rounded-full border border-line-strong bg-surface-2 transition-colors peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:size-3.5 after:rounded-full after:bg-muted after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-on-accent" aria-hidden="true" />
      {label}
    </label>
  );
}

export function Tag({ tone = "muted", children }: { tone?: "muted" | "warn" | "fail" | "pass"; children: ReactNode }) {
  const c = { muted: "text-muted border-line-strong", warn: "text-warn border-warn", fail: "text-fail border-fail", pass: "text-pass border-pass" }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-wide ${c}`}>{children}</span>;
}
