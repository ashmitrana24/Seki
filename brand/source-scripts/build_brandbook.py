"""Builds ../brand-book/index.html, the Seki brand book page, with the real logo SVGs inline."""
import os, sys, html
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sekilib as b, motion as m, render_motion as rm, web_export as we
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))

def inline(svgtext, cls=''):
    return svgtext.replace('<svg ', f'<svg class="{cls}" role="img" aria-label="Seki logo" ', 1).replace(' width="', ' data-w="').replace(' height="', ' data-h="')
lock_ink = inline(b.lockup(ink=b.WHITE), 'lock')
lock_paper = inline(b.lockup(ink=b.INK), 'lock')
mark_big = inline(b.svg(b.MARK_W+8, b.MARK_H+8, b.mark(4, 4, 1, 'currentColor', b.SHU)), 'markbig')
mark_cur = lambda cls: inline(b.svg(b.MARK_W, b.MARK_H, b.mark(0, 0, 1, 'currentColor', b.SHU)), cls)
def icon(radius, cls, size=1024, stroke=b.W, frac=0.60):
    mw=size*frac; s=mw/b.MARK_W; mh=b.MARK_H*s; x=(size-mw)/2; y=(size-mh)/2+size*0.01
    return inline(b.svg(size,size,f'<rect width="{size}" height="{size}" rx="{radius}" fill="{b.INK}"/>'+b.mark(x,y,s,b.WHITE,b.SHU,stroke)), cls)
fav = icon(14, 'fav', 64, 6.2, 0.78)
dm = lambda body, w=b.MARK_W, h=b.MARK_H, extra='': inline(b.svg(w, h, extra+body), 'dm')
dont_colour = dm(b.mark(0,0,1,b.SHU,b.SHU))
dont_rotate = dm(f'<g transform="rotate(-25 24 18)">{b.mark(0,0,1,b.INK,b.SHU)}</g>', 60, 50)
dont_grad = dm(b.mark(0,0,1,'url(#g)','url(#g)'), extra='<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#06b6d4"/></linearGradient></defs>')
dont_nodot = dm(b.mark(0,0,1,b.INK,'none'))

round2 = [
  ("Seki","Japanese 関","A road checkpoint where travellers passed only with a permit.","Picked"),
  ("Dwarpal","Sanskrit द्वारपाल","The guardian at a temple door who decides who enters.","Runner-up"),
  ("Pratihar","Sanskrit प्रतिहार","The royal doorkeeper who announces visitors so the king can decide.",""),
  ("Pawl","English","The catch on a ratchet that holds motion until it's lifted.","First round pick"),
]
hdr_css, hdr_svg = we.snippet('hdr')
cbz = lambda e: 'cubic-bezier({},{},{},{})'.format(*e)
L = rm.LOOP; LL = rm.LOOP_LEN; pc = lambda t: f'{100*t/LL:.2f}%'
loop_css = (f'@media (prefers-reduced-motion:no-preference){{.loopdot{{animation:lmove {LL}s linear infinite,lfade {LL}s linear infinite}}}}'
  f'@keyframes lmove{{0%{{transform:translate(0,{m.DOT_FROM_Y-7}px);animation-timing-function:{cbz(m.EASE_OUT)}}}'
  f'{pc(L["drop"][1])}{{transform:translate(0,0)}}{pc(L["exit"][0])}{{transform:translate(0,0);animation-timing-function:{cbz(m.EASE_IO)}}}'
  f'{pc(L["exit"][1])},100%{{transform:translate(24px,0)}}}}'
  f'@keyframes lfade{{0%{{opacity:0;animation-timing-function:{cbz(m.EASE_FADE)}}}{pc(L["drop"][0]+(L["drop"][1]-L["drop"][0])*m.DOT_FADE_SHARE)}{{opacity:1}}'
  f'{pc(L["pulse"][0])}{{opacity:1;animation-timing-function:{cbz(m.EASE_IO)}}}{pc((L["pulse"][0]+L["pulse"][1])/2)}{{opacity:{1-rm.BREATHE:.2f};animation-timing-function:{cbz(m.EASE_IO)}}}'
  f'{pc(L["pulse"][1])}{{opacity:1}}{pc((L["exit"][0]+L["exit"][1])/2)}{{opacity:1;animation-timing-function:{cbz(m.EASE_FADE)}}}{pc(L["exit"][1])},100%{{opacity:0}}}}')
