import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { CompareResponse, Evaluation } from "./api/types";
import { EXAMPLE_ANSWER } from "./example";
import { resetDbForTests } from "./state/history";
import { crit, evaluation, jsonResponse, PROVIDERS, result, sse, streamResponse } from "./test-utils";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
const IDS = ["scientifically_accurate", "suitable_for_a_10_year_old", "under_120_words", "mentions_scattering", "uses_an_everyday_comparison"];
const AT = EXAMPLE_ANSWER.indexOf("scatter blue");
const META = { judge: "mock (demo only)", model: "", runs: 1, calls: 3, failed_calls: 0, prompt_tokens: 0, completion_tokens: 0, elapsed_ms: 40 };
const make = (over: Partial<Parameters<typeof result>[1]> = {}, ev: Partial<Evaluation> = {}): Evaluation =>
  evaluation(
    [
      result(IDS[0] as string, { score: 4, reason: "Names the cause.", evidence: [{ quote: "scatter blue", start: AT, end: AT + 12, verified: true, note: "" }], ...over }),
      result(IDS[1] as string, { score: 3 }),
      result(IDS[2] as string, { score: 1, source: "rule" }),
      result(IDS[3] as string, { score: 1, source: "rule" }),
      result(IDS[4] as string, { score: 0 }),
    ],
    { overall_display: 62.5, overall: 62.5, verdict: "Needs work", meta: META, ...ev },
  );
const GOOD = make();

function mockApi(handlers: Record<string, Handler> = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const base: Record<string, Handler> = {
    "/v1/providers": () => jsonResponse(PROVIDERS),
    "/v1/score/stream": () => streamResponse(sse([["result", GOOD]])),
  };
  const all = { ...base, ...handlers };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const key = Object.keys(all).find((k) => url.endsWith(k));
      return key ? (all[key] as Handler)(url, init) : new Response("{}", { status: 404 });
    }),
  );
  return { calls, to: (path: string) => calls.filter((c) => c.url.endsWith(path)) };
}

type U = ReturnType<typeof userEvent.setup>;
async function pickDemo(user: U) {
  await user.click(screen.getByRole("button", { name: /Settings/ }));
  await user.click(screen.getByLabelText(/Demo judge/));
  await user.click(screen.getByRole("button", { name: "Save" }));
}
async function loadExample(user: U) {
  await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
}
async function scoreOnce(user: U) {
  await loadExample(user);
  await pickDemo(user);
  await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
  await screen.findByRole("img", { name: /62\.5/ });
}

const downloads: { name: string; text: Promise<string> }[] = [];
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetDbForTests();
  downloads.length = 0;
  let last: Blob | null = null;
  URL.createObjectURL = vi.fn((b: Blob) => ((last = b), "blob:x"));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    const b = last as Blob;
    downloads.push({ name: this.download, text: b.text() });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("templates and saved rubrics", () => {
  it("loads a template into an empty workspace without asking", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(screen.getByRole("button", { name: "Use: Factual answer" }));
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Factual answer");
    expect(screen.getAllByTestId("criterion")).toHaveLength(5);
    expect(screen.getByText(/Loaded “Factual answer”/)).toBeInTheDocument();
  });

  it("asks before replacing a rubric you already wrote", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadExample(user);
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(screen.getByRole("button", { name: "Use: Summary" }));
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Explain it to a 10-year-old");
    await user.click(screen.getByRole("button", { name: "Replace my rubric: Summary" }));
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Summary quality");
  });

  it("saves the current rubric, lists it, loads it back and deletes it", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadExample(user);
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.type(screen.getByLabelText("Name for the rubric you are saving"), "Kids science");
    await user.click(screen.getByRole("button", { name: "Save current rubric" }));
    expect(await screen.findByText(/Saved “Kids science”/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use: Kids science" }));
    await user.click(screen.getByRole("button", { name: "Replace my rubric: Kids science" }));
    expect(screen.getByText(/Loaded “Explain it to a 10-year-old”/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(await screen.findByRole("button", { name: "Delete saved rubric Kids science" }));
    await waitFor(() => expect(screen.queryByText("Kids science")).toBeNull());
  });

  it("will not save a rubric that is not finished", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(screen.getByRole("button", { name: "Save current rubric" }));
    expect(await screen.findByText(/Finish the rubric first/)).toBeInTheDocument();
  });
});

