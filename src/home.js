// Landing page / language picker (index.html). Build writes assets/home.js.
// Theme toggle, install banner and service worker come from core.js.

// Feature 10 — Live GitHub star count
(function () {
    fetch('https://api.github.com/repos/abdullahbutt/leben-in-deutschland-test')
        .then(r => r.json())
        .then(d => {
            if (d && d.stargazers_count !== undefined) {
                const el = document.getElementById('starCount');
                if (el) el.textContent = d.stargazers_count + ' stars';
            }
        })
        .catch(() => {}); // Fail silently — static fallback text already in place
})();

// Remember language choice
document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        try { localStorage.setItem('preferredLang', btn.dataset.lang); } catch (e) {}
    });
});

// Auto-redirect on repeat visits (only if no ?stay param)
(function () {
    if (new URLSearchParams(location.search).has('stay')) return;
    try {
        const pref = localStorage.getItem('preferredLang');
        const btn = pref && document.querySelector('.lang-btn[data-lang="' + pref + '"]');
        if (btn) location.replace(btn.getAttribute('href'));
    } catch (e) {}
})();
