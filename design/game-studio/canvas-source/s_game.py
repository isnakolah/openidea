"""Game: more ways to direct. Notes while playing, one knob, versions to flip through, how it works, what changed, something big.
And GameTimeline, the evidence of one run. All of it stands on the parts of the loop (s_loop.py) and keeps its places."""
import kit
from kit import *
from kit import _spline
from s_loop import (FOOT, H, KEEPER, LAMP, NEW, OLD, OY, STACK, SX, W, WO, Z, _pct, at_xy, bell, close, cut, deck, defs, face, frame, game_pic, hud, join, main_btn, moment,
                    model, near, older, say, spot, strip, voice, windows)
from s_work import shot
from s_world import ways

USES = ["s_work", "s_loop", "s_world"]
kit.P.setdefault("heart", "M8 13.500C3 10 1.800 7.800 1.800 5.700a3 3 0 0 1 6.200-1.400 3 3 0 0 1 6.200 1.400C14.200 7.800 13 10 8 13.500Z")

kit.P.setdefault("tide", "M1.500 6q2.200-2.200 4.300 0t4.300 0 4.300 0M1.500 10.500q2.200-2.200 4.300 0t4.300 0 4.300 0")
kit.P.setdefault("grip", "M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01")

EXTRA_CSS = """
.gm-nt{position:absolute;height:32px;padding:0 12px 0 9px;gap:7px;font-size:13px}.gm-nt:hover{color:var(--fg);background:var(--el)}
.gm-nt.on{box-shadow:0 0 0 2px var(--ac),0 1px 5px rgba(0,0,0,.25)}.gm-nt.on>svg:first-child{color:var(--ac)}
.gm-stm{position:absolute;width:2px;background:var(--is);box-shadow:0 0 2px rgba(0,0,0,.5)}.gm-stm.on{background:var(--ac)}
.gm-key{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:5px;background:var(--sel);box-shadow:inset 0 0 0 1px var(--ac);font-weight:600;font-size:12px}
.gm-k{display:flex;flex-direction:column;gap:12px}.gm-k input,.gm-v input{position:absolute;opacity:0;width:1px;height:1px}
.gm-sl{position:relative;height:44px;margin:0 16px}.gm-sl>u{position:absolute;left:0;right:0;top:12px;height:4px;border-radius:2px;background:var(--ce)}
.gm-sl label{position:absolute;top:0;width:44px;height:44px;margin-left:-22px;display:flex;flex-direction:column;align-items:center;cursor:pointer;font-size:12px;color:var(--f2)}
.gm-sl label i{width:8px;height:8px;margin:10px 0 9px;border-radius:50%;background:var(--f3);box-shadow:0 0 0 2px var(--is);transition:none}
.gm-sl label:has(:checked){color:var(--fg);font-weight:600}.gm-sl label:has(:checked) i{width:20px;height:20px;margin:4px 0 3px;background:var(--ac);box-shadow:0 0 0 3px var(--is),0 1px 5px rgba(0,0,0,.35)}
.gm-sl label:has(:focus-visible) i,.gm-v label:has(:focus-visible) .p{outline:2px solid var(--ac);outline-offset:4px}
.gm-w{display:none}.gm-sp{position:relative;height:28px;border-radius:5px;background:color-mix(in srgb,var(--g-sand) 42%,var(--is));overflow:hidden}
.app:has(#k1:checked) .k1,.app:has(#k2:checked) .k2,.app:has(#k3:checked) .k3{display:block}
.app:has(#v1:checked) .v1,.app:has(#v2:checked) .v2,.app:has(#v3:checked) .v3{display:block}
.gm-v{position:absolute;display:flex;gap:10px}.gm-v label{display:block;width:124px;cursor:pointer;position:relative}.gm-v .p{display:block;position:relative;width:124px;height:84px;border-radius:7px;overflow:hidden;box-shadow:0 0 0 2px white,0 1px 6px rgba(0,0,0,.35)}
.gm-v label:has(:checked) .p{box-shadow:0 0 0 3px var(--ac),0 0 0 5px white}.gm-v .n{position:absolute;left:6px;top:6px;width:20px;height:20px;border-radius:5px;background:var(--is);color:var(--fg);font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}
.gm-v .c{position:absolute;left:0;right:0;bottom:0;padding:14px 8px 5px;color:white;font-size:13px;line-height:17px;font-weight:600;background:linear-gradient(transparent,rgba(12,24,34,.72))}.gm-v label:has(:checked) .n{background:var(--ac);color:white}
.gm-x{position:absolute;left:0;top:0;pointer-events:none}.gm-x *{vector-effect:non-scaling-stroke}
.gm-xn{position:absolute;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 8px;border-radius:6px;background:var(--is);color:var(--fg);box-shadow:0 1px 5px rgba(0,0,0,.25);font-size:13px;font-weight:600;white-space:nowrap}.gm-xn:hover{background:var(--el);color:var(--fg)}.gm-xn.on{box-shadow:0 0 0 2px var(--ac),0 1px 5px rgba(0,0,0,.25)}.gm-xn svg{color:var(--f2)}
.gm-ca{display:block;color:var(--fg);font-size:13px;line-height:18px}.gm-ca:hover{color:var(--fg)}.gm-ca .pr2{position:relative;display:flex;gap:2px;border-radius:8px;overflow:hidden}.gm-ca:hover .pr2{outline:2px solid var(--ac);outline-offset:2px}
.gm-ca .pr2>.h{position:relative;display:block;flex:1;height:158px;overflow:hidden;background:var(--el)}.gm-ca .c{display:flex;align-items:center;gap:8px;padding-top:8px;font-weight:600}
.gm-go{position:absolute;right:8px;bottom:8px;width:28px;height:28px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.35)}
.gm-pl{position:relative;width:196px;background:var(--is);border-radius:10px;box-shadow:0 1px 6px rgba(0,0,0,.3);padding:6px;color:var(--fg)}.gm-pl .p{position:relative;display:block;height:104px;border-radius:6px;overflow:hidden}.gm-pl.late{background:color-mix(in srgb,var(--is) 80%,transparent)}.gm-pl.late .p{filter:grayscale(1);opacity:.6}
.gm-pl .c{display:flex;align-items:center;gap:6px;height:30px;padding:0 0 0 6px;font-size:13px;font-weight:600}.gm-no{position:absolute;width:24px;height:24px;border-radius:50%;background:var(--ac);color:white;font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px white,0 1px 5px rgba(0,0,0,.4)}
.gm-tr{position:relative;flex:none;border-top:1px solid var(--bd);padding:0 0 8px;font-size:12px}
.gm-r{position:relative;display:flex;align-items:center}.gm-r+.gm-r{border-top:1px solid var(--bd)}
.gm-r>.lb{width:132px;flex:none;padding-left:20px;line-height:16px;font-weight:600}.gm-r>.lb span{display:block;font-size:11px;line-height:14px;font-weight:400;color:var(--f2)}
.gm-r>.a{position:relative;width:1140px;flex:none;height:100%}.gm-r svg text{font:400 11px Inter,system-ui,sans-serif;fill:var(--f2)}
.gm-r .tm{position:absolute;top:50%;transform:translate(-50%,-50%);font-size:11px;color:var(--f2)}
.gm-sv{position:absolute;top:50%;width:9px;height:9px;margin:-4.500px 0 0 -4.500px;transform:rotate(45deg);border-radius:2px;background:var(--f3)}.gm-sv.on{background:var(--ac);width:13px;height:13px;margin:-6.500px 0 0 -6.500px}
.gm-e{position:absolute;z-index:2;display:flex;align-items:center;gap:5px;height:20px;white-space:nowrap}.gm-e svg{flex:none;background:var(--is);border-radius:4px;box-shadow:0 0 0 2px var(--is)}
.gm-ov{position:absolute;top:0;bottom:0;left:132px;width:1140px;pointer-events:none}.gm-ov>*{position:absolute}
.gm-tg{top:4px;height:18px;line-height:18px;padding:0 5px;border-radius:4px;font-size:11px;font-weight:600;transform:translateX(-50%);white-space:nowrap}
.gm-lg{position:absolute;pointer-events:none;mix-blend-mode:screen}.gm-cr{position:relative;height:40px;display:flex;align-items:center}
.gm-cr>u{position:absolute;left:0;top:8px;height:24px;width:100%;border-radius:5px;background:color-mix(in srgb,var(--g-sand) 60%,var(--is))}.gm-f{position:absolute;left:0;top:8px;height:24px;border-radius:5px 0 0 5px;background:var(--ac)}
.gm-cr>i.k{position:absolute;top:2px;width:2px;height:36px;background:var(--fg)}.gm-cr .l{z-index:1;position:absolute;top:8px;height:24px;display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;white-space:nowrap}
.gm-sw .lp-sw{transform-box:fill-box;transform-origin:50% 0;transform:rotate(24deg)}
@media (prefers-reduced-motion:no-preference){.gm-sw .lp-sw{animation:gmsw .800s ease-in-out infinite alternate}@keyframes gmsw{from{transform:rotate(26deg)}to{transform:rotate(-26deg)}}}
"""


