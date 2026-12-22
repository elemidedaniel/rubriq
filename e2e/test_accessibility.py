"""Accessibility in a real browser: axe on every screen, then the things axe cannot see
(keyboard use, visible focus, reflow, text spacing, target size, reduced motion)."""

from __future__ import annotations

import re
from collections.abc import Callable

import pytest
from playwright.sync_api import Browser, Page, expect

from .conftest import AXE, DEMO_SETTINGS, OVERALL, Site, load_example, score, show_tab

TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]
VIEWPORTS = {"desktop": {"width": 1280, "height": 900}, "phone": {"width": 390, "height": 844}}


def violations(pg: Page) -> list[str]:
    if not pg.evaluate("typeof axe !== 'undefined'"):
        pg.add_script_tag(path=str(AXE))
    found = pg.evaluate(
        "tags => axe.run(document, {runOnly: {type: 'tag', values: tags}}).then(r => r.violations.map(v =>"
        " v.id + ' (' + v.impact + '): ' + v.help + ' -> ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')))",
        TAGS,
    )
    return list(found)


# ---- screens: each one opens a state, then axe looks at it


def s_workspace(pg: Page) -> None:
    load_example(pg)


def s_empty(pg: Page) -> None:
    pass


def s_problems(pg: Page) -> None:
    pg.get_by_role(
        "button", name="Score", exact=True
    ).first.click()  # empty rubric and answer: errors show


def s_results(pg: Page) -> None:
    load_example(pg)
    score(pg)
    pg.get_by_role("button", name="Show in answer").first.click()


def s_review_form(pg: Page) -> None:
    s_results(pg)
    show_tab(pg, "Results")  # on a phone "Show in answer" moved to the Answer tab
    pg.get_by_role("button", name="Change score for Scientifically accurate").click()


def s_templates(pg: Page) -> None:
    pg.get_by_role("button", name="Templates").click()


def s_history(pg: Page) -> None:
    s_results(pg)
    pg.get_by_role("button", name="History").click()


def s_settings(pg: Page) -> None:
    pg.get_by_role("button", name=re.compile("Settings")).click()


def s_rubric_check(pg: Page) -> None:
    load_example(pg)
    pg.get_by_role("button", name="Check rubric").click()


def s_compare(pg: Page) -> None:
    pg.locator("label", has_text="Compare").first.click()
    load_example(pg)
    show_tab(pg, "Answers")
    boxes = pg.get_by_placeholder("Paste this answer here.")
    boxes.nth(0).fill("The sky is blue because air scatters blue light.")
    boxes.nth(1).fill("The sky is blue because it reflects the sea.")
    pg.get_by_role("button", name="Compare", exact=True).first.click()
    expect(pg.get_by_label("Ranking")).to_be_visible(timeout=15000)


SCREENS: dict[str, Callable[[Page], None]] = {
    "empty": s_empty, "workspace": s_workspace, "problems": s_problems, "results": s_results,
    "review form": s_review_form, "templates": s_templates, "history": s_history,
    "settings": s_settings, "rubric check": s_rubric_check, "compare": s_compare,
}  # fmt: skip


def fresh(browser: Browser, site: Site, size: str, theme: str, **kw: object) -> Page:
    ctx = browser.new_context(viewport=VIEWPORTS[size], color_scheme=theme, **kw)  # type: ignore[arg-type]
    pg = ctx.new_page()
    pg.errors = []  # type: ignore[attr-defined]
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))  # type: ignore[attr-defined]
    pg.add_init_script(
        "if (!sessionStorage.getItem('e2e-init')) {"
        + DEMO_SETTINGS
        + "; sessionStorage.setItem('e2e-init','1') }"
    )
    pg.goto(site.web)
    pg.wait_for_selector("h1")
    return pg


@pytest.mark.parametrize("theme", ["light", "dark"])
@pytest.mark.parametrize("size", ["desktop", "phone"])
@pytest.mark.parametrize("screen", list(SCREENS))
def test_no_axe_violations(
    browser: Browser, site: Site, screen: str, size: str, theme: str
) -> None:
    pg = fresh(browser, site, size, theme)
    try:
        SCREENS[screen](pg)
        pg.wait_for_timeout(250)  # let transitions settle so colours are final
        assert violations(pg) == [], f"{screen} / {size} / {theme}"
        assert pg.errors == []  # type: ignore[attr-defined]
    finally:
        pg.context.close()


# ---- keyboard


def focus_ring_ok(pg: Page) -> str | None:
    """None when the focused element shows a ring; otherwise what is wrong."""
    return pg.evaluate(
        """() => {
          const el = document.activeElement; if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          const ring = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
          const shadow = cs.boxShadow !== 'none';
          const label = el.tagName + ' ' + (el.getAttribute('aria-label') || el.innerText || el.id || '').slice(0, 30);
          return (ring || shadow) ? null : 'no visible focus on ' + label;
        }"""
    )


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_every_stop_on_the_tab_path_shows_focus(browser: Browser, site: Site, theme: str) -> None:
    pg = fresh(browser, site, "desktop", theme)
    try:
        load_example(pg)
        problems = []
        for _ in range(45):
            pg.keyboard.press("Tab")
            bad = focus_ring_ok(pg)
            if bad:
                problems.append(bad)
        assert problems == []
    finally:
        pg.context.close()