loop_svg = (f'<svg class="loopsvg" viewBox="-3 -21 70 62" role="img" aria-label="A held call waiting at the Seki checkpoint">'
  f'<g transform="translate(2.25 -3.4)"><path d="M0 38H16M8 38V8M8 16H44" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/>'
  f'<circle class="loopdot" cx="32" cy="7" r="{b.R}" fill="{b.SHU}"/></g></svg>')
tl_end = rm.T_TAG + rm.TAG_DUR
steps_tl = [("Base draws", *m.MARK_STEPS['base']), ("Post rises", *m.MARK_STEPS['post']), ("Arm draws, raised", *m.MARK_STEPS['arm']),
            ("Arm lowers", *m.MARK_STEPS['lower']), ("Call drops in and rests", *m.MARK_STEPS['dot'])]
steps_tl += [(f'Letter {ch}', rm.T_LETTERS + i*m.LETTER_STEP, rm.T_LETTERS + (i+1)*m.LETTER_STEP) for i, ch in enumerate('seki')]
steps_tl += [("Tagline fades up", rm.T_TAG, tl_end)]
tl_rows = ''.join(f'<li><span class="tn">{n}</span><span class="track"><span class="bar" style="margin-left:{100*a/tl_end:.2f}%;width:{100*(e-a)/tl_end:.2f}%"></span></span><span class="tt">{a:.2f} to {e:.2f}s</span></li>' for n, a, e in steps_tl)
palette = [("Ink","#0A0A0A","Text, the mark, dark surfaces"),("Paper","#FAFAFA","Light surfaces"),("Graphite","#5C5C5C","Secondary text on Paper"),("Ash","#A3A3A3","Secondary text on Ink"),("Line light","#E6E6E6","Hairlines on Paper"),("Line dark","#262626","Hairlines on Ink"),("Shu 朱","#F04E23","Vermilion, the one accent: a call held for a human")]
rows = "".join(f'<li class="row{" pick" if t=="Picked" else ""}"><div class="nm"><strong>{n}</strong><span class="tag">{l}</span></div><p>{html.escape(m)}</p><p class="chk">{t}</p></li>' for n,l,m,t in round2)
sw = "".join(f'<li class="sw"><span class="chip" style="background:{h}"></span><strong>{n}</strong><code>{h}</code><span>{u}</span></li>' for n,h,u in palette)

