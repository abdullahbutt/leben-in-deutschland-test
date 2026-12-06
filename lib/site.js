/**
 * lib/site.js - site URLs, analytics token and the canonical page order.
 * Moved out of build.js unchanged; build.js imports it.
 */

const GITHUB_URL = 'https://github.com/abdullahbutt/leben-in-deutschland-test';
const PAYPAL_URL = 'https://paypal.me/abdullahbuttde';
const WORDFEATHER_URL = 'https://wordfeather.com/dictionary.html';
const BAMF_CATALOG_URL = 'https://www.bamf.de/SharedDocs/Anlagen/DE/Integration/Einbuergerung/gesamtfragenkatalog-lebenindeutschland.html';
const BAMF_TEST_CENTER_URL = 'https://oet.bamf.de/ords/oetut/f?p=514:1::::::';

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

module.exports = { GITHUB_URL, PAYPAL_URL, WORDFEATHER_URL, BAMF_CATALOG_URL, BAMF_TEST_CENTER_URL, SITE_BASE_URL, OG_IMAGE_URL, CLOUDFLARE_ANALYTICS_TOKEN, ORDERED_QUESTIONS, ORDERED_STATES, ORDERED_ALL };
