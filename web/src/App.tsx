import { useCallback, useEffect, useMemo, useState } from "react";
import { getProviders } from "./api/client";
import type { ProvidersResponse, ScoreRequest } from "./api/types";
import { AnswerEditor, MAX_ANSWER } from "./components/AnswerEditor";
import { EvidenceView } from "./components/EvidenceView";
import { GearIcon, PlayIcon, SpinnerIcon } from "./components/icons";
import { Logo } from "./components/Logo";
import { Panel } from "./components/Panel";
import { ResultsView } from "./components/ResultsView";
import { RubricEditor } from "./components/RubricEditor";
import { SettingsDialog } from "./components/SettingsDialog";
import { ThemeToggle } from "./components/ThemeToggle";
import { Button, Segmented } from "./components/ui";
import { EXAMPLE_ANSWER, EXAMPLE_QUESTION, EXAMPLE_RUBRIC } from "./example";
import { useScore } from "./hooks/useScore";
import { fromRubric, validate, type DraftRubric, type Problems } from "./state/rubric";
import { loadKey, loadSettings, loadWork, saveKey, saveSettings, saveWork, type Settings, type Work } from "./state/storage";

type Tab = "rubric" | "answer" | "results";
const TABS: { value: Tab; label: string }[] = [
  { value: "rubric", label: "Rubric" },
  { value: "answer", label: "Answer" },
  { value: "results", label: "Results" },
];
const PROVIDER_NAME = { groq: "Groq", "openai-compatible": "Custom server", mock: "Demo judge" } as const;

