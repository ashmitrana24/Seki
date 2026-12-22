"""Exports Seki animations as Lottie JSON (bodymovin 5.7), from the same timeline as the videos.
Files: seki-logo-mark, seki-logo-lockup-reveal, seki-held-call-loop, each in -black (for light UIs) and -white (for dark UIs).
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sekilib as b, motion as m
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen
import render_motion as rm

FPS = 60
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'motion', 'lottie')
OX, OY = 2.25, -3.4                                # mark-local offset (same as sekilib.mark)

def rgb(h): h = h.lstrip('#'); return [round(int(h[i:i+2], 16) / 255, 4) for i in (0, 2, 4)] + [1]
def st(v): return {'a': 0, 'k': v}
def kfs(points):
    """points: [(t_seconds, value, ease_to_next or None)] -> animated property."""
    out = []
    for idx, (t, v, ease) in enumerate(points):
        k = {'t': round(t * FPS, 3), 's': v if isinstance(v, list) else [v]}
        if ease is None and idx < len(points) - 1:
            ease = (0, 0, 1, 1)            # every keyframe but the last needs easing handles; this is a plain hold/linear
        if ease:
            x1, y1, x2, y2 = ease
            k['o'] = {'x': [x1], 'y': [y1]}; k['i'] = {'x': [x2], 'y': [y2]}
        out.append(k)
    return {'a': 1, 'k': out}
def tr(): return {'ty': 'tr', 'p': st([0, 0]), 'a': st([0, 0]), 's': st([100, 100]), 'r': st(0), 'o': st(100), 'sk': st(0), 'sa': st(0)}
def line(p0, p1): return {'ty': 'sh', 'ks': st({'i': [[0, 0], [0, 0]], 'o': [[0, 0], [0, 0]], 'v': [p0, p1], 'c': False})}
def stroke(c, w): return {'ty': 'st', 'c': st(rgb(c)), 'o': st(100), 'w': st(w), 'lc': 2, 'lj': 2, 'ml': 4}
def fill(c): return {'ty': 'fl', 'c': st(rgb(c)), 'o': st(100), 'r': 1}
def layer(ind, nm, shapes, op, p, s, a=(0, 0), r=None, o=None):
    return {'ddd': 0, 'ind': ind, 'ty': 4, 'nm': nm, 'sr': 1, 'ao': 0, 'bm': 0, 'ip': 0, 'op': op, 'st': 0,
            'ks': {'o': o or st(100), 'r': r or st(0), 'p': st([p[0], p[1], 0]), 'a': st([a[0], a[1], 0]), 's': st([s*100, s*100, 100])},
            'shapes': shapes}
def trim(step, speed=1.0, t0=0.0):
    s0, e0 = m.MARK_STEPS[step]
    return {'ty': 'tm', 's': st(0), 'o': st(0), 'm': 1,
            'e': kfs([(t0 + s0*speed, 0, m.EASE_OUT), (t0 + e0*speed, 100, None)])}
def P(x, y): return [round(x + OX, 4), round(y + OY, 4)]

def mark_layers(x, y, s, ink, op, w=b.W, speed=1.0, t0=0.0, start_ind=1, animate=True, dot_layer=None):
    """Mark build as Lottie layers. (x, y) = top-left of the mark's tight box on the canvas."""
    L = []
    def grp(shapes, nm): return {'ty': 'gr', 'nm': nm, 'it': shapes + [tr()]}
    tb = [trim('base', speed, t0)] if animate else []
    L.append(layer(start_ind, 'base', [grp([line(P(8, 38), P(0, 38)), line(P(8, 38), P(16, 38))] + tb + [stroke(ink, w)], 'base')], op, (x, y), s))
    tp = [trim('post', speed, t0)] if animate else []
    L.append(layer(start_ind+1, 'post', [grp([line(P(8, 38), P(8, 8))] + tp + [stroke(ink, w)], 'post')], op, (x, y), s))
    piv = P(8, 16)
    ta = [trim('arm', speed, t0)] if animate else []
    rot = None
    if animate:
        s0, e0 = m.MARK_STEPS['lower']
        rot = kfs([(t0 + s0*speed, m.ARM_RAISED, m.EASE_IO), (t0 + e0*speed, 0, None)])
    L.append(layer(start_ind+2, 'arm', [grp([line(piv, P(44, 16))] + ta + [stroke(ink, w)], 'arm')], op,
                   (x + s*piv[0], y + s*piv[1]), s, a=piv, r=rot))
    return L[::-1]          # Lottie draws the first layer on top: arm, post, base

