"""States: the new screens in the dark and in a small window, and the moments when something is missing, stopped or does not fit.
Each one is the screen it happens on, with the thing itself in front: what happened, what is safe, the way on.
Whoever cannot work says so and stands still: a face that turns means somebody works."""
import math

import kit
import s_assets as A
import s_loop as L
import s_world as G
from kit import *
from s_loop import FOOT, H, OLD, W, Z, at_xy, deck, face, main_btn, marks_, say, voice
from s_work import shot, work

USES = ["s_work", "s_assets", "s_loop", "s_world"]  # build.py adds their styles

EXTRA_CSS = """
.st-face{position:relative;width:34px;height:34px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;box-shadow:inset 0 0 0 3px var(--ce)}.st-face .av{background:none;box-shadow:none;color:var(--fg);width:auto;height:auto;font-size:11px}
.st-face>i{position:absolute;right:-4px;bottom:-4px;width:18px;height:18px;border-radius:50%;background:var(--is);display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 1px var(--ce);color:var(--f2)}
.st-half{position:absolute;top:0;bottom:0;overflow:hidden}.st-seam{position:absolute;top:0;bottom:0;width:3px;margin-left:-1.500px;background:white}
.st-stop{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:var(--is);display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 3px white,0 2px 8px rgba(0,0,0,.35);color:var(--dg)}
.st-tx{position:absolute;display:flex;align-items:center;gap:8px;height:36px;padding:0 12px 0 10px;border-radius:8px;background:var(--is);color:var(--fg);font-size:15px;font-weight:600;white-space:nowrap;box-shadow:0 1px 5px rgba(0,0,0,.25)}
.st-tx .m{font-weight:400;font-size:13px}
.st-sea{background:radial-gradient(900px 520px at 50% 42%,color-mix(in srgb,var(--g-sea) 82%,white),transparent 74%),linear-gradient(color-mix(in srgb,var(--g-sea) 88%,white),color-mix(in srgb,var(--g-deep) 60%,var(--g-sea)) 60%,color-mix(in srgb,var(--g-deep) 88%,var(--g-sea)))}
.lp-sr>.p.st-sea{background:linear-gradient(color-mix(in srgb,var(--g-sea) 82%,white),var(--g-sea))}.lp-sr.st-wait>.p{display:flex;align-items:center;justify-content:center;outline:2px dashed color-mix(in srgb,var(--f3) 80%,transparent);outline-offset:-5px;border-radius:9px}
.st-pick{display:flex;align-items:center;gap:14px;padding:12px 12px 10px 10px}.st-pick b{display:block;font-size:15px;line-height:20px;font-weight:600}.st-pick span{font-size:13px;line-height:18px}
.st-q.you{box-shadow:0 0 0 3px var(--am),0 1px 6px rgba(0,0,0,.35)}
.st-q .c{display:flex!important;align-items:center;gap:7px;font-size:13px;line-height:18px;font-weight:600;white-space:nowrap}
.st-mc .lp-mk{gap:7px}.st-half.at-sg{position:absolute}
.lp-dk .btn.sc{height:32px}
"""
S_ = lambda b, tip: A.tip_(b, tip)
F_ = lambda b: b.replace('class="ib"', 'class="ib f"')


def still(k, mark="minus"):
    """Someone who does not work now: no turning ring."""
    return f'<span class="st-face">{av(k)}<i>{ic(mark, 11)}</i></span>'


def says(who, words, more="", tip="", x=20):
    """The stage's plate: who, and one line of how it is."""
    return (f'<div class="lp-pl" style="left:{x}px;top:12px;height:48px;padding:0 16px 0 8px;gap:12px;font-size:15px;font-weight:600" title="{tip}">{who}{words}'
            + (f'<span class="m s" style="font-weight:400">{more}</span>' if more else "") + "</div>")


def step(p, words, tip, cls="", mark="", h=72, ground="at-g0"):
    return f'<button class="lp-sr {cls}" title="{tip}"><span class="p {ground}" style="height:{h}px">{p}{mark}</span><span class="c">{words}</span></button>'


EYE = lambda who="3D artist": f'<span class="lp-ey" title="The {who} took this picture and looked at it">{ic("eye", 13)}</span>'
grid4 = lambda inner, more="": f'<div class="lp-a" style="right:20px;bottom:20px;display:grid;grid-template-columns:110px 110px;gap:12px{more}">{inner}</div>'
YAW, PIT = -30, 25


def lock(r, parts=None):
    """The near oarlock, close, without its oar."""
    x, y = A.spot_of((A.OX_, .60, .60), YAW, PIT, 2.3, 0, 0)
    p = [q for q in (parts or A.boat_parts(r)) if q[0] not in ("Oars", "Far oar")]
    return A.on_stage(A.parts_svg(p, YAW, PIT), 2.3, round(50 - x), round(34 - y), w=104, h=72, style="position:absolute")


