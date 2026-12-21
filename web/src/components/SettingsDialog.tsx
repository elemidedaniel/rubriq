import { useEffect, useId, useRef, useState } from "react";
import type { ProviderId, ProvidersResponse } from "../api/types";
import type { Settings } from "../state/storage";
import { Button, Field, inputCls } from "./ui";

const BLURB: Record<ProviderId, string> = {
  groq: "Real AI judgement. Needs a Groq key (free at console.groq.com).",
  "openai-compatible": "Any server that speaks the OpenAI chat format, for example one on your own computer.",
  mock: "Made-up scores, only for trying the screens. No key needed.",
};

function Form({
  providers,
  settings,
  apiKey,
  notice,
  onSave,
  onCancel,
}: {
  providers: ProvidersResponse | null;
  settings: Settings;
  apiKey: string;
  notice: string | null;
  onSave: (s: Settings, key: string) => void;
  onCancel: () => void;
}) {
  const name = useId();
  const [s, setS] = useState(settings);
  const [key, setKey] = useState(apiKey);
  const [show, setShow] = useState(false);
  const info = providers?.providers.find((p) => p.id === s.provider);
  const serverHasKey = info ? !info.needs_key && s.provider !== "mock" : false;
  const list = providers?.providers ?? [
    { id: "groq" as const, label: "Groq", needs_key: true, default_model: null, available: true, note: "" },
    { id: "mock" as const, label: "Demo judge", needs_key: false, default_model: null, available: true, note: "" },
  ];

  return (
    <form
      method="dialog"
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(s, key.trim());
      }}
    >
      {notice && (
        <p role="status" className="m-0 rounded-md border border-warn/60 bg-surface-2 px-3 py-2 text-[0.875rem]">
          {notice}
        </p>
      )}
      {!providers && <p className="m-0 text-[0.8125rem] text-muted">Can't reach the server yet, so some options may be missing.</p>}

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-[0.8125rem] font-medium">Judge</legend>
        {list.map((p) => (
          <label key={p.id} className={`flex cursor-pointer gap-3 rounded-md border p-3 has-[:checked]:border-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${s.provider === p.id ? "border-accent bg-surface-2" : "border-line-strong"}`}>
            <input type="radio" name={name} className="mt-1 accent-[var(--rq-accent)]" checked={s.provider === p.id} disabled={!p.available} onChange={() => setS({ ...s, provider: p.id })} />
            <span className="flex flex-col">
              <span className="font-medium">{p.label}</span>
              <span className="text-[0.8125rem] text-muted">{p.available ? BLURB[p.id] : p.note || "Not available on this server."}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {s.provider !== "mock" && (
        <>
          {s.provider === "openai-compatible" && (
            <Field label="Server address" hint="For example http://localhost:11434/v1">
              {(id, d) => <input id={id} aria-describedby={d} className={`${inputCls} font-mono`} value={s.baseUrl} onChange={(e) => setS({ ...s, baseUrl: e.target.value })} />}
            </Field>
          )}
          <Field label="Model" hint={info?.default_model ? `Leave blank to use ${info.default_model}.` : "The model name your provider uses."}>
            {(id, d) => <input id={id} aria-describedby={d} className={`${inputCls} font-mono`} value={s.model} placeholder={info?.default_model ?? ""} onChange={(e) => setS({ ...s, model: e.target.value })} />}
          </Field>
          <Field label="API key" hint={serverHasKey ? "This server already holds a key, so you can leave this blank." : "Sent with each request and never stored on the server."}>
            {(id, d) => (
              <div className="flex gap-2">
                <input id={id} aria-describedby={d} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} className={`${inputCls} font-mono`} value={key} onChange={(e) => setKey(e.target.value)} />
                <Button onClick={() => setShow(!show)} aria-pressed={show}>
                  {show ? "Hide" : "Show"}
                </Button>
              </div>
            )}
          </Field>
          <label className="flex cursor-pointer items-start gap-2.5 text-[0.875rem]">
            <input type="checkbox" className="mt-1 accent-[var(--rq-accent)]" checked={s.remember} onChange={(e) => setS({ ...s, remember: e.target.checked })} />
            <span>
              Remember the key on this device
              <span className="block text-[0.8125rem] text-muted">Otherwise it is forgotten when you close this tab. Anyone using this browser could use a remembered key.</span>
            </span>
          </label>
        </>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        {key && s.provider !== "mock" && (
          <Button variant="danger" className="mr-auto" onClick={() => setKey("")}>
            Clear key
          </Button>
        )}
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" type="submit">
          Save
        </Button>
      </div>
    </form>
  );
}

export function SettingsDialog({
  open,
  providers,
  settings,
  apiKey,
  notice,
  onSave,
  onClose,
}: {
  open: boolean;
  providers: ProvidersResponse | null;
  settings: Settings;
  apiKey: string;
  notice: string | null;
  onSave: (s: Settings, key: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    } else if (!open && d.open) {
      if (typeof d.close === "function") d.close();
      else d.removeAttribute("open");
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-lg border border-line bg-surface p-0 text-ink shadow-card backdrop:bg-black/50"
    >
      <div className="p-5 sm:p-6">
        <h2 id={title} className="m-0 mb-4 text-[1.125rem] font-semibold">
          Settings
        </h2>
        {open && <Form providers={providers} settings={settings} apiKey={apiKey} notice={notice} onSave={onSave} onCancel={onClose} />}
      </div>
    </dialog>
  );
}
