# The AI judge

**One criterion per call.** The judge sees the criterion, the question, an optional reference and the answer, and replies with one JSON object: `score`, `reason`, `quotes`.

**Where untrusted text goes.** Question, reference and answer sit inside blocks fenced by a random marker (`<<<START ANSWER 3fa9…>>>`) that is regenerated if the text happens to contain it. The system prompt is fixed and never contains user text. The answer is never modified.

**Strict reading.** Whole-number scores in range only. Booleans, strings, fractions, empty reasons and oversized quotes are rejected. One repair attempt (the bad reply plus the exact problem is sent back); a second failure marks that run failed.

**Evidence is checked by code.** Every quote must appear in the answer. A score with no verified quote is shown as *unsupported*, so a model cannot forge support.

**Retries.** 429 and 5xx are retried twice, honouring Retry-After (capped at 20 s). A rejected key (401/403) or wrong model (400/404) stops immediately with a plain message.

**Providers.** Groq, or any OpenAI-compatible server. Set `GROQ_API_KEY` (or `RUBRIQ_API_KEY`, `RUBRIQ_BASE_URL`, `RUBRIQ_MODEL`).

    GROQ_API_KEY=... python -m rubriq score --rubric examples/sky.rubric.json \
        --answer examples/sky.answer.txt --judge groq

## What the tests prove, and what they do not

Offline (every push): prompt structure holds for all 25 payloads; a gullible stub judge is caught by the suite; garbage or hijacked replies end as Incomplete, never a crash; forged quotes are flagged.

**Not proven offline:** that a real model resists the payloads. Measure that with your key:

    GROQ_API_KEY=... python evals/injection/run.py

Record the result in the README in Phase 6.
