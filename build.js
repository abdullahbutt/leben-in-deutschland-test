#!/usr/bin/env node
/**
 * build.js — converts the markdown sources in ./sources/{english,urdu,arabic}/
 * (tracked on this branch) into the multilingual static site structured as:
 *
 *   /
 *   ├── index.html        (language picker — untouched by this script)
 *   ├── en/*.html
 *   └── ur/*.html
 *
 * Usage:
 *   1. `npm install` then `npm run build` (or `node build.js`)
 *
 * Edit the .md files under ./sources/ (or the de/tr/ru JSON dictionaries)
 * and re-run anytime; everything is committed on this one branch.
 */

const fs = require('fs');
const path = require('path');
const { LANGS, DROPDOWN_ORDER, enabledLangs, buildLangs, hreflangLangs } = require('./languages');
const { t, STR } = require('./strings');
const { checkLanguages } = require('./check-languages');
const { marked } = require('marked');
const { generateQuizData } = require('./generate-quiz');

const ROOT = __dirname;

// Per-language dictionaries (de, tr, ru, ...): explanations and question translations,
// plus the locale file (phrase table, labels). All driven by the language registry.
const DICT = {};
const LOCALES = {};
const PHRASE_HITS = {}; // lang -> Set of phrase ids that matched at least one page
const PHRASES = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'phrases.json'), 'utf8'))
    .map(p => ({ id: p.id, re: new RegExp(p.re, p.flags) }));
function readJsonIfExists(file) {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); } catch (e) { return {}; }
}
for (const L of Object.values(LANGS)) {
    if (L.kind !== 'dictionary') continue;
    DICT[L.code] = {
        explanations: readJsonIfExists(`${L.code}-explanations.json`),
        questions: readJsonIfExists(`${L.code}-questions.json`),
    };
    const locFile = path.join(ROOT, 'locales', `${L.code}.json`);
    if (fs.existsSync(locFile)) LOCALES[L.code] = JSON.parse(fs.readFileSync(locFile, 'utf8'));
    if (L.enabled) console.log(`[${L.code}] ${Object.keys(DICT[L.code].explanations).length} explanations, ${Object.keys(DICT[L.code].questions).length} questions`);
}

// State-question explanations (DE/TR/RU) — keyed by [state_slug][qid][lang]
// because the same numeric id (301-310) means different content per state.
let STATE_EXPLANATIONS = {};
try {
    STATE_EXPLANATIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'state-explanations.json'), 'utf8'));
    const total = Object.values(STATE_EXPLANATIONS).reduce((sum, qs) => sum + Object.keys(qs).length, 0);
    console.log(`[state-explanations] loaded ${total} state-question entries`);
} catch(e) { /* file optional */ }

// State-question text + options (DE/TR/RU) — same [state_slug][qid][lang]
// keying as STATE_EXPLANATIONS, since ids 301-310 repeat across all 16 states
// with different content. Each entry is { q, opts: [4 strings] }.
let STATE_QUESTIONS = {};
try {
    STATE_QUESTIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'state-questions.json'), 'utf8'));
    const total = Object.values(STATE_QUESTIONS).reduce((sum, qs) => sum + Object.keys(qs).length, 0);
    console.log(`[state-questions] loaded ${total} state-question translation entries`);
} catch(e) { /* file optional */ }

// Languages added after the shared files above keep their state texts in their own files:
// <lang>-state-questions.json  {slug: {301: {q, opts}}}   and
// <lang>-state-explanations.json {slug: {301: "text"}}  -> merged into the tables above.
for (const L of Object.values(LANGS)) {
    if (L.kind !== 'dictionary') continue;
    const sq = readJsonIfExists(`${L.code}-state-questions.json`);
    const se = readJsonIfExists(`${L.code}-state-explanations.json`);
    for (const [slug, items] of Object.entries(sq)) {
        for (const [n, v] of Object.entries(items)) ((STATE_QUESTIONS[slug] = STATE_QUESTIONS[slug] || {})[n] = STATE_QUESTIONS[slug][n] || {})[L.code] = v;
    }
    for (const [slug, items] of Object.entries(se)) {
        for (const [n, v] of Object.entries(items)) ((STATE_EXPLANATIONS[slug] = STATE_EXPLANATIONS[slug] || {})[n] = STATE_EXPLANATIONS[slug][n] || {})[L.code] = v;
    }
}

// State sub-heading labels ("Coat of Arms", "District", ... in the H3 after
// the question number) translated per language. Same 10 labels for every
// state, in question order 301-310.
const STATE_SUBHEADING_LABELS = {
    de: ['Wappen', 'Landkreis', 'Landtagswahlperiode', 'Wahlalter', 'Landesflagge',
         'Politische Bildung', 'Landeshauptstadt', 'Kartenlage', 'Regierungschef/in', 'Ministerien'],
    tr: ['Arma', 'İlçe', 'Eyalet Meclisi Dönemi', 'Seçmen Yaşı', 'Eyalet Bayrağı',
         'Siyasi Eğitim', 'Eyalet Başkenti', 'Harita Konumu', 'Hükümet Başkanı', 'Bakanlıklar'],
    ru: ['Герб', 'Округ', 'Срок полномочий ландтага', 'Возраст голосования', 'Флаг земли',
         'Гражданское образование', 'Столица земли', 'Расположение на карте', 'Глава правительства', 'Министерства'],
    ur: ['ریاستی نشان', 'ضلع', 'ریاستی اسمبلی کی مدت', 'ووٹ دینے کی عمر', 'ریاستی پرچم',
         'شہری تعلیم', 'دارالحکومت', 'نقشے پر محل وقوع', 'سربراہِ حکومت', 'وزارتیں'],
    ar: ['شعار الولاية', 'المقاطعة', 'مدة المجلس التشريعي للولاية', 'سن الاقتراع', 'علم الولاية',
         'التربية المدنية', 'عاصمة الولاية', 'الموقع على الخريطة', 'رئيس الحكومة', 'الوزارات'],
};
const SOURCES = Object.fromEntries(Object.values(LANGS).map(L => [L.code, path.join(ROOT, 'sources', L.source)]));
const OUTPUTS = Object.fromEntries(Object.values(LANGS).map(L => [L.code, path.join(ROOT, L.code)]));

// Files we never want to convert (branch metadata, not content)
// Note: README.md IS processed — its content becomes index.html
const EXCLUDE = new Set(['CONTRIBUTING.md']);

// Human-readable titles for known slugs. Add more as needed.
const TITLES = {
    en: {
        'questions-001-050': 'Questions 1–50',
        'questions-051-100': 'Questions 51–100',
        'questions-101-150': 'Questions 101–150',
        'questions-151-200': 'Questions 151–200',
        'questions-201-250': 'Questions 201–250',
        'questions-251-300': 'Questions 251–300',
        'baden-wuerttemberg': 'Baden-Württemberg',
        'bayern': 'Bavaria (Bayern)',
        'berlin': 'Berlin',
        'brandenburg': 'Brandenburg',
        'bremen': 'Bremen',
        'hamburg': 'Hamburg',
        'hessen': 'Hesse (Hessen)',
        'mecklenburg-vorpommern': 'Mecklenburg-Vorpommern',
        'niedersachsen': 'Lower Saxony (Niedersachsen)',
        'nordrhein-westfalen': 'North Rhine-Westphalia',
        'rheinland-pfalz': 'Rhineland-Palatinate',
        'saarland': 'Saarland',
        'sachsen': 'Saxony (Sachsen)',
        'sachsen-anhalt': 'Saxony-Anhalt',
        'schleswig-holstein': 'Schleswig-Holstein',
        'thueringen': 'Thuringia (Thüringen)',
    },
    ur: {
        'questions-001-050': 'سوالات 1–50',
        'questions-051-100': 'سوالات 51–100',
        'questions-101-150': 'سوالات 101–150',
        'questions-151-200': 'سوالات 151–200',
        'questions-201-250': 'سوالات 201–250',
        'questions-251-300': 'سوالات 251–300',
        'baden-wuerttemberg': 'باڈن ورٹمبرگ',
        'bayern': 'باویریا',
        'berlin': 'برلن',
        'brandenburg': 'برانڈنبرگ',
        'bremen': 'بریمن',
        'hamburg': 'ہیمبرگ',
        'hessen': 'ہیسن',
        'mecklenburg-vorpommern': 'میکلنبرگ-فورپومرن',
        'niedersachsen': 'نیڈرزاخسن',
        'nordrhein-westfalen': 'نارڈرائن ویسٹ فالن',
        'rheinland-pfalz': 'رائن لینڈ-فالز',
        'saarland': 'زارلینڈ',
        'sachsen': 'زاخسن',
        'sachsen-anhalt': 'زاخسن-انہالٹ',
        'schleswig-holstein': 'شلیسوگ-ہولسٹائن',
        'thueringen': 'تھیورنگن',
    },
    ar: {
        'questions-001-050': 'الأسئلة 1–50',
        'questions-051-100': 'الأسئلة 51–100',
        'questions-101-150': 'الأسئلة 101–150',
        'questions-151-200': 'الأسئلة 151–200',
        'questions-201-250': 'الأسئلة 201–250',
        'questions-251-300': 'الأسئلة 251–300',
        'baden-wuerttemberg': 'بادن-فورتمبرغ',
        'bayern': 'بافاريا',
        'berlin': 'برلين',
        'brandenburg': 'براندنبورغ',
        'bremen': 'بريمن',
        'hamburg': 'هامبورغ',
        'hessen': 'هيسن',
        'mecklenburg-vorpommern': 'مكلنبورغ-فوربومرن',
        'niedersachsen': 'سكسونيا السفلى',
        'nordrhein-westfalen': 'شمال الراين-وستفاليا',
        'rheinland-pfalz': 'راينلاند-بفالتس',
        'saarland': 'زارلاند',
        'sachsen': 'ساكسونيا',
        'sachsen-anhalt': 'ساكسونيا-أنهالت',
        'schleswig-holstein': 'شليسفيغ-هولشتاين',
        'thueringen': 'تورينغن',
    },
    de: {
        'questions-001-050': 'Fragen 1–50',
        'questions-051-100': 'Fragen 51–100',
        'questions-101-150': 'Fragen 101–150',
        'questions-151-200': 'Fragen 151–200',
        'questions-201-250': 'Fragen 201–250',
        'questions-251-300': 'Fragen 251–300',
        'baden-wuerttemberg': 'Baden-Württemberg',
        'bayern': 'Bayern',
        'berlin': 'Berlin',
        'brandenburg': 'Brandenburg',
        'bremen': 'Bremen',
        'hamburg': 'Hamburg',
        'hessen': 'Hessen',
        'mecklenburg-vorpommern': 'Mecklenburg-Vorpommern',
        'niedersachsen': 'Niedersachsen',
        'nordrhein-westfalen': 'Nordrhein-Westfalen',
        'rheinland-pfalz': 'Rheinland-Pfalz',
        'saarland': 'Saarland',
        'sachsen': 'Sachsen',
        'sachsen-anhalt': 'Sachsen-Anhalt',
        'schleswig-holstein': 'Schleswig-Holstein',
        'thueringen': 'Thüringen',
    },
    tr: {
        'questions-001-050': 'Sorular 1–50',
        'questions-051-100': 'Sorular 51–100',
        'questions-101-150': 'Sorular 101–150',
        'questions-151-200': 'Sorular 151–200',
        'questions-201-250': 'Sorular 201–250',
        'questions-251-300': 'Sorular 251–300',
        'baden-wuerttemberg': 'Baden-Württemberg',
        'bayern': 'Bavyera (Bayern)',
        'berlin': 'Berlin',
        'brandenburg': 'Brandenburg',
        'bremen': 'Bremen',
        'hamburg': 'Hamburg',
        'hessen': 'Hessen',
        'mecklenburg-vorpommern': 'Mecklenburg-Vorpommern',
        'niedersachsen': 'Aşağı Saksonya (Niedersachsen)',
        'nordrhein-westfalen': 'Kuzey Ren-Vestfalya',
        'rheinland-pfalz': 'Rheinland-Pfalz',
        'saarland': 'Saarland',
        'sachsen': 'Saksonya (Sachsen)',
        'sachsen-anhalt': 'Saksonya-Anhalt',
        'schleswig-holstein': 'Schleswig-Holstein',
        'thueringen': 'Türingya (Thüringen)',
    },
    ru: {
        'questions-001-050': 'Вопросы 1–50',
        'questions-051-100': 'Вопросы 51–100',
        'questions-101-150': 'Вопросы 101–150',
        'questions-151-200': 'Вопросы 151–200',
        'questions-201-250': 'Вопросы 201–250',
        'questions-251-300': 'Вопросы 251–300',
        'baden-wuerttemberg': 'Баден-Вюртемберг',
        'bayern': 'Бавария',
        'berlin': 'Берлин',
        'brandenburg': 'Бранденбург',
        'bremen': 'Бремен',
        'hamburg': 'Гамбург',
        'hessen': 'Гессен',
        'mecklenburg-vorpommern': 'Мекленбург-Передняя Померания',
        'niedersachsen': 'Нижняя Саксония',
        'nordrhein-westfalen': 'Северный Рейн-Вестфалия',
        'rheinland-pfalz': 'Рейнланд-Пфальц',
        'saarland': 'Саар',
        'sachsen': 'Саксония',
        'sachsen-anhalt': 'Саксония-Анхальт',
        'schleswig-holstein': 'Шлезвиг-Гольштейн',
        'thueringen': 'Тюрингия',
    },
};

