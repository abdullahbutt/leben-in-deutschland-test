// Learning progress shared by the study pages ("Mark as learned") and the quiz. The build puts this file
// in front of src/page.js and src/quiz.js. Everything stays in this browser (listed in privacy.html).
//   gct_learned  [12, "bayern-301", ...]   learned questions: marked by hand or earned in the quiz
//   quizStats    { id: [correct answers in a row, time of the last answer] }   when to repeat a question
// General questions are plain numbers; state questions are "<slug>-<n>" because 301-310 exist in every state.
const Progress = (function () {
    'use strict';
    const LEARNED = 'gct_learned', STATS = 'quizStats';
    const KNOWN_STREAK = 2;              // correct answers in a row that make a question learned

    function read(key, fallback) {
        try {
            const v = JSON.parse(localStorage.getItem(key));
            return v && typeof v === 'object' ? v : fallback;
        } catch (e) { return fallback; }
    }
    function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }

    // Plain numbers above 300 come from an old version and do not say which state: dropped
    function learned() {
        const raw = read(LEARNED, []);
        return new Set(Array.isArray(raw) ? raw.filter(v => typeof v === 'string' || (v >= 1 && v <= 300)) : []);
    }
    function stats() {
        const s = read(STATS, {});
        if (Array.isArray(s)) return {};
        Object.keys(s).forEach(id => { if (!Array.isArray(s[id])) delete s[id]; });
        return s;
    }

    // By hand. Unmarking forgets the quiz result too: the question counts as new again.
    function mark(id, on) {
        const set = learned(), st = stats();
        if (on) {
            set.add(id);
            if (st[id] && st[id][0] < KNOWN_STREAK) st[id] = [KNOWN_STREAK, Date.now()];
        } else {
            set.delete(id);
            delete st[id];
        }
        write(LEARNED, [...set]);
        write(STATS, st);
    }

    // Quiz answers: [{ id, correct }]. Twice right in a row = learned, wrong = not learned any more.
    function record(answers) {
        const set = learned(), st = stats();
        answers.forEach(({ id, correct }) => {
            const streak = correct ? (st[id] ? st[id][0] : 0) + 1 : 0;
            st[id] = [streak, Date.now()];
            if (!correct) set.delete(id);
            else if (streak >= KNOWN_STREAK) set.add(id);
        });
        write(LEARNED, [...set]);
        write(STATS, st);
    }

    // Quiz results saved before both counts were joined
    (function join() {
        const set = learned(), st = stats(), before = set.size;
        Object.keys(st).forEach(id => { if (st[id][0] >= KNOWN_STREAK) set.add(/^\d+$/.test(id) ? Number(id) : id); });
        if (set.size > before) write(LEARNED, [...set]);
    })();

    function reset() { [LEARNED, STATS].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} }); }

    return { read, write, learned, stats, mark, record, reset };
})();
