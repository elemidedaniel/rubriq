class RubriqError(Exception):
    """Base class for errors the engine raises on purpose."""


class ScoringError(RubriqError, ValueError):
    """Results do not fit the rubric (wrong ids, impossible scores)."""