const UI = {
    en: {
        siteTitle: 'German Citizenship Test',
        home: 'Home',
        switchTo: 'اردو',
        back: '← Back to home',
        changeLang: '← Change language',
        backToTop: 'Back to top',
        pickerHint: 'Change language',
        questionsHeading: 'Questions',
        statesHeading: 'Federal state questions',
        tagline: 'All 300 questions for the Einbürgerungstest',
        sourceOnGithub: 'View on GitHub',
        footerTagline: '🇩🇪 German Citizenship Test — with English & Urdu',
        footerSubtag: 'Prepare for the Einbürgerungstest / Leben in Deutschland',
        bamfCatalog: 'BAMF Question Catalog ↗',
        bamfTestCenter: 'BAMF Test Center ↗',
        starLabel: '⭐ Star on GitHub',
        supportBtn: '☕ Buy Me a Coffee',
        wordfeatherBtn: '📚 German Dictionary at wordFeather ↗',
        wfBannerText: 'Preparing for citizenship? Master German vocabulary with wordFeather.',
        wfBannerCta: 'Try it free ↗',
        lastUpdated: 'Last updated',
        navPrev: '← Previous',
        navNext: 'Next →',
        navJump: 'Jump to:',
        navQuestions: 'Questions',
        navStates: 'States',
        privacyLink: 'Privacy & Impressum',
        randomBtn: '🎲 Random Question',
        printBtn: '🖨️ Print / Save PDF',
        reportBtn: '⚠️ Report an error',
        pwaTitle: 'Install as a free app — works offline, no App Store needed',
        pwaIphone: 'iPhone/iPad',
        pwaIphoneSteps: 'Safari → Share ⬆ → Add to Home Screen',
        pwaAndroid: 'Android',
        pwaAndroidSteps: 'Chrome → ⋮ Menu or address bar → Install app',
        pwaMac: 'macOS',
        pwaMacSteps: 'Safari → File menu → Add to Dock',
        pwaWindows: 'Windows',
        pwaWindowsSteps: 'Chrome/Edge → ⊕ icon in address bar → Install',
        pwaClose: 'Close',
        pwaToggle: 'Show/hide install instructions',
    },
    ur: {
        siteTitle: 'جرمن شہریت کا امتحان',
        home: 'ہوم',
        switchTo: 'English',
        back: '→ ہوم پر واپس',
        changeLang: '→ زبان تبدیل کریں',
        backToTop: 'اوپر جائیں',
        pickerHint: 'زبان تبدیل کریں',
        questionsHeading: 'سوالات',
        statesHeading: 'ریاستی سوالات',
        tagline: 'انبیورگرونگس ٹیسٹ کے تمام 300 سوالات',
        sourceOnGithub: 'GitHub پر دیکھیں',
        footerTagline: '🇩🇪 جرمن شہریت کا امتحان — انگریزی اور اردو کے ساتھ',
        footerSubtag: 'انبیورگرونگس ٹیسٹ / لیبن اِن ڈوئچ لینڈ کی تیاری',
        bamfCatalog: 'BAMF سوالات ↗',
        bamfTestCenter: 'BAMF ٹیسٹ سینٹر ↗',
        starLabel: '⭐ GitHub پر اسٹار کریں',
        supportBtn: '☕ مجھے کافی پلائیں',
        wordfeatherBtn: '📚 wordFeather پر جرمن لغت ↗',
        wfBannerText: 'شہریت کی تیاری کر رہے ہیں؟ wordFeather کے ساتھ جرمن الفاظ سیکھیں۔',
        wfBannerCta: 'مفت آزمائیں ↗',
        lastUpdated: 'آخری اپڈیٹ',
        navPrev: '→ پچھلا',
        navNext: 'اگلا ←',
        navJump: 'جائیں:',
        navQuestions: 'سوالات',
        navStates: 'ریاستیں',
        privacyLink: 'پرائیویسی و اظہاریہ',
        randomBtn: '🎲 بے ترتیب سوال',
        printBtn: '🖨️ پرنٹ / PDF محفوظ کریں',
        reportBtn: '⚠️ غلطی کی اطلاع دیں',
        pwaTitle: 'مفت ایپ کے طور پر انسٹال کریں — آف لائن کام کرتا ہے، ایپ اسٹور کی ضرورت نہیں',
        pwaIphone: 'آئی فون/آئی پیڈ',
        pwaIphoneSteps: 'Safari → شیئر ⬆ → ہوم اسکرین میں شامل کریں',
        pwaAndroid: 'اینڈرائیڈ',
        pwaAndroidSteps: 'Chrome → مینو ⋮ یا ایڈریس بار → ایپ انسٹال کریں',
        pwaMac: 'میک او ایس',
        pwaMacSteps: 'Safari → فائل مینو → Dock میں شامل کریں',
        pwaWindows: 'ونڈوز',
        pwaWindowsSteps: 'Chrome/Edge → ⊕ آئیکن ایڈریس بار میں → انسٹال کریں',
        pwaClose: 'بند کریں',
        pwaToggle: 'انسٹالیشن ہدایات دکھائیں/چھپائیں',
    },
    ar: {
        siteTitle: 'اختبار الجنسية الألمانية',
        home: 'الرئيسية',
        switchTo: 'English',
        back: '→ العودة إلى الرئيسية',
        changeLang: '→ تغيير اللغة',
        backToTop: 'العودة إلى الأعلى',
        pickerHint: 'تغيير اللغة',
        questionsHeading: 'الأسئلة',
        statesHeading: 'أسئلة الولايات الفيدرالية',
        tagline: 'جميع أسئلة اختبار Einbürgerungstest مع الترجمة العربية',
        sourceOnGithub: 'عرض على GitHub',
        footerTagline: '🇩🇪 اختبار الجنسية الألمانية — بالعربية والإنجليزية',
        footerSubtag: 'التحضير لاختبار Einbürgerungstest / Leben in Deutschland',
        bamfCatalog: 'كتالوج أسئلة BAMF ↗',
        bamfTestCenter: 'مركز اختبار BAMF ↗',
        starLabel: '⭐ نجّم على GitHub',
        supportBtn: '☕ اشترِ لي فنجان قهوة',
        wordfeatherBtn: '📚 قاموس ألماني في wordFeather ↗',
        wfBannerText: 'تستعد للحصول على الجنسية؟ أتقن المفردات الألمانية مع wordFeather.',
        wfBannerCta: 'جرّبه مجانًا ↗',
        lastUpdated: 'آخر تحديث',
        navPrev: '→ السابق',
        navNext: 'التالي ←',
        navJump: 'الانتقال إلى:',
        navQuestions: 'الأسئلة',
        navStates: 'الولايات',
        privacyLink: 'الخصوصية والبيانات',
        randomBtn: '🎲 سؤال عشوائي',
        printBtn: '🖨️ طباعة / حفظ PDF',
        reportBtn: '⚠️ الإبلاغ عن خطأ',
        pwaTitle: 'ثبّت التطبيق مجانًا — يعمل بدون إنترنت، دون الحاجة لمتجر التطبيقات',
        pwaIphone: 'آيفون/آيباد',
        pwaIphoneSteps: 'سفاري ← مشاركة ⬆ ← إضافة إلى الشاشة الرئيسية',
        pwaAndroid: 'أندرويد',
        pwaAndroidSteps: 'كروم ← القائمة ⋮ أو شريط العنوان ← تثبيت التطبيق',
        pwaMac: 'macOS',
        pwaMacSteps: 'سفاري ← قائمة File ← إضافة إلى الرصيف (Dock)',
        pwaWindows: 'ويندوز',
        pwaWindowsSteps: 'كروم/إيدج ← أيقونة ⊕ في شريط العنوان ← تثبيت',
        pwaClose: 'إغلاق',
        pwaToggle: 'إظهار/إخفاء تعليمات التثبيت',
    },
    de: {
        siteTitle: 'Einbürgerungstest Deutschland',
        home: 'Startseite',
        switchTo: 'English',   // shown as nav link to switch to EN version
        back: '← Zurück zur Startseite',
        changeLang: '← Sprache ändern',
        backToTop: 'Nach oben',
        pickerHint: 'Sprache ändern',
        questionsHeading: 'Fragen',
        statesHeading: 'Länderspezifische Fragen',
        tagline: 'Alle 300 offiziellen Einbürgerungstest-Fragen mit Erklärungen',
        sourceOnGithub: 'Auf GitHub ansehen',
        footerTagline: '🇩🇪 Einbürgerungstest — kostenloses Lernmaterial',
        footerSubtag: 'Vorbereitung auf den Leben-in-Deutschland-Test',
        bamfCatalog: 'BAMF-Fragenkatalog ↗',
        bamfTestCenter: 'BAMF-Testzentrum ↗',
        starLabel: '⭐ Auf GitHub markieren',
        supportBtn: '☕ Kauf mir einen Kaffee',
        wordfeatherBtn: '📚 Deutsches Wörterbuch bei wordFeather ↗',
        wfBannerText: 'Bereiten Sie sich auf die Einbürgerung vor? Lernen Sie deutschen Wortschatz mit wordFeather.',
        wfBannerCta: 'Kostenlos testen ↗',
        lastUpdated: 'Zuletzt aktualisiert',
        navPrev: '← Vorherige',
        navNext: 'Nächste →',
        navJump: 'Gehe zu:',
        navQuestions: 'Fragen',
        navStates: 'Bundesländer',
        privacyLink: 'Datenschutz',
        randomBtn: '🎲 Zufallsfrage',
        printBtn: '🖨️ Drucken / PDF',
        reportBtn: '⚠️ Fehler melden',
        pwaTitle: 'Als kostenlose App installieren — funktioniert offline, kein App Store nötig',
        pwaIphone: 'iPhone/iPad',
        pwaIphoneSteps: 'Safari → Teilen ⬆ → Zum Home-Bildschirm',
        pwaAndroid: 'Android',
        pwaAndroidSteps: 'Chrome → ⋮ Menü oder Adressleiste → App installieren',
        pwaMac: 'macOS',
        pwaMacSteps: 'Safari → Ablage-Menü → Zum Dock hinzufügen',
        pwaWindows: 'Windows',
        pwaWindowsSteps: 'Chrome/Edge → ⊕-Symbol in der Adressleiste → Installieren',
        pwaClose: 'Schließen',
        pwaToggle: 'Installationsanleitung ein-/ausblenden',
    },
    tr: {
        siteTitle: 'Almanya Vatandaşlık Sınavı',
        home: 'Ana Sayfa',
        switchTo: 'English',
        back: '← Ana Sayfaya Dön',
        changeLang: '← Dil Değiştir',
        backToTop: 'Yukarı Çık',
        pickerHint: 'Dil Seç',
        questionsHeading: 'Sorular',
        statesHeading: 'Eyalet Soruları',
        tagline: 'Tüm resmi Einbürgerungstest soruları Türkçe açıklamalarıyla',
        sourceOnGithub: "GitHub’da Görüntüle",
        footerTagline: '🇩🇪 Almanya Vatandaşlık Sınavı — Ücretsiz Çalışma Rehberi',
        footerSubtag: 'Einbürgerungstest / Leben in Deutschland sınavına hazırlık',
        bamfCatalog: 'BAMF Soru Kataloğu ↗',
        bamfTestCenter: 'BAMF Sınav Merkezi ↗',
        starLabel: '⭐ GitHub’da Yıldızla',
        supportBtn: '☕ Bana Bir Kahve Ismarla',
        wordfeatherBtn: '📚 wordFeather Almanca Sözlük ↗',
        wfBannerText: 'Vatandaşlığa mı hazırlanıyorsunuz? wordFeather ile Almanca kelime dağarcığınızı geliştirin.',
        wfBannerCta: 'Ücretsiz deneyin ↗',
        lastUpdated: 'Son güncelleme',
        navPrev: '← Önceki',
        navNext: 'Sonraki →',
        navJump: 'Git:',
        navQuestions: 'Sorular',
        navStates: 'Eyaletler',
        privacyLink: 'Gizlilik ve Veri',
        randomBtn: '🎲 Rastgele Soru',
        printBtn: '🖨️ Yazdır / PDF',
        reportBtn: '⚠️ Hata Bildir',
        pwaTitle: 'Ücretsiz uygulama olarak yükleyin — çevrimdışı çalışır, App Store gerekmez',
        pwaIphone: 'iPhone/iPad',
        pwaIphoneSteps: 'Safari → Paylaş ⬆ → Ana Ekrana Ekle',
        pwaAndroid: 'Android',
        pwaAndroidSteps: 'Chrome → ⋮ Menü veya adres çubuğu → Uygulamayı yükle',
        pwaMac: 'macOS',
        pwaMacSteps: "Safari → Dosya menüsü → Dock'a Ekle",
        pwaWindows: 'Windows',
        pwaWindowsSteps: 'Chrome/Edge → Adres çubuğundaki ⊕ simgesi → Yükle',
        pwaClose: 'Kapat',
        pwaToggle: 'Yükleme talimatlarını göster/gizle',
    },
    ru: {
        siteTitle: 'Тест на гражданство Германии',
        home: 'Главная',
        switchTo: 'English',
        back: '← На главную',
        changeLang: '← Сменить язык',
        backToTop: 'Наверх',
        pickerHint: 'Выбор языка',
        questionsHeading: 'Вопросы',
        statesHeading: 'Вопросы по землям',
        tagline: 'Все официальные вопросы Einbürgerungstest с пояснениями на русском',
        sourceOnGithub: 'Открыть на GitHub',
        footerTagline: '🇩🇪 Тест на гражданство Германии — бесплатное пособие',
        footerSubtag: 'Подготовка к тесту Leben in Deutschland',
        bamfCatalog: 'Каталог вопросов BAMF ↗',
        bamfTestCenter: 'Центр сдачи теста BAMF ↗',
        starLabel: '⭐ Отметить на GitHub',
        supportBtn: '☕ Угости меня кофе',
        wordfeatherBtn: '📚 Немецкий словарь на wordFeather ↗',
        wfBannerText: 'Готовитесь к получению гражданства? Изучайте немецкую лексику с wordFeather.',
        wfBannerCta: 'Попробовать бесплатно ↗',
        lastUpdated: 'Обновлено',
        navPrev: '← Назад',
        navNext: 'Далее →',
        navJump: 'Перейти:',
        navQuestions: 'Вопросы',
        navStates: 'Земли',
        privacyLink: 'Конфиденциальность',
        randomBtn: '🎲 Случайный вопрос',
        printBtn: '🖨️ Печать / PDF',
        reportBtn: '⚠️ Сообщить об ошибке',
        pwaTitle: 'Установите как бесплатное приложение — работает офлайн, App Store не нужен',
        pwaIphone: 'iPhone/iPad',
        pwaIphoneSteps: 'Safari → Поделиться ⬆ → На экран «Домой»',
        pwaAndroid: 'Android',
        pwaAndroidSteps: 'Chrome → Меню ⋮ или адресная строка → Установить приложение',
        pwaMac: 'macOS',
        pwaMacSteps: 'Safari → Меню «Файл» → Добавить в Dock',
        pwaWindows: 'Windows',
        pwaWindowsSteps: 'Chrome/Edge → значок ⊕ в адресной строке → Установить',
        pwaClose: 'Закрыть',
        pwaToggle: 'Показать/скрыть инструкции по установке',
    },
};

const GITHUB_URL = 'https://github.com/abdullahbutt/leben-in-deutschland-test';
const PAYPAL_URL = 'https://paypal.me/abdullahbuttde';
const WORDFEATHER_URL = 'https://wordfeather.com/dictionary.html';
const BAMF_CATALOG_URL = 'https://www.bamf.de/SharedDocs/Anlagen/DE/Integration/Einbuergerung/gesamtfragenkatalog-lebenindeutschland.html';
const BAMF_TEST_CENTER_URL = 'https://oet.bamf.de/ords/oetut/f?p=514:1::::::';
let BUILD_DATE = new Date().toISOString().slice(0, 10);
const TODAYS_BUILD_DATE = BUILD_DATE; // the real "today", kept aside since BUILD_DATE gets reused as scratch space below

// Records each page's real last-changed date (not just "today"), so
// buildSitemap() can give every URL an accurate <lastmod> instead of
// stamping every single URL with today's date on every build.
const PAGE_LASTMOD = new Map(); // key: "lang/slug.html" -> date string

// Writes a generated page only if its content (ignoring the "Last updated"
// date) actually changed since the last build. renderFn is called with
// BUILD_DATE temporarily set to the file's *existing* on-disk date first;
// if that reproduces the file byte-for-byte, nothing really changed, so we
// leave the file untouched (no new date, no git diff noise). Only when
// content genuinely differs do we re-render with today's date and write.
// sitemapKey, if given, records this page's resulting date for buildSitemap().
function writeIfChanged(filePath, renderFn, sitemapKey) {
    const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
    const dateMatch = existing && existing.match(/class="foot-meta">[^<]*(\d{4}-\d{2}-\d{2})/);
    const existingDate = dateMatch ? dateMatch[1] : null;

    // Windows checkouts convert LF -> CRLF on disk, but freshly-rendered
    // content always uses plain \n — normalize both before comparing so
    // that alone never looks like a "real" content change.
    const normalize = (s) => s.replace(/\r\n/g, '\n');

    if (existing && existingDate) {
        BUILD_DATE = existingDate;
        const candidate = renderFn();
        BUILD_DATE = TODAYS_BUILD_DATE;
        if (normalize(candidate) === normalize(existing)) {
            if (sitemapKey) PAGE_LASTMOD.set(sitemapKey, existingDate);
            return false; // unchanged — skip write entirely
        }
    } else {
        BUILD_DATE = TODAYS_BUILD_DATE;
    }

    const finalHtml = renderFn();
    fs.writeFileSync(filePath, finalHtml);
    if (sitemapKey) PAGE_LASTMOD.set(sitemapKey, TODAYS_BUILD_DATE);
    return true;
}
const SITE_BASE_URL = 'https://leben.wordfeather.com';
const OG_IMAGE_URL = `${SITE_BASE_URL}/icons/og-image.png`;
const CLOUDFLARE_ANALYTICS_TOKEN = 'd435b2572b82459cb083e37f7c734b75';

// Canonical ordering for navigation (prev/next + jump menu).
// Question sets in numeric order; states alphabetical.
const ORDERED_QUESTIONS = [
    'questions-001-050',
    'questions-051-100',
    'questions-101-150',
    'questions-151-200',
    'questions-201-250',
    'questions-251-300',
];
const ORDERED_STATES = [
    'baden-wuerttemberg',
    'bayern',
    'berlin',
    'brandenburg',
    'bremen',
    'hamburg',
    'hessen',
    'mecklenburg-vorpommern',
    'niedersachsen',
    'nordrhein-westfalen',
    'rheinland-pfalz',
    'saarland',
    'sachsen',
    'sachsen-anhalt',
    'schleswig-holstein',
    'thueringen',
];
const ORDERED_ALL = [...ORDERED_QUESTIONS, ...ORDERED_STATES];

// ---------- Client assets (src/ -> assets/) ----------
// Every page's CSS and JS lives in src/; the build fills the placeholders from the language
// registry and writes assets/<name>. Pages reference assets/<name>?v=<content hash>, so a page
// only changes when an asset it uses changes; the same URLs go into the sw.js precache list.
// Line endings are normalised so hashes are identical on Windows and Linux checkouts.
const SRC_DIR = path.join(ROOT, 'src');
const readSrc = file => fs.readFileSync(path.join(SRC_DIR, file), 'utf8').replace(/\r\n/g, '\n');
// Width/height of the .webp copies of images/*.png (written by tools/make-webp.py).
const IMAGE_SIZES = fs.existsSync(path.join(SRC_DIR, 'image-sizes.json')) ? JSON.parse(readSrc('image-sizes.json')) : {};
const contentHash = text => require('crypto').createHash('sha1').update(text).digest('hex').slice(0, 10);
const ASSET_HASH = {};                                   // 'page.js' -> '41f3974ea5'
const assetUrl = (name, prefix = '../') => `${prefix}assets/${name}?v=${ASSET_HASH[name]}`;
// Assets are minified (esbuild); licence comments (/*! ... */) are kept.
const minifyAsset = (name, text) => require('esbuild').transformSync(text, {
    loader: name.endsWith('.css') ? 'css' : 'js', minify: true, legalComments: 'inline', charset: 'utf8',
}).code;

// Quiz data per language: quiz-data.json holds every language (~1.9 MB); the quiz only needs German plus
// the language it shows, so the build writes quiz-data/<lang>.json and quiz.js loads that one file.
const QUIZ_DATA_URL = {};                                // 'fa' -> 'quiz-data/fa.json?v=<hash>'
function writeQuizLangData() {
    const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'quiz-data.json'), 'utf8'));
    const dir = path.join(ROOT, 'quiz-data');
    fs.mkdirSync(dir, { recursive: true });
    const langs = enabledLangs();
    for (const f of fs.readdirSync(dir)) if (!langs.includes(f.replace(/\.json$/, ''))) fs.unlinkSync(path.join(dir, f));
    const slim = (q, L) => {
        const o = { id: q.id, de: q.de };
        if (L !== 'de' && q[L]) o[L] = q[L];
        if (q.image) {
            // The site shows the smaller .webp copy (tools/make-webp.py); its size lets the quiz reserve the space.
            const webp = q.image.replace(/\.png$/, '.webp'), size = IMAGE_SIZES[path.basename(webp)];
            if (size) { o.image = webp; o.imageSize = size; } else o.image = q.image;
        }
        o.correct = q.correct;
        o.options = q.options.map(opt => (L !== 'de' && opt[L] ? { de: opt.de, [L]: opt[L] } : { de: opt.de }));
        o['exp_' + L] = q['exp_' + L] || q.exp_en;    // quiz.js falls back to English the same way
        if (!o['exp_' + L]) throw new Error(`quiz-data: question ${q.id} has no explanation for ${L}`);
        return o;
    };
    for (const L of langs) {
        const states = Object.fromEntries(Object.entries(all.states).map(([slug, st]) => [slug, {
            slug, name_de: st.name_de, ['name_' + L]: st['name_' + L] || st.name_de, questions: st.questions.map(q => slim(q, L)),
        }]));
        const text = JSON.stringify({ version: all.version, lang: L, general: all.general.map(q => slim(q, L)), states });
        const file = path.join(dir, `${L}.json`);
        if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
        QUIZ_DATA_URL[L] = `quiz-data/${L}.json?v=${contentHash(text)}`;
    }
    console.log(`✓ quiz-data/<lang>.json for ${langs.join(', ')} (${langs.map(L => Math.round(fs.statSync(path.join(dir, L + '.json')).size / 1024) + ' KB').join(', ')})`);
}
const fontLangs = () => buildLangs().filter(c => LANGS[c].font);

// The inline <head> script (theme + dismissed banners before first paint), comments stripped.
let HEAD_SCRIPT = '';

