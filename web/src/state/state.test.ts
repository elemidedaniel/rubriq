import { beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_RUBRIC } from "../example";
import { addCriterion, emptyDraft, fromRubric, LIMITS, moveCriterion, removeCriterion, slugify, splitTerms, updateCriterion, validate } from "./rubric";
import { defaultSettings, emptyWork, loadKey, loadSettings, loadWork, saveKey, saveSettings, saveWork } from "./storage";

const filled = () => {
  const d = emptyDraft();
  d.name = "R";
  d.criteria[0]!.title = "Clear";
  return d;
};

describe("editing the rubric", () => {
  it("adds, updates, moves and removes criteria", () => {
    let d = filled();
    d = addCriterion(d, "scale");
    expect(d.criteria).toHaveLength(2);
    const [a, b] = d.criteria;
    d = moveCriterion(d, b!.key, -1);
    expect(d.criteria.map((c) => c.key)).toEqual([b!.key, a!.key]);
    expect(moveCriterion(d, b!.key, -1)).toBe(d); // already first
    expect(moveCriterion(d, a!.key, 1)).toBe(d); // already last
    expect(moveCriterion(d, "nope", 1)).toBe(d);
    d = updateCriterion(d, a!.key, { weight: 7 });
    expect(d.criteria.find((c) => c.key === a!.key)!.weight).toBe(7);
    d = removeCriterion(d, b!.key);
    expect(d.criteria).toHaveLength(1);
  });
  it("stops adding at the limit", () => {
    let d = filled();
    for (let i = 0; i < LIMITS.criteria + 5; i++) d = addCriterion(d);
    expect(d.criteria).toHaveLength(LIMITS.criteria);
  });
  it("makes ids from titles and keeps them unique", () => {
    expect(slugify("  Under 120 words! ")).toBe("under_120_words");
    expect(slugify("???")).toBe("criterion");
    const d = filled();
    d.criteria = [0, 1, 2].map(() => ({ ...d.criteria[0]!, key: Math.random().toString() }));
    const ids = validate(d).rubric!.criteria.map((c) => c.id);
    expect(ids).toEqual(["clear", "clear_2", "clear_3"]);
  });
  it("splits words on lines and commas", () => {
    expect(splitTerms("a, b\n\n c ,")).toEqual(["a", "b", "c"]);
  });
});

describe("validate", () => {
  it("accepts a good rubric and clamps weights", () => {
    const d = filled();
    d.criteria[0]!.weight = 99;
    const { rubric, problems } = validate(d);
    expect(problems.rubric).toEqual([]);
    expect(rubric!.criteria[0]).toMatchObject({ id: "clear", weight: 10, kind: "binary", rule: null, anchors: null });
  });
  it("asks for a name, a title and at least one criterion", () => {
    const d = emptyDraft();
    const { rubric, problems } = validate(d);
    expect(rubric).toBeNull();
    expect(problems.rubric.join()).toMatch(/name/i);
    expect(Object.values(problems.byKey)[0]!.join()).toMatch(/title/i);
    expect(validate({ ...filled(), criteria: [] }).problems.rubric.join()).toMatch(/at least one criterion/i);
  });
  it("enforces length limits", () => {
    const d = filled();
    d.name = "x".repeat(LIMITS.name + 1);
    d.criteria[0]!.title = "t".repeat(LIMITS.title + 1);
    d.criteria[0]!.description = "d".repeat(LIMITS.description + 1);
    const p = validate(d).problems;
    expect(p.rubric.join()).toMatch(/name must be/);
    expect(p.byKey[d.criteria[0]!.key]!.length).toBe(2);
    const many = filled();
    many.criteria = Array.from({ length: LIMITS.criteria + 1 }, (_, i) => ({ ...many.criteria[0]!, key: `k${i}` }));
    expect(validate(many).problems.rubric.join()).toMatch(/at most 30/);
  });
  it("keeps scale anchors that are filled in and drops the rest", () => {
    const d = filled();
    d.criteria[0]!.kind = "scale";
    d.criteria[0]!.anchors["1"] = "Wrong";
    d.criteria[0]!.anchors["5"] = "  ";
    expect(validate(d).rubric!.criteria[0]!.anchors).toEqual({ "1": "Wrong" });
    d.criteria[0]!.kind = "binary";
    expect(validate(d).rubric!.criteria[0]!.anchors).toBeNull();
  });

  const withRule = (rule: Partial<ReturnType<typeof filled>["criteria"][0]["rule"]>) => {
    const d = filled();
    d.criteria[0]!.kind = "rule";
    d.criteria[0]!.rule = { ...d.criteria[0]!.rule, ...rule };
    return validate(d);
  };
  it("checks word-count rules", () => {
    expect(withRule({ type: "word_count", maxWords: "120" }).rubric!.criteria[0]!.rule).toEqual({ type: "word_count", min_words: 0, max_words: 120 });
    expect(withRule({ type: "word_count", minWords: "5", maxWords: "9" }).rubric).not.toBeNull();
    for (const bad of [{ minWords: "", maxWords: "" }, { minWords: "-1" }, { minWords: "x", maxWords: "5" }, { maxWords: "0" }, { maxWords: "2.5" }, { minWords: "10", maxWords: "5" }]) {
      expect(withRule({ type: "word_count", ...bad }).rubric, JSON.stringify(bad)).toBeNull();
    }
  });
  it("checks include, exclude, pattern and json rules", () => {
    expect(withRule({ type: "includes", terms: "a\nb", mode: "any" }).rubric!.criteria[0]!.rule).toEqual({ type: "includes", terms: ["a", "b"], mode: "any" });
    expect(withRule({ type: "excludes", terms: "bad" }).rubric!.criteria[0]!.rule).toEqual({ type: "excludes", terms: ["bad"] });
    expect(withRule({ type: "includes", terms: "" }).rubric).toBeNull();
    expect(withRule({ type: "excludes", terms: "x".repeat(101) }).rubric).toBeNull();
    expect(withRule({ type: "includes", terms: Array.from({ length: 51 }, (_, i) => `t${i}`).join("\n") }).rubric).toBeNull();
    expect(withRule({ type: "pattern", pattern: "\\d+", mustMatch: false }).rubric!.criteria[0]!.rule).toEqual({ type: "pattern", pattern: "\\d+", must_match: false });
    expect(withRule({ type: "pattern", pattern: "  " }).rubric).toBeNull();
    expect(withRule({ type: "pattern", pattern: "x".repeat(201) }).rubric).toBeNull();
    expect(withRule({ type: "json" }).rubric!.criteria[0]!.rule).toEqual({ type: "json" });
  });
  it("round-trips the example rubric", () => {
    const back = validate(fromRubric(EXAMPLE_RUBRIC)).rubric!;
    expect(back.criteria.map((c) => c.title)).toEqual(EXAMPLE_RUBRIC.criteria.map((c) => c.title));
    expect(back.criteria.map((c) => [c.kind, c.weight, c.critical])).toEqual(EXAMPLE_RUBRIC.criteria.map((c) => [c.kind, c.weight, c.critical]));
    expect(back.criteria.map((c) => c.rule)).toEqual(EXAMPLE_RUBRIC.criteria.map((c) => c.rule));
    expect(back.name).toBe(EXAMPLE_RUBRIC.name);
  });
  it("round-trips every kind of rule", () => {
    const rules = [
      { type: "excludes" as const, terms: ["x"] },
      { type: "pattern" as const, pattern: "a+", must_match: false },
      { type: "json" as const },
      { type: "word_count" as const, min_words: 3, max_words: null },
    ];
    const r = { name: "n", description: "", criteria: rules.map((rule, i) => ({ id: `c${i}`, title: `T${i}`, description: "", kind: "rule" as const, weight: 1, critical: false, anchors: null, rule })) };
    expect(validate(fromRubric(r)).rubric!.criteria.map((c) => c.rule)).toEqual(rules);
  });
});

