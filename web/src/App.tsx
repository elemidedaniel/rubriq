/* Phase 0 design preview: the real workspace is built in Phase 4. Everything here uses sample data. */

import { AnswerView } from "./components/AnswerView";
import { Logo } from "./components/Logo";
import { Panel } from "./components/Panel";
import { Results } from "./components/Results";
import { RubricList } from "./components/RubricList";
import { ThemeToggle } from "./components/ThemeToggle";
import { ANSWER, CRITERIA, QUESTION, previewScore } from "./sample";

export default function App() {
  const { overall, verdict } = previewScore(CRITERIA);
  const quotes = CRITERIA.flatMap((c) => (c.quote ? [c.quote] : []));
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1400px] flex-col px-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 py-5">
        <h1 className="m-0">
          <Logo />
        </h1>
        <div className="flex items-center gap-3">
          <span className="hidden text-[0.8125rem] text-muted sm:inline">Score an AI answer. Check the evidence.</span>
          <ThemeToggle />
        </div>
      </header>

      <p className="mb-4 rounded-md border border-line bg-surface-2 px-4 py-2.5 text-[0.875rem] text-muted">
        <strong className="font-semibold text-ink">Design preview.</strong> This shows how Rubriq will look, using sample data. Scoring is not
        connected yet.
      </p>

      <main className="grid flex-1 items-start gap-4 pb-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.1fr)]">
        <Panel id="rubric" title="Rubric" meta={`${CRITERIA.length} criteria`}>
          <RubricList criteria={CRITERIA} />
        </Panel>
        <Panel id="answer" title="Answer">
          <AnswerView question={QUESTION} answer={ANSWER} quotes={quotes} />
        </Panel>
        <Panel id="results" title="Results">
          <Results overall={overall} verdict={verdict} criteria={CRITERIA} />
        </Panel>
      </main>
    </div>
  );
}
