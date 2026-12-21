/* The built-in example: the same rubric and answer as examples/ in the repository. */

import type { Rubric } from "./api/types";

export const EXAMPLE_QUESTION = "Why is the sky blue?";
export const EXAMPLE_ANSWER =
  "The sky looks blue because sunlight is made of many colours. When it enters the air, the small molecules scatter blue light much more than red light. That scattered blue light reaches your eyes from every direction, so the whole sky looks blue. At sunset the light travels through more air, so the blue is scattered away and we see orange and red.";

export const EXAMPLE_RUBRIC: Rubric = {
  name: "Explain it to a 10-year-old",
  description: "Checks a short science explanation written for a child.",
  criteria: [
    { id: "accurate", title: "Scientifically accurate", description: "The explanation names the real cause and contains no false statements.", kind: "scale", weight: 3, critical: true, anchors: null, rule: null },
    { id: "age", title: "Suitable for a 10-year-old", description: "Plain words and short sentences. Hard terms are explained.", kind: "scale", weight: 2, critical: false, anchors: null, rule: null },
    { id: "length", title: "Under 120 words", description: "", kind: "rule", weight: 1, critical: false, anchors: null, rule: {"type": "word_count", "min_words": 0, "max_words": 120} },
    { id: "mentions_scatter", title: "Mentions scattering", description: "", kind: "rule", weight: 1, critical: false, anchors: null, rule: {"type": "includes", "terms": ["scatter"], "mode": "all"} },
    { id: "analogy", title: "Uses an everyday comparison", description: "", kind: "binary", weight: 1, critical: false, anchors: null, rule: null },
  ],
};
