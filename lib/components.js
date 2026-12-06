/**
 * lib/components.js - page parts: the prev/next pager, the install-as-app bar and the wordFeather banner.
 * Moved out of build.js unchanged; build.js imports it.
 */
const { LANGS } = require('../languages');
const { t } = require('../strings');
const { TITLES } = require('./data/titles');
const { UI } = require('./data/ui');
const { A11Y } = require('./data/a11y');
const { WORDFEATHER_URL, ORDERED_QUESTIONS, ORDERED_STATES, ORDERED_ALL } = require('./site');
const { escapeHtml } = require('./html-utils');

// ---------- Navigation pager ----------
function renderNavPager({ lang, slug }) {
    const ui = UI[lang];
    const titles = TITLES[lang];

    const optgroup = (label, items) =>
        `<optgroup label="${escapeHtml(label)}">${
            items.map(s =>
                `<option value="./${s}.html"${s === slug ? ' selected' : ''}>${escapeHtml(titles[s] || s)}</option>`
            ).join('')
        }</optgroup>`;

    const jumpSelect =
        `<div class="pager-jump">
            <select onchange="if(this.value)window.location.href=this.value" aria-label="${escapeHtml(ui.navJump)}">
                <option value="">${escapeHtml(ui.navJump)}</option>
                <option value="../quiz.html?lang=${lang}">🎯 ${t('quizOption', lang)}</option>
                ${optgroup(ui.navQuestions, ORDERED_QUESTIONS)}
                ${optgroup(ui.navStates, ORDERED_STATES)}
            </select>
        </div>`;

    // Index page: jump-only variant + random button
    if (slug === 'index') {
        return `
        <nav class="nav-pager nav-pager--jump-only" aria-label="${(A11Y[lang] || A11Y.en).jump}">
            ${jumpSelect}
            <button type="button" class="pager-btn pager-random">${escapeHtml(ui.randomBtn)}</button>
        </nav>`;
    }

    const idx = ORDERED_ALL.indexOf(slug);
    if (idx === -1) return '';

    const prev = idx > 0 ? ORDERED_ALL[idx - 1] : null;
    const next = idx < ORDERED_ALL.length - 1 ? ORDERED_ALL[idx + 1] : null;

    const prevBtn = prev
        ? `<a class="pager-btn" href="./${prev}.html" rel="prev">${escapeHtml(ui.navPrev)} ${escapeHtml(titles[prev] || prev)}</a>`
        : `<span class="pager-btn disabled">${escapeHtml(ui.navPrev)}</span>`;
    const nextBtn = next
        ? `<a class="pager-btn" href="./${next}.html" rel="next">${escapeHtml(titles[next] || next)} ${escapeHtml(ui.navNext)}</a>`
        : `<span class="pager-btn disabled">${escapeHtml(ui.navNext)}</span>`;

    return `
        <nav class="nav-pager" aria-label="${(A11Y[lang] || A11Y.en).pager}">
            ${prevBtn}
            ${jumpSelect}
            <button type="button" class="pager-btn pager-random">${escapeHtml(ui.randomBtn)}</button>
            ${nextBtn}
        </nav>`;
}

// ---------- Closable / collapsible "Install as app" top bar ----------
// Shown only on each language's home page (slug === 'index').
function renderPwaBar(lang) {
    const ui = UI[lang] || UI.en;
    const dir = LANGS[lang].dir;
    return `
    <div id="installBanner" class="install-banner-wrap" dir="${dir}">
        <div class="container">
            <div class="install-banner">
                <div class="install-banner-bar">
                    <span class="install-banner-icon">📱</span>
                    <span class="install-banner-text">${escapeHtml(ui.pwaTitle)}</span>
                </div>
                <button type="button" id="installBannerClose" class="install-banner-close" data-dismiss="install-banner-off" data-dismiss-key="leben_install_banner_dismissed" aria-label="${escapeHtml(ui.pwaClose)}">✕</button>
                <div id="installBannerPanel" class="install-banner-panel">
                    <div class="row g-2">
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🍎 ${escapeHtml(ui.pwaIphone)}</div><div>${escapeHtml(ui.pwaIphoneSteps)}</div></div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🤖 ${escapeHtml(ui.pwaAndroid)}</div><div>${escapeHtml(ui.pwaAndroidSteps)}</div></div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🖥️ ${escapeHtml(ui.pwaMac)}</div><div>${escapeHtml(ui.pwaMacSteps)}</div></div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🪟 ${escapeHtml(ui.pwaWindows)}</div><div>${escapeHtml(ui.pwaWindowsSteps)}</div></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>`;
}

// ---------- Closable "Learn Deutsch at wordFeather" top banner ----------
// Shown on EVERY page (not just the homepage) — this is the primary
// upsell surface since footer links get very little visibility.
function renderWordfeatherBanner(lang) {
    const ui = UI[lang] || UI.en;
    const dir = LANGS[lang].dir;
    return `
    <div class="wf-banner" id="wfBanner" dir="${dir}">
        <div class="wf-banner-inner">
            <span class="wf-banner-icon">📚</span>
            <span class="wf-banner-text">${escapeHtml(ui.wfBannerText)}</span>
            <a class="wf-banner-cta" href="${WORDFEATHER_URL}" target="_blank" rel="noopener">${escapeHtml(ui.wfBannerCta)}</a>
            <button type="button" class="wf-banner-close" id="wfBannerClose" data-dismiss="wf-banner-off" data-dismiss-key="wfBannerDismissed" aria-label="${escapeHtml(ui.pwaClose)}">×</button>
        </div>
    </div>`;
}

module.exports = { renderNavPager, renderPwaBar, renderWordfeatherBanner };
