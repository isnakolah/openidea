"""Sound, a section of Assets. The team cannot hear: its runs of the game are muted, and a sound reaches it as a picture. So his ears are the instrument.
The agents prepare and measure; he listens at the moment the sound plays, and says it.

  Sound       the wall: every sound over the picture of its moment, one click from being heard
  SoundBell   the bell in the game, three ways, to flip through while the moment loops
  SoundPoint  the bell large, against the waves; he takes hold of a piece of it and says what is wrong
  SoundMix    the Lead brings the one knob that answers him, and the game shows from where the bell is heard
  SoundMusic  the stage: the music over one tide while the Sound designer works on it
  SoundClip, SoundNotes   his own hands: AudioMass and Signal. Only "Take the Controls" leads there

One picture runs through it, sea(): how loud the waves are is drawn as the sea, and what is heard stands out of it.
Heights are amplitudes, so the measured numbers hold: the bell's three strikes are 9, 7 and 4 dB over the waves, 6 is what we want."""
import math

import kit
from kit import *
from s_loop import (FOOT, H, NEW, STACK, SX, W, WO, at_xy, close, cursor, cut, deck, defs, face, frame, game_pic, hud, join, main_btn, marks_, model, moment, older, say, strip,
                    three, voice, windows)
from s_loop import bell as post

USES = ["s_work", "s_loop"]
kit.P.setdefault("ear", "M4.600 6.300a3.700 3.700 0 0 1 7.400 0c0 2.900-2.500 3-2.800 5.200-.200 1.700-1.100 2.700-2.300 2.700a2.200 2.200 0 0 1-2.200-2.200M6.700 6.500a1.700 1.700 0 0 1 3.300 0c0 1.200-1.100 1.300-1.200 2.400")
kit.P.setdefault("heart", "M8 13.500C3 10 1.800 7.800 1.800 5.700a3 3 0 0 1 6.200-1.400 3 3 0 0 1 6.200 1.400C14.200 7.800 13 10 8 13.500Z")

EXTRA_CSS = """
.sn-x text{font:400 11px Inter,system-ui,sans-serif;fill:var(--f2)}.sn-x .b{font-weight:600;fill:var(--fg)}.sn-x{display:block}
.sn-x .w{font-weight:600;fill:white}
/* the wall */
.sn-wl{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,309px);grid-auto-rows:214px;gap:12px;padding:16px 20px}
.sn-t{position:relative;display:block;width:309px;height:214px;border-radius:10px;overflow:hidden;background:var(--g-deep);color:white;text-align:left}.sn-t:hover{color:white;box-shadow:0 0 0 2px var(--is),0 0 0 4px var(--ac)}
.sn-t>.sh{position:absolute;inset:0;background:linear-gradient(transparent 32%,color-mix(in srgb,var(--g-deep) 42%,black) 80%)}
.sn-t>.wv{position:absolute;left:74px;bottom:44px}.sn-t>.nm{position:absolute;left:14px;right:14px;bottom:12px;display:flex;align-items:center;gap:8px;font-size:15px;line-height:20px;font-weight:600;white-space:nowrap}
.sn-pl{position:absolute;display:flex;align-items:center;justify-content:center;border-radius:50%;background:white;color:black;box-shadow:0 1px 5px rgba(0,0,0,.35);padding-left:2px}.sn-t>.sn-pl{left:14px;bottom:48px;width:44px;height:44px}
.sn-t:hover .sn-pl{background:var(--ac);color:white}
.sn-t .stm{--ce:transparent}.sn-t .stm .q i{background:none;box-shadow:inset 0 0 0 1px white}.sn-t .stm .q i.f{background:white}
.sn-nw{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:6px;height:26px;padding:0 10px 0 9px;border-radius:13px;background:var(--is);color:var(--fg);font-size:12px;font-weight:600}.sn-nw i,.sn-bl{width:8px;height:8px;border-radius:50%;background:var(--ac)}
.sn-t>.lp-f{position:absolute;right:12px;top:12px;width:30px;height:30px}
/* the ground a sound stands on: the last light, darker, so that a wave shines */
.sn-sky{background:radial-gradient(620px 380px at 16% 62%,color-mix(in srgb,var(--g-flame) 34%,transparent),transparent 74%),linear-gradient(color-mix(in srgb,var(--g-deep) 46%,black),color-mix(in srgb,var(--g-deep) 72%,var(--g-rock)) 52%,color-mix(in srgb,var(--g-sand) 40%,var(--g-rock)))}
.sn-st{position:relative;flex:1;min-height:0;overflow:hidden}.sn-a{position:absolute}
.sn-a.sn-pl{width:56px;height:56px}
/* flipping through */
.sn-w{display:none}.app:has(#s1:checked) .s1,.app:has(#s2:checked) .s2,.app:has(#s3:checked) .s3,.app:has(#d1:checked) .d1,.app:has(#d2:checked) .d2,.app:has(#d3:checked) .d3{display:block}
.sn-v{position:absolute;display:flex;gap:12px}.sn-v label{position:relative;display:block;cursor:pointer}.sn-v input,.sn-k input{position:absolute;opacity:0;width:1px;height:1px}
.sn-v .p{position:relative;display:block;width:186px;height:94px;border-radius:7px;overflow:hidden;box-shadow:0 0 0 2px white,0 1px 6px rgba(0,0,0,.35)}.sn-v label:has(:checked) .p{box-shadow:0 0 0 3px var(--ac),0 0 0 5px white}
.sn-v .n{position:absolute;left:6px;top:6px;width:20px;height:20px;border-radius:5px;background:var(--is);color:var(--fg);font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}.sn-v label:has(:checked) .n{background:var(--ac);color:white}
.sn-v .c{position:absolute;left:34px;top:7px;color:white;font-size:13px;line-height:18px;font-weight:600;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.sn-v label:has(:focus-visible) .p,.sn-k label:has(:focus-visible) i{outline:2px solid var(--ac);outline-offset:4px}
.sn-hd{position:absolute;top:0;bottom:0;left:0;width:2px;background:white;box-shadow:0 0 6px rgba(0,0,0,.6);opacity:0}.sn-v label:has(:checked) .sn-hd,.sn-hd.on{opacity:1}
/* one knob */
.sn-k{position:relative;height:44px;margin:0 30px}.sn-k>u{position:absolute;left:0;right:0;top:12px;height:4px;border-radius:2px;background:var(--ce)}
.sn-k label{position:absolute;top:0;width:80px;height:44px;margin-left:-40px;display:flex;flex-direction:column;align-items:center;cursor:pointer;font-size:12px;color:var(--f2);white-space:nowrap}
.sn-k label i{width:8px;height:8px;margin:10px 0 9px;border-radius:50%;background:var(--f3);box-shadow:0 0 0 2px var(--is)}
.sn-k label:has(:checked){color:var(--fg);font-weight:600}.sn-k label:has(:checked) i{width:20px;height:20px;margin:4px 0 3px;background:var(--ac);box-shadow:0 0 0 3px var(--is),0 1px 5px rgba(0,0,0,.35)}
.sn-e{position:absolute;width:32px;height:32px;margin:-16px 0 0 -16px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.35)}
.sn-e.no{background:color-mix(in srgb,var(--g-deep) 60%,transparent);color:rgba(255,255,255,.75);box-shadow:inset 0 0 0 1.500px rgba(255,255,255,.55)}.sn-e.no::after{content:"";position:absolute;width:24px;height:1.500px;background:rgba(255,255,255,.75);transform:rotate(-45deg)}
/* the stage of the music */
.sn-ly{position:absolute;display:flex;align-items:center;gap:8px;height:30px;padding:0 12px 0 10px;border-radius:8px;background:var(--is);color:var(--fg);font-size:13px;font-weight:600;box-shadow:0 1px 5px rgba(0,0,0,.3);white-space:nowrap}.sn-ly:hover{background:var(--el);color:var(--fg)}.sn-ly>i{width:10px;height:10px;border-radius:3px}
.sn-ly.on{box-shadow:0 0 0 2px var(--ac),0 1px 5px rgba(0,0,0,.3)}
.sn-ss{display:flex;gap:8px}.sn-ss button{position:relative;display:block;width:106px;height:40px;border-radius:6px;overflow:hidden;color:white}.sn-ss button:hover{outline:2px solid var(--ac);outline-offset:1px}.sn-ss button.on{box-shadow:0 0 0 2px var(--is),0 0 0 4px var(--ac)}
.sn-ss .t{position:absolute;left:6px;top:2px;font-size:11px;line-height:15px;font-weight:600;text-shadow:0 1px 2px black}.sn-ss .m2{position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center}
/* the tools with his hands on them */
.sn-tb{flex:none;display:flex;align-items:center;gap:4px;height:34px;padding:0 10px;border-bottom:1px solid var(--bd);font-size:12px;color:var(--f2);white-space:nowrap}.sn-tb.f{border-bottom:0;border-top:1px solid var(--bd)}
.sn-tl{width:186px;flex:none;border-right:1px solid var(--bd);display:flex;flex-direction:column;font-size:12px;line-height:16px}
.sn-tl .t1{display:flex;align-items:center;gap:8px;padding:10px 10px 10px 12px;border-bottom:1px solid var(--bd)}.sn-tl .t1.on{background:var(--sel)}.sn-tl .t1>i{width:10px;height:28px;border-radius:3px;flex:none}
.sn-gn{position:absolute;width:236px;border-radius:8px;background:var(--el);box-shadow:0 0 0 1px var(--ce),0 6px 20px rgba(0,0,0,.45);padding:10px 12px 12px;font-size:12px;display:flex;flex-direction:column;gap:10px}
.sn-rf{padding:3px;border-radius:9px;background:var(--is);color:var(--fg);box-shadow:0 1px 6px rgba(0,0,0,.4)}.sn-rf>.p{display:block;position:relative;border-radius:6px;overflow:hidden}.sn-rf>.c{display:block;padding:7px 8px 6px;font-size:13px;line-height:18px;font-weight:600}
@media (prefers-reduced-motion:no-preference){.sn-v label:has(:checked) .sn-hd{animation:snhd 5s linear infinite}@keyframes snhd{to{transform:translateX(186px)}}}
"""