describe("rubric check, import and export", () => {
  it("lists suggestions, then reports a clean rubric", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadExample(user);
    await user.click(screen.getByRole("button", { name: "Check rubric" }));
    const box = screen.getByRole("region", { name: "Rubric check" });
    expect(within(box).getByText(/suggestion/)).toBeInTheDocument();
    expect(within(box).getByText(/has no description/)).toBeInTheDocument();
    await user.click(within(box).getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("region", { name: "Rubric check" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(screen.getByRole("button", { name: "Use: Factual answer" }));
    await user.click(screen.getByRole("button", { name: "Replace my rubric: Factual answer" }));
    await user.click(screen.getByRole("button", { name: "Check rubric" }));
    expect(screen.getByText("No problems found")).toBeInTheDocument();
  });

  it("exports the rubric as a file and imports it back", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadExample(user);
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(downloads[0]?.name).toBe("explain-it-to-a-10-year-old.rubric.json");
    const text = await downloads[0]!.text;
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(screen.getByRole("button", { name: "Use: Summary" }));
    await user.click(screen.getByRole("button", { name: "Replace my rubric: Summary" }));
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Summary quality");
    await user.upload(screen.getByLabelText("Choose a rubric file to import"), new File([text], "r.json", { type: "application/json" }));
    expect(await screen.findByText(/Imported “Explain it to a 10-year-old” with 5 criteria/)).toBeInTheDocument();
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Explain it to a 10-year-old");
  });

  it("explains a bad file and changes nothing", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadExample(user);
    await user.upload(screen.getByLabelText("Choose a rubric file to import"), new File(["{\"name\":1}"], "x.json", { type: "application/json" }));
    expect(await screen.findByText(/does not look like a rubric/)).toBeInTheDocument();
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Explain it to a 10-year-old");
    await user.upload(screen.getByLabelText("Choose a rubric file to import"), new File(["nope"], "y.json", { type: "application/json" }));
    expect(await screen.findByText(/not valid JSON/)).toBeInTheDocument();
  });

  it("will not export an unfinished rubric", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByText(/Finish the rubric first/)).toBeInTheDocument();
    expect(downloads).toHaveLength(0);
  });
});