def dot_shape(): return [{'ty': 'gr', 'nm': 'dot', 'it': [{'ty': 'el', 'p': st([0, 0]), 's': st([2*b.R, 2*b.R]), 'd': 1}, fill(b.SHU), tr()]}]

def dot_build_layer(ind, x, y, s, op, speed=1.0, t0=0.0):
    s0, e0 = m.MARK_STEPS['dot']; s0, e0 = t0 + s0*speed, t0 + e0*speed
    cx = x + s*(32 + OX)
    ytop, yrest = y + s*(m.DOT_FROM_Y + OY), y + s*(7 + OY)
    pos = kfs([(s0, [cx, ytop, 0], m.EASE_OUT), (e0, [cx, yrest, 0], None)])
    fade_end = s0 + (e0 - s0) * m.DOT_FADE_SHARE
    op_k = kfs([(0, 0, None), (s0, 0, m.EASE_FADE), (fade_end, 100, None)])
    l = layer(ind, 'held call', dot_shape(), op, (cx, yrest), s, o=op_k)
    l['ks']['p'] = pos
    return l

def doc(name, w, h, dur, layers):
    for i, l in enumerate(layers): l['ind'] = i + 1
    return {'v': '5.7.4', 'fr': FPS, 'ip': 0, 'op': round(dur * FPS), 'w': w, 'h': h, 'nm': name, 'ddd': 0, 'assets': [], 'layers': layers}

# ---------- glyphs as Lottie bezier shapes
def glyph_shapes(ch, weight='Regular'):
    f = TTFont(b.FONT_DIR + f'InterDisplay-{weight}.otf'); gs = f.getGlyphSet(); g = f.getBestCmap()[ord(ch)]
    rec = RecordingPen(); gs[g].draw(rec)
    contours, cur = [], None
    for op, args in rec.value:
        if op == 'moveTo':
            cur = {'v': [list(args[0])], 'i': [[0, 0]], 'o': [[0, 0]]}
        elif op == 'lineTo':
            cur['v'].append(list(args[0])); cur['i'].append([0, 0]); cur['o'].append([0, 0])
        elif op == 'curveTo':
            (c1, c2, p) = args; last = cur['v'][-1]
            cur['o'][-1] = [c1[0] - last[0], c1[1] - last[1]]
            cur['v'].append(list(p)); cur['i'].append([c2[0] - p[0], c2[1] - p[1]]); cur['o'].append([0, 0])
        elif op in ('closePath', 'endPath'):
            if len(cur['v']) > 1 and cur['v'][-1] == cur['v'][0]:     # merge closing point into the first
                cur['i'][0] = cur['i'][-1]; cur['v'].pop(); cur['i'].pop(); cur['o'].pop()
            contours.append(cur); cur = None
    flip = lambda pts: [[round(px, 3), round(-py, 3)] for px, py in pts]
    return [{'ty': 'sh', 'ks': st({'v': flip(c['v']), 'i': flip(c['i']), 'o': flip(c['o']), 'c': True})} for c in contours]