// Inter (Latin + Cyrillic UI font) is served from fonts/ like the language fonts, so no page
// sends visitors' IP addresses to Google. Variable font (weights 100-900), @fontsource-variable/inter 5.3.0, OFL 1.1.
const INTER_SUBSETS = [
    ['cyrillic-ext', 'U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F'],
    ['cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
    ['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'],
    ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
];
const INTER_FACES = '/* Inter, self-hosted */\n' + INTER_SUBSETS.map(([name, range]) => `@font-face {
    font-family: 'Inter';
    src: url('../fonts/inter-${name}-wght-normal.woff2') format('woff2');
    font-weight: 100 900;
    font-style: normal;
    font-display: swap;
    unicode-range: ${range};
}`).join('\n');

function fontFaceCss(c) {
    const f = LANGS[c].font;
    return `@font-face {
    font-family: '${f.family}';
    src: url('../fonts/${f.file}') format('woff2');
    font-weight: ${f.weight || 'normal'};
    font-style: normal;
    font-display: swap;${f.unicodeRange ? `
    unicode-range: ${f.unicodeRange};` : ''}
}`;
}
// Language names in a dropdown menu are shown in their own font (`unit`: px on content pages,
// whose root size is fixed per page; rem in the quiz, as it was before).
function menuFontRule(c, selector, unit) {
    const f = LANGS[c].font;
    const size = unit === 'px' ? `${Math.round(parseFloat(f.menuSize) * 16 * 10) / 10}px` : f.menuSize;
    return `${selector}[lang="${c}"] { font-family: '${f.family}', serif; font-size: ${size}; line-height: 1.2; }`;
}
// Content pages: font, root size and table/intro rules per language.
function langFontCss() {
    return fontLangs().map(c => {
        const f = LANGS[c].font;
        const sel = `html[lang="${c}"]`;
        return `/* ${LANGS[c].name} (${c}) */
${fontFaceCss(c)}
${f.comment.replace(/^ {4}/gm, '')}${sel} { font-size: ${f.rootSize}; }
${sel} body { font-family: '${f.family}', serif; line-height: ${f.lineHeight}; }
${sel} table td, ${sel} table th { font-family: '${f.family}', serif; }
${sel} .state-intro { line-height: 2.1; }
${menuFontRule(c, '.lang-dropdown-menu a', 'px')}`;
    }).join('\n\n');
}

function buildAssets() {
    fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
    const emit = (name, text) => {
        text = minifyAsset(name, text);
        const file = path.join(ROOT, 'assets', name);
        if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
        ASSET_HASH[name] = contentHash(text);
    };
    emit('bootstrap.css', readSrc('bootstrap.css'));     // trimmed copy, see tools/trim-bootstrap.js
    emit('flags.css', readSrc('flags.css'));             // self-hosted flag icons, see tools/trim-flags.js
    const fontFaces = INTER_FACES + '\n/* Language fonts (generated from languages.js) */\n' + fontLangs().map(fontFaceCss).join('\n');
    const core = readSrc('core.js');

    HEAD_SCRIPT = readSrc('head.js').trim().split('\n').filter(l => !/^\s*\/\//.test(l)).map(l => '    ' + l).join('\n');

    emit('core.js', core);
    emit('page.js', core + '\n' + readSrc('page.js')
        .replace('/*__ORDERED_ALL__*/[]', JSON.stringify(ORDERED_ALL))
        .replace('/*__I18N__*/{}', () => JSON.stringify({
            learned: Object.fromEntries(buildLangs().map(c => [c, t('learnedLabel', c)])),
            mark: Object.fromEntries(buildLangs().map(c => [c, t('markLabel', c)])),
            // question heading word of every language ("Question 5", "Frage 5", ...)
            questionWords: ['Question', ...buildLangs().map(c => t('questionWord', c).trim())].filter((w, i, a) => a.indexOf(w) === i),
            // home-page search
            questionWord: Object.fromEntries(buildLangs().map(c => [c, t('questionWord', c)])),
            noResults: Object.fromEntries(buildLangs().map(c => [c, t('noResults', c)])),
            searchField: Object.fromEntries(buildLangs().map(c => [c, LANGS[c].searchField || null])),
        })));
    emit('site.css', readSrc('site.css')
        .replace('/*__LANG_FONTS__*/', () => INTER_FACES + '\n\n/* ---------- Per-language fonts (generated from languages.js) ---------- */\n' + langFontCss()));

    // Quiz: language menu + header name + RTL font per language, from the registry
    const quizLanguages = Object.fromEntries(enabledLangs().map(c => {
        const L = LANGS[c], f = L.font;
        const entry = { name: L.name, flag: L.flag, brand: (UI[c] || UI.en).siteTitle };
        if (L.dir === 'rtl') entry.rtl = true;
        if (f) Object.assign(entry, { font: `'${f.family}'`, size: f.rootSize });
        if (c === 'ur') entry.explClass = 'ur-text';
        return [c, entry];
    }));
    emit('quiz.css', readSrc('quiz.css')
        .replace('/*__FONT_FACES__*/', () => fontFaces)
        .replace('/*__MENU_FONTS__*/', () => '/* Language names in the menu, each in its own font (generated from languages.js) */\n' + fontLangs().map(c => menuFontRule(c, '.ql-drop-menu button', 'rem')).join('\n')));
    emit('quiz.js', readSrc('quiz.js')
        .replace('/*__LANGUAGES__*/{}', () => JSON.stringify(quizLanguages, null, 4))
        .replace('/*__QUIZ_DATA__*/{}', () => JSON.stringify(QUIZ_DATA_URL)));
    for (const page of ['home', 'privacy', '404']) {
        emit(`${page}.css`, readSrc(`${page}.css`).replace('/*__FONT_FACES__*/', () => fontFaces));
        emit(`${page}.js`, readSrc(`${page}.js`));
    }
}

// The four hand-written pages at the root keep their own HTML; the build only refreshes
// the inline head script (between <script data-head> tags) and the ?v= hashes of assets/ URLs.
const STATIC_PAGES = ['index.html', 'quiz.html', 'privacy.html', '404.html'];
function stampStaticPages() {
    for (const file of STATIC_PAGES) {
        const full = path.join(ROOT, file);
        const before = fs.readFileSync(full, 'utf8');
        const after = before
            .replace(/(<script data-head>)[\s\S]*?(<\/script>)/, (m, a, b) => `${a}\n${HEAD_SCRIPT}\n    ${b}`)
            .replace(/assets\/([\w.-]+)\?v=[0-9a-f]*/g, (m, name) => {
                if (!ASSET_HASH[name]) throw new Error(`${file} references assets/${name}, which src/ does not build`);
                return `assets/${name}?v=${ASSET_HASH[name]}`;
            });
        if (after !== before) fs.writeFileSync(full, after);
        console.log(`  ${after !== before ? '✓' : '·'} ${file}${after !== before ? ' (assets/head script stamped)' : ' (unchanged)'}`);
    }
}

// ---------- Navigation pager ----------
function renderNavPager({ lang, slug }) {
    const ui = UI[lang];
    const titles = TITLES[lang];

    const optgroup = (label, items) =>
        `<optgroup label="${escapeHtml(label)}">${
            items.map(s =>
                `<option value="./${s}.html"${s === slug ? ' selected' : ''}>${escapeHtml(titles[s] || s)}</option>`
            ).join('')
        }</optgroup>`;

    const jumpSelect =
        `<div class="pager-jump">
            <select onchange="if(this.value)window.location.href=this.value" aria-label="${escapeHtml(ui.navJump)}">
                <option value="">${escapeHtml(ui.navJump)}</option>
                <option value="../quiz.html?lang=${lang}">🎯 ${t('quizOption', lang)}</option>
                ${optgroup(ui.navQuestions, ORDERED_QUESTIONS)}
                ${optgroup(ui.navStates, ORDERED_STATES)}
            </select>
        </div>`;

    // Index page: jump-only variant + random button
    if (slug === 'index') {
        return `
        <nav class="nav-pager nav-pager--jump-only" aria-label="${(A11Y[lang] || A11Y.en).jump}">
            ${jumpSelect}
            <button type="button" class="pager-btn pager-random">${escapeHtml(ui.randomBtn)}</button>
        </nav>`;
    }

    const idx = ORDERED_ALL.indexOf(slug);
    if (idx === -1) return '';

    const prev = idx > 0 ? ORDERED_ALL[idx - 1] : null;
    const next = idx < ORDERED_ALL.length - 1 ? ORDERED_ALL[idx + 1] : null;

    const prevBtn = prev
        ? `<a class="pager-btn" href="./${prev}.html" rel="prev">${escapeHtml(ui.navPrev)} ${escapeHtml(titles[prev] || prev)}</a>`
        : `<span class="pager-btn disabled">${escapeHtml(ui.navPrev)}</span>`;
    const nextBtn = next
        ? `<a class="pager-btn" href="./${next}.html" rel="next">${escapeHtml(titles[next] || next)} ${escapeHtml(ui.navNext)}</a>`
        : `<span class="pager-btn disabled">${escapeHtml(ui.navNext)}</span>`;

    return `
        <nav class="nav-pager" aria-label="${(A11Y[lang] || A11Y.en).pager}">
            ${prevBtn}
            ${jumpSelect}
            <button type="button" class="pager-btn pager-random">${escapeHtml(ui.randomBtn)}</button>
            ${nextBtn}
        </nav>`;
}

// ---------- SEO helpers ----------

// Per-page meta description optimised for search snippets in all 3 languages.
const META_DESCS = {
    en: {
        'index':               'Free study guide for the German citizenship test (Einbürgerungstest / Leben in Deutschland). All 300+ official questions with English & Urdu translations, correct answers highlighted, and explanations for every question.',
        'questions-001-050':   'Einbürgerungstest questions 1–50 with English translations and explanations. Topics: democracy, fundamental rights, rule of law. Free prep guide.',
        'questions-051-100':   'Einbürgerungstest questions 51–100 with English translations. Topics: German history, Nazi era, East/West Germany. Free prep guide.',
        'questions-101-150':   'Einbürgerungstest questions 101–150 with English translations. Topics: German federal system, Bundesrat, Bundestag. Free prep guide.',
        'questions-151-200':   'Einbürgerungstest questions 151–200 with English translations. Topics: social welfare, health insurance, education. Free prep guide.',
        'questions-201-250':   'Einbürgerungstest questions 201–250 with English translations. Topics: culture, religion, society in Germany. Free prep guide.',
        'questions-251-300':   'Einbürgerungstest questions 251–300 with English translations. Topics: geography, economy, state-specific transition. Free prep guide.',
        'baden-wuerttemberg':  'State-specific Einbürgerungstest questions for Baden-Württemberg (questions 301–310) with English translations. Capital: Stuttgart.',
        'bayern':              'State-specific Einbürgerungstest questions for Bavaria (Bayern, questions 301–310) with English translations. Capital: Munich.',
        'berlin':              'State-specific Einbürgerungstest questions for Berlin (questions 301–310) with English translations. Berlin is Germany’s capital and a city-state.',
        'brandenburg':         'State-specific Einbürgerungstest questions for Brandenburg (questions 301–310) with English translations. Capital: Potsdam.',
        'bremen':              'State-specific Einbürgerungstest questions for Bremen (questions 301–310) with English translations. Germany’s smallest state by population.',
        'hamburg':             'State-specific Einbürgerungstest questions for Hamburg (questions 301–310) with English translations. Germany’s second-largest city.',
        'hessen':              'State-specific Einbürgerungstest questions for Hesse (Hessen, questions 301–310) with English translations. Capital: Wiesbaden.',
        'mecklenburg-vorpommern': 'State-specific Einbürgerungstest questions for Mecklenburg-Vorpommern (questions 301–310) with English translations. Capital: Schwerin.',
        'niedersachsen':       'State-specific Einbürgerungstest questions for Lower Saxony (Niedersachsen, questions 301–310) with English translations. Capital: Hanover.',
        'nordrhein-westfalen': 'State-specific Einbürgerungstest questions for North Rhine-Westphalia (questions 301–310) with English translations. Capital: Düsseldorf.',
        'rheinland-pfalz':     'State-specific Einbürgerungstest questions for Rhineland-Palatinate (questions 301–310) with English translations. Capital: Mainz.',
        'saarland':            'State-specific Einbürgerungstest questions for Saarland (questions 301–310) with English translations. Capital: Saarbrücken.',
        'sachsen':             'State-specific Einbürgerungstest questions for Saxony (Sachsen, questions 301–310) with English translations. Capital: Dresden.',
        'sachsen-anhalt':      'State-specific Einbürgerungstest questions for Saxony-Anhalt (questions 301–310) with English translations. Capital: Magdeburg.',
        'schleswig-holstein':  'State-specific Einbürgerungstest questions for Schleswig-Holstein (questions 301–310) with English translations. Capital: Kiel.',
        'thueringen':          'State-specific Einbürgerungstest questions for Thuringia (Thüringen, questions 301–310) with English translations. Capital: Erfurt.',
    },
    ur: {
        'index':               'جرمن شہریت کے امتحان (Einbürgerungstest / Leben in Deutschland) کے لیے مفت گائیڈ۔ تمام 300 سرکاری سوالات اردو اور انگریزی ترجمے، درست جوابات، اور ہر سوال کی وضاحت کے ساتھ۔',
        'questions-001-050':   'Einbürgerungstest کے سوالات 1–50 اردو ترجمے اور وضاحت کے ساتھ۔ موضوعات: جمہوریت، بنیادی حقوق، قانون کی حکمرانی۔',
        'questions-051-100':   'Einbürgerungstest کے سوالات 51–100 اردو ترجمے کے ساتھ۔ موضوعات: جرمن تاریخ، نازی دور، مشرقی/مغربی جرمنی۔',
        'questions-101-150':   'Einbürgerungstest کے سوالات 101–150 اردو ترجمے کے ساتھ۔ موضوعات: جرمن وفاقی نظام، Bundesrat، Bundestag۔',
        'questions-151-200':   'Einbürgerungstest کے سوالات 151–200 اردو ترجمے کے ساتھ۔ موضوعات: سماجی فلاح، صحت، تعلیم۔',
        'questions-201-250':   'Einbürgerungstest کے سوالات 201–250 اردو ترجمے کے ساتھ۔ موضوعات: ثقافت، مذہب، جرمن معاشرہ۔',
        'questions-251-300':   'Einbürgerungstest کے سوالات 251–300 اردو ترجمے کے ساتھ۔ موضوعات: جغرافیہ، معیشت۔',
        'berlin':              'برلن کے لیے مخصوص Einbürgerungstest سوالات (301–310) اردو ترجمے کے ساتھ۔ دارالحکومت: برلن۔',
        'hessen':              'ہیسن کے لیے مخصوص Einbürgerungstest سوالات (301–310) اردو ترجمے کے ساتھ۔ دارالحکومت: وِسبادن۔',
        'hamburg':             'ہیمبرگ کے لیے مخصوص Einbürgerungstest سوالات (301–310) اردو ترجمے کے ساتھ۔',
        'nordrhein-westfalen': 'نارڈرائن ویسٹ فالن کے لیے مخصوص Einbürgerungstest سوالات (301–310) اردو ترجمے کے ساتھ۔ دارالحکومت: ڈوسلڈورف۔',
    },
    de: {
        'index':               'Kostenloser Lernführer für den Einbürgerungstest / Leben in Deutschland. Alle 300+ offiziellen Fragen mit Übersetzungen auf Englisch und Urdu, Antworten markiert und Erklärungen zu jeder Frage.',
        'questions-001-050':   'Einbürgerungstest Fragen 1–50 mit Erklärungen. Themen: Demokratie, Grundrechte, Rechtsstaat. Kostenlose Prüfungsvorbereitung mit englischer und Urdu-Übersetzung.',
        'questions-051-100':   'Einbürgerungstest Fragen 51–100. Themen: deutsche Geschichte, NS-Zeit, DDR und BRD. Kostenlose Prüfungsvorbereitung mit Übersetzungen.',
        'questions-101-150':   'Einbürgerungstest Fragen 101–150. Themen: Bundesrat, Bundestag, föderales System. Kostenlose Vorbereitung auf den Leben-in-Deutschland-Test.',
        'questions-151-200':   'Einbürgerungstest Fragen 151–200. Themen: Sozialversicherung, Krankenversicherung, Bildungssystem. Kostenlose Prüfungsvorbereitung.',
        'questions-201-250':   'Einbürgerungstest Fragen 201–250. Themen: Kultur, Religion, Gesellschaft in Deutschland. Kostenlose Vorbereitung mit englischer Übersetzung.',
        'questions-251-300':   'Einbürgerungstest Fragen 251–300. Themen: Geographie, Wirtschaft, Staatsbürgerschaftspflichten. Kostenlose Prüfungsvorbereitung.',
        'baden-wuerttemberg':  'Einbürgerungstest Fragen für Baden-Württemberg (Fragen 301–310). Landeshauptstadt Stuttgart. Kostenlose Vorbereitung mit englischer und Urdu-Übersetzung.',
        'bayern':              'Einbürgerungstest Fragen für Bayern (Fragen 301–310). Landeshauptstadt München. Kostenlose Vorbereitung auf den Leben-in-Deutschland-Test.',
        'berlin':              'Einbürgerungstest Fragen für Berlin (Fragen 301–310). Berlin ist Bundeshauptstadt und Stadtstaat zugleich. Kostenlose Prüfungsvorbereitung.',
        'brandenburg':         'Einbürgerungstest Fragen für Brandenburg (Fragen 301–310). Landeshauptstadt Potsdam. Kostenlose Vorbereitung mit Übersetzungen.',
        'bremen':              'Einbürgerungstest Fragen für Bremen (Fragen 301–310). Kleinstes Bundesland nach Einwohnerzahl. Kostenlose Prüfungsvorbereitung.',
        'hamburg':             'Einbürgerungstest Fragen für Hamburg (Fragen 301–310). Größter Hafen Deutschlands, Stadtstaat. Kostenlose Prüfungsvorbereitung.',
        'hessen':              'Einbürgerungstest Fragen für Hessen (Fragen 301–310). Landeshauptstadt Wiesbaden, Finanzmetropole Frankfurt. Kostenlose Prüfungsvorbereitung.',
        'mecklenburg-vorpommern': 'Einbürgerungstest Fragen für Mecklenburg-Vorpommern (Fragen 301–310). Landeshauptstadt Schwerin. Kostenlose Prüfungsvorbereitung.',
        'niedersachsen':       'Einbürgerungstest Fragen für Niedersachsen (Fragen 301–310). Landeshauptstadt Hannover. Zweitgrößtes Bundesland. Kostenlose Prüfungsvorbereitung.',
        'nordrhein-westfalen': 'Einbürgerungstest Fragen für Nordrhein-Westfalen (Fragen 301–310). Bevölkerungsreichstes Bundesland, Landeshauptstadt Düsseldorf. Kostenlose Vorbereitung.',
        'rheinland-pfalz':     'Einbürgerungstest Fragen für Rheinland-Pfalz (Fragen 301–310). Landeshauptstadt Mainz, bekannt für Weinanbau. Kostenlose Prüfungsvorbereitung.',
        'saarland':            'Einbürgerungstest Fragen für das Saarland (Fragen 301–310). Landeshauptstadt Saarbrücken, grenzt an Frankreich und Luxemburg. Kostenlose Vorbereitung.',
        'sachsen':             'Einbürgerungstest Fragen für Sachsen (Fragen 301–310). Landeshauptstadt Dresden. Bekannt für Barockarchitektur. Kostenlose Prüfungsvorbereitung.',
        'sachsen-anhalt':      'Einbürgerungstest Fragen für Sachsen-Anhalt (Fragen 301–310). Landeshauptstadt Magdeburg. Reformationsland Martin Luthers. Kostenlose Vorbereitung.',
        'schleswig-holstein':  'Einbürgerungstest Fragen für Schleswig-Holstein (Fragen 301–310). Landeshauptstadt Kiel, zwischen Nord- und Ostsee. Kostenlose Prüfungsvorbereitung.',
        'thueringen':          'Einbürgerungstest Fragen für Thüringen (Fragen 301–310). Landeshauptstadt Erfurt. Grünes Herz Deutschlands, Heimat von Goethe und Schiller. Kostenlose Vorbereitung.',
    },
};

// State intro paragraphs — shown above the question table on each state page.
// Provides context for visitors and unique text content for SEO.
const STATE_INTROS = {
    'baden-wuerttemberg': {
        en: 'Baden-Württemberg is located in the southwest of Germany, bordering France and Switzerland. Its capital is <strong>Stuttgart</strong>, home to the Landtag (state parliament). The state is known as an industrial powerhouse — headquarters of Mercedes-Benz, Porsche, Bosch, and SAP are all here. The Black Forest (Schwarzwald) and Lake Constance (Bodensee) are among its most famous natural landmarks. The head of government holds the title of <strong>Ministerpräsident/in</strong>.',
        ur: 'باڈن ورٹمبرگ جنوب مغربی جرمنی میں واقع ہے اور فرانس و سوئٹزرلینڈ سے ملتا ہے۔ اس کا دارالحکومت <strong>اسٹوٹگارٹ</strong> ہے جہاں ریاستی پارلیمان (Landtag) موجود ہے۔ یہ ریاست صنعتی اعتبار سے بہت اہم ہے — Mercedes-Benz، Porsche، Bosch اور SAP کے صدر دفاتر یہاں ہیں۔ سیاہ جنگل (Schwarzwald) اور باڈن سی (Bodensee) مشہور قدرتی مقامات ہیں۔ حکومت کا سربراہ <strong>Ministerpräsident/in</strong> کہلاتا ہے۔',
        de: 'Baden-Württemberg liegt im Südwesten Deutschlands und grenzt an Frankreich und die Schweiz. Die Landeshauptstadt ist <strong>Stuttgart</strong>, Sitz des Landtags. Das Land ist bekannt für seine Industrie — hier haben Mercedes-Benz, Porsche, Bosch und SAP ihren Hauptsitz. Der Schwarzwald und der Bodensee gehören zu den bekanntesten Naturlandschaften. Das Staatsoberhaupt trägt den Titel <strong>Ministerpräsident/in</strong>.',
        ar: 'تقع بادن-فورتمبرغ في جنوب غرب ألمانيا، وتحدّها فرنسا وسويسرا. عاصمتها <strong>شتوتغارت</strong>، مقر البرلمان الولائي <strong>Landtag</strong>. تشتهر الولاية بقوتها الصناعية — تتخذ مرسيدس بنز وبورشه وبوش وSAP من مقارها هنا. تُعدّ غابة شوارتسفالد وبحيرة بودنزيه من أبرز معالمها الطبيعية. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Baden-Württemberg, Almanya’nın güneybatısında Fransa ve İsviçre ile sınır komşusudur. Eyaletin başkenti, <strong>Landtag</strong>’ın bulunduğu <strong>Stuttgart</strong>’tır. Eyalet, Mercedes-Benz, Porsche, Bosch ve SAP’ın genel merkezleriyle sanayi gücüyle tanınır. Schwarzwald (Kara Orman) ve Bodensee (Konstanz Gölü) en ünlü doğal güzellikleri arasındadır. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Баден-Вюртемберг расположен на юго-западе Германии и граничит с Францией и Швейцарией. Столица земли — <strong>Штутгарт</strong>, где заседает <strong>Landtag</strong>. Земля известна штаб-квартирами Mercedes-Benz, Porsche, Bosch и SAP. Шварцвальд и Боденское озеро — главные природные достопримечательности. Глава правительства носит титул <strong>Ministerpräsident/in</strong>.',
    },
    'bayern': {
        en: 'Bavaria (Bayern) is the largest German state by area, located in the southeast and bordering Austria and the Czech Republic. The capital is <strong>Munich (München)</strong>, home to the Bayerischer Landtag. Bavaria is known for the Alps, Oktoberfest, BMW, and a strong tradition of arts and culture. The head of government is the <strong>Ministerpräsident/in</strong>. Bavaria has its own strong regional identity and the Bavarian dialect is widely spoken.',
        ur: 'باویریا (Bayern) رقبے کے لحاظ سے جرمنی کی سب سے بڑی ریاست ہے، جنوب مشرق میں واقع ہے اور آسٹریا و چیک ریپبلک سے ملتی ہے۔ دارالحکومت <strong>میونخ (München)</strong> ہے جہاں Bayerischer Landtag قائم ہے۔ باویریا آلپس پہاڑوں، Oktoberfest، BMW اور فنون و ثقافت کے لیے مشہور ہے۔ سربراہ حکومت کا عہدہ <strong>Ministerpräsident/in</strong> ہے۔ باویریا کی اپنی مضبوط علاقائی شناخت اور زبان (Bavarian) ہے۔',
        de: 'Bayern ist das flächenmäßig größte Bundesland Deutschlands im Südosten, das an Österreich und Tschechien grenzt. Die Landeshauptstadt ist <strong>München</strong>, Sitz des Bayerischen Landtags. Bayern ist bekannt für die Alpen, das Oktoberfest, BMW und eine starke Kulturlandschaft. Das Staatsoberhaupt ist der <strong>Ministerpräsident/in</strong>. Bayern pflegt eine ausgeprägte regionale Identität.',
        ar: 'بافاريا (Bayern) هي أكبر ولاية ألمانية من حيث المساحة، تقع في الجنوب الشرقي وتحدّها النمسا والجمهورية التشيكية. عاصمتها <strong>ميونيخ (München)</strong>، مقر البرلمان البافاري <strong>Bayerischer Landtag</strong>. تشتهر بجبال الألب ومهرجان أكتوبرفيست وشركة BMW وتراثها الثقافي الغني. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>، وتتمتع بافاريا بهوية إقليمية قوية.',
        tr: 'Bavyera (Bayern), Almanya’nın en büyük eyaletidir; güneydoğuda Avusturya ve Çek Cumhuriyeti ile sınır komşusudur. Başkenti, <strong>Bayerischer Landtag</strong>’ın bulunduğu <strong>Münih (München)</strong>’tir. Alpler, Oktoberfest, BMW ve zengin kültürel mirası ile ünlüdür. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir. Bavyera’nın güçlü bir bölgesel kimliği ve Bavyera lehçesi vardır.',
        ru: 'Бавария (Bayern) — крупнейшая земля Германии, расположена на юго-востоке и граничит с Австрией и Чехией. Столица — <strong>Мюнхен (München)</strong>, где заседает <strong>Bayerischer Landtag</strong>. Земля знаменита Альпами, Октоберфестом и компанией BMW. Глава правительства носит титул <strong>Ministerpräsident/in</strong>.',
    },
    'berlin': {
        en: 'Berlin is Germany’s <strong>capital city</strong> and simultaneously a federal state (city-state). Its parliament is called the <strong>Abgeordnetenhaus</strong> and the head of government is the <strong>Regierender Bürgermeister/in</strong>. Berlin was divided by the Berlin Wall from 1961 until 1989. After reunification in 1990 it became the capital of reunified Germany. It is home to the Bundestag, Brandenburg Gate, and numerous world-class museums and cultural institutions.',
        ur: 'برلن جرمنی کا <strong>دارالحکومت</strong> اور بیک وقت ایک وفاقی ریاست (شہری ریاست) بھی ہے۔ اس کی پارلیمان <strong>Abgeordnetenhaus</strong> کہلاتی ہے اور حکومت کا سربراہ <strong>Regierender Bürgermeister/in</strong> ہوتا ہے۔ برلن 1961 سے 1989 تک دیوارِ برلن سے تقسیم رہا۔ 1990 میں جرمنی کے اتحاد کے بعد یہ متحدہ جرمنی کا دارالحکومت بنا۔ یہاں Bundestag، برانڈنبرگ گیٹ اور عالمی سطح کے عجائب گھر موجود ہیں۔',
        de: 'Berlin ist gleichzeitig <strong>Bundeshauptstadt</strong> und Bundesland (Stadtstaat). Das Landesparlament heißt <strong>Abgeordnetenhaus</strong>, das Staatsoberhaupt ist der/die <strong>Regierende Bürgermeister/in</strong>. Von 1961 bis 1989 war Berlin durch die Berliner Mauer geteilt. Nach der Wiedervereinigung 1990 wurde es wieder Hauptstadt Gesamtdeutschlands. Hier befinden sich der Bundestag, das Brandenburger Tor und viele weltbekannte Museen.',
        ar: 'برلين هي <strong>عاصمة ألمانيا</strong> وفي الوقت ذاته ولاية فيدرالية (مدينة-ولاية). برلمانها يُسمى <strong>Abgeordnetenhaus</strong> ورئيس حكومتها يحمل لقب <strong>Regierender Bürgermeister/in</strong>. قُسِّمت برلين بجدار برلين من عام 1961 حتى 1989. وبعد إعادة توحيد ألمانيا عام 1990 أصبحت عاصمة ألمانيا الموحدة. تضمّ البوندستاغ وبوابة براندنبورغ ومتاحف عالمية المستوى.',
        tr: 'Berlin, Almanya’nın <strong>başkenti</strong> ve aynı zamanda bir federal eyalettir (şehir-eyalet). Eyalet parlamentosu <strong>Abgeordnetenhaus</strong> adını taşır; hükümet başkanının unvanı <strong>Regierender Bürgermeister/in</strong>’dir. Berlin, 1961’den 1989’a kadar Berlin Duvarı ile bölünmüştü. 1990’daki yeniden birleşmenin ardından birleşik Almanya’nın başkenti oldu. Bundestag, Brandenburg Kapısı ve dünya çapında müzeler burada yer almaktadır.',
        ru: 'Берлин — <strong>столица Германии</strong> и одновременно самостоятельная земля (город-земля). Парламент называется <strong>Abgeordnetenhaus</strong>; глава правительства — <strong>Regierender Bürgermeister/in</strong>. Город был разделён Берлинской стеной с 1961 по 1989 год. После объединения 1990 года стал единой столицей. Здесь находятся Рейхстаг, Бранденбургские ворота и всемирно известные музеи.',
    },
    'brandenburg': {
        en: 'Brandenburg surrounds the city-state of Berlin and is located in northeastern Germany. Its capital is <strong>Potsdam</strong>, famous for the Sanssouci Palace (UNESCO World Heritage Site) and the <strong>Landtag</strong>. The state is characterised by vast forests, more than 3,000 lakes, and the Spreewald biosphere reserve. The head of government holds the title of <strong>Ministerpräsident/in</strong>. Brandenburg was part of East Germany (GDR) before reunification in 1990.',
        ur: 'برانڈنبرگ شہری ریاست برلن کو چاروں طرف سے گھیرے ہوئے ہے اور شمال مشرقی جرمنی میں واقع ہے۔ اس کا دارالحکومت <strong>پوٹسڈام</strong> ہے جو Sanssouci محل (یونیسکو عالمی ورثہ) اور <strong>Landtag</strong> کے لیے مشہور ہے۔ یہ ریاست وسیع جنگلات، 3000 سے زیادہ جھیلوں اور Spreewald کے لیے جانی جاتی ہے۔ حکومت کا سربراہ <strong>Ministerpräsident/in</strong> ہے۔ برانڈنبرگ 1990 کے اتحاد سے پہلے مشرقی جرمنی (GDR) کا حصہ تھا۔',
        de: 'Brandenburg umschließt den Stadtstaat Berlin und liegt in Nordostdeutschland. Die Landeshauptstadt ist <strong>Potsdam</strong>, bekannt für Schloss Sanssouci (UNESCO-Welterbe) und den <strong>Landtag</strong>. Das Land zeichnet sich durch weite Wälder, über 3.000 Seen und den Spreewald aus. Das Staatsoberhaupt trägt den Titel <strong>Ministerpräsident/in</strong>. Brandenburg gehörte vor der Wiedervereinigung 1990 zur DDR.',
        ar: 'تحيط براندنبورغ بمدينة-ولاية برلين، وتقع في شمال شرق ألمانيا. عاصمتها <strong>بوتسدام</strong> المشهورة بقصر سانسوسي (التراث العالمي لليونسكو) ومقر <strong>Landtag</strong>. تتميز بغاباتها الشاسعة وأكثر من 3000 بحيرة ومحمية سبريفالد الطبيعية. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>. كانت براندنبورغ جزءاً من ألمانيا الشرقية (GDR) قبل توحيد 1990.',
        tr: 'Brandenburg, Berlin şehir-eyaletini çevreler ve Almanya’nın kuzeydoğusunda yer alır. Başkenti, Sanssouci Sarayı (UNESCO Dünya Mirası) ve <strong>Landtag</strong>’ıyla ünlü <strong>Potsdam</strong>’dır. Eyalet; geniş ormanları, 3.000’den fazla gölü ve Spreewald biyosfer rezerviyle karakteristiktir. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir. Brandenburg, 1990’daki yeniden birleşmeden önce Doğu Almanya’nın (DDR) bir parçasıydı.',
        ru: 'Бранденбург окружает Берлин и расположен на северо-востоке Германии. Столица — <strong>Потсдам</strong>, известный дворцом Сан-Суси (объект ЮНЕСКО) и <strong>Landtag</strong>. Земля отличается обширными лесами и тысячами озёр. Бранденбург входил в состав ГДР и воссоединился с ФРГ в 1990 году. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'bremen': {
        en: 'Bremen is Germany’s <strong>smallest state by population</strong> and consists of two cities: Bremen and Bremerhaven. It is a city-state and one of the oldest trading cities in Germany. Its parliament is called the <strong>Bremische Bürgerschaft</strong> and the head of government is the <strong>Bürgermeister/in (Senatspräsident/in)</strong>. The port of Bremen and Bremerhaven handles a significant share of German foreign trade. The Bremen Town Musicians statue is one of Germany’s most photographed sculptures.',
        ur: 'بریمن آبادی کے لحاظ سے جرمنی کی <strong>سب سے چھوٹی ریاست</strong> ہے اور دو شہروں پر مشتمل ہے: بریمن اور بریمرہافن۔ یہ ایک شہری ریاست اور جرمنی کے قدیم ترین تجارتی شہروں میں سے ایک ہے۔ اس کی پارلیمان <strong>Bremische Bürgerschaft</strong> کہلاتی ہے اور حکومت کا سربراہ <strong>Bürgermeister/in (Senatspräsident/in)</strong> ہوتا ہے۔ بریمن بندرگاہ جرمن تجارت میں اہم کردار ادا کرتی ہے۔',
        de: 'Bremen ist Deutschlands <strong>kleinstes Bundesland nach Einwohnerzahl</strong> und besteht aus zwei Städten: Bremen und Bremerhaven. Als Stadtstaat ist es eine der ältesten Handelsstädte Deutschlands. Das Landesparlament heißt <strong>Bremische Bürgerschaft</strong>, das Staatsoberhaupt ist der/die <strong>Bürgermeister/in (Senatspräsident/in)</strong>. Die Häfen Bremen und Bremerhaven wickeln bedeutende Teile des deutschen Außenhandels ab.',
        ar: 'بريمن هي <strong>أصغر ولاية ألمانية من حيث السكان</strong> وتتألف من مدينتين: بريمن وبريمرهافن. وهي مدينة-ولاية وإحدى أعرق مدن التجارة في ألمانيا. برلمانها يُسمى <strong>Bremische Bürgerschaft</strong> ورئيس حكومتها <strong>Bürgermeister/in (Senatspräsident/in)</strong>. تضطلع موانئها بدور مهم في التجارة الخارجية الألمانية.',
        tr: 'Bremen, Almanya’nın en küçük eyaletidir ve iki şehirden oluşur: Bremen ve Bremerhaven. Eyalet parlamentosu <strong>Bremische Bürgerschaft</strong> adını taşır; hükümet başkanının unvanı <strong>Bürgermeister/in (Senatspräsident/in)</strong>’dir. Bremen, tarihi Bremer Roland heykeli ve UNESCO Dünya Mirası listesindeki pazar alanıyla ünlüdür. Almanya’nın önemli bir ticaret ve liman kentidir.',
        ru: 'Бремен — наименьшая земля Германии по населению, состоит из двух городов: Бремена и Бремерхафена. Парламент называется <strong>Bremische Bürgerschaft</strong>; глава правительства — <strong>Bürgermeister/in (Senatspräsident/in)</strong>. Бремен известен историческим памятником Роланда и рыночной площадью — объектом ЮНЕСКО. Это один из старейших торговых городов Германии.',
    },
    'hamburg': {
        en: 'Hamburg is Germany’s <strong>second-largest city</strong> and a city-state. It is home to Germany’s largest port and is one of the most important trading hubs in Europe. Its parliament is called the <strong>Bürgerschaft</strong> and the head of government is the <strong>Erster Bürgermeister/in (Senatspräsident/in)</strong>. Hamburg has a rich maritime history and is known for the Speicherstadt warehouse district (UNESCO World Heritage Site), the Elbphilharmonie concert hall, and the Reeperbahn entertainment quarter.',
        ur: 'ہیمبرگ جرمنی کا <strong>دوسرا سب سے بڑا شہر</strong> اور ایک شہری ریاست ہے۔ یہ جرمنی کی سب سے بڑی بندرگاہ کا گھر ہے اور یورپ کے اہم ترین تجارتی مراکز میں سے ایک ہے۔ اس کی پارلیمان <strong>Bürgerschaft</strong> ہے اور حکومت کا سربراہ <strong>Erster Bürgermeister/in (Senatspräsident/in)</strong> ہے۔ Speicherstadt (یونیسکو ورثہ)، Elbphilharmonie اور Reeperbahn مشہور مقامات ہیں۔',
        de: 'Hamburg ist Deutschlands <strong>zweitgrößte Stadt</strong> und ein Stadtstaat. Es beherbergt den größten deutschen Hafen und ist eines der wichtigsten Handelszentren Europas. Das Landesparlament heißt <strong>Bürgerschaft</strong>, das Staatsoberhaupt ist der/die <strong>Erste Bürgermeister/in (Senatspräsident/in)</strong>. Die Speicherstadt (UNESCO-Welterbe), die Elbphilharmonie und die Reeperbahn sind bekannte Wahrzeichen.',
        ar: 'هامبورغ هي <strong>ثاني أكبر مدينة في ألمانيا</strong> ومدينة-ولاية. تضمّ أكبر ميناء ألماني وتُعدّ من أهم المراكز التجارية في أوروبا. برلمانها يُسمى <strong>Bürgerschaft</strong> ورئيس حكومتها <strong>Erster Bürgermeister/in (Senatspräsident/in)</strong>. تشتهر بمنطقة Speicherstadt (التراث العالمي لليونسكو) وقاعة Elbphilharmonie الموسيقية.',
        tr: 'Hamburg, Almanya’nın ikinci büyük şehri ve bir şehir-eyaletidir. Eyalet parlamentosu <strong>Bürgerschaft</strong> adını taşır; hükümet başkanının unvanı <strong>Erster Bürgermeister/in (Senatspräsident/in)</strong>’dir. Hamburg Limanı, Almanya’nın en büyük limanıdır. Speicherstadt (Depo Şehri) UNESCO Dünya Mirası’nda yer almaktadır. Şehir, müzik ve kültür alanında da öne çıkmaktadır.',
        ru: 'Гамбург — второй по величине город Германии и самостоятельная земля (город-земля). Парламент называется <strong>Bürgerschaft</strong>; глава правительства — <strong>Erster Bürgermeister/in (Senatspräsident/in)</strong>. Гамбургский порт — крупнейший в Германии. Исторический квартал Шпайхерштадт внесён в список ЮНЕСКО.',
    },
    'hessen': {
        en: 'Hesse (Hessen) is located in central Germany. Its capital is <strong>Wiesbaden</strong>, seat of the <strong>Landtag</strong>, while Frankfurt am Main — though not the capital — is Germany’s financial centre and home to the European Central Bank (ECB) and Frankfurt Stock Exchange (Deutsche Börse). The head of government holds the title of <strong>Ministerpräsident/in</strong>. Hesse is one of Germany’s most economically important states and Frankfurt Airport is a major European hub.',
        ur: 'ہیسن وسطی جرمنی میں واقع ہے۔ اس کا دارالحکومت <strong>وِسبادن</strong> ہے جہاں <strong>Landtag</strong> قائم ہے، جبکہ فرینکفرٹ — جو دارالحکومت نہیں — جرمنی کا مالیاتی مرکز اور یورپی مرکزی بینک (ECB) اور Frankfurt Stock Exchange کا گھر ہے۔ سربراہ حکومت کا عہدہ <strong>Ministerpräsident/in</strong> ہے۔ ہیسن جرمنی کی اقتصادی اعتبار سے اہم ترین ریاستوں میں سے ایک ہے۔',
        de: 'Hessen liegt in Mitteldeutschland. Die Landeshauptstadt ist <strong>Wiesbaden</strong>, Sitz des <strong>Landtags</strong>. Frankfurt am Main — obwohl nicht Landeshauptstadt — ist Deutschlands Finanzzentrum und Sitz der Europäischen Zentralbank (EZB) und der Deutschen Börse. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>. Der Flughafen Frankfurt ist einer der wichtigsten Drehkreuze Europas.',
        ar: 'تقع هيسن في وسط ألمانيا. عاصمتها <strong>فيسبادن</strong>، مقر <strong>Landtag</strong>. أما فرانكفورت أم ماين — رغم أنها ليست العاصمة — فهي المركز المالي لألمانيا ومقر البنك المركزي الأوروبي (ECB) وبورصة فرانكفورت. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>. مطار فرانكفورت من أهم المحاور الجوية الأوروبية.',
        tr: 'Hessen, Almanya’nın merkezinde yer alır. Eyaletin başkenti <strong>Wiesbaden</strong>’dır; <strong>Landtag</strong> burada toplanır. Almanya’nın finans merkezi olan Frankfurt am Main (Rhein-Main bölgesi), Hessen’de yer alır; Avrupa Merkez Bankası da burada bulunmaktadır. Frankfurt Havalimanı, Avrupa’nın en önemli havalimanlarından biridir. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Гессен расположен в центре Германии. Столица земли — <strong>Висбаден</strong>, где заседает <strong>Landtag</strong>. Финансовый центр Германии — Франкфурт-на-Майне — также находится в Гессене, как и штаб-квартира Европейского центрального банка. Аэропорт Франкфурта — один из важнейших транспортных узлов Европы. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'mecklenburg-vorpommern': {
        en: 'Mecklenburg-Vorpommern is located in northeastern Germany along the Baltic Sea coast. Its capital is <strong>Schwerin</strong>, home to the <strong>Landtag</strong> and the beautiful Schwerin Palace. The state is characterised by its long coastline, thousands of lakes, and the islands of Rügen and Usedom — popular holiday destinations. The head of government holds the title of <strong>Ministerpräsident/in</strong>. Tourism and agriculture are among the key economic sectors.',
        ur: 'میکلنبرگ-فورپومرن شمال مشرقی جرمنی میں بالٹک سمندر کے ساحل پر واقع ہے۔ اس کا دارالحکومت <strong>شوَرین</strong> ہے جہاں <strong>Landtag</strong> اور خوبصورت Schwerin محل ہے۔ یہ ریاست لمبے ساحل، ہزاروں جھیلوں اور جزائر Rügen و Usedom کی وجہ سے مشہور ہے۔ حکومت کا سربراہ <strong>Ministerpräsident/in</strong> ہے۔ سیاحت اور زراعت اہم اقتصادی شعبے ہیں۔',
        de: 'Mecklenburg-Vorpommern liegt im Nordosten Deutschlands an der Ostseeküste. Die Landeshauptstadt ist <strong>Schwerin</strong>, Sitz des <strong>Landtags</strong> und des prächtigen Schweriner Schlosses. Das Land ist bekannt für seine lange Küstenlinie, tausende Seen und die Inseln Rügen und Usedom. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>. Tourismus und Landwirtschaft sind wichtige Wirtschaftszweige.',
        ar: 'تقع مكلنبورغ-فوربومرن في شمال شرق ألمانيا على ساحل بحر البلطيق. عاصمتها <strong>شفيرين</strong>، مقر <strong>Landtag</strong> وقصر شفيرين الجميل. تتميز بساحلها الطويل وآلاف البحيرات وجزيرتي روغن وأوزيدوم. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>. تُعدّ السياحة والزراعة من أهم قطاعاتها الاقتصادية.',
        tr: 'Mecklenburg-Vorpommern, Almanya’nın kuzeydoğusunda Baltık Denizi kıyısında yer alır. Başkenti <strong>Schwerin</strong>’dir. Rügen ve Usedom gibi adalar, binlerce göl ve balıkçı köyleriyle turizm açısından önemlidir. 1990’daki yeniden birleşmeden önce Doğu Almanya’ya aitti. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Мекленбург-Передняя Померания расположен на севере Германии, на берегу Балтийского моря. Столица — <strong>Шверин (Schwerin)</strong>. Земля известна островами Рюген и Узедом, тысячами озёр и рыбацкими деревнями. До 1990 года входила в состав ГДР. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'niedersachsen': {
        en: 'Lower Saxony (Niedersachsen) is Germany’s <strong>second-largest state by area</strong>, located in northwestern Germany. Its capital is <strong>Hanover (Hannover)</strong>, seat of the <strong>Landtag</strong>. Volkswagen is headquartered in Wolfsburg, making the automotive industry central to the state’s economy. Lower Saxony also has important agricultural land and North Sea coastline. The head of government is the <strong>Ministerpräsident/in</strong>. The Hanover Messe is the world’s largest industrial trade fair.',
        ur: 'نیڈرزاخسن رقبے کے لحاظ سے جرمنی کی <strong>دوسری سب سے بڑی ریاست</strong> ہے اور شمال مغربی جرمنی میں واقع ہے۔ اس کا دارالحکومت <strong>ہینووَر (Hannover)</strong> ہے جہاں <strong>Landtag</strong> قائم ہے۔ Volkswagen کا صدر دفتر ولفسبرگ میں ہے جو آٹوموبائل صنعت کو مرکزی حیثیت دیتا ہے۔ ریاست کا شمالی سمندری ساحل اور زرعی اراضی بھی اہم ہیں۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Niedersachsen ist das <strong>flächenmäßig zweitgrößte Bundesland</strong> Deutschlands im Nordwesten. Die Landeshauptstadt ist <strong>Hannover</strong>, Sitz des <strong>Landtags</strong>. Volkswagen hat seinen Hauptsitz in Wolfsburg, was die Automobilindustrie zu einem zentralen Wirtschaftszweig macht. Das Land hat zudem bedeutende Landwirtschaftsflächen und Nordseeküste. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'سكسونيا السفلى (Niedersachsen) هي <strong>ثاني أكبر ولاية ألمانية من حيث المساحة</strong>، تقع في شمال غرب ألمانيا. عاصمتها <strong>هانوفر (Hannover)</strong>، مقر <strong>Landtag</strong>. يتخذ فولكسفاغن من مقرّه في فولفسبورغ، مما يجعل صناعة السيارات محوراً اقتصادياً أساسياً. تمتلك الولاية أراضي زراعية واسعة وساحلاً على بحر الشمال. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Aşağı Saksonya (Niedersachsen), yüzölçümü bakımından Almanya’nın ikinci büyük eyaletidir. Başkenti <strong>Hannover</strong>’dir. Volkswagen’in merkezi Wolfsburg bu eyalettedir; Hannover’de uluslararası fuar merkezi bulunmaktadır. Lüneburg Heide ve Harz Dağları gibi doğal güzellikler meşhurdur. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Нижняя Саксония (Niedersachsen) — вторая по площади земля Германии. Столица — <strong>Ганновер (Hannover)</strong>. В Вольфсбурге находится штаб-квартира Volkswagen, а в Ганновере — крупнейший международный выставочный центр. Природные ландшафты Люнебургской пустоши и гор Гарц привлекают туристов. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'nordrhein-westfalen': {
        en: 'North Rhine-Westphalia (Nordrhein-Westfalen) is Germany’s <strong>most populous state</strong> with about 18 million inhabitants. Its capital is <strong>Düsseldorf</strong>, home to the <strong>Landtag</strong>. The Rhine-Ruhr metropolitan area is one of the largest urban agglomerations in Europe. Cologne (Köln), Bonn (former West German capital), Dortmund, and Essen are among its major cities. The head of government is the <strong>Ministerpräsident/in</strong>. The state has transitioned from heavy industry to a diverse, modern economy.',
        ur: 'نارڈرائن ویسٹ فالن جرمنی کی <strong>سب سے زیادہ آبادی والی ریاست</strong> ہے جس میں تقریباً 18 ملین افراد رہتے ہیں۔ اس کا دارالحکومت <strong>ڈوسلڈورف</strong> ہے جہاں <strong>Landtag</strong> ہے۔ Rhine-Ruhr میگاسٹی یورپ کی بڑی شہری مجموعات میں سے ایک ہے۔ کولون، بون (سابق مغربی جرمن دارالحکومت)، ڈورٹمنڈ اور ایسن بڑے شہر ہیں۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Nordrhein-Westfalen ist Deutschlands <strong>bevölkerungsreichstes Bundesland</strong> mit rund 18 Millionen Einwohnern. Die Landeshauptstadt ist <strong>Düsseldorf</strong>, Sitz des <strong>Landtags</strong>. Die Metropolregion Rhein-Ruhr ist eine der größten städtischen Ballungsräume Europas. Köln, Bonn (ehemalige Hauptstadt der BRD), Dortmund und Essen sind bedeutende Städte. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'شمال الراين-وستفاليا هي <strong>أكثر الولايات الألمانية سكاناً</strong> بحوالي 18 مليون نسمة. عاصمتها <strong>دوسلدورف</strong>، مقر <strong>Landtag</strong>. تُعدّ منطقة الراين-رور الحضرية من أكبر التجمعات العمرانية في أوروبا. كولونيا وبون (العاصمة الغربية السابقة) ودورتموند وإيسن من مدنها البارزة. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Kuzey Ren-Vestfalya, yaklaşık 18 milyon nüfusuyla Almanya’nın en kalabalık eyaletidir. Başkenti <strong>Düsseldorf</strong>’tur. Köln, Dortmund, Essen ve Bonn gibi önemli şehirlere ev sahipliği yapar. Ren-Ruhr bölgesi, Avrupa’nın en büyük kentsel alanlarından biridir. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Северный Рейн-Вестфалия — наиболее населённая земля Германии (~18 млн человек). Столица — <strong>Дюссельдорф (Düsseldorf)</strong>. В земле находятся Кёльн, Дортмунд, Эссен и Бонн. Рейнско-Рурский регион — один из крупнейших городских агломератов Европы. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'rheinland-pfalz': {
        en: 'Rhineland-Palatinate (Rheinland-Pfalz) is located in southwestern Germany. Its capital is <strong>Mainz</strong>, home to the <strong>Landtag</strong> and the famous Gutenberg Museum (Johannes Gutenberg invented movable-type printing here). The Rhine, Moselle, and Nahe rivers run through the state, creating renowned wine-growing regions — Rheinland-Pfalz produces more wine than any other German state. The head of government is the <strong>Ministerpräsident/in</strong>.',
        ur: 'رائن لینڈ-فالز جنوب مغربی جرمنی میں واقع ہے۔ اس کا دارالحکومت <strong>مائنز</strong> ہے جہاں <strong>Landtag</strong> اور مشہور گوٹنبرگ میوزیم ہے (یوہانس گوٹنبرگ نے یہیں حرکی طباعت ایجاد کی)۔ رائن، موزیل اور ناہے دریا اس ریاست سے گزرتے ہیں اور مشہور انگور کے باغات تشکیل دیتے ہیں — رائن لینڈ-فالز کسی بھی دوسری جرمن ریاست سے زیادہ شراب پیدا کرتی ہے۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Rheinland-Pfalz liegt im Südwesten Deutschlands. Die Landeshauptstadt ist <strong>Mainz</strong>, Sitz des <strong>Landtags</strong> und des berühmten Gutenberg-Museums (Johannes Gutenberg erfand hier den Buchdruck). Rhein, Mosel und Nahe prägen die Landschaft und schaffen renommierte Weinbaugebiete — kein anderes Bundesland produziert mehr Wein. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'تقع راينلاند-بفالتس في جنوب غرب ألمانيا. عاصمتها <strong>ماينتس</strong>، مقر <strong>Landtag</strong> ومتحف غوتنبرغ (اخترع يوهانس غوتنبرغ هنا الطباعة بالحروف المتحركة). تشقّها أنهار الراين والموزيل والناهي، مما أفرز مناطق عنب مشهورة — لا تُنتج أي ولاية ألمانية أخرى نبيذاً أكثر منها. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Rheinland-Pfalz, Almanya’nın en önemli şarap üretim eyaletidir; Ren ve Mosel nehirleri burada akar. Başkenti <strong>Mainz</strong>’dir. Matbaa makinesinin mucidi Johannes Gutenberg, Mainz’de dünyaya gelmiştir. UNESCO Dünya Mirası listesindeki Ren Vadisi manzarası meşhurdur. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Рейнланд-Пфальц — главный винодельческий регион Германии; по нему протекают Рейн и Мозель. Столица — <strong>Майнц (Mainz)</strong>. В Майнце родился Иоганн Гутенберг — изобретатель книгопечатания. Долина Рейна внесена в список ЮНЕСКО. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'saarland': {
        en: 'Saarland is Germany’s <strong>smallest non-city-state</strong>, located in the far southwest and bordering both France and Luxembourg. Its capital is <strong>Saarbrücken</strong>, home to the <strong>Landtag</strong>. The state has a strong French cultural influence due to its border location and was under French administration after World War II before joining West Germany in 1957. Its economy has shifted from coal and steel to modern industries. The head of government is the <strong>Ministerpräsident/in</strong>.',
        ur: 'زارلینڈ جرمنی کی <strong>سب سے چھوٹی غیر شہری ریاست</strong> ہے جو انتہائی جنوب مغرب میں واقع ہے اور فرانس و لکسمبرگ دونوں سے ملتی ہے۔ اس کا دارالحکومت <strong>زاربروکن</strong> ہے جہاں <strong>Landtag</strong> ہے۔ سرحدی مقام کی وجہ سے اس پر فرانسیسی ثقافت کا گہرا اثر ہے۔ یہ دوسری جنگ عظیم کے بعد فرانسیسی انتظام میں رہا اور 1957 میں مغربی جرمنی میں شامل ہوا۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Das Saarland ist Deutschlands <strong>kleinstes Flächenland</strong> im äußersten Südwesten und grenzt an Frankreich und Luxemburg. Die Landeshauptstadt ist <strong>Saarbrücken</strong>, Sitz des <strong>Landtags</strong>. Die Grenznähe zu Frankreich prägt die Kultur stark. Nach dem Zweiten Weltkrieg stand das Saarland unter französischer Verwaltung und trat 1957 der Bundesrepublik bei. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'زارلاند هي <strong>أصغر الولايات الألمانية غير-المدينية</strong>، تقع في أقصى الجنوب الغربي وتحدّها فرنسا ولوكسمبورغ. عاصمتها <strong>زاربروكن</strong>، مقر <strong>Landtag</strong>. يُلاحَظ التأثير الثقافي الفرنسي بوضوح بسبب قربها من الحدود. خضعت بعد الحرب العالمية الثانية للإدارة الفرنسية وانضمت إلى ألمانيا الغربية عام 1957. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Saarland, Almanya’nın en küçük yüzölçümlü şehir olmayan eyaletidir; Fransa ve Lüksemburg ile sınır komşusudur. Başkenti <strong>Saarbrücken</strong>’dır. 1957’de Almanya’ya katılan Saarland, Fransız kültüründen güçlü biçimde etkilenmiştir. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Саар — наименьшая по площади нестоличная земля Германии, граничит с Францией и Люксембургом. Столица — <strong>Саарбрюккен (Saarbrücken)</strong>. В 1957 году Саар вошёл в состав ФРГ и испытал сильное влияние французской культуры. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'sachsen': {
        en: 'Saxony (Sachsen) is located in eastern Germany, bordering Poland and the Czech Republic. Its capital is <strong>Dresden</strong>, home to the <strong>Landtag</strong> and renowned for its Baroque architecture and world-class art collections (Zwinger, Semperoper). Leipzig is another major city, famous as the home of Bach and the site of the 1989 Monday demonstrations that helped bring down the Berlin Wall. The head of government is the <strong>Ministerpräsident/in</strong>.',
        ur: 'زاخسن مشرقی جرمنی میں واقع ہے اور پولینڈ و چیک ریپبلک سے ملتا ہے۔ اس کا دارالحکومت <strong>ڈریزڈن</strong> ہے جہاں <strong>Landtag</strong> اور بارک فن تعمیر و آرٹ کے عالمی مجموعے (Zwinger، Semperoper) موجود ہیں۔ لائپزگ ایک اور بڑا شہر ہے جو باخ کے گھر اور 1989 کے پیر کے جلوسوں کی وجہ سے مشہور ہے جنہوں نے برلن دیوار گرانے میں مدد کی۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Sachsen liegt in Ostdeutschland und grenzt an Polen und Tschechien. Die Landeshauptstadt ist <strong>Dresden</strong>, Sitz des <strong>Landtags</strong>, bekannt für Barockarchitektur und weltberühmte Kunstsammlungen (Zwinger, Semperoper). Leipzig ist eine weitere Großstadt, bekannt als Heimat von Bach und als Ort der Montagsdemonstrationen 1989. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'تقع ساكسونيا (Sachsen) في شرق ألمانيا، وتحدّها بولندا والجمهورية التشيكية. عاصمتها <strong>دريسدن</strong>، مقر <strong>Landtag</strong>، وتشتهر بعمارتها الباروكية ومجموعاتها الفنية العالمية (Zwinger، Semperoper). لايبزيغ مدينة كبرى أخرى، اشتهرت بكونها موطن باخ ومسرح احتجاجات أيام الاثنين عام 1989. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Saksonya (Sachsen), Doğu Almanya’nın güneyinde Polonya ve Çek Cumhuriyeti ile sınır komşusudur. Başkenti, barok mimarisi ile ünlü <strong>Dresden</strong>’dir. Leipzig, Bach’ın kenti ve 1989 Barışçıl Devrimi’nin merkeziydi. 1990’daki yeniden birleşmeden önce Doğu Almanya’ya aitti. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Саксония (Sachsen) расположена на востоке Германии и граничит с Польшей и Чехией. Столица — <strong>Дрезден (Dresden)</strong>, знаменитый барочной архитектурой. Лейпциг — родина Баха и центр мирных демонстраций 1989 года. До 1990 года входила в состав ГДР. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'sachsen-anhalt': {
        en: 'Saxony-Anhalt (Sachsen-Anhalt) is located in central-eastern Germany. Its capital is <strong>Magdeburg</strong>, home to the <strong>Landtag</strong> and one of Germany’s oldest cathedrals. The state is historically significant as the heartland of the Protestant Reformation — Martin Luther was born in Eisleben and posted his 95 Theses in Wittenberg, both in Sachsen-Anhalt. The Bauhaus art movement was also founded in Dessau. The head of government is the <strong>Ministerpräsident/in</strong>.',
        ur: 'زاخسن-انہالٹ وسطی مشرقی جرمنی میں واقع ہے۔ اس کا دارالحکومت <strong>ماگڈبرگ</strong> ہے جہاں <strong>Landtag</strong> اور جرمنی کے قدیم ترین گرجا گھروں میں سے ایک ہے۔ یہ ریاست پروٹسٹنٹ اصلاح کے مرکز کے طور پر تاریخی اہمیت رکھتی ہے — مارٹن لوتھر آئسلیبن میں پیدا ہوئے اور وِٹنبرگ میں اپنے 95 مقالے لگائے، دونوں جگہیں زاخسن-انہالٹ میں ہیں۔ Bauhaus فن تحریک بھی ڈیساؤ میں قائم ہوئی۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Sachsen-Anhalt liegt in Mitteldeutschland. Die Landeshauptstadt ist <strong>Magdeburg</strong>, Sitz des <strong>Landtags</strong> und Heimat eines der ältesten Dome Deutschlands. Das Land ist historisch bedeutsam als Kernland der Reformation — Martin Luther wurde in Eisleben geboren und schlug in Wittenberg seine 95 Thesen an. Das Bauhaus wurde in Dessau gegründet. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'تقع ساكسونيا-أنهالت في وسط شرق ألمانيا. عاصمتها <strong>ماغدبورغ</strong>، مقر <strong>Landtag</strong> وإحدى أقدم الكاتدرائيات في ألمانيا. تتمتع بأهمية تاريخية استثنائية كمهد الإصلاح البروتستانتي — وُلد مارتن لوثر في آيسليبن وعلّق أطروحاته الخمس والتسعين في فيتنبرغ. تأسّست حركة الباوهاوس الفنية في ديساو. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Saksonya-Anhalt (Sachsen-Anhalt), Protestan Reformu’nun beşiğidir; Martin Luther Eisleben’de doğmuş, Wittenberg’de tezlerini yayımlamıştır. Başkenti <strong>Magdeburg</strong>’dur. Bauhaus hareketi Dessau’da doğmuştur (UNESCO Dünya Mirası). Magdeburg Katedrali ve Halberstadt’ın ünlü anıtları önemli kültürel mirastır. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Саксония-Анхальт — колыбель протестантской Реформации: здесь родился Мартин Лютер (Айслебен) и он прибил свои тезисы в Виттенберге. Столица — <strong>Магдебург (Magdeburg)</strong>. В Дессау зародилось движение Баухаус (объект ЮНЕСКО). Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'schleswig-holstein': {
        en: 'Schleswig-Holstein is Germany’s northernmost state, located between the North Sea and the Baltic Sea. Its capital is <strong>Kiel</strong>, home to the <strong>Landtag</strong> and one of Germany’s major naval bases and the start of the Kiel Canal (Nord-Ostsee-Kanal), the world’s busiest artificial waterway. The state borders Denmark to the north. Flensburg and Lübeck (a UNESCO World Heritage city and birthplace of Thomas Mann) are other important cities. The head of government is the <strong>Ministerpräsident/in</strong>.',
        ur: 'شلیسوگ-ہولسٹائن جرمنی کی سب سے شمالی ریاست ہے جو شمالی سمندر اور بالٹک سمندر کے درمیان واقع ہے۔ اس کا دارالحکومت <strong>کیل</strong> ہے جہاں <strong>Landtag</strong> اور Kiel نہر (Nord-Ostsee-Kanal) کا آغاز ہوتا ہے — دنیا کی مصروف ترین مصنوعی آبگزر۔ شمال میں ڈنمارک کی سرحد ہے۔ فلنسبرگ اور لوبیک (یونیسکو ورثہ) اہم شہر ہیں۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Schleswig-Holstein ist das nördlichste Bundesland Deutschlands, zwischen Nord- und Ostsee gelegen. Die Landeshauptstadt ist <strong>Kiel</strong>, Sitz des <strong>Landtags</strong> und Ausgangspunkt des Nord-Ostsee-Kanals, der meistbefahrenen künstlichen Wasserstraße der Welt. Im Norden grenzt das Land an Dänemark. Flensburg und Lübeck (UNESCO-Welterbe) sind weitere bedeutende Städte. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'شليسفيغ-هولشتاين هي أقصى ولاية شمالية في ألمانيا، تقع بين بحر الشمال وبحر البلطيق. عاصمتها <strong>كيل</strong>، مقر <strong>Landtag</strong> وانطلاق قناة كيل (Nord-Ostsee-Kanal) — أكثر الممرات المائية الاصطناعية ازدحاماً في العالم. تحدّها الدنمارك شمالاً. فلنسبورغ ولوبيك (مدينة التراث العالمي) من مدنها الرئيسية. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Schleswig-Holstein, Almanya’nın en kuzeydeki eyaletidir ve hem Kuzey Denizi hem de Baltık Denizi kıyısına sahiptir. Başkenti <strong>Kiel</strong>’dir. Danimarka ile sınır komşusudur. Kiel Kanalı (Nord-Ostsee-Kanal), dünyanın en yoğun yapay su yoludur. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Шлезвиг-Гольштейн — самая северная земля Германии, омывается Северным и Балтийским морями, граничит с Данией. Столица — <strong>Киль (Kiel)</strong>. Кильский канал (Nord-Ostsee-Kanal) — самый загруженный искусственный водный путь в мире. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
    'thueringen': {
        en: 'Thuringia (Thüringen) is located in central Germany and is often called the <strong>"Green Heart of Germany"</strong> for its dense forests, including the Thuringian Forest (Thüringer Wald). Its capital is <strong>Erfurt</strong>, home to the <strong>Landtag</strong>. The state has exceptional cultural heritage — Weimar was the home of Goethe and Schiller, Eisenach is the birthplace of Johann Sebastian Bach, and Luther translated the New Testament in Wartburg Castle. The head of government is the <strong>Ministerpräsident/in</strong>.',
        ur: 'تھیورنگن وسطی جرمنی میں واقع ہے اور اپنے گھنے جنگلات کی وجہ سے <strong>"جرمنی کا سبز دل"</strong> کہلاتا ہے۔ اس کا دارالحکومت <strong>ایرفرٹ</strong> ہے جہاں <strong>Landtag</strong> قائم ہے۔ اس ریاست کا غیر معمولی ثقافتی ورثہ ہے — وائمار گوئٹے اور شِلر کا گھر تھا، ایزناخ یوہان سیباسٹین باخ کی جائے پیدائش ہے، اور لوتھر نے وارٹبرگ قلعے میں نئے عہد نامے کا ترجمہ کیا۔ سربراہ حکومت <strong>Ministerpräsident/in</strong> ہے۔',
        de: 'Thüringen liegt in Mitteldeutschland und wird wegen seiner dichten Wälder oft als <strong>„Grünes Herz Deutschlands"</strong> bezeichnet. Die Landeshauptstadt ist <strong>Erfurt</strong>, Sitz des <strong>Landtags</strong>. Das Land besitzt ein außergewöhnliches Kulturerbe — Weimar war die Heimat von Goethe und Schiller, Eisenach ist der Geburtsort Johann Sebastian Bachs, und Luther übersetzte das Neue Testament auf der Wartburg. Das Staatsoberhaupt ist der/die <strong>Ministerpräsident/in</strong>.',
        ar: 'تقع تورينغن في وسط ألمانيا وتُعرف بـ<strong>"القلب الأخضر لألمانيا"</strong> بسبب غاباتها الكثيفة. عاصمتها <strong>إرفورت</strong>، مقر البرلمان الولائي <strong>Landtag</strong>. تتمتع الولاية بإرث ثقافي استثنائي — فايمار كانت موطن غوته وشيلر، وآيزناخ مسقط رأس يوهان سيباستيان باخ، وترجم لوثر العهد الجديد في قلعة فارتبورغ. رئيس الحكومة يحمل لقب <strong>Ministerpräsident/in</strong>.',
        tr: 'Türingya (Thüringen), "Almanya’nın yeşil kalbi" olarak bilinir. Başkenti <strong>Erfurt</strong>’tur. Weimar, Goethe ve Schiller’in yaşadığı ve Weimar Cumhuriyeti’nin anayasasının hazırlandığı şehirdir. Martin Luther İncil’i Wartburg Şatosu’nda Almancaya çevirmiştir. Eisenach, Bach’ın doğduğu şehirdir. Hükümet başkanının unvanı <strong>Ministerpräsident/in</strong>’dir.',
        ru: 'Тюрингия (Thüringen) называется «зелёным сердцем Германии». Столица — <strong>Эрфурт (Erfurt)</strong>. Веймар — город Гёте и Шиллера, где также была принята конституция Веймарской республики. Мартин Лютер переводил Библию в замке Вартбург близ Айзенаха — родины Баха. Глава правительства — <strong>Ministerpräsident/in</strong>.',
    },
};

// ar/tr/ru descriptions are generated from the localized titles instead of 23 hand-written strings each.
const META_DESC_TEMPLATES = {
    ar: {
        index: 'دليل مجاني للتحضير لاختبار الجنسية الألمانية (Einbürgerungstest / Leben in Deutschland). جميع الأسئلة الرسمية الـ300 مع الترجمة العربية والشرح، والإجابات الصحيحة معلَّمة، مع أسئلة الولايات الـ16.',
        range: (a, b) => `أسئلة Einbürgerungstest من ${a} إلى ${b} مع الترجمة العربية والشرح والإجابات الصحيحة المعلَّمة. تحضير مجاني لاختبار Leben in Deutschland.`,
        state: (t) => `أسئلة Einbürgerungstest الخاصة بولاية ${t} (301–310) مع الترجمة العربية والشرح. تحضير مجاني للاختبار.`,
    },
    tr: {
        index: 'Almanya vatandaşlık sınavı (Einbürgerungstest / Leben in Deutschland) için ücretsiz çalışma rehberi. 300 resmi sorunun tamamı Türkçe çeviri ve açıklamalarla, doğru cevaplar işaretli; 16 eyalet sorusu dahil.',
        range: (a, b) => `Einbürgerungstest soruları ${a}–${b}: Türkçe çeviri, açıklamalar ve işaretli doğru cevaplar. Ücretsiz Leben in Deutschland sınav hazırlığı.`,
        state: (t) => `${t} eyaletine özel Einbürgerungstest soruları (301–310), Türkçe çeviri ve açıklamalarla. Ücretsiz sınav hazırlığı.`,
    },
    ru: {
        index: 'Бесплатное пособие для подготовки к тесту на гражданство Германии (Einbürgerungstest / Leben in Deutschland). Все 300 официальных вопросов с переводом и пояснениями на русском, правильные ответы отмечены; вопросы по 16 землям включены.',
        range: (a, b) => `Вопросы Einbürgerungstest ${a}–${b} с переводом, пояснениями на русском и отмеченными верными ответами. Бесплатная подготовка к тесту Leben in Deutschland.`,
        state: (t) => `Вопросы Einbürgerungstest для земли «${t}» (301–310) с переводом и пояснениями на русском. Бесплатная подготовка к тесту.`,
    },
};

function buildMetaDesc(lang, title, slug) {
    const tpl = META_DESC_TEMPLATES[lang];
    if (tpl) {
        if (slug === 'index') return tpl.index;
        const range = /^questions-(\d+)-(\d+)$/.exec(slug);
        if (range) return tpl.range(+range[1], +range[2]);
        if (META_DESCS.en[slug]) return tpl.state(title);
        if (tpl.other) return tpl.other(title);
    }
    const descs = META_DESCS[lang] || META_DESCS.en;
    if (descs[slug]) return descs[slug];
    // Fallback for state pages not in ur/de/ar map
    const enDesc = META_DESCS.en[slug];
    if (lang === 'ur' && enDesc) {
        return `${title} — Einbürgerungstest کے ریاستی سوالات اردو ترجمے کے ساتھ۔ مفت تیاری گائیڈ۔`;
    }
    if (lang === 'ar' && enDesc) {
        return `${title} — أسئلة Einbürgerungstest الولائية مع الترجمة العربية. مجاناً.`;
    }
    if (lang === 'de' && enDesc) {
        return `${title} — Einbürgerungstest Länderfragen mit Erklärungen. Kostenlose Prüfungsvorbereitung.`;
    }
    const tagline = (UI[lang] || UI.en).tagline;
    return `${tagline} — ${title}. ${lang === 'en' ? 'Free German citizenship test prep.' : lang === 'de' ? 'Kostenlose Prüfungsvorbereitung.' : lang === 'ar' ? 'مجاني — التحضير لاختبار الجنسية الألمانية.' : lang === 'tr' ? 'Ücretsiz Almanya vatandaşlık sınavı hazırlığı.' : lang === 'ru' ? 'Бесплатная подготовка к тесту на гражданство Германии.' : 'مفت تیاری گائیڈ۔'}`;
}

// Extract FAQ structured data from generated HTML.
// Matches the actual rendered structure: h3 "Question N" → p with English question → table with ✅ → blockquote explanation.
function buildFaqSchema(bodyHtml, lang) {
    // Only generate FAQPage for question-set pages, not state or index pages
    if (!bodyHtml.includes('Question ') && !bodyHtml.includes('سوال ')) return '';
    const questions = [];

    // Split into per-question blocks at each h3
    const blocks = bodyHtml.split(/<h3[^>]*>/);
    for (const block of blocks) {
        if (questions.length >= 8) break; // cap at 8 to keep structured data lean

        // Find English question text from the paragraph (🇬🇧 English: ... part)
        const enMatch = block.match(/English:<\/strong>\s*([\s\S]*?)(?:<\/p>|<br>)/);
        if (!enMatch) continue;
        const questionText = enMatch[1].replace(/<[^>]+>/g, '').trim();
        if (!questionText) continue;

        // Find the correct answer — cell after ✅ cell contains <strong>answer</strong>
        // Pattern: <td>✅</td>\n<td><strong>ANSWER</strong></td>
        const correctMatch = block.match(/<td>✅<\/td>\s*<td><strong>([\s\S]*?)<\/strong><\/td>/);
        if (!correctMatch) continue;
        const correctAnswer = correctMatch[1].replace(/<[^>]+>/g, '').trim();

        // Find explanation from blockquote
        const explMatch = block.match(/<blockquote>\s*<p>([\s\S]*?)<\/p>/);
        const explanation = explMatch
            ? explMatch[1].replace(/<[^>]+>/g, '').replace(/📝\s*(?:Explanation:?\s*)?/g, '').trim()
            : correctAnswer;

        if (questionText && correctAnswer) {
            questions.push({ q: questionText, a: explanation || correctAnswer });
        }
    }
    if (questions.length === 0) return '';

    const faqItems = questions.map(q =>
        `{ "@type": "Question", "name": ${JSON.stringify(q.q)}, "acceptedAnswer": { "@type": "Answer", "text": ${JSON.stringify(q.a)} } }`
    ).join(',\n        ');

    return `
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": [
        ${faqItems}
      ]
    }
    </script>`;
}

// ---------- Flag emoji → flag-icons CSS spans ----------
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
function applyFlagIcons(html, lang) {
    const a = A11Y[lang] || A11Y.en;
    return html
        .replace(/🇩🇪/g, FLAG_SPANS['🇩🇪'].replace(/"Germany"/g, `"${a.de}"`))
        .replace(/🇬🇧/g, FLAG_SPANS['🇬🇧'].replace(/"United Kingdom"/, `"${a.gb}"`).replace(/"UK"/, `"${a.gb}"`))
        .replace(/🇵🇰/g, FLAG_SPANS['🇵🇰'].replace(/"Pakistan"/g, `"${a.pk}"`))
        .replace(/🇸🇦/g, FLAG_SPANS['🇸🇦'].replace(/"Arabic"/g, `"${a.sa || A11Y.en.sa}"`))
        .replace(/alt="Question (\d+)(?: —[^"]*)?"/g, `alt="${a.question} $1"`)
        // Markdown sources put the German question and its translation on consecutive lines of one
        // paragraph, which rendered as one run-on line: start the translation on its own line.
        .replace(/(<p><strong><span class="fi fi-de"[^>]*><\/span>[^<]*<\/strong> [^\n<]*)\n(<strong>)/g, '$1<br>\n$2')
        // ...and keep a trailing "…" on the line of the word before it (a lone "…" wrapped to the next line).
        .replace(/(<p><strong><span class="fi fi-de"[^>]*><\/span>[^<]*<\/strong> [^\n<]*?) …(?=<br>|<\/p>)/g, '$1 …')
        // On right-to-left pages the German sentence is isolated as left-to-right, otherwise its
        // trailing "…" (and other punctuation) jumped to the far end of the line.
        // Question images: the smaller .webp copy, its size (no jump while it loads) and lazy loading.
        .replace(/<img src="((?:\.\.\/)?images\/[^"]+)\.png"([^>]*)>/g, (m, base, rest) => {
            const size = IMAGE_SIZES[base.split('/').pop() + '.webp'];
            return size ? `<img src="${base}.webp" width="${size[0]}" height="${size[1]}" loading="lazy" decoding="async"${rest}>` : m;
        })
        // Answer tables: column 2 is German. lang="de" lets the browser hyphenate German compounds
        // properly on narrow phones instead of cutting them anywhere ("Geschichtsu|nterricht").
        .replace(/<div class="table-wrap"><table>[\s\S]*?<\/table><\/div>/g, t => !/<th>Deutsch<\/th>/.test(t) ? t
            : t.replace(/(<tr>\s*<td>[^<]*<\/td>\s*)<td>/g, '$1<td lang="de">'))
        .replace(/(<p><strong><span class="fi fi-de"[^>]*><\/span>[^<]*<\/strong> )([^\n<]+?)(?=<br>|<\/p>)/g,
            (m, head, text) => LANGS[lang] && LANGS[lang].dir === 'rtl' ? `${head}<span dir="ltr" lang="de">${text}</span>` : m);
}

// ---------- Bilingual table injection (TR / RU) ----------
// Transforms German-only question tables into two-column German|Translation tables.
// QUESTIONS_MAP: { "1": { q: "...", opts: ["a","b","c","d"] }, ... }
// lang: "tr" | "ru"
const escapeRegExp = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Replace the English explanation blockquote of each question with the language's own
// explanation. Two source shapes exist: "**📝** text" and "**📝 <Label>** text".
function injectExplanations(bodyHtml, lang) {
    const label = LOCALES[lang].explanationLabel;
    const dict = DICT[lang].explanations;
    const swap = (html, labelRe) => html.replace(
        new RegExp(`(<h3 id="q-(\\d+)">(?:(?!<h3)[\\s\\S])*?<\\/h3>(?:(?!<h3)[\\s\\S])*?)<blockquote>\\n<p><strong>📝${labelRe}<\\/strong> [\\s\\S]*?<\\/p>\\n<\\/blockquote>`, 'g'),
        (match, prefix, qid) => {
            const text = dict[parseInt(qid, 10)];
            if (!text) return match;
            return `${prefix}<blockquote>\n<p><strong>📝 ${label}</strong> ${text}</p>\n</blockquote>`;
        }
    );
    return swap(swap(bodyHtml, ''), ' ' + escapeRegExp(label));
}

function injectBilingualTable(bodyHtml, QUESTIONS_MAP, lang) {
    if (!QUESTIONS_MAP || Object.keys(QUESTIONS_MAP).length === 0) return bodyHtml;

    const { label: langLabel, flagClass, countryName } = LOCALES[lang].bilingual;

    // Match each question block: h3, optional German question paragraph, then the answer table.
    // The lookahead (?![\s\S]*<h3) keeps us from crossing into the next question.
    const BLOCK_RE = /(<h3 id="q-(\d+)">[^<]*<\/h3>)((?:(?!<h3 id=)[\s\S])*?)(<div class="table-wrap"><table>[\s\S]*?<\/table><\/div>)/g;

    return bodyHtml.replace(BLOCK_RE, (match, h3, qid, between, table) => {
        // State question IDs (301–310) must NOT use the general questions dictionary —
        // their answer options are state-specific and different from general Q303 etc.
        if (parseInt(qid, 10) > 300) return match;
        const entry = QUESTIONS_MAP[qid] || QUESTIONS_MAP[parseInt(qid, 10)];
        if (!entry || !entry.q || !entry.opts || entry.opts.length === 0) return match;

        const { q: translatedQ, opts: translatedOpts } = entry;

        // 1. Add translated question paragraph after the German one
        const translatedQpara = `<p><strong><span class="fi ${flagClass}" role="img" aria-label="${countryName}" title="${countryName}"></span> ${langLabel}:</strong> ${translatedQ}</p>`;

        // 2. Expand table header: <th>Deutsch</th> → <th>Deutsch</th><th>LangName</th>
        let newTable = table.replace(
            /<th>Deutsch<\/th>/,
            `<th>Deutsch</th><th>${langLabel}</th>`
        );

        // 3. Add translated answer to each tbody row.
        // Rows look like: <tr><td>○</td><td>German answer</td></tr>
        // or: <tr><td>✅</td><td><strong>German answer</strong></td></tr>
        let optIndex = 0;
        newTable = newTable.replace(
            /(<tr>\s*<td[^>]*>(?:○|✅|<input[^>]*>)<\/td>\s*<td[^>]*>)([\s\S]*?)(<\/td>\s*<\/tr>)/g,
            (rowMatch, tdOpen, deContent, tdClose) => {
                const translation = translatedOpts[optIndex] || '';
                optIndex++;
                // If German answer is bold (<strong>), translation is also bold
                const isCorrect = /<strong>/.test(deContent);
                const translatedCell = isCorrect
                    ? `<td><strong>${translation}</strong></td>`
                    : `<td>${translation}</td>`;
                return `${tdOpen}${deContent}${tdClose.replace('</td>', '')}${translatedCell}</td></tr>`.replace('</td></td>', '</td>');
            }
        );

        // Simpler approach — the row closer regex left artefacts, redo cleanly
        // Actually reset and do a cleaner row-level replace
        optIndex = 0;
        newTable = table
            .replace(/<th>Deutsch<\/th>/, `<th>Deutsch</th><th>${langLabel}</th>`)
            .replace(/<\/tr>/g, () => {
                // Only replace tbody rows (ones with ○ or ✅), not thead rows
                return '</tr>__ROWEND__';
            });

        // Start fresh with a clean approach
        optIndex = 0;
        let newTableClean = table
            .replace(/<th>Deutsch<\/th>/, `<th>Deutsch</th><th>${langLabel}</th>`);

        // Now add translation <td> to each <tbody> row
        newTableClean = newTableClean.replace(
            /(<tr>[\s\S]*?<\/tr>)/g,
            (rowFull) => {
                // Skip header rows (contain <th>)
                if (rowFull.includes('<th>')) return rowFull;
                const translation = translatedOpts[optIndex] || '';
                optIndex++;
                const isCorrect = /<strong>/.test(rowFull);
                const translatedCell = isCorrect
                    ? `<td><strong>${translation}</strong></td>`
                    : `<td>${translation}</td>`;
                // Insert translation <td> before closing </tr>
                return rowFull.replace(/<\/tr>$/, `${translatedCell}</tr>`);
            }
        );

        return `${h3}\n${between || ''}${translatedQpara}\n${newTableClean}`;
    });
}

// ---------- Closable / collapsible "Install as app" top bar ----------
// Shown only on each language's home page (slug === 'index').
function renderPwaBar(lang) {
    const ui = UI[lang] || UI.en;
    const dir = LANGS[lang].dir;
    return `
    <div id="installBanner" class="install-banner-wrap" dir="${dir}">
        <div class="container">
            <div class="install-banner">
                <div class="install-banner-bar">
                    <span class="install-banner-icon">📱</span>
                    <span class="install-banner-text">${escapeHtml(ui.pwaTitle)}</span>
                </div>
                <button type="button" id="installBannerClose" class="install-banner-close" data-dismiss="install-banner-off" data-dismiss-key="leben_install_banner_dismissed" aria-label="${escapeHtml(ui.pwaClose)}">✕</button>
                <div id="installBannerPanel" class="install-banner-panel">
                    <div class="row g-2">
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🍎 ${escapeHtml(ui.pwaIphone)}</div><div>${escapeHtml(ui.pwaIphoneSteps)}</div></div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🤖 ${escapeHtml(ui.pwaAndroid)}</div><div>${escapeHtml(ui.pwaAndroidSteps)}</div></div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🖥️ ${escapeHtml(ui.pwaMac)}</div><div>${escapeHtml(ui.pwaMacSteps)}</div></div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="install-banner-card"><div class="install-banner-card-title">🪟 ${escapeHtml(ui.pwaWindows)}</div><div>${escapeHtml(ui.pwaWindowsSteps)}</div></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>`;
}

// ---------- Closable "Learn Deutsch at wordFeather" top banner ----------
// Shown on EVERY page (not just the homepage) — this is the primary
// upsell surface since footer links get very little visibility.
function renderWordfeatherBanner(lang) {
    const ui = UI[lang] || UI.en;
    const dir = LANGS[lang].dir;
    return `
    <div class="wf-banner" id="wfBanner" dir="${dir}">
        <div class="wf-banner-inner">
            <span class="wf-banner-icon">📚</span>
            <span class="wf-banner-text">${escapeHtml(ui.wfBannerText)}</span>
            <a class="wf-banner-cta" href="${WORDFEATHER_URL}" target="_blank" rel="noopener">${escapeHtml(ui.wfBannerCta)}</a>
            <button type="button" class="wf-banner-close" id="wfBannerClose" data-dismiss="wf-banner-off" data-dismiss-key="wfBannerDismissed" aria-label="${escapeHtml(ui.pwaClose)}">×</button>
        </div>
    </div>`;
}

// ---------- HTML template ----------

function renderPage({ lang, title, bodyHtml, slug }) {
    const ui = UI[lang] || UI.en;
    const dir = LANGS[lang].dir;

    // Local self-hosted fonts — served from /fonts/ at site root (pages sit in /<lang>/).

    const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${slug === 'index' ? escapeHtml(ui.siteTitle) : `${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}`}</title>
    <meta name="description" content="${escapeHtml(buildMetaDesc(lang, title, slug))}">
    <meta name="description" lang="de" content="${escapeHtml(buildMetaDesc('de', TITLES.en[slug] || title, slug))}">
    <link rel="canonical" href="${SITE_BASE_URL}/${lang}/${slug}.html">

    <!-- hreflang: tell Google these are the same page in different languages -->
    ${hreflangLangs().map(l => `<link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/${slug}.html">`).join('\n    ')}
    <link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/${slug}.html">

    <!-- Open Graph -->
    <meta property="og:type" content="article">
    <meta property="og:url" content="${SITE_BASE_URL}/${lang}/${slug}.html">
    <meta property="og:title" content="${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}">
    <meta property="og:description" content="${escapeHtml(ui.tagline)}">
    <meta property="og:image" content="${OG_IMAGE_URL}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:locale" content="${LANGS[lang].ogLocale}">
    <meta property="og:site_name" content="${escapeHtml(ui.siteTitle)}">

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}">
    <meta name="twitter:description" content="${escapeHtml(ui.tagline)}">
    <meta name="twitter:image" content="${OG_IMAGE_URL}">

    <!-- Feature 13: dark-mode OG image variant removed — only a single og-image.png exists in icons/ -->

    <!-- PWA -->
    <link rel="manifest" href="../manifest.webmanifest">
    <meta name="theme-color" content="#1d4ed8">
    <meta name="application-name" content="DE Test">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="apple-mobile-web-app-title" content="DE Test">

    <!-- Standard favicons (browser tabs) -->
    <link rel="icon" href="../icons/favicon.ico" sizes="48x48">
    <link rel="icon" type="image/png" sizes="16x16" href="../icons/16.png">
    <link rel="icon" type="image/png" sizes="32x32" href="../icons/32.png">
    <link rel="icon" type="image/png" sizes="48x48" href="../icons/48.png">
    <link rel="icon" type="image/png" sizes="192x192" href="../icons/192.png">
    <link rel="shortcut icon" href="../icons/favicon.ico">

    <!-- Apple touch icons (iOS home screen, all common device sizes) -->
    <link rel="apple-touch-icon" href="../icons/180.png">
    <link rel="apple-touch-icon" sizes="57x57" href="../icons/57.png">
    <link rel="apple-touch-icon" sizes="60x60" href="../icons/60.png">
    <link rel="apple-touch-icon" sizes="72x72" href="../icons/72.png">
    <link rel="apple-touch-icon" sizes="76x76" href="../icons/76.png">
    <link rel="apple-touch-icon" sizes="114x114" href="../icons/114.png">
    <link rel="apple-touch-icon" sizes="120x120" href="../icons/120.png">
    <link rel="apple-touch-icon" sizes="144x144" href="../icons/144.png">
    <link rel="apple-touch-icon" sizes="152x152" href="../icons/152.png">
    <link rel="apple-touch-icon" sizes="180x180" href="../icons/180.png">

    <!-- Android / Chrome (primarily served via manifest.webmanifest, direct links as fallback) -->
    <link rel="icon" type="image/png" sizes="512x512" href="../icons/512.png">

    <!-- Windows tiles -->
    <meta name="msapplication-TileColor" content="#1d4ed8">
    <meta name="msapplication-TileImage" content="../icons/144.png">
    <meta name="msapplication-square70x70logo" content="../icons/70.png">
    <meta name="msapplication-square150x150logo" content="../icons/150.png">
    <meta name="msapplication-square310x310logo" content="../icons/310.png">
    <meta name="msapplication-config" content="none">

    <!-- Structured Data: BreadcrumbList + WebPage -->
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "${escapeHtml(ui.siteTitle)}", "item": "${SITE_BASE_URL}/" },
            { "@type": "ListItem", "position": 2, "name": "${escapeHtml(title)}", "item": "${SITE_BASE_URL}/${lang}/${slug}.html" }
          ]
        },
        {
          "@type": "WebPage",
          "@id": "${SITE_BASE_URL}/${lang}/${slug}.html",
          "url": "${SITE_BASE_URL}/${lang}/${slug}.html",
          "name": "${escapeHtml(title)} · ${escapeHtml(ui.siteTitle)}",
          "description": "${escapeHtml(buildMetaDesc(lang, title, slug))}",
          "inLanguage": "${LANGS[lang].inLanguage}",
          "isPartOf": { "@id": "${SITE_BASE_URL}/" },
          "publisher": {
            "@type": "Person",
            "name": "Abdullah Butt",
            "url": "${GITHUB_URL}"
          }
        }
      ]
    }
    </script>
    ${buildFaqSchema(bodyHtml, lang)}

    <script data-head>
