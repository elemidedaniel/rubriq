# Build track

The full plan was written as a document before any code. This file tracks progress. A phase is done only when every acceptance check passes and its tag exists.

| Phase | Goal | Status |
|---|---|---|
| 0. Foundations | Repo, CI, design tokens, specs, backlog, decision log | Done, tag `phase-0` |
| 1. Core engine | Models, scoring maths, rule checks, evidence verification, mock judge, command line | Next |
| 2. The AI judge | Providers, prompts, strict JSON, retries, consistency runs, injection defence | |
| 3. The API | Score, compare and health endpoints, streaming, errors, limits | |
| 4. Web app MVP | Workspace, rubric builder, answer editor, results with evidence highlights | |
| 5. Real-life features | Templates, compare, override and agreement, history, import/export, rubric check, report | |
| 6. Quality pass | Golden-set evaluation, accessibility, end-to-end tests, security review | |
| 7. Ship | Docker, deployment, README with real numbers, demo video, v1.0 | |

## Phase 0 acceptance checks
- [x] CI-equivalent checks green on the empty app (`make check`)
- [x] Scoring spec has at least five worked examples (it has nine), each checked by a test
- [x] Design tokens file exists, with an automatic contrast check in both themes
- [x] Decision log, backlog and README exist
