/**
 * lib/fonts.js - @font-face rules (self-hosted Inter + each language font) and the per-language font CSS.
 * Moved out of build.js unchanged; build.js imports it.
 */
const { LANGS, buildLangs } = require('../languages');

const fontLangs = () => buildLangs().filter(c => LANGS[c].font);

// Inter (Latin + Cyrillic UI font) is served from fonts/ like the language fonts, so no page
// sends visitors' IP addresses to Google. Variable font (weights 100-900), @fontsource-variable/inter 5.3.0, OFL 1.1.
const INTER_SUBSETS = [
    ['cyrillic-ext', 'U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F'],
    ['cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
    ['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'],
    ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
];
const INTER_FACES = '/* Inter, self-hosted */\n' + INTER_SUBSETS.map(([name, range]) => `@font-face {
    font-family: 'Inter';
    src: url('../fonts/inter-${name}-wght-normal.woff2') format('woff2');
    font-weight: 100 900;
    font-style: normal;
    font-display: swap;
    unicode-range: ${range};
}`).join('\n');

function fontFaceCss(c) {
    const f = LANGS[c].font;
    return `@font-face {
    font-family: '${f.family}';
    src: url('../fonts/${f.file}') format('woff2');
    font-weight: ${f.weight || 'normal'};
    font-style: normal;
    font-display: swap;${f.unicodeRange ? `
    unicode-range: ${f.unicodeRange};` : ''}
}`;
}
// Language names in a dropdown menu are shown in their own font (`unit`: px on content pages,
// whose root size is fixed per page; rem in the quiz, as it was before).
function menuFontRule(c, selector, unit) {
    const f = LANGS[c].font;
    const size = unit === 'px' ? `${Math.round(parseFloat(f.menuSize) * 16 * 10) / 10}px` : f.menuSize;
    return `${selector}[lang="${c}"] { font-family: '${f.family}', serif; font-size: ${size}; line-height: 1.2; }`;
}
// Content pages: font, root size and table/intro rules per language.
function langFontCss() {
    return fontLangs().map(c => {
        const f = LANGS[c].font;
        const sel = `html[lang="${c}"]`;
        return `/* ${LANGS[c].name} (${c}) */
${fontFaceCss(c)}
${f.comment.replace(/^ {4}/gm, '')}${sel} { font-size: ${f.rootSize}; }
${sel} body { font-family: '${f.family}', serif; line-height: ${f.lineHeight}; }
${sel} table td, ${sel} table th { font-family: '${f.family}', serif; }
${sel} .state-intro { line-height: 2.1; }
${menuFontRule(c, '.lang-dropdown-menu a', 'px')}`;
    }).join('\n\n');
}

module.exports = { fontLangs, INTER_SUBSETS, INTER_FACES, fontFaceCss, menuFontRule, langFontCss };