${HEAD_SCRIPT}
    </script>
    <link href="${assetUrl('bootstrap.css')}" rel="stylesheet">
    <link href="${assetUrl('flags.css')}" rel="stylesheet">
    <link href="${assetUrl('site.css')}" rel="stylesheet">
</head>
<body>
    <nav class="site-nav">
        <div class="container-fluid d-flex justify-content-between align-items-center">
            <a class="brand" href="./index.html">${escapeHtml(ui.siteTitle)}</a>
            <div class="nav-actions">
                <a class="btn-quiz" href="../quiz.html?lang=${lang}" title="${(A11Y[lang] || A11Y.en).quiz}">🎯 Quiz</a>
                <div class="lang-dropdown" id="langDrop" data-dropdown>
                    <button type="button" class="lang-dropdown-btn" data-dropdown-toggle aria-haspopup="true" aria-label="${escapeHtml(ui.pickerHint)}">
                        <span class="fi fi-${LANGS[lang].flag}"></span> ${LANGS[lang].short} ▾
                    </button>
                    <div class="lang-dropdown-menu" role="menu">
                        ${enabledLangs().map(c => { const L = LANGS[c]; return `<a href="../${c}/${slug}.html" lang="${c}" hreflang="${c}"${lang === c ? ' class="active"' : ''} role="menuitem"><span class="fi fi-${L.flag}"></span> ${L.name}</a>`; }).join('\n                        ')}
                    </div>
                </div>
                <button type="button" class="btn-theme" id="themeToggle" data-theme-toggle aria-label="${(A11Y[lang] || A11Y.en).theme}">🌓</button>
            </div>
        </div>
    </nav>
    ${slug === 'index' ? renderPwaBar(lang) : renderWordfeatherBanner(lang)}

    <main>
        <p><a href="${slug === 'index' ? '../index.html?stay' : './index.html'}">${escapeHtml(slug === 'index' ? ui.changeLang : ui.back)}</a></p>
        ${renderNavPager({ lang, slug })}
        <article class="content-card">
            ${bodyHtml}
        </article>
        ${renderNavPager({ lang, slug })}
        ${slug !== 'index' ? `
        <div class="page-actions">
            <a class="report-btn" href="${GITHUB_URL}/issues/new?title=${encodeURIComponent(`Correction: ${title}`)}&body=${encodeURIComponent(`**Page:** ${SITE_BASE_URL}/${lang}/${slug}.html\n\n**Issue:**\n\n`)}" target="_blank" rel="noopener">${escapeHtml(ui.reportBtn)}</a>
            <button type="button" class="report-btn" data-print>${escapeHtml(ui.printBtn)}</button>
        </div>` : ''}
    </main>

    <footer>
        <div class="foot-row">
            <div class="foot-brand">
                <div class="title">${escapeHtml(ui.footerTagline)}</div>
                <div class="sub">${escapeHtml(ui.footerSubtag)}</div>
            </div>
            <div class="foot-links">
                <a class="btn-foot" href="${BAMF_CATALOG_URL}" target="_blank" rel="noopener">${escapeHtml(ui.bamfCatalog)}</a>
                <a class="btn-foot" href="${BAMF_TEST_CENTER_URL}" target="_blank" rel="noopener">${escapeHtml(ui.bamfTestCenter)}</a>
                <a class="btn-foot" href="${GITHUB_URL}" target="_blank" rel="noopener">${escapeHtml(ui.starLabel)}</a>
                <a class="btn-foot foot-wordfeather" href="${WORDFEATHER_URL}" target="_blank" rel="noopener">${escapeHtml(ui.wordfeatherBtn)}</a>
                <a class="btn-foot foot-highlight" href="${PAYPAL_URL}" target="_blank" rel="noopener">${escapeHtml(ui.supportBtn)}</a>
                <a class="btn-foot" href="../privacy.html">${escapeHtml(ui.privacyLink)}</a>
            </div>
        </div>
        <div class="foot-meta">${escapeHtml(ui.lastUpdated)}: ${BUILD_DATE}</div>
    </footer>

    <button class="back-to-top" id="backToTop" aria-label="${escapeHtml(ui.backToTop)}" title="${escapeHtml(ui.backToTop)}">↑</button>

    <script defer src="${assetUrl('page.js')}"></script>

    <!-- Cloudflare Web Analytics (privacy-friendly, no cookies, GDPR-compliant) -->
    <script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${CLOUDFLARE_ANALYTICS_TOKEN}"}'></script>