describe("review, agreement and sharing", () => {
  const rescoreWith = (calls: unknown[]): Handler => (_u, init) => {
    const body = JSON.parse(String(init?.body)) as { results: { criterion_id: string; score: number | null; override: { score: number | null; note: string } | null }[] };
    calls.push(body);
    const reviewed = body.results.filter((r) => r.override);
    const agreed = reviewed.filter((r) => r.override?.score === r.score).length;
    const first = body.results[0];
    return jsonResponse(make({ override: first?.override ?? null }, { overall_display: first?.override ? 90 : 62.5, overall: first?.override ? 90 : 62.5, verdict: first?.override ? "Excellent" : "Needs work", agreement: { reviewed: reviewed.length, agreed, share: reviewed.length ? agreed / reviewed.length : null } }));
  };

  it("agrees with the AI, changes a score with a note, and undoes it", async () => {
    const sent: unknown[] = [];
    mockApi({ "/v1/rescore": rescoreWith(sent) });
    const user = userEvent.setup();
    render(<App />);
    await scoreOnce(user);
    expect(screen.queryByText(/You agreed with the AI/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Agree with the AI on Scientifically accurate" }));
    expect(await screen.findByText(/You agreed with the AI on 1 of 1 reviewed criterion/)).toBeInTheDocument();
    expect(screen.getByText("Reviewed")).toBeInTheDocument();
    expect(sent).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Edit review of Scientifically accurate" }));
    await user.selectOptions(screen.getByLabelText("Your score"), "1");
    await user.type(screen.getByLabelText("Note (optional)"), "Too generous");
    await user.click(screen.getByRole("button", { name: "Save my score" }));
    await screen.findByText(/You agreed with the AI on 0 of 1/);
    expect(screen.getByText("Changed by you")).toBeInTheDocument();
    expect(screen.getByText("Your note: Too generous")).toBeInTheDocument();
    expect(screen.getByText("Excellent")).toBeInTheDocument();
    const last = sent.at(-1) as { results: { override: { score: number; note: string } | null }[] };
    expect(last.results[0]?.override).toEqual({ score: 1, note: "Too generous" });

    await user.click(screen.getByRole("button", { name: "Undo review of Scientifically accurate" }));
    await waitFor(() => expect(screen.queryByText(/You agreed with the AI on/)).toBeNull());
    expect(screen.getByText("Needs work")).toBeInTheDocument();
  });

  it("shows a plain message when recalculating fails", async () => {
    mockApi({ "/v1/rescore": () => jsonResponse({ error: { code: "invalid_request", message: "bad", request_id: "r" } }, 422) });
    const user = userEvent.setup();
    render(<App />);
    await scoreOnce(user);
    await user.click(screen.getByRole("button", { name: "Agree with the AI on Scientifically accurate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/needs fixing/);
    expect(screen.getByText("Needs work")).toBeInTheDocument();
  });

  it("downloads a report, a JSON file and copies Markdown", async () => {
    mockApi();
    const write = vi.fn(async () => undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    render(<App />);
    await scoreOnce(user);
    await user.click(screen.getByRole("button", { name: "Download report" }));
    expect(downloads[0]?.name).toBe("test-rubric.report.html");
    expect(await downloads[0]!.text).toContain("<!doctype html>");
    await user.click(screen.getByRole("button", { name: "Export JSON" }));
    expect(downloads[1]?.name).toBe("test-rubric.result.json");
    expect(JSON.parse(await downloads[1]!.text)).toMatchObject({ rubriq: 1 });
    await user.click(screen.getByRole("button", { name: "Copy as Markdown" }));
    expect(write).toHaveBeenCalledWith(expect.stringContaining("# Test rubric"));
    expect(await screen.findByText("Report copied as Markdown.")).toBeInTheDocument();
  });

  it("falls back to a download when the clipboard is blocked", async () => {
    mockApi();
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => Promise.reject(new Error("no"))) }, configurable: true });
    render(<App />);
    await scoreOnce(user);
    await user.click(screen.getByRole("button", { name: "Copy as Markdown" }));
    expect(await screen.findByText(/downloaded instead/)).toBeInTheDocument();
    expect(downloads[0]?.name).toBe("test-rubric.report.md");
  });
});

describe("history", () => {
  it("keeps finished runs, reopens one with its rubric and answer, and deletes it", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "History" }));
    expect(await screen.findByText(/No saved runs yet/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));

    await scoreOnce(user);
    await user.clear(screen.getByLabelText("Rubric name"));
    await user.type(screen.getByLabelText("Rubric name"), "Edited later");
    await user.click(screen.getByRole("button", { name: "History" }));
    const list = await screen.findByRole("list", { name: "Saved runs" });
    expect(within(list).getByText("Test rubric")).toBeInTheDocument();
    expect(within(list).getByText("62.5")).toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: /Open the run from/ }));
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Explain it to a 10-year-old");
    expect(await screen.findByRole("img", { name: /62\.5/ })).toBeInTheDocument();
    expect(screen.queryByText(/You changed the rubric or answer/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "History" }));
    await user.click(await screen.findByRole("button", { name: /Delete the run from/ }));
    expect(await screen.findByText(/No saved runs yet/)).toBeInTheDocument();
  });

  it("clears everything only after a second click, and backs up and restores", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await scoreOnce(user);
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByRole("list", { name: "Saved runs" });
    await user.click(screen.getByRole("button", { name: "Export backup" }));
    const backup = await downloads[0]!.text;
    expect(downloads[0]?.name).toMatch(/^rubriq-backup-\d{4}-\d{2}-\d{2}\.json$/);
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByRole("list", { name: "Saved runs" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yes, delete all 1" }));
    expect(await screen.findByText(/No saved runs yet/)).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Choose a backup file to import"), new File([backup], "b.json", { type: "application/json" }));
    expect(await screen.findByText(/Imported 1 run and 0 saved rubrics/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Saved runs" })).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Choose a backup file to import"), new File(["{}"], "bad.json", { type: "application/json" }));
    expect(await screen.findByText(/not a Rubriq backup/)).toBeInTheDocument();
  });

  it("opening a run keeps the person's later review", async () => {
    mockApi({
      "/v1/rescore": () => jsonResponse(make({ override: { score: 4, note: "" } }, { agreement: { reviewed: 1, agreed: 1, share: 1 } })),
    });
    const user = userEvent.setup();
    render(<App />);
    await scoreOnce(user);
    await user.click(screen.getByRole("button", { name: "Agree with the AI on Scientifically accurate" }));
    await screen.findByText(/You agreed with the AI on 1 of 1/);
    await user.click(screen.getByRole("button", { name: "History" }));
    const list = await screen.findByRole("list", { name: "Saved runs" });
    expect(within(list).getByText("Reviewed")).toBeInTheDocument();
  });
});

