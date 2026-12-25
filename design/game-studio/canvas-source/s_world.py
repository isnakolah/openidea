"""World: the places of Lantern Tide. The whole world from above, one place seen five ways, and the Level designer at work in it.

World           the map: the places, who works where, the one thing that waits. Gull Steps is pointed at
WorldAgent      the stage of a place: the Level designer puts a rock where he pointed
WorldEditor     "Take the Controls": the same place in Godot
WorldGreybox, WorldLight, WorldRoutes   one stage and one row of toggles: Looks, Blocks, Light, Routes, How it works (GamePaused and GameXray are the other two)
"""
import contextlib
import math
import re

import kit
from kit import *
from s_loop import FOOT, H, NEW, OLD, OY, W, Z, at_xy, bell, cursor, deck, defs, face, game_pic, gone, hud, join, main_btn, near, place_plate, say, three, voice, windows
from s_work import shot

USES = ["s_work", "s_assets", "s_loop"]

EXTRA_CSS = """
.wd-w{position:absolute;display:flex;align-items:center;gap:7px;color:white;font-size:13px;line-height:18px;font-weight:600;white-space:nowrap;text-shadow:0 0 3px rgba(12,24,34,.75),0 0 8px rgba(12,24,34,.55),0 1px 2px rgba(12,24,34,.7)}.wd-w:hover{color:white}.wd-w.r{flex-direction:row-reverse}.wd-w .av{text-shadow:none}
.wd-no{width:18px;height:18px;border-radius:50%;border:1.5px dashed white;background:rgba(18,30,40,.62);display:inline-flex;align-items:center;justify-content:center;color:white;flex:none}
.wd-ph{position:absolute;border-radius:9px;border:3px solid var(--am);box-shadow:0 2px 10px rgba(0,0,0,.35);overflow:hidden;display:block}
.wd-hot{position:absolute;border-radius:40px}.wd-hot:hover{box-shadow:0 0 0 2px white}
.wd-x{position:absolute;left:0;top:0;pointer-events:none}
.wd-pp{position:relative;display:block;border-radius:6px;overflow:hidden}.wd-pp .go{position:absolute;left:10px;bottom:10px;height:28px;padding:0 11px 0 8px;display:flex;align-items:center;gap:6px;border-radius:6px;background:var(--is);color:var(--fg);font-size:13px;font-weight:600}.wd-pp:hover{outline:2px solid var(--ac);outline-offset:2px}
.wd-ways{display:flex;height:32px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);flex:none;font-size:13px}.wd-ways a{display:flex;align-items:center;gap:6px;padding:0 12px 0 10px;border-radius:6px;color:var(--fg);white-space:nowrap}.wd-ways a svg{color:var(--f2)}.wd-ways a:hover{background:var(--hv);color:var(--fg)}
.wd-ways a.on{background:var(--sel);box-shadow:inset 0 0 0 1px var(--ac)}.wd-ways a.on svg{color:var(--fg)}
.wd-m{display:flex}.lp-dk .wd-m .btn.btn{width:136px;height:32px;padding:0;justify-content:center}
.wd-half{position:absolute;top:0;bottom:0;overflow:hidden}.wd-grip{position:absolute;width:34px;height:34px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.35);cursor:ew-resize}
.wd-sun{position:absolute;padding:0;display:block}.wd-sun label{position:absolute;top:0;bottom:0;cursor:pointer;border-radius:8px}.wd-sun input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.wd-sun .s{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:color-mix(in srgb,var(--g-flame) 45%,var(--g-light));box-shadow:0 0 0 2px var(--is)}.wd-sun label:has(:checked) .s{width:22px;height:22px;margin:-11px 0 0 -11px;background:var(--g-flame);box-shadow:0 0 0 3px var(--is),0 0 0 5px var(--ac)}
.wd-sun .n{position:absolute;bottom:7px;left:0;right:0;text-align:center;font-size:12px;line-height:16px;color:var(--f2)}.wd-sun label:has(:checked) .n{color:var(--fg);font-weight:600}.wd-sun label:has(:focus-visible){outline:2px solid var(--ac);outline-offset:-2px}
.lp-st .wd-d{display:none}.lp-b:has(#wdl1:checked) .wd-d.d1,.lp-b:has(#wdl2:checked) .wd-d.d2,.lp-b:has(#wdl3:checked) .wd-d.d3{display:flex}.lp-st .wd-was{visibility:hidden}.lp-st:has(.lp-hd:active) .wd-foam{visibility:hidden}.lp-st:has(.lp-hd:active) .wd-was{visibility:visible}
.wd-rk{position:absolute;left:0;top:0;pointer-events:none}
.wd-svg{display:block}.wd-svg text{font-family:Inter,system-ui,sans-serif}
.wd-t{display:flex;align-items:center;gap:4px;height:24px;padding-right:8px;white-space:nowrap;flex:none}.wd-t svg{color:var(--f2);flex:none}.wd-t.on{background:var(--sel)}.wd-t .r{margin-left:auto;color:var(--f2);display:inline-flex}
"""
kit.P.setdefault("ask", "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM6.200 6.400a1.850 1.850 0 1 1 2.700 1.650c-.600.300-.900.650-.900 1.250M8 11.300h.01")

PL = place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html")


# ---------------------------------------------------------------- the stage of World: the loop's, under its own tab
def wins(on=None, right=False):
    """Who is at work, as pictures. Here the Level designer's leads to their stage."""
    s = windows("lamp", on=on, brass=OLD).replace("WorldGreybox.dc.html", "WorldAgent.dc.html")
    return s.replace('"lp-ws"', '"lp-ws" style="left:auto;right:20px"', 1) if right else s


