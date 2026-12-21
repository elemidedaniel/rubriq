import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { Evaluation, ScoreRequest } from "../api/types";
import { crit, evaluation, result } from "../test-utils";
import { checkRubric } from "./check";
import { makeBackup, memoryDb, MAX_RUNS, newId, openDb, parseBackup, restoreBackup, type RunRecord } from "./history";
import { emptyCriterion, fromRubric, validate, type DraftCriterion, type DraftRubric } from "./rubric";
import { esc, toHtml, toMarkdown } from "./report";
import { TEMPLATES } from "./templates";
import { fileSafe, ImportError, parseRubric, resultFile, rubricFile } from "./transfer";

const draft = (cs: Partial<DraftCriterion>[], name = "R"): DraftRubric => ({
  name,
  description: "",
  criteria: cs.map((c, i) => ({ ...emptyCriterion("scale"), key: `k${i}`, description: "d", ...c })),
});
const ids = (d: DraftRubric) => checkRubric(d).map((s) => s.id.split(":")[0]);

describe("templates", () => {
  it.each(TEMPLATES)("$name is a valid rubric with unique ids", (t) => {
    const { rubric, problems } = validate(fromRubric(t.rubric));
    expect(problems.rubric ?? []).toEqual([]);
    expect(rubric).not.toBeNull();
    expect(new Set(t.rubric.criteria.map((c) => c.id)).size).toBe(t.rubric.criteria.length);
    expect(t.use.length).toBeGreaterThan(10);
  });
  it("has at least one critical criterion in each template", () => {
    for (const t of TEMPLATES) expect(t.rubric.criteria.some((c) => c.critical)).toBe(true);
  });
  it("passes its own rubric check without serious findings", () => {
    for (const t of TEMPLATES) {
      const found = ids(fromRubric(t.rubric));
      expect(found).not.toContain("allcritical");
      expect(found).not.toContain("dup");
    }
  });
});

describe("rubric check", () => {
  it("finds nothing on a clean rubric", () => {
    const d = draft([
      { title: "Facts are correct", weight: 4, critical: true },
      { title: "Covers the question", weight: 3 },
      { title: "Clear order", weight: 2 },
      { title: "Short", weight: 1 },
    ]);
    expect(checkRubric(d)).toEqual([]);
  });
  it("flags too few and too many criteria", () => {
    expect(ids(draft([{ title: "Facts are correct", critical: true }, { title: "Tone", weight: 2 }]))).toContain("few");
    const many = draft(Array.from({ length: 13 }, (_, i) => ({ title: `Point number ${i} here`, weight: (i % 3) + 1 })));
    expect(ids(many)).toContain("many");
  });
  it("flags a heavy criterion, flat weights and all-critical", () => {
    expect(ids(draft([{ title: "Alpha point", weight: 9, critical: true }, { title: "Beta thing", weight: 1 }, { title: "Gamma item", weight: 1 }]))).toContain("heavy");
    expect(ids(draft(["One thing", "Two things", "Three things", "Four things"].map((title) => ({ title }))))).toContain("flat");
    expect(ids(draft([{ title: "Alpha point", critical: true }, { title: "Beta thing", critical: true, weight: 2 }, { title: "Gamma item", critical: true, weight: 3 }]))).toContain("allcritical");
  });
  it("suggests critical for must-have titles when none is critical", () => {
    const s = checkRubric(draft([{ title: "Is accurate", weight: 3 }, { title: "Clear order", weight: 2 }, { title: "Short", weight: 1 }]));
    const hit = s.find((x) => x.id.startsWith("nocritical"));
    expect(hit?.key).toBe("k0");
    expect(hit?.message).toContain("critical");
  });
  it("flags two-in-one, vague and undescribed titles, but not rules", () => {
    expect(ids(draft([{ title: "Clear and short", weight: 2, critical: true }, { title: "Order", weight: 1 }, { title: "Tone", weight: 3 }]))).toContain("two");
    const vague = draft([{ title: "Good quality", description: "", weight: 2, critical: true }, { title: "Order", weight: 1 }, { title: "Tone", weight: 3 }]);
    expect(ids(vague)).toContain("vague");
    const plain = draft([{ title: "Order", description: "", weight: 2, critical: true }, { title: "Tone", weight: 3 }, { title: "Facts", weight: 1 }]);
    expect(ids(plain)).toContain("nodesc");
    const rule = draft([{ title: "Short and sweet", kind: "rule", description: "", weight: 2, critical: true }, { title: "Tone", weight: 3 }, { title: "Facts", weight: 1 }]);
    expect(ids(rule)).not.toContain("two");
    expect(ids(rule)).not.toContain("nodesc");
  });
  it("flags near-duplicate titles", () => {
    const d = draft([{ title: "Facts are correct", weight: 3, critical: true }, { title: "Correct facts are", weight: 2 }, { title: "Tone", weight: 1 }]);
    expect(ids(d)).toContain("dup");
    expect(ids(draft([{ title: "Tone", weight: 2, critical: true }, { title: "tone", weight: 1 }, { title: "Facts", weight: 3 }]))).toContain("dup");
  });
  it("ignores empty titles", () => {
    expect(checkRubric(draft([{ title: "" }]))).toEqual([]);
  });
});

