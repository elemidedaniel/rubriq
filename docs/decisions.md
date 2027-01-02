# Decision log

One short entry per real decision. Newest at the bottom. Format: what, why, what we gave up.

**D1. Name: Rubriq** (18 Dec 2026). Chosen by the owner. Package `rubriq`, API `rubriq_api`.

**D2. Stateless server.** The API stores nothing: each request carries the rubric, the answer and the key. Why: simplest to host for free, nothing to leak, no privacy policy burden. Gave up: server-side history and sharing (backlog).

**D3. Rubrics and history live in the browser (IndexedDB).** Why: private by default, works with a stateless server. Gave up: syncing across devices. Export and import cover moving data.

**D4. Evidence must be quoted and verified by code.** Why: AI judges invent support; a checked quote lets a person trust or reject a score in seconds. Gave up: some convenience when the judge paraphrases.

**D5. Rule criteria are scored by code, never AI.** Why: word counts and patterns have exact answers; AI adds cost and error.

**D6. Python for the engine and API, React and TypeScript for the screen.** Why: Python is the owner's strongest language and fits the evaluation work; TypeScript is a skill gap worth closing and is asked for in a quarter of AI engineer job posts.

**D7. Two Python packages, no installable package yet.** `core/rubriq` and `api/rubriq_api` are found through the test path (`pythonpath` in `pyproject.toml`), and dependencies come from `requirements*.txt`. Packaging and Docker come in Phase 7. Why: avoid packaging work before there is something to package.

**D8. Tokens first, one source.** All colours, fonts and shapes are in `tokens.css`, with a contrast test. Why: a fine UI comes from consistent decisions made once.

**D9. Fonts are bundled** (`@fontsource`), not loaded from Google. Why: privacy, speed, works offline.

**D10. Commits and tags stay local until the owner pushes.** A tag at the end of every phase marks a known good state.

**D11. A critical criterion marked not applicable is ignored** (18 Dec 2026). Why: a rule that does not apply to this answer should not be able to cap its score. Gave up: the stricter view that "critical" should always force a decision.

**D12. v1 shows a "Low confidence" label, not a score range** (18 Dec 2026). The label appears when uncertain criteria carry 30 percent or more of the scored weight. Why: it tells the reader when to distrust the number, without adding a second number to explain. The range stays in the backlog for v1.1.

**D13. Node 22 or newer** (18 Dec 2026). Declared in `.nvmrc` and `web/package.json`. Why: Node 20 is past end of life and the current test tools (Vitest, jsdom) require 22. Gave up: nothing; CI already used 22.

**D14. Exact fractions for the maths** (19 Dec 2026). Scores are computed with `Fraction`, not floating point. Why: boundaries such as exactly 85 must be decided correctly, and 0.85 x 100 is not always 85.0 in floating point. Gave up: nothing measurable.

**D15. The `regex` library, with a time limit, for pattern rules** (19 Dec 2026). Why: the built-in `re` can hang on a crafted pattern (a rubric author could paste one by accident). A test uses a known runaway pattern to prove the limit works. Gave up: one extra dependency.

**D16. Judges are plug-ins behind one small interface** (19 Dec 2026). The engine and the command line accept any object with `score()`. Why: tests and the offline demo use the mock judge, and Phase 2 adds real providers without touching the engine.

## Phase 2 decisions

- **D17. Incomplete verdict.** A criterion whose judge replies cannot be read (even after one repair try) is *unscored*. Any unscored criterion makes the verdict Incomplete and the overall is labelled partial. A failed critical criterion still forces Fail. A manual override rescues an unscored criterion.
- **D18. Provider problems stop the run.** A rejected key, rate limit that outlasts the retries, wrong model or service outage raises a clear error. They are never turned into scores.
- **D19. Criteria graded together, one call per run.** One call per criterion exceeded free-tier rate limits with five criteria and three runs (15 calls). Replaced the earlier one-criterion-per-call design. Order of results is preserved.
- **D20. Keys come from the environment only.** Never from command-line arguments, never in repr, errors or logs.
- **D21. Default Groq model is a default, not a promise.** Model names change; override with `--model` or `RUBRIQ_MODEL`.
- **D22. Injection claims are limited to what was measured.** Offline tests prove the structure (fences, fixed system prompt, strict parsing, quote checking). Susceptibility of a real model is measured only by `evals/injection/run.py` with a key.
- **D21 (updated).** The first default, `llama-3.3-70b-versatile`, returned 404 on the first live run (Groq retired it). Default is now `openai/gpt-oss-120b`. It is a reasoning model, so the reply budget was raised from 400 to 1500 tokens so thinking cannot use up the answer.

## Phase 3 decisions