</body>
</html>`;
    // Replace flag emoji with flag-icons CSS spans (fixes Chrome on Windows)
    return applyFlagIcons(html, lang);
}

// ---------- Per-language index page ----------
// Index page copy per language (hoisted so check-languages.js can see it).
const INDEX_INTRO = {
    en: 'The <strong>Einbürgerungstest</strong> (Leben in Deutschland test) is required for German Permanent Residence and Citizenship. The test is in German — use this free guide to study every official question with English translation and clear explanation.',
    ur: 'جرمن مستقل اقامت (Niederlassungserlaubnis) اور شہریت کے لیے <strong>Einbürgerungstest</strong> پاس کرنا ضروری ہے۔ یہ امتحان جرمن زبان میں ہوتا ہے — اس مفت گائیڈ میں ہر سرکاری سوال کا اردو ترجمہ اور آسان وضاحت موجود ہے۔',
    ar: 'يُعدّ اختبار <strong>Einbürgerungstest</strong> (Leben in Deutschland) شرطاً للحصول على الإقامة الدائمة والجنسية الألمانية. الاختبار باللغة الألمانية — استخدم هذا الدليل المجاني لدراسة جميع الأسئلة الرسمية مع الترجمة العربية والشرح الوافي.',
    de: 'Der <strong>Einbürgerungstest</strong> (Leben in Deutschland) ist Voraussetzung für die Niederlassungserlaubnis und die deutsche Staatsbürgerschaft. Dieser kostenlose Leitfaden enthält alle offiziellen Fragen mit markierten Antworten und Erklärungen auf Deutsch.',
    tr: '<strong>Einbürgerungstest</strong> (Leben in Deutschland sınavı), Almanya Oturma İzni ve Vatandaşlığı için zorunludur. Sınav Almanca yapılır — bu ücretsiz rehberde tüm resmi sorular işaretli cevaplar ve Türkçe açıklamalarla yer almaktadır.',
    ru: 'Для получения вида на жительство (Niederlassungserlaubnis) и гражданства Германии необходимо сдать <strong>Einbürgerungstest</strong> (Leben in Deutschland). Тест проходит на немецком языке. В этом бесплатном пособии — все официальные вопросы с выделенными ответами и пояснениями на русском языке.',
};

const INDEX_HEADINGS = {
    en: { qs: '📖 General Questions', states: '🗺️ State Questions', howLabel: '❓ How it works', howText: 'The test has <strong>33 questions</strong> — 30 from the general pool and 3 from your state. You need <strong>17 correct</strong> to pass. <a href="../quiz.html?lang=en">Take the practice quiz →</a>', statsLabel: '' },
    ur: { qs: '📖 عمومی سوالات', states: '🗺️ ریاستی سوالات', howLabel: '❓ امتحان کیسے ہوتا ہے؟', howText: 'امتحان میں <strong>33 سوالات</strong> ہوتے ہیں — 30 عمومی اور 3 آپ کی ریاست کے۔ پاس کرنے کے لیے <strong>17 درست</strong> جوابات ضروری ہیں۔ <a href="../quiz.html?lang=ur">مشق کوئز دیں ←</a>' },
    ar: { qs: '📖 الأسئلة العامة', states: '🗺️ أسئلة الولايات', howLabel: '❓ كيف يعمل الاختبار؟', howText: 'يحتوي الاختبار على <strong>33 سؤالاً</strong> — 30 من الأسئلة العامة و3 من ولايتك. تحتاج إلى <strong>17 إجابة صحيحة</strong> للنجاح. <a href="../quiz.html?lang=ar">ابدأ اختبار التدريب ←</a>' },
    de: { qs: '📖 Allgemeine Fragen', states: '🗺️ Länderfragen', howLabel: '❓ Wie funktioniert der Test?', howText: 'Der Test hat <strong>33 Fragen</strong> — 30 aus dem allgemeinen Pool und 3 aus Ihrem Bundesland. Sie benötigen <strong>17 richtige</strong> Antworten zum Bestehen. <a href="../quiz.html?lang=de">Zum Übungsquiz →</a>' },
    tr: { qs: '📖 Genel Sorular', states: '🗺️ Eyalet Soruları', howLabel: '❓ Sınav nasıl işler?', howText: 'Sınav <strong>33 sorudan</strong> oluşur — 30 genel havuzdan, 3 eyaletinizden. Geçmek için <strong>17 doğru</strong> yanıt gerekir. <a href="../quiz.html?lang=tr">Pratik sınavı başlat →</a>' },
    ru: { qs: '📖 Общие вопросы', states: '🗺️ Вопросы по землям', howLabel: '❓ Как устроен тест?', howText: 'Тест состоит из <strong>33 вопросов</strong> — 30 из общего пула и 3 из вашей земли. Чтобы сдать, нужно <strong>17 правильных</strong> ответов. <a href="../quiz.html?lang=ru">Перейти к тренировке →</a>' },
};

// Client-side helpers: the index page script keeps one `isXx` flag per language and picks
// strings with a ternary chain. Both are generated from the language registry.
const cap = c => c.charAt(0).toUpperCase() + c.slice(1);
const jsq = str => "'" + str.replace(/'/g, '\\' + "'") + "'";
const nonEn = () => buildLangs().filter(c => c !== 'en');
function clientLangConsts() {
    return nonEn().map(c => `const is${cap(c)} = lang === '${c}';`).join('\n            ');
}
function clientChain(key) {
    return nonEn().map(c => `is${cap(c)} ? ${jsq(t(key, c))} : `).join('') + jsq(t(key, 'en'));
}

function renderIndex({ lang, slugs }) {
    const ui = UI[lang];
    const titles = TITLES[lang];
    const dir = LANGS[lang].dir;
    const isUr = lang === 'ur';
    const isAr = lang === 'ar';
    const isDe = lang === 'de';
    const isTr = lang === 'tr';
    const isRu = lang === 'ru';

    // Question set cards — 6 sets with range labels
    const qSets = [
        { slug: 'questions-001-050', range: '1–50'   },
        { slug: 'questions-051-100', range: '51–100'  },
        { slug: 'questions-101-150', range: '101–150' },
        { slug: 'questions-151-200', range: '151–200' },
        { slug: 'questions-201-250', range: '201–250' },
        { slug: 'questions-251-300', range: '251–300' },
    ];

    // State slugs sorted
    const stateSlugs = ORDERED_STATES;

    // Intro text per language


    const h = INDEX_HEADINGS[lang] || INDEX_HEADINGS.en;

    // Stats bar
    const stats = t('idxStats', lang);

    // Question set cards
    const qCards = qSets.map(({ slug, range }) => {
        const label = `${t('idxRange', lang)} ${range}`;
        return `<a class="idx-card" href="./${slug}.html">
            <span class="idx-card-icon">📝</span>
            <span class="idx-card-label">${label}</span>
        </a>`;
    }).join('');

    // State cards
    const stateCards = stateSlugs.map(slug => {
        const t = titles[slug] || slug;
        return `<a class="idx-card idx-card--state" href="./${slug}.html" data-state="${slug}">
            <span class="idx-card-label">${escapeHtml(t)}</span>
            <span class="idx-card-count" data-count-for="${slug}" aria-hidden="true"></span>
        </a>`;
    }).join('');

    // Quiz CTA
    const quizCta = `<a class="idx-quiz-cta" href="../quiz.html?lang=${lang}">${t('idxQuizCta', lang)}</a>`;

    const body = `

        <h1 class="idx-title">${escapeHtml(ui.siteTitle)}</h1>

        <div class="idx-search-wrap">
            <span class="idx-search-icon">🔍</span>
            <input class="idx-search-input" id="searchInput" type="search"
                placeholder="${t('searchPlaceholder', lang)}"
                autocomplete="off" aria-label="${t('searchAria', lang)}">
            <div class="idx-search-results" id="searchResults" role="listbox"></div>
        </div>

        <div class="idx-intro">${INDEX_INTRO[lang] || INDEX_INTRO.en}</div>

        ${stats}

        <div class="idx-how"><strong>${escapeHtml(h.howLabel)}</strong><br>${h.howText}</div>

        ${quizCta}

        <div class="progress-tracker" id="progressTracker">
            <div class="pt-header">
                <span>${t('progressLabel', lang)} <strong id="ptCount">0</strong> / 300 ${t('progressSuffix', lang)}</span>
                <span class="pt-pct" id="ptPct">0%</span>
            </div>
            <div class="pt-bar-bg"><div class="pt-bar-fill" id="ptFill" style="width:0%"></div></div>
            <div class="pt-header pt-header--second">
                <span>${t('stateProgressLabel', lang)} <strong id="ptStateCount">0</strong> / 160 ${t('stateProgressSuffix', lang)}</span>
                <span class="pt-pct" id="ptStatePct">0%</span>
            </div>
            <div class="pt-bar-bg"><div class="pt-bar-fill" id="ptStateFill" style="width:0%"></div></div>
            <button type="button" class="pt-reset" data-reset-progress="${escapeHtml(t('resetConfirm', lang))}">${t('resetButton', lang)}</button>
        </div>

        <p class="idx-section-title">${escapeHtml(h.qs)}</p>
        <div class="idx-grid">${qCards}</div>

        <p class="idx-section-title">${escapeHtml(h.states)}</p>
        <div class="idx-grid idx-grid--states">${stateCards}</div>
    `;

    return renderPage({ lang, title: ui.siteTitle, bodyHtml: body, slug: 'index' });
}

// ---------- Helpers ----------
function escapeHtml(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function ensureDir(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function slugFromFile(filename) {
    return filename.replace(/\.md$/i, '');
}

// ---------- Main ----------
function buildLang(lang) {
    const srcDir = SOURCES[lang];
    const outDir = OUTPUTS[lang];
    const LOC = LOCALES[lang]; // undefined for markdown-source languages (en, ur, ar)

    if (!fs.existsSync(srcDir)) {
        console.error(`✗ Source missing for ${lang}: ${srcDir}`);
        console.error(`  Expected the markdown sources in sources/${LANGS[lang].source}/.`);
        process.exit(1);
    }

    ensureDir(outDir);

    const mdFiles = fs.readdirSync(srcDir)
        .filter(f => f.endsWith('.md') && !EXCLUDE.has(f));

    const slugs = [];
    let readmeHtml = null;

    for (const file of mdFiles) {
        const slug = slugFromFile(file);
        const isReadme = /^README$/i.test(slug);
        const md = fs.readFileSync(path.join(srcDir, file), 'utf8');
        // Ensure a blank line before `---` separators so they render as
        // horizontal rules, not as setext-style h2 underlines.
        let preprocessed = md.replace(/([^\n])\n---\s*$/gm, '$1\n\n---');

        // For German/Turkish/Russian pages: strip the English translation column.
        if (LOC) {
            preprocessed = preprocessed.split('\n').map(line => {
                const t = line.trim();
                // Remove English translation label line.
                // Source format: **🇬🇧** question text  (no "English:" suffix)
                if (/^\*\*🇬🇧\*\*/.test(t)) return '';
                // Also catch older format: **🇬🇧 English:** or **🇬🇧 Englisch:**
                if (/^\*\*🇬🇧\s*(English|Englisch):?\*\*/.test(t)) return '';
                // Table rows: remove the last pipe-separated column (English)
                if (t.startsWith('|') && (line.match(/\|/g) || []).length >= 4) {
                    const parts = line.split('|');
                    parts.splice(parts.length - 2, 1);
                    return parts.join('|');
                }
                // Language-specific rewrites of lines that come from the markdown source
                let out = line;
                for (const [re, flags, repl] of (LOC.markdownNav || [])) out = out.replace(new RegExp(re, flags), repl);
                return out;
            }).join('\n');
        }

        let bodyHtml = marked.parse(preprocessed);
        bodyHtml = bodyHtml.replace(
            /<table([^>]*)>([\s\S]*?)<\/table>/g,
            '<div class="table-wrap"><table$1>$2</table></div>'
        );

        // Add anchor IDs to question headings so search results can link directly.
        // "Question 42" → <h3 id="q-42">Question 42</h3>
        // "سوال 42"     → <h3 id="q-42">سوال 42</h3>
        bodyHtml = bodyHtml.replace(
            /<h3>((Question|Frage|Soru|Вопрос|سوال|السؤال)\s+(\d+))(?:\s*[—–-].*?)?<\/h3>/g,
            (match, full, prefix, num) => {
                // Re-wrap with id, preserving any trailing text (e.g. " — Coat of Arms")
                const innerHtml = match.slice(4, -5); // strip outer <h3> ... </h3>
                return `<h3 id="q-${num}">${innerHtml}</h3>`;
            }
        );

        // Dictionary languages (de, tr, ru, ...): localise the English markdown with the
        // per-language phrase table (locales/<lang>.json, aligned with locales/phrases.json)
        // and the explanation / question dictionaries.
        if (LOC) {
            PHRASES.forEach((p, i) => {
                const repl = LOC.phrases[i];
                p.re.lastIndex = 0;
                if (p.re.test(bodyHtml)) (PHRASE_HITS[lang] = PHRASE_HITS[lang] || new Set()).add(i);
                p.re.lastIndex = 0;
                if (repl != null && repl !== false) bodyHtml = bodyHtml.replace(p.re, repl); // false = deliberately skipped
            });
            // Question headings: "Question N" -> "<questionWord> N" (also matches state
            // headings with trailing text, e.g. "Question 301 — Coat of Arms")
            bodyHtml = bodyHtml.replace(/(<h3 id="q-\d+">)Question (\d+)/g, `$1${LOC.questionWord} $2`);
            bodyHtml = injectExplanations(bodyHtml, lang);
            // Bilingual question + answer table (German column plus the language's own column)
            if (LOC.bilingual) bodyHtml = injectBilingualTable(bodyHtml, DICT[lang].questions, lang);
        }

        // State-question explanations (DE/TR/RU): the flat dicts above can't
        // disambiguate id 301 across 16 different states, so apply a second,
        // state-keyed override pass here. Only runs for state pages.
        if (LOC && STATE_EXPLANATIONS[slug]) {
            const stateLabel = '📝 ' + LOC.explanationLabel;
            const overrides = STATE_EXPLANATIONS[slug];
            bodyHtml = bodyHtml.replace(
                /(<h3 id="q-(\d+)">(?:(?!<h3)[\s\S])*?<\/h3>(?:(?!<h3)[\s\S])*?)<blockquote>\n<p><strong>📝[^<]*<\/strong> [\s\S]*?<\/p>\n<\/blockquote>/g,
                (match, prefix, qid) => {
                    const entry = overrides[qid];
                    const text = entry && entry[lang];
                    if (!text) return match;
                    return `${prefix}<blockquote>\n<p><strong>${stateLabel}</strong> ${text}</p>\n</blockquote>`;
                }
            );
        }

        // State sub-heading labels (DE/TR/RU): "Question 301 — Coat of Arms"
        // → "Frage 301 — Wappen" / "Soru 301 — Arma" / "Вопрос 301 — Герб".
        // Same 10 labels, in order, for every state — matched positionally
        // by each question's position (301=index 0 .. 310=index 9) rather
        // than by the English text itself, so this doesn't depend on exactly
        // matching old wording.
        if (STATE_SUBHEADING_LABELS[lang] && slug !== 'index') {
            const labels = STATE_SUBHEADING_LABELS[lang];
            bodyHtml = bodyHtml.replace(
                /(<h3 id="q-(\d+)">[^—<]*—\s*)([^<]*)(<\/h3>)/g,
                (match, prefix, qid, oldLabel, suffix) => {
                    const n = parseInt(qid, 10);
                    if (n < 301 || n > 310) return match; // only state questions
                    const label = labels[n - 301];
                    if (!label) return match;
                    return `${prefix}${label}${suffix}`;
                }
            );
        }

        // Chrome text the markdown sources only provide in English:
        //  - "Back to Main README" is GitHub wording; on the site it is the home page
        //  - Urdu/Arabic question headings ("Question 42" → "سوال 42" / "السؤال 42")
        //  - state page H1: localized state name + localized "State Questions" label
        {
            const BACK_HOME = { en: 'Back to home', ur: 'ہوم پیج پر واپس', ar: 'العودة إلى الصفحة الرئيسية' };
            if (BACK_HOME[lang]) bodyHtml = bodyHtml.replace(/Back to Main README/g, BACK_HOME[lang]);
            // The sources say '⬅ Back': in right-to-left pages 'back' points right, like the Farsi links and the pager.
            if (BACK_HOME[lang] && LANGS[lang].dir === 'rtl') bodyHtml = bodyHtml.split('⬅ ' + BACK_HOME[lang]).join('➡ ' + BACK_HOME[lang]);

            const Q_WORD = { ur: 'سوال', ar: 'السؤال' };
            if (Q_WORD[lang]) {
                bodyHtml = bodyHtml.replace(/(<h3 id="q-\d+">)Question (\d+)/g, `$1${Q_WORD[lang]} $2`);
            }

            const STATE_H1 = { de: 'Fragen zum Bundesland', ur: 'ریاستی سوالات', ar: 'أسئلة الولاية' };
            const stateName = (TITLES[lang] || {})[slug];
            if (slug !== 'index' && stateName) {
                bodyHtml = bodyHtml.replace(
                    /<h1>([^<]*?) — ([^<]+?) \(301–310\)<\/h1>/,
                    (m, oldName, oldLabel) => `<h1>${escapeHtml(stateName)} — ${STATE_H1[lang] || oldLabel} (301–310)</h1>`
                );
            }
        }

        // State-question text + options (TR/RU only — DE pages show German
        // as the base "Deutsch" column already, so no second column is
        // needed there). Mirrors the STATE_EXPLANATIONS override above:
        // disambiguates id 301-310 by state slug, since injectBilingualTable's
        // flat QUESTIONS_MAP intentionally skips ids > 300 (see its own guard).
        if (LOC && LOC.bilingual && STATE_QUESTIONS[slug] && slug !== 'index') {
            const { label: langLabel, flagClass, countryName } = LOC.bilingual;
            const overrides = STATE_QUESTIONS[slug];

            const BLOCK_RE = /(<h3 id="q-(\d+)">[^<]*<\/h3>)((?:(?!<h3 id=)[\s\S])*?)(<div class="table-wrap"><table>[\s\S]*?<\/table><\/div>)/g;
            bodyHtml = bodyHtml.replace(BLOCK_RE, (match, h3, qid, between, table) => {
                const n = parseInt(qid, 10);
                if (n < 301 || n > 310) return match;
                const entry = overrides[qid];
                if (!entry || !entry[lang] || !entry[lang].q || !entry[lang].opts) return match;
                const { q: translatedQ, opts: translatedOpts } = entry[lang];

                const translatedQpara = `<p><strong><span class="fi ${flagClass}" role="img" aria-label="${countryName}" title="${countryName}"></span> ${langLabel}:</strong> ${translatedQ}</p>`;
                const newBetween = between.replace(/(<p><strong>[\s\S]*?<\/strong>[\s\S]*?<\/p>)/, `$1${translatedQpara}`);

                let optIndex = 0;
                const newTable = table
                    .replace(/<th>Deutsch<\/th>/, `<th>Deutsch</th><th>${langLabel}</th>`)
                    .replace(/(<tr>[\s\S]*?<\/tr>)/g, (rowFull) => {
                        if (rowFull.includes('<th>')) return rowFull;
                        const translation = translatedOpts[optIndex] || '';
                        optIndex++;
                        const isCorrect = /<strong>/.test(rowFull);
                        const translatedCell = isCorrect ? `<td><strong>${translation}</strong></td>` : `<td>${translation}</td>`;
                        return rowFull.replace(/<\/tr>$/, `${translatedCell}</tr>`);
                    });

                return `${h3}${newBetween}${newTable}`;
            });
        }

        // Rewrite internal .md links for the static site:
        //   README.md   → index.html  (per-language home)
        //   anything.md → anything.html
        bodyHtml = bodyHtml.replace(
            /href="(?!https?:\/\/|mailto:|#)([^"#]+)\.md(#[^"]*)?"/g,
            (match, name, anchor) => {
                const target = /^README$/i.test(name) ? 'index' : name;
                return `href="${target}.html${anchor || ''}"`;
            }
        );

        // Rewrite GitHub "blob" links to local site paths:
        //   .../blob/english/questions-001-050.md → ./questions-001-050.html (same lang)
        //                                       or → ../en/... (cross lang)
        //   .../blob/urdu/README.md              → ../ur/index.html   etc.
        bodyHtml = bodyHtml.replace(
            /href="https?:\/\/github\.com\/[^/]+\/[^/"]+\/blob\/(english|urdu)\/([^"#]+)\.md(#[^"]*)?"/g,
            (match, branch, name, anchor) => {
                const branchCode = branch === 'english' ? 'en' : 'ur';
                const target = /^README$/i.test(name) ? 'index' : name;
                const path = branchCode === lang
                    ? `./${target}.html`
                    : `../${branchCode}/${target}.html`;
                return `href="${path}${anchor || ''}"`;
            }
        );

        if (isReadme) {
            // Strip the "Support This Project" section from the README — our footer
            // adds its own support CTA on every page, so we avoid duplication here.
            bodyHtml = bodyHtml.replace(/<h2[^>]*>[^<]*Support[^<]*<\/h2>[\s\S]*$/i, '');
            // README content becomes the index page body — don’t emit README.html
            readmeHtml = bodyHtml;
            continue;
        }

        const title = (TITLES[lang][slug]) || slug;

        // Inject state intro paragraph above the question content for state pages
        const isStatePage = ORDERED_STATES.includes(slug);
        if (isStatePage && STATE_INTROS[slug]) {
            const intro = STATE_INTROS[slug][lang] || STATE_INTROS[slug].en;
            const dir = LANGS[lang].dir;
            const introHtml = `<div class="state-intro" dir="${dir}">${intro}</div>`;
            bodyHtml = introHtml + bodyHtml;
            // The questions are <h3>: give screen readers the missing <h2> level (state pages have no topic heading).
            bodyHtml = bodyHtml.replace(/<h3 id="q-/, `<h2 class="visually-hidden">${escapeHtml((UI[lang] || UI.en).navQuestions)}</h2>\n<h3 id="q-`);
        }
        // Every page needs one <h1>: a source without a heading (LICENSE-CONTENT) gets its first paragraph as the title.
        if (!/<h1[\s>]/.test(bodyHtml)) bodyHtml = bodyHtml.replace(/<p>([^<]{1,200})<\/p>/, '<h1>$1</h1>');
        // The licence text is English in every language: keep it left-to-right on ur/fa/ar pages.
        if (slug === 'LICENSE-CONTENT' && LANGS[lang].dir === 'rtl') bodyHtml = `<div dir="ltr" lang="en">${bodyHtml}</div>`;

        const html = () => renderPage({ lang, title, bodyHtml, slug });
        const wrote = writeIfChanged(path.join(outDir, `${slug}.html`), html, `${lang}/${slug}.html`);
        slugs.push(slug);
        console.log(`  ${wrote ? '✓' : '·'} ${lang}/${slug}.html${wrote ? '' : ' (unchanged)'}`);
    }

    // Per-language index: always use the purpose-built renderIndex homepage.
    // We no longer use README.md content as the index — it was designed for
    // GitHub readers, not website visitors, and was inconsistent between languages.
    const indexHtmlFn = () => renderIndex({ lang, slugs });
    const indexWrote = writeIfChanged(path.join(outDir, 'index.html'), indexHtmlFn, `${lang}/index.html`);
    console.log(`  ${indexWrote ? '✓' : '·'} ${lang}/index.html${indexWrote ? '' : ' (unchanged)'}`);
}

