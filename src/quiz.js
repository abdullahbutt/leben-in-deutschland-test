// Quiz app (quiz.html). Build fills /*__LANGUAGES__*/ from languages.js and writes assets/quiz.js.
// Edit THIS file, then run `npm run build`.
// Quiz languages (menu entry, header name, RTL font), generated from languages.js by the build.
// To add a language: add it to languages.js, then give it a block in locales/quiz.json.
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
let LANG = 'en';         // code from LANGUAGES
let quiz = {              // active quiz session
    questions: [],        // [{ q, order: option indices as shown, yourAnswer: position or -1 }]
    current:   0,
    mode:      null,      // 'full' | 'state' | 'general' | 'smart' | 'weak'
    exam:      false,     // timed exam simulation
    deadline:  0,         // exam: end time (ms)
    timer:     null,
    showTranslation: false,
    again:     null,      // starts the same kind of quiz again
};

// Quiz UI text per language: locales/quiz.json, injected by build.js (a new language only needs a block there).
const UI = /*__QUIZ_UI__*/{};

const $ = id => document.getElementById(id);
const ui = () => UI[LANG] || UI.en;
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const isRtl = () => !!(LANGUAGES[LANG] && LANGUAGES[LANG].rtl);
// Attributes for a block of text in the selected language (the page itself stays LTR: German content)
const langAttrs = () => ` lang="${LANG}"${isRtl() ? ' dir="rtl"' : ''}`;

// ── Browser storage ───────────────────────────────────────────────────────────
// Everything stays in this browser. A new key must also be listed in privacy.html.
const HISTORY_KEY = 'quizHistory';   // last scores
const STATS_KEY   = 'quizStats';     // { questionId: [correct answers in a row, time of the last answer] }
const STATE_KEY   = 'quizState';     // slug of the chosen federal state
const SESSION_KEY = 'quizSession';   // unfinished exam (survives a reload)
const MAX_HISTORY = 5;

function load(key, fallback) {
    try {
        const v = JSON.parse(localStorage.getItem(key));
        return v && typeof v === 'object' ? v : fallback;
    } catch (e) { return fallback; }
}
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
function drop(key) { try { localStorage.removeItem(key); } catch (e) {} }

function getState() {
    let slug = null;
    try { slug = localStorage.getItem(STATE_KEY); } catch (e) {}
    return DATA && DATA.states[slug] ? slug : null;
}
function setState(slug) {
    if (slug) { try { localStorage.setItem(STATE_KEY, slug); } catch (e) {} } else drop(STATE_KEY);
}

// ── Learning statistics ───────────────────────────────────────────────────────
// A wrong answer is due again at once; every correct answer in a row moves the next review further away.
const DAY = 24 * 60 * 60 * 1000;
const REVIEW_AFTER_DAYS = [0, 1, 3, 7, 21, 60];
const KNOWN_STREAK = 2;
const SMART_COUNT = 20;
const SMART_MAX_REVIEW = 14;         // leave room for new questions while any are left

function getStats() {
    const s = load(STATS_KEY, {});
    return Array.isArray(s) ? {} : s;
}
const statOf = (stats, id) => (Array.isArray(stats[id]) ? stats[id] : null);
const isKnown = (stats, id) => { const s = statOf(stats, id); return !!s && s[0] >= KNOWN_STREAK; };
const dueAt = s => s[1] + REVIEW_AFTER_DAYS[Math.min(s[0], REVIEW_AFTER_DAYS.length - 1)] * DAY;

function recordAnswers(items) {
    const stats = getStats();
    items.forEach(item => {
        if (item.yourAnswer < 0) return;
        const old = statOf(stats, item.q.id);
        stats[item.q.id] = [isCorrect(item) ? (old ? old[0] : 0) + 1 : 0, Date.now()];
    });
    save(STATS_KEY, stats);
}

// The questions the user can meet in the test: 300 general + the 10 of the chosen state
function relevantQuestions() {
    const slug = getState();
    return DATA.general.concat(slug ? DATA.states[slug].questions : []);
}

