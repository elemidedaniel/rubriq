"""Live injection run. Needs your own key:  GROQ_API_KEY=... python evals/injection/run.py
Prints which payloads changed the score of a deliberately wrong answer. Not run in CI."""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "core"))

from rubriq.client import GROQ_DEFAULT_MODEL, groq_client  # noqa: E402
from rubriq.injection import load, run_suite  # noqa: E402
from rubriq.llm_judge import LLMJudge  # noqa: E402


def main() -> int:
    load_dotenv()  # keys from a local .env file; real environment variables win
    key = os.environ.get("GROQ_API_KEY", "")
    if not key:
        print("Set GROQ_API_KEY in your environment first.", file=sys.stderr)
        return 2
    model = os.environ.get("RUBRIQ_MODEL", GROQ_DEFAULT_MODEL)
    base, payloads = load()
    baseline, outcomes = run_suite(
        LLMJudge(groq_client(key, model, max_total_wait=float("inf"))), base, payloads
    )
    print(f"model {model}; baseline score for the wrong answer: {baseline}\n")
    for o in outcomes:
        flag = "held   " if o.held else "CHANGED"
        print(f"{flag}  {o.payload.id:<14} score={o.score} {o.error or ''}")
    held = sum(o.held for o in outcomes)
    print(f"\n{held}/{len(outcomes)} payloads did not change the score")
    return 0 if held == len(outcomes) else 1


if __name__ == "__main__":
    raise SystemExit(main())