// Build a unique build ID — current ISO timestamp, sanitized for cache key use
const BUILD_ID = new Date().toISOString().replace(/[:.]/g, '-');

// ---------- Search index ----------
// Lightweight version of quiz-data for client-side search (~50KB vs 545KB).
// Contains id, German text, English text, Urdu text — no options/answers.
function generateSearchIndex() {
    const quizData = JSON.parse(fs.readFileSync(path.join(ROOT, 'quiz-data.json'), 'utf8'));
    const index = quizData.general.map(q => ({
        id:  q.id,
        de:  q.de  || '',
        en:  q.en  || '',
        ur:  q.ur  || '',
        ar:  q.ar  || '',
        // languages searched in their own text (LANGS[x].searchField) besides ur/ar
        ...Object.fromEntries(Object.values(LANGS).filter(L => L.enabled && L.searchField && !['ur', 'ar'].includes(L.code)).map(L => [L.code, q[L.code] || ''])),
        // precompute slug so search results link directly to the right page
        slug: (() => {
            const g = Math.ceil(q.id / 50);
            const s = (g - 1) * 50 + 1;
            const e = g * 50;
            return `questions-${String(s).padStart(3,'0')}-${String(e).padStart(3,'0')}`;
        })(),
    }));
    fs.writeFileSync(path.join(ROOT, 'search-index.json'), JSON.stringify(index));
    console.log(`✓ search-index.json written (${index.length} questions)`);
}

