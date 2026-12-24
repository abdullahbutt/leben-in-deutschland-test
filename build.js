#!/usr/bin/env node
/**
 * build.js — builds the static site: the markdown sources in ./sources/{english,urdu,arabic}/ plus the
 * JSON dictionaries of the other languages become <lang>/*.html for every language in languages.js,
 * together with assets/ (from src/), quiz-data/, search-index.json, sitemap.xml and sw.js.
 * The four root pages (index, quiz, privacy, 404) are hand-written; only their head script and
 * asset hashes are refreshed.
 *
 * This file keeps the steps that share the build's running state (asset hashes, page dates, the
 * page template and the per-language page loop). Everything else lives in lib/:
 *   lib/data/        translation and content tables (titles, UI strings, SEO texts, ...)
 *   lib/*.js         dictionaries, site constants, fonts, HTML post-processing, page parts,
 *                    SEO helpers, search index and the language checks
 *
 * Usage: `npm install` then `npm run build` (or `node build.js`; `node build.js --report` lists
 * what a disabled language still lacks).
 */

const fs = require('fs');
const path = require('path');
const { LANGS, DROPDOWN_ORDER, enabledLangs, buildLangs, hreflangLangs } = require('./languages');
const { t, STR } = require('./strings');
const { checkLanguages } = require('./check-languages');
const { marked } = require('marked');
const { generateQuizData } = require('./generate-quiz');
// Translation and content tables (data only) live in lib/data/.
const { STATE_SUBHEADING_LABELS, TITLES } = require('./lib/data/titles');
const { UI } = require('./lib/data/ui');
const { META_DESCS, STATE_INTROS, META_DESC_TEMPLATES } = require('./lib/data/seo');
const { A11Y, FLAG_SPANS } = require('./lib/data/a11y');
const { INDEX_INTRO, INDEX_HEADINGS } = require('./lib/data/index-page');

const ROOT = __dirname;

// Build steps and helpers that do not depend on the build's running state live in lib/.
const { DICT, LOCALES, PHRASE_HITS, PHRASES, STATE_EXPLANATIONS, STATE_QUESTIONS } = require('./lib/dictionaries');
const { GITHUB_URL, PAYPAL_URL, WORDFEATHER_URL, BAMF_CATALOG_URL, BAMF_TEST_CENTER_URL, SITE_BASE_URL, OG_IMAGE_URL, CLOUDFLARE_ANALYTICS_TOKEN, ORDERED_QUESTIONS, ORDERED_STATES, ORDERED_ALL } = require('./lib/site');
const { IMAGE_SIZES } = require('./lib/images');
const { fontLangs, INTER_FACES, fontFaceCss, menuFontRule, langFontCss } = require('./lib/fonts');
const { applyFlagIcons, injectExplanations, injectBilingualTable } = require('./lib/post-process');
const { renderNavPager, renderPwaBar, renderWordfeatherBanner } = require('./lib/components');
const { buildMetaDesc, buildFaqSchema } = require('./lib/seo');
const { escapeHtml, ensureDir, slugFromFile } = require('./lib/html-utils');
const { generateSearchIndex } = require('./lib/search-index');
const { reportPhraseCoverage, runLanguageChecks } = require('./lib/language-checks');

const SOURCES = Object.fromEntries(Object.values(LANGS).map(L => [L.code, path.join(ROOT, 'sources', L.source)]));
const OUTPUTS = Object.fromEntries(Object.values(LANGS).map(L => [L.code, path.join(ROOT, L.code)]));

// Files we never want to convert (branch metadata, not content)
// Note: README.md IS processed — its content becomes index.html
const EXCLUDE = new Set(['CONTRIBUTING.md']);

let BUILD_DATE = new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, local date (UTC would be yesterday after midnight)
// `npm run release` (--stamp): put today's date in the footer of every page, also where nothing else changed.
const STAMP_ALL = process.argv.includes('--stamp');
const TODAYS_BUILD_DATE = BUILD_DATE; // the real "today", kept aside since BUILD_DATE gets reused as scratch space below

// Records each page's real last-changed date (not just "today"), so
// buildSitemap() can give every URL an accurate <lastmod> instead of
// stamping every single URL with today's date on every build.
const PAGE_LASTMOD = new Map(); // key: "lang/slug.html" -> date string

