// Quiz app (quiz.html). Build fills /*__LANGUAGES__*/ from languages.js and writes assets/quiz.js.
// Edit THIS file, then run `npm run build`.
// Quiz languages (menu entry, header name, RTL font), generated from languages.js by the build.
// To add a language: add it to languages.js, then give it a UI block below.
var LANGUAGES = /*__LANGUAGES__*/{};

// Language menu. Open/close is handled by core.js ([data-dropdown]); the menu fonts come from quiz.css.
function buildQuizLangMenu() {
    var menu = document.getElementById('qlMenu');
    menu.innerHTML = '';
    Object.keys(LANGUAGES).forEach(function(code) {
        var L = LANGUAGES[code];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'qlOpt-' + code;
        btn.lang = code;
        btn.setAttribute('role', 'menuitem');
        btn.innerHTML = '<span class="fi fi-' + L.flag + '"></span> ' + L.name;
        btn.addEventListener('click', function () {
            document.getElementById('qlDrop').classList.remove('open');
            setQuizLang(code);
        });
        menu.appendChild(btn);
    });
}
buildQuizLangMenu();
function updateQuizLangDropdown(lang) {
    var L = LANGUAGES[lang] || LANGUAGES.en;
    var icon = document.getElementById('qlFlagIcon');
    var label = document.getElementById('qlLangLabel');
    if (icon) { icon.className = 'fi fi-' + L.flag; }
    if (label) label.textContent = L.name;
    Object.keys(LANGUAGES).forEach(function(l) {
        var btn = document.getElementById('qlOpt-' + l);
        if (btn) btn.classList.toggle('active', l === lang);
    });
}

// ── Data & state ──────────────────────────────────────────────────────────────
// Quiz data of each language (German + that language), hashed URLs filled in by the build.
const QUIZ_DATA = /*__QUIZ_DATA__*/{};
let DATA = null;         // quiz-data/<LANG>.json
let LANG = 'en';        // 'en' | 'ur' | 'de'
let quiz = {            // active quiz session
    questions: [],      // array of {q, shuffledOptions, correctIndex, yourAnswer}
    current:   0,
    timer:     null,
    seconds:   0,
    mode:      'full',  // 'full' | 'state' | 'general'
    answered:  false,
};

// Quiz UI text per language: locales/quiz.json, injected by build.js (a new language only needs a block there).
const UI = /*__QUIZ_UI__*/{};

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
    // Language: URL param (set by content-page nav links) takes priority,
    // then site preference, then default to English.
    try {
        const urlLang = new URLSearchParams(window.location.search).get('lang');
        if (urlLang && LANGUAGES[urlLang]) {
            LANG = urlLang;
            localStorage.setItem('preferredLang', LANG); // persist for next visit
        } else {
            LANG = localStorage.getItem('preferredLang') || 'en';
        }
    } catch(e){ LANG = 'en'; }
    if (!LANGUAGES[LANG]) LANG = 'en';
    updateQuizLangDropdown(LANG);

    // Load quiz data
    try {
        DATA = await loadQuizData(LANG);
    } catch(e) {
        alert('Could not load quiz data. Please check your connection and reload.');
        return;
    }

    applyUiLang();
    buildStateGrid();
    buildGenGrid();
    quiz.weakQuestions = [];
    renderHistory(); // pre-render history on results screen
}
function applyUiLang() {
    updateQuizLangDropdown(LANG);
    const u = UI[LANG] || UI.en;
    const set = (id, val) => { const el = document.getElementById(id); if(el) el.textContent = val; };
    document.title = u.docTitle;
    set('txt-brand', (LANGUAGES[LANG] || LANGUAGES.en).brand);
    document.documentElement.lang = LANG;
    set('txt-quizTitle',  u.quizTitle);
    set('txt-quizSub',    u.quizSub);
    set('txt-mode1title', u.mode1title);
    set('txt-mode1sub',   u.mode1sub);
    set('txt-mode2title', u.mode2title);
    set('txt-mode2sub',   u.mode2sub);
    set('txt-mode3title', u.mode3title);
    set('txt-mode3sub',   u.mode3sub);
    document.querySelectorAll('.txt-back').forEach(el => { el.textContent = u.back; });
    set('txt-stateTitle', u.stateTitle);
    set('txt-stateSub',   u.stateSub);
    set('txt-genTitle',   u.genTitle);
    set('txt-genSub',     u.genSub);
    set('txt-cancelQuiz', u.cancelQuiz);
    set('txt-newQuiz',    u.newQuiz);
    set('txt-quizBackHome', u.backHome);
    // Update back-to-home href to match selected language
    const homeLink = document.getElementById('quizBackHome');
    if (homeLink) homeLink.href = LANG + '/index.html';
    // Quiz content is always German (LTR), so never apply RTL to the body.
    // Arabic mode changes font and font-size only — not direction.
    document.body.style.direction = 'ltr';
    // RTL UI text inside that LTR page: quiz.css lays it out per line (.ui-rtl), see there.
    document.documentElement.classList.toggle('ui-rtl', !!(LANGUAGES[LANG] && LANGUAGES[LANG].rtl));
    var LF = LANGUAGES[LANG];
    if (LF && LF.font) {
        document.body.style.fontFamily = LF.font + ", Inter, serif";
        document.documentElement.style.fontSize = LF.size;
    } else {
        document.body.style.fontFamily = "Inter, system-ui, sans-serif";
        document.documentElement.style.fontSize = '';
    }
}

