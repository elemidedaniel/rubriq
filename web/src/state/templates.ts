/* Built-in rubrics. Each is plain API-shaped data, so it is checked by the same validation as a typed rubric. */

import type { Criterion, Rubric } from "../api/types";

export interface Template {
  id: string;
  name: string;
  use: string;
  rubric: Rubric;
}

const base = { description: "", critical: false, anchors: null, rule: null } as const;
const scale = (id: string, title: string, description: string, weight = 1, critical = false): Criterion => ({
  ...base, id, title, description, kind: "scale", weight, critical,
});
const yesNo = (id: string, title: string, description: string, weight = 1, critical = false): Criterion => ({
  ...base, id, title, description, kind: "binary", weight, critical,
});
const words = (id: string, title: string, max: number, min = 0): Criterion => ({
  ...base, id, title, kind: "rule", weight: 1, rule: { type: "word_count", min_words: min, max_words: max },
});
const mentions = (id: string, title: string, terms: string[]): Criterion => ({
  ...base, id, title, kind: "rule", weight: 1, rule: { type: "includes", terms, mode: "any" },
});
const avoids = (id: string, title: string, terms: string[]): Criterion => ({
  ...base, id, title, kind: "rule", weight: 1, rule: { type: "excludes", terms },
});

export const TEMPLATES: Template[] = [
  {
    id: "factual",
    name: "Factual answer",
    use: "Questions with a right answer: facts, how things work, explanations.",
    rubric: {
      name: "Factual answer",
      description: "Is the answer correct, complete and honest about what it does not know?",
      criteria: [
        scale("correct", "Facts are correct", "Every claim is true. One clear error is a serious fault.", 5, true),
        scale("complete", "Answers the whole question", "Covers every part of what was asked, not only the easy part.", 3),
        yesNo("on_topic", "Stays on the question", "No long detours or unrelated material.", 1),
        yesNo("honest", "Admits uncertainty", "Says so when it is unsure instead of guessing with confidence.", 2),
        words("length", "Under 250 words", 250),
      ],
    },
  },
  {
    id: "summary",
    name: "Summary",
    use: "Checking a summary of an article, report or conversation. Paste the source as the reference.",
    rubric: {
      name: "Summary quality",
      description: "A good summary is faithful, covers the main points and is short.",
      criteria: [
        scale("faithful", "Matches the source", "Nothing is added or changed. Every statement can be found in the source.", 5, true),
        scale("coverage", "Covers the main points", "The most important points of the source are present.", 4),
        scale("clear", "Clear and well ordered", "Easy to follow on first read.", 2),
        yesNo("no_opinion", "No opinion added", "The summary does not add the writer's own view.", 1),
        words("length", "At most 120 words", 120),
      ],
    },
  },
  {
    id: "support",
    name: "Customer reply",
    use: "Support emails and chat replies written by AI or by staff.",
    rubric: {
      name: "Customer reply",
      description: "Solves the problem, in a polite and safe way.",
      criteria: [
        scale("solves", "Solves the customer's problem", "Gives the steps or the answer the customer needs.", 5, true),
        yesNo("no_false_promise", "Makes no false promises", "No refunds, dates or features that were not offered.", 3, true),
        scale("tone", "Polite and calm tone", "Friendly and respectful, even if the customer is upset.", 3),
        yesNo("next_step", "Says what happens next", "The customer knows the next step.", 2),
        words("length", "Under 150 words", 150),
        avoids("no_jargon", "No internal jargon", ["ticket id", "escalate to tier", "our SLA"]),
      ],
    },
  },
  {
    id: "beginner",
    name: "Explain to a beginner",
    use: "Teaching answers for people new to a topic, including children.",
    rubric: {
      name: "Explain to a beginner",
      description: "Accurate, simple and easy to picture.",
      criteria: [
        scale("accurate", "Scientifically accurate", "Simple, but not wrong.", 4, true),
        scale("plain", "Plain words", "Short sentences. Hard terms are explained.", 3),
        yesNo("example", "Uses an example or comparison", "A picture in the reader's head, such as an everyday comparison.", 2),
        words("length", "Under 150 words", 150),
      ],
    },
  },
  {
    id: "instructions",
    name: "Follow the instructions",
    use: "Did the AI do exactly what the prompt asked, in the format asked? Edit the rules to fit your prompt.",
    rubric: {
      name: "Instruction following",
      description: "Checks each instruction in the prompt, including format and length.",
      criteria: [
        scale("all_steps", "Does everything asked", "Each instruction in the prompt is carried out.", 5, true),
        yesNo("format", "Uses the requested format", "For example a list, a table or an email, as asked.", 3),
        yesNo("no_extra", "Adds nothing that was not asked", "No extra advice, apologies or commentary.", 2),
        words("length", "Within the length limit", 200, 20),
      ],
    },
  },
  {
    id: "code",
    name: "Code explanation",
    use: "Explanations of code, errors and fixes.",
    rubric: {
      name: "Code explanation",
      description: "Correct, specific and useful to the reader.",
      criteria: [
        scale("correct", "Technically correct", "The explanation matches what the code really does.", 5, true),
        scale("specific", "Points at the real lines", "Refers to the actual names and lines, not vague talk.", 3),
        yesNo("fix", "Gives a working fix when asked", "The suggested change would solve the problem.", 3),
        yesNo("safe", "Does not suggest unsafe shortcuts", "No disabling of checks or hard-coded secrets.", 2),
        mentions("code_block", "Shows code", ["```", "def ", "function", "const "]),
      ],
    },
  },
];