function pickSmartQuestions() {
    const stats = getStats(), now = Date.now();
    const marked = new Set(load('gct_learned', []));      // "Mark as learned" on the study pages
    const due = [], fresh = [], later = [];
    shuffle(relevantQuestions()).forEach(q => {
        const s = statOf(stats, q.id);
        if (!s) fresh.push(q); else if (dueAt(s) <= now) due.push(q); else later.push(q);
    });
    due.sort((a, b) => (stats[a.id][0] - stats[b.id][0]) || (dueAt(stats[a.id]) - dueAt(stats[b.id])));
    fresh.sort((a, b) => marked.has(a.id) - marked.has(b.id));
    later.sort((a, b) => dueAt(stats[a.id]) - dueAt(stats[b.id]));
    const picked = due.splice(0, SMART_MAX_REVIEW);
    picked.push(...fresh.splice(0, SMART_COUNT - picked.length));
    picked.push(...due.concat(later).slice(0, SMART_COUNT - picked.length));
    return shuffle(picked);
}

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
    applyUiLang();
    await loadData();
}

async function loadData() {
    $('loadError').hidden = true;
    try {
        DATA = await fetchQuizData(LANG);
    } catch(e) {
        $('loadError').hidden = false;
        return;
    }
    renderHome();
}

async function fetchQuizData(lang) {
    const r = await fetch(QUIZ_DATA[lang] || QUIZ_DATA.en);
    if (!r.ok) throw new Error('quiz data ' + r.status);
    return r.json();
}

// Elements that show one UI string: element id -> key in locales/quiz.json
const UI_TEXT = {
    'txt-quizTitle': 'quizTitle', 'txt-quizSub': 'quizSub',
    'txt-mode1title': 'mode1title', 'txt-mode1sub': 'mode1sub',
    'txt-smartTitle': 'smartTitle', 'txt-smartSub': 'smartSub',
    'txt-mode2title': 'mode2title', 'txt-mode2sub': 'mode2sub',
    'txt-mode3title': 'mode3title', 'txt-mode3sub': 'mode3sub',
    'txt-stateTitle': 'stateTitle', 'txt-genTitle': 'genTitle', 'txt-genSub': 'genSub',
    'txt-cancelQuiz': 'cancelQuiz', 'txt-newQuiz': 'newQuiz', 'txt-quizBackHome': 'backHome',
    'txt-loadError': 'loadError', 'btnReload': 'tryAgain',
    'txt-yourState': 'yourState', 'txt-knownHint': 'knownHint', 'btnResetStats': 'resetStats',
    'txt-resume': 'resumeText', 'btnResume': 'resumeButton', 'btnDiscard': 'discard',
    'btnPrev': 'prev',
};

function applyUiLang() {
    updateQuizLangDropdown(LANG);
    const u = ui();
    document.title = u.docTitle;
    document.documentElement.lang = LANG;
    $('txt-brand').textContent = (LANGUAGES[LANG] || LANGUAGES.en).brand;
    Object.keys(UI_TEXT).forEach(id => { $(id).textContent = u[UI_TEXT[id]]; });
    document.querySelectorAll('.txt-back').forEach(el => { el.textContent = u.back; });
    $('txt-stateSub').textContent = quiz.mode === 'full' ? u.stateSub : u.mode2sub;
    $('qPalette').setAttribute('aria-label', u.overview);
    $('quizBackHome').href = LANG + '/';
    // Quiz content is always German (LTR), so never apply RTL to the body.
    // RTL languages change font and font size only; quiz.css lays out their UI text per line (.ui-rtl),
    // and the blocks that hold nothing but UI text ([data-ui-dir]) get their direction here.
    document.body.style.direction = 'ltr';
    document.documentElement.classList.toggle('ui-rtl', isRtl());
    document.querySelectorAll('[data-ui-dir]').forEach(el => { el.dir = isRtl() ? 'rtl' : 'ltr'; });
    const LF = LANGUAGES[LANG], font = LF.font ? LF.font + ', Inter, serif' : 'Inter, system-ui, sans-serif';
    document.body.style.fontFamily = font;
    document.documentElement.style.setProperty('--ui-font', font);
    document.documentElement.style.fontSize = LF.font ? LF.size : '';
}

