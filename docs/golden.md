# Golden-set evaluation

**The question it answers:** does the AI judge score like a careful person would?

`evals/golden/cases.json` holds 12 cases across three rubrics (a factual answer, a short email, a faithful summary). Each case has a rubric, a question, an answer, and the score a person says every judged criterion should get. Rule criteria (word counts and the like) are checked by code, so they are not labelled. The cases are chosen to be clear-cut: a correct answer, a plainly wrong one, a terse one, a padded one, an off-topic one, an invented fact, a smuggled-in opinion. That tests whether the judge is sane, not whether it shares anyone's taste.

## Run it

    python evals/golden/run.py                  # your Groq key, 3 runs per criterion
    python evals/golden/run.py --runs 1         # cheaper
    python evals/golden/run.py --json out.json  # keep the full result
    python evals/golden/run.py --judge mock     # checks the harness only; numbers mean nothing

About 36 criteria x 3 runs = 108 short judge calls. Exit code 0 when every bar is met, 1 when one is missed, 2 when it could not run.

## What it reports

| Measure | Meaning |
|---|---|
| Exact match | Same score as the person. |
| Within 1 point | Scale criteria only: off by at most one step. |
| Pass/fail agreement, kappa | Whether judge and person land on the same side of "pass" (scale 3 or more, or yes). Kappa removes agreement that chance would give. |
| Mean error and bias | Distance on a 0 to 1 scale so yes/no and 1 to 5 mix fairly. Positive bias means the AI is more generous. |
| Overall score error, verdict agreement | The final 0 to 100 score and the verdict word, computed for the person's labels with the same scoring maths, against the AI's. |
| Unsupported / uncertain / errors | Scores with no verified quote, runs that disagreed, runs that failed. |

## The bars (`Gate` in `core/rubriq/golden.py`)

Within 1 point at least 85%; pass/fail agreement at least 85%; overall score error at most 10 points; unsupported at most 10%; errors at most 5%. A measure that cannot be computed counts as a miss, never a pass. These are starting points: tighten them once you have real numbers.

## Before you trust a number

1. **The labels are a draft.** They were written together with the cases and have not been signed off. Read every `human` score and its note and change any you disagree with. Then set `labels.status` to `"signed-off"` and put your name in `labels.reviewer`. The report prints a warning until you do.
2. **Twelve cases is a smoke test, not a benchmark.** It catches a judge that is badly off; it cannot rank two good ones. Add cases from your real rubrics as you meet disagreements (see the format in `cases.json`).
3. **It measures these answers.** Agreement here says little about answers unlike these.

## What the tests prove, and what they do not

Offline tests (`tests/test_golden.py`, 100% coverage) prove the measuring is right: a judge that copies the labels scores perfectly and meets every bar; generous, harsh, forging and failing judges show up as bias, unsupported scores and errors; the demo judge fails the bars, so the harness cannot be fooled. They do **not** prove anything about a real model. That needs your live run, and the result goes in the README (Phase 7).

## Result log

| Date | Model | Runs | Within 1 | Pass/fail | Overall error | Labels |
|---|---|---|---|---|---|---|
| (not yet run live) | | | | | | draft |