// Switch the quiz language (from the language menu)
async function loadQuizData(lang) {
    const r = await fetch(QUIZ_DATA[lang] || QUIZ_DATA.en);
    if (!r.ok) throw new Error('quiz data ' + r.status);
    return r.json();
}

async function setQuizLang(lang) {
    LANG = lang;
    try { localStorage.setItem('preferredLang', LANG); } catch(e){}
    updateQuizLangDropdown(LANG);
    applyUiLang();
    // Load the new language's translations and explanations; a quiz in progress keeps its
    // questions and answers, only the question objects are swapped for the new language's.
    let data;
    try { data = await loadQuizData(lang); } catch(e) { data = null; }
    if (lang !== LANG) return;               // another language was picked meanwhile
    if (data) {
        DATA = data;
        const byId = new Map();
        DATA.general.forEach(q => byId.set(q.id, q));
        Object.values(DATA.states).forEach(st => st.questions.forEach(q => byId.set(q.id, q)));
        quiz.questions.forEach(item => { item.q = byId.get(item.q.id) || item.q; });
        if (quiz.weakQuestions) quiz.weakQuestions = quiz.weakQuestions.map(q => byId.get(q.id) || q);
    }
    buildStateGrid();
    buildGenGrid();
}

// ── Screen management ─────────────────────────────────────────────────────────
function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(id).classList.add('active');
    window.scrollTo(0, 0);
}

// ── Mode selection ────────────────────────────────────────────────────────────
// ── Cancel quiz mid-session ───────────────────────────────────────────────────
function cancelQuiz() {
    const u = UI[LANG] || UI.en;
    if (!confirm(u.cancelConfirm)) return;
    clearInterval(quiz.timer);
    quiz.timer = null;
    showScreen('screenMode');
}

function startMode(mode) {
    quiz.mode = mode;
    if (mode === 'full') {
        // Auto-pick a random state — the real test assigns one based on where you live.
        // For practice, we pick randomly so the quiz starts immediately with no extra step.
        if (!DATA) return;
        const slugs = Object.keys(DATA.states);
        const randomSlug = slugs[Math.floor(Math.random() * slugs.length)];
        launchStateQuiz(randomSlug);
        return;
    }
    if (mode === 'state') showScreen('screenState');   // titles come from applyUiLang
    if (mode === 'general') showScreen('screenGeneral');
}

