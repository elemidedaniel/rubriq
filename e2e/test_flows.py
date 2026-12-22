"""The main journeys, in a real browser, against the real API with the demo judge."""

from __future__ import annotations

import json
import re
from pathlib import Path

from playwright.sync_api import Page, expect

from .conftest import OVERALL, Site, load_example, score


def use_template(page: Page, name: str) -> None:
    page.get_by_role("button", name="Templates").click()
    page.get_by_role("button", name=f"Use: {name}").click()
    replace = page.get_by_role("button", name=f"Replace my rubric: {name}")
    if replace.count():  # the rubric on screen is not empty, so the app asks first
        replace.click()


def test_score_the_example_and_see_the_evidence(page: Page) -> None:
    load_example(page)
    score(page)
    expect(page.get_by_label(OVERALL)).to_have_attribute("aria-label", re.compile(r"out of 100"))
    expect(page.get_by_text("Demo judge: these scores are made up")).to_be_visible()
    page.get_by_role("button", name="Show in answer").first.click()
    expect(page.locator("mark").first).to_be_visible()  # the quote is highlighted in the answer
    expect(page.locator("[role=status]").filter(has_text="Done.").first).to_be_attached()


def test_empty_answer_is_refused_with_a_message_not_a_crash(page: Page) -> None:
    use_template(page, "Summary")
    page.get_by_role("button", name="Score", exact=True).first.click()
    expect(page.get_by_text("Paste the answer you want to score.")).to_be_visible()


def test_override_a_score_then_undo_it(page: Page) -> None:
    load_example(page)
    score(page)
    before = page.get_by_label(OVERALL).get_attribute("aria-label")
    page.get_by_role("button", name="Change score for Scientifically accurate").click()
    page.get_by_label("Your score").select_option("1")
    page.get_by_placeholder("Why you changed it").fill("Contains an error")
    page.get_by_role("button", name="Save my score").click()
    expect(
        page.get_by_role("button", name="Undo review of Scientifically accurate")
    ).to_be_visible()
    expect(page.get_by_label(OVERALL)).not_to_have_attribute("aria-label", before or "")
    expect(page.get_by_label(OVERALL)).to_have_attribute(
        "aria-label", re.compile("Fail")
    )  # a critical criterion now fails
    page.get_by_role("button", name="Undo review of Scientifically accurate").click()
    expect(page.get_by_label(OVERALL)).to_have_attribute("aria-label", before or "")


def test_history_survives_a_reload_and_reopens_the_run(page: Page) -> None:
    load_example(page)
    score(page)
    page.reload()
    page.wait_for_selector("h1")
    page.get_by_role("button", name="History").click()
    expect(page.get_by_role("dialog")).to_contain_text("Explain it to a 10-year-old")
    page.get_by_role("button", name=re.compile("Open")).first.click()
    expect(page.get_by_label(OVERALL)).to_be_visible()


def test_a_template_fills_the_rubric(page: Page) -> None:
    use_template(page, "Factual answer")
    expect(page.get_by_label("Rubric name")).to_have_value("Factual answer")


def test_rubric_check_finds_a_problem_and_a_clean_rubric_is_quiet(page: Page) -> None:
    load_example(page)  # one criterion has no description
    page.get_by_role("button", name="Check rubric").click()
    expect(page.get_by_label("Rubric check")).to_contain_text("has no description")
    use_template(page, "Factual answer")
    page.get_by_role("button", name="Check rubric").click()
    expect(page.get_by_label("Rubric check")).to_contain_text("No problems found")


def test_compare_two_answers_ranks_them(page: Page) -> None:
    page.locator("label", has_text="Compare").first.click()
    load_example(page)
    boxes = page.get_by_placeholder("Paste this answer here.")
    boxes.nth(0).fill("The sky is blue because air scatters blue light more than red light.")
    boxes.nth(1).fill("The sky reflects the ocean, which is blue.")
    page.get_by_role("button", name="Compare", exact=True).first.click()
    expect(page.get_by_label("Ranking")).to_be_visible(timeout=15000)


def test_export_then_import_returns_the_same_rubric(page: Page, tmp_path: Path) -> None:
    load_example(page)
    with page.expect_download() as d:
        page.get_by_role("button", name="Export").click()
    saved = tmp_path / "r.json"
    d.value.save_as(saved)
    data = json.loads(saved.read_text())
    assert data["name"] == "Explain it to a 10-year-old" or "rubric" in data
    use_template(page, "Summary")
    expect(page.get_by_label("Rubric name")).to_have_value("Summary quality")
    page.get_by_label("Choose a rubric file to import").set_input_files(str(saved))
    expect(page.get_by_label("Rubric name")).to_have_value("Explain it to a 10-year-old")


def test_a_bad_import_changes_nothing_and_says_why(page: Page, tmp_path: Path) -> None:
    load_example(page)
    bad = tmp_path / "bad.json"
    bad.write_text("{not json")
    page.get_by_label("Choose a rubric file to import").set_input_files(str(bad))
    expect(page.get_by_text("That file is not valid JSON.")).to_be_visible()
    expect(page.get_by_label("Rubric name")).to_have_value("Explain it to a 10-year-old")


def test_the_report_downloads_and_is_self_contained(page: Page, tmp_path: Path) -> None:
    load_example(page)
    score(page)
    with page.expect_download() as d:
        page.get_by_role("button", name="Download report").click()
    f = tmp_path / "report.html"
    d.value.save_as(f)
    html = f.read_text()
    assert "Explain it to a 10-year-old" in html and "<script" not in html.lower()
    assert "http://" not in html and "https://" not in html  # nothing is fetched when it opens
    page.goto(f.as_uri())
    expect(page.locator("body")).to_contain_text("Scientifically accurate")


def test_a_real_provider_without_a_key_asks_for_one_instead_of_failing(page: Page) -> None:
    page.get_by_role("button", name=re.compile("Settings")).click()
    page.get_by_role("radio", name=re.compile("Groq")).check()
    page.get_by_role("button", name="Save", exact=True).click()
    load_example(page)
    page.get_by_role("button", name="Score", exact=True).first.click()
    expect(page.get_by_role("dialog")).to_contain_text("key")


def test_the_server_being_down_is_explained(page: Page, site: Site) -> None:
    load_example(page)
    page.route("**/v1/score/stream", lambda route: route.abort())
    page.get_by_role("button", name="Score", exact=True).first.click()
    expect(page.get_by_text(re.compile("Can't reach the Rubriq server"))).to_be_visible(
        timeout=15000
    )
    page.unroute("**/v1/score/stream")
