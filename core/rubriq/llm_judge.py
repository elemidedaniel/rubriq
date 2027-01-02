"""A judge backed by a chat model. Criteria can be graded together in one call, which keeps
within provider rate limits; one repair attempt per bad reply."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import replace
from typing import Protocol

from .client import Completion
from .errors import ReplyError
from .judge import JudgeOutput
from .models import Criterion, Submission
from .prompts import build_batch_messages, build_messages
from .reply import parse_batch, parse_reply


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

    def watch(self, on_wait: Callable[[float], None], sleep: Callable[[float], None]) -> None:
        """Report rate-limit pauses, and let the caller interrupt them."""
        if hasattr(self.client, "use_sleep"):
            self.client.on_wait = on_wait  # type: ignore[attr-defined]
            self.client.use_sleep(sleep)

    def score_many(
        self, criteria: Sequence[Criterion], submission: Submission
    ) -> list[JudgeOutput]:
        messages = build_batch_messages(criteria, submission)
        limit = min(1200 + 400 * len(criteria), 4000)
        kinds = [c.kind for c in criteria]
        graded: list[JudgeOutput | ReplyError] = [ReplyError("no reply") for _ in criteria]
        prompt_tokens = completion_tokens = 0
        for _ in range(2):
            reply = self.client.complete(messages, max_tokens=limit)
            prompt_tokens += reply.prompt_tokens
            completion_tokens += reply.completion_tokens
            try:
                again = parse_batch(reply.text, kinds)
            except ReplyError as problem:
                again = [problem for _ in criteria]
            graded = [
                new if isinstance(old, ReplyError) else old
                for old, new in zip(graded, again, strict=True)
            ]
            problems = [str(g) for g in graded if isinstance(g, ReplyError)]
            if not problems:
                break
            messages = [
                *messages[:2],
                {"role": "assistant", "content": reply.text[:4000]},
                {
                    "role": "user",
                    "content": f"That reply could not be used: {'; '.join(problems[:5])}. "
                    "Reply again with only the JSON object, with every criterion key.",
                },
            ]
        outputs = [
            JudgeOutput(None, "", error=str(g)) if isinstance(g, ReplyError) else g for g in graded
        ]
        outputs[0] = replace(
            outputs[0], prompt_tokens=prompt_tokens, completion_tokens=completion_tokens
        )
        return outputs
