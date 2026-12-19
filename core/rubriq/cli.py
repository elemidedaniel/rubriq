"""Command line: score an answer against a rubric file."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from pydantic import ValidationError

from .errors import RubriqError
from .evaluate import MAX_RUNS, evaluate
from .judge import Judge, MockJudge
from .models import CriterionResult, Evaluation, Rubric, Submission

MARK = {"pass": "PASS", "fail": "FAIL", "na": " N/A"}


def _read(path: str) -> str:
    return sys.stdin.read() if path == "-" else Path(path).read_text(encoding="utf-8")


def _outcome(rubric: Rubric, r: CriterionResult) -> str:
    c = next(c for c in rubric.criteria if c.id == r.criterion_id)
    s = r.effective_score
    if s is None:
        return MARK["na"]
    good = s == 1 if c.kind.value != "scale" else s >= 3
    return MARK["pass" if good else "fail"]


def render(rubric: Rubric, ev: Evaluation, judge_name: str) -> str:
    lines = [f"Rubric: {rubric.name}   Judge: {judge_name}", ""]
    if ev.overall_display is None:
        lines.append("Overall: not scored (every criterion was not applicable)")
    else:
        lines.append(f"Overall: {ev.overall_display:.1f} / 100   {ev.verdict.value}")
    if ev.capped or ev.cap_causes:
        lines.append(
            f"A critical criterion failed ({', '.join(ev.cap_causes)}), so the verdict is Fail"
            + (" and the score was capped at 40." if ev.capped else ".")
        )
    if ev.low_confidence:
        lines.append("Low confidence: run it again or review the uncertain criteria.")
    lines.append("")
    for i, r in enumerate(ev.results, 1):
        c = rubric.criteria[i - 1]
        tags = [
            t
            for t, on in (
                ("critical", c.critical),
                ("uncertain", r.uncertain),
                ("unsupported", not r.supported),
            )
            if on
        ]
        score = "n/a" if r.effective_score is None else str(r.effective_score)
        lines.append(
            f"{i:>2}. {c.title}  [{_outcome(rubric, r)}] score {score}  weight {c.weight}"
            + (f"  ({', '.join(tags)})" if tags else "")
        )
        lines.append(f"      {r.reason}")
        for e in r.evidence:
            lines.append(f"      {'found' if e.verified else 'NOT FOUND'}: “{e.quote}”")
    return "\n".join(lines)


def main(argv: list[str] | None = None, judge: Judge | None = None) -> int:
    p = argparse.ArgumentParser(prog="rubriq", description="Score an AI answer against a rubric.")
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("score", help="score an answer")
    s.add_argument("--rubric", required=True, help="rubric JSON file")
    s.add_argument("--answer", required=True, help="answer text file, or - for standard input")
    s.add_argument("--question", help="question text file (optional)")
    s.add_argument("--runs", type=int, default=3, help=f"judge runs per criterion, 1 to {MAX_RUNS}")
    s.add_argument("--json", action="store_true", help="print the full result as JSON")
    args = p.parse_args(argv)

    try:
        rubric = Rubric.model_validate_json(_read(args.rubric))
        submission = Submission(
            answer=_read(args.answer), question=_read(args.question) if args.question else ""
        )
        judge = judge or MockJudge()
        ev = evaluate(rubric, submission, judge, args.runs)
    except (OSError, ValidationError, RubriqError) as e:
        print(f"rubriq: {e}", file=sys.stderr)
        return 2
    print(ev.model_dump_json(indent=2) if args.json else render(rubric, ev, judge.name))
    return 0