# ---------------------------------------------------------------- the same screens, in the dark
def small(**kw):
    # The same, in a window half as large: does pointing still work?
    use(LANTERN)
    k = .68
    picture = f'<div class="lp-a" style="left:-12px;top:0;width:{W}px;height:{H}px;transform:scale({k});transform-origin:0 0">{L.game_pic(W, 0)}{L.ringed()}</div>'
    x, y = at_xy(FOOT[0], 349)
    x, y = x * k - 12, y * k
    top = 88
    body = L.compose() + L.three(("check", "Keep it", "It fits. Nothing else has to change"), ("brush", "Make the bell bigger", "So that it can be seen from the shore"), ("ask", "Why the second post?", "Ask the Lead. Nothing is changed"))
    over = L.join(round(x) + 1, top + 184, round(x) + 1, round(y) - 2)
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc"), L.strip(), voice("L", "Does the bell post fit?"))
    tools = ib("speaker", "Sound is on", size=24) + ib("clock", "The whole last minute", size=24, href="GameTimeline.dc.html") + ib("expand", "Fill the window", size=24)
    st = f'<div class="lp-st">{picture}{L.hud()}{over}{L.place_plate()}{L.windows()}</div>'
    main = tabs("game") + sections("game", "play", tools) + f'<div class="lp-b">{L.defs()}{st}{d}{L.thing_card(top, body)}</div>'
    return app(main, right_on=None, run="up", small=True, places=place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"), **kw)


# ---------------------------------------------------------------- the stage has no engine
def tool_missing(**kw):
    # Why is nobody working on my boat?
    use(LANTERN)
    k, ox, oy = 2.16, 640, 306
    big = A.on_stage(A.parts_svg(A.boat_parts(3), YAW, PIT, fine=True), k, ox, oy, label="The rowing boat, as the game has it", shadow=(6, 34, 170, 40))
    x, y = A.spot_of((A.OX_, .55, .57), YAW, PIT, k, ox, oy)
    ring_ = lambda c, w_, more="": f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="92" ry="46" transform="rotate(12 {x:.0f} {y:.0f})" fill="none" stroke="{c}" stroke-width="{w_}" {more}></ellipse><path d="M{x:.0f} {y + 47:.0f}V508" stroke="{c}" stroke-width="{w_}" {more}></path>'
    spot = f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" fill-opacity="0" aria-hidden="true"><g stroke-opacity=".30">{ring_("black", 6)}</g>{ring_("white", 3, "stroke-dasharray=" + chr(34) + "9 7" + chr(34))}</svg>'
    wish = (f'<div class="lp-pl" style="left:{x:.0f}px;top:508px;transform:translateX(-50%);height:44px;padding:0 16px 0 10px;gap:10px;font-size:15px;font-weight:600" title="Your words are kept. The work starts by itself when Blender is here">{av("You")}“{A.CHIP}”'
            f'<span class="row g6 m" style="font-size:13px;font-weight:400">{ic("clock", 14)}waits</span></div>')
    th = lambda r: A.view(A.boat_parts(r, 1.5), YAW, PIT, 104, 72, pad=.07)
    steps = (step(th(1), "Stand-in", "Revision 1, 16 December: one grey material", mark=EYE()) + step(lock(2), "Thin oarlocks", "Revision 2, 18 December", mark=EYE())
             + step(lock(3), "In the game", "Revision 3. The game has it, on this MacBook too", "now", EYE()) + step(f'<span style="color:var(--f2)">{ic("download", 22)}</span>', "Not started", "Revision 4: nothing was made. It needs Blender", "st-wait"))
    here = f'<div class="st-tx" style="right:20px;top:12px" title="You opened the game on this MacBook for the first time today. Your other Mac has Blender">{ic("laptop", 18)}Your MacBook<span class="m">first time here</span></div>'
    d = deck(S_(btn("Get Blender", "p", key="↵", icon="download"), "The app fetches it and checks it. You install nothing, and you can go on meanwhile"), voice("AR", "1.1 GB, about 3 min. Then I start by myself."), say("Say more, I do it then", 340))
    tools = ib("turn", "Turn it: drag anywhere", size=24) + ib("sun", "See it in the light of another hour", size=24)
    return A.page("models", f'<div class="at-sg">{big}{spot}{says(still("AR"), "I cannot shape models here yet", tip="Blender is not on this MacBook. Looking, turning and playing work without it")}{here}{wish}{grid4(steps)}</div>', d, tools=tools,
                  factory="Factory running · 3 making · 1 testing · 1 needs you", **kw)


# ---------------------------------------------------------------- the tool stopped
def chipped(both=True):
    """The boat with the paint rubbed off its rim, on both sides or only on the near one."""
    new, old = A.boat_parts(4), A.boat_parts(3)
    if both:
        return new
    out = []
    for (n, f), (_, g) in zip(new, old):
        if n == "Hull" and len(f) == len(g) and any(a[1] != b[1] for a, b in zip(f, g)):
            f = [a if sum(p[2] for p in a[0]) > 0 else b for a, b in zip(f, g)]
        out.append((n, f))
    return out


def tool_crashed(**kw):
    # Is my work gone?
    use(LANTERN)
    yaw, pit, k, ox, oy = -30, 32, 2.16, 600, 372
    big = A.on_stage(A.parts_svg(chipped(), yaw, pit, fine=True), k, ox, oy, label="Your boat as you left it at 10:41, the paint rubbed off at the oars", shadow=(6, 40, 170, 40))

    def rim(parts):  # both sides of the rim at the oars, close
        x, y = A.spot_of((A.OX_, .55, 0), yaw, pit, .86, 0, 0)
        return A.on_stage(A.parts_svg([q for q in parts if q[0] not in ("Oars", "Far oar")], yaw, pit), .86, round(52 - x), round(34 - y), w=104, h=72, style="position:absolute")
    steps = (step(rim(A.boat_parts(3)), "10:31", "As you opened it. Click to go back to it") + step(rim(chipped(False)), "10:36", "One side chipped. Click to go back to it")
             + step(rim(chipped()), "10:41", "Both sides chipped. This one opens again", "now") + step(f'<span class="m s" style="font-weight:600">2 min</span>', "Not kept", "What you did from 10:41 to 10:43 is lost", "st-wait"))
    safe = (f'<div class="lp-a" style="right:20px;top:12px;width:232px"><a class="lp-cr" href="Game.dc.html" title="The game still has revision 3 of the boat"><span class="p">{shot("home", 226, 132, 404, 575, 1.05, alt="The boat at Home Rock", style="")}</span>'
            f'<span class="c row g6" style="display:flex;font-size:13px;line-height:18px;font-weight:600;padding:7px 7px 6px">{ic("check", 14, "color:var(--ok)")}The game is untouched</span></a></div>')
    tool_ = f'<span class="st-face">{ic("cube", 16)}<i>{ic("minus", 11)}</i></span>'
    d = deck(S_(btn("Open It Again", "p", href="AssetBlender.dc.html", key="↵", icon="restart"), "Blender opens your boat of 10:41, in the same view"), S_(btn("Hand It Over", "sc"), "The 3D artist goes on from your boat of 10:41. You can take it back"), voice("AR", "I can finish the chips from here.", F_(ib("term", "What Blender said when it stopped"))), say("Say something", 340))
    return A.page("models", f'<div class="at-sg">{big}{says(tool_, "Blender stopped. Your work is here.", tip="Blender stopped at 10:43. Only Blender: the app, the game and the team go on")}{safe}{grid4(steps)}</div>', d,
                  tools=ib("clock", "Every copy of this file", size=24), factory="Factory running · 3 making · 1 testing · 1 needs you", **kw)


# ---------------------------------------------------------------- too big for this Mac
def fits(w=880):
    """One scale: a block of 22 GB laid in the 24 GB of this Mac, and in the 24 GB of atlas."""
    x0, g = 112, (w - 112 - 150) / 24
    x = lambda v: x0 + v * g
    t = lambda a, b, s, c="var(--fg)", an="start", wt=600: f'<text x="{a:.0f}" y="{b}" text-anchor="{an}" fill="{c}" font-weight="{wt}">{s}</text>'
    row = lambda y: f'<rect x="{x0}" y="{y}" width="{24 * g:.0f}" height="26" rx="5" fill="var(--el)" stroke="var(--ce)"></rect>'
    out = (t(0, 24, "This Mac") + row(6) + f'<path d="M{x0 + 5} 6H{x(7):.0f}V32H{x0 + 5}a5 5 0 0 1 -5 -5V11a5 5 0 0 1 5 -5Z" fill="var(--ce)"></path>' + t(x(3.5), 24, "in use", "var(--f2)", "middle", 400)
           + f'<rect x="{x(7):.0f}" y="2" width="{22 * g:.0f}" height="34" rx="6" fill="var(--am)" fill-opacity=".18" stroke="var(--am)" stroke-width="2.500" stroke-dasharray="7 5"></rect>' + t(x(15.5), 24, "22 GB: sticks out", "var(--fg)", "middle")
           + t(0, 68, "atlas") + row(50) + f'<rect x="{x0}" y="50" width="{22 * g:.0f}" height="26" rx="5" fill="var(--ac)"></rect>' + t(x(11), 68, "22 GB: fits", "white", "middle"))
    return f'<svg width="{w}" height="80" viewBox="0 0 {w} 80" role="img" aria-label="The finer maker needs 22 GB. This Mac has 24 GB, 7 of them in use, so it sticks out. On atlas it fits" style="font:600 13px Inter,system-ui;display:block">{out}</svg>'


def crisp_rock():
    """The chosen rock with edges: the same lumps, cut by flat planes, and the moss lying on top of it."""
    out = []
    for p, _ in A.rock_faces(33, sub=4, sharp=1, rough=.30, size=(1.30, .72, 1.0), moss=0):
        x, y, z = (sum(q[i] for q in p) / 3 for i in range(3))
        up = A._unit(A._cross(A._sub(p[1], p[0]), A._sub(p[2], p[0])))[1]
        out.append((p, "m" if y + .10 * (up - .6) > .42 + .05 * math.sin(5 * x + 1) + .04 * math.sin(11 * x + 3 * z) + .025 * math.sin(23 * x + 9 * z) else "g"))
    return out


def too_big(**kw):
    # Then how do I get it finer?
    use(LANTERN)
    pick = dict(seed=33, sub=3, size=(1.15, .56, .9), moss=.90, rough=.16)
    who = A.parts_svg(A._keeper_parts(n=36), 14, 12, fine=True)

    def beside(rock, says_):
        s = A.parts_svg([("Rock", rock)], 24, 14, fine=True)
        return (f'<svg class="at-m" role="img" aria-label="{says_}" width="100%" height="100%" viewBox="-250 -196 560 372" preserveAspectRatio="xMidYMid meet"><ellipse class="at-sh" cx="-112" cy="4" rx="62" ry="11"></ellipse><g transform="translate(-122 0)">{who}</g>'
                f'<ellipse class="at-sh" cx="66" cy="102" rx="172" ry="26"></ellipse><g transform="translate(60 98) scale(1.42)">{s}</g></svg>')
    tag_ = lambda i, words, tip: f'<span class="lp-tx lp-a" style="right:12px;top:12px;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 8px;font-size:13px;font-weight:600" title="{tip}">{ic(i, 14)}{words}</span>'

    def card(on, picture, tg, title, line, button):
        return (f'<section class="lp-sr{" now" if on else ""}" style="padding:4px" aria-label="{title}"><span class="p at-g0" style="height:474px">{picture}{tg}</span><div class="st-pick"><span class="grow"><b>{title}</b>{line}</span>{button}</div></section>')
    one = card(True, beside(crisp_rock(), "An example: a rock with crisp edges and flat broken faces, beside the Keeper"), tag_("image", "An example", "Not made yet. This is how much finer it gets, not the rock itself"), "Make it on atlas",
               "About 4 min. The first time it also fetches 15.8 GB.", S_(btn("Make It There", "p", key="↵", icon="server"), "atlas is connected and free. The rock comes back into Assets by itself, and this Mac stays free"))
    two = card(False, beside(A.rock_faces(**pick), "The sketch you have: a rock with soft edges, beside the Keeper"), tag_("check", "You have this", "Made on this Mac with TripoSR, in 40 s"), "Stay with the sketch",
               "The 3D artist cuts the edges when rebuilding it.", S_(btn("Keep the Sketch", "sc", href="AssetGenerate.dc.html"), "Back to the three sketches"))
    thumb = A.view([("R", A.rock_faces(**pick))], 24, 14, 66, 44, pad=.1)
    said = f'<span class="lp-pl" style="left:20px;top:36px;height:52px;padding:0 16px 0 4px;gap:12px;font-size:15px;font-weight:600"><span class="at-g0" style="position:relative;display:block;width:66px;height:44px;border-radius:6px;overflow:hidden">{thumb}</span>“Finer edges”</span>'
    big = f'<div class="lp-pl" style="right:20px;top:12px;width:1020px;height:100px;padding:0 20px;justify-content:center">{fits(980)}</div>'
    row = f'<div class="lp-a" style="left:20px;right:20px;top:132px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px">{one}{two}</div>'
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc"), voice("L", "It also needs an NVIDIA card. This Mac has none, atlas has one."), say("Ask about this", 340))
    tools = ib("cpu", "What is made on this Mac, and what on atlas", size=24, href="SetTools.dc.html")
    return A.page("generate", f'<div class="at-sg">{said}{big}{row}</div>', d, tools=tools, **kw)


# ---------------------------------------------------------------- it did not reach the game
def wet_rock():
    """The sea rock of the wall, wet up to the tide line."""
    out = []
    for p, c in A.rock_faces(14, sub=3, moss=0, size=(1, .8, .8)):
        x, y, z = (sum(q[i] for q in p) / len(p) for i in range(3))
        out.append((p, "i" if y < .36 + .03 * math.sin(7 * x + 3 * z) else c))
    return [("Rock", out)]


def import_failed(**kw):
    # What does the game have now?
    use(LANTERN)
    m, z = 700, 1.62
    k = 2.35
    rock = A.on_stage(A.parts_svg(wet_rock(), 24, 16, fine=True), k, 340, 520, w=m, h=H, label="The new sea rock: dark and wet up to the tide line", shadow=(0, 6, 116, 24))
    ox, oy = 305 * z - (W - m) / 2, 675 * z - H
    q = lambda a, b: (a * z - ox, b * z - oy)
    line = kit._spline([q(a, b) for a, b in G.ROCK])
    ring = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W - m}" height="{H}" aria-hidden="true"><path d="{line}" fill="none" stroke="white" stroke-width="7"></path><path d="{line}" fill="none" stroke="var(--ac)" stroke-width="3.500"></path></svg>')
    game_ = G.gull(ox, oy, z, "The foot of Gull Steps in the game, with the old rock, light and dry", "")
    ry = q(0, 520)[1]
    way = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><path d="M{340 + 1.2 * 100 * k:.0f} {ry:.0f}H{m - 26}" stroke="white" stroke-width="4" stroke-dasharray="10 8"></path></svg>')
    stop = f'<span class="st-stop" style="left:{m}px;top:{ry:.0f}px" role="img" aria-label="Import failed" title="Import failed at 10:14: a texture was missing">{ic("x", 22)}</span>'
    checks = marks_(("cube", "pass", "Shape: 740 of 2,400 triangles. Passed", ""), ("download", "fail", "Import into Godot. Failed: the wet surface was missing", "Import failed"), ("pad", "none", "In the game: did not run", "Did not run in the game"))
    top = f'<div class="lp-pl" style="left:20px;top:12px;height:36px;padding:0 14px 0 12px;gap:16px"><span class="row" style="gap:10px;font-size:15px;font-weight:600">Sea rock{state("Finished", words=False)}</span>{checks}</div>'
    lab = lambda side, w, more="": f'<span class="st-tx" style="{side};bottom:20px">{w}{more}</span>'
    body = (f'<div class="st-half at-sg" style="left:0;width:{m}px">{rock}</div><div class="st-half" style="left:{m}px;right:0;background:var(--g-deep)">{game_}{ring}</div><span class="st-seam" style="left:{m}px"></span>{way}{stop}{top}'
            + lab("left:20px", "New") + lab("right:20px", "In the game", '<span class="m">the old one, whole</span>'))
    godot = "What Godot said: Cannot open rock_wet.tres. sea_rock.glb needs the material rock_wet, which is missing. The last good import is kept"
    d = deck(main_btn("Play", "play", "Game.dc.html", tip="The game runs as before, with the old rock"), voice("AR", "I left its wet surface in Blender. I am saving it now, then it goes in by itself.", F_(ib("term", godot))), say("Say something", 340))
    tools = ib("turn", "Turn it: drag anywhere", size=24) + ib("clock", "What changed on the rock before", size=24) + ib("back", "All assets", size=24, href="Assets.dc.html")
    return A.page("models", f'<div class="lp-st">{body}</div>', d, tools=tools, **kw)


