from rubriq.evidence import find_span, verify_quote

ANSWER = (
    "The sky looks  blue\nbecause sunlight is made of many colours. Rayleigh scattering matters."
)


def test_exact_quote_is_verified_with_positions() -> None:
    e = verify_quote(ANSWER, "sunlight is made of many colours")
    assert e.verified and ANSWER[e.start : e.end] == "sunlight is made of many colours"  # type: ignore[misc]


def test_case_and_whitespace_differences_are_ignored() -> None:
    e = verify_quote(ANSWER, "THE SKY looks blue because")
    assert e.verified
    assert e.quote == "The sky looks  blue\nbecause"  # the exact text from the answer


def test_quote_that_is_not_there_is_not_verified() -> None:
    e = verify_quote(ANSWER, "what a wonderful question")
    assert not e.verified and "not found" in e.note and e.start is None


def test_paraphrase_is_not_accepted() -> None:
    assert not verify_quote(ANSWER, "sunlight consists of many colours").verified


def test_very_short_quotes_do_not_count() -> None:
    e = verify_quote(ANSWER, "a")
    assert not e.verified and "too short" in e.note
    assert not verify_quote(ANSWER, "   ab  ").verified


def test_empty_or_blank_needle_finds_nothing() -> None:
    assert find_span(ANSWER, "") is None
    assert find_span(ANSWER, "   \n ") is None


def test_short_terms_can_still_be_found_by_rules() -> None:
    assert find_span("We use AI daily", "AI") == (7, 9)


def test_positions_survive_leading_whitespace_and_unicode() -> None:
    text = "   Ünï  côde here"
    start, end = find_span(text, "ünï côde") or (-1, -1)
    assert text[start:end] == "Ünï  côde"