function stampServiceWorker() {
    const outPath = path.join(ROOT, 'sw.js');
    const source = readSrc('sw.js');
    // Per language: its pages (index first: the SW checks it to see which languages a visitor has) + quiz data.
    const langUrls = Object.fromEntries(buildLangs().map(l => [l, [
        `./${l}/index.html`, ...ORDERED_ALL.map(slug => `./${l}/${slug}.html`), `./${l}/LICENSE-CONTENT.html`,
        ...(QUIZ_DATA_URL[l] ? [`./${QUIZ_DATA_URL[l]}`] : []),
    ]]));
    const stamped = source
        .replace(/^[ \t]*\/\/ __ASSET_URLS__.*$/m, () => Object.keys(ASSET_HASH).map(n => `  '${assetUrl(n, './')}',`).join('\n'))
        .replace('/*__LANG_URLS__*/{}', () => JSON.stringify(langUrls, null, 2))
        .replace(/__BUILD_ID__/g, BUILD_ID);
    fs.writeFileSync(outPath, stamped);
    console.log(`✓ sw.js stamped with build ID: ${BUILD_ID}`);
}

// ---------- Sitemap & robots.txt ----------
function buildSitemap() {
    const allSlugs = [...ORDERED_QUESTIONS, ...ORDERED_STATES];
    const today = BUILD_DATE;

    // For the two static pages not covered by the per-language content loop
    // (the root landing page and quiz.html), use each file's real filesystem
    // modification date instead of blanket "today" — otherwise these two
    // entries would force sitemap.xml to look different on every single
    // build, even when nothing anywhere actually changed.
    // Prefer the file's last commit date (stable across machines and CI checkouts);
    // fall back to mtime when git history isn't usable (shallow clone, uncommitted edits).
    const gitLastMod = (relPath) => {
        try {
            const cp = require('child_process');
            const git = (args) => cp.execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            if (git(['rev-parse', '--is-shallow-repository']) === 'true') return null;
            if (git(['status', '--porcelain', '--', relPath])) return null;
            const d = git(['log', '-1', '--format=%cs', '--', relPath]);
            return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
        } catch (e) { return null; }
    };
    const fileLastMod = (relPath) => {
        const fromGit = gitLastMod(relPath);
        if (fromGit) return fromGit;
        try {
            return fs.statSync(path.join(ROOT, relPath)).mtime.toISOString().slice(0, 10);
        } catch (e) {
            return today; // file missing/unreadable — fall back safely
        }
    };
    const rootIndexDate = fileLastMod('index.html');
    const quizHtmlDate = fileLastMod('quiz.html');

    // Priority map: index and question sets are most important
    const priority = (slug) => {
        if (slug === 'index') return '1.0';
        if (slug.startsWith('questions-')) return '0.9';
        return '0.7'; // state pages
    };
    const changefreq = (slug) => slug.startsWith('questions-') ? 'monthly' : 'yearly';

    let urls = '';

    // Landing page
    urls += `
  <url>
    <loc>${SITE_BASE_URL}/</loc>
    ${enabledLangs().map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/index.html"/>`).join('\n    ')}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/index.html"/>
    <lastmod>${rootIndexDate}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
  </url>`;

    // Quiz page — high priority, it's a key feature page
    urls += `
  <url>
    <loc>${SITE_BASE_URL}/quiz.html</loc>
    <lastmod>${quizHtmlDate}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.95</priority>
  </url>`;

    // Privacy policy & Impressum (one page, all languages as tabs)
    urls += `
  <url>
    <loc>${SITE_BASE_URL}/privacy.html</loc>
    <lastmod>${fileLastMod('privacy.html')}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
  </url>`;

    // Per-language index pages
    for (const lang of buildLangs()) {
        const indexDate = PAGE_LASTMOD.get(`${lang}/index.html`) || today;
        urls += `
  <url>
    <loc>${SITE_BASE_URL}/${lang}/index.html</loc>
    ${buildLangs().map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/index.html"/>`).join('\n    ')}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/index.html"/>
    <lastmod>${indexDate}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.95</priority>
  </url>`;
    }

    // Content pages — one <url> entry per language per slug, each carrying
    // the full set of hreflang alternates so search engines know every
    // language version of every page exists.
    const ALL_LANGS = enabledLangs();
    for (const slug of allSlugs) {
        const p = priority(slug);
        const cf = changefreq(slug);
        for (const lang of ALL_LANGS) {
            const altLinks = ALL_LANGS
                .map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE_BASE_URL}/${l}/${slug}.html"/>`)
                .join('\n');
            const pageDate = PAGE_LASTMOD.get(`${lang}/${slug}.html`) || today;
            urls += `
  <url>
    <loc>${SITE_BASE_URL}/${lang}/${slug}.html</loc>
${altLinks}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_BASE_URL}/en/${slug}.html"/>
    <lastmod>${pageDate}</lastmod>
    <changefreq>${cf}</changefreq>
    <priority>${p}</priority>
  </url>`;
        }
    }

    // Only rewrite sitemap.xml if it actually differs from what's on disk —
    // same reasoning as the HTML pages: a file with no real changes
    // shouldn't get touched just because the build ran on a new day.
    const sitemapPath = path.join(ROOT, 'sitemap.xml');
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>`;

    const normalize = (s) => s.replace(/\r\n/g, '\n');
    const existingSitemap = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, 'utf8') : null;
    if (existingSitemap && normalize(existingSitemap) === normalize(sitemap)) {
        console.log('· sitemap.xml unchanged');
    } else {
        fs.writeFileSync(sitemapPath, sitemap);
        console.log('✓ sitemap.xml written');
    }

    // robots.txt
    const robots = `User-agent: *