# ---------------------------------------------------------------- two tries, then a question
def afloat(oar, wl, flooded=False):
    """The boat on the sea, seen as on its page. oar: how far an oar reaches past the rim. wl: how high the water stands on the hull, in metres. The stroke is the same in all: the Row movement."""
    half, top = A._hull()[3:]
    parts = A.boat_parts(3, oar)
    dip = -.075

    def turned(f, s):  # the oar, turned about its oarlock until a long one is in the water
        a = (A.OX_, top(A.OX_) + .075, s * (half(A.OX_) - .042))
        h = math.hypot(.34, 1)
        hx, hz = -.34 / h, s / h
        c, q = math.cos(dip), math.sin(dip)
        out = []
        for p, col in f:
            r = []
            for P in p:
                d = [P[i] - a[i] for i in range(3)]
                u, v = d[0] * hx + d[2] * hz, d[1]
                nu, nv = u * c - v * q, u * q + v * c
                r.append((P[0] + (nu - u) * hx, a[1] + nv, P[2] + (nu - u) * hz))
            out.append((r, col))
        return out

    def sunk(f):  # what is under the water is not seen
        return [([(x, max(y, wl), z) for x, y, z in p], c) for p, c in f if max(q[1] for q in p) > wl + .002]
    P = lambda p: A.spot_of(p, YAW, PIT, 1, 0, 0)
    path = lambda pts: "M" + "L".join("%.1f %.1f" % P(p) for p in pts) + "Z"
    bot = lambda x: .05 * (x / 1.55) ** 4

    def rim_at(grow=0.0):
        rows = [(1, 1), (.70, .955), (.36, .89), (0, .80)]
        up, dn = [], []
        for i in range(41):
            x = -1.55 * math.cos(math.pi * i / 40)
            f = min(1, max(0, (wl - bot(x)) / (top(x) - bot(x))))
            w = next(b1 + (b0 - b1) * (f - a1) / (a0 - a1) for (a0, b0), (a1, b1) in zip(rows, rows[1:]) if f >= a1)
            up.append((x * .985 * (1 + grow), wl, half(x) * w + grow))
            dn.append((x * .985 * (1 + grow), wl, -half(x) * w - grow))
        return up + dn[::-1]
    out = f'<path d="{path(rim_at(.10))}" style="fill:rgb(24,58,84);stroke:none;opacity:.30"></path><path d="{path(rim_at(.012))}" style="fill:none;stroke:white;stroke-width:5;opacity:.75"></path>'
    seen = False
    for n, f in parts:
        if n in ("Oars", "Far oar"):
            f = turned(f, 1 if n == "Oars" else -1)
        out += f'<g class="at-p">{A._draw(sunk(f), YAW, PIT, 11.0, True)}</g>'
        if n == "Hull" and not seen:
            seen = True
            if flooded:
                xs = [-1.42 + 2.84 * i / 40 for i in range(41)]
                pool = [(x, wl, (half(x) - .085) * .94) for x in xs] + [(x, wl, -(half(x) - .085) * .94) for x in xs[::-1]]
                gl = "".join("M%.1f %.1fL%.1f %.1f" % (P((x, wl, z_)) + P((x + .22, wl, z_))) for x, z_ in ((-.95, .15), (-.75, -.2), (.55, .2), (.8, -.12), (.42, -.28)))
                out += f'<path d="{path(pool)}" style="fill:rgb(78,132,160);stroke:rgb(196,222,226);stroke-width:2.500"></path><path d="{gl}" style="fill:none;stroke:white;stroke-width:2.500;stroke-linecap:round;opacity:.6"></path>'
    tips = []
    for s in (1, -1):  # where the end of each oar is, and the water below it
        a = (A.OX_, top(A.OX_) + .075, s * (half(A.OX_) - .042))
        d = A._unit((-.34, -.20, s))
        e = turned([([tuple(a[i] + d[i] * (oar - .16) for i in range(3))], "o")], s)[0][0][0]
        tips.append(e)
        x, y = P((e[0], wl, e[2]))
        if e[1] < wl + .03:
            out += "".join(f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="{r}" ry="{r * .42:.0f}" style="fill:none;stroke:white;stroke-width:2;opacity:{o}"></ellipse>' for r, o in ((20, .75), (34, .4)))
    return out, tips, P


def waves(w, h, n, seed=3):
    rnd = lambda i: (math.sin(i * 12.9898 + seed) * 43758.5453) % 1
    d = "".join(f"M{rnd(i) * w:.0f} {(i + rnd(i + 99)) * h / n:.0f}q8 -5 16 0t16 0" for i in range(n))
    return f'<svg class="lp-a" style="left:0;top:0" width="{w}" height="{h}" aria-hidden="true"><path d="{d}" fill="none" stroke="white" stroke-opacity=".30" stroke-width="1.500" stroke-linecap="round"></path></svg>'


def agent_asks(**kw):
    # What do they need from me?
    use(LANTERN)
    w, k = W // 2, 1.95
    no = lambda x, words, tip: f'<span class="st-tx" style="left:{x}px;bottom:20px" title="{tip}">{ic("x", 16, "color:var(--dg)")}{words}</span>'

    def half(x, oar, wl, flooded, label):
        s, tips, P = afloat(oar, wl, flooded)
        ox, oy = 306, 392
        gap = ""
        if not flooded:  # the blade hangs over the water: its shadow, and where it should dip
            bx, by = P((tips[0][0], wl, tips[0][2]))
            bx, by = ox + k * bx, oy + k * by
            by += 12
            gap = (f'<ellipse cx="{bx + 8:.0f}" cy="{by:.0f}" rx="46" ry="15" fill="black" fill-opacity=".26" style="filter:blur(3px)"></ellipse><ellipse cx="{bx + 8:.0f}" cy="{by:.0f}" rx="58" ry="22" fill="none" stroke="white" stroke-width="3" stroke-dasharray="7 6"></ellipse>')
        return (f'<div class="st-half st-sea" style="left:{x}px;width:{w}px">{waves(w, H, 26, 3 if x else 8)}<svg class="at-m lp-a" style="left:0;top:0" width="{w}" height="{H}" viewBox="0 0 {w} {H}" role="img" aria-label="{label}">{gap}<g transform="translate({ox} {oy}) scale({k})">{s}</g></svg></div>')
    one = half(0, 1.30, .14, False, "First try: the oars are a third shorter and hang over the water")
    two = half(w, 1.30, .30, True, "Second try: the boat lies lower so that the oars reach, and water stands in it")
    now = A.on_stage(afloat(1.95, .14)[0], .235, 50, 34, w=104, h=72, style="position:absolute")
    side = (f'<div class="lp-a" style="right:20px;top:12px;width:110px"><a class="lp-sr" href="AssetBoat.dc.html" title="The game keeps the long oars you accepted. Nothing changed there"><span class="p st-sea" style="height:72px">{now}</span><span class="c" style="display:flex;align-items:center;gap:5px;white-space:nowrap">{ic("check", 13, "color:var(--ok)")}In the game</span></a></div>')
    his = f'<div class="lp-pl" style="left:20px;top:72px;height:36px;padding:0 14px 0 8px;gap:9px;font-size:13px;font-weight:600" title="What you said about the oars at 10:20">{av("You")}“A third shorter.”</div>'
    body = (one + two + f'<span class="st-seam" style="left:{w}px"></span>' + says(still("AR", "pause"), "I tried twice, so I stopped", "about $0.50 so far", "A third try would only cost more. I need to know what matters to you") + his + side
            + no(20, "Shorter: they miss the water", "First try. The blades end 11 cm over the water. Failed") + no(w + 20, "Boat lower: water gets in", "Second try. The boat lies deeper so that the blades reach. The sea stands in it. Failed"))
    d = deck(S_(btn("A Little Shorter", "p", key="↵"), "The shortest oars that still reach the water: 1.8 m past the rim, not 1.95. About 5 min"), S_(btn("Leave Them Long", "sc", href="AssetBoat.dc.html"), "Both stay as they are. I will not ask again"),
             voice("AR", "A little shorter still reaches."), say("Or say what you want", 340))
    pl = place("Lead", "run", on=True) + place("Oars of the boat", "need") + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html")
    return A.page("models", f'<div class="lp-st">{body}</div>', d, tools=ib("clock", "Everything that was tried", size=24), needs=2, places=pl, factory="Factory running · 3 making · 1 testing · 2 need you", **kw)


# ---------------------------------------------------------------- the first minute
_ISLE = "M600 273L634 268V235L690 231L812 226L975 254L973 293L1020 305L1018 338L757 387L722 365L675 334L602 297Z"
_TOWER = "M770 86L801 83L834 85L823 235L792 242L761 235Z"
_FAR = "M333 252L353 249V230L493 222L537 245V260L565 268L563 290L342 311Z"
_BAR = "M424 413L672 338L700 336L724 352L726 370L470 480L440 491Z"
_NEAR = [(0, 393), (75, 387), (247, 364), (258, 388), (290, 387), (291, 396), (314, 395), (324, 445), (330, 510), (332, 540), (332, 675), (0, 675)]


def empty_game(**kw):
    # What do I do first?
    use(LANTERN)
    oy = L.OY
    sky = "linear-gradient(rgb(211,212,215),rgb(216,218,222) 17.800%,rgb(204,210,221) 29.600%,rgb(182,198,217) 37%,rgb(172,197,217) 53%,rgb(161,190,214) 78%,rgb(156,186,212))"
    pw, ph = 1200 * Z, 675 * Z
    clip = "polygon(" + ",".join(f"{x / 12:.2f}% {y / 6.75:.2f}%" for x, y in _NEAR) + ")"
    laid = "polygon(" + ",".join(f"{a / 12:.2f}% {b / 6.75:.2f}%" for a, b in [(322, 443), (424, 413), (440, 491), (344, 539), (331, 540)]) + ")"
    grey_ = lambda c: pic("grey", "", style=f"position:absolute;left:0;top:0;width:{pw:.0f}px;height:{ph:.0f}px;max-width:none;clip-path:{c}")
    first = grey_(clip) + grey_(laid)
    plan = "".join(f'<path d="{d}"></path>' for d in (_FAR, _ISLE, _TOWER))
    go = kit._spline([(205, 446), (300, 452), (400, 452), (513, 408), (620, 372), (712, 342), (770, 300), (792, 252)], closed=False)
    you = ('<defs><linearGradient id="stc" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="rgb(86,184,255)"></stop><stop offset=".55" stop-color="rgb(46,140,235)"></stop><stop offset="1" stop-color="rgb(24,92,180)"></stop></linearGradient></defs>'
           '<ellipse cx="190" cy="472" rx="38" ry="8" fill="rgb(60,66,84)" fill-opacity=".38"></ellipse><rect x="150" y="386" width="44" height="88" rx="22" fill="url(#stc)"></rect>')
    draw = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{pw:.0f}" height="{ph:.0f}" viewBox="0 0 1200 675" aria-hidden="true"><g fill="white" fill-opacity=".28" stroke="white" stroke-width="2.200" stroke-dasharray="7 5" stroke-linejoin="round">{plan}<path d="{_BAR}" fill-opacity=".5"></path></g>'
            f'{you}<path d="{go}" fill="none" stroke="white" stroke-width="8" stroke-linecap="round"></path><path d="{go}" fill="none" stroke="var(--ac)" stroke-width="3.500" stroke-linecap="round" stroke-dasharray="1 9"></path>'
            '<path transform="translate(794 246) rotate(-70)" d="M-4 -10L16 0L-4 10Z" fill="var(--ac)" stroke="white" stroke-width="2.500" stroke-linejoin="round"></path></svg>')
    ground = f'<div class="lp-a" role="img" aria-label="Your game after a minute: one grey block in the sea with a blue figure on it, and the rest drawn in dashes" style="left:0;top:{-oy}px;width:{pw:.0f}px;height:{ph:.0f}px;background:{sky}">{first}{draw}</div>'
    bx, by = at_xy(434, 505)
    lay = f'<a class="lp-a row" style="right:{W - bx - 17:.0f}px;top:{by - 17:.0f}px;gap:10px" href="WorldAgent.dc.html" title="Level designer: lays the crossing in grey blocks. Watch"><span class="lp-tx" style="font-size:13px;font-weight:600;padding:4px 9px">Laying the crossing</span>{face("LV", True)}</a>'
    # three decisions, in their order
    slice_ = lambda key, cx, cy: f'<span style="position:relative;display:block;width:55px;height:104px;overflow:hidden">{shot(key, 55, 104, cx, cy, .42, alt="", style="")}</span>'
    looks = f'<span style="display:flex;gap:2px;width:100%;height:100%;background:white">{slice_("home", 470, 330)}{slice_("narrows", 800, 190)}{slice_("night", 650, 230)}</span>'
    walk = '<svg width="169" height="104" viewBox="0 0 169 104" aria-hidden="true">' + "".join(f'<rect x="{26 + i * 42}" y="22" width="30" height="62" rx="15" fill="rgb(46,140,235)" fill-opacity="{o}"></rect>' for i, o in enumerate((.22, .5, 1))) + "</svg>"
    one = shot("narrows", 169, 104, 640, 330, .29, alt="", style="")

    def q(n, picture, words, tip, href, you_=False):
        dot = '<i class="lp-dot" title="Waits for you" role="img" aria-label="Waits for you"></i>' if you_ else ""
        return f'<a class="lp-sr st-q{" you" if you_ else ""}" style="width:175px" href="{href}.dc.html" title="{tip}"><span class="p at-g0" style="height:104px;display:flex;align-items:center;justify-content:center">{picture}</span><span class="c">{words}<span class="grow"></span>{dot}</span></a>'
    three = ('<div class="lp-a" style="right:20px;bottom:20px;display:flex;gap:12px" role="group" aria-label="Your first three decisions, in their order">'
             + q(1, one, "What is it?", "First: the brief. The Lead wrote it from your sentence", "PlanBrief", True) + q(2, looks, "How does it look?", "Second: the Designer brings three looks", "DesignLooks") + q(3, walk, "How do you walk?", "Third: Builder 1 brings three ways to walk, and you try them", "GameFeel") + "</div>")
    top = f'<a class="lp-pl lp-at" href="World.dc.html" title="The first place of your game: a stand-in, being laid">The first crossing{state("Stand-in", words=False)}</a>'
    d = deck(S_(btn("Read the Brief", "p", href="PlanBrief.dc.html", key="↵"), "One page. Change any line"), voice("L", "I wrote it from your sentence. You walk the crossing today.", F_(ib("pad", "Walk on the first block now: the starter runs"))), say("Say something", 340))
    tools = ib("speaker", "Sound is on", size=24) + ib("expand", "Fill the window", size=24)
    main = tabs("game") + sections("game", "play", tools) + f'<div class="lp-b"><div class="lp-st">{ground}{lay}{top}{three}</div>{d}</div>'
    return app(main, right_on=None, run="up", needs=1, places=place("Lead", "run", on=True), factory="Factory running · 2 making · 1 needs you", res="CPU 2 of 12 · Memory 6 of 24 GB · Disk 96 of 378 GB · $0 of $120", **kw)