// Writes a generated page only if its content (ignoring the "Last updated"
// date) actually changed since the last build. renderFn is called with
// BUILD_DATE temporarily set to the file's *existing* on-disk date first;
// if that reproduces the file byte-for-byte, nothing really changed, so we
// leave the file untouched (no new date, no git diff noise). Only when
// content genuinely differs do we re-render with today's date and write.
// sitemapKey, if given, records this page's resulting date for buildSitemap().
// Clean links: a language home is /en/ (not /en/index.html) and the site home is / (not /index.html).
// GitHub Pages serves index.html for a folder, so both open the same page; this keeps the address short.
function cleanIndexLinks(html) {
    return html
        .replace(/(https:\/\/leben\.wordfeather\.com\/(?:[a-z]{2}\/)?)index\.html/g, '$1')
        .replace(/href="(\.\.\/[a-z]{2}\/|\.\.\/|\/[a-z]{2}\/|\/|[a-z]{2}\/)index\.html/g, 'href="$1')
        .replace(/href="(?:\.\/)?index\.html/g, 'href="./');
}

function writeIfChanged(filePath, renderFn, sitemapKey) {
    if (filePath.endsWith('.html')) { const raw = renderFn; renderFn = () => cleanIndexLinks(raw()); }
    const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
    const dateMatch = existing && existing.match(/class="foot-meta">[^<]*(\d{4}-\d{2}-\d{2})/);
    const existingDate = dateMatch ? dateMatch[1] : null;

    // Windows checkouts convert LF -> CRLF on disk, but freshly-rendered
    // content always uses plain \n — normalize both before comparing so
    // that alone never looks like a "real" content change.
    const normalize = (s) => s.replace(/\r\n/g, '\n');

    if (existing && existingDate) {
        BUILD_DATE = existingDate;
        const candidate = renderFn();
        BUILD_DATE = TODAYS_BUILD_DATE;
        if (!STAMP_ALL && normalize(candidate) === normalize(existing)) {
            if (sitemapKey) PAGE_LASTMOD.set(sitemapKey, existingDate);
            return false; // unchanged — skip write entirely
        }
    } else {
        BUILD_DATE = TODAYS_BUILD_DATE;
    }

    const finalHtml = renderFn();
    fs.writeFileSync(filePath, finalHtml);
    if (sitemapKey) PAGE_LASTMOD.set(sitemapKey, TODAYS_BUILD_DATE);
    return true;
}
// ---------- Client assets (src/ -> assets/) ----------
// Every page's CSS and JS lives in src/; the build fills the placeholders from the language
// registry and writes assets/<name>. Pages reference assets/<name>?v=<content hash>, so a page
// only changes when an asset it uses changes; the same URLs go into the sw.js precache list.
// Line endings are normalised so hashes are identical on Windows and Linux checkouts.
const SRC_DIR = path.join(ROOT, 'src');
const readSrc = file => fs.readFileSync(path.join(SRC_DIR, file), 'utf8').replace(/\r\n/g, '\n');
const contentHash = text => require('crypto').createHash('sha1').update(text).digest('hex').slice(0, 10);
const ASSET_HASH = {};                                   // 'page.js' -> '41f3974ea5'
const assetUrl = (name, prefix = '../') => `${prefix}assets/${name}?v=${ASSET_HASH[name]}`;
// Assets are minified (esbuild); licence comments (/*! ... */) are kept.
const minifyAsset = (name, text) => require('esbuild').transformSync(text, {
    loader: name.endsWith('.css') ? 'css' : 'js', minify: true, legalComments: 'inline', charset: 'utf8',
}).code;

// Quiz data per language: quiz-data.json holds every language (~1.9 MB); the quiz only needs German plus
// the language it shows, so the build writes quiz-data/<lang>.json and quiz.js loads that one file.
const QUIZ_DATA_URL = {};                                // 'fa' -> 'quiz-data/fa.json?v=<hash>'
function writeQuizLangData() {
    const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'quiz-data.json'), 'utf8'));
    const dir = path.join(ROOT, 'quiz-data');
    fs.mkdirSync(dir, { recursive: true });
    const langs = enabledLangs();
    for (const f of fs.readdirSync(dir)) if (!langs.includes(f.replace(/\.json$/, ''))) fs.unlinkSync(path.join(dir, f));
    const slim = (q, L) => {
        const o = { id: q.id, de: q.de };
        if (L !== 'de' && q[L]) o[L] = q[L];
        if (q.image) {
            // The site shows the smaller .webp copy (tools/make-webp.py); its size lets the quiz reserve the space.
            const webp = q.image.replace(/\.png$/, '.webp'), size = IMAGE_SIZES[path.basename(webp)];
            if (size) { o.image = webp; o.imageSize = size; } else o.image = q.image;
        }
        o.correct = q.correct;
        o.options = q.options.map(opt => (L !== 'de' && opt[L] ? { de: opt.de, [L]: opt[L] } : { de: opt.de }));
        o['exp_' + L] = q['exp_' + L] || q.exp_en;    // quiz.js falls back to English the same way
        if (!o['exp_' + L]) throw new Error(`quiz-data: question ${q.id} has no explanation for ${L}`);
        return o;
    };
    for (const L of langs) {
        const states = Object.fromEntries(Object.entries(all.states).map(([slug, st]) => [slug, {
            slug, name_de: st.name_de, ['name_' + L]: st['name_' + L] || st.name_de, questions: st.questions.map(q => slim(q, L)),
        }]));
        const text = JSON.stringify({ version: all.version, lang: L, general: all.general.map(q => slim(q, L)), states });
        const file = path.join(dir, `${L}.json`);
        if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
        QUIZ_DATA_URL[L] = `quiz-data/${L}.json?v=${contentHash(text)}`;
    }
    console.log(`✓ quiz-data/<lang>.json for ${langs.join(', ')} (${langs.map(L => Math.round(fs.statSync(path.join(dir, L + '.json')).size / 1024) + ' KB').join(', ')})`);
}
// The inline <head> script (theme + dismissed banners before first paint), comments stripped.
let HEAD_SCRIPT = '';

function buildAssets() {
    fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
    const emit = (name, text) => {
        text = minifyAsset(name, text);
        const file = path.join(ROOT, 'assets', name);
        if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
        ASSET_HASH[name] = contentHash(text);
    };
    emit('bootstrap.css', readSrc('bootstrap.css'));     // trimmed copy, see tools/trim-bootstrap.js
    emit('flags.css', readSrc('flags.css'));             // self-hosted flag icons, see tools/trim-flags.js
    const fontFaces = INTER_FACES + '\n/* Language fonts (generated from languages.js) */\n' + fontLangs().map(fontFaceCss).join('\n');
    const core = readSrc('core.js');

    HEAD_SCRIPT = readSrc('head.js').trim().split('\n').filter(l => !/^\s*\/\//.test(l)).map(l => '    ' + l).join('\n');

    emit('core.js', core);
    const progress = readSrc('progress.js');             // shared by the study pages and the quiz
    emit('page.js', core + '\n' + progress + '\n' + readSrc('page.js')
        .replace('/*__ORDERED_ALL__*/[]', JSON.stringify(ORDERED_ALL))
        .replace('/*__I18N__*/{}', () => JSON.stringify({
            learned: Object.fromEntries(buildLangs().map(c => [c, t('learnedLabel', c)])),
            mark: Object.fromEntries(buildLangs().map(c => [c, t('markLabel', c)])),
            ...Object.fromEntries(['hideAnswers', 'onlyOpen', 'showAnswer', 'allLearned'].map(k => [k, Object.fromEntries(buildLangs().map(c => [c, t(k, c)]))])),
            // question heading word of every language ("Question 5", "Frage 5", ...)
            questionWords: ['Question', ...buildLangs().map(c => t('questionWord', c).trim())].filter((w, i, a) => a.indexOf(w) === i),
            // home-page search
            questionWord: Object.fromEntries(buildLangs().map(c => [c, t('questionWord', c)])),
            noResults: Object.fromEntries(buildLangs().map(c => [c, t('noResults', c)])),
            searchField: Object.fromEntries(buildLangs().map(c => [c, LANGS[c].searchField || null])),
        })));
    emit('site.css', readSrc('site.css')
        .replace('/*__LANG_FONTS__*/', () => INTER_FACES + '\n\n/* ---------- Per-language fonts (generated from languages.js) ---------- */\n' + langFontCss()));

    // Quiz: language menu + header name + RTL font per language, from the registry
    const quizLanguages = Object.fromEntries(enabledLangs().map(c => {
        const L = LANGS[c], f = L.font;
        const entry = { name: L.name, flag: L.flag, brand: (UI[c] || UI.en).siteTitle };
        if (L.dir === 'rtl') entry.rtl = true;
        if (f) Object.assign(entry, { font: `'${f.family}'`, size: f.rootSize });
        if (c === 'ur') entry.explClass = 'ur-text';
        return [c, entry];
    }));
    emit('quiz.css', readSrc('quiz.css')
        .replace('/*__FONT_FACES__*/', () => fontFaces)
        .replace('/*__MENU_FONTS__*/', () => '/* Language names in the menu, each in its own font (generated from languages.js) */\n' + fontLangs().map(c => menuFontRule(c, '.ql-drop-menu button', 'rem')).join('\n')));
    // Quiz UI text of the enabled languages (locales/quiz.json; check-languages verifies every key is present)
    const quizUiAll = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'quiz.json'), 'utf8'));
    const quizUi = Object.fromEntries(enabledLangs().filter(c => quizUiAll[c]).map(c => [c, quizUiAll[c]]));
    emit('quiz.js', progress + '\n' + readSrc('quiz.js')
        .replace('/*__LANGUAGES__*/{}', () => JSON.stringify(quizLanguages, null, 4))
        .replace('/*__QUIZ_UI__*/{}', () => JSON.stringify(quizUi))
        .replace('/*__QUIZ_DATA__*/{}', () => JSON.stringify(QUIZ_DATA_URL)));
    for (const page of ['home', 'privacy', '404']) {
        emit(`${page}.css`, readSrc(`${page}.css`).replace('/*__FONT_FACES__*/', () => fontFaces));
        emit(`${page}.js`, readSrc(`${page}.js`));
    }
}

