"""Entry point for hosted deployments (see vercel.json). `make api` is used for local work."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT / "core"), str(ROOT / "api")]

from rubriq_api.main import app  # noqa: E402

__all__ = ["app"]