def test_the_page_can_be_used_without_a_mouse(page: Page) -> None:
    load_example(page)
    page.get_by_role("button", name="Score", exact=True).first.focus()
    page.keyboard.press("Enter")
    expect(page.get_by_label(OVERALL)).to_be_visible(timeout=15000)
    page.locator("textarea").first.focus()
    page.keyboard.press("Control+Enter")  # the shortcut shown next to the Score button
    expect(page.get_by_label(OVERALL)).to_be_visible(timeout=15000)


def test_the_mode_switch_works_with_arrow_keys(page: Page) -> None:
    page.get_by_role("radio", name="Score").focus()
    page.keyboard.press("ArrowRight")
    expect(page.get_by_role("radio", name="Compare")).to_be_checked()


@pytest.mark.parametrize("opener", ["Templates", "History"])
def test_dialogs_trap_focus_close_with_escape_and_give_focus_back(page: Page, opener: str) -> None:
    button = page.get_by_role("button", name=opener)
    button.focus()
    page.keyboard.press("Enter")
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_visible()
    assert page.evaluate("!!document.activeElement.closest('dialog')")  # focus moved inside
    # A native modal dialog lets focus pass to the browser's own toolbar (activeElement is then the body) and
    # back, but never to anything on the page behind it.
    stays = "(() => { const a = document.activeElement; return a === document.body || !!a.closest('dialog'); })()"
    for key in ("Tab", "Shift+Tab"):
        for _ in range(25):  # far more presses than there are controls
            page.keyboard.press(key)
            assert page.evaluate(stays), "focus reached the page behind the dialog"
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(button).to_be_focused()


# ---- layout and size


def overflow(pg: Page) -> int:
    return int(
        pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    )


@pytest.mark.parametrize(
    "screen", ["empty", "workspace", "results", "compare", "templates", "settings"]
)
def test_content_reflows_at_320px_without_sideways_scrolling(
    browser: Browser, site: Site, screen: str
) -> None:
    ctx = browser.new_context(viewport={"width": 320, "height": 640})
    pg = ctx.new_page()
    pg.add_init_script(
        "if (!sessionStorage.getItem('e2e-init')) {"
        + DEMO_SETTINGS
        + "; sessionStorage.setItem('e2e-init','1') }"
    )
    pg.goto(site.web)
    pg.wait_for_selector("h1")
    try:
        SCREENS[screen](pg)
        pg.wait_for_timeout(250)
        assert overflow(pg) <= 0, f"{screen} scrolls sideways by {overflow(pg)}px at 320px"
    finally:
        ctx.close()


SPACING = """* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }"""


@pytest.mark.parametrize("screen", ["workspace", "results"])
def test_text_spacing_overrides_do_not_clip_or_overflow(
    browser: Browser, site: Site, screen: str
) -> None:
    pg = fresh(browser, site, "desktop", "light")
    try:
        SCREENS[screen](pg)
        pg.add_style_tag(content=SPACING)
        pg.wait_for_timeout(250)
        clipped = pg.evaluate(
            """() => [...document.querySelectorAll('button, label, h1, h2, h3')]
                .filter(e => e.offsetParent !== null && e.scrollWidth > e.clientWidth + 2
                    && getComputedStyle(e).overflow !== 'visible')
                .map(e => e.tagName + ' ' + (e.innerText || '').slice(0, 30))"""
        )
        assert clipped == []
        assert overflow(pg) <= 0
    finally:
        pg.context.close()


@pytest.mark.parametrize("size", ["desktop", "phone"])
def test_buttons_and_fields_are_at_least_24px(browser: Browser, site: Site, size: str) -> None:
    pg = fresh(browser, site, size, "light")
    try:
        load_example(pg)
        small = pg.evaluate(
            """() => [...document.querySelectorAll('button, input:not([type=hidden]):not([type=file]), select, textarea, [role=tab]')]
                .filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
                    return r.width > 0 && cs.visibility !== 'hidden' && !e.closest('.sr-only')
                        && (r.width < 24 || r.height < 24)
                        && !(e.type === 'radio' || e.type === 'checkbox'); })
                .map(e => e.tagName + ' ' + (e.getAttribute('aria-label') || e.innerText || e.id).slice(0, 30)
                    + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))"""
        )
        assert small == []
    finally:
        pg.context.close()


def test_reduced_motion_is_respected(browser: Browser, site: Site) -> None:
    pg = fresh(browser, site, "desktop", "light", reduced_motion="reduce")
    try:
        load_example(pg)
        score(pg)
        running = pg.evaluate(
            """() => document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations === Infinity)
                .map(a => (a.effect.target && a.effect.target.className) || 'animation')"""
        )
        assert running == []  # nothing loops forever when the person asked for less motion
    finally:
        pg.context.close()