- **D23. Key in a header, never the body.** `X-Judge-Key` is the only place the key travels, so body logging or error echoes cannot capture it. Errors never repeat request text (422 lists field paths and reasons only).
- **D24. Custom provider addresses are off by default.** `openai-compatible` makes the server call any address the caller picks (a server-side request forgery risk on a public host). It needs `RUBRIQ_ALLOW_CUSTOM_URLS=1`, and then https is required unless the address is this computer.
- **D25. Limits fail fast and plainly.** Body size (413), missing length (411), per-client rate (429 with Retry-After), concurrent runs (503). The rate limiter is in memory, so per process; a shared store is a Phase 7 item if the site runs more than one process.
- **D26. Streaming sends progress, not partial scores.** Events: `start`, `progress`, `result` or `error`. Closing the connection stops criteria that have not started.
- **D27. Compare ranks by unrounded overall.** Ties share a rank and produce no winner; incomplete results are listed but not ranked.
- **D28. A 0 or not applicable needs no quote.** An absence cannot be quoted, so it is no longer flagged unsupported (found in the first live run).
- **D29. Review fixes (Phase 3 re-check).** Found by reproducing before fixing: errors lost their CORS headers (so a browser could not show them); odd characters in a key caused a 500 or a misleading "unreachable"; `Retry-After` did not match the message; every request left an HTTP client open; one request could ask for 600 judge calls; closing a stream did not stop the run on a real server (blocking queue). Fixed with a plain ASGI guard (outermost CORS, crash safety net), key validation, closed clients, a 300-call cap and an async stream queue. A flaky Phase 2 test that compared timings was fixed too. One suspected bug (calls continuing after a rejected key) was measured and was not a bug.
- **D30. `.env` for local runs, server key opt-in.** `make api`, `python -m rubriq` and the injection script read `.env` (python-dotenv). The API uses a server-held key only when `RUBRIQ_USE_SERVER_KEY=1` (off by default, keeps D2 and D20 for public hosting). Tests never read `.env`: loading happens at the entry points, not inside `main()`.
- **D31. Criterion ids come from titles.** The builder never shows an id; it is made from the title and kept unique, so users only type titles.
- **D32. The key stays in the tab.** The key is kept in session storage and only written to local storage if "Remember on this device" is on. It is sent only in the `X-Judge-Key` header.
- **D33. Results are drawn from the scored snapshot.** The answer and rubric used for a run are kept with its result, so evidence offsets always match the text shown. Editing afterwards marks the result as out of date instead of changing it.
- **D34. Rescoring is a server call, not a second copy of the maths.** A person's override is applied by `POST /v1/rescore`, which runs the same function the scorer ends with. It needs no key and stores nothing, so D2 and D20 still hold. Agreement is computed there too.
- **D35. "Agree" is a real review.** Agreeing saves an override equal to the AI score, so "reviewed" and "agreed" are separate facts. Undo removes the override and the original overall comes back exactly.
- **D36. The rubric check is advice, offline, and never blocks scoring.** Plain rules in the browser (too few or too many criteria, one criterion holding over half the weight, two-in-one titles, vague titles, missing descriptions, near-duplicates, missing critical). No AI call, so it is free, instant and the same every time.
- **D37. History is IndexedDB with a memory fallback.** 200 runs, oldest dropped. If the browser blocks storage the app still scores and says history is off. Backups are one JSON file and merge by id. The key is never part of a saved run.
- **D38. Compare is one request, 2 to 4 answers, 1 or 3 runs.** No streaming (D26 covers single scores). The ranking and tie rules are D27. Answers are kept in the draft so a reload does not lose them.
- **D39. Imports are all-or-nothing.** A rubric or backup file is parsed and checked first; if anything is wrong nothing changes and the message says what. Files over 2 MB are refused.
- **D40. Stale detection ignores criterion ids.** Templates and imported rubrics have their own ids, while the builder makes ids from titles (D31). Comparing everything except ids stops an unchanged rubric being called out of date.
- **D41. The golden set is a sanity check with honest labels.** Twelve clear-cut cases measure whether the judge scores like a careful person; they cannot rank two good judges. Labels carry a sign-off status and every report says while they are a draft. A measure that cannot be computed is a miss, never a pass.
- **D42. Custom provider addresses refuse private networks.** Private, link-local (cloud metadata), shared, unspecified and multicast addresses and names that resolve to them are refused; this computer's loopback stays allowed for local models. DNS rebinding is not fully closed, so the setting stays off by default (security.md).
- **D43. Every API reply is `no-store`, `nosniff` and `no-referrer`.** Answers and scores can be private, so nothing may be cached or leak the API address through a link.
- **D44. Browser tests use Python Playwright, outside `make check`.** They build the app and start the API on free ports, so they never disturb a running copy. They run as their own CI job (`make e2e`) because they need a browser; unit tests stay fast and need none.
- **D45. Focus may leave a modal dialog for the browser's own toolbar, never for the page behind it.** That is how native `<dialog>` works, so the test checks what matters (the page is inert) instead of forcing a custom trap.
- **D46. Hosting is one Vercel project with two services.** `web/` (Vite) and `server.py` (FastAPI) share a domain, so no CORS setup is needed. Vercel installs Python packages from `pyproject.toml`, so the list is repeated there and a test keeps it equal to `requirements.txt`. The proxy header is trusted automatically on Vercel, otherwise all visitors would share one rate limit.
- **D47. A server-held key for a custom provider only goes to `RUBRIQ_BASE_URL`.** Before this, a caller could name their own address and receive the owner's key.
