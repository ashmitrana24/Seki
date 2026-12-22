"""Exports the Seki header logo animation as an inline SVG + CSS (no JavaScript needed to play it).
Writes ../motion/web/seki-logo-animated.html (a demo page) and ../motion/web/seki-logo-animated.snippet.html (paste-in).
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sekilib as b, motion as m

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'motion', 'web')
cb = lambda e: 'cubic-bezier({},{},{},{})'.format(*e)
OX, OY = 2.25, -3.4
def P(x, y): return f'{x+OX:.2f} {y+OY:.2f}'

def snippet(cls='seki-logo'):
    H = b.MARK_H; gap = 0.3 * H
    letters, tf, ww = m.wordmark_letters(b.MARK_W + gap, 0, H)
    W = b.MARK_W + gap + ww
    top = m.DOT_FROM_Y + OY - b.R - 1               # room above for the falling dot
    st = m.MARK_STEPS
    t_letters = m.MARK_END + 0.16
    d = lambda k: f'{st[k][0]:.2f}s'; dur = lambda k: f'{st[k][1]-st[k][0]:.2f}s'
    letter_css = ''.join(
        f'.{cls} .l{i}{{animation:{cls}-rise {m.LETTER_STEP:.2f}s {cb(m.EASE_OUT)} {t_letters + i*m.LETTER_STEP:.2f}s both}}'
        for i in range(len(letters)))
    dot_dur = st['dot'][1] - st['dot'][0]
    css = f'''<style>
/* Seki header logo animation. Steps play one after another; nothing overlaps. Total {t_letters + 4*m.LETTER_STEP:.2f}s. */
.{cls}{{display:block;width:100%;height:auto;overflow:visible;color:inherit}}
.{cls} .s{{fill:none;stroke:currentColor;stroke-width:4.2;stroke-linecap:round}}
.{cls} .dot{{fill:#F04E23}}
.{cls} .w{{fill:currentColor}}
@media (prefers-reduced-motion:no-preference){{
.{cls} .s{{stroke-dasharray:1;stroke-dashoffset:1;opacity:0}}
.{cls} .base{{animation:{cls}-draw {dur('base')} {cb(m.EASE_OUT)} {d('base')} forwards}}
.{cls} .post{{animation:{cls}-draw {dur('post')} {cb(m.EASE_OUT)} {d('post')} forwards}}
.{cls} .armline{{animation:{cls}-draw {dur('arm')} {cb(m.EASE_OUT)} {d('arm')} forwards}}
.{cls} .arm{{transform-box:fill-box;transform-origin:0% 50%;transform:rotate({m.ARM_RAISED}deg);animation:{cls}-lower {dur('lower')} {cb(m.EASE_IO)} {d('lower')} forwards}}
.{cls} .dot{{opacity:0;transform:translateY({m.DOT_FROM_Y-7:.1f}px);animation:{cls}-drop {dot_dur:.2f}s {cb(m.EASE_OUT)} {d('dot')} forwards,{cls}-fade {dot_dur*m.DOT_FADE_SHARE:.2f}s {cb(m.EASE_FADE)} {d('dot')} forwards}}
{letter_css}
}}
@keyframes {cls}-draw{{0%{{stroke-dashoffset:1;opacity:0}}1%{{opacity:1}}100%{{stroke-dashoffset:0;opacity:1}}}}
@keyframes {cls}-lower{{to{{transform:rotate(0deg)}}}}
@keyframes {cls}-drop{{to{{transform:translateY(0)}}}}
@keyframes {cls}-fade{{to{{opacity:1}}}}
@keyframes {cls}-rise{{from{{opacity:0;transform:translateY({m.LETTER_RISE*H:.2f}px)}}to{{opacity:1;transform:none}}}}
</style>'''
    paths = ''.join(f'<g class="l{i}"><path class="w" transform="{tf}" d="{p}"/></g>' for i, p in enumerate(letters))
    svg = (f'<svg class="{cls}" viewBox="-2.5 {top:.2f} {W+5:.2f} {H - top + 1:.2f}" role="img" aria-label="Seki">'
           f'<path class="s base" pathLength="1" d="M{P(8,38)}L{P(0,38)}"/><path class="s base" pathLength="1" d="M{P(8,38)}L{P(16,38)}"/>'
           f'<path class="s post" pathLength="1" d="M{P(8,38)}L{P(8,8)}"/>'
           f'<g class="arm"><path class="s armline" pathLength="1" d="M{P(8,16)}L{P(44,16)}"/></g>'
           f'<circle class="dot" cx="{32+OX:.2f}" cy="{7+OY:.2f}" r="{b.R}"/>{paths}</svg>')
    return css, svg

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    css, svg = snippet()
    open(os.path.join(OUT, 'seki-logo-animated.snippet.html'), 'w').write(f'<!-- Seki animated header logo: paste the style and the svg. Size it with a width on .seki-logo; colour follows currentColor. -->\n{css}\n{svg}\n')
    page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Seki logo animation</title>
<style>:root{{color-scheme:light dark}}body{{margin:0;min-height:100vh;display:grid;place-items:center;gap:24px;background:light-dark(#FAFAFA,#0A0A0A);color:light-dark(#0A0A0A,#FFFFFF);font:15px Inter,system-ui,sans-serif}}
.stage{{width:min(70vw,520px)}}button{{font:inherit;padding:10px 18px;border-radius:10px;border:1px solid light-dark(#E6E6E6,#262626);background:none;color:inherit;cursor:pointer}}</style>
{css}</head><body><div class="stage" id="stage">{svg}</div><button id="replay">Replay</button>
<script>{{const s=document.getElementById('stage');document.getElementById('replay').addEventListener('click',()=>{{s.innerHTML=s.innerHTML}})}}</script></body></html>'''
    open(os.path.join(OUT, 'seki-logo-animated.html'), 'w').write(page)
    print('ok')
