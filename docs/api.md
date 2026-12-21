# API (Phase 3)

Stateless. Nothing is stored; the AI key travels with each request and is never logged, stored or returned (D2, D20).

| Method and path | What it does |
|---|---|
| `GET /health` | `{status, version}` |
| `GET /v1/providers` | Judges on offer, default models, limits |
| `POST /v1/score` | Score one answer. Returns an `Evaluation` |
| `POST /v1/score/stream` | Same, as Server-Sent Events: `start`, `progress`, `result` or `error` |
| `POST /v1/compare` | Score 2 to 4 answers to the same question, then rank them |

**Request (score):** `{rubric, submission:{question?, answer, reference?}, runs: 1-5, judge:{provider, model?, base_url?}}`. Header `X-Judge-Key` carries the key (not needed for `mock`).
**Request (compare):** `{rubric, question?, reference?, answers:[{label, answer}] (2 to 4, unique labels), runs, judge}`.

**Providers:** `groq`, `mock` (demo only, says so), and `openai-compatible`. The last one makes the server call any address the caller names, so it is **off unless `RUBRIQ_ALLOW_CUSTOM_URLS=1`** (use it on your own machine, not on a public host).

**Errors** always look like `{"error": {"code", "message", "request_id"}}` and never repeat the request text.

| Status | Code | Meaning |
|---|---|---|
| 400 | `missing_key`, `judge_config`, `provider_not_allowed` | Fix the request |
| 401 | `judge_auth_failed` | The AI provider rejected the key |
| 411 / 413 | `length_required`, `too_large` | Body must declare its size; max 512 KB |
| 422 | `invalid_request` | Fields listed by path, no values echoed |
| 429 | `rate_limited`, `judge_rate_limited` | Our per-client limit, or the provider's |
| 502 | `judge_unavailable` | The AI provider is down or unreadable |
| 503 | `busy` | Too many runs at once; retry shortly |
| 500 | `internal_error` | A bug; nothing leaked |

**Per request:** at most 300 judge calls (criteria judged x runs x answers), checked before any call is made (422 otherwise).

**Running on your own computer with a `.env` file:** copy `.env.example` to `.env`, put your Groq key in `GROQ_API_KEY=` and set `RUBRIQ_USE_SERVER_KEY=1`. `make api` reads the file, and the server then uses that key when a request sends none (a key sent in the header still wins). The key is never returned or logged. **Leave this off on a public site**, because anyone could then spend your key.

**Limits (env):** `RUBRIQ_RATE_LIMIT_PER_MIN` (30, 0 = off), `RUBRIQ_MAX_BODY_KB` (512), `RUBRIQ_MAX_CONCURRENT` (4), `RUBRIQ_CORS_ORIGINS` (default `http://localhost:5173`), `RUBRIQ_TRUST_PROXY` (1 to read `X-Forwarded-For`). The rate limiter lives in memory, so it is per process.

**Streaming:** closing the connection stops criteria that have not started (checked on a real server: after a hang-up, no further upstream calls start and the run slot is handed back). A call already in flight finishes.
**Compare ranking:** by unrounded overall. Equal scores share a rank (tie, no winner). Incomplete results are listed but not ranked.

## POST /v1/rescore

Recalculates a finished result. No judge, no key, nothing stored. Use it after a person changes scores (overrides), so the maths stays in one place.

Request: `{ "rubric": {...}, "results": [CriterionResult, ...], "meta": {...} }` (`meta` is optional and is passed back unchanged).
Response: an `Evaluation`. Results must match the rubric one to one and each effective score must be valid for its kind, or the answer is `422 invalid_request`.

`Evaluation.agreement` is `{ "reviewed": n, "agreed": n, "share": 0..1 | null }`. See "Human override" in [scoring.md](scoring.md).
