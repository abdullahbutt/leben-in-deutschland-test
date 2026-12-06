/**
 * lib/images.js - width/height of the .webp copies of images/*.png (written by tools/make-webp.py).
 */
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'src', 'image-sizes.json');
const IMAGE_SIZES = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};

module.exports = { IMAGE_SIZES };