// The four hand-written pages at the root keep their own HTML; the build only refreshes
// the inline head script (between <script data-head> tags) and the ?v= hashes of assets/ URLs.
const STATIC_PAGES = ['index.html', 'quiz.html', 'privacy.html', '404.html'];
function stampStaticPages() {
    for (const file of STATIC_PAGES) {
        const full = path.join(ROOT, file);
        const before = fs.readFileSync(full, 'utf8');
        const after = before
            .replace(/(<script data-head>)[\s\S]*?(<\/script>)/, (m, a, b) => `${a}\n${HEAD_SCRIPT}\n    ${b}`)
            .replace(/assets\/([\w.-]+)\?v=[0-9a-f]*/g, (m, name) => {
                if (!ASSET_HASH[name]) throw new Error(`${file} references assets/${name}, which src/ does not build`);
                return `assets/${name}?v=${ASSET_HASH[name]}`;
            });
        const cleaned = cleanIndexLinks(after);
        if (cleaned !== before) fs.writeFileSync(full, cleaned);
        console.log(`  ${cleaned !== before ? '✓' : '·'} ${file}${cleaned !== before ? ' (assets/head script stamped)' : ' (unchanged)'}`);
    }
}

// ---------- HTML template ----------

function renderPage({ lang, title, bodyHtml, slug }) {
    const ui = UI[lang] || UI.en;
    const dir = LANGS[lang].dir;

    // Local self-hosted fonts — served from /fonts/ at site root (pages sit in /<lang>/).

    const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${slug === 'index' ? escapeHtml(ui.siteTitle) : `${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}`}</title>
    <meta name="description" content="${escapeHtml(buildMetaDesc(lang, title, slug))}">
    <meta name="description" lang="de" content="${escapeHtml(buildMetaDesc('de', TITLES.en[slug] || title, slug))}">
    <link rel="canonical" href="${SITE_BASE_URL}/${lang}/${slug}.html">

    <!-- hreflang: tell Google these are the same page in different languages -->
    ${hreflangLangs().map(l => `<link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/${slug}.html">`).join('\n    ')}
    <link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/${slug}.html">

    <!-- Open Graph -->
    <meta property="og:type" content="article">
    <meta property="og:url" content="${SITE_BASE_URL}/${lang}/${slug}.html">
    <meta property="og:title" content="${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}">
    <meta property="og:description" content="${escapeHtml(ui.tagline)}">
    <meta property="og:image" content="${OG_IMAGE_URL}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:locale" content="${LANGS[lang].ogLocale}">
    <meta property="og:site_name" content="${escapeHtml(ui.siteTitle)}">

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}">
    <meta name="twitter:description" content="${escapeHtml(ui.tagline)}">
    <meta name="twitter:image" content="${OG_IMAGE_URL}">

    <!-- Feature 13: dark-mode OG image variant removed — only a single og-image.jpg (1200x630) exists in icons/ -->

    <!-- PWA -->
    <link rel="manifest" href="../manifest.webmanifest">
    <meta name="theme-color" content="#1d4ed8">
    <meta name="application-name" content="DE Test">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="apple-mobile-web-app-title" content="DE Test">

    <!-- Standard favicons (browser tabs) -->
    <link rel="icon" href="../icons/favicon.ico" sizes="48x48">
    <link rel="icon" type="image/png" sizes="16x16" href="../icons/16.png">
    <link rel="icon" type="image/png" sizes="32x32" href="../icons/32.png">
    <link rel="icon" type="image/png" sizes="48x48" href="../icons/48.png">
    <link rel="icon" type="image/png" sizes="192x192" href="../icons/192.png">
    <link rel="shortcut icon" href="../icons/favicon.ico">

    <!-- Apple touch icons (iOS home screen, all common device sizes) -->
    <link rel="apple-touch-icon" href="../icons/180.png">
    <link rel="apple-touch-icon" sizes="57x57" href="../icons/57.png">
    <link rel="apple-touch-icon" sizes="60x60" href="../icons/60.png">
    <link rel="apple-touch-icon" sizes="72x72" href="../icons/72.png">
    <link rel="apple-touch-icon" sizes="76x76" href="../icons/76.png">
    <link rel="apple-touch-icon" sizes="114x114" href="../icons/114.png">
    <link rel="apple-touch-icon" sizes="120x120" href="../icons/120.png">
    <link rel="apple-touch-icon" sizes="144x144" href="../icons/144.png">
    <link rel="apple-touch-icon" sizes="152x152" href="../icons/152.png">
    <link rel="apple-touch-icon" sizes="180x180" href="../icons/180.png">

    <!-- Android / Chrome (primarily served via manifest.webmanifest, direct links as fallback) -->
    <link rel="icon" type="image/png" sizes="512x512" href="../icons/512.png">

    <!-- Windows tiles -->
    <meta name="msapplication-TileColor" content="#1d4ed8">
    <meta name="msapplication-TileImage" content="../icons/144.png">
    <meta name="msapplication-square70x70logo" content="../icons/70.png">
    <meta name="msapplication-square150x150logo" content="../icons/150.png">
    <meta name="msapplication-square310x310logo" content="../icons/310.png">
    <meta name="msapplication-config" content="none">

    <!-- Structured Data: BreadcrumbList + WebPage -->
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "${escapeHtml(ui.siteTitle)}", "item": "${SITE_BASE_URL}/" },
            { "@type": "ListItem", "position": 2, "name": "${escapeHtml(title)}", "item": "${SITE_BASE_URL}/${lang}/${slug}.html" }
          ]
        },
        {
          "@type": "WebPage",
          "@id": "${SITE_BASE_URL}/${lang}/${slug}.html",
          "url": "${SITE_BASE_URL}/${lang}/${slug}.html",
          "name": "${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}",
          "description": "${escapeHtml(buildMetaDesc(lang, title, slug))}",
          "inLanguage": "${LANGS[lang].inLanguage}",
          "isPartOf": { "@id": "${SITE_BASE_URL}/" },
          "publisher": {
            "@type": "Person",
            "name": "Abdullah Butt",
            "url": "${GITHUB_URL}"
          }
        }
      ]
    }
    </script>
    ${buildFaqSchema(bodyHtml, lang)}

    <script data-head>
