# Build track

The full plan was written as a document before any code. This file tracks progress. A phase is done only when every acceptance check passes and its tag exists.

| Phase | Goal | Status |
|---|---|---|
| 0. Foundations | Repo, CI, design tokens, specs, backlog, decision log | Done, tag `phase-0` |
| 1. Core engine | Models, scoring maths, rule checks, evidence verification, mock judge, command line | Done, tag `phase-1` |
| 2. The AI judge | Providers, prompts, strict JSON, retries, consistency runs, injection defence | Done, tag `phase-2` |
| 3. The API | Score, compare and health endpoints, streaming, errors, limits | |
| 4. Web app MVP | Workspace, rubric builder, answer editor, results with evidence highlights | |
| 5. Real-life features | Templates, compare, override and agreement, history, import/export, rubric check, report | |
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
- [ ] **Needs your key:** real run on the sample rubric, and `python evals/injection/run.py` (results recorded in Phase 6)
