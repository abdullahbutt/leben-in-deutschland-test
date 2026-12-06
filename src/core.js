// Behaviour shared by EVERY page: content pages get it bundled in front of assets/page.js,
// the standalone pages (quiz, landing page, privacy, 404) load assets/core.js.
// Edit THIS file, then run `npm run build`.
//
// Markup hooks (no inline handlers needed):
//   [data-theme-toggle]                   button that switches light/dark (theme set before paint by src/head.js)
//   [data-dropdown] > [data-dropdown-toggle]  opens/closes the dropdown (class "open"), closes on outside click
//   [data-dismiss="<html class>"][data-dismiss-key="<localStorage key>"]
//                                         closes a banner for good; src/head.js re-applies the class on later visits
(function () {
    'use strict';
    const root = document.documentElement;
    const save = (key, value) => { try { localStorage.setItem(key, value); } catch (e) {} };

    document.querySelectorAll('[data-theme-toggle]').forEach(btn => btn.addEventListener('click', () => {
        const next = root.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-bs-theme', next);
        save('theme', next);
    }));

    document.querySelectorAll('[data-dropdown]').forEach(drop => {
        drop.querySelector('[data-dropdown-toggle]').addEventListener('click', () => drop.classList.toggle('open'));
        document.addEventListener('click', e => { if (!drop.contains(e.target)) drop.classList.remove('open'); });
    });

    document.querySelectorAll('[data-dismiss]').forEach(btn => btn.addEventListener('click', e => {
        e.stopPropagation();
        root.classList.add(btn.getAttribute('data-dismiss'));
        save(btn.getAttribute('data-dismiss-key'), '1');
    }));

    // Service worker: offline use + "new version available" banner. sw.js sits one level above
    // this script (assets/), so the URL works from every page depth, including the 404 page.
    const swUrl = document.currentScript && new URL('../sw.js', document.currentScript.src).href;
    if (!swUrl || !('serviceWorker' in navigator)) return;

    const UPDATE_TEXT = {
        en: ['New version available', 'Refresh'],
        de: ['Neue Version verfügbar', 'Aktualisieren'],
        tr: ['Yeni sürüm mevcut', 'Yenile'],
        ru: ['Доступна новая версия', 'Обновить'],
        uk: ['Доступна нова версія', 'Оновити'],
        ur: ['نیا ورژن دستیاب ہے', 'ریفریش کریں'],
        fa: ['نسخهٔ جدید آماده است', 'بارگذاری دوباره'],
        ar: ['يتوفر إصدار جديد', 'تحديث'],
    };

    function showUpdateBanner(waitingWorker) {
        if (document.getElementById('updateBanner')) return;
        const bar = document.createElement('div');
        bar.id = 'updateBanner';
        bar.setAttribute('role', 'status');
        // In the page language (the quiz keeps <html lang> in step with its language menu). New language: add it here.
        const t = UPDATE_TEXT[document.documentElement.lang] || UPDATE_TEXT.en;
        bar.innerHTML = '<span>🔄 ' + t[0] + '</span> <button id="updateBtn">' + t[1] + '</button>';
        bar.style.cssText = 'position:fixed;left:50%;bottom:1rem;transform:translateX(-50%);width:max-content;max-width:calc(100% - 2rem);background:#1d4ed8;color:#fff;padding:0.6rem 1rem;border-radius:0.5rem;font-size:0.9rem;box-shadow:0 0.5rem 1.25rem rgba(0,0,0,0.3);z-index:1060;display:flex;gap:0.6rem;align-items:center';
        document.body.appendChild(bar);
        const btn = document.getElementById('updateBtn');
        btn.style.cssText = 'background:#fff;color:#1d4ed8;border:0;padding:0.3rem 0.75rem;border-radius:0.35rem;font-weight:600;cursor:pointer;font-size:0.85rem';
        btn.addEventListener('click', () => {
            if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' });
            else window.location.reload();
        });
    }

    window.addEventListener('load', async () => {
        try {
            const reg = await navigator.serviceWorker.register(swUrl);
            // Check for an update on every page load and hourly while the page stays open
            reg.update().catch(() => {});
            setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);

            // The SW broadcasts when an update is live; also detect a waiting worker the standard way
            navigator.serviceWorker.addEventListener('message', e => {
                if (e.data && e.data.type === 'SW_UPDATED') showUpdateBanner();
            });
            reg.addEventListener('updatefound', () => {
                const nw = reg.installing;
                if (!nw) return;
                nw.addEventListener('statechange', () => {
                    if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(nw);
                });
            });

            // Reload once the new SW takes control (after the user taps "Refresh")
            let reloading = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (reloading) return;
                reloading = true;
                window.location.reload();
            });

            // Keep this visitor's language offline (its pages + quiz data), not all 8 languages:
            // language pages live in /<lang>/, the quiz uses ?lang= or the saved preference.
            const m = location.pathname.match(/\/([a-z]{2})\/[^/]*$/);
            let lang = m && m[1];
            if (!lang && /\/quiz\.html$/.test(location.pathname)) {
                try { lang = new URLSearchParams(location.search).get('lang') || localStorage.getItem('preferredLang') || 'en'; } catch (e) { lang = 'en'; }
            }
            if (lang) navigator.serviceWorker.ready.then(r => r.active && r.active.postMessage({ type: 'CACHE_LANG', lang }));
        } catch (e) { /* SW unavailable, no problem */ }
    });
})();
