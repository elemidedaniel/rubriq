"""API entry point. Phase 0 only proves the app starts; endpoints arrive in Phase 3."""

from fastapi import FastAPI

from rubriq import __version__

app = FastAPI(title="Rubriq API", version=__version__)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}
