/**
 * lib/seo.js - meta descriptions and the FAQ structured data of a page.
 * Moved out of build.js unchanged; build.js imports it.
 */
const { UI } = require('./data/ui');
const { META_DESCS, META_DESC_TEMPLATES } = require('./data/seo');

// ---------- SEO helpers ----------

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

module.exports = { buildMetaDesc, buildFaqSchema };
