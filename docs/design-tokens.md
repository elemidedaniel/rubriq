# Design tokens

The tokens live in one file: `web/src/styles/tokens.css`. Nothing else in the app may hard-code a colour, a font, a radius or a shadow. Tailwind reads the tokens through `web/src/index.css`.

## Feel

Calm and editorial, like a good writing tool. Warm paper-like light theme, deep neutral dark theme. One accent colour (ink blue). Meaning is carried by words and icons as well as colour.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--rq-bg` | #FAFAF7 | #121211 | Page background |
| `--rq-surface` | #FFFFFF | #1A1A18 | Cards and panels |
| `--rq-surface-2` | #F3F2EE | #232321 | Inset areas, table stripes |
| `--rq-border` | #E4E2DB | #33332F | Decorative dividers |
| `--rq-border-strong` | #8A8880 | #7C7B73 | Input outlines (3:1 or better) |
| `--rq-text` | #1B1B18 | #F1F0EA | Main text |
| `--rq-text-muted` | #5F5E57 | #A9A89F | Secondary text |
| `--rq-accent` | #2B4BD6 | #8FA4FF | Links, focus ring, primary actions |
| `--rq-accent-contrast` | #FFFFFF | #0E1230 | Text on the accent colour |
| `--rq-pass` | #1F7A4D | #5FD39B | Passed criteria |
| `--rq-warn` | #8F5200 | #F0B35A | Uncertain, unverified, unsupported |
| `--rq-fail` | #B42318 | #FF8A7A | Failed criteria |
| `--rq-highlight` | #FFF0B8 | #4A3F10 | Evidence highlight in the answer |

**Accessibility rule.** Every text colour on every background it appears on meets WCAG AA (4.5:1 for text, 3:1 for input outlines). `tests/test_design_tokens.py` checks all pairs in both themes and fails the build if a change breaks one.

**Theme rule.** Light is the default. Dark follows the system unless the user picks a theme. The explicit dark block and the system-dark block must stay identical; a test checks this.

## Type

- **Sans:** Inter Variable. **Mono:** JetBrains Mono Variable (for quotes and scores). Both are bundled with the app, so nothing loads from a third-party server.
- Scale: 12, 13, 15 (body), 17, 20, 26, 34 px.
- Body line height 1.55. Headings are tighter.

## Shape, depth and motion

- Radius: 6 (small controls), 10 (cards), 16 (panels).
- One shadow style, very soft, defined per theme.
- Motion: 120 ms and 200 ms with one easing curve. Turned off for people who ask for reduced motion.

## Spacing and layout

- 4 px base unit (Tailwind default).
- Desktop: three panels (rubric, answer, results). Under 1024 px they stack and become tabs in Phase 4.
- Maximum content width 1400 px with 16 px side gutters on phones and 24 px above that.
