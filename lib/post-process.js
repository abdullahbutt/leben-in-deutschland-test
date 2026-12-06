/**
 * lib/post-process.js - HTML post-processing of generated pages: flags, images, German cells and lines, translated explanations and bilingual tables.
 * Moved out of build.js unchanged; build.js imports it.
 */
const { LANGS } = require('../languages');
const { t } = require('../strings');
const { A11Y, FLAG_SPANS } = require('./data/a11y');
const { IMAGE_SIZES } = require('./images');
const { DICT, LOCALES } = require('./dictionaries');

// ---------- Flag emoji → flag-icons CSS spans ----------
function applyFlagIcons(html, lang) {
    const a = A11Y[lang] || A11Y.en;
    return html
        .replace(/🇩🇪/g, FLAG_SPANS['🇩🇪'].replace(/"Germany"/g, `"${a.de}"`))
        .replace(/🇬🇧/g, FLAG_SPANS['🇬🇧'].replace(/"United Kingdom"/, `"${a.gb}"`).replace(/"UK"/, `"${a.gb}"`))
        .replace(/🇵🇰/g, FLAG_SPANS['🇵🇰'].replace(/"Pakistan"/g, `"${a.pk}"`))
        .replace(/🇸🇦/g, FLAG_SPANS['🇸🇦'].replace(/"Arabic"/g, `"${a.sa || A11Y.en.sa}"`))
        .replace(/alt="Question (\d+)(?: —[^"]*)?"/g, `alt="${a.question} $1"`)
        // Markdown sources put the German question and its translation on consecutive lines of one
        // paragraph, which rendered as one run-on line: start the translation on its own line.
        .replace(/(<p><strong><span class="fi fi-de"[^>]*><\/span>[^<]*<\/strong> [^\n<]*)\n(<strong>)/g, '$1<br>\n$2')
        // ...and keep a trailing "…" on the line of the word before it (a lone "…" wrapped to the next line).
        .replace(/(<p><strong><span class="fi fi-de"[^>]*><\/span>[^<]*<\/strong> [^\n<]*?) …(?=<br>|<\/p>)/g, '$1 …')
        // On right-to-left pages the German sentence is isolated as left-to-right, otherwise its
        // trailing "…" (and other punctuation) jumped to the far end of the line.
        // Question images: the smaller .webp copy, its size (no jump while it loads) and lazy loading.
        .replace(/<img src="((?:\.\.\/)?images\/[^"]+)\.png"([^>]*)>/g, (m, base, rest) => {
            const size = IMAGE_SIZES[base.split('/').pop() + '.webp'];
            return size ? `<img src="${base}.webp" width="${size[0]}" height="${size[1]}" loading="lazy" decoding="async"${rest}>` : m;
        })
        // Answer tables: column 2 is German. lang="de" lets the browser hyphenate German compounds
        // properly on narrow phones instead of cutting them anywhere ("Geschichtsu|nterricht").
        .replace(/<div class="table-wrap"><table>[\s\S]*?<\/table><\/div>/g, t => !/<th>Deutsch<\/th>/.test(t) ? t
            : t.replace(/(<tr>\s*<td>[^<]*<\/td>\s*)<td>/g, '$1<td lang="de">'))
        .replace(/(<p><strong><span class="fi fi-de"[^>]*><\/span>[^<]*<\/strong> )([^\n<]+?)(?=<br>|<\/p>)/g,
            (m, head, text) => LANGS[lang] && LANGS[lang].dir === 'rtl' ? `${head}<span dir="ltr" lang="de">${text}</span>` : m);
}

// ---------- Bilingual table injection (TR / RU) ----------
// Transforms German-only question tables into two-column German|Translation tables.
// QUESTIONS_MAP: { "1": { q: "...", opts: ["a","b","c","d"] }, ... }
// lang: "tr" | "ru"
const escapeRegExp = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Replace the English explanation blockquote of each question with the language's own
// explanation. Two source shapes exist: "**📝** text" and "**📝 <Label>** text".
function injectExplanations(bodyHtml, lang) {
    const label = LOCALES[lang].explanationLabel;
    const dict = DICT[lang].explanations;
    const swap = (html, labelRe) => html.replace(
        new RegExp(`(<h3 id="q-(\\d+)">(?:(?!<h3)[\\s\\S])*?<\\/h3>(?:(?!<h3)[\\s\\S])*?)<blockquote>\\n<p><strong>📝${labelRe}<\\/strong> [\\s\\S]*?<\\/p>\\n<\\/blockquote>`, 'g'),
        (match, prefix, qid) => {
            const text = dict[parseInt(qid, 10)];
            if (!text) return match;
            return `${prefix}<blockquote>\n<p><strong>📝 ${label}</strong> ${text}</p>\n</blockquote>`;
        }
    );
    return swap(swap(bodyHtml, ''), ' ' + escapeRegExp(label));
}

