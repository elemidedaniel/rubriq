"""Evidence checking: a quote only counts if the code finds it in the answer."""

from __future__ import annotations

from .models import Evidence

MIN_QUOTE_LENGTH = 4


def _fold(text: str) -> tuple[str, list[int]]:
    """Lower-case and collapse whitespace, remembering where each kept character came from."""
    out: list[str] = []
    origin: list[int] = []
    pending_space = False
    for i, ch in enumerate(text):
        if ch.isspace():
            pending_space = bool(out)
            continue
        if pending_space:
            out.append(" ")
            origin.append(i)
            pending_space = False
        for low in ch.lower():
            out.append(low)
            origin.append(i)
    return "".join(out), origin


def find_span(answer: str, needle: str) -> tuple[int, int] | None:
    """Find needle in answer, ignoring only case and whitespace differences.
    Returns (start, end) positions in the original answer."""
    hay, hay_origin = _fold(answer)
    want, _ = _fold(needle)
    if not want:
        return None
    pos = hay.find(want)
    if pos < 0:
        return None
    return hay_origin[pos], hay_origin[pos + len(want) - 1] + 1


def verify_quote(answer: str, quote: str) -> Evidence:
    if len(quote.strip()) < MIN_QUOTE_LENGTH:
        return Evidence(quote=quote, verified=False, note="Quote is too short to count as evidence")
    span = find_span(answer, quote)
    if span is None:
        return Evidence(quote=quote, verified=False, note="Quote not found in the answer")
    start, end = span
    return Evidence(quote=answer[start:end], start=start, end=end, verified=True)
