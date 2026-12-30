/* A shareable report of one result: Markdown to paste, or one self-contained HTML page that prints well.
   The answer and every quote are untrusted text, so everything is escaped. */

import type { Evaluation, ScoreRequest } from "../api/types";
import { buildSegments, evidenceSpans } from "../api/highlight";
import { outcomeOf, scoreText, uncheckedIds } from "./outcome";

const WORD = { pass: "Pass", fail: "Fail", na: "Not applicable", error: "Not scored" } as const;

export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function headline(ev: Evaluation): string {
  const n = ev.overall_display;
  return `${n === null ? "No score" : `${n.toFixed(1)} / 100${ev.incomplete ? " (partial)" : ""}`} · ${ev.verdict}`;
}

function flags(ev: Evaluation, titles: Record<string, string>): string[] {
  const out: string[] = [];
  if (ev.incomplete) out.push(`${ev.unscored.length} criterion(s) could not be scored: ${ev.unscored.map((id) => titles[id] ?? id).join(", ")}.`);
  if (ev.cap_causes.length) out.push(`A critical criterion failed (${ev.cap_causes.map((id) => titles[id] ?? id).join(", ")}), so the verdict is Fail${ev.capped ? " and the score was capped at 40" : ""}.`);
  const unverified = uncheckedIds(ev.results);
  if (unverified.length) out.push(`Not verified: no quote was found in the answer for ${unverified.map((id) => titles[id] ?? id).join(", ")}. The total still counts ${unverified.length === 1 ? "that score" : "those scores"}.`);
  if (ev.low_confidence) out.push("Low confidence: the AI was unsure on several criteria.");
  return out;
}

export function agreementLine(ev: Evaluation): string | null {
  const a = ev.agreement;
  if (!a || a.reviewed === 0) return null;
  return `A person reviewed ${a.reviewed} criteri${a.reviewed === 1 ? "on" : "a"} and agreed with the AI on ${a.agreed}.`;
}

function rows(req: ScoreRequest, ev: Evaluation) {
  const byId = new Map(req.rubric.criteria.map((c) => [c.id, c]));
  return ev.results.flatMap((r) => {
    const c = byId.get(r.criterion_id);
    return c ? [{ c, r, outcome: outcomeOf(c, r), score: scoreText(c, r) }] : [];
  });
}

const when = (d: Date): string => d.toISOString().slice(0, 16).replace("T", " ") + " UTC";

export function toMarkdown(req: ScoreRequest, ev: Evaluation, date = new Date()): string {
  const titles = Object.fromEntries(req.rubric.criteria.map((c) => [c.id, c.title]));
  const L: string[] = [`# ${ev.rubric_name || "Rubriq report"}`, "", `**${headline(ev)}**`, ""];
  L.push(`Scored ${when(date)}${ev.meta ? ` · judge: ${ev.meta.judge}` : ""}`, "");
  for (const f of flags(ev, titles)) L.push(`> ${f}`);
  const ag = agreementLine(ev);
  if (ag) L.push(`> ${ag}`);
  if (L[L.length - 1] !== "") L.push("");
  L.push("| Criterion | Result | Score |", "|---|---|---|");
  const rs = rows(req, ev);
  for (const { c, outcome, score } of rs) L.push(`| ${c.title.replace(/\|/g, "\\|")}${c.critical ? " (critical)" : ""} | ${WORD[outcome]} | ${score} |`);
  L.push("");
  for (const { c, r, score } of rs) {
    const same = r.override !== null && r.override.score === r.score;
    L.push(`## ${c.title}`, "", `${score}${r.override ? (same ? " (reviewed by a person, who agreed with the AI)" : ` (changed by a person; the AI gave ${r.score ?? "no score"})`) : ""}`, "");
    if (r.override?.note) L.push(`Note: ${r.override.note}`, "");
    if (r.reason) L.push(r.reason, "");
    for (const e of r.evidence.filter((x) => x.verified)) L.push(`> ${e.quote.replace(/\n+/g, " ")}`);
    if (r.evidence.some((x) => x.verified)) L.push("");
  }
  L.push("## Answer", "", ...req.submission.answer.split("\n").map((l) => `> ${l}`), "");
  return `${L.join("\n")}\n`;
}