page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Seki brand book</title>
<meta name="claude:search" content="Brand book for Seki, a checkpoint that holds risky AI agent tool calls for human approval. It shows the name and its Japanese meaning, the monoline boom-barrier logo with a vermilion dot in light and dark, the app icon, the logo and product animations with their timing, colour palette, typography and do and don't rules. Black and white with one vermilion accent, like a startup identity guide.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Noto+Sans+JP:wght@300;400&display=swap" rel="stylesheet">
<style>
:root{{color-scheme:light dark;--bg:light-dark(#FAFAFA,#0A0A0A);--ink:light-dark(#0A0A0A,#F2F2F2);--soft:light-dark(#5C5C5C,#A3A3A3);--line:light-dark(#E6E6E6,#262626);--card:light-dark(#FFFFFF,#141414);--shu:#F04E23}}
:root[data-theme=light]{{color-scheme:light}}:root[data-theme=dark]{{color-scheme:dark}}
*{{box-sizing:border-box;min-width:0}}
html{{scroll-padding-top:72px}}
body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}}
.band{{padding-block:clamp(36px,5vw,80px);padding-inline:max(5vw,16px)}}
.wrap{{max-width:1240px;margin:0 auto}}
h1,h2,h3{{font-weight:600;letter-spacing:-0.02em;line-height:1.08;margin:0 0 .4em}}
h2{{font-size:clamp(28px,4vw,44px)}} h3{{font-size:20px}}
p{{max-width:68ch;margin:0 0 1em}} .soft{{color:var(--soft)}}
code,pre{{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:14px}}
svg[data-w]{{display:block;height:auto}}
.hero{{background:#0A0A0A;color:#F2F2F2;position:relative;overflow:hidden}}
.kanji{{position:absolute;right:-2vw;bottom:-6vw;font:300 clamp(220px,34vw,460px)/1 "Noto Sans JP",sans-serif;color:#161616;pointer-events:none;user-select:none}}
.hero .wrap{{position:relative;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:clamp(28px,5vw,72px);align-items:center}}
.hero .lock{{width:min(100%,440px);margin-bottom:28px}}
.hero h1{{font-size:clamp(30px,4.2vw,50px)}}
.hero p{{color:#A3A3A3;font-size:17px}}
.nav{{display:flex;gap:18px;flex-wrap:wrap;margin-top:24px}}.nav a{{color:#F2F2F2;text-decoration:none;border-bottom:1px solid #444;padding-bottom:2px}}
.held{{background:#141414;border:1px solid #262626;border-radius:14px;padding:22px;font-size:15px}}
.held .top{{display:flex;align-items:center;gap:10px;margin-bottom:14px}}
.dot{{width:10px;height:10px;border-radius:50%;background:var(--shu);flex:none}}
.held .call{{font-family:"JetBrains Mono",monospace;font-size:15px;color:#fff;margin-bottom:6px;overflow-wrap:anywhere}}
.held .why{{color:#A3A3A3;margin-bottom:18px}}
.held dl{{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:0 0 20px;color:#A3A3A3}}.held dd{{margin:0;color:#F2F2F2;font-family:"JetBrains Mono",monospace;font-size:14px;overflow-wrap:anywhere}}
.btns{{display:flex;gap:10px;flex-wrap:wrap}}.btns span{{flex:1;text-align:center;padding:12px;border-radius:10px;font-weight:500}}
.bok{{background:#F2F2F2;color:#0A0A0A}}.bno{{border:1px solid #3a3a3a;color:#F2F2F2}}
.sample{{font-size:13px;color:#777;margin-top:12px}}
.list{{list-style:none;padding:0;margin:24px 0 0;border-top:1px solid var(--line)}}
.row{{display:grid;grid-template-columns:minmax(0,220px) minmax(0,1fr) minmax(0,160px);gap:8px 28px;padding:18px 0;border-bottom:1px solid var(--line)}}
.row p{{margin:0}} .row .chk{{color:var(--soft);font-size:15px}}
.nm strong{{display:block;font-size:24px;letter-spacing:-0.02em}}
.tag{{display:inline-block;font-size:14px;color:var(--soft);margin-top:4px}}
.row.pick .chk{{color:var(--ink);font-weight:600}}.row.pick .chk::before{{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--shu);margin-right:7px;vertical-align:1px}}
.split{{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(28px,5vw,72px);align-items:center}}
.stage{{background:var(--card);border:1px solid var(--line);border-radius:18px;display:grid;place-items:center;padding:48px 32px;color:var(--ink)}}
.markbig{{width:min(80%,320px)}}
.reads{{list-style:none;padding:0;margin:0;display:grid;gap:14px}}.reads li{{border-top:1px solid var(--line);padding-top:12px}}.reads b{{display:block}}
.uses{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:24px}}
.use{{border-radius:16px;border:1px solid var(--line);padding:28px;display:grid;place-items:center;min-height:220px;gap:12px}}
.use .cap{{justify-self:start;align-self:end;font-size:14px;color:var(--soft)}}
.u-paper{{background:#FAFAFA;color:#0A0A0A}}.u-paper .cap{{color:#5C5C5C}}
.u-ink{{background:#0A0A0A;color:#F2F2F2;border-color:#262626}}.u-ink .cap{{color:#A3A3A3}}
.use .lock{{width:min(100%,240px)}}
.icons{{display:flex;gap:18px;align-items:end}}.icons svg{{border-radius:22%}} .ic1{{width:96px}} .ic2{{width:56px}} .ic3{{width:34px}}
.tab{{background:#E9E9E9;border-radius:10px 10px 0 0;padding:8px 12px;display:flex;align-items:center;gap:8px;color:#0A0A0A;font-size:14px;width:100%;max-width:260px}}.tab .fav{{width:18px;flex:none}}
.term{{background:#0A0A0A;color:#D8D8D8;border-radius:16px;padding:22px;overflow-x:auto;grid-column:span 2;border:1px solid #262626}}
.term pre{{margin:0;line-height:1.7}} .term .h{{color:var(--shu)}} .term .m{{color:#777}}
.avatar{{width:84px;height:84px;border-radius:50%;background:#0A0A0A;display:grid;place-items:center}}.avatar svg{{width:40px;color:#fff}}
.pal{{list-style:none;padding:0;margin:24px 0 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:16px}}
.sw{{display:grid;gap:2px;font-size:14px}}.sw .chip{{height:96px;border-radius:12px;border:1px solid var(--line);margin-bottom:8px}}.sw span:last-child{{color:var(--soft)}}
.rule{{border-left:3px solid var(--shu);padding-left:16px;margin-top:28px}}
.types{{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:24px}}
.ty{{border:1px solid var(--line);border-radius:16px;padding:24px;background:var(--card)}}
.ty .big{{font-size:44px;line-height:1.05;letter-spacing:-0.02em;margin:10px 0 14px;overflow-wrap:anywhere}}
.ty small{{color:var(--soft);font-size:14px}}
.dd{{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:24px}}
.dd figure{{margin:0;border:1px solid var(--line);border-radius:16px;padding:22px;background:var(--card);display:grid;gap:14px}}
.dd .dm{{height:80px;width:auto;max-width:100%;justify-self:center}}
.dd figcaption{{font-size:15px}} .dd figcaption b{{display:block}}
.dos{{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px;margin-top:28px}}
.dos ul{{margin:0;padding-left:20px}} .dos li{{margin-bottom:6px}}
.files{{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px}}.files ul{{margin:0;padding-left:20px}}
/* motion */
.mo{{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px;margin-top:24px}}
.mo .use{{min-height:280px}} .hdrstage{{width:min(100%,360px)}} .loopsvg{{width:min(70%,240px);color:#F2F2F2}}
.replay{{justify-self:start;font:inherit;font-size:14px;padding:10px 16px;min-height:44px;border-radius:10px;border:1px solid #D0D0D0;background:#fff;color:#0A0A0A;cursor:pointer}}
.replay:focus-visible{{outline:2px solid var(--shu);outline-offset:2px}}
.tl{{list-style:none;padding:0;margin:28px 0 0;display:grid;gap:8px}}
.tl li{{display:grid;grid-template-columns:minmax(0,170px) minmax(0,1fr) minmax(0,110px);gap:12px;align-items:center;font-size:14px}}
.track{{height:10px;background:var(--line);border-radius:99px;overflow:hidden}} .bar{{display:block;height:100%;background:var(--ink);border-radius:99px}}
.tl li:nth-child(5) .bar{{background:var(--shu)}} .tt{{color:var(--soft);font-variant-numeric:tabular-nums}}
.files2{{columns:2;column-gap:28px;margin:20px 0 0;padding-left:20px}} .files2 li{{break-inside:avoid;margin-bottom:4px}}
@media(max-width:700px){{.mo{{grid-template-columns:minmax(0,1fr)}}.tl li{{grid-template-columns:minmax(0,1fr) minmax(0,90px)}}.tl .track{{grid-column:1/-1;grid-row:2}}.files2{{columns:1}}}}
footer{{border-top:1px solid var(--line);color:var(--soft);font-size:14px}}
footer .wrap{{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}} footer .jp{{font-family:"Noto Sans JP",sans-serif}}
@media(max-width:900px){{.hero .wrap,.split,.files,.dos{{grid-template-columns:minmax(0,1fr)}}.uses{{grid-template-columns:minmax(0,1fr)}}.types,.dd{{grid-template-columns:repeat(2,minmax(0,1fr))}}.term{{grid-column:auto}}.row{{grid-template-columns:minmax(0,1fr)}}}}
@media(max-width:520px){{.types{{grid-template-columns:minmax(0,1fr)}}}}
</style>{hdr_css}<style>{loop_css}</style></head><body>

<header class="band hero"><span class="kanji" aria-hidden="true">関</span><div class="wrap">
  <div>
    {lock_ink}
    <h1>Seki is the checkpoint between your agents and their tools.</h1>
    <p>Seki (関) is Japanese for a checkpoint. On Japan's old highways, every traveller stopped at the sekisho and passed only with a permit. Tool calls flow through Seki the same way, and the risky ones wait for yours.</p>
    <nav class="nav"><a href="#name">The name</a><a href="#mark">The mark</a><a href="#use">In use</a><a href="#motion">Motion</a><a href="#colour">Colour</a><a href="#type">Type</a><a href="#rules">Do and don't</a><a href="#files">Files</a></nav>
  </div>
  <div>
    <div class="held">
      <div class="top"><span class="dot"></span><strong>Held at the checkpoint</strong></div>
      <div class="call">stripe.create_refund</div>
      <div class="why">Above your $500 refund limit.</div>
      <dl><dt>Agent</dt><dd>support-bot</dd><dt>Amount</dt><dd>$4,200.00</dd><dt>Customer</dt><dd>cus_8Hx2</dd></dl>
      <div class="btns"><span class="bok">Approve</span><span class="bno">Deny</span></div>
    </div>
    <p class="sample">Sample approval card to show the brand in the product.</p>
  </div>
</div></header>

<section class="band" id="name"><div class="wrap">
  <h2>Seki won because it's short, bold and means exactly what the product does.</h2>
  <p class="soft">It came from the second round of names, drawn from other languages. Four letters, easy to say in any language, and a clean command: <code>seki up</code>.</p>
  <ul class="list">{rows}</ul>
  <p class="soft" style="margin-top:20px">Checked on 21 Dec 2026: no AI agent or security product called Seki in web searches. npm <code>seki</code> is held by an old unrelated package; <code>seki-cli</code> and <code>seki-mcp</code> were free. Not checked: domains, the GitHub org name and trademarks. Seki is also a common Japanese surname.</p>
</div></section>

<section class="band" id="mark" style="background:var(--card);border-block:1px solid var(--line)"><div class="wrap split">
  <div class="stage">{mark_big}</div>
  <div>
    <h2>A boom barrier, and the call that's waiting at it.</h2>
    <ul class="reads">
      <li><b>The barrier</b>A base, a post and a long arm, drawn in one thin stroke: the checkpoint itself.</li>
      <li><b>The vermilion dot</b>The tool call that reached the barrier and is resting on it, held until you approve. It's the only colour in the logo.</li>
      <li><b>The rhyme</b>In the lockup, the dot sits at the height of the dot on the "i" in seki.</li>
    </ul>
    <p class="soft" style="margin-top:16px">Monoline, round caps and joins. The base always sits on a level line, so never rotate or flip it. Clear space is a quarter of the mark's height on every side.</p>
  </div>
</div></section>

<section class="band" id="use"><div class="wrap">
  <h2>It reads at 16px in a browser tab and full width in a terminal.</h2>
  <div class="uses">
    <div class="use u-paper">{lock_paper}<span class="cap">Lockup on Paper</span></div>
    <div class="use u-ink">{lock_ink}<span class="cap">Lockup on Ink</span></div>
    <div class="use u-paper"><div class="icons">{icon(230,'ic1')}{icon(230,'ic2')}{icon(230,'ic3')}</div><span class="cap">App icon</span></div>
    <div class="term"><pre><span class="m">$</span> seki up
<span class="m">seki 0.1 · checkpoint open on 3 MCP servers</span>

✓ github.list_issues      repo=acme/api            passed
✓ fs.read_file            path=./README.md         passed
<span class="h">●</span> fs.delete_file          path=/etc/hosts          <span class="h">held, waiting for you</span>
✕ shell.exec              cmd="curl … | sh"        turned back by policy</pre></div>
    <div class="use u-paper"><div class="tab">{fav}<span>Seki · 1 call held</span></div><div class="avatar">{mark_cur('')}</div><span class="cap">Favicon and avatar</span></div>
  </div>
</div></section>

<section class="band" id="motion" style="background:var(--card);border-block:1px solid var(--line)"><div class="wrap">
  <h2>The motion tells the product's story in under three seconds.</h2>
  <p class="soft">The barrier builds, the arm lowers, and a call drops in and waits. Every step starts only when the one before it has finished, so nothing overlaps. Easing is the same everywhere: a soft ease-out for things that draw or arrive, and a weighted ease-in-out for the barrier lowering.</p>
  <div class="mo">
    <div class="use u-paper"><div class="hdrstage" id="hdrstage">{hdr_svg}</div><button class="replay" id="replay" type="button">Replay</button><span class="cap">Logo reveal, the same code as the website header</span></div>
    <div class="use u-ink">{loop_svg}<span class="cap">Held-call loop for the product: arrives, waits, is let through</span></div>
  </div>
  <ul class="tl">{tl_rows}</ul>
  <h3 style="margin-top:32px">Every animation ships in each format</h3>
  <ul class="files2">
    <li><b>Logo mark</b>: 3.0s, 1080 × 1080</li><li><b>Lockup reveal</b> for a deck intro: 5.0s, 1920 × 1080</li>
    <li><b>Wordmark</b>: 2.0s, 1920 × 1080</li><li><b>App splash</b>: 1.65s, 1080 × 1920</li>
    <li><b>Held-call loop</b>: 3.0s, seamless, 1080 × 1080</li><li><b>MP4</b> on Paper and on Ink, 60 fps</li>
    <li><b>WebM with transparency</b>, black and white marks</li><li><b>Lottie JSON</b> for the mark, lockup reveal and loop</li>
    <li><b>HTML and CSS</b> header logo, no JavaScript needed</li><li><b>Android 12 splash</b> as an animated vector, 920 ms</li>
  </ul>
</div></section>

<section class="band" id="colour" style="background:var(--card);border-block:1px solid var(--line)"><div class="wrap">
  <h2>Black and white, with vermilion only when you're needed.</h2>
  <ul class="pal">{sw}</ul>
  <p class="rule">Shu (朱) is the traditional Japanese vermilion. It means one thing: a call is held and a person is needed. Use it for the logo dot, the held state and pending counts. Passed and blocked calls stay black and white (✓, ✕, strike-through). On Paper it reaches about 3.5:1, so use it for shapes and large text, never body text.</p>
</div></section>

<section class="band" id="type"><div class="wrap">
  <h2>Three free typefaces, plus one character.</h2>
  <div class="types">
    <div class="ty"><small>Headlines and wordmark</small><div class="big" style="font-weight:600">Held for you</div><strong>Inter Display</strong><br><small>600 for headlines, 400 for the wordmark</small></div>
    <div class="ty"><small>Interface and body</small><div class="big" style="font-size:22px;line-height:1.35">The agent asked to delete a file outside the project.</div><strong>Inter</strong><br><small>400 and 500</small></div>
    <div class="ty"><small>Tools, policies, logs</small><div class="big" style="font-family:'JetBrains Mono',monospace;font-size:18px;line-height:1.5">fs.delete_file<br>path="/etc/hosts"</div><strong>JetBrains Mono</strong><br><small>400 and 500</small></div>
    <div class="ty"><small>Signature only</small><div class="big" style="font-family:'Noto Sans JP',sans-serif;font-weight:300;font-size:56px">関</div><strong>Noto Sans JP</strong><br><small>For 関 on covers and footers, never in the logo</small></div>
  </div>
</div></section>

<section class="band" id="rules" style="background:var(--card);border-block:1px solid var(--line)"><div class="wrap">
  <h2>Keep it level, flat and black and white, with the dot.</h2>
  <div class="dd">
    <figure>{dont_colour}<figcaption><b>Don't colour the barrier</b>Vermilion is only the dot.</figcaption></figure>
    <figure>{dont_rotate}<figcaption><b>Don't rotate or flip it</b>The base sits on a level line.</figcaption></figure>
    <figure>{dont_grad}<figcaption><b>No gradients, glows or 3D</b>One flat stroke.</figcaption></figure>
    <figure>{dont_nodot}<figcaption><b>Don't drop the dot</b>Except the one-colour print files.</figcaption></figure>
  </div>
  <div class="dos">
    <div><h3>Do</h3><ul><li>Use the black lockup on light and the white lockup on dark.</li><li>Use the mark alone in tight spots: favicon, avatar, CLI banner.</li><li>Write short and calm: what was held, why, and what to do.</li></ul></div>
    <div><h3>Don't</h3><ul><li>Set the wordmark in capitals or replace it with 関.</li><li>Add torii gates, cherry blossoms or other Japanese clichés.</li><li>Use fear words or exclamation marks in product copy.</li></ul></div>
  </div>
</div></section>

<section class="band" id="files"><div class="wrap files">
  <div><h2>Everything is in one kit.</h2><p class="soft">Folder <code>agent-firewall-brand/seki</code> and the zip <code>seki-brand-kit.zip</code> in this project's files. The Pawl kit is still there, unchanged.</p></div>
  <ul>
    <li><b>logo</b>: mark, wordmark and lockup as SVG and PNG, light and dark, plus one-colour versions</li>
    <li><b>icon</b>: app icon square and rounded, apple-touch-icon, favicon SVG, PNG and ICO</li>
    <li><b>social</b>: 1200 × 630 link preview card</li>
    <li><b>motion</b>: MP4, transparent WebM, Lottie, HTML/CSS and the Android splash</li>
    <li><b>tokens</b>: tokens.css and tokens.json</li>
    <li><b>BRAND.md</b>: the rules on this page as a text file</li>
    <li><b>source-scripts</b>: generate.py, render_motion.py, lottie_export.py, web_export.py, android_export.py</li>
  </ul>
</div></section>
<footer class="band"><div class="wrap"><span>Seki brand book, with motion, 21 Dec 2026.</span><span class="jp">関</span></div></footer>
<script>{{const st=document.getElementById('hdrstage');document.getElementById('replay').addEventListener('click',()=>{{st.innerHTML=st.innerHTML}})}}</script>
</body></html>
'''
os.makedirs(os.path.join(ROOT,'brand-book'), exist_ok=True)
open(os.path.join(ROOT,'brand-book','index.html'),'w').write(page)
print('ok', len(page))
