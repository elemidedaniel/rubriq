import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compareAnswers, explain, getProviders, rescore } from "./api/client";
import type { CompareRequest, JudgeSpec, ProvidersResponse, ScoreRequest } from "./api/types";
import { AnswerEditor, MAX_ANSWER } from "./components/AnswerEditor";
import { CompareAnswers } from "./components/CompareAnswers";
import { CompareResults, type CompareState } from "./components/CompareResults";
import { EvidenceView } from "./components/EvidenceView";
import { HistoryDialog } from "./components/HistoryDialog";
import { GearIcon, PlayIcon, SpinnerIcon } from "./components/icons";
import { Logo } from "./components/Logo";
import { Panel } from "./components/Panel";
import { ResultsView } from "./components/ResultsView";
import { RubricEditor } from "./components/RubricEditor";
import { RubricTools } from "./components/RubricTools";
import { SettingsDialog } from "./components/SettingsDialog";
import { TemplatesDialog } from "./components/TemplatesDialog";
import { ThemeToggle } from "./components/ThemeToggle";
import { Button, Segmented } from "./components/ui";
import { EXAMPLE_ANSWER, EXAMPLE_QUESTION, EXAMPLE_RUBRIC } from "./example";
import { useScore } from "./hooks/useScore";
import { getDb, newId, type Db, type RunRecord } from "./state/history";
import { toHtml, toMarkdown } from "./state/report";
import { fromRubric, validate, type DraftRubric, type Problems } from "./state/rubric";
import { download, fileSafe, ImportError, parseRubric, readFile, resultFile, rubricFile } from "./state/transfer";
import { loadKey, loadSettings, loadWork, saveKey, saveSettings, saveWork, type Settings, type Work } from "./state/storage";

