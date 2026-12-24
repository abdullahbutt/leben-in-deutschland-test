"""Make the page logo from icons/1254.png: icons/logo-96.webp (headers) and icons/logo-256.webp (large).

The app icons have solid black corners (fine for home screens, ugly on a light page). This cuts the
corners out so they are transparent. Run it again only if the icon changes: python tools/make-logo.py
Needs Pillow.
"""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ICONS = Path(__file__).resolve().parent.parent / 'icons'
src = Image.open(ICONS / '1254.png').convert('RGB')
w, h = src.size

# Everything black that is connected to a corner is outside the logo.
marker = (255, 0, 255)
filled = src.copy()
for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
    ImageDraw.floodfill(filled, corner, marker, thresh=70)
diff = ImageChops.difference(filled, Image.new('RGB', src.size, marker)).convert('L')
mask = diff.point(lambda v: 255 if v else 0)
mask = mask.filter(ImageFilter.MinFilter(7))  # trim the dark fringe of the edge

logo = src.convert('RGBA')
logo.putalpha(mask)
logo = logo.crop(mask.getbbox())
for size in (96, 256):
    out = ICONS / f'logo-{size}.webp'
    logo.resize((size, size), Image.LANCZOS).save(out, quality=88, method=6)
    print(out.name, out.stat().st_size, 'bytes')
