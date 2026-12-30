/* A score with a quote that is not in the answer must be called out beside the total, not only on its card. */
import { render, screen } from "@testing-library/react";
import { ResultsView } from "./components/ResultsView";
import { toMarkdown } from "./state/report";
import { uncheckedIds } from "./state/outcome";
import { crit, evaluation, result } from "./test-utils";

const made_up = { quote: "never said this", start: null, end: null, verified: false, note: "Quote not found in the answer" };
const real = { quote: "sky", start: 0, end: 3, verified: true, note: "" };
const noop = () => {};

const show = (ev: ReturnType<typeof evaluation>) =>
  render(<ResultsView run={{ status: "done" }} evaluation={ev} criteria={[crit("a")]} activeId={null} stale={false} onShow={noop} onSettings={noop} onExample={noop} onRetry={noop} />);

it("warns beside the total when a quote was made up", () => {
  show(evaluation([result("a", { score: 5, evidence: [made_up] })], { overall: 100, overall_display: 100 }));
  expect(screen.getByText(/Not verified: no quote was found in the answer for A/)).toBeInTheDocument();
});

it("stays quiet when a quote was found", () => {
  show(evaluation([result("a", { evidence: [real] })]));
  expect(screen.queryByText(/Not verified/)).not.toBeInTheDocument();
});

it("does not count zeros, rules or scores a person reviewed", () => {
  const ids = uncheckedIds([result("zero", { score: 0 }), result("rule", { source: "rule", score: 1 }), result("seen", { override: { score: 4, note: "" } }), result("open")]);
  expect(ids).toEqual(["open"]);
});

it("says so in the shared report", () => {
  const req = { rubric: { name: "r", criteria: [crit("a")] }, submission: { answer: "sky", question: "", reference: "" } };
  const text = toMarkdown(req as unknown as Parameters<typeof toMarkdown>[0], evaluation([result("a", { evidence: [made_up] })]));
  expect(text).toContain("Not verified");
});
