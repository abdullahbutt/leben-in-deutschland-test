# Contributing

Thank you for helping improve these citizenship test materials! Contributions of all kinds are welcome — from fixing a typo to flagging an outdated answer.

## Ways to contribute

- **Fix errors** — wrong answers, incorrect translations, or outdated information
- **Improve translations** — better wording for questions or explanations in any of the 8 languages
- **Flag outdated answers** — officeholders (Chancellor, Minister-Presidents) change with elections; please report if an answer is no longer correct
- **Add missing explanations** — if a question lacks context or background, improvements are welcome
- **Report issues** — something confusing or missing? Open an issue and describe it

## How to contribute

1. **Fork** this repository
2. **Edit the right file** on the `html` branch (see [Where the content lives](#where-the-content-lives)); never edit the generated pages in `en/`, `de/`, `ur/` and so on
3. **Make your changes** in your forked copy
4. **Submit a Pull Request** with a clear description of what you changed and why

For small fixes (typos, broken links), a Pull Request is enough. For larger changes, please open an **Issue** first to discuss before investing time in it.

## Guidelines

- Always reference the official BAMF question number (e.g. Q14, Q96) when reporting or fixing an answer
- Keep the bilingual format consistent — each question should have both German and the translation
- For outdated officeholder answers, link to an official source confirming the change
- Maintain the existing file naming convention (`questions-001-050.md`, state files like `bayern.md` etc.)

## Reporting outdated answers

This is the most valuable contribution you can make. If you spot an answer that has changed due to an election or policy update:

1. Open an **Issue** with the title: `Outdated answer: Q[number]`
2. Include the question number, current answer in the repo, and the correct updated answer with a source link

## Where the content lives

| Language | Files |
|---|---|
| English, Urdu, Arabic | markdown in `sources/english`, `sources/urdu`, `sources/arabic` |
| German | `de-explanations.json` (explanations); questions come from the markdown |
| Turkish, Russian | `tr-*.json`, `ru-*.json`; state questions in `state-questions.json` |
| German, Turkish, Russian (state explanations) | `state-explanations.json` |
| Ukrainian, Persian | `uk-*.json`, `fa-*.json` |
| Interface texts | `locales/` (quiz: `locales/quiz.json`), `strings.js`, `lib/data/` |

## Developing the site

```bash
npm install
npm run build            # regenerate everything; only changed pages are rewritten
npm run release          # same, with today's date on every page; use it before a push to the live site
npm test                 # question data and the quiz, run in jsdom (tests/)
```

Run the release build and the tests before every push and commit the generated files; GitHub Pages deploys the `html` branch.

| Path | Purpose |
|---|---|
| `build.js`, `lib/` | Generate the pages, `quiz-data/<lang>.json`, `search-index.json`, `sitemap.xml` and `sw.js` |
| `src/` | All client CSS and JavaScript, minified into `assets/` with content-hashed URLs |
| `languages.js` | Registry of languages; an unfinished language stays `enabled: false` and appears nowhere |
| `sources/official-catalog.json` | Official German wording and option order that the tests compare with |

- The build stops if an enabled language is incomplete; `node build.js --report` lists the gaps.
- When the BAMF publishes a new catalogue, update `sources/official-catalog.json` first; `npm run check` then lists every question that no longer matches.
- After using a new Bootstrap class, run `node tools/trim-bootstrap.js` before the build.
- After adding a language with a new flag, run `node tools/trim-flags.js`.
- After adding or changing a question image, run `python tools/make-webp.py` (needs Pillow).
- The logo on the pages (`icons/logo-96.webp`, `icons/logo-256.webp`) is made from `icons/1254.png`. After changing the icon, run `python tools/make-logo.py` (needs Pillow).
- State questions share the numbers 301–310 in all 16 states, so progress is stored per state (`<state>-<n>`).

---

Danke / شکریہ 🇩🇪🇵🇰
