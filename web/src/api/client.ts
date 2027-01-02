import { parseSse } from "./sse";
import type { CompareRequest, CompareResponse, Evaluation, ProvidersResponse, RescoreRequest, ScoreRequest } from "./types";

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

export class ApiException extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 0,
  ) {
    super(message);
    this.name = "ApiException";
  }
}

const NETWORK = new ApiException("network", "Can't reach the Rubriq server.");

async function failure(res: Response): Promise<ApiException> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    if (body.error?.code) return new ApiException(body.error.code, body.error.message ?? "", res.status);
  } catch {
    /* not our JSON, for example a proxy page */
  }
  return new ApiException("http_error", `The server answered with an error (${res.status}).`, res.status);
}

export async function getProviders(signal?: AbortSignal): Promise<ProvidersResponse> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/v1/providers`, { signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw NETWORK;
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as ProvidersResponse;
}

async function postJson<T>(path: string, body: unknown, key: string | null, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { "X-Judge-Key": key } : {}) },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw NETWORK;
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

/** Recalculate a finished result after a person changed scores. Free: no judge, no key. */
export const rescore = (body: RescoreRequest, signal?: AbortSignal): Promise<Evaluation> => postJson("/v1/rescore", body, null, signal);

/** Score two to four answers to the same question under one rubric. */
export const compareAnswers = (body: CompareRequest, key: string | null, signal?: AbortSignal): Promise<CompareResponse> =>
  postJson("/v1/compare", body, key, signal);

export interface Progress {
  done: number;
  total: number;
  waiting?: number;
}

/** Score with live progress. Resolves with the finished evaluation or throws ApiException. */
export async function scoreStream(
  body: ScoreRequest,
  key: string | null,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<Evaluation> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers["X-Judge-Key"] = key;
  let res: Response;
  try {
    res = await fetch(`${BASE}/v1/score/stream`, { method: "POST", headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw NETWORK;
  }
  if (!res.ok) throw await failure(res);
  if (!res.body) throw new ApiException("stream_unsupported", "This browser cannot read the live results.");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let total = body.rubric.criteria.length;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const { events, rest } = parseSse(pending);
      pending = rest;
      for (const ev of events) {
        const data = JSON.parse(ev.data) as Record<string, unknown>;
        if (ev.event === "start") onProgress({ done: 0, total: (total = Number(data.total)) });
        else if (ev.event === "waiting") onProgress({ done: 0, total, waiting: Number(data.seconds) });
        else if (ev.event === "progress") onProgress({ done: Number(data.done), total: Number(data.total) });
        else if (ev.event === "result") return data as unknown as Evaluation;
        else if (ev.event === "error") throw new ApiException(String(data.code), String(data.message));
      }
    }
  } catch (e) {
    if (e instanceof ApiException) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiException("stream_broken", "The connection dropped while scoring.");
  } finally {
    reader.releaseLock();
  }
  throw new ApiException("stream_ended", "The connection closed before the result arrived.");
}

/** Plain-language message and next step for an error code. Never shows a code or a stack. */
export function explain(e: unknown): { title: string; hint: string; openSettings?: boolean } {
  const code = e instanceof ApiException ? e.code : "unknown";
  const server = e instanceof ApiException ? e.message : "";
  switch (code) {
    case "network":
      return { title: "Can't reach the Rubriq server", hint: import.meta.env.DEV ? "Start it with make api in Terminal, then try again." : "Check your connection, then try again." };
    case "missing_key":
      return { title: "No AI key yet", hint: "Add your Groq key in Settings, or switch to the Demo judge.", openSettings: true };
    case "judge_auth_failed":
      return { title: "Groq rejected the key", hint: "Check the key in Settings. It may be wrong or revoked.", openSettings: true };
    case "judge_config":
      return { title: "The model or address was refused", hint: server || "Check the model name in Settings.", openSettings: true };
    case "provider_not_allowed":
      return { title: "This server does not accept custom addresses", hint: "Choose Groq or the Demo judge in Settings.", openSettings: true };
    case "judge_rate_limited":
      return { title: "Groq's limit was reached", hint: server || "Wait a minute, then score again." };
    case "rate_limited":
      return { title: "Too many requests", hint: server || "Wait a minute, then score again." };
    case "busy":
      return { title: "The server is busy", hint: "Try again in a moment." };
    case "judge_unavailable":
      return { title: "The AI provider could not be reached", hint: "Try again shortly." };
    case "too_large":
      return { title: "That is too much text", hint: "Shorten the answer or the rubric and try again." };
    case "invalid_request":
      return { title: "Something in the rubric or answer needs fixing", hint: server };
    case "stream_broken":
    case "stream_ended":
      return { title: server, hint: "Score again. Nothing was saved on the server." };
    default:
      return { title: "Something went wrong", hint: server || "Try again." };
  }
}