// ── State grid ────────────────────────────────────────────────────────────────
// Right-to-left languages with their own font: style a button for that language.
function applyLangFont(el) {
    var L = LANGUAGES[LANG];
    if (L && L.rtl && L.font) { el.style.fontFamily = L.font + ', serif'; el.style.direction = 'rtl'; el.style.lineHeight = '2'; }
}

function buildStateGrid() {
    if (!DATA) return;
    const grid = document.getElementById('stateGrid');
    grid.innerHTML = '';
    const nameKey = 'name_' + LANG;
    Object.values(DATA.states).forEach(state => {
        const btn = document.createElement('button');
        btn.className = 'state-btn';
        applyLangFont(btn);
        btn.textContent = state[nameKey] || state.name_de;
        btn.addEventListener('click', () => launchStateQuiz(state.slug));
        grid.appendChild(btn);
    });
}

function launchStateQuiz(slug) {
    const state = DATA.states[slug];
    if (quiz.mode === 'full') {
        // Real test: 30 random general + 3 state
        const shuffled = shuffle([...DATA.general]);
        const general30 = shuffled.slice(0, 30);
        // Each state has 10 questions; the real test draws 3 of them at random.
        const stateQs   = shuffle([...state.questions]).slice(0, 3);
        startQuiz([...general30, ...stateQs], true);
    } else {
        // State practice: just 3 state questions, no timer
        startQuiz([...state.questions], false);
    }
}

// ── General set grid ──────────────────────────────────────────────────────────
function buildGenGrid() {
    if (!DATA) return;
    const grid = document.getElementById('genGrid');
    grid.innerHTML = '';
    const u = UI[LANG] || UI.en;
    const sets = [[1, 50], [51, 100], [101, 150], [151, 200], [201, 250], [251, 300]];
    sets.forEach(set => {
        const btn = document.createElement('button');
        btn.className = 'state-btn';
        applyLangFont(btn);
        btn.textContent = u.setLabel.replace('{a}', set[0]).replace('{b}', set[1]);
        btn.addEventListener('click', () => {
            const qs = DATA.general.filter(q => q.id >= set[0] && q.id <= set[1]);
            startQuiz(qs, false);
        });
        grid.appendChild(btn);
    });
}

// ── Quiz engine ───────────────────────────────────────────────────────────────
function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function startQuiz(questions, withTimer) {
    clearInterval(quiz.timer);
    quiz.questions = questions.map(q => ({
        q,
        shuffledOptions: shuffleOptions(q),
        yourAnswer: -1,
    }));
    quiz.current  = 0;
    quiz.answered = false;
    quiz.exam     = !!withTimer;   // real-exam simulation: no feedback until the results screen

    if (withTimer) {
        quiz.seconds = 60 * 60; // 60 minutes
        startTimer();
    } else {
        document.getElementById('timer').style.display = 'none';
        quiz.seconds = -1;
    }

    showScreen('screenQuiz');
    renderQuestion();
}

function shuffleOptions(q) {
    // Return shuffled indices so options appear in random order
    const indices = q.options.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    // correctIndex in shuffled array
    const correctAtShuffled = indices.indexOf(q.correct);
    return { indices, correctAtShuffled };
}

