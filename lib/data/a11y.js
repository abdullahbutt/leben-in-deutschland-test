/**
 * lib/data/a11y.js - accessibility labels per language and the flag emoji -> flag icon spans.
 * Data only, moved out of build.js unchanged; build.js imports it.
 */

// Chrome on Windows deliberately omits country flag emojis (🇩🇪 🇬🇧 🇵🇰).
// We replace them with spans from the flag-icons library which works in all browsers.
const A11Y = {
    en: { theme: 'Toggle theme', jump: 'Quick jump', pager: 'Page navigation', de: 'Germany', gb: 'United Kingdom', pk: 'Pakistan', sa: 'Saudi Arabia', quiz: 'Practice Quiz', question: 'Question' },
    ur: { theme: 'تھیم تبدیل کریں', jump: 'فوری رسائی', pager: 'صفحہ نیویگیشن', de: 'جرمنی', gb: 'برطانیہ', pk: 'پاکستان', quiz: 'مشق کوئز', question: 'سوال' },
    ar: { theme: 'تبديل المظهر', jump: 'انتقال سريع', pager: 'التنقل بين الصفحات', de: 'ألمانيا', gb: 'المملكة المتحدة', pk: 'باكستان', sa: 'السعودية', quiz: 'اختبار التدريب', question: 'السؤال' },
    de: { theme: 'Design wechseln', jump: 'Schnellsprung', pager: 'Seitennavigation', de: 'Deutschland', gb: 'Vereinigtes Königreich', pk: 'Pakistan', quiz: 'Übungsquiz', question: 'Frage' },
    tr: { theme: 'Temayı değiştir', jump: 'Hızlı geçiş', pager: 'Sayfa gezinmesi', de: 'Almanya', gb: 'Birleşik Krallık', pk: 'Pakistan', quiz: 'Pratik Sınavı', question: 'Soru' },
    ru: { theme: 'Сменить тему', jump: 'Быстрый переход', pager: 'Навигация по страницам', de: 'Германия', gb: 'Великобритания', pk: 'Пакистан', quiz: 'Тренировочный тест', question: 'Вопрос' },
};
const FLAG_SPANS = {
    '🇩🇪': '<span class="fi fi-de" role="img" aria-label="Germany" title="Germany"></span>',
    '🇬🇧': '<span class="fi fi-gb" role="img" aria-label="United Kingdom" title="UK"></span>',
    '🇵🇰': '<span class="fi fi-pk" role="img" aria-label="Pakistan" title="Pakistan"></span>',
    '🇸🇦': '<span class="fi fi-sa" role="img" aria-label="Arabic" title="Arabic"></span>',
};

module.exports = { A11Y, FLAG_SPANS };
