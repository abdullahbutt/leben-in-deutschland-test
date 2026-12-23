/**
 * strings.js — small per-language UI strings used by build.js (index page, nav).
 *
 * Shape: STR[key][lang]. Missing languages fall back to English, so a new
 * language shows English for anything not translated yet instead of breaking.
 * Use t(key, lang) from build.js.
 */

const STR = {
    // Option label for the quiz in the nav pager's jump list.
    quizOption: {
        en: 'Practice Quiz', ur: 'کوئز / مشق', ar: 'اختبار التدريب', de: 'Quiz / Üben', tr: 'Pratik Sınavı', ru: 'Тренировочный тест',
    },

    // Index page: the row of four highlights under the title.
    idxStats: {
        en: `<div class="idx-stats"><span>📋 300+ questions</span><span>🗺️ 16 Bundesländer</span><span>✅ Answers highlighted</span><span>💡 Explanation per question</span></div>`,
        ur: `<div class="idx-stats"><span>📋 300+ سوالات</span><span>🗺️ 16 ریاستیں</span><span>✅ درست جوابات</span><span>💡 ہر سوال کی وضاحت</span></div>`,
        ar: `<div class="idx-stats"><span>📋 300+ سؤال</span><span>🗺️ 16 ولاية</span><span>✅ الإجابات مُميَّزة</span><span>💡 شرح لكل سؤال</span></div>`,
        de: `<div class="idx-stats"><span>📋 300+ Fragen</span><span>🗺️ 16 Bundesländer</span><span>✅ Antworten markiert</span><span>💡 Erklärung je Frage</span></div>`,
        tr: `<div class="idx-stats"><span>📋 300+ Soru</span><span>🗺️ 16 Eyalet</span><span>✅ Cevaplar işaretli</span><span>💡 Her soru için açıklama</span></div>`,
        ru: `<div class="idx-stats"><span>📋 300+ вопросов</span><span>🗺️ 16 земель</span><span>✅ Ответы выделены</span><span>💡 Пояснение к каждому вопросу</span></div>`,
    },

    // Index page: word in front of a question range, e.g. "Questions 1–50".
    idxRange: {
        en: 'Questions', ur: 'سوالات', ar: 'الأسئلة', de: 'Fragen', tr: 'Sorular', ru: 'Вопросы',
    },

    // Index page: big call-to-action link text for the quiz.
    idxQuizCta: {
        en: '🎯 Start Practice Quiz — simulates the real Einbürgerungstest',
        ur: '🎯 مشق کوئز شروع کریں — اصل Einbürgerungstest کی طرح',
        ar: '🎯 ابدأ اختبار التدريب — محاكاة لاختبار Einbürgerungstest الفعلي',
        de: '🎯 Übungsquiz starten — wie der echte Einbürgerungstest',
        tr: '🎯 Pratik Sınavı Başlat — gerçek Einbürgerungstest gibi',
        ru: '🎯 Начать тренировочный тест — как настоящий Einbürgerungstest',
    },

    searchPlaceholder: {
        en: 'Search questions…', ur: 'سوالات تلاش کریں…', ar: 'ابحث في الأسئلة…', de: 'Fragen suchen…', tr: 'Sorularda ara…', ru: 'Поиск вопросов…',
    },
    searchAria: {
        en: 'Search questions', ur: 'سوالات تلاش کریں', ar: 'ابحث في الأسئلة', de: 'Fragen suchen', tr: 'Sorularda ara', ru: 'Поиск вопросов',
    },
    // Search results (client side).
    noResults: {
        en: 'No results found.', ur: 'کوئی نتیجہ نہیں ملا۔', ar: 'لا توجد نتائج.', de: 'Keine Ergebnisse gefunden.', tr: 'Sonuç bulunamadı.', ru: 'Ничего не найдено.',
    },
    questionWord: {
        en: 'Question ', ur: 'سوال ', ar: 'السؤال ', de: 'Frage ', tr: 'Soru ', ru: 'Вопрос ',
    },

    // "Mark as learned" button on every question (shared page script).
    learnedLabel: {
        en: '✓ Learned', ur: '✓ سیکھ لیا', ar: '✓ تعلّمته', de: '✓ Gelernt', tr: '✓ Öğrenildi', ru: '✓ Изучено',
    },
    markLabel: {
        en: '＋ Mark as learned', ur: '＋ سیکھیں', ar: '＋ علّمه', de: '＋ Als gelernt markieren', tr: '＋ Öğrenildi olarak işaretle', ru: '＋ Отметить как изученное',
    },

    // Study tools on the question pages (src/page.js).
    hideAnswers: {
        en: 'Hide answers', ur: 'جوابات چھپائیں', ar: 'إخفاء الإجابات', de: 'Antworten verbergen', tr: 'Cevapları gizle', ru: 'Скрыть ответы',
    },
    onlyOpen: {
        en: 'Only not learned', ur: 'صرف باقی سوالات', ar: 'غير المتعلَّمة فقط', de: 'Nur nicht gelernte', tr: 'Yalnızca öğrenilmeyenler', ru: 'Только неизученные',
    },
    showAnswer: {
        en: 'Show answer', ur: 'جواب دکھائیں', ar: 'إظهار الإجابة', de: 'Antwort zeigen', tr: 'Cevabı göster', ru: 'Показать ответ',
    },
    allLearned: {
        en: '🎉 You have learned every question on this page.', ur: '🎉 آپ نے اس صفحے کے تمام سوالات سیکھ لیے ہیں۔', ar: '🎉 لقد تعلّمت جميع أسئلة هذه الصفحة.', de: '🎉 Sie haben alle Fragen dieser Seite gelernt.', tr: '🎉 Bu sayfadaki tüm soruları öğrendiniz.', ru: '🎉 Вы изучили все вопросы на этой странице.',
    },

    // Progress tracker on the index page.
    progressLabel: {
        en: '📚 Progress:', ur: '📚 پیش رفت:', ar: '📚 التقدم:', de: '📚 Fortschritt:', tr: '📚 İlerleme:', ru: '📚 Прогресс:',
    },
    progressSuffix: {
        en: 'questions learned', ur: 'سوالات سیکھ لیے', ar: 'سؤال تعلّمته', de: 'Fragen gelernt', tr: 'soru öğrenildi', ru: 'вопросов изучено',
    },
    stateProgressLabel: {
        en: '🗺️ State questions:', ur: '🗺️ ریاستی سوالات:', ar: '🗺️ أسئلة الولايات:', de: '🗺️ Länderfragen:', tr: '🗺️ Eyalet soruları:', ru: '🗺️ Вопросы по землям:',
    },
    stateProgressSuffix: {
        en: 'learned', ur: 'سیکھ لیے', ar: 'تعلّمتها', de: 'gelernt', tr: 'öğrenildi', ru: 'изучено',
    },
    resetConfirm: {
        en: 'Reset all progress?', ur: 'تمام پیش رفت مٹا دی جائے؟', ar: 'هل تريد إعادة تعيين كل التقدم؟', de: 'Gesamten Fortschritt zurücksetzen?', tr: 'Tüm ilerleme sıfırlansın mı?', ru: 'Сбросить весь прогресс?',
    },
    resetButton: {
        en: 'Reset progress', ur: 'پیش رفت ری سیٹ کریں', ar: 'إعادة تعيين التقدم', de: 'Fortschritt zurücksetzen', tr: 'İlerlemeyi sıfırla', ru: 'Сбросить прогресс',
    },
};

// Languages added as a locale file bring their own strings: locales/<code>.json -> "strings".
(function mergeLocaleStrings() {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(__dirname, 'locales');
    if (!fs.existsSync(dir)) return;
    for (const file of fs.readdirSync(dir)) {
        if (!/^[a-z]{2}\.json$/.test(file)) continue;
        const code = file.slice(0, 2);
        const loc = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        for (const [key, value] of Object.entries(loc.strings || {})) {
            if (!STR[key]) throw new Error(`locales/${file}: unknown strings key "${key}"`);
            STR[key][code] = value;
        }
    }
})();

/** Look up a string for `lang`, falling back to English. */
function t(key, lang) {
    const entry = STR[key];
    if (!entry) throw new Error(`strings.js: unknown key "${key}"`);
    return entry[lang] !== undefined ? entry[lang] : entry.en;
}

module.exports = { STR, t };
