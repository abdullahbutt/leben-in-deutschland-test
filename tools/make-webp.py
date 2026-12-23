"""
tools/make-webp.py - writes images/<name>.webp next to every images/<name>.png for the website.

The PNGs stay (the markdown sources on GitHub show them); build.js points the site's pages and the
quiz at the .webp copies: max 800px wide (shown at most ~700px), quality 85 - about 23% of the PNG
weight. Also writes src/image-sizes.json ({ "21.webp": [w, h], ... }) so pages can reserve the space.

Run after adding or changing a question image (needs Pillow: pip install pillow), then build:
    python tools/make-webp.py && npm run build
"""
import json
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
IMAGES = os.path.join(ROOT, 'images')
MAX_W = 800

sizes = {}
for name in sorted(os.listdir(IMAGES)):
    if not name.endswith('.png') or name == 'og-image.png':  # link preview, not a question image
        continue
    src = os.path.join(IMAGES, name)
    out = os.path.join(IMAGES, name[:-4] + '.webp')
    im = Image.open(src)
    im = im.convert('RGBA' if im.mode in ('P', 'RGBA', 'LA') else 'RGB')
    if im.width > MAX_W:
        im = im.resize((MAX_W, round(im.height * MAX_W / im.width)), Image.LANCZOS)
    im.save(out, 'WEBP', quality=85, method=6)
    sizes[os.path.basename(out)] = [im.width, im.height]

for name in os.listdir(IMAGES):  # drop .webp files whose PNG is gone
    if name.endswith('.webp') and name not in sizes:
        os.remove(os.path.join(IMAGES, name))

with open(os.path.join(ROOT, 'src', 'image-sizes.json'), 'w', encoding='utf-8') as f:
    json.dump(sizes, f, indent=1, sort_keys=True)
    f.write('\n')
print(f'{len(sizes)} webp images written; src/image-sizes.json updated')
