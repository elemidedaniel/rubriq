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