Allow: /

Sitemap: ${SITE_BASE_URL}/sitemap.xml
`;
    fs.writeFileSync(path.join(ROOT, 'robots.txt'), robots);
    console.log('✓ robots.txt written');
}

// A locale file can carry the language's own tables (ui, titles, indexIntro, indexHeadings,
// a11y, stateSubheadings, stateIntros, metaDesc); merge them into the shared tables.
function mergeLocaleTables() {
    const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    for (const [code, loc] of Object.entries(LOCALES)) {
        if (loc.ui) UI[code] = loc.ui;
        if (loc.titles) TITLES[code] = loc.titles;
        if (loc.indexIntro) INDEX_INTRO[code] = loc.indexIntro;
        if (loc.indexHeadings) INDEX_HEADINGS[code] = loc.indexHeadings;
        if (loc.a11y) A11Y[code] = loc.a11y;
        if (loc.stateSubheadings) STATE_SUBHEADING_LABELS[code] = loc.stateSubheadings;
        if (loc.stateIntros) {
            for (const [slug, text] of Object.entries(loc.stateIntros)) (STATE_INTROS[slug] = STATE_INTROS[slug] || {})[code] = text;
        }
        if (loc.metaDesc) {
            META_DESC_TEMPLATES[code] = {
                index: loc.metaDesc.index,
                range: (a, b) => fill(loc.metaDesc.range, { a, b }),
                state: (t) => fill(loc.metaDesc.state, { t }),
                other: loc.metaDesc.other ? (t) => fill(loc.metaDesc.other, { t }) : null,
            };
        }
    }
}
mergeLocaleTables();

// After building: a phrase that matched a page but has no translation for that language
// would leave English on the page (error); phrases no page uses any more are only reported.
function reportPhraseCoverage() {
    let bad = 0;
    const used = new Set();
    for (const [lang, hits] of Object.entries(PHRASE_HITS)) {
        for (const i of hits) {
            used.add(i);
            if (LOCALES[lang].phrases[i] == null) {
                bad++;
                console.error(`✗ [${lang}] phrase ${i} is used on pages but untranslated: ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'phrases.json'), 'utf8'))[i].en)}`);
            }
        }
    }
    const unused = PHRASES.length - used.size;
    console.log(`✓ phrase table: ${used.size} of ${PHRASES.length} phrases used by pages${unused ? ` (${unused} no longer match any page)` : ''}`);
    if (process.argv.includes('--phrase-stats')) {
        console.log('  used ids: ' + [...used].sort((a, b) => a - b).join(' '));
    }
    if (bad) process.exit(1);
}

function runLanguageChecks() {
    const ctx = { LANGS, UI, TITLES, STATE_INTROS, META_DESCS, META_DESC_TEMPLATES, A11Y,
        STATE_SUBHEADING_LABELS, INDEX_INTRO, INDEX_HEADINGS, STR, PHRASES, LOCALES, DICT,
        ORDERED_ALL, STATE_EXPLANATIONS, STATE_QUESTIONS };
    const report = process.argv.includes('--report');
    const result = checkLanguages(ctx, { all: report });
    let bad = 0;
    for (const [code, problems] of Object.entries(result)) {
        if (report) {
            console.log(`\n[${code}] ${LANGS[code].enabled ? 'enabled' : 'DISABLED'} — ${problems.length ? problems.length + ' gaps' : 'complete'}`);
            problems.forEach(p => console.log('  ✗ ' + p));
        } else if (problems.length) {
            bad += problems.length;
            console.error(`\n✗ Language "${code}" is enabled but incomplete:`);
            problems.forEach(p => console.error('  - ' + p));
        }
    }
    if (report) process.exit(0);
    if (bad) { console.error('\nFix the gaps above or set enabled:false for that language in languages.js.'); process.exit(1); }
}

function main() {
    runLanguageChecks();
    generateQuizData();       // before the assets: quiz.js carries the hashed URL of each language's quiz data
    writeQuizLangData();
    buildAssets();
    console.log('Building bilingual site...\n');
    for (const lang of buildLangs()) {
        console.log(`[${lang}]`);
        buildLang(lang);
    }
    // Pages runs Jekyll on purpose (no .nojekyll): _config.yml `exclude` keeps sources/ off the site.
    // None of the generated files has front matter, so Jekyll copies them through untouched.
    if (fs.existsSync(path.join(ROOT, '.nojekyll'))) fs.unlinkSync(path.join(ROOT, '.nojekyll'));
    // Also copy favicon.ico to the site root — browsers automatically
    // request /favicon.ico at the domain root as a legacy fallback,
    // regardless of the <link rel="icon"> tags in <head>. Having it there
    // too silences that (harmless but noisy) 404 in the console.
    const faviconSrc = path.join(ROOT, 'icons', 'favicon.ico');
    const faviconDest = path.join(ROOT, 'favicon.ico');
    if (fs.existsSync(faviconSrc)) {
        fs.copyFileSync(faviconSrc, faviconDest);
        console.log('✓ favicon.ico copied to site root');
    }

    console.log('[static pages]');
    stampStaticPages();
    reportPhraseCoverage();
    buildSitemap();
    generateSearchIndex();
    stampServiceWorker();
    console.log('\nDone. Commit and push the `html` branch, then enable GitHub Pages.');
}

main();