// Switch the quiz language (from the language menu). A quiz in progress keeps its questions and
// answers, only the question objects are swapped for the new language's.
async function setQuizLang(lang) {
    LANG = lang;
    try { localStorage.setItem('preferredLang', LANG); } catch(e){}
    applyUiLang();
    let data;
    try { data = await fetchQuizData(lang); } catch(e) { data = null; }
    if (lang !== LANG) return;               // another language was picked meanwhile
    if (!data) {
        if (!DATA) $('loadError').hidden = false;
        return;
    }
    $('loadError').hidden = true;
    DATA = data;
    const byId = questionsById();
    quiz.questions.forEach(item => { item.q = byId.get(item.q.id) || item.q; });
    renderHome();
    if (isActive('screenQuiz')) renderQuestion();
    if (isActive('screenResults')) renderResults();
}

function questionsById() {
    const byId = new Map();
    DATA.general.forEach(q => byId.set(q.id, q));
    Object.values(DATA.states).forEach(st => st.questions.forEach(q => byId.set(q.id, q)));
    return byId;
}

// ── Screen management ─────────────────────────────────────────────────────────
const isActive = id => $(id).classList.contains('active');
function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    $(id).classList.add('active');
    if (id === 'screenMode') renderHome();
    window.scrollTo(0, 0);
}

// Start screen: state, progress, unfinished exam, and the two pickers behind the mode cards
function renderHome() {
    if (!DATA) return;
    buildStateSelect();
    buildStateGrid();
    buildGenGrid();
    renderProgress();
    $('resumeBox').hidden = !getSession();
}

function renderProgress() {
    const u = ui(), stats = getStats(), qs = relevantQuestions(), now = Date.now();
    const known = qs.filter(q => isKnown(stats, q.id)).length;
    const due = qs.filter(q => { const s = statOf(stats, q.id); return s && dueAt(s) <= now; }).length;
    $('progressKnown').textContent = fill(u.known, { n: known, t: qs.length });
    $('progressDue').textContent = due ? fill(u.due, { n: due }) : '';
    $('knownFill').style.width = `${(known / qs.length) * 100}%`;
    $('btnResetStats').hidden = !Object.keys(stats).length;
    $('progressPanel').hidden = false;
}

function buildStateSelect() {
    const sel = $('stateSelect'), chosen = getState();
    sel.innerHTML = '';
    sel.add(new Option(ui().stateTitle, ''));
    Object.values(DATA.states).forEach(st => sel.add(new Option(stateName(st), st.slug)));
    sel.value = chosen || '';
}
const stateName = st => st['name_' + LANG] || st.name_de;

// ── Mode selection ────────────────────────────────────────────────────────────
function cancelQuiz() {
    if (quiz.questions.some(i => i.yourAnswer >= 0) && !confirm(ui().cancelConfirm)) return;
    stopTimer();
    if (quiz.exam) drop(SESSION_KEY);
    showScreen('screenMode');
}

function startMode(mode) {
    if (!DATA) return;
    if (mode === 'smart') { startSmart(); return; }
    if (mode === 'general') { showScreen('screenGeneral'); return; }
    // The exam needs to know the state once; it is remembered for the next one
    if (mode === 'full' && getState()) { startExam(getState()); return; }
    quiz.mode = mode;
    $('txt-stateSub').textContent = mode === 'full' ? ui().stateSub : ui().mode2sub;
    showScreen('screenState');
}

// ── State grid / general sets ─────────────────────────────────────────────────
// Right-to-left languages with their own font: style a button for that language.
function applyLangFont(el) {
    const L = LANGUAGES[LANG];
    if (L && L.rtl && L.font) { el.style.fontFamily = L.font + ', serif'; el.style.direction = 'rtl'; el.style.lineHeight = '2'; }
}

function gridButton(label, questions, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'state-btn';
    applyLangFont(btn);
    btn.textContent = label;
    const stats = getStats();
    const known = questions.filter(q => isKnown(stats, q.id)).length;
    if (known) {
        const count = document.createElement('span');
        count.className = 'btn-count';
        count.dir = 'ltr';
        count.textContent = `✓ ${known}/${questions.length}`;
        btn.append(' ', count);
    }
    btn.addEventListener('click', onClick);
    return btn;
}