SAID = "The bell is lost under the waves."
BEAT = "Like a heart, when the water comes."
GOLD, UNDER = "var(--g-light)", "color-mix(in srgb,var(--g-light) 62%,var(--g-sea))"
# the bell three ways: (its strikes: when, how far over the waves in dB), how fast it dies away
WAYS = {1: (((38, 9), (39.6, 7), (41, 4)), 1.1), 2: (((38, 8), (38.6, 8), (39.2, 8)), 4.5), 3: (((38, 3), (39.4, 2), (40.7, 1)), 1.0)}
CALM = dict(needs=1, factory="Factory running · 4 making · 1 testing · 1 needs you")


# ---------------------------------------------------------------- drawing
def crop(key, cx, cy, zoom, w, h, alt="", extra="", style=""):
    """A detail of a picture: the point cx, cy (percent of the picture) in the middle of a w by h frame, the picture zoom times the frame's width."""
    iw, ih, x, y = _fit(key, cx, cy, zoom, w, h)
    return (f'<span style="display:block;position:relative;flex:none;width:{w:.2f}px;height:{h}px;overflow:hidden;{style}">'
            f'{pic(key, alt, style=f"position:absolute;max-width:none;width:{iw:.1f}px;height:{ih:.1f}px;left:{x:.1f}px;top:{y:.1f}px")}{extra}</span>')


def _fit(key, cx, cy, zoom, w, h):
    ratio = 1.6 if key.startswith("deep") else 16 / 9
    iw = max(w * zoom, h * ratio)
    ih = iw / ratio
    return iw, ih, min(0, max(w - iw, w / 2 - iw * cx / 100)), min(0, max(h - ih, h / 2 - ih * cy / 100))


def svg(w, h, body, label, style=""):
    return f'<svg class="sn-x" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="{esc(label)}"{f" style={chr(34)}{style}{chr(34)}" if style else ""}>{body}</svg>'


def tx(x, y, t, cls="", an="start"):
    return f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{an}"{f" class={chr(34)}{cls}{chr(34)}" if cls else ""}>{t}</text>'


def ln(d, col="var(--ce)", w=1, dash="", op=1):
    return (f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}"{f" stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}'
            f'{f" opacity={chr(34)}{op}{chr(34)}" if op != 1 else ""}></path>')


def box(x, y, w, h, fill, r=2, op=1):
    return f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{r}" fill="{fill}"{f" opacity={chr(34)}{op}{chr(34)}" if op != 1 else ""}></rect>'


