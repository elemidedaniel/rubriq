import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Evaluation } from "./api/types";
import { EXAMPLE_ANSWER } from "./example";
import { crit, evaluation, jsonResponse, PROVIDERS, result, sse, streamResponse } from "./test-utils";
import { outcomeOf, scoreText } from "./components/ResultsView";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mockApi(score: Handler, providers = PROVIDERS) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/v1/providers")) return jsonResponse(providers);
    return score(url, init);
  });
  vi.stubGlobal("fetch", fn);
  return { calls, scoreCalls: () => calls.filter((c) => c.url.endsWith("/v1/score/stream")) };
}

const QUOTE = "scatter blue";
const AT = EXAMPLE_ANSWER.indexOf(QUOTE);
const GOOD: Evaluation = evaluation(
  [
    result("scientifically_accurate", { score: 5, reason: "Names the cause.", evidence: [{ quote: QUOTE, start: AT, end: AT + QUOTE.length, verified: true, note: "" }] }),
    result("suitable_for_a_10_year_old", { score: 3, reason: "Mostly plain words.", evidence: [{ quote: "The sky looks blue", start: 0, end: 18, verified: true, note: "" }] }),
    result("under_120_words", { score: 1, source: "rule", reason: "63 words (at most 120 allowed)." }),
    result("mentions_scattering", { score: 1, source: "rule", reason: "Needs all of: scatter." }),
    result("uses_an_everyday_comparison", { score: 0, reason: "No comparison.", evidence: [] }),
  ],
  { overall_display: 62.5, overall: 62.5, verdict: "Needs work", meta: { judge: "mock (demo only)", model: "", runs: 1, calls: 3, failed_calls: 0, prompt_tokens: 0, completion_tokens: 0, elapsed_ms: 40 } },
);
const happy: Handler = () => streamResponse(sse([["start", { total: 5 }], ["progress", { done: 1, total: 5, criterion_id: "scientifically_accurate" }], ["progress", { done: 5, total: 5, criterion_id: "uses_an_everyday_comparison" }], ["result", GOOD]]));

async function loadExampleAndUseDemo(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
  await user.click(screen.getByRole("button", { name: /Settings/ }));
  await user.click(screen.getByLabelText(/Demo judge/));
  await user.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("workspace", () => {
  it("shows the three panels, one main landmark and the Rubriq heading", async () => {
    mockApi(happy);
    render(<App />);
    for (const name of ["Rubric", "Answer", "Results"]) expect(screen.getByRole("region", { name })).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Rubriq" })).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
  });

  it("loads the example rubric and answer", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
    expect(screen.getByLabelText("Rubric name")).toHaveValue("Explain it to a 10-year-old");
    expect(screen.getAllByTestId("criterion")).toHaveLength(5);
    expect((screen.getByLabelText("Answer to score") as HTMLTextAreaElement).value).toContain("The sky looks blue");
  });

  it("lets you add, move and remove criteria", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Add criterion/ }));
    expect(screen.getAllByTestId("criterion")).toHaveLength(2);
    await user.type(screen.getAllByLabelText("Title")[1]!, "Second");
    await user.click(screen.getByRole("button", { name: "Move criterion 2 up" }));
    expect(screen.getAllByLabelText("Title")[0]).toHaveValue("Second");
    expect(screen.getByRole("button", { name: "Move criterion 1 up" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove criterion 1" }));
    expect(screen.getAllByTestId("criterion")).toHaveLength(1);
  });

  it("shows rule fields for a rule criterion and scale help for a scale", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByLabelText("Rule"));
    expect(screen.getByLabelText("At most (words)")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Check"), "includes");
    expect(screen.getByLabelText("Words or phrases")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Check"), "pattern");
    expect(screen.getByLabelText("Pattern")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Check"), "json");
    expect(screen.getByText(/Passes when the whole answer is valid JSON/)).toBeInTheDocument();
    await user.click(screen.getByLabelText("1 to 5"));
    expect(screen.getByText(/Describe the scale/)).toBeInTheDocument();
  });

  it("saves the draft in this browser", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText("Answer to score"), "Paris.");
    await waitFor(() => expect(localStorage.getItem("rubriq-work")).toContain("Paris."), { timeout: 2000 });
  });
});

