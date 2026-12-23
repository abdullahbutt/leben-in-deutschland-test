// Runs the built quiz (quiz.html + assets/quiz.js) in jsdom. Usage: npm test (after npm run build)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { LANGS } = require('../languages.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HTML = read('quiz.html').replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const SCRIPT = read('assets/quiz.js');
const CODES = Object.values(LANGS).filter(l => l.enabled).map(l => l.code);
const HOUR = 60 * 60 * 1000;

async function openQuiz({ lang = 'en', storage = {}, now = Date.now(), offline = false } = {}) {
    const dom = new JSDOM(HTML, { url: `https://example.org/quiz.html?lang=${lang}`, runScripts: 'outside-only' });
    const w = dom.window;
    const app = { w, clock: now, confirms: [], answer: true, offline };
    w.Date.now = () => app.clock;
    w.scrollTo = () => {};
    w.confirm = msg => { app.confirms.push(msg); return app.answer; };
    w.fetch = async url => {
        if (app.offline) throw new Error('offline');
        return { ok: true, json: async () => JSON.parse(read(url.split('?')[0])) };
    };
    // Timer under test control
    let ticker = null;
    w.setInterval = fn => { ticker = fn; return 1; };
    w.clearInterval = () => { ticker = null; };
    app.tick = () => ticker && ticker();
    app.running = () => !!ticker;
    for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    w.eval(SCRIPT);
    app.settle = () => new Promise(r => setTimeout(r, 30));
    await app.settle();
    const $ = app.$ = id => w.document.getElementById(id);
    app.screen = () => w.document.querySelector('.screen.active').id;
    app.click = sel => { const el = w.document.querySelector(sel); assert.ok(el, sel); el.click(); };
    app.mode = m => app.click(`[data-mode="${m}"]`);
    app.store = k => JSON.parse(w.localStorage.getItem(k));
    app.key = (key, target = w.document.body) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const data = JSON.parse(read(`quiz-data/${lang}.json`));
    // Several image questions share their German text; the picture tells them apart
    app.questions = [...data.general, ...Object.values(data.states).flatMap(s => s.questions)];
    app.current = () => {
        const shown = [...w.document.querySelectorAll('.opt-btn > span:last-child')].map(e => e.firstChild.textContent).sort().join('|');
        const image = $('qImage').getAttribute('src');
        return app.questions.find(q => q.de === $('qDe').textContent && (q.image || null) === image && q.options.map(o => o.de).sort().join('|') === shown);
    };
    app.choose = right => {
        const q = app.current(), want = q.options[q.correct].de;
        const btns = [...w.document.querySelectorAll('.opt-btn')];
        btns.find(b => (b.querySelector('span:last-child').firstChild.textContent === want) === right).click();
        return q;
    };
    app.next = () => $('btnNext').click();
    return app;
}

test('exam: asks for the state once, then 30 general + 3 of that state, no feedback', async () => {
    const a = await openQuiz();
    a.mode('full');
    assert.equal(a.screen(), 'screenState');
    [...a.w.document.querySelectorAll('#stateGrid .state-btn')].find(b => b.textContent === 'Berlin').click();
    assert.equal(a.screen(), 'screenQuiz');
    assert.equal(a.w.localStorage.getItem('quizState'), 'berlin');
    const ids = a.store('quizSession').ids;
    assert.equal(new Set(ids).size, 33);
    assert.equal(ids.filter(i => typeof i === 'number').length, 30);
    assert.equal(ids.filter(i => /^berlin-3/.test(i)).length, 3);
    a.choose(true);
    assert.equal(a.$('explBox').textContent, '');
    assert.equal(a.w.document.querySelectorAll('.opt-btn.correct, .opt-btn.wrong').length, 0);
    assert.equal(a.w.document.querySelectorAll('.opt-btn.selected').length, 1);
    assert.ok(a.$('btnTranslate').hidden);
});