def bars(w, h, env, col=lambda t: "var(--f3)", x0=0, mid=None, step=3):
    """A sound as bars, in the kit's own manner, from any envelope. col(t) gives each bar's colour."""
    mid = h / 2 if mid is None else mid
    n, by = int(w // step), {}
    for i in range(n):
        t = i / (n - 1)
        g = .70 + .18 * math.sin(i * 2.17 + 1.37) + .12 * math.sin(i * 5.3 + 2.74)
        a = max(1, env(t) * g * (h / 2 - 1))
        x = x0 + (i + .5) * w / n
        by.setdefault(col(t), []).append(f"M{x:.1f} {mid - a:.1f}V{mid + a:.1f}")
    return "".join(f'<path d="{"".join(d)}" fill="none" stroke="{c}" stroke-width="1.6" stroke-linecap="round"></path>' for c, d in by.items())


SHAPES = dict(
    bell=lambda t: max(.02, _hits(t, ((.03, 1), (.36, .8), (.66, .58)), 7)),
    sea=lambda t: (.14 + .8 * t ** 1.4) * (.66 + .34 * math.sin(t * 17 + 1) ** 2),
    steps=lambda t: .04 + min(1, _hits(t, ((.03, .95), (.28, .7), (.53, .88), (.78, .66)), 17)),
    wet=lambda t: .06 + min(1, _hits(t, ((.03, .8), (.36, .66), (.69, .76)), 9)),
    lit=lambda t: min(1, _hits(t, ((.05, 1),), 14) + (.12 + .30 * math.sin(min(1, max(0, t - .12) * 1.14) * math.pi) if t > .1 else 0)),
    out=lambda t: .03 + min(1, t * 30) * .95 * math.exp(-t * 3.4),
    oars=lambda t: .08 + .8 * abs(math.sin(t * math.pi * 2)) ** 2.2 * (.7 + .3 * math.sin(t * 60)),
    wind=lambda t: .34 + .17 * math.sin(t * 9) + .12 * math.sin(t * 23 + 1),
    gulls=lambda t: .05 + _hits(t, ((.08, .8), (.15, .9), (.23, .6), (.58, .5), (.65, .62)), 26),
    music=lambda t: .28 + .22 * abs(math.sin(t * 7)) + .4 * t * abs(math.sin(t * 26)),
    talk=lambda t: .04 + .9 * abs(math.sin(t * 21)) ** 1.5 * abs(math.sin(t * 6.3)) ** .8 * (0 if .42 < t < .5 or t > .93 else 1),
)


def _hits(t, at, k):
    return sum(a * math.exp(-(t - t0) * k) for t0, a in at if t >= t0)


def waves(s, back=0):
    """How loud the waves are at second s, as a share of the picture. back: dB they step back while the bell rings."""
    k = max(0, min(1, (s - 37.7) / .25)) * max(0, min(1, (43.2 - s) / .8))
    return (.27 + .018 * (s - 37)) * 10 ** (-back * k / 20)


def sea(w, h, t0, t1, way=1, back=0, step=5, sw=3, top=.98, uid="", label="The bell's strikes against the waves", pad=0, hold=None):
    """The bell in its place: the sea is how loud the waves are, and what is heard stands out of it. From second t0 to t1. pad: pixels of open sea before t0. hold: seconds (a, b) drawn brighter."""
    strikes, k = WAYS[way]
    S = lambda x: t0 + (x - pad) / (w - pad) * (t1 - t0)
    Y = lambda a: h - a * h * top
    crest = lambda x: 1 + .10 * math.sin(x * 26 / max(260, w) + 1) + .06 * math.sin(x * 61 / max(260, w))
    up, down = {}, ""
    for i in range(int((w - pad) // step)):
        x = pad + (i + .5) * step
        s = S(x)
        a = max([0] + [waves(t) * 10 ** (d / 20) * math.exp(-(s - t) * k) for t, d in strikes if s >= t]) * (.90 + .07 * math.sin(i * 2.17) + .03 * math.sin(i * 5.3))
        if a < .02:
            continue
        lv = waves(s, back) * crest(x)
        down += f"M{x:.1f} {h}V{Y(min(a, lv)):.1f}"
        if a > lv:
            c = GOLD if hold is None or hold[0] <= s <= hold[1] else "color-mix(in srgb,var(--g-light) 62%,transparent)"
            up[c] = up.get(c, "") + f"M{x:.1f} {Y(lv):.1f}V{Y(a):.1f}"
    line = "L".join(f"{x:.0f} {Y(waves(S(x), back) * crest(x)):.1f}" for x in range(0, int(w) + 9, 8))
    g = f"snsea{uid}"
    return svg(w, h, f'<defs><linearGradient id="{g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--g-sea)" stop-opacity=".92"></stop><stop offset="1" stop-color="color-mix(in srgb,var(--g-deep) 70%,black)" stop-opacity=".97"></stop></linearGradient></defs>'
               + "".join(f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linecap="round"></path>' for c, d in up.items())
               + f'<path d="M{line}V{h}H0Z" fill="url(#{g})"></path><path d="{down}" fill="none" stroke="{UNDER}" stroke-width="{sw}" stroke-linecap="round" opacity=".38"></path>'
               + f'<path d="M{line}" fill="none" stroke="white" stroke-opacity=".8" stroke-width="{1.5 if w < 500 else 2.5}"></path>', label)


def seen(inner, w, h, style=""):
    return f'<span class="sn-sky" style="position:relative;display:block;width:{w}px;height:{h}px;overflow:hidden;{style}">{inner}</span>'


def rings(x, y, n=3, r0=30, gap=17, a=1):
    """Sound leaving the bell."""
    d = ""
    for i in range(n):
        r = r0 + i * gap
        d += "".join(f'<path d="M{x + sx * r * .74:.1f} {y - r * .56:.1f}A{r} {r} 0 0 {1 if sx > 0 else 0} {x + sx * r * .74:.1f} {y + r * .56:.1f}" opacity="{a * (1 - i / (n + 1)):.2f}"></path>' for sx in (-1, 1))
    return f'<svg class="sn-a" style="left:0;top:0;pointer-events:none;filter:drop-shadow(0 0 2px rgba(60,40,10,.5))" width="{W}" height="{H}" aria-hidden="true"><g fill="none" stroke="white" stroke-width="2.500" stroke-linecap="round">{d}</g></svg>'


def page(stage, deck_, right="", card="", tools="", game=True, **kw):
    use(LANTERN)
    for k, v in CALM.items():
        kw.setdefault(k, v)
    kw.setdefault("places", place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))
    main = tabs("assets") + sections("assets", "sound", tools) + f'<div class="lp-b">{defs()}{stage}{deck_}{card}</div>'
    return app(main, right, right_on="lead" if right else None, run="up" if game else None, **kw)


WALL = ib("grid", "Every sound", size=24, href="Sound.dc.html")


def bell_tools(on):
    return (WALL + ib("compare", "Three bells to flip through, in the game", on=on == "ways", size=24, href="SoundBell.dc.html") + ib("waveform", "The bell against the waves", on=on == "wave", size=24, href="SoundPoint.dc.html"))


def plate(name, how, tip, href="Sound.dc.html"):
    return f'<a class="lp-pl lp-at" href="{href}" title="{tip}">{name}{state(how, words=False)}</a>'


def so_window(tip="Sound designer: the drum of Dusk walk"):
    """The same small windows as over the game, the Sound designer's on what is on this page."""
    return windows(on="SO", brass=NEW).replace("Sound designer: steps on wet sand, four in turn", tip).replace('class="lp-ws"', 'class="lp-ws" style="left:auto;right:20px"', 1)


# ---------------------------------------------------------------- 1. the wall
def sound(**kw):
    # What does my game sound like?
    def tile(name, picture, shp, how, tip, href="", new=False, who=""):
        inner = (f'{picture}<span class="sh"></span><span class="sn-pl">{ic("play", 20)}</span><span class="wv">{svg(221, 52, bars(221, 52, SHAPES[shp], lambda t: "white", step=4.4).replace("1.6", "2.4"), "The sound of it")}</span>'
                 f'<span class="nm"><span class="grow">{name}</span>{state(how, words=False)}</span>' + ('<span class="sn-nw" title="You have not heard it yet"><i></i>New</span>' if new else "") + (f'<span title="The Sound designer is making it now">{face("SO", True)}</span>'.replace("<span title", '<span style="position:absolute;right:12px;top:10px" title') if who else ""))
        return f'<a class="sn-t" href="{href}.dc.html" aria-label="{name}" title="{tip}">{inner}</a>' if href else f'<button class="sn-t" aria-label="{name}" title="{tip}">{inner}</button>'
    n = lambda cx, cy, z: cut(309, 214, cx, cy, z, NEW)
    c = lambda key, cx, cy, z: crop(key, cx, cy, z, 309, 214)
    wall = "".join([
        tile("The warning bell", n(520, 424, 1.2), "bell", "Finished", "Hear the bell in the game, three ways", "SoundBell", new=True),
        tile("The waves come", c("deepout", 28, 66, 1.7), "sea", "Finished", "tide_rising.ogg. Comes closer as the bar floods"),
        tile("Lantern lit", c("night", 40, 50, 3.4), "lit", "Finished", "lantern_lit.wav. On Home Rock, at the start"),
        tile("Lantern out", c("deepout", 47, 44, 2.1), "out", "Finished", "lantern_out.wav. Water reaches the lantern"),
        tile("Steps", n(415, 462, 1.5), "steps", "Finished", "Sand and rock are finished. Wood is still rough"),
        tile("Steps on wet sand", n(640, 372, 2.6), "wet", "Stand-in", "Borrowed from Kenney. The Sound designer is making four of our own", new=True, who="SO"),
        tile("The rowing boat", c("home", 34, 90, 5), "oars", "Rough", "boat_oars.wav. Oars and hull"),
        tile("A lighthouse relit", c("night", 55, 22, 2.4), "lit", "Stand-in", "Borrows the sound of the lantern. Nobody is making its own yet"),
        tile("Wind", c("gullfar", 14, 50, 1.9), "wind", "Finished", "wind_dusk.ogg. Always there, under everything"),
        tile("Gulls", c("gull", 70, 22, 2.1), "gulls", "Rough", "On Gull Steps, far away"),
        tile("Music", c("home", 50, 42, 1.25), "music", "Finished", "Dusk walk, in three layers that follow the water", "SoundMusic", new=True),
        tile("Voices", c("home", 41, 50, 5), "talk", "Stand-in", "Six lines, in a temporary voice"),
    ])
    d = deck(main_btn("Hear 3 New", "play", "SoundBell.dc.html", key="", tip="Plays what is new since you last listened, each at its moment in the game"),
             voice("L", "We cannot hear, we only see waves. You tell us.", tail=ib("chat", "What can you do without hearing? Ask the Lead")), say())
    return page(f'<div class="sn-wl">{wall}</div>', d, tools=ib("speaker", "Sound is on", size=24) + ib("search", "Find a sound", size=24), game=False, **kw)


# ---------------------------------------------------------------- 2. three bells, in the game
def bell(**kw):
    # Which bell do I want to hear out there?
    fx, fy = at_xy(*FOOT)
    p = 47 * 1.35
    bx, by = fx + .42 * p, fy - 1.12 * p
    over = "".join(f'<span class="sn-w s{i}">{rings(bx, by, r, 30, 18)}</span>' for i, r in ((1, 5), (2, 3), (3, 2)))
    names = ((1, "Recorded", "A harbour bell from Freesound, cleaned. 4.2 s"), (2, "Drawn", "Made from nothing in jsfxr. 1.8 s"), (3, "From words", "Made from a sentence by MOSS-SoundEffect. 3.6 s"))
    tiles = "".join(f'<label title="{t}. Press {i}"><input type="radio" name="ring" id="s{i}"{" checked" if i == 1 else ""} aria-label="{nm}"><span class="p sn-sky"><span class="sn-a" style="left:0;bottom:0">{sea(186, 94, 37.4, 42.6, i, step=4, sw=2.4, top=1.05, uid=f"v{i}")}</span>'
                    f'<span class="sn-hd"></span><span class="n">{i}</span><span class="c">{nm}</span></span></label>' for i, nm, t in names)
    over += f'<div class="sn-v" style="right:98px;bottom:18px" role="radiogroup" aria-label="Three bells. Flip with 1, 2 and 3 while the moment loops">{tiles}</div>'
    over += f'<span class="lp-pl" style="left:98px;bottom:30px;height:36px;padding:0 13px 0 10px;gap:8px;font-size:13px;font-weight:600" title="The team\'s runs of the game are muted">{ic("ear", 18)}Only you can hear these</span>'
    line = "".join(f'<span class="sn-w s{i}">{t}</span>' for i, t in ((1, "Rings longest. I measured all three."), (2, "Short, and well above the waves."), (3, "Barely above the waves.")))
    d = deck(main_btn("Pick This", "check", "SoundPoint.dc.html", key="↵", tip="This bell goes into the game. The other two are kept with the note"), strip(brass=NEW, end=46, span=10, tip="Loops from 0:36 to 0:46. Start at"),
             voice("L", line), say("Or mix two", 280))
    st = f'<div class="lp-st">{game_pic(W, 0, NEW, alt="The Narrows at 0:38: the bell rings")}{hud()}{over}{plate("The warning bell", "Finished", "bell_warning.wav: rings 10 s before the bar floods")}</div>'
    return page(st, d, tools=bell_tools("ways"), **kw)


# ---------------------------------------------------------------- 3. pointing at a piece of a sound
def point(**kw):
    # What exactly is wrong with it?
    pad, t0, t1 = 430, 38, 42.85
    px = lambda s: pad + (s - t0) / (t1 - t0) * (W - pad)
    a, b = px(40.92), px(42.05)
    top = 356
    big = post(330, 200, 900, NEW, label="The bell, close, ringing", inner=model(yaw=-20, pitch=12, swing=True))
    img = f'<div class="sn-a" style="left:0;bottom:0">{sea(W, 610, t0, t1, 1, step=10, sw=5.5, pad=pad, hold=(40.92, 42.05), uid="p", label="The bell against the waves: three strikes, each lower than the one before. The third barely stands out of the water")}</div>'
    grip = lambda x: f'<rect x="{x - 4:.0f}" y="{(top + 698) / 2 - 20:.0f}" width="8" height="40" rx="4" fill="var(--ac)" stroke="white" stroke-width="2"></rect>'
    ring = (f'<svg class="sn-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><rect x="{a:.0f}" y="{top}" width="{b - a:.0f}" height="{H - top - 12}" rx="10" fill="white" fill-opacity=".10" stroke="white" stroke-width="6"></rect>'
            f'<rect x="{a:.0f}" y="{top}" width="{b - a:.0f}" height="{H - top - 12}" rx="10" fill="none" stroke="var(--ac)" stroke-width="3"></rect>{grip(a)}{grip(b)}</svg>')
    others = "".join(f'<button class="lp-hot" aria-label="{nm}" style="left:{px(s) - 14:.0f}px;top:{y}px;width:200px;height:{H - y - 12}px"><svg width="200" height="{H - y - 12}" aria-hidden="true"><rect x="1" y="1" width="198" height="{H - y - 14}" rx="10" fill="white" fill-opacity=".10" stroke="white" stroke-width="2"></rect></svg><span class="lp-nm" style="left:8px;top:-34px">{nm}</span></button>'
                     for nm, s, y in (("First strike", 38, 150), ("Second strike", 39.6, 222)))
    chip = f'<a class="lp-ch" href="GamePack.dc.html" title="What Claude gets: this second of the game, the sound as a picture, and your words">{seen(sea(32, 22, 40.6, 42.2, 1, step=3, sw=1.6, uid="c"), 32, 22, "border-radius:4px")}Third strike{ic("chev", 12)}</a>'
    box_ = (f'<div class="lp-cp" role="group" aria-label="Say what you hear">{chip}<div class="row g6"><span class="grow" style="font-size:15px;line-height:20px;padding-left:4px">{SAID}<span style="display:inline-block;width:1px;height:17px;background:var(--fg);vertical-align:-3px;margin-left:1px"></span></span>'
            f'{ib("mic", "Hold to talk")}{btn("Send", "p", href="SoundMix.dc.html", key="↵")}</div></div>')
    sug = three(("check", "Keep it", "All three strikes stay as they are"), ("speaker", "As loud as the first", "Raises only this strike"), ("ask", "Why three strikes?", "Ask the Lead. Nothing is changed"))
    left = 826
    links = ib("play", "Play only this strike") + ib("clock", "Go to 0:41 in the game", href="GameTimeline.dc.html") + '<span style="width:1px;height:16px;background:var(--ce);margin:0 4px"></span>' + ib("x", "Close (esc)", href="SoundBell.dc.html")
    card = (f'<section class="lp-cd" style="left:{left}px;top:76px;width:466px" aria-label="Third strike"><div class="hdr"><b>Third strike</b><span class="m s" title="At 0:41 of your last run">0:41</span><span class="grow"></span><span class="row" style="gap:0;margin-right:-6px">{links}</span></div>{box_}{sug}</section>')
    st = (f'<div class="sn-st sn-sky">{big}{img}<div class="lp-hs">{others}</div>{ring}{join(round((a + b) / 2), 254, round((a + b) / 2), top)}'
          f'{plate("The warning bell", "Finished", "bell_warning.wav: rings 10 s before the bar floods")}'
          f'<button class="sn-pl sn-a" style="left:352px;bottom:28px" aria-label="Play the bell in the waves" title="Play the bell in the waves">{ic("play", 24)}</button>{card}</div>')
    d = deck(main_btn("Back", "back", "SoundBell.dc.html", key="esc", kind="sc"), strip(brass=NEW, end=46, span=10, tip="Hear it from"), voice("L", "I see it stand low in the water. You hear if it is lost."))
    return page(st, d, tools=bell_tools("wave"), **kw)


# ---------------------------------------------------------------- 4. one knob
OX = 232
KNOB = ((1, 0, "As it is", "The third strike barely stands out."), (2, 2.6, "A little", "All three stand out, up to the lighthouse."), (3, 9, "A lot", "The waves are nearly gone. They are your danger."))


def mix(**kw):
    # How far should the waves step back for the bell?
    fx, fy = at_xy(*FOOT, OX)
    p = 47 * 1.35
    bx, by = fx + .42 * p, fy - 1.12 * p
    # Measured, so the mark is a bell. The ear is kept for what he has heard himself
    places_ = (((328, 424), "The first post", 2), ((687, 318), "The fourth post", 2), ((791, 262), "The lighthouse door", 2), ((440, 237), "Across the water", 3))
    over = ""
    for i, *_ in KNOB:
        ears = "".join(f'<span class="sn-e{"" if i >= need else " no"}" style="left:{at_xy(*xy, OX)[0]:.0f}px;top:{at_xy(*xy, OX)[1]:.0f}px" role="img" aria-label="{nm}: {"all three strikes stand out" if i >= need else "the third strike is under the waves"}" title="{nm}: {"all three strikes stand out here, measured" if i >= need else "the third strike is under the waves here, measured"}">{ic("bell", 18)}</span>'
                       for xy, nm, need in places_)
        over += f'<span class="sn-w d{i}">{rings(bx, by, (3, 6, 11)[i - 1], 30, (20, 27, 34)[i - 1])}{ears}</span>'
    pick = lambda f: "".join(f'<span class="sn-w d{k[0]}">{f(*k)}</span>' for k in KNOB)
    pic_ = f'<div style="position:relative">{seen(pick(lambda i, b, n, l: sea(STACK, 150, 37.2, 43.4, 1, back=b, step=5, sw=3, uid=f"k{i}")), STACK, 150)}<button class="sn-pl sn-a" style="left:12px;top:12px;width:40px;height:40px" aria-label="Hear this moment" title="Hear this moment: 0:37 to 0:43">{ic("play", 18)}</button></div>'
    stops = "".join(f'<label style="left:{(i - 1) * 50}%"><input type="radio" name="duck" id="d{i}"{" checked" if i == 2 else ""} aria-label="{n}"><i></i>{n}</label>' for i, _b, n, _l in KNOB)
    knob = f'<div class="col" style="gap:10px" role="radiogroup" aria-label="How far the waves step back while the bell rings"><b class="b">Waves step back when it rings</b><div class="sn-k"><u></u>{stops}</div></div>'
    says = f'<div class="lp-rd">{av("L")}<p class="grow">{pick(lambda i, b, n, l: l)}</p></div>'
    chk = pick(lambda i, b, n, l: marks_(("bell", "fail" if i == 1 else "pass", "Measured: 2 of 3 strikes stand out clearly" if i == 1 else "Measured: all three strikes stand out clearly", "3"), (None, "none", "There is no sound yet on Windows and Linux", "Did not run on Windows")))
    keep = btn("Keep This", "p", href="Sound.dc.html", key="↵").replace("<a ", '<a title="The game keeps this. You can undo it" ', 1)
    row = f'<div class="row">{keep}<span class="grow"></span>{ib("compare", "Not the waves? Try another bell", href="SoundBell.dc.html")}{ib("mouse", "Take the controls: the bell in AudioMass", href="SoundClip.dc.html")}</div>'
    card = moment(pic_, SAID, knob, says, chk, row, waits=True)
    ear = lambda shp: f'<span class="sn-sky" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">{svg(44, 26, bars(44, 26, SHAPES[shp], lambda t: "white"), "")}</span>'
    rows = (older(ear("music"), BEAT, face("SO"), "SoundMusic", "The Sound designer is on it now")
            + older(ear("bell"), "Recorded, not drawn", ic("check", 14, "color:var(--ok)"), "SoundBell", "You picked this bell out of three"))
    right = panel("Lead", card + rows, tools=ib("clock", "Everything you said", size=24), width=360, end=False, label="Lead", foot=composer("<b>Lead</b>", "What do you hear?"))
    st = f'<div class="lp-st">{game_pic(WO, OX, NEW, alt="The Narrows while the bell rings. Bells mark the places where all three strikes stand out of the waves")}{hud()}{over}{plate("The warning bell", "Finished", "bell_warning.wav: rings 10 s before the bar floods")}</div>'
    d = deck(main_btn("Pause", "pause", "SoundPoint.dc.html", kind="sc", tip="The moment loops, 0:36 to 0:46, with your sound on"), strip(WO - SX - 20, brass=NEW, end=46, span=10, tip="Loops from 0:36 to 0:46. Start at"))
    kw.setdefault("needs", 2)
    kw.setdefault("factory", "Factory running · 4 making · 1 testing · 2 need you")
    return page(st, d, right, tools=bell_tools(""), **kw)


# ---------------------------------------------------------------- 5. the music, while it is being made
LAY = [("Calm", "color-mix(in srgb,var(--g-fog) 45%,white)"), ("Rising", "color-mix(in srgb,var(--g-flame) 62%,var(--g-light))"), ("Danger", "color-mix(in srgb,var(--g-heat) 78%,white)")]
level = lambda s: .675 - .325 * math.cos(s / 90 * 2 * math.pi - 1.338)  # one tide of The Narrows: dry for 38 s


def heart(s, every):
    """Two beats, close together, again and again."""
    q = s % every
    return max(math.exp(-q * 9), .66 * math.exp(-(q - .30) * 9) if q > .30 else 0)


def drum(w, h, kind, col="white", step=3):
    env = dict(old=lambda t: .1 + .75 * math.exp(-((t * 8) % 1) * 5), fast=lambda t: .1 + .8 * math.exp(-((t * 14) % 1) * 4), now=lambda t: .06 + .94 * heart(t * 4.6, 1.02 - .22 * t))[kind]
    return svg(w, h, bars(w, h, env, lambda t: col, step=step), "")


def tide_song(w=W, h=H):
    X = lambda s: s / 90 * w
    Y = lambda v: 592 - (v - .6) * 330
    sand = "L".join(f"{x} {592 + 3 * math.sin(x / 90) + 2 * math.sin(x / 31):.1f}" for x in range(0, w + 12, 12))
    top = "L".join(f"{x} {Y(level(x / w * 90)) + 3.5 * math.sin(x / 24) + 2 * math.sin(x / 11):.1f}" for x in range(0, w + 8, 8))
    out = ('<defs><linearGradient id="snmu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--g-sea)" stop-opacity=".88"></stop><stop offset="1" stop-color="color-mix(in srgb,var(--g-deep) 72%,black)" stop-opacity=".95"></stop></linearGradient>'
           '<linearGradient id="snms" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--g-sand)"></stop><stop offset="1" stop-color="var(--g-wet)"></stop></linearGradient></defs>')
    dip = lambda s: .5 if 28 <= s <= 30 else 1
    ramp = lambda s, a, b: max(0, min(1, (s - a) / 3)) * max(0, min(1, (b - s) / 3))
    rows = [(0, 0, 90, 420, 74, lambda s: dip(s) * (.34 + .28 * abs(math.sin(s * .55)) + .18 * math.sin(s * 1.7))),
            (1, 38, 88.3, 312, 104, lambda s: ramp(s, 37.5, 89) * (.52 + .34 * abs(math.sin(s * .42 + 1))))]
    for i, a, b, y, hh, f in rows:
        out += bars(X(b) - X(a), hh, lambda t, a=a, b=b, f=f: f(a + t * (b - a)), lambda t, i=i: LAY[i][1], x0=X(a), mid=y, step=6).replace('stroke-width="1.6"', 'stroke-width="3.6"')
    beat, s, pulse = 3.5, 50.4, ""
    while s < 77.4:  # two beats close together, then a rest; faster while the water is highest
        beat = 3.5 - 1.1 * math.sin((s - 50) / 28 * math.pi)
        for k, a in enumerate((1, .56, .24, .74, .40, .16)):
            x, y = X(s) + k * 5.6 + (2 if k > 2 else 0), a * 68 * ramp(s, 47.5, 80)
            pulse += f"M{x:.1f} {184 - y:.1f}V{184 + y:.1f}"
        s += beat
    out += f'<path d="M{X(50):.0f} 184H{X(78):.0f}" stroke="{LAY[2][1]}" stroke-width="2.4" stroke-dasharray="2.4 3.6"></path><path d="{pulse}" fill="none" stroke="{LAY[2][1]}" stroke-width="3.6" stroke-linecap="round"></path>'
    ph = X(61)
    out += f'<path d="M{sand}V{h}H0Z" fill="url(#snms)"></path><path d="M{top}V{h}H0Z" fill="url(#snmu)"></path><path d="M{top}" fill="none" stroke="white" stroke-opacity=".85" stroke-width="2.500"></path>'
    out += f'<path d="M{ph:.0f} 92V{h}" stroke="white" stroke-width="2.500"></path><circle cx="{ph:.0f}" cy="92" r="6" fill="white"></circle>'
    return svg(w, h, out, "Dusk walk over one tide of 90 seconds. Calm plays all the time, rising joins when the bar floods at 38 seconds, danger joins when the water is high, from 50 to 78 seconds")


def music(**kw):
    # Does the music do what the water does?
    X = lambda s: s / 90 * W
    layer = lambda i, s, y, tip, on=False: f'<button class="sn-ly{" on" if on else ""}" style="left:{X(s):.0f}px;top:{y}px" title="{tip}"><i style="background:{LAY[i][1]}"></i>{LAY[i][0]}</button>'
    ref = (f'<div class="sn-a sn-rf" style="left:20px;top:84px;width:244px"><span class="p">{crop("deepout", 40, 54, 1.5, 238, 132)}</span><span class="c">“{BEAT}”</span></div>')
    top = f'<div class="lp-pl" style="left:20px;top:12px;height:48px;padding:0 16px 0 8px;gap:10px;font-size:15px;font-weight:600">{face("SO", True)}Turning the drum into a heartbeat<span class="m s" style="font-weight:400">about 6 min left</span></div>'
    b = post(66, X(28), 606, NEW, label="The bell rings at 28 s, and the music makes room for it")
    st = (f'<div class="sn-st sn-sky"><div class="sn-a" style="left:0;top:0">{tide_song()}</div>{b}{layer(0, 1.4, 338, "Piano. Plays all the time")}{layer(1, 38, 238, "Low strings. Join when the bar floods")}'
          f'{layer(2, 50, 72, "Drum and bass. Join when the water is high. Being made now", True)}{ref}{top}{so_window()}</div>')
    mk = lambda i, t: f'<span class="m2" title="{t}">{ic(i, 11)}</span>'
    steps = '<div class="sn-ss" role="group" aria-label="The steps so far">' + "".join(f'<button class="sn-sky{" on" if on else ""}" title="{tip}"><span class="sn-a" style="left:0;bottom:-3px">{drum(106, 32, k)}</span><span class="t">{t}</span>{m}</button>' for t, k, tip, m, on in (
        ("Before", "old", "A steady drum. You heard it", mk("ear", "You heard this one"), False), ("Faster", "fast", "First try. The Sound designer looked at its picture and went on", mk("eye", "Looked at as a picture. Nobody has heard it"), False),
        ("Now", "now", "Two beats, then a rest. It can be heard already", "", True))) + "</div>"
    d = deck(main_btn("Listen", "play", "Game.dc.html", tip="Hear it in the game: one whole tide, with the drum as it is now"), steps, voice("SO", "I cannot hear it. Is it a heart yet?"), say("Tell the Sound designer", 230),
             btn("Take the Controls", "sc", href="SoundNotes.dc.html", icon="mouse").replace("<a ", '<a title="Opens the notes in Signal. The Sound designer waits until you give it back" ', 1))
    return page(st, d, tools=WALL + ib("bell", "The warning bell", size=24, href="SoundBell.dc.html"), needs=0, factory="Factory running · 4 making · 1 testing", places=place("Lead", "run", on=True) + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"), **kw)


# ---------------------------------------------------------------- his own hands
HANDS = dict(needs=0, factory="Factory running · 3 making · 1 testing", places=place("Lead", "run", on=True) + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))


def give(href):
    return deck(btn("Give It Back", "p", href=href, icon="back").replace("<a ", '<a title="The Sound designer goes on from what you changed" ', 1), voice("SO", "I wait. When you save, it is in the game."))


def audiomass(w=1310, h=470):
    """The bell in AudioMass, its third strike selected."""
    end = 4.8
    env = lambda t: max(.012, _hits(t * end, ((.17, 1),), 1.3) if t * end < 1.75 else 0, _hits(t * end, ((1.75, .8),), 1.3) if t * end < 3.15 else 0, _hits(t * end, ((3.15, .56),), 1.5))
    X = lambda s: s / end * w
    a, b = X(3.1), X(4.3)
    out = box(0, 0, w, 24, "var(--el)", 0)
    for i in range(0, 48):
        x = X(i * .1)
        out += ln(f"M{x:.1f} {12 if i % 10 == 0 else 19}V24", "var(--f3)") + (tx(x + 5, 15, f"0:0{i // 10}.0") if i % 10 == 0 and i != 30 else "")
    mid = 24 + (h - 24) / 2
    out += "".join(ln(f"M0 {24 + (h - 24) * k:.1f}H{w}", "var(--bd)") for k in (.125, .25, .375, .5, .625, .75, .875))
    out += box(a, 24, b - a, h - 24, "var(--ac)", 0, .26) + ln(f"M{a:.1f} 24V{h}M{b:.1f} 24V{h}", "var(--ac)", 2)
    out += bars(w, h - 60, env, lambda t: "white" if a <= t * w <= b else GOLD, mid=mid, step=4).replace('stroke-width="1.6"', 'stroke-width="2.4"')
    out += ln(f"M{a:.1f} 0V{h}", "var(--fg)", 1.5)
    return svg(w, h, out, "The bell in AudioMass: three strikes, the third selected")


def overview(w=1310, h=44):
    env = lambda t: max(.02, _hits(t, ((.035, 1), (.365, .8), (.656, .56)), 6.5))
    return svg(w, h, bars(w, h, env, lambda t: "var(--f3)") + box(w * .646, 1, w * .25, h - 2, "var(--ac)", 3, .3), "The whole sound")


def his_words(picture, words, style):
    return f'<div class="sn-a sn-rf lts" style="width:236px;background:var(--is);{style}"><span class="p">{picture}</span><span class="c">“{words}”</span></div>'


def clip(**kw):
    # Let me do it myself: the bell.
    chips = lambda names: "".join(f'<button class="chip c">{n}</button>' for n in names)
    menu = f'<div class="sn-tb" style="height:28px">{chips(("File", "Edit", "Effects", "View"))}</div>'
    bar = (f'<div class="sn-tb">{ib("restart", "Loop", size=24, on=True)}{ib("play", "Play the selection", size=24)}{ib("stop", "Stop", size=24)}{ib("mic", "Record", size=24)}<span class="tsep"></span><span class="mono" style="color:var(--fg)">00:03.100</span>'
           f'<span class="tsep"></span>{chips(("Gain", "Fade In", "Fade Out", "Normalize", "Compressor", "Reverb", "Parametric EQ", "Noise Reduction"))}<span class="grow"></span><span>Sel 1.200 s</span></div>')
    sl = lambda v: f'<div style="position:relative;height:4px;border-radius:2px;background:linear-gradient(90deg,var(--ac) {v}%,var(--ce) {v}%);margin:6px 0"><i style="position:absolute;left:{v}%;top:-6px;width:16px;height:16px;margin-left:-8px;border-radius:50%;background:white"></i></div>'
    gain = (f'<div class="sn-gn" style="left:892px;top:46px" role="group" aria-label="Gain"><div class="row"><b class="b">Gain</b><span class="grow"></span><span>+4.0 dB</span></div>{sl(68)}<div class="row g6">{btn("Preview", "sc", small=True)}<span class="grow"></span>{btn("Apply", "sc", small=True)}</div></div>')
    words = his_words(seen(sea(230, 78, 37.4, 43, 1, step=5, sw=3, uid="h"), 230, 78), SAID, "left:232px;top:34px")
    foot = '<div class="sn-tb f" style="height:28px;gap:16px"><span>48000 Hz</span><span>Mono</span><span>4.8 s</span></div>'
    body = f'{menu}{bar}<div style="position:relative;flex:1;min-height:0">{audiomass(1310, 530)}{gain}{words}</div><div style="border-top:1px solid var(--bd);flex:none">{overview()}</div>{foot}'
    t = tool("AudioMass", "bell_warning.wav", body, who="you", waits="SO", state="Not saved yet", tools=ib("undo", "Undo", size=24) + ib("clock", "Earlier versions of this sound", size=24))
    return page(f'<div class="col" style="flex:1;min-height:0">{t}</div>', give("SoundMix.dc.html"), tools=bell_tools(""), **{**HANDS, **kw})


def roll(w=1088, h=286):
    """Eight bars of Dusk walk: calm above, rising in the middle, danger below. One colour for each layer."""
    cols = [c for _, c in LAY]
    lo, hi, kw, top, vel = 36, 78, 44, 20, 34
    rh = (h - top - vel) / (hi - lo)
    X = lambda beat: kw + (w - kw) * beat / 32
    Y = lambda m: top + (hi - 1 - m) * rh
    out = box(0, 0, w, h, "var(--is)", 0)
    for m in range(lo, hi):
        blk = m % 12 in (1, 3, 6, 8, 10)
        if blk:
            out += box(kw, Y(m), w - kw, rh, "var(--el)", 0)
        out += box(0, Y(m) + .3, kw * (.62 if blk else 1) - 1, rh - .6, "var(--ce)" if blk else "var(--f2)", 0, 1 if blk else .8)
        if m % 12 == 0:
            out += ln(f"M{kw} {Y(m) + rh:.1f}H{w}", "var(--ce)")
    out += box(0, 0, w, top, "var(--el)", 0)
    for b in range(33):
        out += ln(f"M{X(b):.1f} {top if b % 4 else 0}V{h}", "var(--ce)" if b % 4 == 0 else "var(--bd)")
        if b % 4 == 0 and b < 32:
            out += tx(X(b) + 5, 14, str(b // 4 + 1))
    chords = [(62, 65, 69), (62, 65, 70), (60, 65, 69), (60, 64, 67), (62, 65, 69), (62, 67, 70), (61, 64, 69), (62, 65, 69)]
    roots = [38, 46, 41, 48, 38, 43, 45, 38]
    tune = [(0, 1.5, 74), (1.5, .5, 72), (2, 2, 69), (4, 1.5, 70), (5.5, .5, 72), (6, 2, 74), (8, 1, 72), (9, 1, 69), (10, 2, 65), (12, 3, 67), (16, 1.5, 74), (17.5, .5, 76), (18, 2, 77),
            (20, 1.5, 74), (21.5, .5, 70), (22, 2, 67), (24, 1, 69), (25, 1, 73), (26, 2, 76), (28, 3.5, 74)]
    notes = [[], [], []]
    notes[0] = [(b, d, m, .75) for b, d, m in tune]
    for i, c in enumerate(chords):
        for k in range(4):
            notes[0].append((i * 4 + k + .0 if k % 2 else i * 4 + k + .5, .45, c[k % 3], .45))
        notes[1] += [(i * 4, 3.8, c[0] - 9 if (c[0] - 9) % 12 in (0, 2, 4, 5, 7, 9, 10) else c[0] - 10, .6), (i * 4 + (0 if i % 2 else 2), 1.8 if i % 2 == 0 else 3.8, c[1] - 12, .55)]
        for k in ((0, .5, 2, 2.5) if i > 3 else (0, .5)):  # a heart: two beats, then a rest
            notes[2].append((i * 4 + k, .28, roots[i], .95 if k in (0, 2) else .6))
    for j, c in enumerate(cols):
        for b, d, m, v in notes[j]:
            out += box(X(b) + .5, Y(m), max(3, X(b + d) - X(b) - 1), rh, c, 1.5)
            out += ln(f"M{X(b) + 1.5 + j * 3:.1f} {h - 2}v-{v * (vel - 8):.1f}", c, 2)
    out += box(0, h - vel, kw, vel, "var(--el)", 0) + ln(f"M0 {h - vel}H{w}", "var(--ce)") + tx(6, h - vel / 2 + 4, "Force")
    ph = X(18.2)
    out += ln(f"M{ph:.1f} 0V{h}", "var(--fg)", 1.5) + f'<path d="M{ph - 5:.1f} 0h10l-5 7Z" fill="var(--fg)"></path>'
    return svg(w, h, out, "Eight bars of Dusk walk as notes, one colour for each of the three layers: calm, rising, danger")


def notes(**kw):
    # Let me do it myself: the music.
    tl = '<div class="sn-tl">' + "".join(f'<div class="t1{" on" if i == 2 else ""}"><i style="background:{c}"></i><span class="grow">{n}</span>{ib("speaker", f"Mute {n}", size=24)}</div>' for i, (n, c) in enumerate(LAY)) + f'<div style="padding:8px"><button class="chip c">{ic("plus", 14)}Add track</button></div></div>'
    bar = ('<div class="sn-tb f">' + ib("restart", "Back to the start", size=24) + ib("play", "Play", size=24) + ib("stop", "Stop", size=24) + '<span class="tsep"></span><span class="mono" style="color:var(--fg)">5:3:048</span><span style="margin-left:12px">66 BPM</span><span style="margin-left:12px">Quantize 1/8</span></div>')
    words = his_words(crop("deepout", 40, 54, 1.5, 230, 110), BEAT, "left:4px;bottom:12px;width:178px").replace("width:236px;", "").replace("width:230.00px", "width:172px")
    body = f'<div style="display:flex;flex:1;min-height:0;position:relative">{tl}<div class="grow" style="overflow:hidden">{roll(1124, 628)}</div>{words}</div>{bar}'
    t = tool("Signal 0.5", "dusk_walk.mid", body, who="you", waits="SO", state="Not saved yet", tools=ib("undo", "Undo", size=24) + ib("clock", "Earlier versions of this music", size=24))
    return page(f'<div class="col" style="flex:1;min-height:0">{t}</div>', give("SoundMusic.dc.html"), tools=WALL, game=False, **{**HANDS, **kw})


SCREENS = [
    S("Sound", "Sound: every sound at its moment, one click from being heard", sound(), "sound"),
    S("SoundBell", "The bell in the game, three ways", bell(), "sound"),
    S("SoundPoint", "Point at a piece of a sound and say it", point(), "sound"),
    S("SoundMix", "One knob: the waves make room for the bell", mix(), "sound"),
    S("SoundMusic", "The music over one tide, while it is made", music(), "sound"),
    S("SoundClip", "Take the controls: the bell in AudioMass", clip(), "sound"),
    S("SoundNotes", "Take the controls: the music in Signal", notes(), "sound"),
]