describe("storage", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  it("saves and loads the work in progress", () => {
    const w = { ...emptyWork(), answer: "hello", runs: 5 };
    saveWork(w);
    expect(loadWork()).toMatchObject({ answer: "hello", runs: 5 });
  });
  it("falls back to an empty workspace for missing or damaged data", () => {
    expect(loadWork().rubric.criteria).toHaveLength(1);
    localStorage.setItem("rubriq-work", "{not json");
    expect(loadWork().answer).toBe("");
    localStorage.setItem("rubriq-work", JSON.stringify({ rubric: { criteria: [] } }));
    expect(loadWork().rubric.criteria).toHaveLength(1);
    localStorage.setItem("rubriq-work", JSON.stringify({ rubric: emptyDraft(), answer: 5, question: 1, reference: null, runs: 4 }));
    expect(loadWork()).toMatchObject({ answer: "", question: "", reference: "", runs: 3 });
  });
  it("saves and loads settings with safe defaults", () => {
    expect(loadSettings()).toEqual(defaultSettings());
    saveSettings({ provider: "mock", model: "m", baseUrl: "u", remember: true });
    expect(loadSettings()).toEqual({ provider: "mock", model: "m", baseUrl: "u", remember: true });
    localStorage.setItem("rubriq-settings", JSON.stringify({ provider: "other", model: 3 }));
    expect(loadSettings()).toMatchObject({ provider: "groq", model: "" });
    localStorage.setItem("rubriq-settings", "oops");
    expect(loadSettings()).toEqual(defaultSettings());
  });
  it("keeps the key in this tab only unless asked to remember it", () => {
    saveKey("gsk_a", false);
    expect(sessionStorage.getItem("rubriq-key")).toBe("gsk_a");
    expect(localStorage.getItem("rubriq-key")).toBeNull();
    saveKey("gsk_b", true);
    expect(sessionStorage.getItem("rubriq-key")).toBeNull();
    expect(localStorage.getItem("rubriq-key")).toBe("gsk_b");
    expect(loadKey()).toBe("gsk_b");
    saveKey("", true);
    expect(loadKey()).toBe("");
  });
  it("never throws when storage is blocked", () => {
    const blocked = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => { throw new Error("no"); } };
    const real = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", { value: blocked, configurable: true });
    try {
      expect(() => saveWork(emptyWork())).not.toThrow();
      expect(loadWork().answer).toBe("");
      expect(() => saveSettings(defaultSettings())).not.toThrow();
      expect(loadSettings()).toEqual(defaultSettings());
    } finally {
      Object.defineProperty(window, "localStorage", real);
    }
  });
});
