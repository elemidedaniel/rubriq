# Web app (Phase 4)

**Goal:** a person can paste an answer, build or load a rubric, press Score, watch progress, and read results where every score is tied to evidence highlighted in the answer.

## Screens
One workspace. Desktop: three panels side by side (Rubric, Answer, Results). Phone: the same three as tabs with a sticky Score bar.
- **Rubric:** name, criteria list. Each criterion: title, description, kind (Yes/No, 1 to 5 scale, Rule), weight 1 to 10, critical switch, scale anchors, rule fields. Add, remove, move up and down. "Try the example" loads the sky rubric and answer.
- **Answer:** question, answer (with a character count and limit), optional reference, runs (1, 3 or 5). The answer switches to an **Evidence view** after scoring, with verified quotes highlighted. Clicking a criterion shows only its quotes.
- **Results:** empty state, progress ("3 of 5 criteria"), error with a plain next step, or the result: score ring, verdict, flags (Low confidence, Incomplete, critical cap), each criterion with reason and evidence, a footer with calls and tokens.
- **Settings:** judge (Groq, OpenAI-compatible when the server allows it, Demo), model, address, key. The key is held for this tab only unless "Remember on this device" is ticked. It is sent only in the `X-Judge-Key` header. If the server already holds a key, the box says so.

## Rules the screens follow
1. Nothing is scored without a rubric and an answer; the Score button says what is missing.
2. A 0 or "not applicable" shows no evidence list; an AI score with no verified quote shows "No checked evidence".
3. Demo-judge results carry a banner: "Demo judge: scores are made up."
4. Errors say what happened and what to do, never a code or a stack.
5. Your rubric and answer are saved in this browser as you type (not on the server). The key is not saved unless asked.
6. Keyboard: Ctrl or Cmd + Enter scores. Everything is reachable by Tab. Dialogs trap focus. Respects reduced motion and both themes.
7. Accessibility: WCAG AA contrast (tokens), labelled controls, live region for progress and results, no colour-only meaning.

## Not in Phase 4 (Phase 5)
Templates library, compare view, human override, history, import and export, rubric check, report. These are built in Phase 5 and specified in [features.md](features.md).
