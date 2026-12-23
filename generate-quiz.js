#!/usr/bin/env node
/**
 * generate-quiz.js
 * Merges the English, Urdu and Arabic markdown with the JSON dictionaries into quiz-data.json.
 * Called automatically by build.js main().
 *
 * Output: quiz-data.json at project root.
 * Structure:
 *   { version, general: [...], states: { slug: { name_*, questions: [...] } } }
 */

'use strict';
const fs   = require('fs');
const path = require('path');

const { LANGS } = require('./languages');

const ROOT       = __dirname;
// Languages whose texts come from <code>-*.json dictionaries (de, tr, ru, ...).
const DICT_LANGS = Object.values(LANGS).filter(L => L.kind === 'dictionary' && L.enabled).map(L => L.code);
// state titles per language, from locales/<code>.json (used for languages without inline names)
const LOCALE_TITLES = {};
for (const L of Object.values(LANGS)) {
    try { LOCALE_TITLES[L.code] = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${L.code}.json`), 'utf8')).titles; }
    catch (e) { /* no locale file */ }
}
const SRC_EN     = path.join(ROOT, 'sources', 'english');
const SRC_UR     = path.join(ROOT, 'sources', 'urdu');
const SRC_AR     = path.join(ROOT, 'sources', 'arabic');

// ─── Extra-language explanations (de / tr / ru) ──────────────────────────────
// These live in JSON dictionaries next to build.js rather than in markdown branches.
function loadJson(name) {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8')); }
    catch (e) { return {}; }
}
const EXTRA_EXPL = Object.fromEntries(DICT_LANGS.map(l => [l, loadJson(`${l}-explanations.json`)]));
const STATE_EXPL = loadJson('state-explanations.json');

// Turkish / Russian question + option text (index-aligned with the English options)
const EXTRA_Q = Object.fromEntries(DICT_LANGS.map(l => [l, loadJson(`${l}-questions.json`)]));
const STATE_Q = loadJson('state-questions.json');   // STATE_Q[slug][301] = { tr: {q, opts}, ru: {q, opts} }
// languages with their own state files (<lang>-state-questions.json / -state-explanations.json)
for (const code of DICT_LANGS.concat(Object.values(LANGS).filter(L => L.kind === 'dictionary').map(L => L.code))) {
    const sq = loadJson(`${code}-state-questions.json`);
    const se = loadJson(`${code}-state-explanations.json`);
    for (const [slug, items] of Object.entries(sq)) {
        for (const [n, v] of Object.entries(items)) ((STATE_Q[slug] = STATE_Q[slug] || {})[n] = STATE_Q[slug][n] || {})[code] = v;
    }
    for (const [slug, items] of Object.entries(se)) {
        for (const [n, v] of Object.entries(items)) ((STATE_EXPL[slug] = STATE_EXPL[slug] || {})[n] = STATE_EXPL[slug][n] || {})[code] = v;
    }
}

// { tr, ru } question text for a general question, or {} if missing
function extraQuestionText(id) {
    const out = {};
    for (const l of DICT_LANGS) {
        const e = EXTRA_Q[l][String(id)];
        if (e && e.q) out[l] = e.q;
    }
    return out;
}
// { tr, ru } option text for option index i of a general question
function extraOptionText(id, i) {
    const out = {};
    for (const l of DICT_LANGS) {
        const e = EXTRA_Q[l][String(id)];
        if (e && e.opts && e.opts[i]) out[l] = e.opts[i];
    }
    return out;
}
function extraStateQuestionText(slug, num) {
    const e = (STATE_Q[slug] || {})[String(num)] || {};
    const out = {};
    for (const l of DICT_LANGS) if (e[l] && e[l].q) out[l] = e[l].q;
    return out;
}
function extraStateOptionText(slug, num, i) {
    const e = (STATE_Q[slug] || {})[String(num)] || {};
    const out = {};
    for (const l of DICT_LANGS) if (e[l] && e[l].opts && e[l].opts[i]) out[l] = e[l].opts[i];
    return out;
}

// { exp_de, exp_tr, exp_ru } for a general question id (only languages that have text)
function extraGeneralExp(id) {
    const out = {};
    for (const l of DICT_LANGS) {
        const t = EXTRA_EXPL[l][String(id)];
        if (t) out['exp_' + l] = t;
    }
    return out;
}
// Same for a state question: STATE_EXPL[slug][301] = { de, tr, ru }
function extraStateExp(slug, num) {
    const e = (STATE_EXPL[slug] || {})[String(num)] || {};
    const out = {};
    for (const l of DICT_LANGS) if (e[l]) out['exp_' + l] = e[l];
    return out;
}

// ─── Markdown parser ─────────────────────────────────────────────────────────

/**
 * Pre-process markdown to join table rows that span multiple lines.
 * Some questions in the source have a blank line inside a | ... | cell
 * (e.g. Q63's correct answer spans 3 lines). This collapses them into
 * single lines before the regex parser runs.
 */
function normalizeTableRows(content) {
    const lines = content.split('\n');
    const result = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // A table row starts with | but an incomplete one doesn't end with |
        if (line.startsWith('|') && !line.trimEnd().endsWith('|')) {
            let combined = line;
            while (i + 1 < lines.length) {
                i++;
                const next = lines[i].trim();
                if (next === '') continue; // skip blank lines inside the cell
                combined += ' ' + next;
                if (combined.trimEnd().endsWith('|')) break;
            }
            result.push(combined);
        } else {
            result.push(line);
        }
    }
    return result.join('\n');
}

/**
 * Parse questions from a markdown file.
 * Returns: [{ id, de, translated, options: [{de,translated}], correct, explanation }]
 *   `translated` is English, Urdu or Arabic depending on which file is parsed.
 */
function parseMd(filePath) {
    const raw     = fs.readFileSync(filePath, 'utf8');
    const content = normalizeTableRows(raw);  // fix multi-line table rows first
    const questions = [];

    // Split on question headers so each block starts with "### Question N" or "### سوال N"
    const rawBlocks = content.split(/(?=###\s+(?:Question|سوال)\s+\d+)/);

    for (const block of rawBlocks) {
        // Question number
        const numM = block.match(/###\s+(?:Question|سوال)\s+(\d+)/);
        if (!numM) continue;
        const id = parseInt(numM[1], 10);

        // German text (line after 🇩🇪)
        const deM = block.match(/\*\*🇩🇪(?:\s*Deutsch:)?\*\*\s*([^\n]+)/);
        const de = deM ? deM[1].trim() : '';

        // Optional image: ![...](path) — path is relative to the language
        // subfolder (e.g. "../images/21.png"); normalize to be relative to
        // the site root ("images/21.png") for use in quiz-data.json.
        const imgM = block.match(/!\[[^\]]*\]\(([^)]+)\)/);
        const image = imgM ? imgM[1].replace(/^(\.\.\/)+/, '') : undefined;

        // Translated text (line after 🇬🇧 or 🇵🇰 or 🇸🇦)
        const trM = block.match(/\*\*(?:🇬🇧|🇵🇰|🇸🇦)(?:[^*]*)?\*\*\s*([^\n]+)/);
        const translated = trM ? trM[1].trim() : '';

        // Table rows: | ○/✅ | **option** | **option** |
        const options  = [];
        let correct = -1;
        // Match rows that have ○ or ✅ as first cell
        const rowRe = /^\|\s*(✅|○)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|$/gm;
        let rm;
        while ((rm = rowRe.exec(block)) !== null) {
            const isCorrect = rm[1] === '✅';
            const c1 = rm[2].trim().replace(/^\*+|\*+$/g, '').trim(); // strip bold markers
            const c2 = rm[3].trim().replace(/^\*+|\*+$/g, '').trim();
            if (isCorrect) correct = options.length;
            options.push({ de: c1, translated: c2 });
        }

        if (options.length !== 4 || correct === -1) {
            throw new Error(`${path.relative(ROOT, filePath)}: question ${id} needs 4 options and one ✅`);
        }

        // Explanation from blockquote
        const explM = block.match(/^>\s*\*\*📝(?:[^*]*)?\*\*\s*([\s\S]*?)(?=\n---|###|$)/m);
        const explanation = explM
            ? explM[1].replace(/^>\s*/gm, '').replace(/\*\*/g, '').trim()
            : '';

        questions.push({ id, de, translated, options, correct, explanation, image });
    }

    return questions;
}

// The Urdu/Arabic twin of an English question; a missing one stops the build.
function need(map, id, dir) {
    const q = map.get(id);
    if (!q) throw new Error(`sources/${dir}: question ${id} is missing`);
    return q;
}

// ─── General questions (merge en + ur + ar by id) ─────────────────────────────────

function buildGeneral() {
    const files = [
        'questions-001-050.md',
        'questions-051-100.md',
        'questions-101-150.md',
        'questions-151-200.md',
        'questions-201-250.md',
        'questions-251-300.md',
    ];

    const allEn = [];
    const allUr = [];
    const allAr = [];

    for (const f of files) {
        allEn.push(...parseMd(path.join(SRC_EN, f)));
        allUr.push(...parseMd(path.join(SRC_UR, f)));
        allAr.push(...parseMd(path.join(SRC_AR, f)));
    }

    const urMap = new Map(allUr.map(q => [q.id, q]));
    const arMap = new Map(allAr.map(q => [q.id, q]));

    const merged = allEn
        .map(enQ => {
            const urQ = need(urMap, enQ.id, 'urdu');
            const arQ = need(arMap, enQ.id, 'arabic');
            return {
                id:             enQ.id,
                de:             enQ.de,
                en:             enQ.translated,
                ur:             urQ.translated,
                ar:             arQ.translated,
                ...extraQuestionText(enQ.id),
                ...(enQ.image ? { image: enQ.image } : {}),
                options:        enQ.options.map((opt, i) => ({
                    de: opt.de,
                    en: opt.translated,
                    ur: urQ.options[i].translated,
                    ar: arQ.options[i].translated,
                    ...extraOptionText(enQ.id, i),
                })),
                correct:        enQ.correct,
                exp_en:         enQ.explanation,
                exp_ur:         urQ.explanation,
                exp_ar:         arQ.explanation,
                ...extraGeneralExp(enQ.id),
            };
        })
        .sort((a, b) => a.id - b.id);

    console.log(`  parsed ${merged.length} general questions`);
    return merged;
}

// ─── State questions ─────────────────────────────────────────────────────────

function buildStates() {
    const stateMeta = {
        'baden-wuerttemberg': { name_de: 'Baden-Württemberg',    name_en: 'Baden-Württemberg',    name_ur: 'باڈن ورٹمبرگ',           name_ar: 'بادن-فورتمبرغ', name_tr: 'Baden-Württemberg', name_ru: 'Баден-Вюртемберг'          },
        'bayern':             { name_de: 'Bayern',               name_en: 'Bavaria (Bayern)',     name_ur: 'باویریا',                  name_ar: 'بافاريا', name_tr: 'Bavyera (Bayern)', name_ru: 'Бавария'                 },
        'berlin':             { name_de: 'Berlin',               name_en: 'Berlin',               name_ur: 'برلن',                     name_ar: 'برلين', name_tr: 'Berlin', name_ru: 'Берлин'                   },
        'brandenburg':        { name_de: 'Brandenburg',          name_en: 'Brandenburg',          name_ur: 'برانڈنبرگ',               name_ar: 'براندنبورغ', name_tr: 'Brandenburg', name_ru: 'Бранденбург'              },
        'bremen':             { name_de: 'Bremen',               name_en: 'Bremen',               name_ur: 'بریمن',                    name_ar: 'بريمن', name_tr: 'Bremen', name_ru: 'Бремен'                   },
        'hamburg':            { name_de: 'Hamburg',              name_en: 'Hamburg',              name_ur: 'ہیمبرگ',                   name_ar: 'هامبورغ', name_tr: 'Hamburg', name_ru: 'Гамбург'                 },
        'hessen':             { name_de: 'Hessen',               name_en: 'Hesse (Hessen)',       name_ur: 'ہیسن',                     name_ar: 'هيسن', name_tr: 'Hessen', name_ru: 'Гессен'                    },
        'mecklenburg-vorpommern': { name_de: 'Mecklenburg-Vorpommern', name_en: 'Mecklenburg-Vorpommern', name_ur: 'میکلنبرگ-فورپومرن', name_ar: 'مكلنبورغ-فوربومرن', name_tr: 'Mecklenburg-Vorpommern', name_ru: 'Мекленбург-Передняя Померания'    },
        'niedersachsen':      { name_de: 'Niedersachsen',        name_en: 'Lower Saxony',         name_ur: 'نیڈرزاخسن',               name_ar: 'سكسونيا السفلى', name_tr: 'Aşağı Saksonya (Niedersachsen)', name_ru: 'Нижняя Саксония'          },
        'nordrhein-westfalen':{ name_de: 'Nordrhein-Westfalen',  name_en: 'North Rhine-Westphalia',name_ur: 'نارڈرائن ویسٹ فالن',    name_ar: 'شمال الراين-وستفاليا', name_tr: 'Kuzey Ren-Vestfalya', name_ru: 'Северный Рейн-Вестфалия'    },
        'rheinland-pfalz':    { name_de: 'Rheinland-Pfalz',     name_en: 'Rhineland-Palatinate', name_ur: 'رائن لینڈ-فالز',          name_ar: 'راينلاند-بفالتس', name_tr: 'Rheinland-Pfalz', name_ru: 'Рейнланд-Пфальц'         },
        'saarland':           { name_de: 'Saarland',            name_en: 'Saarland',             name_ur: 'زارلینڈ',                 name_ar: 'زارلاند', name_tr: 'Saarland', name_ru: 'Саар'                 },
        'sachsen':            { name_de: 'Sachsen',              name_en: 'Saxony (Sachsen)',     name_ur: 'زاخسن',                   name_ar: 'ساكسونيا', name_tr: 'Saksonya (Sachsen)', name_ru: 'Саксония'                },
        'sachsen-anhalt':     { name_de: 'Sachsen-Anhalt',      name_en: 'Saxony-Anhalt',        name_ur: 'زاخسن-انہالٹ',            name_ar: 'ساكسونيا-أنهالت', name_tr: 'Saksonya-Anhalt', name_ru: 'Саксония-Анхальт'        },
        'schleswig-holstein': { name_de: 'Schleswig-Holstein',   name_en: 'Schleswig-Holstein',   name_ur: 'شلیسوگ-ہولسٹائن',        name_ar: 'شليسفيغ-هولشتاين', name_tr: 'Schleswig-Holstein', name_ru: 'Шлезвиг-Гольштейн'       },
        'thueringen':         { name_de: 'Thüringen',           name_en: 'Thuringia (Thüringen)', name_ur: 'تھیورنگن',               name_ar: 'تورينغن', name_tr: 'Türingya (Thüringen)', name_ru: 'Тюрингия'                 },
    };

    const states = {};
    for (const [slug, meta] of Object.entries(stateMeta)) {
        const questions = buildStateQuestionsFromMd(slug);
        states[slug] = {
            slug,
            // every name_<lang> the metadata carries (de, en, ur, ar, tr, ru, ...)
            ...Object.fromEntries(Object.entries(meta).filter(([k]) => k.startsWith('name_'))),
            // languages defined by a locale file use its state titles as their quiz names
            ...Object.fromEntries(DICT_LANGS
                .filter(l => !('name_' + l in meta) && LOCALE_TITLES[l] && LOCALE_TITLES[l][slug])
                .map(l => ['name_' + l, LOCALE_TITLES[l][slug]])),
            questions,
        };
        console.log(`  state: ${slug} (${questions.length} questions)`);
    }
    return states;
}

// Merge sources/{english,urdu,arabic}/{slug}.md with the dictionaries.
// A missing file or question stops the build: nothing is ever invented.
function buildStateQuestionsFromMd(slug) {
    const [enQs, urQs, arQs] = [SRC_EN, SRC_UR, SRC_AR].map(dir => parseMd(path.join(dir, `${slug}.md`)));
    const urMap = new Map(urQs.map(q => [q.id, q]));
    const arMap = new Map(arQs.map(q => [q.id, q]));

    return enQs
        .map(enQ => {
            const urQ = need(urMap, enQ.id, 'urdu');
            const arQ = need(arMap, enQ.id, 'arabic');
            return {
                id:      `${slug}-${enQ.id}`,
                de:      enQ.de,
                en:      enQ.translated,
                ur:      urQ.translated,
                ar:      arQ.translated,
                ...extraStateQuestionText(slug, enQ.id),
                ...(enQ.image ? { image: enQ.image } : {}),
                options: enQ.options.map((opt, i) => ({
                    de: opt.de,
                    en: opt.translated,
                    ur: urQ.options[i].translated,
                    ar: arQ.options[i].translated,
                    ...extraStateOptionText(slug, enQ.id, i),
                })),
                correct: enQ.correct,
                exp_en:  enQ.explanation,
                exp_ur:  urQ.explanation,
                exp_ar:  arQ.explanation,
                ...extraStateExp(slug, enQ.id),
            };
        })
        .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

// ─── Main ─────────────────────────────────────────────────────────────────────

function generateQuizData() {
    console.log('\n[quiz-data]');
    const general = buildGeneral();
    const states  = buildStates();

    const outPath = path.join(ROOT, 'quiz-data.json');
    const todaysDate = new Date().toISOString().slice(0, 10);

    // Only stamp today's date if the actual question data changed —
    // otherwise re-running the build on a new day would touch this file
    // (and every page's embedded quiz-data reference) for no real reason.
    const existing = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : null;
    let existingVersion = null;
    if (existing) {
        try { existingVersion = JSON.parse(existing).version; } catch (e) { /* ignore */ }
    }
    const candidateOldDated = JSON.stringify({ version: existingVersion || todaysDate, general, states }, null, 2);
    const normalize = (s) => s.replace(/\r\n/g, '\n');

    let finalOutput;
    if (existing && existingVersion && normalize(candidateOldDated) === normalize(existing)) {
        finalOutput = existing; // truly unchanged — keep the file exactly as-is
        console.log(`· quiz-data.json unchanged (still version ${existingVersion})`);
    } else {
        finalOutput = JSON.stringify({ version: todaysDate, general, states }, null, 2);
        fs.writeFileSync(outPath, finalOutput);
        const kb = Math.round(fs.statSync(outPath).size / 1024);
        console.log(`✓ quiz-data.json written (${general.length} general, ${Object.keys(states).length} states, ${kb} KB)`);
    }
}

module.exports = { generateQuizData };