function renderQuestion() {
    const u = UI[LANG] || UI.en;
    const item = quiz.questions[quiz.current];
    const q    = item.q;
    const total = quiz.questions.length;
    const cur   = quiz.current + 1;

    // Progress
    document.getElementById('qProgress').textContent =
        `${u.question} ${cur} ${u.of} ${total}`;
    document.getElementById('qNum').textContent =
        `${u.question} ${cur}`;   // always show position number, not string ID
    document.getElementById('progressFill').style.width =
        `${((cur - 1) / total) * 100}%`;

    // Question text — German only (the real test is in German)
    document.getElementById('qDe').textContent = q.de || '';

    // Question image — some questions (coat of arms, map/state identification) require a picture
    const qImageEl = document.getElementById('qImage');
    if (q.image) {
        // Reserve the image's space before it loads (quiz-data carries the .webp size)
        if (q.imageSize) { qImageEl.width = q.imageSize[0]; qImageEl.height = q.imageSize[1]; }
        else { qImageEl.removeAttribute('width'); qImageEl.removeAttribute('height'); }
        qImageEl.src = q.image;
        qImageEl.alt = q.de || '';
        qImageEl.style.display = 'block';
    } else {
        qImageEl.removeAttribute('src');
        qImageEl.style.display = 'none';
    }

    const transEl = document.getElementById('qTrans');
    transEl.textContent = '';  // no translation during quiz — practice reading German
    transEl.className = 'q-translation';

    // Options — always German (simulates the real test)
    const grid = document.getElementById('optionsGrid');
    grid.innerHTML = '';
    const labels = ['A', 'B', 'C', 'D'];
    const { indices } = item.shuffledOptions;

    indices.forEach((originalIdx, shufflePos) => {
        const opt = q.options[originalIdx];
        const btn = document.createElement('button');
        btn.className = 'opt-btn';
        // Options always in German — the Einbürgerungstest is in German
        const optText = opt.de || opt.en || '';
        btn.innerHTML = `<span class="opt-label">${labels[shufflePos]}</span><span>${optText}</span>`;
        btn.addEventListener('click', () => answerQuestion(shufflePos));
        grid.appendChild(btn);
    });

    // Hide explanation + next
    document.getElementById('explBox').classList.remove('show');
    document.getElementById('btnNext').classList.remove('show');
    quiz.answered = false;
}

function answerQuestion(shufflePos) {
    if (quiz.answered) return;
    quiz.answered = true;
    const u = UI[LANG] || UI.en;
    const item = quiz.questions[quiz.current];
    const { indices, correctAtShuffled } = item.shuffledOptions;
    item.yourAnswer = shufflePos;

    // Exam simulation (timed full test): like the real test, give no feedback or
    // explanation while answering - results and translations come on the final screen.
    if (quiz.exam) {
        document.querySelectorAll('.opt-btn').forEach((btn, i) => {
            btn.disabled = true;
            if (i === shufflePos) btn.classList.add('selected');
        });
        const btnNextExam = document.getElementById('btnNext');
        const isLastExam = quiz.current === quiz.questions.length - 1;
        btnNextExam.textContent = isLastExam ? u.finish : u.next;
        btnNextExam.classList.add('show');
        return;
    }

    // Disable all buttons and highlight
    const btns = document.querySelectorAll('.opt-btn');
    btns.forEach((btn, i) => {
        btn.disabled = true;
        if (i === correctAtShuffled) btn.classList.add('correct');
        else if (i === shufflePos)   btn.classList.add('wrong');
    });

    // Explanation
    const q = item.q;
    // quiz-data/<lang>.json carries exp_<lang> (English where a translation is missing)
    const explText = q['exp_' + LANG] || q.exp_en;
    const explEl = document.getElementById('explBox');
    explEl.textContent = explText || '';
    explEl.className = (LANGUAGES[LANG] && LANGUAGES[LANG].explClass ? 'explanation-box ' + LANGUAGES[LANG].explClass + ' show' : 'explanation-box show');
    explEl.style.direction = (LANGUAGES[LANG] && LANGUAGES[LANG].rtl && LANG !== 'ur' && q['exp_' + LANG]) ? 'rtl' : '';

    // Next / Finish button
    const btnNext = document.getElementById('btnNext');
    const isLast = quiz.current === quiz.questions.length - 1;
    btnNext.textContent = isLast ? u.finish : u.next;
    btnNext.classList.add('show');
}

document.getElementById('btnNext').addEventListener('click', () => {
    quiz.current++;
    if (quiz.current >= quiz.questions.length) {
        finishQuiz();
    } else {
        renderQuestion();
    }
});