# ---------------------------------------------------------------- the game at another moment, full size
def _im(st):
    return pic("narrows", "", style=f"position:absolute;left:0;top:0;width:{1200 * Z:.0f}px;height:{675 * Z:.0f}px;max-width:none;{st}")


def keeper(x, y, k=1.0, st=""):
    """The Keeper with the lantern, their feet at (x, y) of the picture, k times as large as in it."""
    go = f"transform-origin:{529 / 12:.2f}% {410 / 6.75:.2f}%;transform:translate({(x - 529) * Z:.1f}px,{(y - 410) * Z:.1f}px) scale({k:.3f});{st}"
    return _im(f"clip-path:{_pct(KEEPER)};{go}") + _im(f"clip-path:{_pct(LAMP)};{go}")


def at_bar(v):
    """Where the Keeper stands v of the way along the bar (posts at .13 .35 .57 .79), and how large."""
    p = [(0, 330, 498), (.13, 362, 488), (.35, 513, 431), (.38, 529, 410), (.57, 622, 397), (.79, 700, 362), (1, 742, 352)]
    for (a, x0, y0), (b, x1, y1) in zip(p, p[1:]):
        if v <= b:
            q = (v - a) / (b - a)
            x, y = x0 + (x1 - x0) * q, y0 + (y1 - y0) * q
            return x, y, 1 + (y - 410) * .0051
    return 742, 352, .7


def empty_pic(w, ox, brass=NEW, over="", post="", dim=62, alt="The Narrows at dusk"):
    """The game with nobody on the bar: the sand beside the Keeper is laid over them. over: what goes on top. post: another bell post."""
    dx, dy = -100, 27
    m = lambda cx, cy, rx, ry: f"radial-gradient(ellipse {rx * Z:.0f}px {ry * Z:.0f}px at {(cx + dx) * Z:.0f}px {(cy + dy) * Z:.0f}px,black 74%,transparent)"
    mk = m(531, 374, 34, 54) + "," + m(552, 377, 17, 16)
    hole = _im(f"-webkit-mask-image:{mk};mask-image:{mk};transform:translate({-dx * Z:.1f}px,{-dy * Z:.1f}px)")
    # the light their lantern threw here goes with them
    hole += (f'<span style="position:absolute;left:{470 * Z:.0f}px;top:{330 * Z:.0f}px;width:{190 * Z:.0f}px;height:{140 * Z:.0f}px;mix-blend-mode:multiply;'
             f'background:radial-gradient(ellipse 50% 46% at 48% 50%,color-mix(in srgb,var(--g-wet) {dim}%,white),white 100%)"></span>')
    b = post or bell(47 * Z, FOOT[0] * Z - ox, FOOT[1] * Z - OY, brass, soft=.3)
    lay_ = lambda inner: f'<span style="position:absolute;left:{-ox}px;top:{-OY}px;width:{1200 * Z:.0f}px;height:{675 * Z:.0f}px">{inner}</span>'
    return shot("narrows", w, H, (ox + w / 2) / Z, (OY + H / 2) / Z, Z, alt=alt, style="position:absolute;left:0;top:0", inner=lay_(hole) + near(ox) + b + lay_(over))


