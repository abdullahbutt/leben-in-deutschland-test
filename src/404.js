// 404 page. Build writes assets/404.js.
// Theme toggle and service worker come from core.js.

// Detect language from the broken URL's path (e.g. /en/, /de/, /tr/...)
// and show a localized message + point "Back to home" at that language's homepage.
(function () {
    var STRINGS = {
        en: { title: 'Page not found', lede: "The page you're looking for doesn't exist — it may have been moved, renamed, or the link may have a typo.", home: 'Back to home', langs: 'Or jump straight to a language:' },
        de: { title: 'Seite nicht gefunden', lede: 'Die gesuchte Seite existiert nicht — sie wurde möglicherweise verschoben, umbenannt, oder der Link enthält einen Tippfehler.', home: 'Zurück zur Startseite', langs: 'Oder direkt zu einer Sprache springen:' },
        tr: { title: 'Sayfa bulunamadı', lede: 'Aradığınız sayfa mevcut değil — taşınmış, yeniden adlandırılmış olabilir veya bağlantıda bir yazım hatası olabilir.', home: 'Ana sayfaya dön', langs: 'Ya da doğrudan bir dile geçin:' },
        ru: { title: 'Страница не найдена', lede: 'Страница, которую вы ищете, не существует — возможно, она была перемещена, переименована, или в ссылке есть опечатка.', home: 'На главную', langs: 'Или перейдите сразу к языку:' },
        ur: { title: 'صفحہ نہیں ملا', lede: 'جو صفحہ آپ تلاش کر رہے ہیں وہ موجود نہیں ہے — ہو سکتا ہے اسے منتقل یا نام تبدیل کر دیا گیا ہو، یا لنک میں کوئی غلطی ہو۔', home: 'ہوم پیج پر واپس جائیں', langs: 'یا براہ راست کسی زبان پر جائیں:' },
        uk: { title: 'Сторінку не знайдено', lede: 'Сторінки, яку ви шукаєте, не існує — можливо, її перемістили, перейменували, або в посиланні є помилка.', home: 'На головну', langs: 'Або перейдіть одразу до мови:' },
        fa: { title: 'صفحه پیدا نشد', lede: 'صفحه‌ای که به دنبال آن هستید وجود ندارد — ممکن است منتقل یا تغییر نام داده شده باشد، یا پیوند اشتباه تایپی داشته باشد.', home: 'بازگشت به صفحهٔ اصلی', langs: 'یا مستقیماً به یک زبان بروید:' },
        ar: { title: 'الصفحة غير موجودة', lede: 'الصفحة التي تبحث عنها غير موجودة — ربما تم نقلها أو إعادة تسميتها، أو قد يحتوي الرابط على خطأ إملائي.', home: 'العودة إلى الصفحة الرئيسية', langs: 'أو انتقل مباشرة إلى لغة:' }
    };
    var BASE = '/';
    var path = window.location.pathname;
    var m = path.match(new RegExp('/(' + Object.keys(STRINGS).join('|') + ')/'));
    var lang = m ? m[1] : 'en';
    var s = STRINGS[lang] || STRINGS.en;

    document.getElementById('notFoundTitle').textContent = s.title;
    document.getElementById('notFoundLede').textContent = s.lede;
    document.getElementById('homeBtnLabel').textContent = s.home;
    document.getElementById('langListLabel').textContent = s.langs;
    document.getElementById('homeBtn').href = BASE + lang + '/index.html';

    if (lang === 'ur' || lang === 'ar' || lang === 'fa') {
        document.documentElement.setAttribute('dir', 'rtl');
        document.documentElement.setAttribute('lang', lang);
    }
})();