${HEAD_SCRIPT}
    </script>
    <link href="${assetUrl('bootstrap.css')}" rel="stylesheet">
    <link href="${assetUrl('flags.css')}" rel="stylesheet">
    <link href="${assetUrl('site.css')}" rel="stylesheet">
</head>
<body>
    <nav class="site-nav">
        <div class="container-fluid d-flex justify-content-between align-items-center">
            <a class="brand" href="./index.html"><img class="brand-logo" src="../icons/logo-96.webp" width="32" height="32" alt=""><span>${escapeHtml(ui.siteTitle)}</span></a>
            <div class="nav-actions">
                <a class="btn-quiz" href="../quiz.html?lang=${lang}" title="${(A11Y[lang] || A11Y.en).quiz}">🎯 Quiz</a>
                <div class="lang-dropdown" id="langDrop" data-dropdown>
                    <button type="button" class="lang-dropdown-btn" data-dropdown-toggle aria-haspopup="true" aria-label="${escapeHtml(ui.pickerHint)}">
                        <span class="fi fi-${LANGS[lang].flag}"></span> ${LANGS[lang].short} ▾
                    </button>
                    <div class="lang-dropdown-menu" role="menu">
                        ${enabledLangs().map(c => { const L = LANGS[c]; return `<a href="../${c}/${slug}.html" lang="${c}" hreflang="${c}"${lang === c ? ' class="active"' : ''} role="menuitem"><span class="fi fi-${L.flag}"></span> ${L.name}</a>`; }).join('\n                        ')}
                    </div>
                </div>
                <button type="button" class="btn-theme" id="themeToggle" data-theme-toggle aria-label="${(A11Y[lang] || A11Y.en).theme}">🌓</button>
            </div>
        </div>
    </nav>
    ${slug === 'index' ? renderPwaBar(lang) : renderWordfeatherBanner(lang)}

    <main>
        <p><a href="${slug === 'index' ? '../index.html?stay' : './index.html'}">${escapeHtml(slug === 'index' ? ui.changeLang : ui.back)}</a></p>
        ${renderNavPager({ lang, slug })}
        <article class="content-card">
            ${bodyHtml}
        </article>
        ${renderNavPager({ lang, slug })}
        ${slug !== 'index' ? `
        <div class="page-actions">
            <a class="report-btn" href="${GITHUB_URL}/issues/new?title=${encodeURIComponent(`Correction: ${title}`)}&body=${encodeURIComponent(`**Page:** ${SITE_BASE_URL}/${lang}/${slug}.html\n\n**Issue:**\n\n`)}" target="_blank" rel="noopener">${escapeHtml(ui.reportBtn)}</a>
            <button type="button" class="report-btn" data-print>${escapeHtml(ui.printBtn)}</button>
        </div>` : ''}
    </main>

    <footer>
        <div class="foot-row">
            <div class="foot-brand">
                <div class="title">${escapeHtml(ui.footerTagline)}</div>
                <div class="sub">${escapeHtml(ui.footerSubtag)}</div>
            </div>
            <div class="foot-links">
                <a class="btn-foot" href="${BAMF_CATALOG_URL}" target="_blank" rel="noopener">${escapeHtml(ui.bamfCatalog)}</a>
                <a class="btn-foot" href="${BAMF_TEST_CENTER_URL}" target="_blank" rel="noopener">${escapeHtml(ui.bamfTestCenter)}</a>
                <a class="btn-foot" href="${GITHUB_URL}" target="_blank" rel="noopener">${escapeHtml(ui.starLabel)}</a>
                <a class="btn-foot foot-wordfeather" href="${WORDFEATHER_URL}" target="_blank" rel="noopener">${escapeHtml(ui.wordfeatherBtn)}</a>
                <a class="btn-foot foot-highlight" href="${PAYPAL_URL}" target="_blank" rel="noopener">${escapeHtml(ui.supportBtn)}</a>
                <a class="btn-foot" href="../privacy.html">${escapeHtml(ui.privacyLink)}</a>
            </div>
        </div>
        <div class="foot-meta">${escapeHtml(ui.lastUpdated)}: ${BUILD_DATE}</div>
    </footer>

    <button class="back-to-top" id="backToTop" aria-label="${escapeHtml(ui.backToTop)}" title="${escapeHtml(ui.backToTop)}">↑</button>

    <script defer src="${assetUrl('page.js')}"></script>

    <!-- Cloudflare Web Analytics (privacy-friendly, no cookies, GDPR-compliant) -->
    <script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${CLOUDFLARE_ANALYTICS_TOKEN}"}'></script>