def stage(sec, picture, deck_, card="", tools="", bare=False, **kw):
    use(LANTERN)
    st = picture if bare else f'<div class="lp-st">{picture}</div>'
    kw.setdefault("places", PL)
    return app(tabs("world") + sections("world", sec, tools + ib("expand", "Fill the window", size=24)) + f'<div class="lp-b">{defs()}{st}{deck_}{card}</div>', right_on=None, run="up", **kw)


def tag(x, y, words, tip="", href="", cls="", mid=False):
    t = "a" if href else "span"
    return f'<{t} class="lp-nm {cls}" style="left:{x:.0f}px;top:{y:.0f}px{";transform:translateX(-50%)" if mid else ""}"{f" href={chr(34)}{href}.dc.html{chr(34)}" if href else ""} title="{tip}">{words}</{t}>'


def crop(key, w, h, cx, cy, z, alt="", style="", ph=675):
    """A piece of a picture, z of its own pixels to one of the screen, round (cx, cy)."""
    x, y = min(0, max(w - 1200 * z, w / 2 - cx * z)), min(0, max(h - ph * z, h / 2 - cy * z))
    img = pic(key, alt, style=f"position:absolute;max-width:none;left:{x:.1f}px;top:{y:.1f}px;width:{1200 * z:.1f}px;height:{ph * z:.1f}px")
    return f'<span style="position:relative;display:block;width:{w}px;height:{h}px;overflow:hidden;{style}">{img}</span>'


def layer(body, more=""):
    """A drawing over the game, in the pixels of its picture."""
    return f'<svg class="wd-x" style="top:{-OY}px" width="{1200 * Z:.0f}" height="{675 * Z:.0f}" viewBox="0 0 1200 675" aria-hidden="true">{more}{body}</svg>'


# ---------------------------------------------------------------- the map, with Gull Steps in the grey blocks it is today
_G = lambda pct: f"color-mix(in srgb,white {pct}%,var(--g-deep))"
VIEW = (52, -10, 700, 389)


def _box(cx, cy, a, h, tone=0, grid=0):
    """A block seen as the map is seen: its top, its lit side and its dark side."""
    b = a * .56
    out = (f'<path d="M{cx - a:.1f} {cy:.1f}L{cx:.1f} {cy + b:.1f}v{h}L{cx - a:.1f} {cy + h:.1f}Z" fill="{_G(74 + tone)}"></path>'
           f'<path d="M{cx + a:.1f} {cy:.1f}L{cx:.1f} {cy + b:.1f}v{h}L{cx + a:.1f} {cy + h:.1f}Z" fill="{_G(52 + tone)}"></path>'
           f'<path d="M{cx - a:.1f} {cy:.1f}L{cx:.1f} {cy - b:.1f}L{cx + a:.1f} {cy:.1f}L{cx:.1f} {cy + b:.1f}Z" fill="{_G(88 + tone)}"></path>')
    ln = "".join(f"M{cx - a + a * i / grid:.1f} {cy - b * i / grid:.1f}l{a:.1f} {b:.1f}M{cx - a + a * i / grid:.1f} {cy + b * i / grid:.1f}l{a:.1f} {-b:.1f}" for i in range(1, grid))
    return out + (f'<path d="{ln}" fill="none" stroke="{_G(66)}" stroke-width=".5"></path>' if ln else "")


def _gull():
    out = ""
    for (_, cx, cy, _rx, _ry, _s, h), tall in reversed(list(zip(kit._ISLES[3:], ((-5, 9), (6, 9), (-6, 9), (2, 30))))):
        a = 22 if h < 20 else 25
        out += _box(cx, cy + h, a + 4, 3.5, -8) + _box(cx, cy, a, h, 0, 4) + _box(cx + tall[0], cy - tall[1] - 1, 4.6 if tall[1] > 20 else 2.6, tall[1], 6)
    return out


@contextlib.contextmanager
def _rough(view):
    """While the kit draws its map: another window on it, and Gull Steps in blocks."""
    old = kit._isle, kit._tree, kit._tower, kit._bar, kit._VIEW[None]
    kit._isle = lambda i: old[0](i) if i[0][0] != "g" else _gull() if i[0] == "g4" else ""
    kit._tree = lambda x, y, k=1.0: "" if x > 495 else old[1](x, y, k)
    kit._tower = lambda x, y, k=1.0, unit=1.0: "" if x > 600 else old[2](x, y, k, unit)
    kit._bar = lambda b, tide: old[3](b, tide) if b[4] < 3 else f'<path d="{kit._strip(b, (0, .5, 1), lambda t: 4.5)}" fill="{_G(70)}"></path>'
    kit._VIEW[None] = view
    try:
        yield
    finally:
        kit._isle, kit._tree, kit._tower, kit._bar, kit._VIEW[None] = old


def game_map(w, h, view, *quiet):
    """quiet: (left, top, right, bottom) where words stand, so no small waves there."""
    with _rough(view):
        m = lt_map(w, h, labels=False).replace('x="-30%" y="-30%" width="160%" height="160%"', 'x="-70%" y="-70%" width="240%" height="240%"')
    return re.sub(r"M(\d+) (\d+)q4-4 8 0t8 0", lambda k: "" if any(l - 18 < int(k[1]) < r + 4 and t - 6 < int(k[2]) < b + 8 for l, t, r, b in quiet) else k[0], m)


