"""Real-browser tests. They start the API (with the demo judge) and a build of the web app on their own
ports, so they never touch a developer's running copy.

Needs: pip install playwright && playwright install chromium, and Node for the web build.
Run:   make e2e      (skipped with a clear message if the browser or Node is missing)"""

from __future__ import annotations

import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
AXE = WEB / "node_modules" / "axe-core" / "axe.min.js"

try:
    from playwright.sync_api import Browser, BrowserContext, Page, Playwright, sync_playwright
except ImportError:  # pragma: no cover - only when playwright is not installed
    pytest.skip("playwright is not installed (pip install playwright)", allow_module_level=True)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for(url: str, seconds: float = 30) -> None:
    end = time.time() + seconds
    while time.time() < end:
        try:
            urllib.request.urlopen(url, timeout=1).read()
            return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError(f"{url} did not start")


class Site:
    def __init__(self, web: str, api: str) -> None:
        self.web, self.api = web, api


@pytest.fixture(scope="session")
def site(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Site]:
    if not shutil.which("npx") or not AXE.exists():
        pytest.skip("Node and 'npm ci' in web/ are needed to build the app for the browser tests")
    api_port, web_port = free_port(), free_port()
    out = tmp_path_factory.mktemp("web-dist")
    env = {**os.environ, "VITE_API_URL": f"http://127.0.0.1:{api_port}"}
    subprocess.run(
        ["npx", "vite", "build", "--outDir", str(out), "--emptyOutDir"],
        cwd=WEB, env=env, check=True, capture_output=True,
    )  # fmt: skip
    api_env = {
        **os.environ,
        "PYTHONPATH": f"{ROOT / 'core'}{os.pathsep}{ROOT / 'api'}",
        "RUBRIQ_CORS_ORIGINS": f"http://127.0.0.1:{web_port}",
        "RUBRIQ_RATE_LIMIT_PER_MIN": "0",
    }
    procs = [
        subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "rubriq_api.main:app", "--port", str(api_port),
             "--app-dir", str(ROOT / "api")],
            env=api_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ),
        subprocess.Popen(
            [sys.executable, "-m", "http.server", str(web_port), "--bind", "127.0.0.1",
             "--directory", str(out)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ),
    ]  # fmt: skip
    try:
        wait_for(f"http://127.0.0.1:{api_port}/health")
        wait_for(f"http://127.0.0.1:{web_port}/")
        yield Site(f"http://127.0.0.1:{web_port}/", f"http://127.0.0.1:{api_port}")
    finally:
        for p in procs:
            p.terminate()
        for p in procs:
            p.wait(timeout=10)


@pytest.fixture(scope="session")
def browser() -> Iterator[Browser]:
    with sync_playwright() as pw:
        pw_: Playwright = pw
        try:
            b = pw_.chromium.launch()
        except Exception as e:  # pragma: no cover
            pytest.skip(f"Chromium is not installed (playwright install chromium): {e}")
        yield b
        b.close()


DEMO_SETTINGS = "localStorage.setItem('rubriq-settings', JSON.stringify({provider:'mock',model:'',baseUrl:'',remember:false}))"


@pytest.fixture
def context(browser: Browser) -> Iterator[BrowserContext]:
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
    yield ctx
    ctx.close()


@pytest.fixture
def page(context: BrowserContext, site: Site) -> Iterator[Page]:
    pg = context.new_page()
    pg.errors = []  # type: ignore[attr-defined]
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))  # type: ignore[attr-defined]
    pg.add_init_script(
        "if (!sessionStorage.getItem('e2e-init')) {"
        + DEMO_SETTINGS
        + "; sessionStorage.setItem('e2e-init','1') }"
    )
    pg.goto(site.web)
    pg.wait_for_selector("h1")
    yield pg
    assert pg.errors == [], pg.errors  # type: ignore[attr-defined]


OVERALL = re.compile(r"^Overall score")


def show_tab(pg: Page, name: str) -> None:
    """On a phone the workspace is split into tabs. On a wide screen there are none, so this does nothing."""
    tab = pg.get_by_role("tab", name=name)
    if tab.count() and tab.is_visible():
        tab.click()


def load_example(pg: Page) -> None:
    show_tab(pg, "Rubric")
    pg.get_by_role("button", name="Load the example").first.click()


def score(pg: Page) -> None:
    pg.get_by_role("button", name="Score", exact=True).first.click()
    pg.get_by_label(OVERALL).wait_for(timeout=15000)