export default function App() {
  const [work, setWork] = useState<Work>(loadWork);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [apiKey, setApiKey] = useState(loadKey);
  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  const [tab, setTab] = useState<Tab>("rubric");
  const [view, setView] = useState<"edit" | "evidence">("edit");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problems | null>(null);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { run, last, start } = useScore();

  // Keep the draft in this browser as the person types.
  useEffect(() => {
    const t = setTimeout(() => saveWork(work), 400);
    return () => clearTimeout(t);
  }, [work]);

  useEffect(() => {
    const c = new AbortController();
    getProviders(c.signal).then(setProviders, () => undefined);
    return () => c.abort();
  }, []);

  const patchWork = (p: Partial<Work>) => {
    setWork((w) => ({ ...w, ...p }));
    if (p.answer !== undefined) setAnswerError(null);
  };
  const setDraft = (rubric: DraftRubric) => {
    patchWork({ rubric });
    if (problems) setProblems(validate(rubric).problems);
  };

  const openSettings = (why: string | null) => {
    setNotice(why);
    setSettingsOpen(true);
  };

  const loadExample = () => {
    setWork((w) => ({ ...w, rubric: fromRubric(EXAMPLE_RUBRIC), question: EXAMPLE_QUESTION, answer: EXAMPLE_ANSWER }));
    setProblems(null);
    setAnswerError(null);
    setView("edit");
  };

  const info = providers?.providers.find((p) => p.id === settings.provider);

  const score = useCallback(async () => {
    const { rubric, problems: found } = validate(work.rubric);
    if (!rubric) {
      setProblems(found);
      setTab("rubric");
      return;
    }
    setProblems(null);
    if (!work.answer.trim()) {
      setAnswerError("Paste the answer you want to score.");
      setTab("answer");
      setView("edit");
      return;
    }
    if (work.answer.length > MAX_ANSWER) {
      setTab("answer");
      setView("edit");
      return;
    }
    const noKey = settings.provider !== "mock" && !apiKey && (info ? info.needs_key : true);
    if (noKey) {
      openSettings(`Add your ${PROVIDER_NAME[settings.provider]} key to score with AI, or switch to the Demo judge.`);
      return;
    }
    const request: ScoreRequest = {
      rubric,
      submission: { question: work.question, answer: work.answer, reference: work.reference },
      runs: work.runs,
      judge: {
        provider: settings.provider,
        model: settings.provider === "mock" ? null : settings.model.trim() || null,
        base_url: settings.provider === "openai-compatible" ? settings.baseUrl.trim() || null : null,
      },
    };
    setTab("results");
    setActiveId(null);
    const ok = await start(request, settings.provider === "mock" ? null : apiKey || null);
    if (ok) setView("evidence");
  }, [work, settings, apiKey, info, start]);

  // Ctrl or Cmd + Enter scores from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void score();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [score]);

  const running = run.status === "running";
  const evaluation = last?.evaluation ?? null;
  const scored = last?.request ?? null;
  const stale = useMemo(() => {
    if (!scored) return false;
    const { rubric } = validate(work.rubric);
    return (
      JSON.stringify(rubric) !== JSON.stringify(scored.rubric) ||
      work.answer !== scored.submission.answer ||
      work.question !== scored.submission.question ||
      work.reference !== scored.submission.reference
    );
  }, [scored, work]);

  const titles = useMemo(() => Object.fromEntries((scored?.rubric.criteria ?? []).map((c) => [c.id, c.title])), [scored]);
  const status =
    run.status === "running"
      ? `Scoring: ${run.done} of ${run.total} criteria`
      : run.status === "done" && evaluation
        ? `Done. ${evaluation.verdict}${evaluation.overall_display !== null ? `, ${evaluation.overall_display.toFixed(1)} out of 100` : ""}`
        : "";

  const scoreButton = (
    <Button variant="primary" size="lg" onClick={() => void score()} disabled={running} className="min-w-[8.5rem]">
      {running ? <SpinnerIcon className="animate-spin" /> : <PlayIcon />}
      {running ? "Scoring…" : "Score"}
    </Button>
  );

  const show = (t: Tab) => (tab === t ? "block" : "hidden") + " lg:contents";

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1400px] flex-col px-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 py-4">
        <h1 className="m-0">
          <Logo />
        </h1>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Button onClick={() => openSettings(null)} aria-label={`Settings. Judge: ${PROVIDER_NAME[settings.provider]}`}>
            <GearIcon /> {PROVIDER_NAME[settings.provider]}
          </Button>
          <ThemeToggle />
          <div className="hidden items-center gap-2 lg:flex">
            {scoreButton}
            <span className="text-[0.75rem] text-muted">Ctrl + Enter</span>
          </div>
        </div>
      </header>

      <div role="tablist" aria-label="Workspace sections" className="mb-3 flex gap-1 rounded-md border border-line bg-surface p-1 lg:hidden">
        {TABS.map((t) => (
          <button
            key={t.value}
            role="tab"
            id={`tab-${t.value}`}
            aria-selected={tab === t.value}
            aria-controls={`panel-${t.value}`}
            type="button"
            onClick={() => setTab(t.value)}
            className={`flex-1 rounded-[5px] px-3 py-2 text-[0.875rem] font-medium ${tab === t.value ? "bg-accent text-on-accent" : "text-muted"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <main className="grid flex-1 items-start gap-4 pb-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.1fr)] lg:pb-10">
        <div id="panel-rubric" role="tabpanel" aria-labelledby="tab-rubric" className={`${show("rubric")} min-w-0 flex-col lg:[&]:contents`}>
          <Panel id="rubric" title="Rubric" meta={`${work.rubric.criteria.length} criteri${work.rubric.criteria.length === 1 ? "on" : "a"}`}>
            <RubricEditor draft={work.rubric} problems={problems} onChange={setDraft} onExample={loadExample} />
          </Panel>
        </div>

        <div id="panel-answer" role="tabpanel" aria-labelledby="tab-answer" className={`${show("answer")} min-w-0 flex-col lg:[&]:contents`}>
          <Panel id="answer" title="Answer">
            {evaluation && scored && (
              <Segmented
                name="answer-view"
                label="Answer view"
                value={view}
                onChange={setView}
                small
                options={[
                  { value: "edit", label: "Edit" },
                  { value: "evidence", label: "Evidence" },
                ]}
              />
            )}
            {view === "evidence" && evaluation && scored ? (
              <EvidenceView answer={scored.submission.answer} results={evaluation.results} titles={titles} activeId={activeId} onActive={setActiveId} />
            ) : (
              <AnswerEditor
                question={work.question}
                answer={work.answer}
                reference={work.reference}
                runs={work.runs}
                error={answerError}
                onChange={patchWork}
              />
            )}
          </Panel>
        </div>

        <div id="panel-results" role="tabpanel" aria-labelledby="tab-results" className={`${show("results")} min-w-0 flex-col lg:[&]:contents`}>
          <Panel id="results" title="Results">
            <ResultsView
              run={run}
              evaluation={evaluation}
              criteria={scored?.rubric.criteria ?? []}
              activeId={activeId}
              stale={stale}
              onShow={(id) => {
                setActiveId(id);
                setView("evidence");
                setTab("answer");
              }}
              onSettings={() => openSettings(null)}
              onExample={() => {
                loadExample();
                setTab("rubric");
              }}
              onRetry={() => void score()}
            />
          </Panel>
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3">
          <span className="text-[0.8125rem] text-muted">{PROVIDER_NAME[settings.provider]}</span>
          {scoreButton}
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {status}
      </div>

      <SettingsDialog
        open={settingsOpen}
        providers={providers}
        settings={settings}
        apiKey={apiKey}
        notice={notice}
        onClose={() => setSettingsOpen(false)}
        onSave={(s, key) => {
          setSettings(s);
          setApiKey(key);
          saveSettings(s);
          saveKey(key, s.remember);
          setSettingsOpen(false);
        }}
      />
    </div>
  );
}
