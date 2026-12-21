import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiException, explain, getProviders, scoreStream } from "./client";
import { buildSegments } from "./highlight";
import { parseSse } from "./sse";
import type { ScoreRequest } from "./types";
import { evaluation, jsonResponse, PROVIDERS, result, sse, streamResponse } from "../test-utils";

const REQ: ScoreRequest = {
  rubric: { name: "t", description: "", criteria: [] },
  submission: { question: "", answer: "x", reference: "" },
  runs: 1,
  judge: { provider: "mock" },
};

afterEach(() => vi.unstubAllGlobals());

describe("parseSse", () => {
  it("returns whole events and keeps the unfinished rest", () => {
    const { events, rest } = parseSse('event: a\ndata: {"n":1}\n\nevent: b\ndata: {"n"');
    expect(events).toEqual([{ event: "a", data: '{"n":1}' }]);
    expect(rest).toBe('event: b\ndata: {"n"');
  });
  it("handles Windows line endings, comments, multi-line data and a missing event name", () => {
    const { events } = parseSse(": ping\r\n\r\ndata: one\r\ndata: two\r\n\r\n");
    expect(events).toEqual([{ event: "message", data: "one\ntwo" }]);
  });
  it("ignores blocks with no data", () => {
    expect(parseSse("event: x\n\n").events).toEqual([]);
  });
});

describe("buildSegments", () => {
  it("splits at span edges and merges neighbours that point at the same criteria", () => {
    const segs = buildSegments("abcdefghij", [
      { start: 2, end: 6, id: "a" },
      { start: 4, end: 8, id: "b" },
    ]);
    expect(segs.map((s) => [s.text, s.ids])).toEqual([
      ["ab", []],
      ["cd", ["a"]],
      ["ef", ["a", "b"]],
      ["gh", ["b"]],
      ["ij", []],
    ]);
  });
  it("ignores spans that are empty, backwards or outside the text", () => {
    const segs = buildSegments("hello", [
      { start: 3, end: 3, id: "a" },
      { start: 4, end: 2, id: "b" },
      { start: 2, end: 99, id: "c" },
      { start: -1, end: 2, id: "d" },
    ]);
    expect(segs).toEqual([{ text: "hello", ids: [] }]);
  });
  it("copes with no text and with identical spans", () => {
    expect(buildSegments("", [])).toEqual([]);
    expect(buildSegments("abc", [{ start: 0, end: 3, id: "a" }, { start: 0, end: 3, id: "a" }])).toEqual([{ text: "abc", ids: ["a"] }]);
  });
});

describe("getProviders", () => {
  it("returns the server's list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(PROVIDERS)));
    expect((await getProviders()).providers).toHaveLength(3);
  });
  it("says the server cannot be reached when fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(getProviders()).rejects.toMatchObject({ code: "network" });
  });
  it("turns an error reply into an ApiException", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: { code: "busy", message: "wait" } }, 503)));
    await expect(getProviders()).rejects.toMatchObject({ code: "busy", status: 503 });
  });
  it("passes an abort straight through", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("x", "AbortError")));
    await expect(getProviders()).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("scoreStream", () => {
  const ev = evaluation([result("a")]);

  it("reports progress then resolves with the result, even when chunks split an event", async () => {
    const body = sse([["start", { total: 2 }], ["progress", { done: 1, total: 2, criterion_id: "a" }], ["progress", { done: 2, total: 2, criterion_id: "b" }], ["result", ev]]);
    const fetchMock = vi.fn().mockResolvedValue(streamResponse(body, 7));
    vi.stubGlobal("fetch", fetchMock);
    const seen: number[] = [];
    const out = await scoreStream(REQ, "gsk_k", (p) => seen.push(p.done));
    expect(out.verdict).toBe("Good");
    expect(seen).toEqual([0, 1, 2]);
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["X-Judge-Key"]).toBe("gsk_k");
    expect(JSON.parse(init.body as string).judge.provider).toBe("mock");
  });

  it("sends no key header when there is none", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse(sse([["result", ev]])));
    vi.stubGlobal("fetch", fetchMock);
    await scoreStream(REQ, null, () => undefined);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).not.toHaveProperty("X-Judge-Key");
  });

  it("throws the server's error event", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(sse([["error", { code: "judge_auth_failed", message: "no" }]]))));
    await expect(scoreStream(REQ, "k", () => undefined)).rejects.toMatchObject({ code: "judge_auth_failed" });
  });

  it("throws for a normal error reply before streaming starts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: { code: "missing_key", message: "m" } }, 400)));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ code: "missing_key", status: 400 });
  });

  it("copes with a non-JSON error page", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502 })));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ code: "http_error", status: 502 });
  });

  it("reports a closed connection and a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(sse([["start", { total: 1 }]]))));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ code: "stream_ended" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ code: "network" });
  });

  it("reports a stream that breaks halfway, and passes aborts through", async () => {
    const broken = new Response(new ReadableStream({ pull: (c) => c.error(new Error("reset")) }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(broken));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ code: "stream_broken" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("x", "AbortError")));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reports a response with no body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, body: null }));
    await expect(scoreStream(REQ, null, () => undefined)).rejects.toMatchObject({ code: "stream_unsupported" });
  });
});

describe("explain", () => {
  it("gives a plain title and next step, never a code", () => {
    for (const code of ["network", "missing_key", "judge_auth_failed", "judge_config", "provider_not_allowed", "judge_rate_limited", "rate_limited", "busy", "judge_unavailable", "too_large", "invalid_request", "stream_broken", "stream_ended", "weird"]) {
      const e = explain(new ApiException(code, "server says so"));
      expect(e.title.length).toBeGreaterThan(5);
      expect(e.title).not.toContain(code === "weird" ? "xxxx" : "_");
    }
  });
  it("sends key problems to Settings and ordinary ones not", () => {
    expect(explain(new ApiException("missing_key", "")).openSettings).toBe(true);
    expect(explain(new ApiException("judge_auth_failed", "")).openSettings).toBe(true);
    expect(explain(new ApiException("busy", "")).openSettings).toBeUndefined();
  });
  it("copes with errors that are not ours", () => {
    expect(explain(new Error("boom")).title).toBe("Something went wrong");
  });
});