CALM = dict(needs=0, factory="Factory running · 4 making · 1 testing", places=place("Lead", "run", on=True) + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))


def ask_(words, w):
    """The loop's line to talk in; its microphone opens the notes."""
    return say(words, w).replace(ib("mic", "Hold to talk"), ib("mic", "Hold to talk", href="GameNotes.dc.html"))


def screen(stage_, deck_, right="", card="", sec="play", **kw):
    """The loop's own frame: the picture, one row under it, and the Lead when there is something to follow."""
    use(LANTERN)
    for k, v in CALM.items():
        kw.setdefault(k, v)
    tools = (ib("speaker", "Sound is on", size=24) + ib("clock", "The whole last minute", size=24, href="GameTimeline.dc.html") + ib("compare", "Versions to flip through", on=sec == "versions", size=24, href="GameCompare.dc.html")
             + ib("expand", "Fill the window", size=24))
    main = tabs("game") + sections("game", "feel" if sec in ("feel", "versions") else "play", tools) + f'<div class="lp-b">{defs()}{stage_}{deck_}{card}</div>'
    return app(main, right, right_on="lead" if right else None, run="up", **kw)


def stage_(picture, over="", win="lamp", marks=True):
    return f'<div class="lp-st">{picture}{hud() if marks else ""}{over}{plate()}{windows(win, brass=NEW) if win else ""}</div>'


def plate(name="The Narrows", how="Finished", tip="The Narrows: finished, and being played"):
    return f'<a class="lp-pl lp-at" href="World.dc.html" title="{tip}">{name}{state(how, words=False)}</a>'


def light(x, y, rx, ry, a=80, c="var(--g-light)"):
    """Light that falls on the picture, at (x, y) of the stage."""
    return f'<span class="gm-lg" style="left:{x - rx:.0f}px;top:{y - ry:.0f}px;width:{2 * rx}px;height:{2 * ry}px;background:radial-gradient(closest-side,color-mix(in srgb,{c} {a}%,transparent),color-mix(in srgb,{c} {a * .5:.0f}%,transparent) 34%,color-mix(in srgb,{c} {a * .15:.0f}%,transparent) 68%,transparent)"></span>'


# ---------------------------------------------------------------- 1. notes while playing
NW, SPAN = 968, 41  # the strip of this run, and its seconds
KINDS = {"brush": "A change", "ask": "A question", "heart": "Keep this"}


def notes(**kw):
    # What do I think, while I think it?
    n = 7
    fw = (NW - 2 * (n - 1)) / n
    X = lambda t: SX + t / SPAN * (NW - fw) + fw / 2
    top, over = 650, ""
    for t, icon, words, w, href in ((10, "brush", "Can’t see the bell from here", 216, "GameCompare"), (21, "brush", "Walk feels slow", 142, "GameFeel"), (29, "heart", "Love this light", 134, "GameCatchUp")):
        tip = f"0:{t}. {KINDS[icon]}: this is how the Lead hears it. Click to say it is something else"
        over += (f'<span class="gm-stm" style="left:{X(t) - 1:.0f}px;top:{top + 30}px;height:28px"></span>'
                 f'<a class="lp-pl gm-nt" style="left:{X(t) - w / 2:.0f}px;top:{top}px;width:{w}px" href="{href}.dc.html" title="{tip}">{ic(icon, 16, "color:var(--f2)")}{words}</a>')
    end = SX + NW - 1
    over += (f'<span class="gm-stm on" style="left:{end - 1}px;top:{top + 30}px;height:28px"></span>'
             f'<span class="lp-pl gm-nt on" style="right:{W - end - 1}px;top:{top}px" role="status" title="You are talking. The game goes quiet while you do">{ic("mic", 16)}Can I still make it?{ic("waveform", 16, "color:var(--ac)")}</span>')
    d = deck(main_btn("Send 4", "send", "GameFeel.dc.html", key="↵", tip="Send the notes together. Nothing starts before that"),
             strip(NW, n, SPAN, SPAN, brass=NEW, tip="Listen to"),
             '<span class="row g6" title="Hold V and talk. The game goes on"><span class="gm-key">V</span>Hold to talk</span><span class="grow"></span>' + ib("pause", "Pause (space)", href="GamePaused.dc.html").replace('class="ib"', 'class="ib f"'))
    return screen(stage_(game_pic(W, 0, NEW)), d, card=over, **kw)


# ---------------------------------------------------------------- 2. one knob
OX = 232
KNOB = ((1, 2.1, 36, "Harsh. One slip and you drown."), (2, 2.4, 31, "Tense. This is how it is now."), (3, 2.9, 26, "Easier. The tide stops chasing you."))


