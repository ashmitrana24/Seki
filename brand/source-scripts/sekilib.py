"""Shared geometry for the Seki brand: checkpoint mark, wordmark (Inter Display outlines) and colours."""
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

FONT_DIR = '/usr/share/fonts/opentype/inter/'
INK, PAPER, SHU = '#0A0A0A', '#FAFAFA', '#F04E23'   # Shu: vermilion, the one accent = held for approval
GRAPHITE, ASH, LINE_L, LINE_D, WHITE = '#5C5C5C', '#A3A3A3', '#E6E6E6', '#262626', '#FFFFFF'

# ---- mark: a checkpoint boom barrier (base, post, arm) with the held call resting at the arm
W = 4.5                        # monoline stroke
R = 3.6                        # held-dot radius
MARK_W, MARK_H = 48.5, 36.85   # tight box at stroke 4.5
def mark(x=0, y=0, s=1.0, ink=INK, dot=SHU, stroke=W):
    """Mark with its top-left bounding-box corner at (x, y), scaled by s. Bottom edge is the base line."""
    d = 'M0 38H16M8 38V8M8 16H44'
    return (f'<g transform="translate({x:.3f} {y:.3f}) scale({s:.5f}) translate(2.25 -3.4)">'
            f'<path d="{d}" fill="none" stroke="{ink}" stroke-width="{stroke}" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<circle cx="32" cy="7" r="{R}" fill="{dot}"/></g>')

def wordmark_path(text='seki', weight='Regular', tracking=-0.005):
    f = TTFont(FONT_DIR + f'InterDisplay-{weight}.otf')
    gs, cmap, hmtx = f.getGlyphSet(), f.getBestCmap(), f['hmtx']
    upm = f['head'].unitsPerEm
    pen, bp = SVGPathPen(gs), BoundsPen(gs)
    x = 0
    for ch in text:
        g = cmap[ord(ch)]; t = (1, 0, 0, -1, x, 0)
        gs[g].draw(TransformPen(pen, t)); gs[g].draw(TransformPen(bp, t))
        x += hmtx[g][0] + tracking * upm
    return pen.getCommands(), bp.bounds, upm

def wordmark(x, y, height, text='seki', weight='Regular', fill=INK):
    """Wordmark whose tight box (top of k to baseline) is `height` tall, top-left at (x, y)."""
    d, (x0, y0, x1, y1), _ = wordmark_path(text, weight)
    s = height / (y1 - y0)
    return (f'<path transform="translate({x - x0*s:.3f} {y - y0*s:.3f}) scale({s:.6f})" d="{d}" fill="{fill}"/>',
            (x1 - x0) * s)

def svg(w, h, body, bg=None):
    rect = f'<rect width="{w:.2f}" height="{h:.2f}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.2f} {h:.2f}" width="{w:.2f}" height="{h:.2f}">{rect}{body}</svg>\n'

def lockup(ink=INK, dot=SHU, weight='Regular', bg=None, pad=0, stroke=4.2):
    """Mark and wordmark share the same height: the barrier's base sits on the text baseline."""
    H = 40.0
    s = H / MARK_H
    gap = 12
    wm, ww = wordmark(pad + MARK_W*s + gap, pad, H, weight=weight, fill=ink)
    w = pad*2 + MARK_W*s + gap + ww
    return svg(w, H + pad*2, mark(pad, pad, s, ink, dot, stroke) + wm, bg)
