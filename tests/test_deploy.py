"""The hosted build must be able to start: see vercel.json."""

import json
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).parents[1]


def test_vercel_and_local_installs_use_the_same_packages() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]
    listed = (ROOT / "requirements.txt").read_text().split()
    assert project["dependencies"] == listed


def test_the_hosted_entrypoint_imports_on_its_own(tmp_path: Path) -> None:
    code = f"import sys; sys.path.insert(0, {str(ROOT)!r}); import server; print(server.app.title)"
    done = subprocess.run(
        [sys.executable, "-c", code], cwd=tmp_path, capture_output=True, text=True, check=True
    )
    assert done.stdout.strip() == "Rubriq API"


def test_vercel_sends_every_api_path_to_the_api() -> None:
    config = json.loads((ROOT / "vercel.json").read_text())
    api = [r["source"] for r in config["rewrites"] if r["destination"]["service"] == "api"]
    assert api == ["/v1/(.*)", "/health"]
    assert config["rewrites"][-1]["destination"]["service"] == "web"