def feel(**kw):
    # Is this the walk I want, and what does it do to the game?
    ghost, solid = "", ""
    for i, v, s, _ in KNOB:
        x, y, k = at_bar(.50 * v / 2.4)
        lx, ly = at_xy(x + 24 * k, y - 32 * k)
        solid += f'<span class="gm-w k{i}">{light(lx, ly + 28, 120, 46, 46)}{keeper(x, y, k)}</span>'
    x, y, k = at_bar(.50)
    was = "opacity:.42;filter:saturate(.35) brightness(1.25)"
    gx, gy = at_xy(x, y - 78 * k, OX)
    ghost = f'<span class="gm-w k1">{keeper(x, y, k, was)}</span><span class="gm-w k3">{keeper(x, y, k, was)}</span>'
    tag_ = "".join(f'<span class="gm-w k{i}"><span class="lp-pl" style="left:{gx - 26:.0f}px;top:{gy - 34:.0f}px;height:26px;padding:0 9px;font-size:12px" title="Where the Keeper would be at 2.4 m/s, as it is now">At 2.4</span></span>' for i in (1, 3))
    stops = "".join(f'<label style="left:{(v - 2.1) / .8 * 100:.1f}%" title="{t}"><input type="radio" name="walk" id="k{i}"{" checked" if i == 3 else ""} aria-label="{v} metres a second"><i></i>{v}</label>'
                    for (i, v, _s, _l), t in zip(KNOB, ("Tried before: Heavy boots", "In the game: Steady walk", "Tried before: Light step")))
    pick = lambda f: "".join(f'<span class="gm-w k{i}">{f(i, v, s, l)}</span>' for i, v, s, l in KNOB)
    knob = (f'<div class="gm-k" role="radiogroup" aria-label="Walk speed, metres a second"><div class="row"><b class="b grow">Walk speed</b><b class="b" style="font-size:15px">{pick(lambda i, v, s, l: f"{v} m/s")}</b></div>'
            f'<div class="gm-sl"><u></u>{stops}</div></div>')
    says = f'<div class="lp-rd">{av("L")}<p class="grow">{pick(lambda i, v, s, l: l)}</p>{ib("link", "The bell was asked for with the way across left alone. This changes it", href="Request.dc.html")}</div>'
    keep_ = btn(f"Keep {pick(lambda i, v, s, l: str(v))}", "p", href="Game.dc.html", key="↵").replace("<a ", '<a style="gap:5px" title="The game keeps this walk. You can undo it" ', 1)
    seen = f'<div style="position:relative;height:104px;overflow:hidden"><span style="position:absolute;left:0;top:0;width:{W}px;height:{H}px;transform-origin:0 0;transform:translate(-190px,-311px) scale(.66)">{empty_pic(W, 0, over=keeper(*spot(22)))}</span><button class="lp-pl" style="left:8px;bottom:8px;height:26px;padding:0 9px 0 6px;gap:5px;font-size:12px" title="Play this moment again">{ic("play", 12)}0:21</button></div>'
    card = moment(seen, "Walk feels slow", knob, says, f'<div class="row">{keep_}<span class="grow"></span>{ib("compare", "Not the speed? Try whole versions", href="GameCompare.dc.html")}</div>')
    pc = lambda inner: f'<span style="position:absolute;inset:0">{inner}</span>'
    rows = (older(pc(close(52, 34, NEW, ppm=32)), "Can’t see the bell from here", '<span class="row g6 m" title="Three versions are ready to flip through">3</span>', "GameCompare", "Three versions are ready to flip through")
            + older(pc(frame(30, 52, 34, .2, NEW)), "Love this light", ic("heart", 14, "color:var(--dg)"), "GameCatchUp", "Kept. After later work the agents play this moment again, and tell you if the light has changed")
            + older(pc(frame(41, 52, 34, .2, NEW)), "Can I still make it?", '<b class="b">No</b>', "GameXray", "No: the far half floods 7 s later. See how it works"))
    right = panel("Lead", card + rows, tools=ib("clock", "Everything you said", size=24), width=360, end=False, label="Lead", foot=composer("<b>Lead</b>", "Say something"))
    # the crossing, under the game: the bar is dry for 38 s
    cw = WO - SX - 20
    px = lambda s: s / 38 * cw
    run = "".join(f'<span class="gm-w k{i}"><span class="gm-f" style="width:{px(s):.0f}px"></span>'
                  + f'<span class="l" style="left:12px;color:white">{ic("walk", 16)}{s} s</span><span class="l" style="{"right:40px" if s < 36 else "right:" + str(round(cw - px(s)) + 12) + "px;color:white"}">{38 - s} s to spare</span></span>' for i, v, s, l in KNOB)
    cross = (f'<div class="gm-cr" style="width:{cw}px" role="img" aria-label="The crossing against the 38 seconds the bar is dry"><u></u>{run}<i class="k" style="left:{px(31):.0f}px" title="Now: 31 s, 7 s to spare"></i>'
             f'<span class="l" style="right:10px" title="The bar floods at 38 s">{ic("tide", 16, "color:var(--g-deep)")}</span></div>')
    d = deck(main_btn("Pause", "pause", "GamePaused.dc.html", kind="sc"), cross)
    st = stage_(empty_pic(WO, OX, over=ghost + solid, alt="The Keeper crosses the bar at the speed being tried; a pale one shows where they would be now"), tag_)
    return screen(st, d, right, sec="feel", **{k: v for k, v in kw.items()})


# ---------------------------------------------------------------- 3. versions, flipped at the same moment
def compare(**kw):
    # Which one makes me look?
    fx, fy = at_xy(*FOOT)
    p = 47 * Z
    bx, by = fx + .42 * p, fy - 1.12 * p  # the bell itself
    LIT = "color-mix(in srgb,var(--g-light) 78%,white);--k:var(--g-flame)"
    arcs = lambda x, y, r: "".join(f'<path d="M{x + sx * r * .72:.1f} {y - r * .28:.1f}A{r} {r} 0 0 {1 if sx > 0 else 0} {x + sx * r * .72:.1f} {y + r * .62:.1f}" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" opacity=".9"></path>' for sx in (-1, 1))
    v1 = bell(p * 1.42, fx, fy + 4, NEW, soft=.3)
    v2 = bell(p, fx, fy, NEW, cls="gm-sw", inner=model(swing=True)) + f'<svg class="gm-x" width="{W}" height="{H}" aria-hidden="true">{arcs(bx, by, 34)}</svg>'
    v3 = light(bx, fy + 6, 230, 58, 88) + light(bx, by, 150, 120, 74) + bell(p, fx, fy, LIT, soft=.3) + light(bx, by, 46, 46, 100)
    x, y, k = spot(16)
    x += 12
    lx, ly = at_xy(x + 24 * k, y - 4)
    base = empty_pic(W, 0, over=keeper(x, y, k) + light(lx + 10, ly + OY, 130, 44, 50), post=" ", alt="The Narrows from the shore, where you said it")
    pic_ = base + "".join(f'<span class="gm-w v{i}">{v}</span>' for i, v in ((1, v1), (2, v2), (3, v3)))
    small = ((1, "Bigger", close(124, 84, NEW, ppm=78, at=(.12, 1.40))), (2, "Swings", close(124, 84, NEW, ppm=54, at=(.22, 1.40), inner=model(swing=True), cls="gm-sw")),
             (3, "Glows", close(124, 84, LIT, ppm=54, at=(.22, 1.40)) + light(73, 48, 60, 54, 90)))
    tiles = "".join(f'<label title="{t}. Press {i}"><input type="radio" name="ver" id="v{i}"{" checked" if i == 3 else ""} aria-label="{t}"><span class="p">{q}<span class="n">{i}</span><span class="c">{t}</span></span></label>' for i, t, q in small)
    over = f'<div class="gm-v" style="right:98px;bottom:18px" role="radiogroup" aria-label="Three versions. Flip with 1, 2 and 3 while you play">{tiles}</div>'
    line = "".join(f'<span class="gm-w v{i}">{t}</span>' for i, t in ((1, "Safe. It only grows."), (2, "It moves, so you look. My pick."), (3, "Clearest. But your rule is one flame.")))
    d = deck(main_btn("Pick This", "check", "Game.dc.html", key="↵", tip="This one goes into the game. The other two are kept with the note"), strip(SW_, 7, 16, 10, events=(), brass=NEW, tip="Loops from 0:06 to 0:16. Start at"),
             voice("L", line), ask_("Or mix two", 280))
    return screen(stage_(pic_, over), d, sec="versions", **kw)