const CSS = `:root{color-scheme:light}*{box-sizing:border-box}body{font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1b2330;max-width:820px;margin:0 auto;padding:32px 20px}
h1{font-size:1.6rem;margin:0 0 4px}h2{font-size:1.05rem;margin:28px 0 8px}.big{font-size:1.2rem;font-weight:650}.muted{color:#5b6677;font-size:.875rem}
.note{border:1px solid #c9a227;background:#fff8e1;border-radius:8px;padding:8px 12px;margin:10px 0;font-size:.9rem}
table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{text-align:left;border-bottom:1px solid #dde2ea;padding:8px 6px;vertical-align:top}
.row{border:1px solid #dde2ea;border-radius:10px;padding:12px 14px;margin:10px 0;break-inside:avoid}.row h3{margin:0 0 2px;font-size:1rem}
blockquote{margin:6px 0;padding:2px 0 2px 12px;border-left:3px solid #2f5be0;color:#333}
.answer{white-space:pre-wrap;border:1px solid #dde2ea;border-radius:10px;padding:14px;background:#fafbfd}mark{background:#ffe27a;color:inherit;padding:0 1px}
@media print{body{padding:0}.answer{background:none}}`;

export function toHtml(req: ScoreRequest, ev: Evaluation, date = new Date()): string {
  const titles = Object.fromEntries(req.rubric.criteria.map((c) => [c.id, c.title]));
  const rs = rows(req, ev);
  const spans = evidenceSpans(req.submission.answer, ev.results);
  const answer = buildSegments(req.submission.answer, spans)
    .map((s) => (s.ids.length ? `<mark title="${esc(s.ids.map((id) => titles[id] ?? id).join(", "))}">${esc(s.text)}</mark>` : esc(s.text)))
    .join("");
  const notes = [...flags(ev, titles), ...(agreementLine(ev) ? [agreementLine(ev) as string] : [])].map((f) => `<p class="note">${esc(f)}</p>`).join("");
  const table = rs.map(({ c, outcome, score }) => `<tr><td>${esc(c.title)}${c.critical ? " <span class=\"muted\">(critical)</span>" : ""}</td><td>${WORD[outcome]}</td><td>${esc(score)}</td></tr>`).join("");
  const detail = rs
    .map(({ c, r, score }) => {
      const quotes = r.evidence.filter((e) => e.verified).map((e) => `<blockquote>${esc(e.quote)}</blockquote>`).join("");
      const same = r.override !== null && r.override.score === r.score;
      const lead = same ? "Reviewed by a person, who agreed with the AI." : `Changed by a person (the AI gave ${esc(String(r.score ?? "no score"))}).`;
      const changed = r.override ? `<p class="muted">${lead}${r.override.note ? ` Note: ${esc(r.override.note)}` : ""}</p>` : "";
      return `<div class="row"><h3>${esc(c.title)} <span class="muted">· ${esc(score)}</span></h3>${changed}<p>${esc(r.reason)}</p>${quotes}</div>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(ev.rubric_name || "Rubriq report")}</title><style>${CSS}</style></head><body>
<h1>${esc(ev.rubric_name || "Rubriq report")}</h1><p class="big">${esc(headline(ev))}</p><p class="muted">Scored ${esc(when(date))}${ev.meta ? ` · judge: ${esc(ev.meta.judge)}` : ""} · made with Rubriq</p>${notes}
<h2>Summary</h2><table><thead><tr><th>Criterion</th><th>Result</th><th>Score</th></tr></thead><tbody>${table}</tbody></table>
<h2>Details</h2>${detail}<h2>Answer</h2><div class="answer">${answer}</div></body></html>
`;
}
