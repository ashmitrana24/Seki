"""Builds every Seki brand asset into ../ (run: python3 -I generate.py from this folder)."""
import os, sys, json, zipfile, io
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cairosvg
from PIL import Image
import sekilib as b

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
def out(rel, data):
    path = os.path.join(ROOT, rel); os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w' if isinstance(data, str) else 'wb').write(data); return path
def png(svg_text, rel, width=None, height=None):
    out(rel, cairosvg.svg2png(bytestring=svg_text.encode(), output_width=width, output_height=height))

# ---------- mark
for name, (ink, dot) in {'seki-mark-black': (b.INK, b.SHU), 'seki-mark-white': (b.WHITE, b.SHU),
                         'seki-mark-mono-black': (b.INK, b.INK), 'seki-mark-mono-white': (b.WHITE, b.WHITE)}.items():
    s = b.svg(b.MARK_W, b.MARK_H, b.mark(0, 0, 1, ink, dot)); out(f'logo/svg/{name}.svg', s)
    png(s, f'logo/png/{name}-1024.png', width=1024)

# ---------- wordmark
for name, fill in [('seki-wordmark-black', b.INK), ('seki-wordmark-white', b.WHITE)]:
    wm, ww = b.wordmark(0, 0, 40, fill=fill)
    s = b.svg(ww, 40, wm); out(f'logo/svg/{name}.svg', s)
    png(s, f'logo/png/{name}-2000.png', width=2000)

# ---------- horizontal lockup
for name, ink in [('seki-lockup-black', b.INK), ('seki-lockup-white', b.WHITE)]:
    s = b.lockup(ink=ink); out(f'logo/svg/{name}.svg', s)
    png(s, f'logo/png/{name}-2400.png', width=2400)
png(b.lockup(ink=b.INK, bg=b.PAPER, pad=36), 'logo/png/preview-lockup-on-paper.png', width=1600)
png(b.lockup(ink=b.WHITE, bg=b.INK, pad=36), 'logo/png/preview-lockup-on-ink.png', width=1600)

# ---------- app icon: ink square, white barrier, vermilion dot
def icon_svg(size=1024, radius=0, stroke=b.W, frac=0.60):
    mw = size*frac; s = mw / b.MARK_W; mh = b.MARK_H * s
    x = (size - mw) / 2; y = (size - mh) / 2 + size*0.01
    return b.svg(size, size, f'<rect width="{size}" height="{size}" rx="{radius}" fill="{b.INK}"/>' + b.mark(x, y, s, b.WHITE, b.SHU, stroke))
out('icon/app-icon.svg', icon_svg()); out('icon/app-icon-rounded.svg', icon_svg(radius=230))
for px in (1024, 512, 192):
    png(icon_svg(), f'icon/app-icon-{px}.png', px, px)
    png(icon_svg(radius=230), f'icon/app-icon-rounded-{px}.png', px, px)
png(icon_svg(), 'icon/apple-touch-icon-180.png', 180, 180)
fav = icon_svg(size=64, radius=14, stroke=6.2, frac=0.78)
out('icon/favicon.svg', fav)
for px in (16, 32, 48): png(fav, f'icon/favicon-{px}.png', px, px)
Image.open(io.BytesIO(cairosvg.svg2png(bytestring=fav.encode(), output_width=256, output_height=256))).save(
    os.path.join(ROOT, 'icon/favicon.ico'), sizes=[(16,16),(32,32),(48,48)])

# ---------- social card 1200x630 (text outlined, so no font needed)
H = 110; s = H / b.MARK_H; gap = 34
wm, ww = b.wordmark(0, 0, H, fill=b.WHITE); total = b.MARK_W*s + gap + ww
x0 = (1200 - total) / 2; y0 = 220
tag, tw = b.wordmark(0, 0, 1, text='x')  # probe unused
line, lw = (lambda t: (t[0], t[1]))(b.wordmark(0, 0, 24, text='A checkpoint between AI agents and their tools.', fill=b.ASH))
line, lw = b.wordmark((1200 - lw)/2, 430, 24, text='A checkpoint between AI agents and their tools.', fill=b.ASH)
card = b.svg(1200, 630, b.mark(x0, y0, s, b.WHITE, b.SHU, 4.2) + b.wordmark(x0 + b.MARK_W*s + gap, y0, H, fill=b.WHITE)[0] + line, b.INK)
out('social/og-card-1200x630.svg', card); png(card, 'social/og-card-1200x630.png', 1200, 630)

# ---------- tokens
tokens = {
  "color": {
    "ink": {"value": b.INK, "use": "text, mark, dark surfaces"},
    "paper": {"value": b.PAPER, "use": "light surfaces"},
    "graphite": {"value": b.GRAPHITE, "use": "secondary text on paper"},
    "ash": {"value": b.ASH, "use": "secondary text on ink"},
    "line-light": {"value": b.LINE_L, "use": "hairlines on paper"},
    "line-dark": {"value": b.LINE_D, "use": "hairlines on ink"},
    "shu": {"value": b.SHU, "use": "the one accent (vermilion): a call held at the checkpoint for a human"}
  },
  "font": {"display": "'Inter Display', 'Inter', system-ui, sans-serif",
           "body": "'Inter', system-ui, sans-serif",
           "mono": "'JetBrains Mono', ui-monospace, monospace",
           "kanji": "'Noto Sans JP', sans-serif"},
  "radius": {"sm": "6px", "md": "10px", "icon": "22.5%"}
}
out('tokens/tokens.json', json.dumps(tokens, indent=2) + '\n')
css = ["@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Noto+Sans+JP:wght@400&display=swap');", ":root {"]
css += [f"  --seki-{k}: {v['value']};" for k, v in tokens['color'].items()]
css += [f"  --seki-font-{k}: {v};" for k, v in tokens['font'].items()]
css += [f"  --seki-radius-{k}: {v};" for k, v in tokens['radius'].items()] + ["}"]
out('tokens/tokens.css', "\n".join(css) + "\n")

# ---------- zip (kept beside the Pawl kit, which stays untouched)
zp = os.path.join(ROOT, '..', 'seki-brand-kit.zip')
if os.path.exists(zp): os.remove(zp)
with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
    for d, _, fs in os.walk(ROOT):
        for f in fs:
            full = os.path.join(d, f)
            if '__pycache__' in full: continue
            z.write(full, os.path.join('seki-brand-kit', os.path.relpath(full, ROOT)))
print('done', ROOT)