describe("import and export", () => {
  const good = JSON.stringify({ name: "X", criteria: [{ title: "A", kind: "scale", weight: 3, critical: true }, { title: "B", kind: "rule", rule: { type: "json" } }] });
  it("round-trips a rubric through a file", () => {
    const rubric = parseRubric(good);
    const f = rubricFile(rubric);
    expect(f.name).toBe("x.rubric.json");
    expect(parseRubric(f.text)).toEqual(rubric);
    expect(rubric.criteria.map((c) => c.id)).toEqual(["c1", "c2"]);
  });
  it("accepts a result file and reads the rubric inside it", () => {
    const rubric = parseRubric(good);
    const req = { rubric, submission: { question: "", answer: "a", reference: "" }, runs: 1, judge: { provider: "mock" } } as ScoreRequest;
    const f = resultFile(req, evaluation([]));
    expect(f.name).toBe("test-rubric.result.json");
    expect(parseRubric(f.text)).toEqual(rubric);
  });
  it.each([
    ["not json", "nope", /not valid JSON/],
    ["no criteria list", "{}", /list called criteria/],
    ["empty", '{"criteria":[]}', /no criteria/],
    ["too many", JSON.stringify({ criteria: Array.from({ length: 31 }, (_, i) => ({ title: `t${i}`, kind: "binary" })) }), /at most 30/],
    ["array item", '{"criteria":[1]}', /not an object/],
    ["no title", '{"criteria":[{"kind":"binary"}]}', /no title/],
    ["bad kind", '{"criteria":[{"title":"a","kind":"star"}]}', /unknown kind/],
    ["bad weight", '{"criteria":[{"title":"a","kind":"binary","weight":11}]}', /weight from 1 to 10/],
    ["rule without setting", '{"criteria":[{"title":"a","kind":"rule"}]}', /no valid rule/],
    ["same id", '{"criteria":[{"id":"x","title":"a","kind":"binary"},{"id":"x","title":"b","kind":"binary"}]}', /share the same id/],
  ])("rejects %s with a plain message", (_n, text, msg) => {
    expect(() => parseRubric(text)).toThrow(ImportError);
    expect(() => parseRubric(text)).toThrow(msg);
  });
  it("rejects huge files and makes safe file names", () => {
    expect(() => parseRubric("x".repeat(2 * 1024 * 1024 + 1))).toThrow(/2 MB/);
    expect(fileSafe("  My: Rubric / v2! ", "r")).toBe("my-rubric-v2");
    expect(fileSafe("***", "fallback")).toBe("fallback");
  });
});