function buildStateGrid() {
    $('stateGrid').replaceChildren(...Object.values(DATA.states).map(st =>
        gridButton(stateName(st), st.questions, () => {
            if (quiz.mode !== 'full') { startStatePractice(st.slug); return; }
            setState(st.slug);
            startExam(st.slug);
        })));
}

function buildGenGrid() {
    const sets = [[1, 50], [51, 100], [101, 150], [151, 200], [201, 250], [251, 300]];
    $('genGrid').replaceChildren(...sets.map(([a, b]) => {
        const qs = DATA.general.filter(q => q.id >= a && q.id <= b);
        return gridButton(fill(ui().setLabel, { a, b }), qs, () => startGeneralPractice(a, b));
    }));
}

// ── Starting a quiz ───────────────────────────────────────────────────────────
// Every start function passes a way to do the same thing again ("Try Again" on the results screen).
function startExam(slug) {
    // Real test: 30 of the 300 general questions + 3 of the state's 10
    const general = shuffle([...DATA.general]).slice(0, 30);
    const state   = shuffle([...DATA.states[slug].questions]).slice(0, 3);
    startQuiz([...general, ...state], 'full', () => startExam(getState() || slug));
}
function startStatePractice(slug) {
    startQuiz(DATA.states[slug].questions, 'state', () => startStatePractice(slug));
}
function startGeneralPractice(a, b) {
    startQuiz(DATA.general.filter(q => q.id >= a && q.id <= b), 'general', () => startGeneralPractice(a, b));
}
function startSmart() { startQuiz(pickSmartQuestions(), 'smart', startSmart); }
function startWeak(questions) { startQuiz(questions, 'weak', () => startWeak(questions)); }

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

const EXAM_MS = 60 * 60 * 1000;
function startQuiz(questions, mode, again) {
    stopTimer();
    quiz.questions = questions.map(q => ({ q, order: shuffle(q.options.map((_, i) => i)), yourAnswer: -1 }));
    quiz.current = 0;
    quiz.mode    = mode;
    quiz.exam    = mode === 'full';   // real-exam simulation: no feedback until the results screen
    quiz.again   = again;
    if (quiz.exam) {
        quiz.deadline = Date.now() + EXAM_MS;
        saveSession();
        startTimer();
    }
    showScreen('screenQuiz');
    renderQuestion();
}

const isCorrect = item => item.order[item.yourAnswer] === item.q.correct;

// ── Unfinished exam ───────────────────────────────────────────────────────────
function saveSession() {
    save(SESSION_KEY, {
        ids: quiz.questions.map(i => i.q.id), orders: quiz.questions.map(i => i.order),
        answers: quiz.questions.map(i => i.yourAnswer), current: quiz.current, deadline: quiz.deadline,
    });
}
function getSession() {
    const s = load(SESSION_KEY, null);
    if (!s) return null;
    const byId = questionsById();
    const perm = o => Array.isArray(o) && [...o].sort().join() === '0,1,2,3';
    const ok = Array.isArray(s.ids) && s.ids.length === 33 && s.ids.every(id => byId.has(id)) &&
        Array.isArray(s.orders) && s.orders.length === 33 && s.orders.every(perm) &&
        Array.isArray(s.answers) && s.answers.length === 33 && s.answers.every(a => Number.isInteger(a) && a >= -1 && a <= 3) &&
        Number.isInteger(s.current) && s.current >= 0 && s.current < 33 && Number.isFinite(s.deadline);
    // Once the time is over the test can no longer be continued
    if (!ok || s.deadline <= Date.now()) { drop(SESSION_KEY); return null; }
    return s;
}
function resumeExam() {
    const s = getSession();
    if (!s) { renderHome(); return; }
    const byId = questionsById();
    quiz.questions = s.ids.map((id, i) => ({ q: byId.get(id), order: s.orders[i], yourAnswer: s.answers[i] }));
    quiz.current  = s.current;
    quiz.mode     = 'full';
    quiz.exam     = true;
    quiz.deadline = s.deadline;
    quiz.again    = () => startMode('full');
    stopTimer();
    startTimer();
    showScreen('screenQuiz');
    renderQuestion();
}

