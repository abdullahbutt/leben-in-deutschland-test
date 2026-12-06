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

// Translations for quiz UI labels
const UI = {
    en: {
        quizTitle: '🎯 Practice Quiz',
        quizSub: 'Choose how you want to practise. All questions from the official BAMF catalogue.',
        mode1title: 'Simulate the Real Test',
        mode1sub: '33 questions · 60-minute timer · Pass = 17/33 — exactly like the Einbürgerungstest',
        mode2title: 'State Questions Practice',
        mode2sub: 'Select your Bundesland. Answer the 3 state-specific questions.',
        mode3title: 'General Questions Practice',
        mode3sub: '50 questions at a time from the 300 general questions — no timer, pure practice.',
        back: 'Back',
        stateTitle: 'Select your Bundesland',
        stateSub: 'Your state determines which 3 regional questions are included in the test.',
        genTitle: 'Choose a Question Set',
        genSub: '50 questions per set. No timer — learn at your own pace.',
        question: 'QUESTION',
        of: 'of',
        next: 'Next →',
        finish: 'See Results →',
        bestanden: 'BESTANDEN ✅',
        nichtBestanden: 'NICHT BESTANDEN ❌',
        passedSub: 'Passed! You scored above the required 17 correct answers.',
        failedSub: (score, total) => `Failed. You need 17/${total} to pass — you got ${score}/${total}.`,
        passMark: 'Pass mark: 17 / 33',
        reviewTitle: '📋 Questions you got wrong:',
        yourAnswer: 'Your answer:',
        correctAnswer: 'Correct:',
        tryAgain: '🔄 Try Again',
        cancelQuiz: 'Cancel',
        newQuiz: '← Choose a different quiz',
        backHome: '← Back to study guide',
        correctLabel: '✓ Correct!',
        wrongLabel: '✗ Wrong',
        practiceWeak: '📌 Practice wrong answers',
        historyTitle: '📊 Your recent scores',
        historyEmpty: 'No history yet — complete a quiz to see your scores here.',
        historyPass: 'PASS',
        historyFail: 'FAIL',
        historyPractice: 'Practice',
        historyFull: 'Full Test',
        historyState: 'State',
        practiceSummary: 'You answered {n} correctly.',
        docTitle: 'Quiz — German Citizenship Test',
        practiceScore: '{c}/{t} correct',
    },
    ur: {
        quizTitle: '🎯 مشق کوئز',
        quizSub: 'آپ کس طرح مشق کرنا چاہتے ہیں؟ تمام سوالات BAMF کے سرکاری کیٹلاگ سے ہیں۔',
        mode1title: 'اصل امتحان کی مشق',
        mode1sub: '33 سوالات · 60 منٹ ٹائمر · پاس = 17/33 — بالکل Einbürgerungstest کی طرح',
        mode2title: 'ریاستی سوالات کی مشق',
        mode2sub: 'اپنی وفاقی ریاست منتخب کریں۔ 3 ریاستی سوالات کے جوابات دیں۔',
        mode3title: 'عمومی سوالات کی مشق',
        mode3sub: '300 عمومی سوالات میں سے 50 سوالات — بغیر ٹائمر کے مشق۔',
        back: 'واپس',
        stateTitle: 'اپنی وفاقی ریاست منتخب کریں',
        stateSub: 'آپ کی ریاست سے 3 علاقائی سوالات امتحان میں شامل ہوں گے۔',
        genTitle: 'سوالات کا سیٹ منتخب کریں',
        genSub: 'ہر سیٹ میں 50 سوالات — بغیر ٹائمر، اپنی رفتار سے سیکھیں۔',
        question: 'سوال',
        of: 'از',
        next: 'اگلا →',
        finish: 'نتائج دیکھیں →',
        bestanden: 'کامیاب ✅',
        nichtBestanden: 'ناکام ❌',
        passedSub: 'مبارک ہو! آپ نے 17 درست جوابات کی حد پار کر لی۔',
        failedSub: (score, total) => `ناکام۔ پاس کرنے کے لیے ${total}/${total} میں سے 17 درکار ہیں — آپ نے ${score} درست جوابات دیے۔`,
        passMark: 'پاس نمبر: 17 / 33',
        reviewTitle: '📋 غلط سوالات:',
        yourAnswer: 'آپ کا جواب:',
        correctAnswer: 'درست جواب:',
        tryAgain: '🔄 دوبارہ کوشش کریں',
        cancelQuiz: 'منسوخ کریں',
        newQuiz: '← مختلف کوئز منتخب کریں',
        backHome: '← مطالعہ گائیڈ پر واپس',
        correctLabel: '✓ درست!',
        wrongLabel: '✗ غلط',
        practiceWeak: '📌 غلط سوالات کی مشق',
        historyTitle: '📊 آپ کے حالیہ نتائج',
        historyEmpty: 'ابھی کوئی تاریخ نہیں — کوئز مکمل کریں تاکہ نتائج یہاں نظر آئیں۔',
        historyPass: 'کامیاب',
        historyFail: 'ناکام',
        historyPractice: 'مشق',
        historyFull: 'اصل امتحان',
        historyState: 'ریاستی',
        practiceSummary: 'آپ نے {n} سوالات درست حل کیے۔',
        docTitle: 'کوئز — جرمن شہریت کا امتحان',
        practiceScore: '{c}/{t} درست',
    },
    de: {
        quizTitle: '🎯 Übungsquiz',
        quizSub: 'Wählen Sie eine Übungsform. Alle Fragen aus dem offiziellen BAMF-Fragenkatalog.',
        mode1title: 'Echten Test simulieren',
        mode1sub: '33 Fragen · 60-Minuten-Timer · Bestanden = 17/33 — wie der echte Einbürgerungstest',
        mode2title: 'Bundesland-Fragen üben',
        mode2sub: 'Wählen Sie Ihr Bundesland. Beantworten Sie 3 länderspezifische Fragen.',
        mode3title: 'Allgemeine Fragen üben',
        mode3sub: 'Je 50 Fragen aus den 300 allgemeinen Fragen — kein Timer, reines Üben.',
        back: 'Zurück',
        stateTitle: 'Wählen Sie Ihr Bundesland',
        stateSub: 'Ihr Bundesland bestimmt, welche 3 Landesfragen im Test enthalten sind.',
        genTitle: 'Fragensatz wählen',
        genSub: '50 Fragen pro Satz, kein Timer — in Ihrem Tempo lernen.',
        question: 'FRAGE',
        of: 'von',
        next: 'Weiter →',
        finish: 'Ergebnisse →',
        bestanden: 'BESTANDEN ✅',
        nichtBestanden: 'NICHT BESTANDEN ❌',
        passedSub: 'Bestanden! Sie haben die erforderlichen 17 richtigen Antworten erreicht.',
        failedSub: (score, total) => `Nicht bestanden. Sie benötigen 17/${total} — Sie hatten ${score}/${total}.`,
        passMark: 'Bestehensgrenze: 17 / 33',
        reviewTitle: '📋 Falsch beantwortete Fragen:',
        yourAnswer: 'Ihre Antwort:',
        correctAnswer: 'Richtige Antwort:',
        tryAgain: '🔄 Erneut versuchen',
        cancelQuiz: 'Abbrechen',
        newQuiz: '← Anderes Quiz wählen',
        backHome: '← Zurück zum Lernführer',
        correctLabel: '✓ Richtig!',
        wrongLabel: '✗ Falsch',
        practiceWeak: '📌 Falsche Fragen üben',
        historyTitle: '📊 Ihre letzten Ergebnisse',
        historyEmpty: 'Noch kein Verlauf — beenden Sie ein Quiz, um Ihre Ergebnisse zu sehen.',
        historyPass: 'BESTANDEN',
        historyFail: 'NICHT BEST.',
        historyPractice: 'Übung',
        historyFull: 'Volltest',
        historyState: 'Bundesland',
        practiceSummary: 'Sie haben {n} Fragen richtig beantwortet.',
        docTitle: 'Übungsquiz — Einbürgerungstest',
        practiceScore: '{c}/{t} richtig',
    },
    ar: {
        quizTitle: '🎯 اختبار تدريبي',
        quizSub: 'اختر طريقة التدريب. جميع الأسئلة من الكتالوج الرسمي لـBAMF.',
        mode1title: 'محاكاة الاختبار الحقيقي',
        mode1sub: '33 سؤالاً · مؤقت 60 دقيقة · النجاح = 17/33 — تمامًا كاختبار Einbürgerungstest',
        mode2title: 'تدريب على أسئلة الولاية',
        mode2sub: 'اختر ولايتك. أجب على 3 أسئلة خاصة بالولاية.',
        mode3title: 'تدريب على الأسئلة العامة',
        mode3sub: '50 سؤالاً في المرة من 300 سؤال عام — بدون مؤقت، تدريب خالص.',
        back: 'رجوع',
        stateTitle: 'اختر ولايتك الفيدرالية',
        stateSub: 'تحدّد ولايتك 3 أسئلة إقليمية تُضمَّن في الاختبار.',
        genTitle: 'اختر مجموعة الأسئلة',
        genSub: '50 سؤالاً لكل مجموعة. بدون مؤقت — تعلّم بالسرعة التي تناسبك.',
        question: 'السؤال',
        of: 'من',
        next: 'التالي ←',
        finish: 'عرض النتائج ←',
        bestanden: 'نجحت ✅',
        nichtBestanden: 'لم تنجح ❌',
        passedSub: 'تهانينا! لقد حصلت على 17 إجابة صحيحة أو أكثر.',
        failedSub: (score, total) => `لم تنجح. تحتاج إلى 17/${total} — حصلت على ${score}/${total}.`,
        passMark: 'حد النجاح: 17 / 33',
        reviewTitle: '📋 الأسئلة التي أخطأت فيها:',
        yourAnswer: 'إجابتك:',
        correctAnswer: 'الإجابة الصحيحة:',
        tryAgain: '🔄 حاول مجددًا',
        cancelQuiz: 'إلغاء',
        newQuiz: '← اختر اختبارًا مختلفًا',
        backHome: '← العودة إلى دليل الدراسة',
        correctLabel: '✓ صحيح!',
        wrongLabel: '✗ خطأ',
        practiceWeak: '📌 تدرّب على الأخطاء',
        historyTitle: '📊 نتائجك الأخيرة',
        historyEmpty: 'لا توجد سجلات بعد — أكمل اختبارًا لعرض نتائجك هنا.',
        historyPass: 'نجاح',
        historyFail: 'رسوب',
        historyPractice: 'تدريب',
        historyFull: 'الاختبار الكامل',
        historyState: 'الولاية',
        practiceSummary: 'أجبت عن {n} أسئلة بشكل صحيح.',
        docTitle: 'اختبار التدريب — اختبار الجنسية الألمانية',
        practiceScore: '{c}/{t} صحيحة',
    },
    tr: {
        quizTitle: '🎯 Pratik Sınavı',
        quizSub: 'Nasıl çalışmak istediğinizi seçin. Tüm sorular resmî BAMF kataloğundan alınmıştır.',
        mode1title: 'Gerçek Sınavı Simüle Et',
        mode1sub: '33 soru · 60 dakika · Geçme puanı = 17/33 — tıpkı gerçek Einbürgerungstest gibi',
        mode2title: 'Eyalet Soruları Pratiği',
        mode2sub: 'Eyaletinizi seçin. 3 eyalete özel soruyu yanıtlayın.',
        mode3title: 'Genel Sorular Pratiği',
        mode3sub: '300 genel sorudan her seferinde 50 soru — süre sınırı yok, saf pratik.',
        back: 'Geri',
        stateTitle: 'Federal Eyaletinizi Seçin',
        stateSub: 'Eyaletiniz, sınava dahil edilecek 3 bölgesel soruyu belirler.',
        genTitle: 'Soru Grubunu Seçin',
        genSub: 'Her grupta 50 soru var. Süre sınırı yok — kendi hızınızda öğrenin.',
        question: 'Soru',
        of: '/',
        next: 'Sonraki →',
        finish: 'Sonuçları Gör →',
        bestanden: 'Geçtiniz ✅',
        nichtBestanden: 'Geçemediniz ❌',
        passedSub: 'Tebrikler! 17 veya daha fazla doğru yanıt verdiniz.',
        failedSub: (score, total) => `Geçemediniz. Geçmek için 17/${total} gerekiyor — ${score}/${total} aldınız.`,
        passMark: 'Geçme puanı: 17 / 33',
        reviewTitle: '📋 Yanlış yanıtladığınız sorular:',
        yourAnswer: 'Yanıtınız:',
        correctAnswer: 'Doğru yanıt:',
        tryAgain: '🔄 Tekrar Dene',
        cancelQuiz: 'İptal',
        newQuiz: '← Farklı bir sınav seç',
        backHome: '← Çalışma rehberine dön',
        correctLabel: '✓ Doğru!',
        wrongLabel: '✗ Yanlış',
        practiceWeak: '📌 Yanlış soruları tekrar et',
        historyTitle: '📊 Son Sonuçlarınız',
        historyEmpty: 'Henüz geçmiş yok — sonuçlarınızı görmek için bir sınav tamamlayın.',
        historyPass: 'GEÇTİ',
        historyFail: 'GEÇEMEDİ',
        historyPractice: 'Pratik',
        historyFull: 'Tam Sınav',
        historyState: 'Eyalet',
        practiceSummary: '{n} soruyu doğru cevapladınız.',
        docTitle: 'Pratik Sınavı — Almanya Vatandaşlık Sınavı',
        practiceScore: '{c}/{t} doğru',
    },
    ru: {
        quizTitle: '🎯 Тренировочный тест',
        quizSub: 'Выберите режим. Все вопросы из официального каталога BAMF.',
        mode1title: 'Симуляция настоящего теста',
        mode1sub: '33 вопроса · таймер 60 мин · Сдать = 17/33 — как настоящий Einbürgerungstest',
        mode2title: 'Вопросы по земле',
        mode2sub: 'Выберите свою землю. Ответьте на 3 региональных вопроса.',
        mode3title: 'Тренировка общих вопросов',
        mode3sub: 'По 50 вопросов из 300 общих — без таймера, чистая тренировка.',
        back: 'Назад',
        stateTitle: 'Выберите федеральную землю',
        stateSub: 'Ваша земля определяет, какие 3 региональных вопроса войдут в тест.',
        genTitle: 'Выберите группу вопросов',
        genSub: 'По 50 вопросов в группе. Без таймера — учитесь в своём темпе.',
        question: 'Вопрос',
        of: 'из',
        next: 'Следующий →',
        finish: 'Показать результаты →',
        bestanden: 'Сдано ✅',
        nichtBestanden: 'Не сдано ❌',
        passedSub: 'Поздравляем! Вы ответили правильно на 17 или более вопросов.',
        failedSub: (score, total) => `Не сдано. Для успеха нужно 17/${total} — вы набрали ${score}/${total}.`,
        passMark: 'Проходной балл: 17 / 33',
        reviewTitle: '📋 Вопросы с неверными ответами:',
        yourAnswer: 'Ваш ответ:',
        correctAnswer: 'Правильный ответ:',
        tryAgain: '🔄 Попробовать снова',
        cancelQuiz: 'Отменить',
        newQuiz: '← Выбрать другой тест',
        backHome: '← Вернуться к учебнику',
        correctLabel: '✓ Верно!',
        wrongLabel: '✗ Неверно',
        practiceWeak: '📌 Потренировать ошибки',
        historyTitle: '📊 Ваши последние результаты',
        historyEmpty: 'Пока нет записей — завершите тест, чтобы увидеть результаты.',
        historyPass: 'СДАНО',
        historyFail: 'НЕ СДАНО',
        historyPractice: 'Тренировка',
        historyFull: 'Полный тест',
        historyState: 'Земля',
        practiceSummary: 'Правильных ответов: {n}.',
        docTitle: 'Тренировочный тест — Тест на гражданство Германии',
        practiceScore: '{c}/{t} верно',
    },
    uk: {
        quizTitle: '🎯 Тренувальний тест',
        quizSub: 'Оберіть режим. Усі запитання з офіційного каталогу BAMF.',
        mode1title: 'Симуляція справжнього тесту',
        mode1sub: '33 запитання · таймер 60 хв · Склав = 17/33 — як справжній Einbürgerungstest',
        mode2title: 'Запитання по землі',
        mode2sub: 'Оберіть свою землю. Дайте відповідь на 3 регіональні запитання.',
        mode3title: 'Тренування загальних запитань',
        mode3sub: 'По 50 запитань із 300 загальних — без таймера, суто тренування.',
        back: 'Назад',
        stateTitle: 'Оберіть федеральну землю',
        stateSub: 'Ваша земля визначає, які 3 регіональні запитання увійдуть до тесту.',
        genTitle: 'Оберіть групу запитань',
        genSub: 'По 50 запитань у групі. Без таймера — навчайтеся у власному темпі.',
        question: 'Запитання',
        of: 'з',
        next: 'Далі →',
        finish: 'Показати результати →',
        bestanden: 'Складено ✅',
        nichtBestanden: 'Не складено ❌',
        passedSub: 'Вітаємо! Ви правильно відповіли на 17 або більше запитань.',
        failedSub: (score, total) => `Не складено. Для успіху потрібно 17/${total} — ви набрали ${score}/${total}.`,
        passMark: 'Прохідний бал: 17 / 33',
        reviewTitle: '📋 Запитання з неправильними відповідями:',
        yourAnswer: 'Ваша відповідь:',
        correctAnswer: 'Правильна відповідь:',
        tryAgain: '🔄 Спробувати ще раз',
        cancelQuiz: 'Скасувати',
        newQuiz: '← Обрати інший тест',
        backHome: '← Повернутися до посібника',
        correctLabel: '✓ Правильно!',
        wrongLabel: '✗ Неправильно',
        practiceWeak: '📌 Потренувати помилки',
        historyTitle: '📊 Ваші останні результати',
        historyEmpty: 'Записів поки немає — пройдіть тест, щоб побачити результати.',
        historyPass: 'СКЛАДЕНО',
        historyFail: 'НЕ СКЛАДЕНО',
        historyPractice: 'Тренування',
        historyFull: 'Повний тест',
        historyState: 'Земля',
        practiceSummary: 'Правильних відповідей: {n}.',
        docTitle: 'Тренувальний тест — Тест на громадянство Німеччини',
        practiceScore: '{c}/{t} правильно',
    },
    fa: {
        quizTitle: '🎯 آزمون تمرینی',
        quizSub: 'یک حالت را انتخاب کنید. همهٔ سؤال‌ها از کاتالوگ رسمی BAMF هستند.',
        mode1title: 'شبیه‌سازی آزمون واقعی',
        mode1sub: '33 سؤال · زمان‌سنج 60 دقیقه · قبولی = 17/33 — درست مثل Einbürgerungstest واقعی',
        mode2title: 'سؤال‌های ایالتی',
        mode2sub: 'ایالت خود را انتخاب کنید. به 3 سؤال منطقه‌ای پاسخ دهید.',
        mode3title: 'تمرین سؤال‌های عمومی',
        mode3sub: 'هر بار 50 سؤال از 300 سؤال عمومی — بدون زمان‌سنج، تمرین خالص.',
        back: 'بازگشت',
        stateTitle: 'ایالت فدرال خود را انتخاب کنید',
        stateSub: 'ایالت شما تعیین می‌کند کدام 3 سؤال منطقه‌ای در آزمون بیایند.',
        genTitle: 'گروه سؤال‌ها را انتخاب کنید',
        genSub: 'در هر گروه 50 سؤال. بدون زمان‌سنج — با سرعت خودتان یاد بگیرید.',
        question: 'سؤال',
        of: 'از',
        next: 'بعدی ←',
        finish: 'نمایش نتایج ←',
        bestanden: 'قبول شدید ✅',
        nichtBestanden: 'قبول نشدید ❌',
        passedSub: 'تبریک! به 17 سؤال یا بیشتر درست پاسخ دادید.',
        failedSub: (score, total) => `قبول نشدید. برای قبولی به 17/${total} نیاز دارید — شما ${score}/${total} گرفتید.`,
        passMark: 'حد نصاب قبولی: 17 / 33',
        reviewTitle: '📋 سؤال‌هایی که اشتباه پاسخ دادید:',
        yourAnswer: 'پاسخ شما:',
        correctAnswer: 'پاسخ درست:',
        tryAgain: '🔄 دوباره تلاش کنید',
        cancelQuiz: 'لغو',
        newQuiz: '→ انتخاب آزمون دیگر',
        backHome: '← بازگشت به راهنما',
        correctLabel: '✓ درست!',
        wrongLabel: '✗ نادرست',
        practiceWeak: '📌 تمرین اشتباه‌ها',
        historyTitle: '📊 نتایج اخیر شما',
        historyEmpty: 'هنوز سابقه‌ای نیست — یک آزمون را کامل کنید تا نتایج اینجا نمایش داده شود.',
        historyPass: 'قبول',
        historyFail: 'مردود',
        historyPractice: 'تمرین',
        historyFull: 'آزمون کامل',
        historyState: 'ایالت',
        practiceSummary: 'تعداد پاسخ‌های درست: {n}.',
        docTitle: 'آزمون تمرینی — آزمون شهروندی آلمان',
        practiceScore: '{c}/{t} درست',
    },
};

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
        set('txt-back',       u.back);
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
const CANCEL_MSG = {
    en: 'Cancel the quiz? Your progress will be lost.',
    ur: 'کوئز منسوخ کی جائے؟ آپ کی پیش رفت ضائع ہو جائے گی۔',
    ar: 'هل تريد إلغاء الاختبار؟ ستُفقَد جميع إجاباتك.',
    de: 'Quiz abbrechen? Ihr Fortschritt geht verloren.',
    tr: 'Sınav iptal edilsin mi? İlerlemeniz kaybolacak.',
    ru: 'Завершить тест? Ваш прогресс будет потерян.',
    uk: 'Завершити тест? Ваш прогрес буде втрачено.',
    fa: 'آزمون لغو شود؟ پیشرفت شما از بین می‌رود.',
};
function cancelQuiz() {
    const u = UI[LANG] || UI.en;
    const msg = CANCEL_MSG[LANG] || CANCEL_MSG.en;
    if (!confirm(msg)) return;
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
    if (mode === 'state') {
        // User picks their Bundesland
        const titles = {
            en: ['Select your Bundesland',
                 'Your state determines which 3 regional questions are included in the test.'],
            ur: ['اپنی ریاست منتخب کریں',
                 'آپ کی ریاست طے کرتی ہے کہ امتحان میں کون سے 3 علاقائی سوالات شامل ہوں گے۔'],
            de: ['Bundesland wählen',
                 'Ihr Bundesland bestimmt, welche 3 regionalen Fragen im Test enthalten sind.'],
            ar: ['اختر ولايتك الفيدرالية',
                 'تحدّد ولايتك 3 أسئلة إقليمية تُضمَّن في الاختبار.'],
            tr: ['Federal Eyaletinizi Seçin',
                 'Eyaletiniz, sınava dahil edilecek 3 bölgesel soruyu belirler.'],
            ru: ['Выберите федеральную землю',
                 'Ваша земля определяет, какие 3 региональных вопроса войдут в тест.'],
            uk: ['Оберіть федеральну землю',
                 'Ваша земля визначає, які 3 регіональні запитання увійдуть до тесту.'],
            fa: ['ایالت فدرال خود را انتخاب کنید',
                 'ایالت شما تعیین می‌کند کدام 3 سؤال منطقه‌ای در آزمون بیایند.'],
        };
        const t = titles[LANG] || titles.en;
        document.getElementById('txt-stateTitle').textContent = t[0];
        document.getElementById('txt-stateSub').textContent   = t[1];
        showScreen('screenState');
    }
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
    const sets = [
        {label:{en:'Questions 1–50',   ur:'سوالات 1–50',   de:'Fragen 1–50',   ar:'الأسئلة 1–50',   tr:'Sorular 1–50', ru:'Вопросы 1–50', uk:'Запитання 1–50', fa:'سؤال‌های 1–50'},   range:[1,50]},
        {label:{en:'Questions 51–100', ur:'سوالات 51–100', de:'Fragen 51–100', ar:'الأسئلة 51–100', tr:'Sorular 51–100', ru:'Вопросы 51–100', uk:'Запитання 51–100', fa:'سؤال‌های 51–100'}, range:[51,100]},
        {label:{en:'Questions 101–150',ur:'سوالات 101–150',de:'Fragen 101–150',ar:'الأسئلة 101–150',tr:'Sorular 101–150', ru:'Вопросы 101–150', uk:'Запитання 101–150', fa:'سؤال‌های 101–150'},range:[101,150]},
        {label:{en:'Questions 151–200',ur:'سوالات 151–200',de:'Fragen 151–200',ar:'الأسئلة 151–200',tr:'Sorular 151–200', ru:'Вопросы 151–200', uk:'Запитання 151–200', fa:'سؤال‌های 151–200'},range:[151,200]},
        {label:{en:'Questions 201–250',ur:'سوالات 201–250',de:'Fragen 201–250',ar:'الأسئلة 201–250',tr:'Sorular 201–250', ru:'Вопросы 201–250', uk:'Запитання 201–250', fa:'سؤال‌های 201–250'},range:[201,250]},
        {label:{en:'Questions 251–300',ur:'سوالات 251–300',de:'Fragen 251–300',ar:'الأسئلة 251–300',tr:'Sorular 251–300', ru:'Вопросы 251–300', uk:'Запитання 251–300', fa:'سؤال‌های 251–300'},range:[251,300]},
    ];
    sets.forEach(set => {
        const btn = document.createElement('button');
        btn.className = 'state-btn';
        applyLangFont(btn);
        btn.textContent = set.label[LANG] || set.label.en;
        btn.addEventListener('click', () => {
            const qs = DATA.general.filter(q => q.id >= set.range[0] && q.id <= set.range[1]);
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