// ── Timer ─────────────────────────────────────────────────────────────────────
function startTimer() {
    const el = document.getElementById('timer');
    el.style.display = 'block';
    quiz.timer = setInterval(() => {
        quiz.seconds--;
        const m = Math.floor(quiz.seconds / 60);
        const s = quiz.seconds % 60;
        el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
        el.className = quiz.seconds < 300 ? 'timer urgent' : 'timer';
        if (quiz.seconds <= 0) { clearInterval(quiz.timer); finishQuiz(); }
    }, 1000);
}

// ── Score history (localStorage) ─────────────────────────────────────────────
const HISTORY_KEY = 'quizHistory';
const MAX_HISTORY = 5;

function saveScore(score, total, mode, passed) {
    try {
        const history = getHistory();
        history.unshift({
            score, total, mode, passed,
            date: new Date().toLocaleDateString(),
        });
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)));
    } catch(e) {}
}

function getHistory() {
    try {
        return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    } catch(e) { return []; }
}

function renderHistory() {
    const u = UI[LANG] || UI.en;
    const section = document.getElementById('historySection');
    const history = getHistory();
    if (history.length === 0) {
        section.innerHTML = `<div class="history-section"><p class="history-title">${escHtml(u.historyTitle)}</p><p style="color:var(--muted);font-size:.85rem;">${escHtml(u.historyEmpty)}</p></div>`;
        return;
    }
    const items = history.map(h => {
        const modeLabel = h.mode === 'full'
            ? u.historyFull
            : h.mode === 'state'
            ? u.historyState
            : u.historyPractice;
        const verdict = h.mode === 'full'
            ? `<span class="${h.passed ? 'h-pass' : 'h-fail'}">${h.passed ? u.historyPass : u.historyFail}</span>`
            : '';
        return `<div class="history-item">
            <span class="h-score">${h.score}/${h.total}</span>
            <span style="color:var(--muted);font-size:.82rem;">${modeLabel}</span>
            ${verdict}
            <span class="h-date">${h.date}</span>
        </div>`;
    }).join('');
    section.innerHTML = `<div class="history-section"><p class="history-title">${escHtml(u.historyTitle)}</p><div class="history-list">${items}</div></div>`;
}

