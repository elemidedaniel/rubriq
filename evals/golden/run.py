"""Live golden-set run. Needs your own key:  GROQ_API_KEY=... python evals/golden/run.py
Scores every case in evals/golden/cases.json with the real judge and prints how closely it agrees
with the person's labels. Not run in CI (it spends tokens).

    python evals/golden/run.py                 # Groq, 3 runs per criterion
    python evals/golden/run.py --runs 1        # cheaper
    python evals/golden/run.py --json out.json # also save the full result
    python evals/golden/run.py --judge mock    # dry run of the harness, numbers mean nothing
Exit code 0 when every bar is met, 1 when one is missed, 2 when it could not run."""

import argparse
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "core"))

from rubriq import golden  # noqa: E402
from rubriq.client import GROQ_DEFAULT_MODEL, groq_client  # noqa: E402
from rubriq.errors import RubriqError  # noqa: E402
from rubriq.judge import Judge, MockJudge  # noqa: E402
from rubriq.llm_judge import LLMJudge  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--judge", choices=["groq", "mock"], default="groq")
    ap.add_argument("--cases", type=Path, default=golden.CASES)
    ap.add_argument("--json", type=Path, help="also write the full result here")
    args = ap.parse_args(argv)
    load_dotenv()  # keys from a local .env file; real environment variables win
    judge: Judge
    if args.judge == "mock":
        judge = MockJudge()
    else:
        key = os.environ.get("GROQ_API_KEY", "")
        if not key:
            print("Set GROQ_API_KEY in your environment (or .env) first.", file=sys.stderr)
            return 2
        judge = LLMJudge(
            groq_client(
                key,
                os.environ.get("RUBRIQ_MODEL", GROQ_DEFAULT_MODEL),
                max_total_wait=float("inf"),
            ),
            name="groq",
        )
    try:
        cases = golden.load(args.cases)
        report = golden.run(
            cases, judge, args.runs, lambda i, n, c: print(f"  {i}/{n} {c}", file=sys.stderr)
        )
    except RubriqError as e:
        print(f"Could not run: {e}", file=sys.stderr)
        return 2
    metrics = golden.measure(report)
    misses = golden.check(metrics)
    print(golden.render(report, metrics, misses))
    if args.json:
        args.json.write_text(golden.to_json(report, metrics, misses), encoding="utf-8")
    return 1 if misses else 0


if __name__ == "__main__":
    raise SystemExit(main())
