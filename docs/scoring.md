# Scoring specification (v1)

This is the contract for the scoring engine. The tests in `tests/` are written from it, and the Phase 1 engine must reproduce every example below exactly. If the code and this file disagree, this file is right until it is changed on purpose (and the change goes in `decisions.md`).

## Terms

- **Rubric:** a named list of criteria, plus verdict thresholds.
- **Criterion:** one thing to check. It has a title, a description, a type, a weight, and a `critical` flag.
- **Result:** the outcome for one criterion on one answer: a score, a short reason, evidence, and where the score came from (AI, code, or a human).

## Criterion types

| Type | Who scores it | Raw result | Normalised (0 to 1) |
|---|---|---|---|
| `binary` (Yes/No) | AI judge | 0 or 1 | the same |
| `scale` (1 to 5) | AI judge | 1, 2, 3, 4 or 5 | (score minus 1) / 4 |
| `rule` | Code only, never AI | 0 or 1 | the same |
| any type, not applicable | AI judge or human | none | left out of the maths |

**Weights** are whole numbers from 1 to 10. **Critical** criteria can be of any type; a critical criterion "fails" when its normalised result is 0. A critical criterion marked not applicable is ignored completely: it neither counts in the maths nor can it trigger the cap (see example E10).

**Rule kinds in v1:** word count within a range, must include terms, must not include terms, matches a pattern, valid JSON.

## Overall score

1. Drop every criterion whose result is "not applicable".
2. If none are left, the answer is **Not scored** (no number).
3. Otherwise, raw = 100 x (sum of weight x normalised result) / (sum of weights).
4. If any critical criterion failed: overall = the smaller of raw and 40, and the verdict is **Fail**. The report says which criterion caused it, and whether the cap lowered the number.
5. Otherwise overall = raw.

**Rounding:** the verdict is decided on the unrounded number. For display, round half up to one decimal place (83.333 shows as 83.3).

## Verdicts

| Overall | Verdict |
|---|---|
| 85 or more | Excellent |
| 70 to under 85 | Good |
| 50 to under 70 | Needs work |
| under 50 | Fail |

A rubric can change these three thresholds. The 40 cap for critical failures is fixed in v1.

## Evidence rules (for AI-scored criteria)

- Each AI result should include one or more **quotes** copied from the answer.
- The code searches for each quote in the answer (ignoring differences in whitespace and capitalisation only). A quote that is found gets exact start and end positions and is marked **verified**.
- A quote that is not found is marked **unverified** and is shown in a warning style. It never counts as evidence.
- A result with no verified quote is marked **unsupported**. It still gets a score, but the screen says plainly that the score has no checked evidence. A score of 0 (the answer lacks the thing) and not applicable need no quote, because an absence cannot be quoted.
- Unsupported scores still count in the total. The headline, comparison and shared report name or count the ones nobody has reviewed.
- A reason is two sentences at most.

## Consistency (repeated runs)

- The judge scores each criterion 3 times by default (adjustable from 1 to 5).
- The reported score is the **median** of the runs.
- A `scale` criterion is **uncertain** when its highest and lowest runs differ by 2 or more points. A `binary` criterion is uncertain when the runs are not unanimous.
- Rule criteria run once, because code gives the same answer every time.
- **Low confidence flag:** if the uncertain criteria make up 30 percent or more of the total weight of the criteria that were scored, the overall result is shown with a "Low confidence" label and the message "Run it again or review the uncertain criteria." The number itself is not changed. (A score range is deferred to v1.1; see the backlog.)

## Human override

- A person can replace any score and add a note. The original AI score is kept.
- The override replaces the AI score in the overall calculation.
- **Agreement:** for the criteria a person reviewed, the share where the person kept the AI score. For a scale criterion a score within 1 point counts as agreement; for others it must match exactly. The screen shows this figure and how many criteria it is based on.

## Phase 1 clarifications (decided while building the engine)

- **Quotes shorter than 4 characters never count as evidence** (a one-letter quote would match almost anything). Rule results are exempt, because code finds those terms exactly.
- **Median of runs:** with an even number of runs, the lower middle value is used (runs 2, 3, 4, 5 give 3).
- **Not applicable from the judge:** a criterion is not applicable only if more than half the runs said so. If some runs scored and some said not applicable, the median of the scoring runs is used and the criterion is marked uncertain.
- **What counts as a word:** a run of letters or digits, which may contain inner apostrophes and hyphens ("don't" and "10-year-old" are one word each). Dashes alone are not words.
- **Terms rules** ignore case and whitespace differences. "All of" needs every term, "any of" needs one.
- **Pattern rules** use a regular expression with a 1 second time limit. If the limit is hit the rule counts as not matching and says so.
- **JSON rule:** the whole answer, trimmed, must be valid JSON. Text around it fails.
- **Reasons** are cut to two sentences and 400 characters.
- Rubric weights are 1 to 10, so exact-boundary examples use several criteria (see E7).

