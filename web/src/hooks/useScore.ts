import { useCallback, useEffect, useRef, useState } from "react";
import { scoreStream } from "../api/client";
import type { Evaluation, ScoreRequest } from "../api/types";
import type { RunState } from "../components/ResultsView";

export interface LastRun {
  request: ScoreRequest;
  evaluation: Evaluation;
}

/** One scoring run at a time. Starting a new run, or leaving the page, cancels the old one. */
export function useScore() {
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [last, setLast] = useState<LastRun | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => () => ctrl.current?.abort(), []);

  const start = useCallback(async (request: ScoreRequest, key: string | null): Promise<boolean> => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setRun({ status: "running", done: 0, total: request.rubric.criteria.length });
    try {
      const evaluation = await scoreStream(request, key, (p) => setRun({ status: "running", done: p.done, total: p.total }), c.signal);
      if (c.signal.aborted) return false;
      setLast({ request, evaluation });
      setRun({ status: "done" });
      return true;
    } catch (error) {
      if (c.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return false;
      setRun({ status: "error", error });
      return false;
    }
  }, []);

  const cancel = useCallback(() => {
    ctrl.current?.abort();
    setRun(last ? { status: "done" } : { status: "idle" });
  }, [last]);

  return { run, last, start, cancel };
}