def letters_layers(x, y, H, ink, t0, op):
    from fontTools.ttLib import TTFont
    f = TTFont(b.FONT_DIR + 'InterDisplay-Regular.otf'); hmtx = f['hmtx']; cmap = f.getBestCmap()
    _, (x0, y0, x1, y1), upm = b.wordmark_path('seki')
    gsc = H / (y1 - y0); cx = 0; out = []
    for i, ch in enumerate('seki'):
        s0 = t0 + i * m.LETTER_STEP; e0 = s0 + m.LETTER_STEP
        px, py = x - x0*gsc + cx*gsc, y - y0*gsc
        shapes = [{'ty': 'gr', 'nm': ch, 'it': glyph_shapes(ch) + [fill(ink), tr()]}]
        l = layer(0, f'letter {ch}', shapes, op, (px, py), gsc,
                  o=kfs([(0, 0, None), (s0, 0, m.EASE_OUT), (e0, 100, None)]))
        l['ks']['p'] = kfs([(s0, [px, py + m.LETTER_RISE*H, 0], m.EASE_OUT), (e0, [px, py, 0], None)])
        out.append(l)
        cx += hmtx[cmap[ord(ch)]][0] + (-0.005) * upm
    return out

def build(inkname):
    ink = b.INK if inkname == 'black' else b.WHITE
    docs = {}
    # logo mark, 1080x1080, same placement as the video
    s = 540 / b.MARK_W; x, y = 270, (1080 - b.MARK_H*s) / 2; op = 180
    docs['seki-logo-mark'] = doc('seki-logo-mark', 1080, 1080, 3.0, [dot_build_layer(0, x, y, s, op)] + mark_layers(x, y, s, ink, op))
    # lockup reveal (mark + wordmark), 1920x1080
    H = 150; s2, gap, ww = rm.lockup_layout(H); total = b.MARK_W*s2 + gap + ww
    x2, y2 = (1920 - total) / 2, (1080 - H) / 2 - 40; op2 = 300
    lay = letters_layers(x2 + b.MARK_W*s2 + gap, y2, H, ink, rm.T_LETTERS, op2)[::-1]
    docs['seki-logo-lockup-reveal'] = doc('seki-logo-lockup-reveal', 1920, 1080, 5.0,
        lay + [dot_build_layer(0, x2, y2, s2, op2)] + mark_layers(x2, y2, s2, ink, op2, w=4.2))
    # held-call loop
    op3 = round(rm.LOOP_LEN * FPS)
    ds, de = rm.LOOP['drop']; ps, pe = rm.LOOP['pulse']; xs, xe = rm.LOOP['exit']
    cx = x + s*(32 + OX); ytop, yrest = y + s*(m.DOT_FROM_Y + OY), y + s*(7 + OY)
    pos = kfs([(ds, [cx, ytop, 0], m.EASE_OUT), (de, [cx, yrest, 0], None), (xs, [cx, yrest, 0], m.EASE_IO), (xe, [cx + 24*s, yrest, 0], None)])
    mid = (ps + pe) / 2; xmid = xs + (xe - xs) * 0.5
    opk = kfs([(0, 0, None), (ds, 0, m.EASE_FADE), (ds + (de-ds)*m.DOT_FADE_SHARE, 100, None),
               (ps, 100, m.EASE_IO), (mid, round(100*(1-rm.BREATHE)), m.EASE_IO), (pe, 100, None),
               (xmid, 100, m.EASE_FADE), (xe, 0, None)])
    dl = layer(0, 'held call', dot_shape(), op3, (cx, yrest), s, o=opk); dl['ks']['p'] = pos
    docs['seki-held-call-loop'] = doc('seki-held-call-loop', 1080, 1080, rm.LOOP_LEN, [dl] + mark_layers(x, y, s, ink, op3, animate=False))
    return docs

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for inkname in ('black', 'white'):
        for name, d in build(inkname).items():
            with open(f'{OUT}/{name}-{inkname}.json', 'w') as f: json.dump(d, f, separators=(',', ':'))
    print('ok', sorted(os.listdir(OUT)))