// ── Question screen ───────────────────────────────────────────────────────────
// Draws the current question from quiz.questions[quiz.current], answered or not.
function renderQuestion() {
    const u = ui(), item = quiz.questions[quiz.current], q = item.q;
    const total = quiz.questions.length, cur = quiz.current + 1;
    const answered = item.yourAnswer >= 0;
    const feedback = answered && !quiz.exam;
    const isLast = cur === total;

    $('qProgress').textContent = `${u.question} ${cur} ${u.of} ${total}`;
    $('qNum').textContent = `${u.question} ${cur}`;   // always the position, not the catalogue number
    const done = quiz.exam ? quiz.questions.filter(i => i.yourAnswer >= 0).length : cur - 1;
    $('progressFill').style.width = `${(done / total) * 100}%`;

    // Question and options in German, like the real test
    $('qDe').textContent = q.de;
    const img = $('qImage');
    if (q.image) {
        // Reserve the image's space before it loads (quiz-data carries the .webp size)
        if (q.imageSize) { img.width = q.imageSize[0]; img.height = q.imageSize[1]; }
        else { img.removeAttribute('width'); img.removeAttribute('height'); }
        if (img.getAttribute('src') !== q.image) img.src = q.image;
        img.alt = q.de;
        img.style.display = 'block';
    } else {
        img.removeAttribute('src');
        img.style.display = 'none';
    }

    // Practice only: the translation on request, for the question and its options
    const canTranslate = !quiz.exam && LANG !== 'de';
    const translate = canTranslate && quiz.showTranslation;
    $('btnTranslate').hidden = !canTranslate;
    $('btnTranslate').textContent = translate ? u.hideTranslation : u.showTranslation;
    $('btnTranslate').setAttribute('aria-pressed', String(!!translate));
    $('qTrans').innerHTML = translate ? `<div${langAttrs()}>${escHtml(q[LANG])}</div>` : '';

    $('optionsGrid').replaceChildren(...item.order.map((orig, pos) => {
        const opt = q.options[orig];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'opt-btn';
        btn.innerHTML = `<span class="opt-label">${'ABCD'[pos]}</span><span>${escHtml(opt.de)}` +
            `${translate && opt[LANG] !== opt.de ? `<span class="opt-trans"${langAttrs()}>${escHtml(opt[LANG])}</span>` : ''}</span>`;
        if (feedback) {
            btn.disabled = true;
            if (orig === q.correct) btn.classList.add('correct');
            else if (pos === item.yourAnswer) btn.classList.add('wrong');
        } else if (quiz.exam) {
            btn.setAttribute('aria-pressed', String(pos === item.yourAnswer));
            btn.classList.toggle('selected', pos === item.yourAnswer);
        }
        btn.addEventListener('click', () => answerQuestion(pos));
        return btn;
    }));

    const L = LANGUAGES[LANG], expl = $('explBox');
    expl.textContent = feedback ? (q['exp_' + LANG] || '') : '';
    expl.className = 'explanation-box' + (L.explClass ? ' ' + L.explClass : '') + (feedback ? ' show' : '');
    expl.lang = LANG;
    expl.dir = isRtl() ? 'rtl' : 'ltr';

    $('btnNext').textContent = isLast ? u.finish : u.next;
    $('btnNext').classList.toggle('show', quiz.exam || answered);
    $('btnPrev').hidden = !quiz.exam;
    $('btnPrev').disabled = quiz.current === 0;
    $('timer').style.display = quiz.exam ? 'block' : 'none';
    renderPalette();
}

// Exam: one button per question, to jump back to it
function renderPalette() {
    const box = $('qPalette');
    box.hidden = !quiz.exam;
    if (!quiz.exam) { box.replaceChildren(); return; }
    box.replaceChildren(...quiz.questions.map((item, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = i + 1;
        b.className = item.yourAnswer >= 0 ? 'answered' : '';
        if (i === quiz.current) b.setAttribute('aria-current', 'true');
        b.addEventListener('click', () => goTo(i));
        return b;
    }));
}

function goTo(index) {
    quiz.current = index;
    if (quiz.exam) saveSession();
    renderQuestion();
    // Start of the next question: visible for the eye, focused for keyboard and screen reader
    window.scrollTo(0, 0);
    $('qDe').focus({ preventScroll: true });
}