</body>
</html>`;
    // Replace flag emoji with flag-icons CSS spans (fixes Chrome on Windows)
    return applyFlagIcons(html, lang);
}

// ---------- Per-language index page ----------
// Client-side helpers: the index page script keeps one `isXx` flag per language and picks
// strings with a ternary chain. Both are generated from the language registry.
const cap = c => c.charAt(0).toUpperCase() + c.slice(1);
const jsq = str => "'" + str.replace(/'/g, '\\' + "'") + "'";
const nonEn = () => buildLangs().filter(c => c !== 'en');
function clientLangConsts() {
    return nonEn().map(c => `const is${cap(c)} = lang === '${c}';`).join('\n            ');
}
function clientChain(key) {
    return nonEn().map(c => `is${cap(c)} ? ${jsq(t(key, c))} : `).join('') + jsq(t(key, 'en'));
}

function renderIndex({ lang, slugs }) {
    const ui = UI[lang];
    const titles = TITLES[lang];
    const dir = LANGS[lang].dir;
    const isUr = lang === 'ur';
    const isAr = lang === 'ar';
    const isDe = lang === 'de';
    const isTr = lang === 'tr';
    const isRu = lang === 'ru';

    // Question set cards — 6 sets with range labels
    const qSets = [
        { slug: 'questions-001-050', range: '1–50'   },
        { slug: 'questions-051-100', range: '51–100'  },
        { slug: 'questions-101-150', range: '101–150' },
        { slug: 'questions-151-200', range: '151–200' },
        { slug: 'questions-201-250', range: '201–250' },
        { slug: 'questions-251-300', range: '251–300' },
    ];

    // State slugs sorted
    const stateSlugs = ORDERED_STATES;

    // Intro text per language


    const h = INDEX_HEADINGS[lang] || INDEX_HEADINGS.en;

    // Stats bar
    const stats = t('idxStats', lang);

    // Question set cards
    const qCards = qSets.map(({ slug, range }) => {
        const label = `${t('idxRange', lang)} ${range}`;
        return `<a class="idx-card" href="./${slug}.html">
            <span class="idx-card-icon">📝</span>
            <span class="idx-card-label">${label}</span>
        </a>`;
    }).join('');

    // State cards
    const stateCards = stateSlugs.map(slug => {
        const t = titles[slug] || slug;
        return `<a class="idx-card idx-card--state" href="./${slug}.html" data-state="${slug}">
            <span class="idx-card-label">${escapeHtml(t)}</span>
            <span class="idx-card-count" data-count-for="${slug}" aria-hidden="true"></span>
        </a>`;
    }).join('');

    // Quiz CTA
    const quizCta = `<a class="idx-quiz-cta" href="../quiz.html?lang=${lang}">${t('idxQuizCta', lang)}</a>`;

    const body = `

        <h1 class="idx-title">${escapeHtml(ui.siteTitle)}</h1>

        <div class="idx-search-wrap">
            <span class="idx-search-icon">🔍</span>
            <input class="idx-search-input" id="searchInput" type="search"
                placeholder="${t('searchPlaceholder', lang)}"
                autocomplete="off" aria-label="${t('searchAria', lang)}">
            <div class="idx-search-results" id="searchResults" role="listbox"></div>
        </div>

        <div class="idx-intro">${INDEX_INTRO[lang] || INDEX_INTRO.en}</div>

        ${stats}

        <div class="idx-how"><strong>${escapeHtml(h.howLabel)}</strong><br>${h.howText}</div>

        ${quizCta}

        <div class="progress-tracker" id="progressTracker">
            <div class="pt-header">
                <span>${t('progressLabel', lang)} <strong id="ptCount">0</strong> / 300 ${t('progressSuffix', lang)}</span>
                <span class="pt-pct" id="ptPct">0%</span>
            </div>
            <div class="pt-bar-bg"><div class="pt-bar-fill" id="ptFill" style="width:0%"></div></div>
            <div class="pt-header pt-header--second">
                <span>${t('stateProgressLabel', lang)} <strong id="ptStateCount">0</strong> / 160 ${t('stateProgressSuffix', lang)}</span>
                <span class="pt-pct" id="ptStatePct">0%</span>
            </div>
            <div class="pt-bar-bg"><div class="pt-bar-fill" id="ptStateFill" style="width:0%"></div></div>
            <button type="button" class="pt-reset" data-reset-progress="${escapeHtml(t('resetConfirm', lang))}">${t('resetButton', lang)}</button>
        </div>

        <p class="idx-section-title">${escapeHtml(h.qs)}</p>
        <div class="idx-grid">${qCards}</div>

        <p class="idx-section-title">${escapeHtml(h.states)}</p>
        <div class="idx-grid idx-grid--states">${stateCards}</div>
    `;

    return renderPage({ lang, title: ui.siteTitle, bodyHtml: body, slug: 'index' });
}

// ---------- Main ----------
function buildLang(lang) {
    const srcDir = SOURCES[lang];
    const outDir = OUTPUTS[lang];
    const LOC = LOCALES[lang]; // undefined for markdown-source languages (en, ur, ar)

    if (!fs.existsSync(srcDir)) {
        console.error(`✗ Source missing for ${lang}: ${srcDir}`);
        console.error(`  Expected the markdown sources in sources/${LANGS[lang].source}/.`);
        process.exit(1);
    }

    ensureDir(outDir);

    const mdFiles = fs.readdirSync(srcDir)
        .filter(f => f.endsWith('.md') && !EXCLUDE.has(f));

    const slugs = [];
    let readmeHtml = null;

    for (const file of mdFiles) {
        const slug = slugFromFile(file);
        const isReadme = /^README$/i.test(slug);
        const md = fs.readFileSync(path.join(srcDir, file), 'utf8');
        // Ensure a blank line before `---` separators so they render as
        // horizontal rules, not as setext-style h2 underlines.
        let preprocessed = md.replace(/([^\n])\n---\s*$/gm, '$1\n\n---');

        // For German/Turkish/Russian pages: strip the English translation column.
        if (LOC) {
            preprocessed = preprocessed.split('\n').map(line => {
                const t = line.trim();
                // Remove English translation label line.
                // Source format: **🇬🇧** question text  (no "English:" suffix)
                if (/^\*\*🇬🇧\*\*/.test(t)) return '';
                // Also catch older format: **🇬🇧 English:** or **🇬🇧 Englisch:**
                if (/^\*\*🇬🇧\s*(English|Englisch):?\*\*/.test(t)) return '';
                // Table rows: remove the last pipe-separated column (English)
                if (t.startsWith('|') && (line.match(/\|/g) || []).length >= 4) {
                    const parts = line.split('|');
                    parts.splice(parts.length - 2, 1);
                    return parts.join('|');
                }
                // Language-specific rewrites of lines that come from the markdown source
                let out = line;
                for (const [re, flags, repl] of (LOC.markdownNav || [])) out = out.replace(new RegExp(re, flags), repl);
                return out;
            }).join('\n');
        }

        let bodyHtml = marked.parse(preprocessed);
        bodyHtml = bodyHtml.replace(
            /<table([^>]*)>([\s\S]*?)<\/table>/g,
            '<div class="table-wrap"><table$1>$2</table></div>'
        );

        // Add anchor IDs to question headings so search results can link directly.
        // "Question 42" → <h3 id="q-42">Question 42</h3>
        // "سوال 42"     → <h3 id="q-42">سوال 42</h3>
        bodyHtml = bodyHtml.replace(
            /<h3>((Question|Frage|Soru|Вопрос|سوال|السؤال)\s+(\d+))(?:\s*[—–-].*?)?<\/h3>/g,
            (match, full, prefix, num) => {
                // Re-wrap with id, preserving any trailing text (e.g. " — Coat of Arms")
                const innerHtml = match.slice(4, -5); // strip outer <h3> ... </h3>
                return `<h3 id="q-${num}">${innerHtml}</h3>`;
            }
        );

        // Dictionary languages (de, tr, ru, ...): localise the English markdown with the
        // per-language phrase table (locales/<lang>.json, aligned with locales/phrases.json)
        // and the explanation / question dictionaries.
        if (LOC) {
            PHRASES.forEach((p, i) => {
                const repl = LOC.phrases[i];
                p.re.lastIndex = 0;
                if (p.re.test(bodyHtml)) (PHRASE_HITS[lang] = PHRASE_HITS[lang] || new Set()).add(i);
                p.re.lastIndex = 0;
                if (repl != null && repl !== false) bodyHtml = bodyHtml.replace(p.re, repl); // false = deliberately skipped
            });
            // Question headings: "Question N" -> "<questionWord> N" (also matches state
            // headings with trailing text, e.g. "Question 301 — Coat of Arms")
            bodyHtml = bodyHtml.replace(/(<h3 id="q-\d+">)Question (\d+)/g, `$1${LOC.questionWord} $2`);
            bodyHtml = injectExplanations(bodyHtml, lang);
            // Bilingual question + answer table (German column plus the language's own column)
            if (LOC.bilingual) bodyHtml = injectBilingualTable(bodyHtml, DICT[lang].questions, lang);
        }

        // State-question explanations (DE/TR/RU): the flat dicts above can't
        // disambiguate id 301 across 16 different states, so apply a second,
        // state-keyed override pass here. Only runs for state pages.
        if (LOC && STATE_EXPLANATIONS[slug]) {
            const stateLabel = '📝 ' + LOC.explanationLabel;
            const overrides = STATE_EXPLANATIONS[slug];
            bodyHtml = bodyHtml.replace(
                /(<h3 id="q-(\d+)">(?:(?!<h3)[\s\S])*?<\/h3>(?:(?!<h3)[\s\S])*?)<blockquote>\n<p><strong>📝[^<]*<\/strong> [\s\S]*?<\/p>\n<\/blockquote>/g,
                (match, prefix, qid) => {
                    const entry = overrides[qid];
                    const text = entry && entry[lang];
                    if (!text) return match;
                    return `${prefix}<blockquote>\n<p><strong>${stateLabel}</strong> ${text}</p>\n</blockquote>`;
                }
            );
        }

        // State sub-heading labels (DE/TR/RU): "Question 301 — Coat of Arms"
        // → "Frage 301 — Wappen" / "Soru 301 — Arma" / "Вопрос 301 — Герб".
        // Same 10 labels, in order, for every state — matched positionally
        // by each question's position (301=index 0 .. 310=index 9) rather
        // than by the English text itself, so this doesn't depend on exactly
        // matching old wording.
        if (STATE_SUBHEADING_LABELS[lang] && slug !== 'index') {
            const labels = STATE_SUBHEADING_LABELS[lang];
            bodyHtml = bodyHtml.replace(
                /(<h3 id="q-(\d+)">[^—<]*—\s*)([^<]*)(<\/h3>)/g,
                (match, prefix, qid, oldLabel, suffix) => {
                    const n = parseInt(qid, 10);
                    if (n < 301 || n > 310) return match; // only state questions
                    const label = labels[n - 301];
                    if (!label) return match;
                    return `${prefix}${label}${suffix}`;
                }
            );
        }

        // Chrome text the markdown sources only provide in English:
        //  - "Back to Main README" is GitHub wording; on the site it is the home page
        //  - Urdu/Arabic question headings ("Question 42" → "سوال 42" / "السؤال 42")
        //  - state page H1: localized state name + localized "State Questions" label
        {
            const BACK_HOME = { en: 'Back to home', ur: 'ہوم پیج پر واپس', ar: 'العودة إلى الصفحة الرئيسية' };
            if (BACK_HOME[lang]) bodyHtml = bodyHtml.replace(/Back to Main README/g, BACK_HOME[lang]);
            // The sources say '⬅ Back': in right-to-left pages 'back' points right, like the Farsi links and the pager.
            if (BACK_HOME[lang] && LANGS[lang].dir === 'rtl') bodyHtml = bodyHtml.split('⬅ ' + BACK_HOME[lang]).join('➡ ' + BACK_HOME[lang]);

            const Q_WORD = { ur: 'سوال', ar: 'السؤال' };
            if (Q_WORD[lang]) {
                bodyHtml = bodyHtml.replace(/(<h3 id="q-\d+">)Question (\d+)/g, `$1${Q_WORD[lang]} $2`);
            }

            const STATE_H1 = { de: 'Fragen zum Bundesland', ur: 'ریاستی سوالات', ar: 'أسئلة الولاية' };
            const stateName = (TITLES[lang] || {})[slug];
            if (slug !== 'index' && stateName) {
                bodyHtml = bodyHtml.replace(
                    /<h1>([^<]*?) — ([^<]+?) \(301–310\)<\/h1>/,
                    (m, oldName, oldLabel) => `<h1>${escapeHtml(stateName)} — ${STATE_H1[lang] || oldLabel} (301–310)</h1>`
                );
            }
        }

        // State-question text + options (TR/RU only — DE pages show German
        // as the base "Deutsch" column already, so no second column is
        // needed there). Mirrors the STATE_EXPLANATIONS override above:
        // disambiguates id 301-310 by state slug, since injectBilingualTable's
        // flat QUESTIONS_MAP intentionally skips ids > 300 (see its own guard).
        if (LOC && LOC.bilingual && STATE_QUESTIONS[slug] && slug !== 'index') {
            const { label: langLabel, flagClass, countryName } = LOC.bilingual;
            const overrides = STATE_QUESTIONS[slug];

            const BLOCK_RE = /(<h3 id="q-(\d+)">[^<]*<\/h3>)((?:(?!<h3 id=)[\s\S])*?)(<div class="table-wrap"><table>[\s\S]*?<\/table><\/div>)/g;
            bodyHtml = bodyHtml.replace(BLOCK_RE, (match, h3, qid, between, table) => {
                const n = parseInt(qid, 10);
                if (n < 301 || n > 310) return match;
                const entry = overrides[qid];
                if (!entry || !entry[lang] || !entry[lang].q || !entry[lang].opts) return match;
                const { q: translatedQ, opts: translatedOpts } = entry[lang];

                const translatedQpara = `<p><strong><span class="fi ${flagClass}" role="img" aria-label="${countryName}" title="${countryName}"></span> ${langLabel}:</strong> ${translatedQ}</p>`;
                const newBetween = between.replace(/(<p><strong>[\s\S]*?<\/strong>[\s\S]*?<\/p>)/, `$1${translatedQpara}`);

                let optIndex = 0;
                const newTable = table
                    .replace(/<th>Deutsch<\/th>/, `<th>Deutsch</th><th>${langLabel}</th>`)
                    .replace(/(<tr>[\s\S]*?<\/tr>)/g, (rowFull) => {
                        if (rowFull.includes('<th>')) return rowFull;
                        const translation = translatedOpts[optIndex] || '';
                        optIndex++;
                        const isCorrect = /<strong>/.test(rowFull);
                        const translatedCell = isCorrect ? `<td><strong>${translation}</strong></td>` : `<td>${translation}</td>`;
                        return rowFull.replace(/<\/tr>$/, `${translatedCell}</tr>`);
                    });

                return `${h3}${newBetween}${newTable}`;
            });
        }

        // Rewrite internal .md links for the static site:
        //   README.md   → index.html  (per-language home)
        //   anything.md → anything.html
        bodyHtml = bodyHtml.replace(
            /href="(?!https?:\/\/|mailto:|#)([^"#]+)\.md(#[^"]*)?"/g,
            (match, name, anchor) => {
                const target = /^README$/i.test(name) ? 'index' : name;
                return `href="${target}.html${anchor || ''}"`;
            }
        );

        // Rewrite GitHub "blob" links to local site paths:
        //   .../blob/english/questions-001-050.md → ./questions-001-050.html (same lang)
        //                                       or → ../en/... (cross lang)
        //   .../blob/urdu/README.md              → ../ur/index.html   etc.
        bodyHtml = bodyHtml.replace(
            /href="https?:\/\/github\.com\/[^/]+\/[^/"]+\/blob\/(english|urdu)\/([^"#]+)\.md(#[^"]*)?"/g,
            (match, branch, name, anchor) => {
                const branchCode = branch === 'english' ? 'en' : 'ur';
                const target = /^README$/i.test(name) ? 'index' : name;
                const path = branchCode === lang
                    ? `./${target}.html`
                    : `../${branchCode}/${target}.html`;
                return `href="${path}${anchor || ''}"`;
            }
        );

        if (isReadme) {
            // Strip the "Support This Project" section from the README — our footer
            // adds its own support CTA on every page, so we avoid duplication here.
            bodyHtml = bodyHtml.replace(/<h2[^>]*>[^<]*Support[^<]*<\/h2>[\s\S]*$/i, '');
            // README content becomes the index page body — don’t emit README.html
            readmeHtml = bodyHtml;
            continue;
        }

        const title = (TITLES[lang][slug]) || slug;

        // Inject state intro paragraph above the question content for state pages
        const isStatePage = ORDERED_STATES.includes(slug);
        if (isStatePage && STATE_INTROS[slug]) {
            const intro = STATE_INTROS[slug][lang] || STATE_INTROS[slug].en;
            const dir = LANGS[lang].dir;
            const introHtml = `<div class="state-intro" dir="${dir}">${intro}</div>`;
            bodyHtml = introHtml + bodyHtml;
            // The questions are <h3>: give screen readers the missing <h2> level (state pages have no topic heading).
            bodyHtml = bodyHtml.replace(/<h3 id="q-/, `<h2 class="visually-hidden">${escapeHtml((UI[lang] || UI.en).navQuestions)}</h2>\n<h3 id="q-`);
        }
        // Every page needs one <h1>: a source without a heading (LICENSE-CONTENT) gets its first paragraph as the title.
        if (!/<h1[\s>]/.test(bodyHtml)) bodyHtml = bodyHtml.replace(/<p>([^<]{1,200})<\/p>/, '<h1>$1</h1>');
        // The licence text is English in every language: keep it left-to-right on ur/fa/ar pages.
        if (slug === 'LICENSE-CONTENT' && LANGS[lang].dir === 'rtl') bodyHtml = `<div dir="ltr" lang="en">${bodyHtml}</div>`;

        const html = () => renderPage({ lang, title, bodyHtml, slug });
        const wrote = writeIfChanged(path.join(outDir, `${slug}.html`), html, `${lang}/${slug}.html`);
        slugs.push(slug);
        console.log(`  ${wrote ? '✓' : '·'} ${lang}/${slug}.html${wrote ? '' : ' (unchanged)'}`);
    }

    // Per-language index: always use the purpose-built renderIndex homepage.
    // We no longer use README.md content as the index — it was designed for
    // GitHub readers, not website visitors, and was inconsistent between languages.
    const indexHtmlFn = () => renderIndex({ lang, slugs });
    const indexWrote = writeIfChanged(path.join(outDir, 'index.html'), indexHtmlFn, `${lang}/index.html`);
    console.log(`  ${indexWrote ? '✓' : '·'} ${lang}/index.html${indexWrote ? '' : ' (unchanged)'}`);
}

