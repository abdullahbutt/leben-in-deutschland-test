// Client script for the generated content pages (every enabled language): study tools (learned questions,
// hidden answers, filter),
// home-page search and progress, random/print/reset buttons, back-to-top.
// Build: src/core.js and src/progress.js are prepended, the placeholders are filled, output is assets/page.js.
// Edit THIS file (not assets/page.js), then run `npm run build`.
(function () {
    'use strict';

    const ORDERED_ALL = /*__ORDERED_ALL__*/[];
    // Per-language strings, generated from strings.js and the language registry by build.js.
    const I18N = /*__I18N__*/{};
    const QUESTION_WORD_RE = new RegExp('(?:' + I18N.questionWords.join('|') + ')\\s+(\\d+)');
    const PAGE_SLUG = decodeURIComponent(location.pathname.split('/').pop() || '').replace(/\.html$/, '');

    // Random question navigation
    window.goRandom = function () {
        const choices = ORDERED_ALL.filter(s => s !== PAGE_SLUG);
        const pick = choices[Math.floor(Math.random() * choices.length)];
        window.location.href = './' + pick + '.html';
    };

    const LANG = document.documentElement.lang;
    const tr = table => (table && (table[LANG] !== undefined ? table[LANG] : table.en));

    // Buttons: random question, print, reset progress
    document.querySelectorAll('.pager-random').forEach(b => b.addEventListener('click', window.goRandom));
    document.querySelectorAll('[data-print]').forEach(b => b.addEventListener('click', () => window.print()));
    document.querySelectorAll('[data-reset-progress]').forEach(b => b.addEventListener('click', () => {
        if (confirm(b.getAttribute('data-reset-progress'))) {
            Progress.reset();
            location.reload();
        }
    }));

    // Language home page: search all questions (index loaded on first keystroke)
    (function () {
        const input = document.getElementById('searchInput');
        const results = document.getElementById('searchResults');
        if (!input || !results) return;
        const searchField = tr(I18N.searchField);
        let searchData = null;

        const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        function highlight(text, query) {
            const i = (text || '').toLowerCase().indexOf(query.toLowerCase());
            if (!query || i === -1) return esc(text);
            return esc(text.slice(0, i)) + '<mark class="idx-search-mark">' + esc(text.slice(i, i + query.length)) +
                '</mark>' + esc(text.slice(i + query.length));
        }
        function loadIndex(cb) {
            if (searchData) { cb(); return; }
            fetch('../search-index.json')
                .then(r => r.json())
                .then(d => { searchData = d; cb(); })
                .catch(() => { searchData = []; });
        }
        function doSearch(q) {
            const lq = q.toLowerCase();
            const has = v => v && v.toLowerCase().includes(lq);
            const matches = searchData.filter(item => has(item.de) || has(item[searchField || 'en'])).slice(0, 10);
            results.innerHTML = matches.length
                ? matches.map(item =>
                    '<a class="idx-search-result" href="' + esc('./' + item.slug + '.html#q-' + item.id) + '">' +
                    '<div class="idx-search-result-num">' + esc(tr(I18N.questionWord)) + item.id + '</div>' +
                    '<div class="idx-search-result-text">' + highlight(searchField ? (item[searchField] || item.de) : item.de, q) + '</div>' +
                    '</a>').join('')
                : '<div class="idx-search-empty">' + esc(tr(I18N.noResults)) + '</div>';
            results.classList.add('visible');
        }

        input.addEventListener('input', function () {
            const q = this.value.trim();
            if (q.length < 2) { results.classList.remove('visible'); return; }
            loadIndex(() => doSearch(q));
        });
        document.addEventListener('click', e => {
            if (!input.contains(e.target) && !results.contains(e.target)) results.classList.remove('visible');
        });
    })();

    // Study tools on the question pages: mark as learned (folds the question to one line), hide the
    // answers until asked, show only what is not learned yet. The HTML itself always holds everything
    // in full, so search engines and visitors without JavaScript see all answers.
    (function () {
        const card = document.querySelector('.content-card');
        const VIEW_KEY = 'studyView';                 // { hide: answers hidden, open: only not learned }
        const view = Object.assign({ hide: false, open: false }, Progress.read(VIEW_KEY, {}));
        const make = (tag, className, text) => {
            const el = document.createElement(tag);
            el.className = className;
            if (tag === 'button') el.type = 'button';
            if (text) el.textContent = text;
            return el;
        };

        // Wrap every question: <section class="q"> heading, tools, <div class="q-body"> the rest </div></section>
        const questions = [];
        (card ? card.querySelectorAll('h3') : []).forEach(h3 => {
            const m = h3.textContent.match(QUESTION_WORD_RE);
            if (!m) return;
            const n = parseInt(m[1], 10);
            const section = make('section', 'q'), body = make('div', 'q-body'), tools = make('div', 'q-tools');
            body.id = 'q-body-' + n;
            h3.before(section);
            section.append(h3);
            while (section.nextSibling && !/^(H[1-3]|HR)$/.test(section.nextSibling.nodeName)) body.append(section.nextSibling);
            section.append(tools, body);
            if (section.nextSibling && section.nextSibling.nodeName === 'HR') section.append(section.nextSibling);

            const german = body.querySelector('p');
            const q = {
                id: n > 300 ? PAGE_SLUG + '-' + n : n, h3, section, body,
                unfolded: false, revealed: false, picked: null,
                rows: [...body.querySelectorAll('tbody tr')],
                mark: make('button', 'mark-learned-btn'),
                fold: make('button', 'q-fold'),
                reveal: make('button', 'q-reveal', tr(I18N.showAnswer)),
            };
            q.correct = q.rows.findIndex(r => r.cells[0].textContent.includes('✅'));
            // One-line version of a learned question: its German text (first line, without the language label)
            const label = make('span', 'q-fold-text', german
                ? (german.querySelector('span[lang="de"]') || { textContent: german.textContent.split('\n')[0].replace(/^[^:]*:\s*/, '') }).textContent.trim() : '');
            label.lang = 'de';
            label.dir = 'ltr';
            q.fold.append(label);
            q.fold.setAttribute('aria-controls', body.id);
            tools.append(q.mark, q.fold);
            const table = body.querySelector('.table-wrap');
            if (table) table.after(q.reveal);

            q.mark.addEventListener('click', () => {
                const on = !Progress.learned().has(q.id);
                Progress.mark(q.id, on);
                q.unfolded = false;
                render();
                if (q.section.hidden) {               // filtered out: go on with the next open question
                    const next = questions.slice(questions.indexOf(q)).find(x => !x.section.hidden);
                    (next ? next.mark : openBtn).focus({ preventScroll: true });
                }
            });
            q.fold.addEventListener('click', () => { q.unfolded = !q.unfolded; render(); });
            q.reveal.addEventListener('click', () => { q.revealed = true; render(); });
            // With hidden answers the options can be tapped, like in the quiz
            q.rows.forEach((row, i) => row.addEventListener('click', () => {
                if (view.hide && !q.revealed) { q.revealed = true; q.picked = i; render(); }
            }));
            questions.push(q);
        });
        if (!questions.length) return;

        const bar = make('div', 'study-bar');
        const hideBtn = make('button', 'study-toggle', tr(I18N.hideAnswers));
        const openBtn = make('button', 'study-toggle', tr(I18N.onlyOpen));
        const count = make('span', 'study-count');
        count.dir = 'ltr';
        const allDone = make('p', 'study-done', tr(I18N.allLearned));
        bar.append(hideBtn, openBtn, count);
        questions[0].section.before(bar, allDone);
        hideBtn.addEventListener('click', () => {
            view.hide = !view.hide;
            questions.forEach(q => { q.revealed = false; q.picked = null; });
            Progress.write(VIEW_KEY, view);
            render();
        });
        openBtn.addEventListener('click', () => {
            view.open = !view.open;
            questions.forEach(q => { q.unfolded = false; });
            Progress.write(VIEW_KEY, view);
            render();
        });

        function render() {
            const learned = Progress.learned();
            let done = 0;
            questions.forEach(q => {
                const isLearned = learned.has(q.id), hidden = view.hide && !q.revealed;
                if (isLearned) done++;
                q.section.hidden = view.open && isLearned && !q.unfolded;
                q.section.classList.toggle('folded', isLearned && !q.unfolded);
                q.section.classList.toggle('answer-hidden', hidden);
                q.body.hidden = isLearned && !q.unfolded;
                q.fold.hidden = !isLearned;
                q.fold.setAttribute('aria-expanded', String(!q.body.hidden));
                q.reveal.hidden = !hidden;
                q.mark.classList.toggle('learned', isLearned);
                q.mark.setAttribute('aria-pressed', String(isLearned));
                q.mark.textContent = tr(isLearned ? I18N.learned : I18N.mark);
                q.rows.forEach((row, i) => {
                    const wrong = !hidden && q.picked === i && i !== q.correct;
                    row.cells[0].textContent = !hidden && i === q.correct ? '✅' : wrong ? '❌' : '○';
                    row.classList.toggle('picked-wrong', wrong);
                });
            });
            hideBtn.setAttribute('aria-pressed', String(view.hide));
            openBtn.setAttribute('aria-pressed', String(view.open));
            count.textContent = '✓ ' + done + ' / ' + questions.length;
            allDone.hidden = !(view.open && done === questions.length);
        }

        // A link to one question (search result) opens it even if it is learned
        function openTarget() {
            const q = questions.find(x => '#' + x.h3.id === location.hash);
            if (!q) return;
            q.unfolded = true;
            render();
            q.h3.scrollIntoView();
        }
        render();
        openTarget();
        window.addEventListener('hashchange', openTarget);
        // Back from the quiz (page kept in memory) or changed in another tab
        window.addEventListener('pageshow', e => { if (e.persisted) render(); });
        window.addEventListener('storage', render);
    })();

    // Index page: general (1-300) and state-question progress, plus per-state "n/10" badges
    // (general ids are plain numbers, state ids are "<slug>-<n>")
    (function () {
        const fill = document.getElementById('ptStateFill');
        if (!fill) return;
        const learned = [...Progress.learned()];
        const setBar = (prefix, n, max) => {
            const pct = Math.min(100, Math.round(n / max * 100));
            document.getElementById(prefix + 'Count').textContent = n;
            document.getElementById(prefix + 'Pct').textContent = pct + '%';
            document.getElementById(prefix + 'Fill').style.width = pct + '%';
        };
        setBar('pt', learned.filter(v => typeof v === 'number').length, 300);
        const ids = new Set(learned);
        let total = 0;
        document.querySelectorAll('[data-count-for]').forEach(el => {
            const slug = el.getAttribute('data-count-for');
            let n = 0;
            for (let i = 301; i <= 310; i++) if (ids.has(slug + '-' + i)) n++;
            total += n;
            el.textContent = n ? n + '/10' : '';
            el.classList.toggle('done', n === 10);
        });
        setBar('ptState', total, 160);
    })();

    // Back-to-top button — appears once user scrolls a bit
    const btt = document.getElementById('backToTop');
    if (btt) {
        const toggleBtt = () => btt.classList.toggle('visible', window.scrollY > 120);
        window.addEventListener('scroll', toggleBtt, { passive: true });
        toggleBtt();
        btt.addEventListener('click', () => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

})();