describe("report", () => {
  const request = {
    rubric: { name: "Sky", description: "", criteria: [crit("a", { title: "Accurate <b>", critical: true }), crit("b", { title: "Short | sweet", kind: "rule" })] },
    submission: { question: "Why?", answer: "Light <script>alert(1)</script> scatters blue.\nSecond line.", reference: "" },
    runs: 1,
    judge: { provider: "mock" },
  } as ScoreRequest;
  const at = request.submission.answer.indexOf("scatters blue");
  const ev: Evaluation = evaluation(
    [
      result("a", { score: 4, reason: "Names the cause <i>", evidence: [{ quote: "scatters blue", start: at, end: at + 13, verified: true, note: "" }], override: { score: 5, note: "Better than the AI said" } }),
      result("b", { score: 1, source: "rule", reason: "ok" }),
    ],
    { agreement: { reviewed: 1, agreed: 1, share: 1 }, low_confidence: true },
  );
  const date = new Date("2026-12-21T05:30:00Z");

  it("escapes every special character", () => {
    expect(esc(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  });
  it("html has no raw answer markup, marks the quote, and is self-contained", () => {
    const html = toHtml(request, ev, date);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("<mark");
    expect(html).toContain("scatters blue</mark>");
    expect(html).toContain("2026-12-21 05:30 UTC");
    expect(html).toContain("agreed with the AI on 1");
    expect(html).toContain("Low confidence");
    expect(html).not.toMatch(/<link|<script|src=/);
  });
  it("markdown has the table, notes and the person's change", () => {
    const md = toMarkdown(request, ev, date);
    expect(md).toContain("# Test rubric");
    expect(md).toContain("**75.0 / 100 · Good**");
    expect(md).toContain("| Accurate <b> (critical) | Pass | 5 / 5 |");
    expect(md).toContain("Short \\| sweet");
    expect(md).toContain("changed by a person; the AI gave 4");
    expect(md).toContain("Note: Better than the AI said");
    expect(md).toContain("> scatters blue");
    expect(md).toContain("> Second line.");
  });
  it("says so when a person agreed instead of changed", () => {
    const agreed = evaluation([result("a", { score: 4, override: { score: 4, note: "" } }), result("b", { score: 1, source: "rule" })], { agreement: { reviewed: 1, agreed: 1, share: 1 } });
    expect(toMarkdown(request, agreed, date)).toContain("reviewed by a person, who agreed with the AI");
    expect(toHtml(request, agreed, date)).toContain("Reviewed by a person, who agreed with the AI.");
    expect(toHtml(request, agreed, date)).not.toContain("Changed by a person");
  });
  it("words partial and capped results", () => {
    const bad = evaluation([result("a", { score: null, error: "x" }), result("b", { score: 0, source: "rule" })], {
      incomplete: true, unscored: ["a"], cap_causes: ["b"], capped: true, overall_display: 40, verdict: "Fail",
    });
    const md = toMarkdown(request, bad, date);
    expect(md).toContain("(partial)");
    expect(md).toContain("could not be scored: Accurate <b>");
    expect(md).toContain("capped at 40");
    const none = evaluation([], { overall_display: null, overall: null, verdict: "Not scored" });
    expect(toMarkdown(request, none, date)).toContain("No score");
  });
});

describe("history store", () => {
  let n = 0;
  const run = (at: number, id = newId()): RunRecord => ({
    id, at,
    request: { rubric: { name: "R", description: "", criteria: [crit("a")] }, submission: { question: "", answer: "x", reference: "" }, runs: 1, judge: { provider: "mock" } },
    evaluation: evaluation([result("a")]),
  });
  beforeEach(() => void n++);

  it.each([
    ["memory", async () => memoryDb()],
    ["indexeddb", async () => openDb(`t${Math.random()}`)],
  ])("%s: saves newest first, replaces by id, deletes and clears", async (_name, make) => {
    const db = await make();
    await db.putRun(run(1, "a"));
    await db.putRun(run(3, "c"));
    await db.putRun(run(2, "b"));
    expect((await db.runs()).map((r) => r.id)).toEqual(["c", "b", "a"]);
    await db.putRun({ ...run(9, "a") });
    expect((await db.runs()).map((r) => r.id)).toEqual(["a", "c", "b"]);
    await db.deleteRun("c");
    expect((await db.runs()).length).toBe(2);
    await db.clearRuns();
    expect(await db.runs()).toEqual([]);
    await db.putRubric({ id: "r1", at: 1, name: "One", rubric: run(1).request.rubric });
    await db.putRubric({ id: "r2", at: 2, name: "Two", rubric: run(1).request.rubric });
    expect((await db.rubrics()).map((r) => r.name)).toEqual(["Two", "One"]);
    await db.deleteRubric("r2");
    expect((await db.rubrics()).length).toBe(1);
  });
  it("keeps only the newest runs", async () => {
    const db = memoryDb();
    for (let i = 0; i < MAX_RUNS + 5; i++) await db.putRun(run(i + 1, `r${i}`));
    const all = await db.runs();
    expect(all.length).toBe(MAX_RUNS);
    expect(all.at(-1)?.id).toBe("r5");
  });
  it("is persistent with indexeddb and not in memory", async () => {
    expect(memoryDb().persistent).toBe(false);
    expect((await openDb(`p${Math.random()}`)).persistent).toBe(true);
  });
  it("falls back to memory when the browser blocks storage", async () => {
    const real = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      throw new Error("blocked");
    };
    try {
      expect((await openDb("x")).persistent).toBe(false);
    } finally {
      indexedDB.open = real;
    }
  });
  it("backs up and restores, merging by id", async () => {
    const a = memoryDb();
    await a.putRun(run(1, "a"));
    await a.putRubric({ id: "r", at: 1, name: "R", rubric: run(1).request.rubric });
    const text = JSON.stringify(await makeBackup(a));
    const b = memoryDb();
    await b.putRun({ ...run(5, "a") });
    expect(await restoreBackup(b, parseBackup(text))).toEqual({ runs: 1, rubrics: 1 });
    expect((await b.runs()).map((r) => r.at)).toEqual([1]);
    expect((await b.rubrics()).length).toBe(1);
  });
  it.each([
    ["nope", /not valid JSON/],
    ["{}", /not a Rubriq backup/],
    [JSON.stringify({ kind: "backup", runs: [{ id: 1 }], rubrics: [] }), /damaged/],
    [JSON.stringify({ kind: "backup", runs: [], rubrics: [{ id: "x" }] }), /damaged/],
  ])("rejects a bad backup %#", (text, msg) => {
    expect(() => parseBackup(text)).toThrow(msg);
  });
});