// Build a unique build ID — current ISO timestamp, sanitized for cache key use
const BUILD_ID = new Date().toISOString().replace(/[:.]/g, '-');

function stampServiceWorker() {
    const outPath = path.join(ROOT, 'sw.js');
    const source = readSrc('sw.js');
    // Per language: its pages (index first: the SW checks it to see which languages a visitor has) + quiz data.
    const langUrls = Object.fromEntries(buildLangs().map(l => [l, [
        `./${l}/`, ...ORDERED_ALL.map(slug => `./${l}/${slug}.html`), `./${l}/LICENSE-CONTENT.html`,
        ...(QUIZ_DATA_URL[l] ? [`./${QUIZ_DATA_URL[l]}`] : []),
    ]]));
    const stamped = source
        .replace(/^[ \t]*\/\/ __ASSET_URLS__.*$/m, () => Object.keys(ASSET_HASH).map(n => `  '${assetUrl(n, './')}',`).join('\n'))
        .replace('/*__LANG_URLS__*/{}', () => JSON.stringify(langUrls, null, 2))
        .replace(/__BUILD_ID__/g, BUILD_ID);
    fs.writeFileSync(outPath, stamped);
    console.log(`✓ sw.js stamped with build ID: ${BUILD_ID}`);
}

// ---------- Sitemap & robots.txt ----------
function buildSitemap() {
    const allSlugs = [...ORDERED_QUESTIONS, ...ORDERED_STATES];
    const today = BUILD_DATE;

    // For the two static pages not covered by the per-language content loop
    // (the root landing page and quiz.html), use each file's real filesystem
    // modification date instead of blanket "today" — otherwise these two
    // entries would force sitemap.xml to look different on every single
    // build, even when nothing anywhere actually changed.
    // Prefer the file's last commit date (stable across machines and CI checkouts);
    // fall back to mtime when git history isn't usable (shallow clone, uncommitted edits).
    const gitLastMod = (relPath) => {
        try {
            const cp = require('child_process');
            const git = (args) => cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            if (git(['rev-parse', '--is-shallow-repository']) === 'true') return null;
            if (git(['status', '--porcelain', '--', relPath])) return null;
            const d = git(['log', '-1', '--format=%cs', '--', relPath]);
            return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
        } catch (e) { return null; }
    };
    const fileLastMod = (relPath) => {
        const fromGit = gitLastMod(relPath);
        if (fromGit) return fromGit;
        try {
            return fs.statSync(path.join(ROOT, relPath)).mtime.toISOString().slice(0, 10);
        } catch (e) {
            return today; // file missing/unreadable — fall back safely
        }
    };
    const rootIndexDate = fileLastMod('index.html');
    const quizHtmlDate = fileLastMod('quiz.html');

    // Priority map: index and question sets are most important
    const priority = (slug) => {
        if (slug === 'index') return '1.0';
        if (slug.startsWith('questions-')) return '0.9';
        return '0.7'; // state pages
    };
    const changefreq = (slug) => slug.startsWith('questions-') ? 'monthly' : 'yearly';

    let urls = '';

    // Landing page
    urls += `
  <url>
    <loc>${SITE_BASE_URL}/</loc>
    ${enabledLangs().map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/"/>`).join('\n    ')}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/"/>
    <lastmod>${rootIndexDate}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
  </url>`;

    // Quiz page — high priority, it's a key feature page
    urls += `
  <url>
    <loc>${SITE_BASE_URL}/quiz.html</loc>
    <lastmod>${quizHtmlDate}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.95</priority>
  </url>`;

    // Privacy policy & Impressum (one page, all languages as tabs)
    urls += `
  <url>
    <loc>${SITE_BASE_URL}/privacy.html</loc>
    <lastmod>${fileLastMod('privacy.html')}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
  </url>`;

    // Per-language index pages
    for (const lang of buildLangs()) {
        const indexDate = PAGE_LASTMOD.get(`${lang}/index.html`) || today;
        urls += `
  <url>
    <loc>${SITE_BASE_URL}/${lang}/</loc>
    ${buildLangs().map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/"/>`).join('\n    ')}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/"/>
    <lastmod>${indexDate}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.95</priority>
  </url>`;
    }

    // Content pages — one <url> entry per language per slug, each carrying
    // the full set of hreflang alternates so search engines know every
    // language version of every page exists.
    const ALL_LANGS = enabledLangs();
    for (const slug of allSlugs) {
        const p = priority(slug);
        const cf = changefreq(slug);
        for (const lang of ALL_LANGS) {
            const altLinks = ALL_LANGS
                .map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/${slug}.html"/>`)
                .join('\n');
            const pageDate = PAGE_LASTMOD.get(`${lang}/${slug}.html`) || today;
            urls += `
  <url>
    <loc>${SITE_BASE_URL}/${lang}/${slug}.html</loc>
${altLinks}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/${slug}.html"/>
    <lastmod>${pageDate}</lastmod>
    <changefreq>${cf}</changefreq>
    <priority>${p}</priority>
  </url>`;
        }
    }

    // Only rewrite sitemap.xml if it actually differs from what's on disk —
    // same reasoning as the HTML pages: a file with no real changes
    // shouldn't get touched just because the build ran on a new day.
    const sitemapPath = path.join(ROOT, 'sitemap.xml');
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>`;

    const normalize = (s) => s.replace(/\r\n/g, '\n');
    const existingSitemap = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, 'utf8') : null;
    if (existingSitemap && normalize(existingSitemap) === normalize(sitemap)) {
        console.log('· sitemap.xml unchanged');
    } else {
        fs.writeFileSync(sitemapPath, sitemap);
        console.log('✓ sitemap.xml written');
    }

    // robots.txt
    const robots = `User-agent: *
