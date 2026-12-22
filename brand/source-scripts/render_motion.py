"""Renders every Seki animation frame by frame, then encodes MP4 (light, dark) and transparent WebM (black, white).
Run: python3 -I render_motion.py   (needs cairosvg, fonttools, ffmpeg with libx264 and libvpx-vp9)
"""
import os, sys, subprocess, shutil, math
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cairosvg
import sekilib as b, motion as m

FPS = 60
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'motion')
TMP = '/tmp/seki_frames'
INKS = {'black': (b.INK, b.GRAPHITE, b.PAPER), 'white': (b.WHITE, b.ASH, b.INK)}

def svg(w, h, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{body}</svg>'

# ---------- scenes: each returns (width, height, duration, frame_fn(t, ink, soft) -> svg body)
def scene_mark():
    W = H = 1080; s = 540 / b.MARK_W
    x, y = (W - 540) / 2, (H - b.MARK_H * s) / 2
    return W, H, 3.0, lambda t, ink, soft: m.place(x, y, s, m.mark_local(m.mark_state(t), ink))

def lockup_layout(H=150):
    s = H / b.MARK_H; gap = 0.3 * H
    letters, tf, ww = m.wordmark_letters(0, 0, H)
    return s, gap, ww

T_LETTERS = m.MARK_END + 0.16
T_TAG = T_LETTERS + 4 * m.LETTER_STEP + 0.20
TAG_DUR = 0.45

def letters_body(t, t0, x, y, H, ink):
    letters, tf, ww = m.wordmark_letters(x, y, H)
    out = []
    for i, d in enumerate(letters):
        s0 = t0 + i * m.LETTER_STEP
        p = m.prog(t, s0, s0 + m.LETTER_STEP, m.EASE_OUT) if t > s0 else 0.0
        if p <= 0: continue
        dy = (1 - p) * m.LETTER_RISE * H
        out.append(f'<g transform="translate(0 {dy:.3f})" opacity="{p:.4f}"><path transform="{tf}" d="{d}" fill="{ink}"/></g>')
    return ''.join(out)

def scene_lockup():
    W, Hc = 1920, 1080; H = 150
    s, gap, ww = lockup_layout(H)
    total = b.MARK_W * s + gap + ww
    x0 = (W - total) / 2; y0 = (Hc - H) / 2 - 40
    tag_text = 'A checkpoint between AI agents and their tools.'
    th = 34
    _, tw = b.wordmark(0, 0, th, text=tag_text)
    def f(t, ink, soft):
        body = m.place(x0, y0, s, m.mark_local(m.mark_state(t), ink, w=4.2))
        body += letters_body(t, T_LETTERS, x0 + b.MARK_W * s + gap, y0, H, ink)
        if t > T_TAG:
            p = m.prog(t, T_TAG, T_TAG + TAG_DUR, m.EASE_OUT)
            path, _ = b.wordmark((W - tw) / 2, y0 + H + 96 + (1 - p) * 10, th, text=tag_text, fill=soft)
            body += f'<g opacity="{p:.4f}">{path}</g>'
        return body
    return W, Hc, 5.0, f

def scene_wordmark():
    W, Hc = 1920, 1080; H = 200
    _, _, ww = m.wordmark_letters(0, 0, H)
    x, y = (W - ww) / 2, (Hc - H) / 2
    return W, Hc, 2.0, lambda t, ink, soft: letters_body(t, 0.0, x, y, H, ink)

SPLASH_SPEED, SPLASH_HOLD, SPLASH_FADE = 0.55, 0.34, 0.25
def scene_splash():
    W, Hc = 1080, 1920; mw = 420; s = mw / b.MARK_W
    x, y = (W - mw) / 2, (Hc - b.MARK_H * s) / 2
    end = m.MARK_END * SPLASH_SPEED; f0 = end + SPLASH_HOLD; f1 = f0 + SPLASH_FADE
    cx, cy = W / 2, Hc / 2
    def f(t, ink, soft):
        inner = m.mark_local(m.mark_state(t, SPLASH_SPEED), ink)
        if t <= f0: return m.place(x, y, s, inner)
        p = m.prog(t, f0, f1, m.EASE_IO)
        k = 1 - 0.04 * p
        return f'<g transform="translate({cx} {cy}) scale({k:.5f}) translate({-cx} {-cy})">{m.place(x, y, s, inner, opacity=1 - p)}</g>'
    return W, Hc, f1 + 0.05, f

# held-call loop (product UI): steps one after another, seamless loop
LOOP = {'drop': (0.00, 0.48), 'pulse': (0.60, 1.40), 'exit': (1.70, 2.30)}
LOOP_LEN = 3.0
BREATHE = 0.6        # the held call dims to 40% and back once
m.check_sequential(LOOP)
def loop_state(t):
    full = dict(base=1, post=1, arm=1, angle=0.0, dot_y=7.0, dot_o=0.0)
    s0, e0 = LOOP['drop']
    full['dot_y'] = m.DOT_FROM_Y + (7 - m.DOT_FROM_Y) * m.prog(t, s0, e0, m.EASE_OUT) if t > s0 else m.DOT_FROM_Y
    full['dot_o'] = m.prog(t, s0, s0 + (e0 - s0) * m.DOT_FADE_SHARE, m.EASE_FADE) if t > s0 else 0.0
    ring = None                      # no ring: a ring would cross the barrier, so the held call breathes instead
    ps, pe = LOOP['pulse']; mul = 1.0
    if ps < t < pe:
        p = (t - ps) / (pe - ps); mul = 1 - BREATHE * (0.5 - 0.5 * math.cos(2 * math.pi * p))
    xs, xe = LOOP['exit']; dot_x = 32.0
    if t > xs:
        p = m.prog(t, xs, xe, m.EASE_IO); dot_x = 32 + 24 * p
        mid = xs + (xe - xs) * 0.5
        mul = 1 - (m.prog(t, mid, xe, m.EASE_FADE) if t > mid else 0)
    return full, ring, dot_x, mul
def scene_loop():
    W = H = 1080; s = 540 / b.MARK_W
    x, y = (W - 540) / 2, (H - b.MARK_H * s) / 2
    def f(t, ink, soft):
        st, ring, dx, mul = loop_state(t)
        return m.place(x, y, s, m.mark_local(st, ink, dot_x=dx, dot_o_mul=mul, ring=ring))
    return W, H, LOOP_LEN, f

SCENES = {'seki-logo-mark': scene_mark, 'seki-logo-lockup-reveal': scene_lockup, 'seki-wordmark': scene_wordmark,
          'seki-app-splash': scene_splash, 'seki-held-call-loop': scene_loop}

def frame_svg(name, i, inkname):
    W, H, dur, f = SCENES[name]()
    ink, soft, _ = INKS[inkname]
    return svg(W, H, f(i / FPS, ink, soft))

def render(job):
    name, i, inkname = job
    p = f'{TMP}/{name}/{inkname}/{i:04d}.png'
    cairosvg.svg2png(bytestring=frame_svg(name, i, inkname).encode(), write_to=p)
    return p

def encode(name, n):
    os.makedirs(OUT, exist_ok=True)
    W, H, dur, _ = SCENES[name]()
    for inkname, (ink, soft, bg) in INKS.items():
        src = f'{TMP}/{name}/{inkname}/%04d.png'
        mode = 'light' if inkname == 'black' else 'dark'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={bg}:s={W}x{H}:r={FPS}',
                        '-framerate', str(FPS), '-i', src, '-filter_complex', '[0][1]overlay=shortest=1,format=yuv420p',
                        '-c:v', 'libx264', '-crf', '14', '-preset', 'slow', '-movflags', '+faststart', '-r', str(FPS),
                        f'{OUT}/{name}-{mode}.mp4'], check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', src,
                        '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '24', '-row-mt', '1',
                        '-auto-alt-ref', '0', f'{OUT}/{name}-transparent-{inkname}.webm'], check=True)

if __name__ == '__main__':
    only = sys.argv[1:] or list(SCENES)
    jobs = []
    for name in only:
        W, H, dur, _ = SCENES[name]()
        n = round(dur * FPS)
        for ink in INKS:
            d = f'{TMP}/{name}/{ink}'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
            jobs += [(name, i, ink) for i in range(n)]
    with Pool(4) as pool:
        for k, _ in enumerate(pool.imap_unordered(render, jobs, chunksize=8)):
            if k % 200 == 0: print('frames', k, '/', len(jobs), flush=True)
    for name in only:
        W, H, dur, _ = SCENES[name](); encode(name, round(dur * FPS)); print('encoded', name, flush=True)