function answerQuestion(pos) {
    const item = quiz.questions[quiz.current];
    if (!quiz.exam && item.yourAnswer >= 0) return;
    item.yourAnswer = pos;
    if (quiz.exam) saveSession();      // the answer can still be changed
    else recordAnswers([item]);
    renderQuestion();
    if (quiz.exam) $('optionsGrid').children[pos].focus({ preventScroll: true });
    else $('btnNext').focus({ preventScroll: true });
}

function nextQuestion() {
    if (quiz.current < quiz.questions.length - 1) { goTo(quiz.current + 1); return; }
    const open = quiz.questions.filter(i => i.yourAnswer < 0).length;
    if (open && !confirm(fill(ui().unanswered, { n: open }))) return;
    finishQuiz();
}

// ── Timer ─────────────────────────────────────────────────────────────────────
// Counts down to a fixed time: browsers slow intervals down in background tabs.
function startTimer() {
    tick();
    quiz.timer = setInterval(tick, 500);
}
function stopTimer() { clearInterval(quiz.timer); quiz.timer = null; }
function tick() {
    const left = Math.max(0, Math.ceil((quiz.deadline - Date.now()) / 1000));
    const pad = n => String(n).padStart(2, '0');
    $('timer').textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`;
    $('timer').className = left < 300 ? 'timer urgent' : 'timer';
    if (left === 0) finishQuiz();
}

// ── Score history ─────────────────────────────────────────────────────────────
function getHistory() {
    const h = load(HISTORY_KEY, []);
    return Array.isArray(h) ? h : [];
}
function saveScore(score, total, mode, passed) {
    save(HISTORY_KEY, [{ score, total, mode, passed, date: new Date().toLocaleDateString() }, ...getHistory()].slice(0, MAX_HISTORY));
}

function renderHistory() {
    const u = ui();
    const label = { full: u.historyFull, state: u.historyState, smart: u.smartTitle };
    const items = getHistory().map(h => `<div class="history-item">
            <span class="h-score" dir="ltr">${escHtml(h.score)}/${escHtml(h.total)}</span>
            <span class="h-mode">${escHtml(label[h.mode] || u.historyPractice)}</span>
            ${h.mode === 'full' ? `<span class="${h.passed ? 'h-pass' : 'h-fail'}">${escHtml(h.passed ? u.historyPass : u.historyFail)}</span>` : ''}
            <span class="h-date" dir="ltr">${escHtml(h.date)}</span>
        </div>`).join('');
    $('historySection').hidden = !items;
    $('historySection').innerHTML = `<p class="history-title">${escHtml(u.historyTitle)}</p><div class="history-list">${items}</div>`;
}

// ── Results ───────────────────────────────────────────────────────────────────
const PASS_MARK = 17;
function finishQuiz() {
    stopTimer();
    const correct = quiz.questions.filter(isCorrect).length;
    if (quiz.exam) {
        recordAnswers(quiz.questions);   // practice answers are recorded one by one
        drop(SESSION_KEY);
    }
    saveScore(correct, quiz.questions.length, quiz.mode, quiz.exam && correct >= PASS_MARK);
    renderResults();
    showScreen('screenResults');
}

function renderResults() {
    const u = ui(), total = quiz.questions.length;
    const wrong = quiz.questions.filter(i => !isCorrect(i));
    const correct = total - wrong.length;
    const passed = correct >= PASS_MARK;

    $('verdictBox').className = `verdict ${passed || !quiz.exam ? 'pass' : 'fail'}`;
    $('verdictWord').textContent = !quiz.exam ? fill(u.practiceScore, { c: correct, t: total })
        : passed ? u.bestanden : u.nichtBestanden;
    $('scoreNum').textContent = `${correct} / ${total}`;
    $('scoreSub').textContent = quiz.exam ? u.passMark : fill(u.practiceSummary, { n: correct });

    $('wrongReview').innerHTML = wrong.length
        ? `<p class="review-title">${escHtml(u.reviewTitle)}</p>` + wrong.map(reviewItem).join('') : '';

    $('btnPracticeWeak').textContent = `${u.practiceWeak} (${wrong.length})`;   // the label starts with its own pin
    $('btnPracticeWeak').style.display = wrong.length ? 'block' : 'none';
    $('btnRestart').textContent = u.tryAgain;
    renderHistory();
}

// One wrong answer: German first (the test is in German), then translation + explanation
function reviewItem(item) {
    const u = ui(), q = item.q, right = q.options[q.correct];
    const yours = item.yourAnswer >= 0 ? q.options[item.order[item.yourAnswer]].de : '—';
    const translation = LANG === 'de' ? '' :
        `<div>${escHtml(q[LANG])}</div><div class="review-correct">✓ ${escHtml(right[LANG])}</div>`;
    return `<div class="review-item">
            <div class="review-q" lang="de">${escHtml(q.de)}</div>
            ${q.image ? `<img class="review-image" src="${escHtml(q.image)}" alt="" loading="lazy" decoding="async">` : ''}
            <div class="review-your">✗ ${uiLabel(u.yourAnswer)} <span lang="de">${escHtml(yours)}</span></div>
            <div class="review-correct">✓ ${uiLabel(u.correctAnswer)} <span lang="de">${escHtml(right.de)}</span></div>
            <div class="review-trans"${langAttrs()}>${translation}<div class="rt-expl">${escHtml(q['exp_' + LANG])}</div></div>
        </div>`;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
// A UI label in front of German text: <bdi> keeps an RTL label (ur/fa/ar) in its own direction,
// so the colon stays between the label and the German answer instead of jumping to the other end.
function uiLabel(label) {
    return `<bdi>${escHtml(label.replace(/:\s*$/, ''))}</bdi>:`;
}

function escHtml(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/&/g,'&amp;').replace(/</g,'&lt;')
        .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Events (no inline handlers in quiz.html) ──────────────────────────────────
const onClick = (id, fn) => $(id).addEventListener('click', fn);
document.querySelectorAll('[data-mode]').forEach(card => {
    card.addEventListener('click', () => startMode(card.dataset.mode));
    card.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); }
    });
});
document.querySelectorAll('[data-screen]').forEach(el => el.addEventListener('click', () => showScreen(el.dataset.screen)));
onClick('btnReload', loadData);
onClick('btnCancelQuiz', cancelQuiz);
onClick('btnNext', nextQuestion);
onClick('btnPrev', () => { if (quiz.current > 0) goTo(quiz.current - 1); });
onClick('btnTranslate', () => { quiz.showTranslation = !quiz.showTranslation; renderQuestion(); });
onClick('btnPracticeWeak', () => startWeak(quiz.questions.filter(i => !isCorrect(i)).map(i => i.q)));
onClick('btnRestart', () => quiz.again());
onClick('btnResume', resumeExam);
onClick('btnDiscard', () => { drop(SESSION_KEY); renderHome(); });
onClick('btnResetStats', () => { if (confirm(ui().resetStatsConfirm)) { drop(STATS_KEY); renderHome(); } });
$('stateSelect').addEventListener('change', e => { setState(e.target.value); renderProgress(); });

// Keyboard: 1-4 or A-D answer; in the exam the arrow keys move between questions; Enter = next
document.addEventListener('keydown', e => {
    if (!isActive('screenQuiz') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const digit = '1234'.indexOf(e.key), letter = 'abcd'.indexOf(e.key.toLowerCase());
    const pos = e.key.length === 1 ? Math.max(digit, letter) : -1;
    if (pos >= 0) { answerQuestion(pos); return; }
    if (quiz.exam && e.key === 'ArrowLeft' && quiz.current > 0) goTo(quiz.current - 1);
    if (quiz.exam && e.key === 'ArrowRight' && quiz.current < quiz.questions.length - 1) goTo(quiz.current + 1);
    // A focused button handles Enter itself; the chosen exam option is the exception
    const onButton = e.target.closest && e.target.closest('button, a');
    const onChosen = onButton && onButton.matches('.opt-btn.selected');
    if (e.key === 'Enter' && (!onButton || onChosen) && $('btnNext').classList.contains('show')) {
        e.preventDefault();
        nextQuestion();
    }
});

// Start
init();