## When the judge fails (Phase 2)

- A judge run is **failed** when the model's reply cannot be read as the required JSON, even after one repair attempt. A failed run is not a score and not "not applicable".
- A criterion with some failed runs is scored from the readable runs and marked **uncertain**. It needs more than half of its runs to be readable; otherwise it is **unscored** and carries an error message.
- If any criterion is unscored, the verdict is **Incomplete**. The overall number is still calculated from the criteria that were scored and is labelled partial. A **failed critical criterion still forces Fail**, because that outcome does not depend on the missing criteria.
- Problems with the provider itself (rejected key, rate limit, service down, wrong model name) stop the run with a clear message. They are never turned into scores.
- Not applicable and unscored are different: not applicable means the judge decided the criterion does not apply; unscored means we do not know.

## Worked examples

The same numbers are in `tests/fixtures/scoring_examples.json`, and `tests/test_scoring_spec_examples.py` checks them.

**E1. Four yes/no checks, three pass.** Equal weights. Raw = 100 x 3 / 4 = **75.0**. Verdict: **Good**.

**E2. Two 1-to-5 scales with different weights.** Scores 5 and 3, weights 2 and 1. Normalised 1.0 and 0.5. Raw = 100 x (2 x 1.0 + 1 x 0.5) / 3 = **83.3**. Verdict: **Good** (just under 85).

**E3. A not-applicable criterion.** A passes (weight 2), B scores 2 on a scale (normalised 0.25, weight 1), C is not applicable (weight 3, ignored). Raw = 100 x (2 x 1 + 1 x 0.25) / 3 = **75.0**. Verdict: **Good**. Without the rule, the weight 3 would have dragged the score down.

**E4. A critical criterion fails.** A is critical and fails. B scores 5 (weight 3). Raw = 100 x (0 + 3 x 1) / 4 = 75, but a critical criterion failed, so overall = min(75, 40) = **40.0**, verdict **Fail**, and the report says the cap lowered the score.

**E5. Rule checks mixed with a scale.** Word count passes (weight 1), must-include fails (weight 1), clarity scores 4 (normalised 0.75, weight 2). Raw = 100 x (1 + 0 + 1.5) / 4 = **62.5**. Verdict: **Needs work**.

**E6. Everything not applicable.** Nothing to score. Result: **Not scored**, no number.

**E7. Exactly 85.** A passes (weight 10), B passes (weight 7), C fails (weight 3). Raw = 100 x 17 / 20 = **85.0**. Verdict: **Excellent**, because the threshold is "85 or more".

**E8. The cap only lowers.** A is critical and fails, B scores 2 (0.25), equal weights. Raw = 100 x 0.25 / 2 = **12.5**. Overall stays **12.5** (already below 40). Verdict: **Fail**. The cap did not change the number, so the report does not claim it did.

**E9. A critical criterion that passes.** A is critical and passes, B scores 1 (0.0), equal weights. Raw = **50.0**. Verdict: **Needs work**. Critical only matters when it fails.

**E10. A critical criterion that is not applicable.** A is critical and not applicable, B passes (weight 2), C scores 3 (normalised 0.5, weight 2). A is ignored entirely, so there is no cap. Raw = 100 x (2 x 1 + 2 x 0.5) / 4 = **75.0**. Verdict: **Good**.

**E11. Low confidence.** Three criteria are scored, weights 2, 1 and 1. The weight 1 criterion on a scale gets runs 2, 4, 5 (high minus low is 3, so it is uncertain; the median 4 is used). Uncertain weight is 1 of 4, which is 25 percent, below 30 percent, so no label. If the weight 2 criterion were also uncertain, the share would be 3 of 4 (75 percent) and the label appears. The number does not change either way.

**E12. One criterion could not be scored.** A passes (weight 2), B scores 5 on a scale (weight 1), C is unscored because the judge's replies were unreadable (weight 2). Overall is calculated from A and B only: 100 x (2 x 1 + 1 x 1) / 3 = **100.0**, labelled partial. Verdict: **Incomplete**, not Excellent.

**E13. Unscored plus a failed critical criterion.** A is critical and fails, B is unscored. Verdict: **Fail**. The missing criterion cannot change a critical failure.

**E14. Everything unscored.** Overall: none. Verdict: **Incomplete** (not "Not scored", which is reserved for "every criterion is not applicable").

## Decisions on earlier open questions

- **Critical and not applicable:** ignored. A critical rule that does not apply to this answer (for example "must cite sources" when the question needs none) must not cap the score. Recorded as D11.
- **Uncertainty:** v1 shows a "Low confidence" label when uncertain criteria carry 30 percent or more of the weight. A score range is not in v1. Recorded as D12.
