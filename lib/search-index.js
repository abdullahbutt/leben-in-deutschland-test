/**
 * lib/search-index.js - search-index.json for the client-side search.
 * Moved out of build.js unchanged; build.js imports it.
 */
const fs = require('fs');
const path = require('path');
const { LANGS } = require('../languages');
const ROOT = path.join(__dirname, '..');

// ---------- Search index ----------
// Lightweight version of quiz-data for client-side search (~50KB vs 545KB).
// Contains id, German text, English text, Urdu text — no options/answers.
function generateSearchIndex() {
    const quizData = JSON.parse(fs.readFileSync(path.join(ROOT, 'quiz-data.json'), 'utf8'));
    const index = quizData.general.map(q => ({
        id:  q.id,
        de:  q.de  || '',
        en:  q.en  || '',
        ur:  q.ur  || '',
        ar:  q.ar  || '',
        // languages searched in their own text (LANGS[x].searchField) besides ur/ar
        ...Object.fromEntries(Object.values(LANGS).filter(L => L.enabled && L.searchField && !['ur', 'ar'].includes(L.code)).map(L => [L.code, q[L.code] || ''])),
        // precompute slug so search results link directly to the right page
        slug: (() => {
            const g = Math.ceil(q.id / 50);
            const s = (g - 1) * 50 + 1;
            const e = g * 50;
            return `questions-${String(s).padStart(3,'0')}-${String(e).padStart(3,'0')}`;
        })(),
    }));
    fs.writeFileSync(path.join(ROOT, 'search-index.json'), JSON.stringify(index));
    console.log(`✓ search-index.json written (${index.length} questions)`);
}

module.exports = { generateSearchIndex };
