/**
 * lib/html-utils.js - small helpers: HTML escaping, directories, slugs.
 * Moved out of build.js unchanged; build.js imports it.
 */
const fs = require('fs');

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

module.exports = { escapeHtml, ensureDir, slugFromFile };
