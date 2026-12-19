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
- **D19. One criterion per call, three criteria at a time.** Keeps replies short and checkable, and stays inside free-tier rate limits. Order of results is preserved.
- **D20. Keys come from the environment only.** Never from command-line arguments, never in repr, errors or logs.
- **D21. Default Groq model is a default, not a promise.** Model names change; override with `--model` or `RUBRIQ_MODEL`.
- **D22. Injection claims are limited to what was measured.** Offline tests prove the structure (fences, fixed system prompt, strict parsing, quote checking). Susceptibility of a real model is measured only by `evals/injection/run.py` with a key.
