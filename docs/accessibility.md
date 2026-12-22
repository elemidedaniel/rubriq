# Accessibility (Phase 6)

Target: WCAG 2.2 AA. `make e2e` checks it in a real browser (Chromium) on every push.

## What is checked automatically

- **axe-core**, rules `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and best practice, on 10 screens (empty, workspace, validation errors, results with evidence, review form, templates, history, settings, rubric check, compare) x light and dark x desktop (1280) and phone (390). Zero violations.
- **Keyboard:** Score by Enter and Ctrl+Enter without a mouse; the Score/Compare switch by arrow keys; dialogs take focus, hold it (it can reach the browser's own toolbar but never the page behind), close on Escape and give focus back to the button that opened them.
- **Focus is visible** on every one of the first 45 stops of the tab path, light and dark.
- **Reflow at 320 px** (the 400% zoom case): no sideways scrolling on the workspace, results, compare, templates and settings.
- **Text spacing** (line height 1.5, letter 0.12em, word 0.16em): nothing clipped, no overflow.
- **Target size:** every button, field and tab is at least 24 x 24 px on desktop and phone.
- **Reduced motion:** with the preference set, nothing animates forever.
- **No page errors** in the console during any journey.

## Found and fixed in this phase

- On phones the tab strip and the bottom Score bar were outside any landmark, so a screen-reader user could not reach them by region (axe `region`). Both are now labelled regions ("Workspace", "Score"). Desktop was already clean because the same content sits in the header.

## Not automated, still worth doing

Automatic checks find roughly a third of real problems. Before calling v1.0 accessible, a person should spend 20 minutes with a screen reader (VoiceOver on Mac: Cmd+F5; NVDA on Windows is free) and do one scoring run with the monitor off:

1. Is the overall score and verdict read out when scoring finishes? (A live region announces "Done. Excellent, 87.5 out of 100".)
2. Does each criterion read as title, score, reason, in that order?
3. Can you tell which quote supports which score without seeing the highlight?
4. Can you find the review controls and tell whether a criterion was agreed or changed?

Record what you find in `docs/accessibility.md` under a dated heading.