SW_ = 440


# ---------------------------------------------------------------- 4. see how it works
SAND = [(285, 460), (330, 441), (400, 415), (470, 394), (512, 380), (560, 358), (600, 350), (660, 340), (704, 342), (722, 352), (741, 371), (700, 384), (655, 401), (638, 418), (618, 427), (584, 432), (553, 447), (515, 463), (470, 480), (425, 496), (392, 519), (343, 547), (326, 516), (303, 487)]
EDGE = SAND[10:22]
HALF = [(560, 358), (600, 350), (660, 340), (704, 342), (722, 352), (741, 371), (700, 384), (655, 401), (638, 418), (618, 427), (584, 432)]


def xray(**kw):
    # How does my game do that?
    dd = lambda pts, close_=True: _spline(pts, closed=close_)
    shp = (f'<path d="{dd(SAND)}" fill="white" fill-opacity=".16" stroke="white" stroke-width="2" stroke-dasharray="6 5"></path>'
           f'<path d="{dd(HALF)}" fill="var(--g-deep)" fill-opacity=".62"></path>'
           f'<path d="{dd(EDGE, False)}" fill="none" stroke="white" stroke-width="7" stroke-linecap="round"></path><path d="{dd(EDGE, False)}" fill="none" stroke="var(--ac)" stroke-width="4" stroke-linecap="round"></path>'
           '<ellipse cx="553" cy="405" rx="62" ry="24" fill="var(--g-light)" fill-opacity=".35" stroke="var(--g-light)" stroke-width="2.500" stroke-dasharray="2 5" stroke-linecap="round"></ellipse>'
           '<rect x="509" y="331" width="40" height="82" rx="19" fill="white" fill-opacity=".14" stroke="white" stroke-width="2.500"></rect>'
           '<rect x="800" y="211" width="18" height="28" rx="2" fill="white" fill-opacity=".25" stroke="white" stroke-width="2.500"></rect>'
           + "".join(f'<path d="M{506 - r * .8:.0f} {404 - r * .6:.0f}A{r} {r} 0 0 0 {506 - r * .8:.0f} {404 + r * .6:.0f}" fill="none" stroke="white" stroke-width="2.500" stroke-linecap="round"></path>' for r in (46, 58, 70))
           + '<path d="M632 316L598 388" stroke="white" stroke-width="2" stroke-linecap="round"></path><path d="M250 420L322 470" stroke="white" stroke-width="2.500" stroke-dasharray="2 6" stroke-linecap="round"></path><path d="M338 506L432 455" stroke="var(--g-route)" stroke-opacity=".5" stroke-width="7" stroke-linecap="round"></path>')
    svg_ = f'<svg class="gm-x" style="top:{-OY}px" width="{1200 * Z:.0f}" height="{675 * Z:.0f}" viewBox="0 0 1200 675" aria-hidden="true">{shp}</svg>'
    lab = lambda x, y, icon, t, tip: f'<button class="gm-xn" style="left:{x}px;top:{y}px" title="{tip}">{ic(icon, 15)}{t}</button>'
    labs = (lab(436, 604, "walk", "You can walk here", "Game makers call this a walkable area") + lab(934, 506, "tide", "Floods first", "Lower ground. The water gets here 10 s after the bell")
            + lab(604, 366, "users", "Bumps into things", "Game makers call this a collision shape. It is 0.4 m wide and 1.7 m tall").replace(ic("users", 15), ic("cube", 15))
            + lab(790, 366, "sun", "Lantern light", "Only the lantern gives this light. It goes out with the flame") + lab(478, 484, "speaker", "Makes sound", "The sound comes from the bell, so you can tell where it is")
            + lab(262, 498, "sun", "Sun", "Low, from behind you. It makes every long shadow") + lab(1128, 218, "flag", "Finish", "Reach the door with the lantern lit"))
    cx, cy = 836, 578
    card = (f'<section class="lp-cd" style="left:{cx}px;top:{cy}px;width:356px" aria-label="What rings the bell"><div class="hdr">{ic("bell", 16)}<b>Water here rings the bell</b><span class="grow"></span>{ib("x", "Close (esc)", href="GamePaused.dc.html")}</div>'
            f'<div class="lp-3" style="justify-content:flex-start"><button title="Ask for it: about 5 min">{ic("brush", 14)}Ring it sooner</button><button title="Ask the Lead. Nothing is changed">{ic("ask", 14)}Why 10 s?</button>'
            f'<span class="kt kq" style="align-self:center;margin-left:6px" title="The word game makers use for this. It works in every search">trigger</span></div></section>')
    ex, ey = at_xy(600, 430)
    over = svg_ + labs + join(cx + 1, cy + 34, round(ex), round(ey))
    d = deck(f'<span class="wd-m">{main_btn("Play", "play", "Game.dc.html")}</span>', ways("How it works"), strip(brass=NEW), '<span class="grow"></span>', ask_("Ask about anything", 203))
    return screen(stage_(game_pic(W, 0, NEW), over), d, card=card, **kw)


