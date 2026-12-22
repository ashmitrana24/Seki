"""Seki motion system: one shared timeline and easing, used by every export (video, Lottie, CSS, Android).

Rule: steps never overlap. Each element starts moving only after the previous one has finished.
"""
import math
import sekilib as b

# ---- easing: CSS-compatible cubic-bezier curves
EASE_OUT  = (0.33, 1.0, 0.68, 1.0)    # draws, drops, reveals: easeOutCubic, quick start and a soft landing
EASE_IO   = (0.65, 0.0, 0.35, 1.0)    # the barrier lowering, exits: weighted, mechanical
EASE_FADE = (0.33, 0.0, 0.67, 1.0)    # plain fades

def bezier(p, t):
    """Evaluate a CSS cubic-bezier(x1,y1,x2,y2) at time fraction t (0..1)."""
    x1, y1, x2, y2 = p
    if t <= 0: return 0.0
    if t >= 1: return 1.0
    lo, hi = 0.0, 1.0
    for _ in range(40):                       # solve x(u) = t
        u = (lo + hi) / 2
        x = 3*(1-u)**2*u*x1 + 3*(1-u)*u**2*x2 + u**3
        lo, hi = (u, hi) if x < t else (lo, u)
    u = (lo + hi) / 2
    return 3*(1-u)**2*u*y1 + 3*(1-u)*u**2*y2 + u**3

def prog(t, start, end, ease=EASE_OUT):
    return bezier(ease, (t - start) / (end - start))

# ---- the logo build, in seconds (speed=1). Each tuple is (start, end).
MARK_STEPS = {
    'base': (0.00, 0.28),   # base draws out from the post's foot
    'post': (0.28, 0.60),   # post rises
    'arm':  (0.60, 0.92),   # arm draws, still raised
    'lower':(0.92, 1.36),   # arm lowers into place: the checkpoint closes
    'dot':  (1.36, 1.84),   # the call drops in and comes to rest on the barrier
}
MARK_END = 1.84
ARM_RAISED = -32.0           # degrees
DOT_FROM_Y = -14.0           # local y the dot drops from (rest is 7)
DOT_FADE_SHARE = 0.4         # dot fades in over the first 40% of its drop

def check_sequential(steps):
    items = sorted(steps.values())
    for (s0, e0), (s1, e1) in zip(items, items[1:]):
        assert s1 >= e0 - 1e-9, f'overlap: {(s0, e0)} and {(s1, e1)}'
check_sequential(MARK_STEPS)

def _line(x1, y1, x2, y2, ink, w):
    return f'<path d="M{x1:.3f} {y1:.3f}L{x2:.3f} {y2:.3f}" fill="none" stroke="{ink}" stroke-width="{w}" stroke-linecap="round"/>'

def mark_state(t, speed=1.0):
    """Geometry values of the mark at time t (seconds)."""
    st = {k: (s*speed, e*speed) for k, s_e in MARK_STEPS.items() for s, e in [s_e]}
    p = lambda k, ease=EASE_OUT: prog(t, *st[k], ease)
    dot_p = p('dot')
    s0, e0 = st['dot']
    fade_end = s0 + (e0 - s0) * DOT_FADE_SHARE
    return dict(base=p('base'), post=p('post'), arm=p('arm'),
                angle=ARM_RAISED * (1 - p('lower', EASE_IO)),
                dot_y=DOT_FROM_Y + (7 - DOT_FROM_Y) * dot_p,
                dot_o=prog(t, s0, fade_end, EASE_FADE) if t > s0 else 0.0)

def mark_local(state, ink=b.INK, dot=b.SHU, w=b.W, dot_x=32.0, dot_o_mul=1.0, ring=None):
    """SVG elements in the mark's own coordinates (before translate(2.25 -3.4))."""
    out = []
    if state['base'] > 0:
        h = 8 * state['base']
        out.append(_line(8, 38, 8 - h, 38, ink, w)); out.append(_line(8, 38, 8 + h, 38, ink, w))
    if state['post'] > 0:
        out.append(_line(8, 38, 8, 38 - 30 * state['post'], ink, w))
    if state['arm'] > 0:
        a = math.radians(state['angle']); L = 36 * state['arm']
        out.append(_line(8, 16, 8 + L*math.cos(a), 16 + L*math.sin(a), ink, w))
    o = state['dot_o'] * dot_o_mul
    if o > 0:
        out.append(f'<circle cx="{dot_x:.3f}" cy="{state["dot_y"]:.3f}" r="{b.R}" fill="{dot}" fill-opacity="{o:.4f}"/>')
    if ring:   # (radius, opacity) of the "held" pulse
        r, ro = ring
        if ro > 0:
            out.append(f'<circle cx="{dot_x:.3f}" cy="7" r="{r:.3f}" fill="none" stroke="{dot}" stroke-width="1.1" stroke-opacity="{ro:.4f}"/>')
    return ''.join(out)

def place(x, y, s, inner, opacity=1.0, extra=''):
    """Place mark-local content so its tight box's top-left lands at (x, y), scaled by s."""
    op = f' opacity="{opacity:.4f}"' if opacity < 1 else ''
    return f'<g{op} transform="translate({x:.3f} {y:.3f}) scale({s:.5f}) translate(2.25 -3.4){extra}">{inner}</g>'

# ---- wordmark letters, positioned exactly as in the static wordmark
def wordmark_letters(x, y, height, text='seki', weight='Regular', tracking=-0.005):
    from fontTools.ttLib import TTFont
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    f = TTFont(b.FONT_DIR + f'InterDisplay-{weight}.otf')
    gs, cmap, hmtx = f.getGlyphSet(), f.getBestCmap(), f['hmtx']
    _, (x0, y0, x1, y1), upm = b.wordmark_path(text, weight)
    s = height / (y1 - y0)
    letters, cx = [], 0
    for ch in text:
        g = cmap[ord(ch)]; pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (1, 0, 0, -1, cx, 0)))
        letters.append(pen.getCommands())
        cx += hmtx[g][0] + tracking * upm
    tf = f'translate({x - x0*s:.3f} {y - y0*s:.3f}) scale({s:.6f})'
    return letters, tf, (x1 - x0) * s

LETTER_STEP = 0.14     # each letter rises and fades in, one after another
LETTER_RISE = 0.14     # rise distance as a share of the wordmark height