function injectBilingualTable(bodyHtml, QUESTIONS_MAP, lang) {
    if (!QUESTIONS_MAP || Object.keys(QUESTIONS_MAP).length === 0) return bodyHtml;

    const { label: langLabel, flagClass, countryName } = LOCALES[lang].bilingual;

    // Match each question block: h3, optional German question paragraph, then the answer table.
    // The lookahead (?![\s\S]*<h3) keeps us from crossing into the next question.
    const BLOCK_RE = /(<h3 id="q-(\d+)">[^<]*<\/h3>)((?:(?!<h3 id=)[\s\S])*?)(<div class="table-wrap"><table>[\s\S]*?<\/table><\/div>)/g;

    return bodyHtml.replace(BLOCK_RE, (match, h3, qid, between, table) => {
        // State question IDs (301–310) must NOT use the general questions dictionary —
        // their answer options are state-specific and different from general Q303 etc.
        if (parseInt(qid, 10) > 300) return match;
        const entry = QUESTIONS_MAP[qid] || QUESTIONS_MAP[parseInt(qid, 10)];
        if (!entry || !entry.q || !entry.opts || entry.opts.length === 0) return match;

        const { q: translatedQ, opts: translatedOpts } = entry;

        // 1. Add translated question paragraph after the German one
        const translatedQpara = `<p><strong><span class="fi ${flagClass}" role="img" aria-label="${countryName}" title="${countryName}"></span> ${langLabel}:</strong> ${translatedQ}</p>`;

        // 2. Expand table header: <th>Deutsch</th> → <th>Deutsch</th><th>LangName</th>
        let newTable = table.replace(
            /<th>Deutsch<\/th>/,
            `<th>Deutsch</th><th>${langLabel}</th>`
        );

        // 3. Add translated answer to each tbody row.
        // Rows look like: <tr><td>○</td><td>German answer</td></tr>
        // or: <tr><td>✅</td><td><strong>German answer</strong></td></tr>
        let optIndex = 0;
        newTable = newTable.replace(
            /(<tr>\s*<td[^>]*>(?:○|✅|<input[^>]*>)<\/td>\s*<td[^>]*>)([\s\S]*?)(<\/td>\s*<\/tr>)/g,
            (rowMatch, tdOpen, deContent, tdClose) => {
                const translation = translatedOpts[optIndex] || '';
                optIndex++;
                // If German answer is bold (<strong>), translation is also bold
                const isCorrect = /<strong>/.test(deContent);
                const translatedCell = isCorrect
                    ? `<td><strong>${translation}</strong></td>`
                    : `<td>${translation}</td>`;
                return `${tdOpen}${deContent}${tdClose.replace('</td>', '')}${translatedCell}</td></tr>`.replace('</td></td>', '</td>');
            }
        );

        // Simpler approach — the row closer regex left artefacts, redo cleanly
        // Actually reset and do a cleaner row-level replace
        optIndex = 0;
        newTable = table
            .replace(/<th>Deutsch<\/th>/, `<th>Deutsch</th><th>${langLabel}</th>`)
            .replace(/<\/tr>/g, () => {
                // Only replace tbody rows (ones with ○ or ✅), not thead rows
                return '</tr>__ROWEND__';
            });

        // Start fresh with a clean approach
        optIndex = 0;
        let newTableClean = table
            .replace(/<th>Deutsch<\/th>/, `<th>Deutsch</th><th>${langLabel}</th>`);

        // Now add translation <td> to each <tbody> row
        newTableClean = newTableClean.replace(
            /(<tr>[\s\S]*?<\/tr>)/g,
            (rowFull) => {
                // Skip header rows (contain <th>)
                if (rowFull.includes('<th>')) return rowFull;
                const translation = translatedOpts[optIndex] || '';
                optIndex++;
                const isCorrect = /<strong>/.test(rowFull);
                const translatedCell = isCorrect
                    ? `<td><strong>${translation}</strong></td>`
                    : `<td>${translation}</td>`;
                // Insert translation <td> before closing </tr>
                return rowFull.replace(/<\/tr>$/, `${translatedCell}</tr>`);
            }
        );

        return `${h3}\n${between || ''}${translatedQpara}\n${newTableClean}`;
    });
}

module.exports = { applyFlagIcons, escapeRegExp, injectExplanations, injectBilingualTable };