describe("scoring", () => {
  it("explains what is missing instead of scoring an empty rubric", async () => {
    const api = mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    expect(screen.getByText("Give the rubric a name.")).toBeInTheDocument();
    expect(screen.getByText("Give this criterion a title.")).toBeInTheDocument();
    expect(api.scoreCalls()).toHaveLength(0);
  });

  it("asks for an answer when there is none", async () => {
    const api = mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
    await user.clear(screen.getByLabelText("Answer to score"));
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    expect(screen.getByText("Paste the answer you want to score.")).toBeInTheDocument();
    expect(api.scoreCalls()).toHaveLength(0);
  });

  it("opens Settings when a key is needed and none was given", async () => {
    const api = mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
    await waitFor(() => expect(api.calls.some((c) => c.url.endsWith("/v1/providers"))).toBe(true));
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    expect(await screen.findByText(/Add your Groq key/)).toBeInTheDocument();
    expect(api.scoreCalls()).toHaveLength(0);
  });

  it("scores with the demo judge and shows results, evidence and the demo banner", async () => {
    const api = mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await loadExampleAndUseDemo(user);
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    expect(await screen.findByRole("img", { name: /Overall score 62\.5 out of 100, Needs work/ })).toBeInTheDocument();
    expect(screen.getByText(/these scores are made up/i)).toBeInTheDocument();
    const body = JSON.parse(api.scoreCalls()[0]!.init!.body as string);
    expect(body.judge).toEqual({ provider: "mock", model: null, base_url: null });
    expect(body.rubric.criteria).toHaveLength(5);
    expect(api.scoreCalls()[0]!.init!.headers).not.toHaveProperty("X-Judge-Key");
    // the answer switches to the evidence view with the verified quote marked
    const text = screen.getByTestId("evidence-text");
    expect(within(text).getAllByText(/scatter blue/)[0]!.tagName).toBe("MARK");
    // the scored answer is drawn with the quote marked; a 0 shows no evidence; code-checked rows say so
    const rows = within(screen.getByRole("list", { name: "Results by criterion" })).getAllByRole("listitem", { hidden: true }).filter((li) => li.className.includes("rounded-md border bg-surface"));
    expect(rows).toHaveLength(5);
    expect(within(rows[0]!).getByText(/Names the cause/)).toBeInTheDocument();
    expect(within(rows[0]!).getByRole("button", { name: "Show in answer" })).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Checked by code")).toBeInTheDocument();
    expect(within(rows[4]!).queryByRole("button", { name: "Show in answer" })).toBeNull();
    expect(within(rows[4]!).getByText("Fail")).toBeInTheDocument();
  });

  it("sends the key in the header and filters the evidence by criterion", async () => {
    const api = mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.type(screen.getByLabelText("API key"), "gsk_test");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    await screen.findByRole("list", { name: "Results by criterion" });
    expect((api.scoreCalls()[0]!.init!.headers as Record<string, string>)["X-Judge-Key"]).toBe("gsk_test");
    expect(sessionStorage.getItem("rubriq-key")).toBe("gsk_test");
    expect(localStorage.getItem("rubriq-key")).toBeNull();
    const group = screen.getByRole("group", { name: "Show quotes for" });
    await user.click(within(group).getByRole("button", { name: "Scientifically accurate" }));
    expect(within(group).getByRole("button", { name: "Scientifically accurate" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(group).getByRole("button", { name: "All quotes" }));
    expect(within(group).getByRole("button", { name: "All quotes" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows progress while the server works", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    mockApi(async () => {
      await gate;
      return happy("");
    });
    const user = userEvent.setup();
    render(<App />);
    await loadExampleAndUseDemo(user);
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    const bar = await screen.findByRole("progressbar", { name: "Scoring progress" });
    expect(bar).toBeInTheDocument();
    expect(screen.getByText(/Scoring… 0 of 5 criteria/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Scoring…/ })[0]).toBeDisabled();
    await act(async () => release());
    await screen.findByRole("list", { name: "Results by criterion" });
  });

  it("explains an error in plain words and offers the next step", async () => {
    mockApi(() => jsonResponse({ error: { code: "judge_auth_failed", message: "x" } }, 401));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole("button", { name: "Load the example" })[0]!);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.type(screen.getByLabelText("API key"), "bad");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Groq rejected the key")).toBeInTheDocument();
    expect(alert).not.toHaveTextContent("judge_auth_failed");
    await user.click(within(alert).getByRole("button", { name: "Open settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });

  it("scores from the keyboard with Ctrl+Enter", async () => {
    const api = mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await loadExampleAndUseDemo(user);
    await user.click(screen.getByLabelText("Answer to score"));
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(api.scoreCalls()).toHaveLength(1));
  });

  it("says when the rubric or answer changed after scoring", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await loadExampleAndUseDemo(user);
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    await screen.findByRole("list", { name: "Results by criterion" });
    expect(screen.queryByText(/You changed the rubric or answer/)).toBeNull();
    await user.click(screen.getByLabelText("Edit"));
    await user.type(screen.getByLabelText("Answer to score"), " More.");
    expect(screen.getByText(/You changed the rubric or answer/)).toBeInTheDocument();
  });

  it("Show in answer jumps to the evidence view", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await loadExampleAndUseDemo(user);
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    await screen.findByRole("list", { name: "Results by criterion" });
    await user.click(screen.getByLabelText("Edit"));
    await user.click(screen.getAllByRole("button", { name: "Show in answer" })[0]!);
    expect(screen.getByTestId("evidence-text")).toBeInTheDocument();
  });
});

describe("settings", () => {
  it("remembers the key on this device only when asked", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.type(screen.getByLabelText("API key"), "gsk_keep");
    await user.click(screen.getByLabelText(/Remember the key on this device/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(localStorage.getItem("rubriq-key")).toBe("gsk_keep");
    expect(sessionStorage.getItem("rubriq-key")).toBeNull();
    expect(JSON.parse(localStorage.getItem("rubriq-settings")!).remember).toBe(true);
  });

  it("shows and hides the key, clears it, and cancels without saving", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    const key = screen.getByLabelText("API key");
    expect(key).toHaveAttribute("type", "password");
    await user.type(key, "gsk_x");
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(key).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Clear key" }));
    expect(key).toHaveValue("");
    await user.type(key, "unsaved");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(sessionStorage.getItem("rubriq-key")).toBeNull();
  });

  it("disables the custom-server option when the server does not allow it, and hides key fields for the demo", async () => {
    mockApi(happy);
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await waitFor(() => expect(screen.getByLabelText(/OpenAI-compatible/)).toBeDisabled());
    expect(screen.getByText("Turned off on this server.")).toBeInTheDocument();
    expect(screen.getByLabelText("Model")).toHaveAttribute("placeholder", "openai/gpt-oss-120b");
    await user.click(screen.getByLabelText(/Demo judge/));
    expect(screen.queryByLabelText("API key")).toBeNull();
  });

  it("tells you when the server already holds a key", async () => {
    mockApi(happy, { ...PROVIDERS, providers: PROVIDERS.providers.map((p) => (p.id === "groq" ? { ...p, needs_key: false } : p)) });
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    expect(await screen.findByText(/already holds a key/)).toBeInTheDocument();
  });

  it("explains when the server cannot be reached for the provider list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    expect(await screen.findByText(/Can't reach the server yet/)).toBeInTheDocument();
  });
});

describe("Results view states", () => {
  it("flags incomplete, capped and low-confidence results and shows unsure and unchecked tags", async () => {
    const ev = evaluation(
      [
        result("scientifically_accurate", { score: 4, evidence: [] }),
        result("suitable_for_a_10_year_old", { score: null, error: "Could not be scored: bad reply", reason: "" }),
        result("under_120_words", { score: 0, source: "rule", reason: "Too long." }),
        result("mentions_scattering", { score: 3, uncertain: true, runs: [2, 4, 3], evidence: [{ quote: "gone", start: null, end: null, verified: false, note: "" }] }),
        result("uses_an_everyday_comparison", { score: 1, override: { score: 0, note: "mine" } }),
      ],
      { incomplete: true, unscored: ["suitable_for_a_10_year_old"], cap_causes: ["under_120_words"], capped: true, low_confidence: true, verdict: "Fail", overall_display: 40, overall: 40 },
    );
    mockApi(() => streamResponse(sse([["result", ev]])));
    const user = userEvent.setup();
    render(<App />);
    await loadExampleAndUseDemo(user);
    await user.click(screen.getAllByRole("button", { name: "Score" })[0]!);
    await screen.findByRole("img", { name: /partial/ });
    expect(screen.getByText(/1 criterion\(s\) could not be scored \(Suitable for a 10-year-old\)/)).toBeInTheDocument();
    expect(screen.getByText(/A critical criterion failed \(Under 120 words\), so the verdict is Fail and the score was capped at 40/)).toBeInTheDocument();
    expect(screen.getByText(/Low confidence/)).toBeInTheDocument();
    expect(screen.getAllByText("Not scored").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No checked evidence").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Unsure")).toHaveLength(1);
    expect(screen.getByText("Runs: 2, 3, 4".replace("2, 3, 4", "2, 4, 3"))).toBeInTheDocument();
    expect(screen.getByText("Quote not found in the answer")).toBeInTheDocument();
    expect(screen.getByText("Changed by you")).toBeInTheDocument();
  });
});

describe("result helpers", () => {
  const scale = crit("s");
  const yesno = crit("y", { kind: "binary" });
  const rule = crit("r", { kind: "rule" });
  it("decides pass, fail, not applicable and not scored", () => {
    expect(outcomeOf(scale, result("s", { score: 3 }))).toBe("pass");
    expect(outcomeOf(scale, result("s", { score: 2 }))).toBe("fail");
    expect(outcomeOf(yesno, result("y", { score: 1 }))).toBe("pass");
    expect(outcomeOf(yesno, result("y", { score: 0 }))).toBe("fail");
    expect(outcomeOf(yesno, result("y", { score: null }))).toBe("na");
    expect(outcomeOf(yesno, result("y", { score: null, error: "bad" }))).toBe("error");
    expect(outcomeOf(yesno, result("y", { score: null, error: "bad", override: { score: 1, note: "" } }))).toBe("pass");
  });
  it("words the score for each kind", () => {
    expect(scoreText(scale, result("s", { score: 4 }))).toBe("4 / 5");
    expect(scoreText(yesno, result("y", { score: 1 }))).toBe("Yes");
    expect(scoreText(yesno, result("y", { score: 0 }))).toBe("No");
    expect(scoreText(rule, result("r", { score: 1 }))).toBe("Pass");
    expect(scoreText(rule, result("r", { score: 0 }))).toBe("Fail");
    expect(scoreText(rule, result("r", { score: null }))).toBe("Not applicable");
    expect(scoreText(rule, result("r", { score: null, error: "x" }))).toBe("Not scored");
  });
});
