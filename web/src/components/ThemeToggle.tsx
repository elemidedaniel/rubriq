import { useState } from "react";
import { applyTheme, readTheme, type ThemeChoice } from "../theme";

const OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  return (
    <div role="group" aria-label="Colour theme" className="inline-flex rounded-md border border-line bg-surface p-0.5">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={choice === o.value}
          onClick={() => {
            setChoice(o.value);
            applyTheme(o.value);
          }}
          className={
            "rounded-[5px] px-2.5 py-1 text-[0.8125rem] font-medium transition-colors " +
            (choice === o.value ? "bg-accent text-on-accent" : "text-muted hover:text-ink")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