def on(x, y, w=W, h=H, view=VIEW):
    x0, y0, x1, y1 = view
    s = min(w / (x1 - x0), h / (y1 - y0))
    return (w - s * (x0 + x1)) / 2 + s * x, (h - s * (y0 + y1)) / 2 + s * y


def who(k, x, y, words, left=False, more="", href="", does=""):
    """Someone at work, drawn where they work: (x, y) of the map is the middle of the disc."""
    px, py = on(x, y)
    side = f"right:{W - px - 17:.0f}px" if left else f"left:{px - 17:.0f}px"
    return f'<a class="wd-w{" r" if left else ""}" href="{href}.dc.html" style="{side};top:{py - 17:.0f}px" title="{PEOPLE[k][0]}: {does}">{face(k, True)}{words}{more}</a>'


def gull_pic(w, h, x, y, z, alt="", over=""):
    """A piece of Gull Steps, (x, y) of the picture at its top left."""
    return f'<span style="position:relative;display:block;width:{w}px;height:{h}px;overflow:hidden">{gull(x * z, y * z, z, alt, over)}</span>'


def world(**kw):
    # How is my world, and where is everyone?
    p = on
    s = min(W / (VIEW[2] - VIEW[0]), H / (VIEW[3] - VIEW[1]))
    bx, by, nx, ny = kit._barpt(kit._BARS[1], .35)
    px, py = p(bx + nx * 7.5, by + ny * 7.5 - 8)
    x0, y0 = p(0, 0)
    ring = kit._spline([(478, 130), (498, 105), (526, 80), (556, 54), (584, 24), (600, 6), (614, 5), (628, 24), (642, 50), (640, 80), (616, 100), (578, 120), (538, 141), (505, 153), (482, 147)])
    line = lambda c, k: f'<path d="{ring}" fill="none" stroke="{c}" stroke-width="{k}" vector-effect="non-scaling-stroke"></path>'
    g = (f'<g transform="translate({x0:.1f} {y0:.1f}) scale({s:.4f})">{line("white", 6)}{line("var(--ac)", 3.5)}</g>'
         f'<path d="M{px:.1f} {py:.1f}V{py - 48:.1f}" stroke="var(--am)" stroke-width="3"></path><circle cx="{px:.1f}" cy="{py:.1f}" r="5.500" fill="var(--am)" stroke="white" stroke-width="2"></circle>')
    waits = (f'<a class="wd-ph" style="left:{px - 66:.0f}px;top:{py - 146:.0f}px;width:132px;height:102px" href="GamePointed.dc.html" title="The bell post waits for you" aria-label="The bell post waits for you">'
             + shot("narrows", 126, 96, 506, 401, .8, bell=True, alt="", style="") + "</a>")
    t = "One check did not run, so it is not counted as passed"
    none = f'<span class="wd-no" role="img" aria-label="{t}" title="{t}">{ic("minus", 12)}</span>'
    hot = lambda x, y, w, h, tip: f'<a class="wd-hot" href="Game.dc.html" aria-label="{tip}" title="{tip}" style="left:{p(x, y)[0]:.0f}px;top:{p(x, y)[1]:.0f}px;width:{w * s:.0f}px;height:{h * s:.0f}px"></a>'
    name = lambda x, y, t_, st, tip: tag(*p(x, y), t_ + state(st, words=False), tip, "Game", mid=True)
    over = (hot(26, 232, 172, 134, "Play from Home Rock") + hot(366, 126, 116, 110, "Play from The Narrows") + f'<svg class="wd-x" width="{W}" height="{H}" aria-hidden="true">{g}</svg>'
            + name(112, 366, "Home Rock", "Accepted", "You accepted it on 18 December. Play from here") + name(424, 212, "The Narrows", "Finished", "Finished, and being played. Play from here")
            + who("AR", 150, 236, "Lighting the lamp", href="AssetLamp", does="one warm lamp inside the lighthouse") + who("LV", 540, 34, "Shaping the rocks", True, href="WorldAgent", does="the finished look, third of four steps. Watch")
            + who("SO", 226, 206, "Steps on wet sand", True, href="Sound", does="steps on wet sand, four in turn") + who("D", 262, 300, "Writing the hint", href="DesignHud", does="what it says the first time the bell rings")
            + who("T1", 352, 240, "Testing the bell", more=none, href="Landing", does="does it ring 10 s before the water? One check did not run") + waits)
    cx, cy = 826, 420
    ex, ey = p(562, 128)
    links = (ib("eye", "Watch the Level designer", href="WorldAgent.dc.html") + ib("cube", "Blocks: what they are for", href="WorldGreybox.dc.html") + ib("flag", "Its plan", href="PlanSlice.dc.html")
             + '<span style="width:1px;height:16px;background:var(--ce);margin:0 4px"></span>' + ib("x", "Close (esc)"))
    card = (f'<section class="lp-cd" style="left:{cx}px;top:{cy}px;width:466px" aria-label="Gull Steps"><div class="hdr"><b>Gull Steps</b>{state("Rough", words=False)}<span class="m s">You can play it end to end</span><span class="grow"></span><span class="row" style="gap:0;margin-right:-6px">{links}</span></div>'
            f'<a class="wd-pp" href="Game.dc.html" title="The game opens on the first step">{gull_pic(442, 116, 250, 236, .62, "Gull Steps as the Level designer has it now")}<span class="go">{ic("play", 14)}Play Here</span></a>'
            + say("Say what you think", 442)
            + three(("flag", "Finish this first", "The Lead shows the steps, the days and the cost before anything starts"), ("brush", "Add a place to rest", "A change. The Level designer takes it"), ("ask", "Why the grey blocks?", "Ask the Lead. Nothing is changed"))
            + "</section>")
    d = deck(main_btn("Play", "play", "Game.dc.html", tip="Go on where you stopped, in The Narrows"), voice("L", "Does the bell post fit?", ib("eye", "Look at the bell post", href="GamePointed.dc.html")))
    q = lambda x, y, w, h: (*p(x, y), p(x, y)[0] + w, p(x, y)[1] + h)
    m = game_map(W, H, VIEW, q(160, 222, 170, 40), q(436, 22, 200, 40), q(130, 196, 200, 36), q(270, 290, 170, 36), q(360, 230, 190, 36), q(60, 356, 200, 40), q(390, 230, 190, 40))
    return stage("map", m + over + join(cx + 230, cy + 2, round(ex), round(ey)), d, card, tools=ib("clock", "The world on earlier days", size=24), **kw)


