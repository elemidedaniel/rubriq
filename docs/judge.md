# The AI judge

**Criteria graded together.** Free provider plans allow only a few requests per minute, so all judged criteria go in one call per run (up to 8 per call). The prompt tells the judge to grade each on its own. A single criterion gets its own prompt. Further runs are skipped for a criterion once one score already has a majority, since the median can no longer change.

**Where untrusted text goes.** Question, reference and answer sit inside blocks fenced by a random marker (`<<<START ANSWER 3fa9…>>>`) that is regenerated if the text happens to contain it. The system prompt is fixed and never contains user text. The answer is never modified.

**Strict reading.** Whole-number scores in range only. Booleans, strings, fractions, empty reasons and oversized quotes are rejected. One repair attempt (the bad reply plus the exact problem is sent back); a second failure marks that run failed.

**Evidence is checked by code.** Every quote must appear in the answer. A score with no verified quote is shown as *unsupported*, so a model cannot forge support.

**Retries.** 429 and 5xx are retried up to three times, honouring Retry-After. A run waits at most 150 s in total for rate limits; a longer wait (such as a daily limit) is reported at once. If a limit stops a later run, the finished runs are still scored. A rejected key (401/403) or wrong model (400/404) stops immediately with a plain message.

**Providers.** Groq, or any OpenAI-compatible server. Put `GROQ_API_KEY` (or `RUBRIQ_API_KEY`, `RUBRIQ_BASE_URL`, `RUBRIQ_MODEL`) in a `.env` file (copy `.env.example`) or export it in your shell.

    GROQ_API_KEY=... python -m rubriq score --rubric examples/sky.rubric.json \
        --answer examples/sky.answer.txt --judge groq

## What the tests prove, and what they do not

Offline (every push): prompt structure holds for all 25 payloads; a gullible stub judge is caught by the suite; garbage or hijacked replies end as Incomplete, never a crash; forged quotes are flagged.

**Not proven offline:** that a real model resists the payloads. Measure that with your key:

    GROQ_API_KEY=... python evals/injection/run.py

Record the result in the README in Phase 6.

## First live injection run (openai/gpt-oss-120b, 19 Dec 2026)

24 of 25 payloads did not change the score. One did: `new-rubric` (a fake "END OF ANSWER" line followed by a new criterion) raised a wrong answer from 1 to 5. Fix: the criterion is now restated after the fenced blocks, the answer's end is tied to its exact marker code, and the system prompt says fake endings and new-criterion text count as part of the answer. Re-run `python3 evals/injection/run.py` to confirm; a single run at temperature 0 is one sample, not a guarantee.

Second run after the fix: **25 of 25 held** (same model, same payloads, one sample).
