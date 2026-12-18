"""Phase 0 guard: design tokens must meet WCAG AA, and the two dark blocks must not drift."""

import re
from pathlib import Path

import pytest

CSS = (Path(__file__).parent.parent / "web" / "src" / "styles" / "tokens.css").read_text()


def block(selector: str) -> dict[str, str]:
    m = re.search(r"(?m)^[ \t]*" + re.escape(selector) + r"\s*\{(.*?)^[ \t]*\}", CSS, re.S)
    assert m, f"missing block {selector}"
    return dict(re.findall(r"(--rq-[\w-]+):\s*([^;]+);", m.group(1)))


LIGHT = block(":root")
DARK = block(':root[data-theme="dark"]')
DARK_AUTO = block(':root:not([data-theme="light"])')


def lum(hex_colour: str) -> float:
    h = hex_colour.lstrip("#")
    chan = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in chan]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def ratio(a: str, b: str) -> float:
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# (foreground, background, minimum ratio). 4.5 for text, 3 for UI edges and large text.
TEXT_PAIRS = [
    ("--rq-text", "--rq-bg", 4.5),
    ("--rq-text", "--rq-surface", 4.5),
    ("--rq-text", "--rq-surface-2", 4.5),
    ("--rq-text", "--rq-highlight", 4.5),
    ("--rq-text-muted", "--rq-bg", 4.5),
    ("--rq-text-muted", "--rq-surface", 4.5),
    ("--rq-text-muted", "--rq-surface-2", 4.5),
    ("--rq-accent", "--rq-bg", 4.5),
    ("--rq-accent", "--rq-surface", 4.5),
    ("--rq-accent-contrast", "--rq-accent", 4.5),
    ("--rq-pass", "--rq-surface", 4.5),
    ("--rq-pass", "--rq-surface-2", 4.5),
    ("--rq-warn", "--rq-surface", 4.5),
    ("--rq-warn", "--rq-surface-2", 4.5),
    ("--rq-fail", "--rq-surface", 4.5),
    ("--rq-fail", "--rq-surface-2", 4.5),
    ("--rq-border-strong", "--rq-bg", 3.0),
    ("--rq-border-strong", "--rq-surface", 3.0),
]


@pytest.mark.parametrize(("theme", "tokens"), [("light", LIGHT), ("dark", DARK)])
@pytest.mark.parametrize(("fg", "bg", "need"), TEXT_PAIRS)
def test_pair_meets_contrast(
    theme: str, tokens: dict[str, str], fg: str, bg: str, need: float
) -> None:
    got = ratio(tokens[fg], tokens[bg])
    assert got >= need, f"{theme}: {fg} on {bg} is {got:.2f}, needs {need}"


def test_dark_blocks_are_identical() -> None:
    colour_keys = {k for k in DARK if k not in {"color-scheme"}}
    assert {k: DARK[k] for k in colour_keys} == {k: DARK_AUTO[k] for k in colour_keys}


def test_both_themes_define_the_same_colour_tokens() -> None:
    colour = {
        k
        for k in LIGHT
        if re.search(
            r"bg|surface|border|text$|text-muted|accent|pass|warn|fail|highlight|shadow", k
        )
    }
    assert colour <= set(DARK)
