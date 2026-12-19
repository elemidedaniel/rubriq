class RubriqError(Exception):
    """Base class for errors the engine raises on purpose."""


class ScoringError(RubriqError, ValueError):
    """Results do not fit the rubric (wrong ids, impossible scores)."""


class ReplyError(RubriqError, ValueError):
    """A judge reply could not be read as the required JSON."""


class JudgeError(RubriqError):
    """The judge provider could not be used. These stop a run; they are never turned into scores."""


class JudgeAuthError(JudgeError):
    """The API key was rejected."""


class JudgeConfigError(JudgeError):
    """The model name or address is wrong, or the request was refused as malformed."""


class JudgeRateLimitError(JudgeError):
    """The provider kept refusing because of rate limits."""


class JudgeUnavailableError(JudgeError):
    """The provider could not be reached or kept failing."""
