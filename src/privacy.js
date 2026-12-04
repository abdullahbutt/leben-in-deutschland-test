// Privacy & Impressum page (privacy.html). Build writes assets/privacy.js.
// Theme toggle and service worker come from core.js.

// Language tabs
const tabs = document.querySelectorAll('.lang-tabs button');
const docs = {
    en: document.getElementById('doc-en'),
    ur: document.getElementById('doc-ur'),
    de: document.getElementById('doc-de'),
    uk: document.getElementById('doc-uk'),
    fa: document.getElementById('doc-fa'),
};
function showLang(code) {
    Object.keys(docs).forEach(k => {
        docs[k].classList.toggle('hidden', k !== code);
    });
    tabs.forEach(b => {
        const active = b.dataset.lang === code;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
    });
    document.documentElement.lang = code;
    // Optical size correction for Jameel Noori Nastaleeq on Urdu tab
    document.documentElement.style.fontSize = (code === 'ur') ? '130%' : '';
    try { localStorage.setItem('privacyLang', code); } catch (e) {}
}
tabs.forEach(b => b.addEventListener('click', () => showLang(b.dataset.lang)));

// Default to user's preferred language if known, else English
let pref = 'en';
try {
    const stored = localStorage.getItem('preferredLang');
    if (stored === 'ur' || stored === 'de' || stored === 'uk' || stored === 'fa') pref = stored;
    const privacyPref = localStorage.getItem('privacyLang');
    if (docs[privacyPref]) pref = privacyPref;
} catch (e) {}
showLang(pref);