// ── Results ───────────────────────────────────────────────────────────────────
function finishQuiz() {
    clearInterval(quiz.timer);
    const u = UI[LANG] || UI.en;
    const total = quiz.questions.length;
    const isPracticeMode = total !== 33;

    let correct = 0;
    const wrong = [];

    quiz.questions.forEach(item => {
        const { correctAtShuffled } = item.shuffledOptions;
        if (item.yourAnswer === correctAtShuffled) {
            correct++;
        } else {
            wrong.push(item);
        }
    });

    const passed = correct >= 17 && total >= 33;

    // Save to history
    saveScore(correct, total, quiz.mode, passed);

    // Verdict
    const verdictBox = document.getElementById('verdictBox');
    verdictBox.className = `verdict ${passed || isPracticeMode ? 'pass' : 'fail'}`;
    document.getElementById('verdictWord').textContent = isPracticeMode
        ? u.practiceScore.replace('{c}', correct).replace('{t}', total)
        : passed ? u.bestanden : u.nichtBestanden;
    document.getElementById('scoreNum').textContent = `${correct} / ${total}`;
    document.getElementById('scoreSub').textContent = isPracticeMode
        ? u.practiceSummary.replace('{n}', correct)
        : u.passMark;

    // Wrong answers review
    const reviewEl = document.getElementById('wrongReview');
    reviewEl.innerHTML = '';
    if (wrong.length > 0) {
        const title = document.createElement('p');
        title.className = 'review-title';
        title.textContent = u.reviewTitle;
        reviewEl.appendChild(title);

        wrong.forEach(item => {
            const q = item.q;
            const { indices, correctAtShuffled } = item.shuffledOptions;
            const correctOrigIdx = indices[correctAtShuffled];
            const correctOpt     = q.options[correctOrigIdx];
            let yourOptText = '—';
            if (item.yourAnswer >= 0) {
                const yourOrigIdx = indices[item.yourAnswer];
                const yourOpt     = q.options[yourOrigIdx];
                yourOptText = yourOpt.de || yourOpt.en; // same language as the correct answer below
            }
            const correctText = correctOpt.de || correctOpt.en;
            const qText       = q.de; // always German — the test is in German
            const div = document.createElement('div');
            div.className = 'review-item';
            div.style.direction = 'ltr'; // review content is German
            // Translations + explanation in the selected language (German UI: explanation only)
            const qTrans   = LANG !== 'de' ? (q[LANG] || '') : '';
            const cTrans   = LANG !== 'de' ? (correctOpt[LANG] || '') : '';
            const explText = q['exp_' + LANG] || q.exp_en || '';
            const rtl      = (LANGUAGES[LANG] && LANGUAGES[LANG].rtl) ? ' dir="rtl" lang="' + LANG + '"' : '';
            const transHtml = (qTrans || cTrans || explText) ? `
                <div class="review-trans"${rtl}>
                    ${qTrans ? `<div>${escHtml(qTrans)}</div>` : ''}
                    ${cTrans ? `<div class="review-correct">✓ ${escHtml(cTrans)}</div>` : ''}
                    ${explText ? `<div class="rt-expl">${escHtml(explText)}</div>` : ''}
                </div>` : '';
            const imgHtml = q.image ? `<img class="review-image" src="${escHtml(q.image)}" alt="" loading="lazy" decoding="async">` : '';
            div.innerHTML = `
                <div class="review-q">${escHtml(qText || q.de)}</div>
                ${imgHtml}
                <div class="review-your">✗ ${uiLabel(u.yourAnswer)} ${escHtml(yourOptText)}</div>
                <div class="review-correct">✓ ${uiLabel(u.correctAnswer)} ${escHtml(correctText)}</div>
                ${transHtml}
            `;
            reviewEl.appendChild(div);
        });
    }

    // "Practice wrong answers" button — only show if there are wrong answers
    const weakBtn = document.getElementById('btnPracticeWeak');
    if (wrong.length > 0) {
        weakBtn.textContent = `${u.practiceWeak} (${wrong.length})`; // the label starts with its own pin
        weakBtn.style.display = 'block';
        // Store weak question IDs for use when button is clicked
        quiz.weakQuestions = wrong.map(item => item.q);
    } else {
        weakBtn.style.display = 'none';
        quiz.weakQuestions = [];
    }

    document.getElementById('btnRestart').textContent = u.tryAgain;
    document.getElementById('btnNewQuiz').textContent = u.newQuiz;
    renderHistory();
    showScreen('screenResults');
}

document.getElementById('btnPracticeWeak').addEventListener('click', () => {
    if (quiz.weakQuestions && quiz.weakQuestions.length > 0) {
        startQuiz([...quiz.weakQuestions], false);
    }
});

document.getElementById('btnRestart').addEventListener('click', () => {
    clearInterval(quiz.timer);
    showScreen('screenMode');
});

// ── Helpers ───────────────────────────────────────────────────────────────────
// A UI label in front of German text: <bdi> keeps an RTL label (ur/fa/ar) in its own direction,
// so the colon stays between the label and the German answer instead of jumping to the other end.
function uiLabel(label) {
    return `<bdi>${escHtml(label.replace(/:\s*$/, ''))}</bdi>:`;
}

function escHtml(s) {
    return String(s||'')
        .replace(/&/g,'&amp;').replace(/</g,'&lt;')
        .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Static buttons in quiz.html (no inline handlers): mode cards, "back" buttons, cancel
document.querySelectorAll('[data-mode]').forEach(el => el.addEventListener('click', () => startMode(el.dataset.mode)));
document.querySelectorAll('[data-screen]').forEach(el => el.addEventListener('click', () => showScreen(el.dataset.screen)));
document.getElementById('btnCancelQuiz').addEventListener('click', cancelQuiz);

// Keyboard navigation for mode cards
document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') card.click();
    });
});

// Start
init();
