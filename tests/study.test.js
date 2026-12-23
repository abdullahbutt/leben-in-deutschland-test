// Runs the study tools of the built question pages (assets/page.js) in jsdom.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { LANGS } = require('../languages.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const SCRIPT = read('assets/page.js');
const CODES = Object.values(LANGS).filter(l => l.enabled).map(l => l.code);

function openPage(file, { storage = {}, hash = '' } = {}) {
    const html = read(file).replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
    const w = new JSDOM(html, { url: `https://example.org/${file}${hash}`, runScripts: 'outside-only' }).window;
    w.Element.prototype.scrollIntoView = function () { w.scrolledTo = this.id; };
    for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, JSON.stringify(v));
    w.eval(SCRIPT);
    const D = w.document;
    return {
        w, D, all: s => [...D.querySelectorAll(s)], q: n => D.getElementById('q-' + n).closest('.q'),
        store: k => JSON.parse(w.localStorage.getItem(k)),
        toggle: i => D.querySelectorAll('.study-toggle')[i].click(),
    };
}
const marks = section => [...section.querySelectorAll('tbody tr')].map(r => r.cells[0].textContent);

test('every page: all questions wrapped, answers visible, nothing changed by default', () => {
    for (const lang of CODES) for (const [slug, n] of [['questions-001-050', 50], ['hessen', 10]]) {
        const p = openPage(`${lang}/${slug}.html`);
        const qs = p.all('.q');
        assert.equal(qs.length, n, `${lang}/${slug}`);
        for (const q of qs) {
            assert.equal(q.querySelectorAll('tbody tr').length, 4);
            assert.equal(marks(q).filter(m => m === '✅').length, 1);
            assert.ok(q.querySelector('blockquote'));
            assert.ok(!q.querySelector('.q-body').hidden);
            assert.ok(q.querySelector('.q-fold-text').textContent.length > 8, `${lang} ${q.querySelector('h3').id}`);
            assert.doesNotMatch(q.querySelector('.q-fold-text').textContent, /Deutsch:/);
        }
        assert.doesNotMatch(p.D.querySelector('.study-bar').textContent, /undefined/);
    }
});

test('mark as learned folds the question and is remembered', () => {
    const p = openPage('fa/bayern.html');
    p.q(301).querySelector('.mark-learned-btn').click();
    assert.ok(p.q(301).querySelector('.q-body').hidden);
    assert.deepEqual(p.store('gct_learned'), ['bayern-301']);
    p.q(301).querySelector('.q-fold').click();
    assert.ok(!p.q(301).querySelector('.q-body').hidden);
    p.q(301).querySelector('.mark-learned-btn').click();
    assert.deepEqual(p.store('gct_learned'), []);
    assert.ok(!p.q(301).querySelector('.q-body').hidden);
});

test('hidden answers: no hint in the table, tapping an option checks it', () => {
    const p = openPage('en/questions-001-050.html');
    p.toggle(0);
    assert.ok(p.all('tbody tr').every(r => r.cells[0].textContent === '○'));
    p.q(1).querySelectorAll('tbody tr')[0].click();
    assert.deepEqual(marks(p.q(1)), ['❌', '○', '○', '✅']);
    p.q(2).querySelector('.q-reveal').click();
    assert.deepEqual(marks(p.q(2)), ['○', '✅', '○', '○']);
    assert.ok(p.q(3).classList.contains('answer-hidden'));
    assert.equal(p.store('studyView').hide, true);
    p.toggle(0);
    assert.equal(p.all('tbody tr').filter(r => r.cells[0].textContent === '✅').length, 50);
});

test('filter shows only questions that are not learned; a link still opens a learned one', () => {
    const storage = { gct_learned: [1, 2, 3], studyView: { hide: false, open: true } };
    const p = openPage('de/questions-001-050.html', { storage });
    assert.equal(p.all('.q').filter(q => !q.hidden).length, 47);
    assert.equal(p.D.querySelector('.study-count').textContent, '✓ 3 / 50');
    const linked = openPage('de/questions-001-050.html', { storage, hash: '#q-2' });
    assert.ok(!linked.q(2).hidden && !linked.q(2).querySelector('.q-body').hidden);
    assert.equal(linked.w.scrolledTo, 'q-2');
    const done = openPage('de/bayern.html', { storage: { gct_learned: Array.from({ length: 10 }, (_, i) => `bayern-${301 + i}`), studyView: { open: true } } });
    assert.ok(!done.D.querySelector('.study-done').hidden);
});

test('unmarking a question also resets its quiz result; old quiz results are taken over', () => {
    const p = openPage('en/questions-001-050.html', { storage: { quizStats: { 5: [3, 1], 6: [1, 1], 'berlin-301': [2, 1] } } });
    assert.deepEqual(p.store('gct_learned').sort(), [5, 'berlin-301']);
    p.q(5).querySelector('.mark-learned-btn').click();
    assert.equal(p.store('quizStats')[5], undefined);
    p.q(6).querySelector('.mark-learned-btn').click();
    assert.equal(p.store('quizStats')[6][0], 2);
});