# ---------------------------------------------------------------- Gull Steps, and one rock in it
ROCK = [(271, 523), (274, 514), (280, 507), (292, 501), (304, 498), (316, 497), (328, 500), (336, 507), (339, 517), (337, 528), (329, 538), (317, 543), (305, 546), (294, 543), (286, 537), (277, 533)]
SPOT = (571, 497)  # where he pointed


def _img(z, more=""):
    return pic("gullfar", "", style=f"position:absolute;left:0;top:0;max-width:none;width:{1200 * z:.0f}px;height:{675 * z:.0f}px;{more}")


def rock(z, k=.8, cls=""):
    """The rock of the first step once more, k times as large, on the spot."""
    clip = "polygon(" + ",".join(f"{x / 12:.2f}% {y / 6.75:.2f}%" for x, y in ROCK) + ")"
    ax, ay = 305, 541
    x, y = SPOT
    go = f"transform-origin:{ax / 12:.2f}% {ay / 6.75:.2f}%;transform:translate({(x - ax) * z:.1f}px,{(y - ay) * z:.1f}px) scale({k})"
    sh = (f'<span class="lp-a" style="left:{(x - 46 * k) * z:.0f}px;top:{(y - 13 * k) * z:.0f}px;width:{92 * k * z:.0f}px;height:{26 * k * z:.0f}px;border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--g-deep) 60%,transparent) 55%,transparent)"></span>')
    return f'{sh}<span class="wd-rk {cls}" style="width:{1200 * z:.0f}px;height:{675 * z:.0f}px">{_img(z, f"clip-path:{clip};{go}")}</span>'


def gull(ox, oy, z, alt="", over=""):
    """Gull Steps as it is now. Where the light ends the picture has teeth: the same picture again, softened, along those lines only."""
    u = f"wdg{round(z * 100)}{round(ox)}"
    soft = ("M250 462C246 490 214 512 190 530C160 556 122 584 60 606M247 552L258 526", "M352 420C366 426 384 427 420 421C454 412 482 408 512 411C524 412 532 408 538 406")
    mk = "".join(f'<path d="{d}" stroke-width="{w}"></path>' for d, w in zip(soft, (36, 15)))
    w, h = round(1200 * z), round(675 * z)
    s = (f'<svg class="wd-x" width="{w}" height="{h}" viewBox="0 0 1200 675" aria-hidden="true"><defs><filter id="{u}b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"></feGaussianBlur></filter>'
         f'<mask id="{u}m" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="675"><g fill="none" stroke="white" stroke-linecap="round" filter="url(#{u}b)">{mk}</g></mask></defs>'
         f'<foreignObject x="0" y="0" width="1200" height="675" mask="url(#{u}m)"><div style="position:relative;width:1200px;height:675px;overflow:hidden;filter:blur(5px)">{_img(1)}</div></foreignObject></svg>')
    base = _img(z).replace('alt=""', f'alt="{esc(alt)}"', 1)
    return f'<span class="lp-a" style="left:{-ox:.0f}px;top:{-oy:.0f}px;width:{w}px;height:{h}px">{base}{s}{over}</span>'


def agent(**kw):
    # What is the Level designer doing with what I said?
    z, ox, oy = 1.16, 78, 40
    q = lambda x, y: (x * z - ox, y * z - oy)
    rx, ry = q(*SPOT)
    pic_ = gull(ox, oy, z, "Gull Steps, with the new rock at the foot of the second step", rock(z, .8, "lp-rg"))
    said = f'<div class="lp-nm" style="left:{rx + 74:.0f}px;top:{ry + 34:.0f}px;height:34px;padding:0 13px 0 7px;font-size:15px" title="You pointed here and said it, 10:31">{av("You")}“A rock here.”</div>'
    top = f'<div class="lp-pl" style="left:20px;top:12px;height:48px;padding:0 16px 0 8px;gap:10px;font-size:15px;font-weight:600">{face("LV", True)}Fitting your rock to the water<span class="m s" style="font-weight:400">about 3 min left</span></div>'
    eye = f'<span class="lp-ey" title="The Level designer took this picture and looked at it">{ic("eye", 13)}</span>'
    small = lambda over="": gull_pic(104, 72, 474, 408, .6, over=over)

    def step(p, words, tip, now=False, seen=True):
        return f'<button class="lp-sr{" now" if now else ""}" title="{tip}"><span class="p" style="height:72px">{p}{eye if seen else ""}</span><span class="c">{words}</span></button>'
    blocks = f'<span style="display:block;width:104px;height:72px;overflow:hidden">{game_map(104, 72, (486, 40, 600, 119))}</span>'
    steps = (step(blocks, "Blocks", "Where it began: grey blocks, to test the walk") + step(small(), "Cliffs", "The cliffs, round the same blocks") + step(small(rock(.6, 1.5)), "Too big", "First try. It hid the edge of the water, so it went back")
             + step(small(rock(.6, .8)), "Now", "What is being made now", now=True, seen=False))
    ref = (f'<div class="lp-a" style="right:20px;top:92px;width:232px"><a class="lp-cr" href="Assets.dc.html" title="14 rock pieces carry over from Home Rock, so the islands belong together"><span class="p">{crop("home", 226, 132, 775, 478, .95, "Home Rock, whose rocks are used here")}</span>'
           f'<span class="c" style="font-size:13px;line-height:18px;font-weight:600;padding:7px 7px 6px">Rocks from Home Rock</span></a></div><div class="lp-a" style="right:20px;bottom:24px;width:232px;display:grid;grid-template-columns:110px 110px;gap:12px">{steps}</div>')
    d = deck(btn("Back to the Game", "p", href="Game.dc.html", icon="pad", key="esc"), voice("LV", "Heard. I keep the way past it clear.", ib("undo", "Take the rock away again")), say("Say something while they work", 300),
             btn("Take the Controls", "sc", href="WorldEditor.dc.html", icon="mouse").replace("<a ", '<a title="Opens Gull Steps in Godot. The Level designer waits until you give it back" ', 1))
    return stage("levels", pic_ + join(round(rx + 76), round(ry + 50), round(rx + 22), round(ry - 6)) + said + ref + top + wins("LV", True), d, tools=ib("clock", "Earlier versions of Gull Steps", size=24), **kw)


