/**
 * lib/dictionaries.js - per-language dictionaries, locale files, the phrase table and the state-question texts (loaded once).
 * Moved out of build.js unchanged; build.js imports it.
 */
const fs = require('fs');
const path = require('path');
const { LANGS } = require('../languages');
const ROOT = path.join(__dirname, '..');

// Per-language dictionaries (de, tr, ru, ...): explanations and question translations,
// plus the locale file (phrase table, labels). All driven by the language registry.
const DICT = {};
const LOCALES = {};
const PHRASE_HITS = {}; // lang -> Set of phrase ids that matched at least one page
const PHRASES = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'phrases.json'), 'utf8'))
    .map(p => ({ id: p.id, re: new RegExp(p.re, p.flags) }));
function readJsonIfExists(file) {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); } catch (e) { return {}; }
}
for (const L of Object.values(LANGS)) {
    if (L.kind !== 'dictionary') continue;
    DICT[L.code] = {
        explanations: readJsonIfExists(`${L.code}-explanations.json`),
        questions: readJsonIfExists(`${L.code}-questions.json`),
    };
    const locFile = path.join(ROOT, 'locales', `${L.code}.json`);
    if (fs.existsSync(locFile)) LOCALES[L.code] = JSON.parse(fs.readFileSync(locFile, 'utf8'));
    if (L.enabled) console.log(`[${L.code}] ${Object.keys(DICT[L.code].explanations).length} explanations, ${Object.keys(DICT[L.code].questions).length} questions`);
}

// State-question explanations (DE/TR/RU) — keyed by [state_slug][qid][lang]
// because the same numeric id (301-310) means different content per state.
let STATE_EXPLANATIONS = {};
try {
    STATE_EXPLANATIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'state-explanations.json'), 'utf8'));
    const total = Object.values(STATE_EXPLANATIONS).reduce((sum, qs) => sum + Object.keys(qs).length, 0);
    console.log(`[state-explanations] loaded ${total} state-question entries`);
} catch(e) { /* file optional */ }

// State-question text + options (DE/TR/RU) — same [state_slug][qid][lang]
// keying as STATE_EXPLANATIONS, since ids 301-310 repeat across all 16 states
// with different content. Each entry is { q, opts: [4 strings] }.
let STATE_QUESTIONS = {};
try {
    STATE_QUESTIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'state-questions.json'), 'utf8'));
    const total = Object.values(STATE_QUESTIONS).reduce((sum, qs) => sum + Object.keys(qs).length, 0);
    console.log(`[state-questions] loaded ${total} state-question translation entries`);
} catch(e) { /* file optional */ }

// Languages added after the shared files above keep their state texts in their own files:
// <lang>-state-questions.json  {slug: {301: {q, opts}}}   and
// <lang>-state-explanations.json {slug: {301: "text"}}  -> merged into the tables above.
for (const L of Object.values(LANGS)) {
    if (L.kind !== 'dictionary') continue;
    const sq = readJsonIfExists(`${L.code}-state-questions.json`);
    const se = readJsonIfExists(`${L.code}-state-explanations.json`);
    for (const [slug, items] of Object.entries(sq)) {
        for (const [n, v] of Object.entries(items)) ((STATE_QUESTIONS[slug] = STATE_QUESTIONS[slug] || {})[n] = STATE_QUESTIONS[slug][n] || {})[L.code] = v;
    }
    for (const [slug, items] of Object.entries(se)) {
        for (const [n, v] of Object.entries(items)) ((STATE_EXPLANATIONS[slug] = STATE_EXPLANATIONS[slug] || {})[n] = STATE_EXPLANATIONS[slug][n] || {})[L.code] = v;
    }
}

module.exports = { DICT, LOCALES, PHRASE_HITS, PHRASES, STATE_EXPLANATIONS, STATE_QUESTIONS };
