"""A judge backed by a chat model. One criterion per call; one repair attempt per bad reply."""

from __future__ import annotations

from dataclasses import replace
from typing import Protocol

from .client import Completion
from .errors import ReplyError
from .judge import JudgeOutput
from .models import Criterion, Submission
from .prompts import build_messages
from .reply import parse_reply


class Chat(Protocol):
    model: str

    def complete(self, messages: list[dict[str, str]], max_tokens: int = 1500) -> Completion: ...


class LLMJudge:
    def __init__(self, client: Chat, name: str = "llm") -> None:
        self.client = client
        self.name = name
        self.model = client.model

    def close(self) -> None:
        """Release the connection pool. Safe to call more than once."""
        close = getattr(self.client, "close", None)
        if callable(close):
            close()

    def score(self, criterion: Criterion, submission: Submission) -> JudgeOutput:
        messages = build_messages(criterion, submission)
        first = self.client.complete(messages)
        tokens = (first.prompt_tokens, first.completion_tokens)
        try:
            out = parse_reply(first.text, criterion.kind)
        except ReplyError as problem:
            repair = [
                *messages,
                {"role": "assistant", "content": first.text[:2000]},
                {
                    "role": "user",
                    "content": f"That reply could not be used: {problem}. "
                    "Reply again with only the JSON object in the required format.",
                },
            ]
            second = self.client.complete(repair)
            tokens = (tokens[0] + second.prompt_tokens, tokens[1] + second.completion_tokens)
            try:
                out = parse_reply(second.text, criterion.kind)
            except ReplyError as again:
                return JudgeOutput(
                    None, "", error=str(again), prompt_tokens=tokens[0], completion_tokens=tokens[1]
                )
        return replace(out, prompt_tokens=tokens[0], completion_tokens=tokens[1])