async function takeExam(rightAnswers) {
    const a = await openQuiz({ storage: { quizState: 'bayern' } });
    a.mode('full');
    for (let i = 0; i < 33; i++) { a.choose(i < rightAnswers); a.next(); }
    assert.equal(a.screen(), 'screenResults');
    return a;
}
test('exam: 17 right answers pass, 16 fail', async () => {
    const pass = await takeExam(17), fail = await takeExam(16);
    assert.match(pass.$('verdictBox').className, /pass/);
    assert.equal(pass.$('scoreNum').textContent, '17 / 33');
    assert.match(fail.$('verdictBox').className, /fail/);
    assert.equal(fail.w.document.querySelectorAll('.review-item').length, 17);
    assert.equal(fail.store('quizHistory')[0].passed, false);
    assert.equal(fail.store('quizSession'), null);
});

test('exam: answers can be changed and skipped questions are pointed out', async () => {
    const a = await openQuiz({ storage: { quizState: 'bayern' } });
    a.mode('full');
    a.choose(false); a.next(); a.$('btnPrev').click();
    assert.equal(a.w.document.querySelectorAll('.opt-btn.selected').length, 1);
    a.choose(true);
    a.click('#qPalette button:nth-child(33)');
    a.answer = false; a.next();
    assert.match(a.confirms[0], /32/);
    assert.equal(a.screen(), 'screenQuiz');
    a.answer = true; a.next();
    assert.equal(a.$('scoreNum').textContent, '1 / 33');
    assert.equal(Object.keys(a.store('quizStats')).length, 1);     // unanswered questions are not counted
});

test('exam: the clock follows real time and ends the test', async () => {
    const a = await openQuiz({ storage: { quizState: 'bayern' } });
    a.mode('full');
    a.clock += 56 * 60 * 1000; a.tick();                           // e.g. the tab slept
    assert.equal(a.$('timer').textContent, '04:00');
    assert.match(a.$('timer').className, /urgent/);
    a.clock += 5 * 60 * 1000; a.tick();
    assert.equal(a.screen(), 'screenResults');
    assert.ok(!a.running());
    assert.equal(a.store('quizHistory').length, 1);
});

test('exam: continues after a reload, with answers and remaining time', async () => {
    const a = await openQuiz({ storage: { quizState: 'bayern' } });
    a.mode('full');
    a.choose(true); a.next(); a.choose(false); a.next();
    const question = a.$('qDe').textContent, storage = { quizSession: a.store('quizSession') };
    const b = await openQuiz({ lang: 'fa', storage, now: a.clock + 10 * 60 * 1000 });
    assert.ok(!b.$('resumeBox').hidden);
    b.click('#btnResume');
    assert.equal(b.$('qDe').textContent, question);
    assert.equal(b.$('timer').textContent, '50:00');
    assert.equal(b.w.document.querySelectorAll('#qPalette .answered').length, 2);
    const late = await openQuiz({ storage, now: a.clock + 2 * HOUR });
    assert.ok(late.$('resumeBox').hidden);
    const broken = await openQuiz({ storage: { quizSession: { ids: [1] }, quizStats: '"x"', quizHistory: '{}' } });
    assert.ok(broken.$('resumeBox').hidden);
});

test('practice: feedback, translation on request, results and mistakes', async () => {
    const a = await openQuiz({ lang: 'tr' });
    a.mode('state');
    a.click('#stateGrid .state-btn');
    const q = a.choose(false);
    assert.equal(a.w.document.querySelectorAll('.opt-btn.correct').length, 1);
    assert.equal(a.w.document.querySelectorAll('.opt-btn.wrong').length, 1);
    assert.equal(a.$('explBox').textContent, q.exp_tr);
    assert.equal(a.$('qTrans').textContent, '');
    a.$('btnTranslate').click();
    assert.equal(a.$('qTrans').textContent, q.tr);
    assert.equal(a.w.document.querySelectorAll('.opt-trans').length, 4);
    a.next();
    for (let i = 1; i < 10; i++) { a.choose(true); a.next(); }
    assert.equal(a.$('scoreNum').textContent, '9 / 10');
    a.click('#btnPracticeWeak');
    assert.equal(a.current().id, q.id);
    a.choose(true); a.next();
    assert.equal(a.store('quizHistory')[0].mode, 'weak');
});