# ---------------------------------------------------------------- 5. what changed while he was away
def crop(key, w, h, cx, cy, z, inner="", alt="", ph=675):
    x, y = min(0, max(w - 1200 * z, w / 2 - cx * z)), min(0, max(h - ph * z, h / 2 - cy * z))
    return f'<span style="position:absolute;left:0;top:0;width:{w}px;height:{h}px;overflow:hidden">{pic(key, alt, style=f"position:absolute;max-width:none;left:{x:.0f}px;top:{y:.0f}px;width:{1200 * z:.0f}px;height:{ph * z:.0f}px")}{inner}</span>'


def catchup(**kw):
    # Is anything I liked gone? What is new?
    bw, ox = 872, 300
    fog = (f'<span style="position:absolute;left:{bw // 2}px;right:0;top:0;bottom:0;overflow:hidden"><span style="position:absolute;left:{-(bw // 2)}px;top:0;width:{bw}px;height:{H}px;filter:contrast(.74) brightness(1.12) saturate(.55)">{game_pic(bw, ox, NEW, alt="The same moment now, in fog")}</span>'
           '<span style="position:absolute;inset:0;background:linear-gradient(color-mix(in srgb,white 40%,transparent),color-mix(in srgb,white 28%,transparent) 62%,transparent)"></span></span>')
    grip = (f'<span style="position:absolute;left:{bw // 2 - 1}px;top:0;bottom:0;width:3px;background:white"></span><button class="gm-go" style="left:{bw // 2 - 16}px;right:auto;bottom:auto;top:200px;width:34px;height:34px;cursor:ew-resize" title="Drag to compare" aria-label="Drag to compare">{ic("compare", 16)}</button>')
    cap = lambda x, t: f'<span class="lp-tx lp-a" style="{x};bottom:18px;font-size:15px;line-height:20px;font-weight:600">{t}</span>'
    head = f'<div class="lp-pl" style="left:20px;top:12px;height:48px;padding:0 16px 0 14px;gap:10px;font-size:15px;font-weight:600">{ic("heart", 18, "color:var(--dg)")}The light you loved has changed</div>'
    left = f'<div style="position:relative;width:{bw}px;height:{H}px;overflow:hidden;flex:none">{game_pic(bw, ox, NEW, alt="The Narrows as you kept it: low warm sun, clear air")}{fog}{grip}{head}{cap("left:20px", "Kept")}{cap("right:20px", "Now")}</div>'

    def change(who, words, a, b, tip, icon="play"):
        return (f'<a class="gm-ca" href="Game.dc.html" title="{tip}"><span class="pr2"><span class="h">{a}</span><span class="h">{b}</span><span class="gm-go">{ic(icon, 14)}</span></span><span class="c">{av(who)}{words}</span></a>')
    pw = 199
    mend = f'<span style="position:absolute;inset:0">{crop("gullfar", pw, 158, 790, 290, .74)}</span>'.replace("position:absolute;max-width:none", "clip-path:polygon(63.6% 43.5%,66.2% 43.5%,66.2% 49.5%,63.6% 49.5%);position:absolute;max-width:none", 1)  # a scratch in the picture
    mid = lambda s: f'<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">{s}</span>'
    flat = f'<svg width="150" height="60" aria-hidden="true"><path d="M0 30H150" stroke="var(--f3)" stroke-width="1.600" stroke-dasharray="2 4" stroke-linecap="round"></path></svg>'
    deep = lambda key: f'<span style="position:absolute;inset:0;overflow:hidden">{pic(key, "", style="position:absolute;max-width:none;width:470px;height:297px;left:-112px;top:-66px")}</span>'
    right = (f'<div class="col" style="flex:1;min-width:0;background:var(--is);padding:18px 20px 0;gap:19px"><h2 class="b" style="font-size:15px;line-height:20px">New while you were away</h2>'
             + change("LV", "Gull Steps has its shadows", crop("gullfar", pw, 158, 790, 290, .74), crop("gull", pw, 158, 790, 290, .74, mend), "Opens the game on Gull Steps, at the far islands")
             + change("B1", "Water puts the lantern out", deep("deeplit"), deep("deepout"), "Opens the game in the deep water of The Narrows")
             + change("SO", "Wet sand has footsteps", mid(flat), mid(wave(150, 60, 3)), "Claude cannot hear this. You can: opens the game on wet sand, with sound", "speaker") + "</div>")
    st = f'<div class="lp-st" style="display:flex">{left}{right}</div>'
    undo = btn("Put It Back", "p", href="Game.dc.html", icon="undo", key="↵").replace("<a ", '<a style="height:32px" title="The Narrows gets its light back. Gull Steps keeps its fog" ', 1)
    d = deck(undo, btn("Keep the Fog", "sc").replace("<button ", '<button style="height:32px" title="The new light becomes the kept one" ', 1),
             voice("L", "Gull Steps needed fog. It spread here."), ask_("Say something", 340), ib("play", "Play", href="Game.dc.html").replace('class="ib"', 'class="ib f"'))
    return screen(st, d, **kw)