Allow: /

Sitemap: ${SITE_BASE_URL}/sitemap.xml
`;
    fs.writeFileSync(path.join(ROOT, 'robots.txt'), robots);
    console.log('✓ robots.txt written');
}

function main() {
    runLanguageChecks();
    generateQuizData();       // before the assets: quiz.js carries the hashed URL of each language's quiz data
    writeQuizLangData();
    buildAssets();
    console.log('Building bilingual site...\n');
    for (const lang of buildLangs()) {
        console.log(`[${lang}]`);
        buildLang(lang);
    }
    // Pages runs Jekyll on purpose (no .nojekyll): _config.yml `exclude` keeps sources/ off the site.
    // None of the generated files has front matter, so Jekyll copies them through untouched.
    if (fs.existsSync(path.join(ROOT, '.nojekyll'))) fs.unlinkSync(path.join(ROOT, '.nojekyll'));
    // Also copy favicon.ico to the site root — browsers automatically
    // request /favicon.ico at the domain root as a legacy fallback,
    // regardless of the <link rel="icon"> tags in <head>. Having it there
    // too silences that (harmless but noisy) 404 in the console.
    const faviconSrc = path.join(ROOT, 'icons', 'favicon.ico');
    const faviconDest = path.join(ROOT, 'favicon.ico');
    if (fs.existsSync(faviconSrc)) {
        fs.copyFileSync(faviconSrc, faviconDest);
        console.log('✓ favicon.ico copied to site root');
    }

    console.log('[static pages]');
    stampStaticPages();
    reportPhraseCoverage();
    buildSitemap();
    generateSearchIndex();
    stampServiceWorker();
    console.log('\nDone. Commit and push the `html` branch, then enable GitHub Pages.');
}

main();