# ---------------------------------------------------------------- his own hands: Godot
EYE = f'<span class="r">{ic("eye", 12)}</span>'


def tnode(name, depth, icon, on=False, open_=None, eye=True):
    arrow = ic("chev" if open_ else "right", 13) if open_ is not None else '<span style="width:13px;flex:none"></span>'
    return f'<div class="wd-t{" on" if on else ""}" style="padding-left:{6 + depth * 15}px">{arrow}{ic(icon, 13)}<span class="el">{name}</span>{EYE if eye else ""}</div>'


def gizmo(x, y, w, h):
    """The editor's selection round something that stands at (x, y): its box and its three arrows."""
    d_, o = 14, "var(--g-flame)"
    a = f"M{x - w / 2:.1f} {y:.1f}v{-h}h{w}v{h}Z"
    b = f"M{x - w / 2 + d_:.1f} {y - d_:.1f}v{-h}h{w}v{h}Z"
    e = "".join(f"M{x + i:.1f} {y - j:.1f}l{d_} {-d_}" for i in (-w / 2, w / 2) for j in (0, h))
    g = f'<path d="{b}" fill="none" stroke="{o}" stroke-width="1" opacity=".6"></path><path d="{a}{e}" fill="none" stroke="{o}" stroke-width="1.500"></path>'
    c = y - h / 2
    for dx, dy, cc in ((92, 22, "var(--dg)"), (-66, 40, "var(--lk)"), (0, -96, "var(--ok)")):
        ln = math.hypot(dx, dy)
        ux, uy = dx / ln, dy / ln
        ex, ey = x + dx, c + dy
        g += (f'<path d="M{x:.1f} {c:.1f}L{ex:.1f} {ey:.1f}" stroke="{cc}" stroke-width="3.500" stroke-linecap="round"></path>'
              f'<path d="M{ex + ux * 13:.1f} {ey + uy * 13:.1f}L{ex - uy * 7:.1f} {ey + ux * 7:.1f}L{ex + uy * 7:.1f} {ey - ux * 7:.1f}Z" fill="{cc}"></path>')
    return f'<svg class="wd-x" width="100%" height="100%" aria-hidden="true">{g}</svg>'