# ---------------------------------------------------------------- 6. handing over something big
def goal(**kw):
    # Is this the right plan, and how far may they go?
    z, ox, oy = 1.1, 8, 20  # hardly enlarged: the picture has hard steps in it when it is larger
    pic_ = f'<span class="lp-a" style="left:{-ox}px;top:{-oy}px;width:{1200 * z:.0f}px;height:{675 * z:.0f}px">{pic("gullfar", "Gull Steps as it is now: four islands, and no shadows on the far ones", style="width:100%;height:100%")}</span>'
    # where the light ends on the two near hills the picture has teeth: the same picture again, softened, along those lines only
    soft = ("M330 636C318 652 306 664 292 676C258 706 214 735 150 768M326 736L340 706", "M446 568C460 573 482 574 520 566C560 556 588 552 622 556C634 557 642 553 647 549")
    pic_ += (f'<svg class="gm-x" width="{W}" height="{H}" aria-hidden="true"><defs>'
             f'<filter id="gmm" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"></feGaussianBlur></filter><mask id="gmk" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><g transform="translate(-64 -114)" fill="none" stroke="white" stroke-linecap="round" filter="url(#gmm)"><path d="{soft[0]}" stroke-width="40"></path><path d="{soft[1]}" stroke-width="16"></path></g></mask></defs>'
             f'<foreignObject x="0" y="0" width="{W}" height="{H}" mask="url(#gmk)"><div style="position:relative;width:{W}px;height:{H}px;overflow:hidden;filter:blur(6px)">{pic("gullfar", "", style=f"position:absolute;max-width:none;left:{-ox}px;top:{-oy}px;width:{1200 * z:.0f}px;height:{675 * z:.0f}px")}</div></foreignObject></svg>')
    no = lambda i, x, y: f'<span class="gm-no" style="left:{x * z - ox - 12:.0f}px;top:{y * z - oy - 12:.0f}px" title="Picture {i} is about this">{i}</span>'
    pw = 184

    def step(i, name, cost, p, tip, late=False):
        return (f'<div class="gm-pl{" late" if late else ""}" title="{tip}" style="cursor:grab"><span class="p">{p}</span><span class="gm-no" style="left:12px;top:12px">{i}</span>'
                f'<div class="c">{name}<span class="m" style="font-weight:400">${cost}</span><span class="grow"></span>{ib("x", f"Leave out: {name.lower()}", size=24)}</div></div>')
    dusk = '<span style="position:absolute;inset:0;mix-blend-mode:multiply;background:radial-gradient(circle 74px at 53% 52%,white,color-mix(in srgb,var(--g-deep) 78%,black))"></span>'
    a = step(1, "Rocks", 40, crop("gull", pw, 104, 345, 494, .95), "Rocks around the grey boxes. 2 to 3 days, $35 to $50. Drag to change the order")
    b = step(2, "Light", 30, crop("gull", pw, 104, 452, 385, .74, dusk), "The sun is lower here, so the lantern does the work. About 2 days, $25 to $40. Drag to change the order")
    c = step(3, "Sand and sound", 40, crop("narrows", pw, 104, 560, 420, .7) + f'<span class="lp-pl" style="left:8px;right:8px;bottom:8px;height:30px;justify-content:center">{wave(140, 20, 2)}</span>', "Next week, unless you move the line. 2 to 4 days, $30 to $50", True)
    line = ('<span style="position:relative;width:34px;align-self:stretch;cursor:ew-resize" role="slider" tabindex="0" aria-label="Spend at most $80" aria-valuemin="0" aria-valuemax="120" aria-valuenow="80" title="They stop here. Drag it to spend more or less">'
            '<i style="position:absolute;left:16px;top:-20px;bottom:0;width:3px;border-radius:2px;background:var(--ac);box-shadow:0 0 0 1px white"></i>'
            '<b style="position:absolute;left:17px;top:-44px;transform:translateX(-50%);white-space:nowrap;height:26px;line-height:26px;padding:0 9px;border-radius:6px;background:var(--ac);color:white;font-size:13px;font-weight:600;box-shadow:0 0 0 1.500px white">Stop at $80</b></span>')
    row = f'<div class="lp-a" style="right:20px;bottom:18px;display:flex;gap:10px">{a}{b}{line}{c}</div>'
    said = f'<div class="lp-pl" style="left:165px;top:12px;height:36px;padding:0 14px 0 8px;gap:8px;font-size:15px;font-weight:600">{av("You")}“Finish Gull Steps.”</div>'
    st = f'<div class="lp-st">{pic_}{no(1, 330, 492)}{no(2, 478, 352)}{no(3, 432, 527)}{plate("Gull Steps", "Rough", "Gull Steps: rough. You can play it from end to end")}{row}{said}</div>'
    how = seg(["Show Me After", "Ask Me First"], 0, "When do you want to be asked").replace('<button class="on"', '<button title="They go on by themselves. You see each picture when it is done" class="on"', 1).replace('<button aria-pressed="false"', '<button title="You see a rough picture of each before they make it" aria-pressed="false"', 1)
    d = deck(main_btn("Start", "play", "GameCatchUp.dc.html", key="↵", tip="Start. Close the app if you like: the work goes on"), how, voice("L", "4 to 5 days, about $70. The rest next week."), ask_("Say something", 340))
    return screen(st, d, **kw)


# ---------------------------------------------------------------- the evidence of one run
PX = 19  # one second of play
SAVED = (0, 8, 16, 23, 30, 38, 45, 52, 60)


def path(pts, h, lo, hi):
    """A smooth line through (second, value)."""
    return _spline([(t * PX, h - (v - lo) / (hi - lo) * h) for t, v in pts], closed=False)


