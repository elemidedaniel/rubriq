# Rubriq

Paste an AI answer and a rubric. Rubriq scores every criterion with a short reason and an exact quote from the answer, so you can check each judgement in seconds.

**Status:** Phase 5 complete (scoring engine, command line, AI judge with injection defences, the API, and the web app: rubric builder with templates and a rubric check, results with highlighted evidence, human review with agreement, history, compare mode, import/export and shareable reports). Quality pass (golden set, end-to-end tests, security review) is next. API reference: [docs/api.md](docs/api.md). Try it offline: `make demo`; with a key see [docs/judge.md](docs/judge.md). See [docs/build-track.md](docs/build-track.md).

## Deploy to Vercel

The web app and the API deploy together as one project on one domain ([vercel.json](vercel.json) uses Vercel Services, which Vercel marks as beta).

1. On vercel.com choose **Add New → Project** and import this repository.
2. Leave **Root Directory** as the repository root. No build settings or environment variables are needed.
3. Deploy, then check `/health`, and score the example with the Demo judge and with your own Groq key.

Visitors paste their own key in Settings. **Do not set `RUBRIQ_USE_SERVER_KEY` or `GROQ_API_KEY` on a public deployment**, or anyone can spend your key. Do not set `RUBRIQ_ALLOW_CUSTOM_URLS` or `RUBRIQ_TRUST_PROXY` either.

Limits when hosted:
- The rate limit and the cap on concurrent runs are counted per server instance, not across the whole site.
- A request can run for 300 seconds at most on the free plan. A large comparison on a slow or rate-limited model can hit that.

## Why it is different
- **Evidence you can check.** Every AI score must quote the answer, and the code verifies the quote is really there.
- **Rules are scored by code.** Word counts, required terms and valid JSON never go to an AI.
- **Humans stay in charge.** Override any score; Rubriq reports how often the AI judge agrees with you.
- **Private by design.** The server stores nothing. Your rubrics and history stay in your browser.

## Run it

Needs **Python 3.12+** and **Node 22+** (Node 20 reached end of life in 2026; the test tools need 22). With nvm: `nvm install 22 && nvm use` (the `.nvmrc` file picks the version).

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
make api            # API on http://localhost:8000 (health check at /health)

cd web && npm ci && npm run dev   # app on http://localhost:5173
```

Run every check CI runs: `make check`.

## Layout

| Folder | What is in it |
|---|---|
| `core/rubriq/` | The engine: models, scoring, rule checks, evidence verification (Phase 1 onward) |
| `api/rubriq_api/` | The stateless FastAPI server |
| `web/` | The React and TypeScript app |
| `evals/` | Hand-scored golden set that measures the tool itself (Phase 6) |
| `docs/` | Scoring spec, design tokens, decision log, build track |
| `tests/` | Python tests, including the worked examples from the scoring spec |

## How we work
Spec before code, one phase at a time, scope frozen per phase, a tag at the end of each phase. New ideas go in [BACKLOG.md](BACKLOG.md); real decisions go in [docs/decisions.md](docs/decisions.md).

## Run the web app

1. Put `GROQ_API_KEY=...` and `RUBRIQ_USE_SERVER_KEY=1` in `.env` (or paste a key in Settings).
2. Terminal 1: `make api`
3. Terminal 2: `cd web && npm ci` (first time, Node 22+), then `npm run dev`
4. Open http://localhost:5173. The Demo judge works without any key.