type Tab = "rubric" | "answer" | "results";
const tabsFor = (mode: "score" | "compare"): { value: Tab; label: string }[] => [
  { value: "rubric", label: "Rubric" },
  { value: "answer", label: mode === "score" ? "Answer" : "Answers" },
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
  const { run, last, start, restore, replace } = useScore();
  const [mode, setMode] = useState<"score" | "compare">("score");
  const [db, setDb] = useState<Db | null>(null);
  const [dialog, setDialog] = useState<"templates" | "history" | null>(null);
  const [rubricMsg, setRubricMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [saved, setSaved] = useState<{ id: string; at: number } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [cmp, setCmp] = useState<CompareState>({ status: "idle" });
  const [cmpError, setCmpError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    void getDb().then(setDb);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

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
    setWork((w) => ({ ...w, rubric: fromRubric(EXAMPLE_RUBRIC), question: EXAMPLE_QUESTION, answer: EXAMPLE_ANSWER, reference: "" }));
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
    const finished = await start(request, settings.provider === "mock" ? null : apiKey || null);
    if (finished) {
      setView("evidence");
      const record: RunRecord = { id: newId(), at: Date.now(), request: finished.request, evaluation: finished.evaluation };
      setSaved({ id: record.id, at: record.at });
      setReviewError(null);
      void getDb().then((d) => d.putRun(record));
    }
  }, [work, settings, apiKey, info, start]);

  const judgeSpec = (): JudgeSpec => ({
    provider: settings.provider,
    model: settings.provider === "mock" ? null : settings.model.trim() || null,
    base_url: settings.provider === "openai-compatible" ? settings.baseUrl.trim() || null : null,
  });
  const keyMissing = settings.provider !== "mock" && !apiKey && (info ? info.needs_key : true);

  const comparing = useRef(false);
  const runCompare = useCallback(async () => {
    if (comparing.current) return;
    const { rubric, problems: found } = validate(work.rubric);
    if (!rubric) {
      setProblems(found);
      setTab("rubric");
      return;
    }
    setProblems(null);
    const labels = work.candidates.map((c) => c.label.trim());
    const empty = work.candidates.findIndex((c) => !c.answer.trim());
    if (empty >= 0) return void (setCmpError(`Paste answer ${labels[empty] || empty + 1}, or remove it.`), setTab("answer"));
    if (labels.some((l) => !l) || new Set(labels).size !== labels.length) return void (setCmpError("Give each answer its own short name."), setTab("answer"));
    if (work.candidates.some((c) => c.answer.length > MAX_ANSWER)) return void (setCmpError(`An answer is over the ${MAX_ANSWER.toLocaleString()} character limit.`), setTab("answer"));
    setCmpError(null);
    if (keyMissing) {
      openSettings(`Add your ${PROVIDER_NAME[settings.provider]} key to compare with AI, or switch to the Demo judge.`);
      return;
    }
    const body: CompareRequest = {
      rubric,
      question: work.question,
      reference: work.reference,
      answers: work.candidates.map((c, i) => ({ label: labels[i] as string, answer: c.answer })),
      runs: [1, 3].includes(work.runs) ? work.runs : 3,
      judge: judgeSpec(),
    };
    setTab("results");
    setCmp({ status: "running", count: body.answers.length });
    comparing.current = true;
    try {
      const data = await compareAnswers(body, settings.provider === "mock" ? null : apiKey || null);
      setCmp({ status: "done", data, criteria: rubric.criteria });
    } catch (error) {
      setCmp({ status: "error", error });
    } finally {
      comparing.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work, settings, apiKey, info]);

  const primary = mode === "score" ? score : runCompare;

  /** A person agreed with, changed or undid one score. The server recalculates so the maths stays in one place. */
  const review = async (id: string, override: { score: number | null; note: string } | null) => {
    if (!last) return;
    setReviewing(true);
    setReviewError(null);
    try {
      const results = last.evaluation.results.map((r) => (r.criterion_id === id ? { ...r, override } : r));
      const evaluation = await rescore({ rubric: last.request.rubric, results, meta: last.evaluation.meta });
      replace(last.evaluation, evaluation);
      if (saved) void getDb().then((d) => d.putRun({ id: saved.id, at: saved.at, request: last.request, evaluation }));
    } catch (e) {
      const x = explain(e);
      setReviewError(`${x.title}. ${x.hint}`);
    } finally {
      setReviewing(false);
    }
  };

  const exportResult = async (kind: "html" | "md" | "json") => {
    if (!last) return;
    const base = fileSafe(last.evaluation.rubric_name, "rubriq");
    if (kind === "html") download(`${base}.report.html`, toHtml(last.request, last.evaluation), "text/html");
    else if (kind === "json") {
      const f = resultFile(last.request, last.evaluation);
      download(f.name, f.text);
    } else {
      const md = toMarkdown(last.request, last.evaluation);
      try {
        await navigator.clipboard.writeText(md);
        setToast("Report copied as Markdown.");
      } catch {
        download(`${base}.report.md`, md, "text/markdown");
        setToast("Could not use the clipboard, so the Markdown was downloaded instead.");
      }
    }
  };

  const importRubric = async (file: File) => {
    try {
      const rubric = parseRubric(await readFile(file));
      setDraft(fromRubric(rubric));
      setProblems(null);
      setRubricMsg({ tone: "ok", text: `Imported “${rubric.name || file.name}” with ${rubric.criteria.length} criteri${rubric.criteria.length === 1 ? "on" : "a"}${rubric.thresholds ? " and its own verdict thresholds" : ""}.` });
    } catch (e) {
      setRubricMsg({ tone: "bad", text: e instanceof ImportError ? e.message : "Could not read that file." });
    }
  };
  const exportRubric = () => {
    const { rubric } = validate(work.rubric);
    if (!rubric) {
      setRubricMsg({ tone: "bad", text: "Finish the rubric first: every criterion needs a title." });
      return;
    }
    const f = rubricFile(rubric);
    download(f.name, f.text);
    setRubricMsg({ tone: "ok", text: `Saved ${f.name}.` });
  };

  const openRun = (r: RunRecord) => {
    setWork((w) => ({ ...w, rubric: fromRubric(r.request.rubric), question: r.request.submission.question, answer: r.request.submission.answer, reference: r.request.submission.reference, runs: r.request.runs }));
    restore(r.request, r.evaluation);
    setSaved({ id: r.id, at: r.at });
    setMode("score");
    setView("evidence");
    setTab("results");
    setActiveId(null);
    setReviewError(null);
    setProblems(null);
    setDialog(null);
  };

  const running = mode === "score" ? run.status === "running" : cmp.status === "running";

  // Ctrl or Cmd + Enter scores from anywhere except a dialog, and never while already scoring.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!running && !e.repeat && !document.querySelector("dialog[open]")) void primary();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primary, running]);

  const evaluation = last?.evaluation ?? null;
  const scored = last?.request ?? null;
  const stale = useMemo(() => {
    if (!scored) return false;
    const { rubric } = validate(work.rubric);
    const bare = (r: typeof rubric) => JSON.stringify(r && { ...r, criteria: r.criteria.map((c) => ({ ...c, id: "" })) });
    return (
      bare(rubric) !== bare(scored.rubric) ||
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
    <Button variant="primary" size="lg" onClick={() => void primary()} disabled={running} className="min-w-[8.5rem]">
      {running ? <SpinnerIcon className="animate-spin" /> : <PlayIcon />}
      {mode === "score" ? (running ? "Scoring…" : "Score") : running ? "Comparing…" : "Compare"}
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
          <Segmented
            name="mode"
            label="What to do"
            value={mode}
            onChange={(m) => {
              setMode(m);
              setTab("answer");
            }}
            options={[
              { value: "score", label: "Score" },
              { value: "compare", label: "Compare" },
            ]}
          />
          <Button onClick={() => setDialog("history")}>History</Button>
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

      <div role="region" aria-label="Workspace" className="lg:hidden">
        <div role="tablist" aria-label="Workspace sections" className="mb-3 flex gap-1 rounded-md border border-line bg-surface p-1">
        {tabsFor(mode).map((t) => (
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
      </div>

      <main className="grid flex-1 items-start gap-4 pb-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.1fr)] lg:pb-10">
        <div id="panel-rubric" role="tabpanel" aria-labelledby="tab-rubric" className={`${show("rubric")} min-w-0 flex-col lg:[&]:contents`}>
          <Panel id="rubric" title="Rubric" meta={`${work.rubric.criteria.length} criteri${work.rubric.criteria.length === 1 ? "on" : "a"}`}>
            <RubricTools draft={work.rubric} message={rubricMsg} onTemplates={() => setDialog("templates")} onImport={(f) => void importRubric(f)} onExport={exportRubric} />
            <RubricEditor draft={work.rubric} problems={problems} onChange={setDraft} onExample={loadExample} />
          </Panel>
        </div>

        <div id="panel-answer" role="tabpanel" aria-labelledby="tab-answer" className={`${show("answer")} min-w-0 flex-col lg:[&]:contents`}>
          {mode === "compare" ? (
            <Panel id="answer" title="Answers" meta={`${work.candidates.length} to compare`}>
              <CompareAnswers
                question={work.question}
                reference={work.reference}
                runs={work.runs}
                candidates={work.candidates}
                error={cmpError}
                onChange={(p) => patchWork(p)}
                onCandidates={(candidates) => {
                  patchWork({ candidates });
                  setCmpError(null);
                }}
              />
            </Panel>
          ) : (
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
          )}
        </div>

        <div id="panel-results" role="tabpanel" aria-labelledby="tab-results" className={`${show("results")} min-w-0 flex-col lg:[&]:contents`}>
          {mode === "compare" ? (
            <Panel id="results" title="Comparison">
              <CompareResults state={cmp} onRetry={() => void runCompare()} onSettings={() => openSettings(null)} />
            </Panel>
          ) : (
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
                onReview={(id, o) => void review(id, o)}
                onExport={(k) => void exportResult(k)}
                reviewing={reviewing}
                reviewError={reviewError}
              />
            </Panel>
          )}
        </div>
      </main>

      <div role="region" aria-label="Score" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3">
          <span className="text-[0.8125rem] text-muted">{PROVIDER_NAME[settings.provider]}</span>
          {scoreButton}
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {status}
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex justify-center px-4 lg:bottom-6" role="status" aria-live="polite">
        {toast && <p className="m-0 rounded-md border border-line-strong bg-surface px-4 py-2 text-[0.875rem] shadow-card">{toast}</p>}
      </div>

      <TemplatesDialog
        open={dialog === "templates"}
        db={db}
        hasWork={work.rubric.criteria.some((c) => c.title.trim() !== "")}
        current={() => validate(work.rubric).rubric}
        onUse={(rubric) => {
          setDraft(fromRubric(rubric));
          setProblems(null);
          setDialog(null);
          setTab("rubric");
          setRubricMsg({ tone: "ok", text: `Loaded “${rubric.name}”. Change anything to fit your task.` });
        }}
        onClose={() => setDialog(null)}
      />
      <HistoryDialog open={dialog === "history"} db={db} onOpen={openRun} onClose={() => setDialog(null)} />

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
