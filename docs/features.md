# Phase 5: real-life features (spec)

Written before the code. Scope is frozen: anything new goes in `BACKLOG.md`.

## Goal

Make Rubriq useful on the second day, not just the first. A person should be able to start from a good rubric, check it, score, review the AI's work, keep a record, compare answers, and hand the result to someone else.

## Features

### 1. Templates
- A picker opens from the header ("Templates"). Built-in templates, each a complete rubric with a short "use it for" line:
  Factual answer, Summary, Customer reply, Explain to a beginner, Follow the instructions, Code explanation.
- Choosing one replaces the rubric (after a confirm if the current rubric has criteria the person typed).
  It never touches the question or the answer.
- **My rubrics:** the person can save the current rubric under a name and load or delete it later. Stored in the browser (D3).
- Every template must pass the same validation as a typed rubric (tested).

### 2. Rubric check
- A **Check** button in the Rubric panel runs offline, instant, deterministic checks and lists suggestions. It never blocks scoring.
- Checks (each has a plain-language message and the criterion it points at):
  - fewer than 3 criteria; more than 12 criteria
  - one criterion holds more than half of the total weight
  - all weights equal when there are 4 or more criteria
  - every criterion is critical
  - no critical criterion, while a title talks about accuracy, safety, correctness or legality
  - a title that checks two things ("X and Y")
  - a vague title (good, nice, better, quality, proper, appropriate) with no description
  - an AI-judged criterion with no description
  - two criteria with the same or nearly the same title
- A clean rubric shows "No problems found".

### 3. Human override and agreement
- Each result row gets **Agree** and **Change**.
  - Agree keeps the AI score and marks the criterion as reviewed.
  - Change lets the person pick another score (or Not applicable) and add a note.
  - **Undo review** removes the override.
- The AI score is kept and shown next to the person's score. Overrides change the overall (D17, scoring.md).
- Rescoring goes through the API (`POST /v1/rescore`) so the maths stays in one place.
- **Agreement:** of the criteria the person reviewed, how many matched the AI (scale: within 1 point; others: exact). Shown in the summary as "You agreed with the AI on 3 of 4 reviewed criteria".
  Not shown until one criterion is reviewed.

### 4. History
- Every finished score is saved in the browser (IndexedDB), newest first, capped at 200 (the oldest is dropped).
- A **History** dialog lists date, rubric name, verdict, score, judge, and a snippet of the answer.
  Open loads the rubric, question, answer and result back into the workspace. Delete removes one. Clear all asks first.
- Overrides made later update the saved record.
- If the browser blocks storage the app still works; history shows "History is turned off in this browser".

### 5. Compare mode
- A switch in the header: **Score | Compare**. Compare uses the same rubric panel.
- 2 to 4 answers, each with a label (default A, B, C, D), same question and reference.
- Result: ranking with scores and verdicts, the winner or "a tie" with the margin, and a table of criteria by answer with the best score marked (text as well as colour).
- Uses `POST /v1/compare` (no streaming; a progress message while waiting).

### 6. Import and export
- **Rubric:** export as `<name>.rubric.json`; import from a file. An import that is not a rubric gets a plain message saying what is wrong. Nothing is changed until the file is accepted.
- **Result:** export as JSON (rubric, submission, evaluation).
- **History backup:** export all saved runs and rubrics as one JSON file; import merges them (same id replaces).
- File size limit for imports: 2 MB.

### 7. Report
- From the Results panel: **Download report** (one self-contained HTML file that prints well), **Copy as Markdown**.
- The report holds: rubric name, date, judge and model, overall and verdict with flags, a table of criteria (score, reason, evidence quotes), the answer with the evidence quotes marked, and the agreement line if any.
- All text is escaped (the answer is untrusted).

## Server change
- `POST /v1/rescore` `{rubric, results, meta?}` returns an Evaluation. No judge, no key, no network.
  It is the same call the scorer makes at the end of a run, so the numbers cannot differ.
- `Evaluation.agreement`: `{reviewed, agreed, share}` where `share` is null if nothing was reviewed.

## Acceptance checks
1. Every template validates and scores with the demo judge.
2. Rubric check finds each listed problem and nothing on a clean rubric (unit tests).
3. Override: overall changes, the AI score is still visible, agreement text is correct; undo restores the original number exactly.
4. History survives a reload; opening a run restores everything; delete and clear work; blocked storage does not break scoring.
5. Compare shows a ranking and a criteria table for 2, 3 and 4 answers; a tie shows no winner.
6. Importing a bad file changes nothing and says why; export then import returns the same rubric.
7. The report opens offline, contains no unescaped answer text, and prints on one column.
8. Axe: no A or AA violations on the new dialogs and views, light and dark, desktop and phone.
9. `make check` green; core and API coverage stays above 95%.
