/**
 * lib/language-checks.js - merging locale files into the shared tables, the phrase coverage report and the language completeness check.
 * Moved out of build.js unchanged; build.js imports it.
 */
const fs = require('fs');
const path = require('path');
const { LANGS } = require('../languages');
const { t, STR } = require('../strings');
const { checkLanguages } = require('../check-languages');
const { STATE_SUBHEADING_LABELS, TITLES } = require('./data/titles');
const { UI } = require('./data/ui');
const { META_DESCS, STATE_INTROS, META_DESC_TEMPLATES } = require('./data/seo');
const { A11Y } = require('./data/a11y');
const { INDEX_INTRO, INDEX_HEADINGS } = require('./data/index-page');
const { DICT, LOCALES, PHRASES, PHRASE_HITS, STATE_EXPLANATIONS, STATE_QUESTIONS } = require('./dictionaries');
const { ORDERED_ALL } = require('./site');
const ROOT = path.join(__dirname, '..');

// A locale file can carry the language's own tables (ui, titles, indexIntro, indexHeadings,
// a11y, stateSubheadings, stateIntros, metaDesc); merge them into the shared tables.
function mergeLocaleTables() {
    const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    for (const [code, loc] of Object.entries(LOCALES)) {
        if (loc.ui) UI[code] = loc.ui;
        if (loc.titles) TITLES[code] = loc.titles;
        if (loc.indexIntro) INDEX_INTRO[code] = loc.indexIntro;
        if (loc.indexHeadings) INDEX_HEADINGS[code] = loc.indexHeadings;
        if (loc.a11y) A11Y[code] = loc.a11y;
        if (loc.stateSubheadings) STATE_SUBHEADING_LABELS[code] = loc.stateSubheadings;
        if (loc.stateIntros) {
            for (const [slug, text] of Object.entries(loc.stateIntros)) (STATE_INTROS[slug] = STATE_INTROS[slug] || {})[code] = text;
        }
        if (loc.metaDesc) {
            META_DESC_TEMPLATES[code] = {
                index: loc.metaDesc.index,
                range: (a, b) => fill(loc.metaDesc.range, { a, b }),
                state: (t) => fill(loc.metaDesc.state, { t }),
                other: loc.metaDesc.other ? (t) => fill(loc.metaDesc.other, { t }) : null,
            };
        }
    }
}
mergeLocaleTables();

// After building: a phrase that matched a page but has no translation for that language
// would leave English on the page (error); phrases no page uses any more are only reported.
function reportPhraseCoverage() {
    let bad = 0;
    const used = new Set();
    for (const [lang, hits] of Object.entries(PHRASE_HITS)) {
        for (const i of hits) {
            used.add(i);
            if (LOCALES[lang].phrases[i] == null) {
                bad++;
                console.error(`✗ [${lang}] phrase ${i} is used on pages but untranslated: ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'phrases.json'), 'utf8'))[i].en)}`);
            }
        }
    }
    const unused = PHRASES.length - used.size;
    console.log(`✓ phrase table: ${used.size} of ${PHRASES.length} phrases used by pages${unused ? ` (${unused} no longer match any page)` : ''}`);
    if (process.argv.includes('--phrase-stats')) {
        console.log('  used ids: ' + [...used].sort((a, b) => a - b).join(' '));
    }
    if (bad) process.exit(1);
}

function runLanguageChecks() {
    const ctx = { LANGS, UI, TITLES, STATE_INTROS, META_DESCS, META_DESC_TEMPLATES, A11Y,
        STATE_SUBHEADING_LABELS, INDEX_INTRO, INDEX_HEADINGS, STR, PHRASES, LOCALES, DICT,
        ORDERED_ALL, STATE_EXPLANATIONS, STATE_QUESTIONS };
    const report = process.argv.includes('--report');
    const result = checkLanguages(ctx, { all: report });
    let bad = 0;
    for (const [code, problems] of Object.entries(result)) {
        if (report) {
            console.log(`\n[${code}] ${LANGS[code].enabled ? 'enabled' : 'DISABLED'} — ${problems.length ? problems.length + ' gaps' : 'complete'}`);
            problems.forEach(p => console.log('  ✗ ' + p));
        } else if (problems.length) {
            bad += problems.length;
            console.error(`\n✗ Language "${code}" is enabled but incomplete:`);
            problems.forEach(p => console.error('  - ' + p));
        }
    }
    if (report) process.exit(0);
    if (bad) { console.error('\nFix the gaps above or set enabled:false for that language in languages.js.'); process.exit(1); }
}

module.exports = { mergeLocaleTables, reportPhraseCoverage, runLanguageChecks };