describe("compare mode", () => {
  const cmp = (over: Partial<CompareResponse["comparison"]> = {}): CompareResponse => ({
    comparison: {
      ranking: [
        { label: "A", rank: 1, overall_display: 80, verdict: "Good" },
        { label: "B", rank: 2, overall_display: 55, verdict: "Needs work" },
      ],
      winner: "A",
      tie: false,
      margin: 25,
      note: "A leads B by 25.0 points.",
      criteria: [
        { criterion_id: IDS[0] as string, title: "Scientifically accurate", scores: { A: 5, B: 2 }, best: ["A"] },
        { criterion_id: IDS[2] as string, title: "Under 120 words", scores: { A: 1, B: 1 }, best: [] },
      ],
      ...over,
    },
    evaluations: [
      { label: "A", evaluation: make() },
      { label: "B", evaluation: make({}, { incomplete: true }) },
    ],
  });

  async function toCompare(user: U) {
    await loadExample(user);
    await pickDemo(user);
    await user.click(screen.getByRole("radio", { name: "Compare" }));
  }

  it("ranks the answers and marks the best score in words", async () => {
    const api = mockApi({ "/v1/compare": () => jsonResponse(cmp()) });
    const user = userEvent.setup();
    render(<App />);
    await toCompare(user);
    const boxes = screen.getAllByLabelText(/^Answer [AB]$/);
    await user.type(boxes[0]!, "First answer text");
    await user.type(boxes[1]!, "Second answer text");
    await user.click(screen.getAllByRole("button", { name: "Compare" })[0]!);
    expect(await screen.findByText("Best answer: A")).toBeInTheDocument();
    expect(screen.getByText("A leads B by 25.0 points.")).toBeInTheDocument();
    const ranking = screen.getByRole("list", { name: "Ranking" });
    expect(within(ranking).getByText("80.0")).toBeInTheDocument();
    expect(within(ranking).getByText(/partial, not ranked/)).toBeInTheDocument();
    const table = screen.getByRole("table");
    const row = within(table).getByRole("row", { name: /Scientifically accurate/ });
    expect(within(row).getByText("Best")).toBeInTheDocument();
    expect(within(row).getByText("5 / 5")).toBeInTheDocument();
    expect(within(within(table).getByRole("row", { name: /Under 120 words/ })).queryByText("Best")).toBeNull();
    const body = JSON.parse(String(api.to("/v1/compare")[0]?.init?.body)) as { answers: { label: string; answer: string }[]; judge: { provider: string } };
    expect(body.answers).toEqual([{ label: "A", answer: "First answer text" }, { label: "B", answer: "Second answer text" }]);
    expect(body.judge.provider).toBe("mock");
  });

  it("says it is a tie when there is no winner", async () => {
    mockApi({ "/v1/compare": () => jsonResponse(cmp({ winner: null, tie: true, note: "Tied at 80.0." })) });
    const user = userEvent.setup();
    render(<App />);
    await toCompare(user);
    for (const b of screen.getAllByLabelText(/^Answer [AB]$/)) await user.type(b, "text");
    await user.click(screen.getAllByRole("button", { name: "Compare" })[0]!);
    expect(await screen.findByText("It's a tie")).toBeInTheDocument();
  });

  it("asks for every answer, unique names, and adds and removes answers within 2 to 4", async () => {
    mockApi({ "/v1/compare": () => jsonResponse(cmp()) });
    const user = userEvent.setup();
    render(<App />);
    await toCompare(user);
    await user.click(screen.getAllByRole("button", { name: "Compare" })[0]!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Paste answer A, or remove it.");
    expect(screen.getByRole("button", { name: "Remove answer A" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Add another answer" }));
    await user.click(screen.getByRole("button", { name: "Add another answer" }));
    expect(screen.getAllByTestId("candidate")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Add another answer" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove answer D" }));
    expect(screen.getAllByTestId("candidate")).toHaveLength(3);
    for (const b of screen.getAllByLabelText(/^Answer [ABC]$/)) await user.type(b, "x");
    const names = screen.getAllByLabelText(/^Name of answer/);
    await user.clear(names[1]!);
    await user.type(names[1]!, "A");
    await user.click(screen.getAllByRole("button", { name: "Compare" })[0]!);
    expect(await screen.findByText("Give each answer its own short name.")).toBeInTheDocument();
  });

  it("shows a plain message and a retry when the server fails", async () => {
    let n = 0;
    mockApi({ "/v1/compare": () => (n++ === 0 ? jsonResponse({ error: { code: "busy", message: "x", request_id: "r" } }, 503) : jsonResponse(cmp())) });
    const user = userEvent.setup();
    render(<App />);
    await toCompare(user);
    for (const b of screen.getAllByLabelText(/^Answer [AB]$/)) await user.type(b, "text");
    await user.click(screen.getAllByRole("button", { name: "Compare" })[0]!);
    expect(await screen.findByText("The server is busy")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Best answer: A")).toBeInTheDocument();
  });

  it("keeps the compare answers after a reload", async () => {
    mockApi();
    const user = userEvent.setup();
    const first = render(<App />);
    await toCompare(user);
    await user.type(screen.getAllByLabelText(/^Answer [AB]$/)[0]!, "kept");
    await new Promise((r) => setTimeout(r, 500));
    first.unmount();
    render(<App />);
    await user.click(screen.getByRole("radio", { name: "Compare" }));
    expect(screen.getAllByLabelText(/^Answer [AB]$/)[0]).toHaveValue("kept");
  });

  it("goes back to scoring with the same rubric", async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await toCompare(user);
    await user.click(screen.getByRole("radio", { name: "Score" }));
    expect(screen.getByLabelText("Answer to score")).toBeInTheDocument();
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Explain it to a 10-year-old");
  });
});

describe("stale detection ignores ids", () => {
  it("does not call an opened template-based run out of date", async () => {
    mockApi({ "/v1/score/stream": () => streamResponse(sse([["result", make()]])) });
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Templates" }));
    await user.click(screen.getByRole("button", { name: "Use: Factual answer" }));
    await pickDemo(user);
    await user.type(screen.getByLabelText("Answer to score"), "Some answer");
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    await screen.findByRole("img", { name: /62\.5/ });
    expect(screen.queryByText(/You changed the rubric or answer/)).toBeNull();
    void crit;
  });
});
