/* Regressions for bugs found before the first public deployment. */
import "fake-indexeddb/auto";
import { fireEvent, render, screen } from "@testing-library/react";
import App from "./App";
import { evidenceSpans } from "./api/highlight";
import { ReviewControls } from "./components/ReviewControls";
import { openDb, parseBackup } from "./state/history";
import { fromRubric, validate } from "./state/rubric";
import { loadWork } from "./state/storage";
import { ImportError, parseRubric } from "./state/transfer";
import { crit, jsonResponse, PROVIDERS, result } from "./test-utils";

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

const file = (extra: object, criterion: object = { title: "t", kind: "binary" }) => JSON.stringify({ name: "x", criteria: [criterion], ...extra });

it("highlights the right words after an emoji", () => {
  const answer = "🎉 Great news. The sky is blue.";
  // the server counts characters: "The sky is blue" is 14 to 29
  const [span] = evidenceSpans(answer, [{ criterion_id: "a", evidence: [{ quote: "The sky is blue", start: 14, end: 29, verified: true, note: "" }] }]);
  expect(answer.slice(span?.start, span?.end)).toBe("The sky is blue");
});

it.each([
  { type: "pattern" },
  { type: "includes" },
  { type: "excludes", terms: [1] },
  { type: "word_count", max_words: "many" },
])("refuses an incomplete rule instead of crashing later: %o", (rule) => {
  expect(() => parseRubric(file({}, { title: "t", kind: "rule", rule }))).toThrow(ImportError);
});

it("keeps custom verdict thresholds from import to scoring", () => {
  const thresholds = { excellent: 95, good: 90, needs_work: 80 };
  expect(validate(fromRubric(parseRubric(file({ thresholds })))).rubric?.thresholds).toEqual(thresholds);
  expect(() => parseRubric(file({ thresholds: { good: 99 } }))).toThrow(/thresholds/);
});

it("repairs a damaged stored draft", () => {
  localStorage.setItem("rubriq-work", JSON.stringify({ rubric: { name: "n", criteria: [{ title: "t", kind: "rule", rule: { type: "pattern" } }] } }));
  const work = loadWork();
  expect(work.rubric.criteria[0]?.rule.pattern).toBe("");
  expect(() => validate(work.rubric)).not.toThrow();
});

it("rejects a damaged backup and skips damaged entries already stored", async () => {
  const bad = { id: "a", at: 1, request: {}, evaluation: {} };
  expect(() => parseBackup(JSON.stringify({ kind: "backup", rubrics: [], runs: [bad] }))).toThrow(/damaged/);
  const db = await openDb("damaged");
  await db.putRun(bad as never);
  expect(await db.runs()).toEqual([]);
});

it("keeps Not applicable selected when a review is edited", () => {
  render(<ReviewControls criterion={crit("a")} result={result("a", { score: 4, override: { score: null, note: "" } })} busy={false} onReview={() => undefined} />);
  fireEvent.click(screen.getByRole("button", { name: /Edit review/ }));
  expect(screen.getByLabelText("Your score")).toHaveValue("null");
});

it("does not start a second comparison while one is running", async () => {
  localStorage.setItem("rubriq-settings", JSON.stringify({ provider: "mock" }));
  localStorage.setItem(
    "rubriq-work",
    JSON.stringify({ rubric: { name: "n", criteria: [{ key: "k", title: "t", kind: "binary", weight: 1 }] }, candidates: [{ label: "A", answer: "one" }, { label: "B", answer: "two" }] }),
  );
  const fetch = vi.fn((url: string) => (url.endsWith("/v1/providers") ? Promise.resolve(jsonResponse(PROVIDERS)) : new Promise<Response>(() => undefined)));
  vi.stubGlobal("fetch", fetch);
  render(<App />);
  fireEvent.click(screen.getByRole("radio", { name: "Compare" }));
  fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
  fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
  await screen.findByText(/Comparing 2 answers/);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith("/v1/compare"))).toHaveLength(1);
});
