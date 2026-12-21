# Build track

The full plan was written as a document before any code. This file tracks progress. A phase is done only when every acceptance check passes and its tag exists.

| Phase | Goal | Status |
|---|---|---|
| 0. Foundations | Repo, CI, design tokens, specs, backlog, decision log | Done, tag `phase-0` |
| 1. Core engine | Models, scoring maths, rule checks, evidence verification, mock judge, command line | Done, tag `phase-1` |
| 2. The AI judge | Providers, prompts, strict JSON, retries, consistency runs, injection defence | Done, tag `phase-2` |
| 3. The API | Score, compare and health endpoints, streaming, errors, limits | Done, tag `phase-3` |
| 4. Web app MVP | Workspace, rubric builder, answer editor, results with evidence highlights | Done, tag `phase-4` |
| 5. Real-life features | Templates, compare, override and agreement, history, import/export, rubric check, report | Done, tag `phase-5` |
| 6. Quality pass | Golden-set evaluation, accessibility, end-to-end tests, security review | |
| 7. Ship | Docker, deployment, README with real numbers, demo video, v1.0 | |

## Phase 0 acceptance checks
- [x] CI-equivalent checks green on the empty app (`make check`)
- [x] Scoring spec has at least five worked examples (it has ten), each checked by a test
- [x] Design tokens file exists, with an automatic contrast check in both themes
- [x] Decision log, backlog and README exist

## Phase 1 acceptance checks
- [x] Every worked example in the spec passes through the real engine (ten examples, plus the low-confidence cases)
- [x] 100 percent line coverage of the core (the target was 95)
- [x] The command line scores a sample answer with the mock judge (`make demo`)
- [x] Found and fixed while building: example E7 broke the weight limit (fixed in the spec), pattern rules could hang (time limit added and tested)

## Phase 2 acceptance checks

- [x] 25 injection payloads (12+ categories, answer/question/reference fields); prompt boundary holds for all of them offline
- [x] Unreadable or hijacked replies never crash a run: they become failed runs, then an Incomplete verdict
- [x] Provider errors (key, rate limit, model, outage) stop the run with a clear message
- [x] Key never in repr, errors or arguments; full suite and 100% core coverage green
- [x] Real run on the sample rubric (75.0, Good, 9/9 calls readable) and live injection run: 24/25 first, 25/25 after one prompt fix (openai/gpt-oss-120b, one sample, 19 Dec 2026)

## Phase 3 acceptance checks

- [x] `/health`, `/v1/providers`, `/v1/score`, `/v1/score/stream`, `/v1/compare` work; checked on a real running server as well as in tests
- [x] Every error has one shape and a stable code; no error repeats the request text or a key (tested)
- [x] Limits: body size, rate, concurrency; custom provider addresses off by default (tested)
- [x] Core and API at 100% line coverage; ruff, mypy, full suite green
- [x] Re-checked line by line; six real bugs reproduced and fixed (decision D29), including a live-server test that hanging up on a stream stops the run
- [ ] **Your check:** one live `/v1/score` call through the API with your Groq key (command in the hand-off)

## Phase 5 acceptance checks (spec: [features.md](features.md))
- [x] Every template validates (unit test per template).
- [x] Rubric check finds each listed problem and nothing on a clean rubric.
- [x] Override changes the overall, the AI score stays visible, undo restores the exact number; agreement text is correct.
- [x] History survives a reload (IndexedDB), opens a run back into the workspace, deletes and clears; blocked storage falls back to memory.
- [x] Compare shows ranking and a criteria table for 2 to 4 answers; a tie shows no winner.
- [x] Bad import files change nothing and say why; export then import returns the same rubric.
- [x] Report is self-contained, escapes the answer, and prints on one column.
- [x] Axe: 0 A/AA violations on templates, check, review form, history, compare and the report page, light and dark, desktop and phone.
- [x] `make check` green; core and API coverage 100%.