def tracks():
    def row(label, sub, h, inner):
        s = f"<span>{sub}</span>" if sub else ""
        return f'<div class="gm-r" style="height:{h}px"><div class="lb">{label}{s}</div><div class="a">{inner}</div></div>'
    ruler = "".join(f'<span class="tm" style="left:{t * PX}px">0:{t:02d}</span>' for t in (0, 10, 20, 30, 50))
    sv = "".join(f'<i class="gm-sv {"on" if t == 38 else ""}" style="left:{t * PX}px" title="Saved at {t // 60}:{t % 60:02d}"></i>' for t in SAVED)
    # the tide: the bar is dry from 0:10 to 0:48
    th = 62
    lo, hi = -.75, 1.75
    d = path([(0, .28), (5, .14), (10, 0), (18, -.32), (28, -.48), (38, -.36), (44, -.17), (48, 0), (52, .55), (56, 1.05), (60, 1.4)], th, lo, hi)
    y0 = th - (0 - lo) / (hi - lo) * th
    tide = (f'<svg width="1140" height="{th}" viewBox="0 0 1140 {th}" role="img" aria-label="Height of the tide. Below the top of the bar from 0:10 to 0:48, then rising fast.">'
            f'<path d="{d}V{th}H0Z" fill="var(--g-sea)" fill-opacity=".28"></path><path d="{d}" fill="none" stroke="var(--g-deep)" stroke-width="2"></path>'
            f'<path d="M0 {y0:.1f}H1140" stroke="var(--f3)" stroke-dasharray="3 3"></path>'
            f'<text x="{29 * PX}" y="{y0 - 7:.1f}" text-anchor="middle">Dry for 38 s</text></svg>')
    # the Keeper's place along the bar, near island to lighthouse
    kh = 76
    posts = (.13, .35, .57, .79)
    ky = lambda v: 6 + (1 - v) * (kh - 12)
    pts = [(0, 0), (20, 0), (24, .13), (30.8, .35), (40, .35), (47, .57), (49, .62), (60, .63)]
    kd = "M" + "L".join(f"{t * PX:.0f} {ky(v):.1f}" for t, v in pts)
    gl = "".join(f'<path d="M0 {ky(p):.1f}H1140" stroke="var(--bd)"></path><text x="6" y="{ky(p) - 2:.1f}">{i + 1}</text>' for i, p in enumerate(posts))
    keep = (f'<svg width="1140" height="{kh}" viewBox="0 0 1140 {kh}" role="img" aria-label="Where the Keeper is along the bar. Sets out at 0:20, waits at the second post from 0:31 to 0:40, stops 4 metres past the third post.">{gl}'
            f'<path d="{kd}" fill="none" stroke="var(--fg)" stroke-width="2" stroke-linejoin="round"></path>'
            f'<circle cx="{41 * PX}" cy="{ky(.38):.1f}" r="5" fill="var(--ac)" stroke="var(--is)" stroke-width="2"></circle>'
            f'<text x="{35.4 * PX}" y="{ky(.35) + 13:.1f}" text-anchor="middle">waits</text></svg>')
    def ev(t, icon, text, y, side="r", col="fg"):
        pos = f"left:{t * PX - 7}px" if side == "r" else f"right:{1140 - t * PX - 7}px;flex-direction:row-reverse"
        return f'<span class="gm-e" style="{pos};top:{y}px">{ic(icon, 14, f"color:var(--{col})")}<span>{text} <span class="m">0:{t}</span></span></span>'
    evs = ev(38, "bell", "Bell", 12, "l") + ev(48, "warn", "Second half floods", 1) + ev(49, "off", "Lantern out", 22)
    snd = (f'<div style="position:absolute;left:0;top:3px">{wave(1140, 26, 2, played=41 / 60)}</div>'
           f'<div style="position:absolute;left:{38 * PX}px;top:34px">{wave(8 * PX, 22, 1, played=3 / 8)}</div>')
    over = (f'<i style="left:{38 * PX}px;width:{3 * PX}px;top:26px;bottom:10px;background:var(--ac);opacity:.12"></i>'
            f'<i style="left:{38 * PX - 1}px;top:22px;bottom:10px;border-left:2px dashed var(--ac)"></i><i style="left:{41 * PX - 1}px;top:22px;bottom:10px;width:2px;background:var(--ac)"></i>'
            f'<i style="right:0;top:22px;bottom:10px;width:2px;background:var(--fg)"></i>'
            f'<span class="gm-tg" style="right:{1140 - 38 * PX - 1}px;transform:none;background:var(--tb);color:var(--lk);box-shadow:inset 0 0 0 1px var(--tbb)">0:38</span>'
            f'<span class="gm-tg" style="left:{41 * PX - 1}px;transform:none;background:var(--ac);color:white">0:41</span>'
            '<span class="gm-tg" style="right:0;transform:none;background:var(--fg);color:var(--is)">1:00</span>')
    return ('<section class="gm-tr" aria-label="The last minute of play">' + row("", "", 26, ruler) + row("Saved", "", 24, sv) + row("Tide", "", th, tide)
            + row("The Keeper", "", kh, keep) + row("Events", "", 44, evs) + row("Sound", "", 60, snd) + f'<div class="gm-ov">{over}</div></section>')


def timeline(**kw):
    # What happened in this run, and can I stand there?
    h = 398
    seen = shot("narrows", W, h, 600, 372, 1.1, bell=True, inner=near(4, round(372 * 1.1 - h / 2), 1.1), alt="Run 17 at 0:41: the Keeper is just past the second post, the lantern lit", style="")
    now = (f'<a class="lp-a" style="right:20px;top:12px;width:132px;height:84px;border-radius:8px;overflow:hidden;box-shadow:0 0 0 2px white,0 1px 6px rgba(0,0,0,.35)" href="GameCompare.dc.html" title="How the run ended: deep water, the lantern out">'
           f'{pic("deepout", "How the run ended: the lantern is out", style="position:absolute;max-width:none;width:236px;height:149px;left:-44px;top:-30px")}<span class="lp-tx lp-a" style="right:7px;bottom:3px;font-size:12px;font-weight:600">1:00</span></a>').replace("GameCompare", "GamePlaytests")
    st = f'<div class="lp-st">{seen}{plate("Run 17", "Finished", "An agent that only sees the picture and presses the keys, as a player does").replace(state("Finished", words=False), ic("pad", 16, "color:var(--f2)"))}{now}</div>'
    play = btn("Play from 0:38", "p", href="GamePaused.dc.html", icon="play", key="space").replace("<a ", '<a style="height:32px" title="The game itself goes back: the Keeper, the tide and the lantern as they were" ', 1)
    d = deck(play, f'<span>3 s earlier, the nearest saved moment.</span><span class="m row g6" title="These two start again. Everything else is as it was">{ic("rerun", 14)}The bell and 2 gulls start again.</span><span class="grow"></span>',
             (ib("speaker", "Sound is on") + ib("film", "Keep this minute as a clip")).replace('class="ib"', 'class="ib f"'))
    main = tabs("game") + sections("game", "playtests", ib("back", "All runs", size=24, href="GamePlaytests.dc.html")) + f'<div class="lp-b">{st}{tracks()}{d}</div>'
    use(LANTERN)
    return app(main, right_on=None, run="up", places=place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"), **kw)


SCREENS = [
    S("GameNotes", "Notes while playing: hold a key and talk", notes(), "direct"),
    S("GameFeel", "One knob: the walk, and what it costs", feel(), "direct"),
    S("GameCompare", "Three versions, flipped at the same moment", compare(), "direct"),
    S("GameXray", "See how it works", xray(), "direct"),
    S("GameCatchUp", "While you were away: what broke, what is new", catchup(), "direct"),
    S("GameGoal", "Something big: three pictures, one line, one choice", goal(), "direct"),
    S("GameTimeline", "One run, second by second", timeline(), "game"),
]