def godot():
    z, ox, oy = 1.2, 220, 118
    menu = ('<div class="at-mn"><span>Scene</span><span>Project</span><span>Debug</span><span>Editor</span><span>Help</span><span class="grow"></span><span>2D</span><b>3D</b><span>Script</span><span>AssetLib</span><span class="grow"></span>'
            f'<span class="row g6" style="color:var(--ok)">{ic("play", 14)}</span></div>')
    tree = "".join(tnode(n, d_, i, n == "Rock7", o) for n, d_, i, o in (("GullSteps", 0, "map", True), ("Step1", 1, "layers", False), ("Step2", 1, "layers", True), ("Cliff", 2, "cube", None), ("Pine", 2, "cube", None), ("Post2", 2, "cube", None), ("Rock7", 2, "cube", None),
                                                                      ("Step3", 1, "layers", False), ("Step4", 1, "layers", False), ("Lighthouse", 1, "flag", False), ("Tide", 1, "waveform", None), ("Sun", 1, "sun", None)))
    files = "".join(tnode(n, d_, i, False, o, eye=False) for n, d_, i, o in (("levels", 0, "folder", True), ("gull_steps.tscn", 1, "map", None), ("home_rock.tscn", 1, "map", None), ("narrows.tscn", 1, "map", None), ("models", 0, "folder", True), ("rock_03.glb", 1, "cube", None), ("rock_07.glb", 1, "cube", None), ("sound", 0, "folder", False)))
    left = (f'<div class="at-ps" {free("two trees: each level steps in, and their marks differ in width")} style="width:216px;border-left:0;border-right:1px solid var(--bd)"><div class="at-ph">Scene</div><div style="padding:4px 0">{tree}</div><div class="at-ph" style="border-top:1px solid var(--bd)">FileSystem</div><div style="padding:4px 0">{files}</div></div>')
    tl = '<div class="at-tl">' + ib("arrow", "Select", size=24) + ib("target", "Move", on=True, size=24) + ib("turn", "Rotate", size=24) + ib("sliders", "Scale", size=24) + ib("grid", "Snap to the grid", size=24) + ib("sun", "Preview the sun", on=True, size=24) + "</div>"
    x, y = SPOT[0] * z - ox, SPOT[1] * z - oy
    his = (f'<div class="lp-cr lts" style="position:absolute;left:16px;top:16px;width:212px"><span class="p" title="Where you pointed. It changes when you save">{gull_pic(206, 118, 430, 392, .72, over=rock(.72, .8))}</span>'
           '<span class="c" style="font-size:13px;line-height:18px;font-weight:600;padding:7px 7px 6px">“A rock here.”</span></div>')
    view = frame3d(gull(ox, oy, z, "Gull Steps in the Godot editor, the new rock selected", rock(z, .8)) + gizmo(x, y + 5, 66, 48) + his, stats="Perspective · Rock7", gizmo=True, grid=False)
    swap = {"8fc65a": "6aa5f8", "6aa5f8": "8fc65a", ">Y<": ">Z<", ">Z<": ">Y<"}  # up is Y in Godot
    view = re.sub("8fc65a|6aa5f8|>[YZ]<", lambda k: swap[k[0]], view)
    pr = lambda n, *v: f'<div class="at-pr"><span>{n}</span>' + "".join('<i style="grid-column:span %d">%s</i>' % (3 // len(v), a) for a in v) + "</div>"
    sec = lambda n, *rows: f'<div class="at-ph" style="border-top:1px solid var(--bd)">{n}</div><div class="col" style="gap:5px;padding:8px 0">{"".join(rows)}</div>'
    insp = ('<div class="at-ps" style="width:252px"><div class="at-ph">Inspector</div>' + f'<div class="wd-t" style="padding:0 10px;height:34px;gap:7px">{ic("cube", 14)}<b class="b">Rock7</b></div>'
            + sec("Transform", pr("Position", "18.2", "0.1", "&minus;3.4"), pr("Rotation", "0", "24", "0"), pr("Scale", "0.8", "0.8", "0.8")) + sec("MeshInstance3D", pr("Mesh", "rock_07.glb"), pr("Cast Shadow", "On"))
            + sec("Collision", pr("Shape", "ConvexPolygon3D"), pr("Layer", "1")) + sec("Node", pr("Groups", "rocks"), pr("Script", "None")) + "</div>")
    foot = '<div class="at-ph" style="border-top:1px solid var(--bd);border-bottom:0;gap:16px"><span>Output</span><span>Debugger</span><span>Audio</span><span>Animation</span><span>Shader Editor</span></div>'
    body = menu + f'<div style="flex:1;min-height:0;display:flex">{left}<div class="col grow" style="min-height:0"><div style="flex:1;min-height:0;display:flex">{tl}{view}</div>{foot}</div>{insp}</div>'
    return tool("Godot 4.8", "gull_steps.tscn", body, who="you", waits="LV", state="Not saved yet", tools=ib("undo", "Leave the file as the Level designer had it", size=24) + ib("clock", "Earlier versions of this file", size=24))


def editor_(**kw):
    # Let me move it myself.
    d = deck(btn("Give It Back", "p", href="WorldAgent.dc.html", icon="back").replace("<a ", '<a title="The Level designer looks at what you changed, and goes on from there" ', 1), voice("LV", "I wait. When you save, it is in the game."))
    return stage("levels", f'<div class="lp-bl">{godot()}</div>', d, bare=True, factory="Factory running · 3 making · 1 testing · 1 needs you", **kw)


# ---------------------------------------------------------------- one place, seen five ways
CUR = ' class="on" aria-current="page"'


def ways(on_):
    items = (("eye", "Looks", "GamePaused", "As a player sees it. Everything can be pointed at"), ("cube", "Blocks", "WorldGreybox", "The grey blocks it was built on"), ("sun", "Light", "WorldLight", "How the light falls, all evening"),
             ("walk", "Routes", "WorldRoutes", "Where people walked and stopped"), ("ask", "How it works", "GameXray", "What rings, floods, blocks and makes sound"))
    return ('<nav class="wd-ways" aria-label="Ways to see The Narrows">' + "".join(f'<a{CUR if n == on_ else ""} href="{to}.dc.html" title="{tip}">{ic(i, 15)}{n}</a>' for i, n, to, tip in items) + "</nav>")


def way(on_, sec, picture, over, main, line, **kw):
    d = deck(f'<span class="wd-m">{main}</span>', ways(on_), line, ib("mic", "Hold to talk, or type to say something").replace('class="ib"', 'class="ib f"', 1))
    return stage(sec, picture + hud("falling") + over + place_plate() + wins(), d, **kw)


PLAY = lambda tip: main_btn("Play", "play", "Game.dc.html", tip=tip)
_WAY = [(330, 516), (356, 497), (430, 466), (513, 431), (560, 412), (622, 396), (700, 366), (744, 350), (768, 330), (806, 246)]


def greybox(**kw):
    # What were the blocks for?
    cut_ = round(529 * Z)  # through the middle of the Keeper: a capsule on the left, the Keeper on the right
    grey = crop("grey", W, H, (W / 2) / Z, (OY + H / 2) / Z, Z, "The Narrows in grey blocks, 9 December: the same place, the Keeper a blue capsule")
    calm = (f'<svg class="wd-x" style="top:{-OY}px" width="{1200 * Z:.0f}" height="{675 * Z:.0f}" viewBox="0 0 1200 675" aria-hidden="true"><defs><filter id="wdgb" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.500"></feGaussianBlur></filter><mask id="wdgm" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="675">'
            '<g fill="white" filter="url(#wdgb)"><path d="M334 262L362 246 470 244 538 240 566 270 566 296 342 314Z"></path><path d="M326 512L420 486 540 430 540 452 440 500 330 540Z"></path></g></mask></defs><foreignObject width="1200" height="675" mask="url(#wdgm)"><div style="width:1200px;height:675px;filter:blur(1.700px)">'
            + pic("grey", "", style="width:1200px;height:675px;display:block") + "</div></foreignObject></svg>")
    line = (f'<path d="{kit._spline(_WAY, closed=False)}" fill="none" stroke="white" stroke-width="7" stroke-linecap="round" stroke-opacity=".8"></path>'
            f'<path d="{kit._spline(_WAY, closed=False)}" fill="none" stroke="var(--ac)" stroke-width="3.500" stroke-linecap="round" stroke-dasharray="1 8"></path>')
    pic_ = (game_pic(W, 0, OLD) + f'<span class="wd-half" style="left:0;width:{cut_}px">{grey}{calm}</span>' + layer(line)
            + f'<span class="lp-a" style="left:{cut_ - 1}px;top:0;bottom:0;width:3px;background:white"></span><button class="wd-grip" style="left:{cut_ - 16}px;top:250px" title="Drag to compare" aria-label="Drag to compare">{ic("compare", 16)}</button>')
    ex, ey = at_xy(806, 246)
    over = (tag(cut_ - 14, 640, "9 December", "Built in a day, to test the walk before anyone made it pretty").replace("left:", "transform:translateX(-100%);left:", 1) + tag(cut_ + 16, 640, "Now", "Finished, and being played")
            + tag(ex + 34, ey + 44, f'{ic("walk", 15)}31 s, both times{ic("check", 15, "color:var(--ok)")}', "The same recorded walk passes on both. The bar stays dry for 38 s. Passed"))
    return way("Blocks", "levels", pic_, over, PLAY("Play it as it is now"), voice("LV", "The look changed. The walk did not.", ib("map", "Gull Steps is still in blocks", href="World.dc.html")), **kw)


STOPS = ((1, "Home Rock", 52, 15), (2, "The Narrows", 190, 26), (3, "Gull Steps", 328, 42))


def light(**kw):
    # Can they still see where the water starts when the sun is this low?
    lx, ly = 556 * Z, 396 * Z - OY
    dusk = "color-mix(in srgb,var(--g-deep) 74%,var(--g-rock))"
    lit = lambda a: f"color-mix(in srgb,white {a}%,{dusk})"
    tone = (f'<span class="wd-d d1 lp-a" style="inset:0;mix-blend-mode:soft-light;background:color-mix(in srgb,var(--g-light) 62%,transparent)"></span>'
            f'<span class="wd-d d3 lp-a" style="inset:0;mix-blend-mode:multiply;background:radial-gradient(ellipse 380px 210px at {lx:.0f}px {ly:.0f}px,white 10%,{lit(86)} 26%,{lit(58)} 44%,{lit(28)} 64%,{lit(9)} 84%,{dusk})"></span>'
            f'<span class="wd-d d3 lp-a" style="inset:0;background:linear-gradient(color-mix(in srgb,var(--g-deep) 34%,transparent),transparent 60%)"></span>')
    edge = kit._spline(EDGE, closed=False)
    foam = layer(f'<path d="{edge}" fill="none" stroke="white" stroke-width="8" stroke-linecap="round" stroke-opacity=".2" filter="url(#wdfo)"></path><g filter="url(#wdfr)" fill="none" stroke="white" stroke-linecap="round"><path d="{edge}" stroke-width="1.700" stroke-opacity=".88"></path>'
                 f'<path d="{edge}" stroke-width="1" stroke-opacity=".5" stroke-dasharray="22 9 8 14 30 11" transform="translate(-3 -6)"></path></g>',
                 '<defs><filter id="wdfo" x="-10%" y="-20%" width="120%" height="140%"><feGaussianBlur stdDeviation="3"></feGaussianBlur></filter><filter id="wdfr" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="4"></feTurbulence>'
                 '<feDisplacementMap in="SourceGraphic" scale="7" xChannelSelector="R" yChannelSelector="G"></feDisplacementMap></filter></defs>')
    curve = kit._spline([(12, 13)] + [(x, y) for _, _, x, y in STOPS] + [(368, 48)], closed=False)
    sun = ('<div class="lp-pl wd-sun" style="left:640px;top:12px;width:380px;height:78px" role="radiogroup" aria-label="How low the sun is" title="The sun goes down as you walk. Move it to see this place in that light">'
           f'<svg class="wd-x" width="380" height="78" aria-hidden="true"><path d="{curve}" fill="none" stroke="var(--g-flame)" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round"></path><path d="M12 52H368" stroke="var(--ce)"></path></svg>'
           + "".join(f'<label style="left:{x - 52}px;width:104px"><input type="radio" name="wdl" id="wdl{i}" aria-label="As low as on {n}"{" checked" if i == 3 else ""}><span class="s" style="left:52px;top:{y}px"></span><span class="n">{n}</span></label>' for i, n, x, y in STOPS) + "</div>")
    ex, ey = at_xy(676, 392)
    no = ic("x", 15, "color:var(--dg)")
    tx, ty = ex + 60, ey + 34
    was = tag(tx, ty, no + "Wet sand looks dry", "From 30 m, wet and dry sand are 1.8 to 1 apart on Gull Steps. They must be 2 to 1. Failed", cls="wd-d d3 wd-was")
    try_ = tag(tx, ty, 'The foam<span class="m" style="font-weight:400">a sketch</span>', "The check did not run on it yet", cls="wd-d d3 wd-foam")
    good = "".join(tag(tx, ty, ic("check", 15, "color:var(--ok)") + "Wet sand looks wet", f"From 30 m, wet and dry sand are {r} to 1 apart. They must be 2 to 1. Passed", cls=f"wd-d d{i}") for i, r in ((1, "3.1"), (2, "2.6")))
    hold = f'<button class="lp-hd wd-d d3" style="left:{tx:.0f}px;top:{ty + 38:.0f}px" title="Press and hold: without the foam">{ic("compare", 16)}Hold for before</button>'
    over = f'<span class="wd-d d3 wd-foam">{foam}</span>' + was + try_ + good + hold + sun
    line = voice("L", "On Gull Steps wet sand looks dry. Foam would show the edge.")
    main = btn("Add the Foam", "p", icon="brush", href="WorldAgent.dc.html").replace("<a ", '<a title="The Level designer draws it on Gull Steps only, about 20 min. The sun and the lantern stay. You see both before it is kept" ', 1)
    return way("Light", "levels", game_pic(W, 0, OLD) + tone, over, main, line, **kw)


EDGE = [(741, 371), (700, 384), (655, 401), (638, 418), (618, 427), (584, 432), (553, 447), (515, 463), (470, 480), (425, 496), (392, 519), (343, 547)]


def routes(**kw):
    # Where do people walk, and where do they stop?
    way_ = lambda pts: kit._spline(pts, closed=False)
    start, end = [(318, 524), (352, 500)], [(706, 362), (744, 351)]
    paths = (start + [(430, 472), (498, 446), (560, 417), (622, 400)] + end + [(780, 332), (806, 250)], [(312, 540), (350, 512), (420, 488), (505, 454), (574, 423), (644, 400), (704, 370), (746, 358), (788, 336), (815, 252)],
             [(326, 508), (356, 488), (436, 456), (508, 431), (566, 401), (628, 386), (690, 358), (738, 344), (766, 318), (797, 250)], [(330, 528), (366, 500), (424, 478), (486, 452), (540, 424), (610, 404), (700, 366), (752, 346), (774, 312), (803, 254)])
    lost = start + [(424, 463), (502, 438), (556, 408), (596, 396)]
    step = lambda d, c="var(--g-route)", o=".7": f'<path d="{d}" fill="none" stroke="white" stroke-width="4.500" stroke-opacity=".38" stroke-linecap="round" stroke-dasharray="5 8"></path><path d="{d}" fill="none" stroke="{c}" stroke-opacity="{o}" stroke-width="2.600" stroke-linecap="round" stroke-dasharray="5 8"></path>'
    walk = "".join(step(way_(p)) for p in paths) + step(way_(lost), "var(--g-heat)", "1")
    ring = lambda x, y, r: f'<ellipse cx="{x}" cy="{y}" rx="{r}" ry="{r * .42:.1f}" fill="var(--ac)" fill-opacity=".22" stroke="white" stroke-width="4"></ellipse><ellipse cx="{x}" cy="{y}" rx="{r}" ry="{r * .42:.1f}" fill="none" stroke="var(--ac)" stroke-width="2.500"></ellipse>'
    g = walk + ring(504, 442, 42) + '<circle cx="598" cy="396" r="7" fill="var(--g-heat)" stroke="white" stroke-width="2.500"></circle>'
    post = bell(47 * Z, *at_xy(*FOOT), OLD, soft=.3)
    pic_ = shot("narrows", W, H, (W / 2) / Z, (OY + H / 2) / Z, Z, alt="The Narrows with the steps of the five people who played it", style="position:absolute;left:0;top:0", inner=near(0) + gone() + layer(g) + post)
    sx, sy = at_xy(504, 442)
    hx, hy = at_xy(598, 396)
    over = (tag(sx, sy + 34, "3 of 5 stopped here", "Player 1 for 12 s, Player 4 for 5 s, and Player 3. They looked for something to light", "GamePeople", mid=True)
            + tag(hx + 34, hy + 12, f'{ic("user", 15)}“I was sure I was safe.”', "Player 3. The water put the lantern out here, and they asked for help", "GamePeople")
            + tag(at_xy(838, 262)[0], at_xy(838, 262)[1], f'{ic("check", 15, "color:var(--ok)")}4 of 5 made it alone', "Four people reached the lighthouse without help", "GamePeople", mid=True))
    line = voice("L", "The posts look like lamps, so people try to light them.", ib("pad", "The 24 runs by agents. They are not people, so they are never mixed", href="GameRuns.dc.html"))
    main = btn("Plainer Posts", "p", icon="brush", href="Main.dc.html").replace("<a ", '<a title="The Level designer makes the four posts plainer. You see them before and after" ', 1)
    return way("Routes", "routes", pic_, over, main, line, **kw)


SCREENS = [
    S("World", "The map: who works where, and Gull Steps pointed at", world(), "world"),
    S("WorldAgent", "Watch the Level designer: a rock where you pointed", agent(), "world"),
    S("WorldEditor", "Take the controls: Gull Steps in Godot", editor_(), "world"),
    S("WorldGreybox", "One place, seen as blocks", greybox(), "world"),
    S("WorldLight", "One place, in the light of the whole evening", light(), "world"),
    S("WorldRoutes", "One place, and where five people walked", routes(), "world"),
]