# ---------------------------------------------------------------- on the other machine
def other_platform(**kw):
    # Is this how my game really is?
    use(LANTERN)
    x, y = at_xy(FOOT[0], FOOT[1])
    cx, cy = x + 27, y - 88
    arcs = "".join(f'<path d="M{cx + s * r * .72:.0f} {cy - r * .7:.0f}A{r} {r} 0 0 {1 if s > 0 else 0} {cx + s * r * .72:.0f} {cy + r * .7:.0f}"></path>' for r in (44, 62, 80) for s in (1, -1))
    rings = f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><g fill="none" stroke="white" stroke-width="3" stroke-dasharray="7 7" stroke-linecap="round">{arcs}</g></svg>'
    mute = f'<span class="st-tx" style="left:{cx - 292:.0f}px;top:{cy - 18:.0f}px" title="It rang at 0:38. atlas sends no sound, so nobody heard it here"><span style="position:relative;display:flex">{ic("speaker", 18)}<svg class="lp-a" style="inset:0" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 2L16 16" stroke="var(--fg)" stroke-width="2" stroke-linecap="round"></path></svg></span>It rang. No sound here</span>'
    here = f'<div class="st-tx" style="left:20px;top:12px" title="The project and the team are on atlas, over SSH">{ic("server", 18)}Seen from atlas<span class="m">pictures only</span></div>'
    im = f'<span style="position:relative;display:block;width:166px;height:84px;overflow:hidden">{L.cut(166, 84, 540, 395, .75)}</span>'

    missing = f'<span class="col" style="align-items:center;gap:6px;color:var(--fg);font-size:13px;line-height:18px">{ic("windows", 24, "color:var(--f2)")}Did not run</span>'

    def mac(icon, name, picture, m, tip, cls="", href=""):
        t = f'<span class="p{" at-g0" if not picture else ""}" style="height:84px;display:flex;align-items:center;justify-content:center">{picture or missing}</span><span class="c" style="display:flex;align-items:center;gap:6px;white-space:nowrap;font-weight:600;font-size:13px;line-height:18px">{ic(icon, 15)}{name}<span class="grow"></span>{m}</span>'
        return f'<a class="lp-sr st-mc {cls}" style="width:172px" href="{href}.dc.html" title="{tip}">{t}</a>' if href else f'<button class="lp-sr st-mc {cls}" style="width:172px" title="{tip}">{t}</button>'
    three = ('<div class="lp-a" style="right:96px;bottom:20px;display:flex;gap:12px" role="group" aria-label="Where the game has been played">'
             + mac("laptop", "This Mac", im, marks_(("eye", "pass", "Looks: 60 pictures a second. Passed"), ("speaker", "pass", "The sound plays here. If the bell is heard over the tide is for your ears. Passed")), "Played here at 10:12, with everything", href="Game")
             + mac("server", "atlas", im, marks_(("eye", "pass", "Looks right in still pictures. Passed"), ("speaker", "none", "The checks that need sound did not run on atlas", " ")), "What you see now: Linux, about 12 pictures a second, no sound", "now")
             + mac("windows", "Windows", "", marks_(("", "none", "No Windows machine here. It is not counted as passed", " ")), "Nobody has played it on Windows", "st-wait") + "</div>")
    d = deck(S_(btn("Play It on This Mac", "p", href="Game.dc.html", icon="laptop", key="↵"), "The same moment. The project and the team stay on atlas"), voice("L", "atlas sends about 12 pictures a second. Judge the feel on this Mac."), say("Say something", 340))
    tools = ib("clock", "The whole last minute", size=24, href="GameTimeline.dc.html") + ib("expand", "Fill the window", size=24)
    main = tabs("game") + sections("game", "play", tools) + f'<div class="lp-b">{L.defs()}<div class="lp-st">{L.game_pic(W, 0)}{L.hud()}{rings}{mute}{here}{three}</div>{d}</div>'
    return app(main, right_on=None, run="up", host="atlas", res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $38 of $120", places=place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"), **kw)


SCREENS = [
    S("GameDark", "In the dark: paused, and pointing at the bell post", L.pointed(theme="dark"), "states"),
    S("MainDark", "In the dark: the board", work(theme="dark"), "states"),
    S("AssetBoatDark", "In the dark: the rowing boat", A.asset_boat(theme="dark"), "states"),
    S("GameSmall", "In a small window: pointing still works", small(), "states", 960, 640),
    S("AgentAsks", "It failed twice, so it stopped and asks", agent_asks(), "states"),
    S("ToolMissing", "No Blender on this MacBook: the stage says so", tool_missing(), "states"),
    S("ToolCrashed", "Blender stopped, the work is kept", tool_crashed(), "states"),
    S("TooBig", "Too big for this Mac", too_big(), "states"),
    S("ImportFailed", "The new rock did not get into the game", import_failed(), "states"),
    S("EmptyGame", "The first minute of a new game", empty_game(), "states"),
    S("OtherPlatform", "The same game, seen from atlas", other_platform(), "states"),
]