test('practising 33 mistakes is not an exam', async () => {
    const a = await openQuiz({ storage: { quizState: 'bayern' } });
    a.mode('full');
    a.click('#qPalette button:nth-child(33)'); a.next();
    a.click('#btnPracticeWeak');
    assert.equal(a.$('timer').style.display, 'none');
    for (let i = 0; i < 33; i++) { a.choose(false); a.next(); }
    assert.match(a.$('verdictBox').className, /pass/);
    assert.equal(a.store('quizHistory')[0].mode, 'weak');
});

test('smart practice: due questions first, at most 14, then new ones', async () => {
    const now = Date.now(), quizStats = {};
    for (let i = 1; i <= 30; i++) quizStats[i] = [0, now - 1000];
    for (let i = 31; i <= 60; i++) quizStats[i] = [3, now - 1000];     // not due for a week
    const a = await openQuiz({ storage: { quizStats }, now });
    assert.match(a.$('progressKnown').textContent, /^30 of 300/);
    assert.match(a.$('progressDue').textContent, /^30 /);
    a.mode('smart');
    const ids = [];
    for (let i = 0; i < 20; i++) { ids.push(a.choose(true).id); a.next(); }
    assert.equal(new Set(ids).size, 20);
    assert.equal(ids.filter(i => i <= 30).length, 14);
    assert.equal(ids.filter(i => i > 60).length, 6);
    assert.equal(a.store('quizStats')[ids.find(i => i <= 30)][0], 1);
});

test('keyboard: 1-4 / a-d answer, Enter continues, arrows move in the exam', async () => {
    const a = await openQuiz({ storage: { quizState: 'bayern' } });
    a.mode('full');
    a.key('2'); a.key('Enter'); a.key('c');
    assert.deepEqual(a.store('quizSession').answers.slice(0, 3), [1, 2, -1]);
    a.key('ArrowLeft'); a.key('a');
    assert.deepEqual(a.store('quizSession').answers.slice(0, 3), [0, 2, -1]);
});

test('data that fails to load can be loaded again', async () => {
    const a = await openQuiz({ offline: true });
    assert.ok(!a.$('loadError').hidden);
    a.mode('full');
    a.offline = false;
    a.$('btnReload').click(); await a.settle();
    assert.ok(a.$('loadError').hidden);
    a.mode('smart');
    assert.equal(a.screen(), 'screenQuiz');
});

test('every language: no untranslated or undefined text, and a switch keeps the answers', async () => {
    for (const lang of CODES) {
        const a = await openQuiz({ lang, storage: { quizState: 'hessen' } });
        a.mode('smart'); a.choose(false);
        const other = lang === 'fa' ? 'ru' : 'fa';
        a.$('qlOpt-' + other).click(); await a.settle();
        assert.equal(a.w.document.querySelectorAll('.opt-btn.wrong').length, 1, lang);
        assert.equal(a.$('explBox').lang, other);
        a.next();
        for (let i = 1; i < 20; i++) { a.choose(true); a.next(); }
        assert.equal(a.$('scoreNum').textContent, '19 / 20');
        assert.doesNotMatch(a.w.document.body.textContent.replace(/<script[\s\S]*?<\/script>/g, ''), /undefined|\{[nct]\}/, lang);
    }
});

test('shared progress: two correct answers mark a question as learned, a wrong one removes it', async () => {
    const quizStats = {};
    for (let i = 301; i <= 310; i++) quizStats['baden-wuerttemberg-' + i] = [1, 1];
    const a = await openQuiz({ storage: { quizStats, gct_learned: [7, 'baden-wuerttemberg-302'], quizState: 'baden-wuerttemberg' } });
    assert.match(a.$('progressKnown').textContent, /^2 of 310/);
    a.mode('state');
    a.click('#stateGrid .state-btn');
    a.choose(true); a.next(); a.choose(false);
    assert.deepEqual(a.store('gct_learned'), [7, 'baden-wuerttemberg-301']);
});
