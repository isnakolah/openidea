"""Work: what is being made, what waits for him and what he kept, as pictures. Then one request across the crafts, the stage of one task,
who is on the team and what they cannot do, and a landing that says what did not run.

The parts come from s_loop, which draws its bell from the model below. So s_loop is fetched inside the functions, and SCREENS is made when it is read."""
import math

from kit import *

USES = ["s_loop", "s_design", "s_assets"]  # build.py adds their styles

EXTRA_CSS = """
.wk-shot{position:relative;overflow:hidden;flex:none;background:var(--el)}.wk-shot>img.pcx{position:absolute;max-width:none;object-fit:fill}.wk-shot>svg.mdl{position:absolute}
.wk-m{position:relative;flex:1;min-height:0;overflow:hidden;padding:16px 20px 20px}
.wk-hd{display:flex;align-items:center;gap:8px;height:24px;font-size:15px;line-height:20px;font-weight:600}.wk-hd .ib{margin-left:auto}
/* a card of the board: the picture of what changes, a few words, who */
.wk-c{position:relative;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);min-width:0}
.wk-c::after{content:"";position:absolute;inset:0;border-radius:10px;box-shadow:inset 0 0 0 1px var(--ce);pointer-events:none}.wk-c:hover::after{box-shadow:inset 0 0 0 2px var(--ac)}
.wk-c.you::after{box-shadow:inset 0 0 0 2px var(--am)}.wk-c.pt{overflow:visible}.wk-c.pt::after{box-shadow:0 0 0 3px var(--ac)}.wk-c.pt>.p{border-radius:10px 10px 0 0}
.wk-c>.p{position:relative;display:block;overflow:hidden;flex:1;min-height:0;background:var(--el)}
.wk-c>.n{flex:none;display:flex;align-items:center;gap:8px;height:36px;padding:0 6px 0 12px;font-size:13px;font-weight:600;white-space:nowrap}.wk-c>.n>a:first-child{color:var(--fg);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.wk-c>.n>a:first-child::before{content:"";position:absolute;inset:0}.wk-c .ib{position:relative;z-index:2}.wk-c .lp-ey{z-index:1}.wk-c .lp-mk{font-weight:400;gap:10px;margin-right:6px}
.wk-fs{position:absolute;right:8px;bottom:8px;display:flex;gap:4px}.wk-fs .lp-f:not(.b){width:26px;height:26px}.wk-fs .q{width:26px;height:26px;border-radius:50%;background:var(--is);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.35)}.wk-fs .q .av{background:none;box-shadow:none;color:var(--fg);width:auto;height:auto;font-size:11px}
.wk-bl{position:absolute;left:8px;top:8px;width:26px;height:26px;border-radius:7px;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.3);z-index:2}.wk-bl:hover{color:var(--ac)}
.wk-r{display:flex;align-items:center;gap:10px;height:43px;padding:0 10px 0 6px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--bd);font-size:13px;color:var(--fg)}.wk-r:hover{background:var(--el);color:var(--fg)}.wk-r>.p{position:relative;width:52px;height:34px;border-radius:5px;overflow:hidden;flex:none;background:var(--el);display:flex;align-items:center;justify-content:center;color:var(--f2)}
.wk-pop{position:relative;border-radius:10px;background:var(--is);box-shadow:0 0 0 2px var(--ac),0 6px 20px rgba(0,0,0,.22);padding:8px 12px 12px;display:flex;flex-direction:column;gap:8px;font-size:13px}.wk-pop .hdr{display:flex;align-items:center;gap:8px;height:28px;font-size:15px;font-weight:600;margin-right:-5px}
.wk-pop .lp-3{grid-template-columns:minmax(0,1fr);gap:7px}.wk-pop .lp-3 button{height:32px;font-size:13px}.wk-pop .lp-say{box-shadow:inset 0 0 0 1px var(--ac),0 0 0 1px var(--ac)}
.wk-snd{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:var(--el)}
.wk-go{width:36px;height:36px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.35);position:absolute;z-index:2}.wk-go:hover{color:var(--ac)}
.wk-hi{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:5px 11px 5px 8px;border-radius:7px;background:color-mix(in srgb,var(--g-deep) 38%,black);color:white;font-size:13px;line-height:18px;font-weight:600;white-space:nowrap}
.wk-td{position:absolute;left:0;right:0;bottom:0;display:block}
/* one request */
.wk-5{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}.wk-c.nx{background:none}.wk-c.nx::after{box-shadow:none;border:1.500px dashed var(--f3)}.wk-c.nx>.p{background:none}
.wk-tt{display:flex;flex-direction:column;gap:6px;font-size:13px;line-height:18px;color:var(--fg);min-width:0}.wk-tt>.p{position:relative;display:flex;align-items:center;justify-content:center;height:92px;border-radius:8px;overflow:hidden;background:var(--el)}.wk-tt>.n{display:flex;align-items:center;gap:6px}.wk-tt:hover{color:var(--lk)}
/* the stage of one task */
.wk-tn{position:absolute;left:236px;top:72px;width:470px;height:650px;display:flex;cursor:ew-resize;z-index:3}.wk-tn i{flex:1}
.wk-sg .y{opacity:0}.wk-sg .y3{opacity:1}
.wk-sg:has(.wk-tn i:hover) .y3{opacity:0}.wk-sg:has(.z1:hover) .y1,.wk-sg:has(.z2:hover) .y2,.wk-sg:has(.z3:hover) .y3.y,.wk-sg:has(.z4:hover) .y4,.wk-sg:has(.z5:hover) .y5{opacity:1}
.wk-w{position:relative;display:block;border-radius:9px;padding:3px;background:var(--is);color:var(--fg);box-shadow:0 1px 6px rgba(0,0,0,.35);font-size:13px;font-weight:600;line-height:18px}.wk-w:hover{color:var(--fg);box-shadow:0 0 0 3px var(--ac),0 1px 6px rgba(0,0,0,.35)}.wk-w>.p{position:relative;display:block;border-radius:6px;overflow:hidden}.wk-w>.c{display:block;padding:7px 7px 6px}
/* the team */
.wk-g{display:grid;grid-template-columns:318px repeat(4,minmax(0,1fr));gap:0 16px;align-items:center;height:68px;border-top:1px solid var(--bd);font-size:13px;line-height:18px}.wk-g.h{height:32px;border-top:0;font-size:15px;font-weight:600}.wk-g.h>span{display:flex;align-items:center;gap:7px}.wk-g.h svg{color:var(--f2)}
.wk-g .me{display:flex;align-items:center;gap:14px;min-width:0}.wk-g .me>.p{position:relative;width:168px;height:60px;border-radius:7px;background:var(--el);flex:none;display:flex;align-items:center;justify-content:center;color:var(--f2)}.wk-g .me>.p>.i{position:absolute;inset:0;border-radius:7px;overflow:hidden;display:flex;align-items:center;justify-content:center}.wk-g .me>.p .lp-f,.wk-g .me>.p .q{position:absolute;right:-7px;bottom:-4px}
.wk-g .q{width:22px;height:22px;border-radius:50%;background:var(--is);box-shadow:0 0 0 1.500px var(--f3);display:flex;align-items:center;justify-content:center}.wk-g .q .av{background:none;box-shadow:none;color:var(--fg);width:auto;height:auto;font-size:11px}
.wk-g .me b{font-weight:600;display:block}.wk-md{font-size:12px;line-height:16px;color:var(--f2);display:inline-flex;align-items:center;gap:3px;border-radius:4px}.wk-md:hover{color:var(--lk)}
.wk-k{display:flex;flex-direction:column;gap:2px;min-width:0}.wk-k>span{display:flex;align-items:center;gap:7px;white-space:nowrap}.wk-k>span>svg{color:var(--f2);flex:none}.wk-k .gp{color:var(--fg)}.wk-k .gp>i{width:15px;height:15px;border-radius:50%;border:1.500px dashed var(--f3);display:flex;align-items:center;justify-content:center;flex:none}
.wk-lk{display:inline-flex;align-items:center;gap:4px}.wk-lk.wt{color:var(--wn)}.wk-lk.wt svg{color:var(--wn)}
.wk-of{display:flex;align-items:center;gap:20px;height:64px;border-top:1px solid var(--bd);font-size:13px}.wk-of .o{display:flex;align-items:center;gap:8px;color:var(--f2);height:32px}.wk-of .o .av{box-shadow:0 0 0 1.500px var(--f3);background:none;color:var(--f2)}.wk-of .o.on{color:var(--fg);font-weight:600}
/* three ways to land */
.wk-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.wk-l{display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:var(--is);box-shadow:0 0 0 1px var(--ce)}.wk-l.pick{box-shadow:0 0 0 2px var(--ac)}.wk-l>.p{position:relative;overflow:hidden;background:var(--g-deep)}
.wk-l>.in{display:flex;flex-direction:column;gap:2px;padding:12px 14px 14px;font-size:13px;line-height:18px}.wk-l h3{font-size:15px;line-height:20px;font-weight:600}.wk-l .btn{align-self:flex-start;margin-top:10px}
.wk-vf{position:absolute;pointer-events:none}.wk-no{position:absolute;border-radius:50%;border:3px dashed white;display:flex;align-items:center;justify-content:center;color:white;filter:drop-shadow(0 1px 3px rgba(0,0,0,.55))}
"""

# ---------------------------------------------------------------- the bell post, drawn from its own shape
def _lathe(prof, cx, cz, n, base, cap=True):
    """Faces of a turned shape. prof: (radius, height) from the bottom up."""
    ring = lambda r, y: [(cx + r * math.cos(2 * math.pi * i / n), y, cz + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    out = []
    for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
        a, b = ring(r0, y0), ring(r1, y1)
        for i in range(n):
            j = (i + 1) % n
            out.append(([a[i], b[i], b[j], a[j]], base))
    if cap:
        out.append((ring(*prof[-1])[::-1], base))
    return out


def _beam(p, q, t, base):
    """A square beam from p to q in the X-Y plane, t thick."""
    dx, dy = q[0] - p[0], q[1] - p[1]
    d = math.hypot(dx, dy)
    nx, ny = -dy / d * t / 2, dx / d * t / 2
    c = [(p[0] + nx, p[1] + ny), (q[0] + nx, q[1] + ny), (q[0] - nx, q[1] - ny), (p[0] - nx, p[1] - ny)]
    f = [(x, y, t / 2) for x, y in c]
    b = [(x, y, -t / 2) for x, y in c]
    out = [(f[::-1], base), (b, base)]
    for i in range(4):
        j = (i + 1) % 4
        out.append(([f[i], f[j], b[j], b[i]], base))
    return out


_WOOD, _BALL, _BRASS, _IRON, _STONE = ("color-mix(in srgb,var(--g-route) 72%,var(--g-rock))", "color-mix(in srgb,var(--g-light) 45%,white)",
                                       "color-mix(in srgb,var(--g-flame) 46%,var(--g-light))", "color-mix(in srgb,var(--g-deep) 45%,black)",
                                       "color-mix(in srgb,var(--g-rock) 80%,var(--g-fog))")


def _bell_model():
    bx = .47
    m = _lathe([(.17, 0), (.165, .5), (.165, 1.25), (.135, 1.92)], 0, 0, 10, _WOOD)
    m += _lathe([(.178, 1.38), (.175, 1.48)], 0, 0, 10, _IRON)
    m += _lathe([(.02, 1.93), (.12, 1.97), (.16, 2.06), (.15, 2.15), (.09, 2.22), (.01, 2.24)], 0, 0, 10, _BALL)
    m += _beam((.10, 1.78), (.66, 1.78), .10, _WOOD) + _beam((.12, 1.46), (.40, 1.74), .07, _WOOD)
    m += _lathe([(.022, 1.62), (.022, 1.74)], bx, 0, 6, _IRON)
    m += _lathe([(.045, 1.16), (.05, 1.24)], bx, 0, 6, _IRON)
    m += _lathe([(.215, 1.22), (.19, 1.27), (.155, 1.36), (.14, 1.48), (.12, 1.57), (.07, 1.62), (.02, 1.63)], bx, 0, 14, _BRASS)
    for x, z, r, k in ((.25, .12, .13, 7), (-.2, .17, .11, 6), (.06, -.24, .12, 6), (-.23, -.1, .09, 6)):
        m += _lathe([(r, 0), (r * .92, r * .5), (r * .45, r * .85)], x, z, k, _STONE)
    return m


_BELL = _bell_model()


def bell_svg(ppm, yaw=0, pitch=16, w=None, h=None, style="", ground=True, label="The bell post", soft=0):
    """The model at ppm pixels a metre, turned by yaw degrees and seen from pitch degrees above. The foot of the post is at the centre, 10 % from the bottom."""
    w = w or ppm * 1.8
    h = h or ppm * 2.6
    a, p = math.radians(yaw), math.radians(pitch)
    ca, sa, cp, sp = math.cos(a), math.sin(a), math.cos(p), math.sin(p)
    L = (-.52, .50, .69)
    ox, oy = w / 2, h * .9
    faces = []
    for pts, base in _BELL:
        v = []
        for x, y, z in pts:
            x1, z1 = x * ca + z * sa, -x * sa + z * ca
            v.append((x1, y * cp - z1 * sp, y * sp + z1 * cp))
        ux, uy, uz = (v[1][i] - v[0][i] for i in range(3))
        wx, wy, wz = (v[2][i] - v[0][i] for i in range(3))
        n = (uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx)
        ln = math.sqrt(sum(c * c for c in n)) or 1
        n = tuple(-c / ln for c in n)
        if n[2] <= 0:
            continue
        lit = max(0, sum(i * j for i, j in zip(n, L)))
        faces.append((sum(q[2] for q in v) / len(v), v, base, lit))
    out = ""
    if ground:
        out += f'<ellipse cx="{ox + ppm * .16:.1f}" cy="{oy:.1f}" rx="{ppm * .62:.1f}" ry="{ppm * .62 * sp:.1f}" fill="black" opacity=".34"></ellipse>'
    for _, v, base, lit in sorted(faces, key=lambda f: f[0]):
        k = .46 + .74 * lit
        col = f"color-mix(in srgb,{base} {k * 100:.0f}%,black)" if k < 1 else f"color-mix(in srgb,{base} {100 - (k - 1) * 170:.0f}%,white)"
        d = "M" + "L".join(f"{ox + x * ppm:.1f} {oy - y * ppm:.1f}" for x, y, _z in v) + "Z"
        out += f'<path d="{d}" fill="{col}" stroke="{col}" stroke-width=".6"></path>'
    f = f"filter:blur({soft}px);" if soft else ""
    return (f'<svg class="mdl lts" width="{w:.0f}" height="{h:.0f}" viewBox="0 0 {w:.1f} {h:.1f}" role="img" aria-label="{label}" style="background:none;{f}{style}">{out}</svg>')


_PX = dict({k: (1200, 675) for k in ("narrows", "home", "night", "gull")}, playtest=(1200, 700))


def shot(key, w, h, cx, cy, z, bell=False, inner="", alt=None, style="border-radius:6px"):
    """A detail of a picture: z pixels for each of its own, centred on (cx, cy). bell: the new post stands on the second post of The Narrows."""
    pw, ph = _PX[key]
    x, y = w / 2 - cx * z, h / 2 - cy * z
    x, y = min(0, max(w - pw * z, x)), min(0, max(h - ph * z, y))
    b = ""
    if bell:
        ppm = 47 * z
        sw, sh = ppm * 1.8, ppm * 2.6
        b = bell_svg(ppm, yaw=-24, pitch=14, ground=False, soft=.3, label="The bell on the second post",
                     style=f"left:{x + 486 * z - sw / 2:.1f}px;top:{y + 454 * z - sh * .9:.1f}px;")
    return (f'<div class="wk-shot" style="width:{w}px;height:{h}px;{style}">{pic(key, alt, style=f"left:{x:.1f}px;top:{y:.1f}px;width:{pw * z:.1f}px;height:{ph * z:.1f}px")}{b}{inner}</div>')


# ---------------------------------------------------------------- shared by the five screens
def _lp():
    import s_loop
    return s_loop


def page(inner, deck_, cls="wk-m", **kw):
    lp = _lp()
    use(LANTERN)
    kw.setdefault("places", place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))
    return app(tabs("work") + f'<div class="lp-b">{lp.defs()}<div class="{cls}">{inner}</div>{deck_}</div>', right_on=None, **kw)


def view(key, w, h, cx, cy, z, inner="", alt=""):
    return shot(key, w, h, cx, cy, z, inner=inner, alt=alt, style="position:absolute;left:0;top:0")


def who_(*ks, live=True):
    """Who made it: turning while they are at it, still when it left their hands."""
    lp = _lp()
    return '<span class="wk-fs">' + "".join(lp.face(k) if live else f'<span class="q">{av(k)}</span>' for k in ks) + "</span>"


YOURS = f'<a class="wk-bl" href="Request.dc.html" aria-label="Part of your warning bell" title="Part of your warning bell">{ic("bell", 15)}</a>'


def tcard(picture, words, href, tip, who, right="", cls="", yours=False):
    """One card of the board: the same card as in the Lead's stack. The picture of what changes, a few words, who."""
    return (f'<article class="wk-c {cls}"><span class="p">{picture}{who}</span><div class="n"><a href="{href}.dc.html" title="{tip}">{words}</a>{right}</div>{YOURS if yours else ""}</article>')


def tide_bar(w, h=16, bell_="ok"):
    """One tide of 90 s: dry sand, then water, and the bell 10 s before it."""
    x = lambda t: t * w / 90
    ring = 'stroke-dasharray="3 2.500"' if bell_ == "none" else ""
    return (f'<svg class="wk-td" width="{w}" height="{h + 20}" viewBox="0 -20 {w} {h + 20}" role="img" aria-label="One tide: the sand is dry for 38 s, the bell rings at 28 s"><rect width="{x(38):.1f}" height="{h}" fill="var(--g-sand)"></rect><rect x="{x(38):.1f}" width="{x(52):.1f}" height="{h}" fill="var(--g-sea)"></rect>'
            f'<circle cx="{x(28):.1f}" cy="-2" r="12" fill="var(--is)" stroke="var(--f2)" stroke-width="1.500" {ring}></circle><g transform="translate({x(28) - 7:.1f} -9) scale(.875)" fill="none" stroke="var(--fg)" stroke-width="1.400" stroke-linecap="round" stroke-linejoin="round"><path d="{kit_icon("bell")}"></path></g></svg>')


def unseen(ox, oy):
    """The water comes and the bell hangs there. Did it ring before? Nobody has seen it, so the ring round it is dashed."""
    lp = _lp()
    x, y = (486 + .43 * 47) * lp.Z - ox, (454 - 1.38 * 47) * lp.Z - lp.OY - oy
    return (f'<div class="lp-a" style="left:{-ox}px;top:{-oy}px;width:{lp.W}px;height:{lp.H}px">{lp.game_pic(lp.W, 0, lp.OLD, under=lp.gone() + lp.flooded(), alt="")}</div>'
            f'<span class="wk-no" style="left:{x - 42:.0f}px;top:{y - 42:.0f}px;width:84px;height:84px"></span>')


def kit_icon(n):
    import kit
    return kit.P[n]


def hint_(size=13, bottom=14):
    return f'<span class="wk-hi" style="bottom:{bottom}px">{ic("bell", 15)}Water is coming</span>'


def not_run(tip):
    return _lp().marks_(("", "none", tip, "")).replace("Did not run</span>", "</span>")


HEARD = "In the game since 10:05. The Sound designer measured it: 9 dB over the tide. Nobody has heard it yet. It holds nothing up"


def unheard(words=" "):
    """The bell sound: picked, measured and in the game, but not kept, because nobody has listened to it."""
    return _lp().marks_(("", "none", HEARD, words))


def looked():
    return f'<span class="lp-ey" title="The Sound designer looked at it as a picture. No agent can hear">{ic("eye", 13)}</span>'


NORUN = "Does it ring before the water? This check did not run: the build machine could not take a picture. It is not counted as passed"


# ---------------------------------------------------------------- Main
def work(**kw):
    lp = _lp()
    use(LANTERN)
    cw, ch = 296, 178
    snd = lambda seed, w, h: f'<span class="wk-snd">{wave(w, h, seed)}</span>'
    making = [
        tcard(unseen(596, 418), "Rings in time?", "Landing", "Tester 1 plays it. The bell has to ring 10 s before the water", who_("T1").replace("bottom", "bottom"),
              lp.marks_(("code", "pass", "41 tests of the whole game passed", 41), ("pad", "pass", "3 play tests passed", 3), ("", "none", NORUN, " ")), yours=True),
        tcard(view("narrows", cw, ch, 600, 420, .6, inner=hint_()), "A hint, only once", "DesignHud", "Designer: the hint the first time the bell rings", who_("D"), yours=True),
        tcard(snd(3, 230, 88), "Steps on wet sand", "Sound", "Sound designer: four sounds, taken in turn", who_("SO"), ib("play", "Hear it so far", size=24)),
        tcard(view("night", cw, ch, 659, 190, .8), "Lamp in the lighthouse", "AssetLamp", "3D artist: one lamp, warm and low", who_("AR")),
        tcard(view("gull", cw, ch, 690, 330, .52), "Gull Steps, third of four", "WorldAgent", "Level designer: the finished look of Gull Steps", who_("LV"), cls="pt"),
    ]
    pop = (f'<section class="wk-pop" aria-label="Gull Steps"><svg class="lp-a" style="left:-16px;top:60px;pointer-events:none" width="18" height="10" aria-hidden="true"><path d="M0 5H18" stroke="var(--ac)" stroke-width="3"></path></svg>'
           f'<div class="hdr"><span class="grow">Gull Steps</span>{state("Rough", words=False)}{ib("x", "Close (esc)", size=24)}</div>{lp.say("Say what you want", 272)}'
           + lp.three(("flag", "Finish this first", "A decision: the 3D artist leaves the lamp and helps here"), ("brush", "Make the steps lower", "A change: they rise 0.45 m now"), ("ask", "Can the Keeper climb it?", "A question. Nothing is changed")) + "</section>")
    wait = (f'<article class="wk-c you" style="height:426px"><span class="p">{view("narrows", 360, 330, 520, 392, 2.0, inner="")}{who_("LV", "AR", live=False)}</span>'
            f'<div style="padding:10px 12px 12px;display:flex;flex-direction:column;gap:10px"><b style="font-size:15px;line-height:20px;font-weight:600">Does the bell post fit?</b>'
            f'<div class="row">{btn("Look at It", "p", href="ArtTask.dc.html", key="↵")}{btn("Keep It", "sc")}</div></div>{YOURS}</article>')
    wait = wait.replace(view("narrows", 360, 330, 520, 392, 2.0, inner=""), f'<span class="lp-a" style="left:0;top:0">{lp.cut(360, 344, 520, 390, 1.95)}</span>')
    pips_ = '<span class="pp" role="img" aria-label="1 of 5 tasks done"><i class="p"></i><i class="r"></i><i class="r"></i><i class="r"></i><i></i></span>'

    def row_(p, words, href, tip, right=""):
        return f'<a class="wk-r" href="{href}.dc.html" title="{tip}"><span class="p">{p}</span><span class="grow el">{words}</span>{right}</a>'
    nxt = (row_(ic("users", 18), "Play The Narrows again", "GamePlaytests", "24 runs by agents, then 5 people, when the bell, its ring and the hint are in the game")
           + row_(ic("archive", 18), "Save between islands", "Main", "Builder 1 starts this when the ring has landed")
           + row_(view("gull", 52, 34, 600, 330, .12), "Walk times on Gull Steps", "WorldGreybox", "Every step against the tide, when its finished look is ready"))
    back_ = lambda t: ib("undo", t, size=24)
    tick = '<span style="display:flex" role="img" aria-label="You kept it" title="You kept it">' + ic("check", 15, "color:var(--ok)") + "</span>"
    kept_ = [tcard(snd(1, 190, 88) + looked(), "Bell sound", "SoundBell", HEARD, "", unheard("Not heard yet") + ib("play", "Hear it", size=24), yours=True),
             tcard(view("home", 252, ch, 400, 585, .82), "Rowing boat", "AssetBoat", "Revision 3, in the game since yesterday", "", tick + back_("Back to revision 2 of the boat")),
             tcard(view("home", 252, ch, 640, 300, .42), "Home Rock", "PlanSlice", "Accepted on 18 December", "", tick + back_("Open Home Rock again"))]
    col = lambda w, head, body: f'<section style="width:{w}px;flex:none;display:flex;flex-direction:column;gap:8px">{head}{body}</section>'
    grid = lambda n, items: f'<div style="display:grid;grid-template-columns:repeat({n},minmax(0,1fr));grid-auto-rows:214px;gap:12px">{"".join(items)}</div>'
    hd_ = lambda t, x="": f'<h2 class="wk-hd">{t}{x}</h2>'
    main = ('<div style="display:flex;gap:28px">' + col(604, hd_("Being made"), grid(2, making + [pop]))
            + col(360, hd_("Waits for you", lp.WAITS), wait + row_(wave(40, 24, 1), "Add the bell. Keep the tension.", "Request", "Your words at 09:28. They became five tasks: 1 is done", pips_)
                  + f'<h2 class="wk-hd" style="margin-top:4px">Next</h2>{nxt}')
            + col(252, hd_("In the game", ib("clock", "Everything that went in", size=24)), grid(1, kept_)) + "</div>")
    d = lp.deck(lp.main_btn("Play", "play", "Game.dc.html", kind="sc", tip="Play the newest build, with the bell"), lp.voice("L", "The ring is not in the game yet. One of its checks did not run.", tail=ib("right", "See what is missing", href="Landing.dc.html")), lp.say())
    return page(main, d, **kw)


# ---------------------------------------------------------------- Request
def _person(x, y, k, st):
    return (f'<g transform="translate({x:.1f} {y:.1f}) scale({k})" {st}><circle cx="-2.500" cy="-54" r="8"></circle><path d="M-11 -46H6.500L16.500 -8C16 -3 12 0 1 .500C-10 0 -17.500 -3 -17.500 -7Z"></path><path d="M-15 -59.500C-15 -71 -9 -77.500 -2.500 -77.500S10.500 -71 10.500 -59.500Z"></path></g>')


def not_yet(w=244, h=380):
    """24 agents and 5 people who have not played yet: outlines."""
    st = 'fill="none" stroke="var(--f3)" stroke-width="3.500" stroke-linejoin="round"'
    a = "".join(_person(38 + c * 34, 84 + r * 54, .5, st) for r in range(4) for c in range(6))
    b = "".join(_person(36 + c * 43, 372, .8, st.replace("3.500", "2.500")) for c in range(5))
    return f'<svg class="lp-a" style="left:0;top:0" width="{w}" height="{h}" role="img" aria-label="24 runs by agents, then 5 people. None has played yet">{a}{b}</svg>'


def request31(**kw):
    lp = _lp()
    use(LANTERN)
    w, h = 245, 452
    arcs = "".join(f'<circle cx="148" cy="226" r="{r}" fill="none" stroke="white" stroke-width="2.500" stroke-opacity="{o}"></circle>' for r, o in ((78, ".75"), (104, ".5"), (132, ".3")))
    sound = (looked() + lp.close(w, h, ppm=190, at=(.33, 1.42)) + f'<svg class="lp-a" style="left:0;top:0" width="{w}" height="{h}" aria-hidden="true">{arcs}</svg>'
             f'<span class="lp-a" style="left:0;right:0;bottom:0;height:72px;background:var(--is);display:flex;align-items:center;padding-left:56px">{wave(176, 44, 1)}</span><button class="wk-go" style="left:10px;bottom:18px" aria-label="Hear the bell" title="Hear the bell at the second post">{ic("play", 16)}</button>')
    post = lp.cut(w, h, 512, 390, 2.05)
    ring = unseen(618, 246) + tide_bar(w, 26, "none")
    hint = view("narrows", w, h, 640, 380, .8, inner=hint_(bottom=22))
    dot = '<span style="margin-right:8px;display:flex">' + lp.WAITS + "</span>"
    five = (tcard(sound, "The sound", "SoundBell", HEARD, "", unheard("Not heard yet"))
            + tcard(post, "The post", "ArtTask", "It waits for you", who_("LV", "AR", live=False), dot, cls="you")
            + tcard(ring, "The ring, in time?", "Landing", "It has to come 10 s before the water. Tester 1 plays it", who_("T1").replace("wk-fs", "wk-fs\" style=\"bottom:44px"), lp.marks_(("", "pass", "41 tests and 3 play tests passed", 44), ("", "none", NORUN, " ")))
            + tcard(hint, "The hint, only once", "GameTry", "The Designer is at it. Try it as it is now", who_("D").replace("wk-fs", "wk-fs\" style=\"bottom:64px"))
            + tcard(not_yet(w, h), "Then all play it again", "GamePlaytests", "24 runs by agents, then 5 people. It has to beat 15 of 24 and 3 of 5", "", cls="nx"))
    lock = ic("lock", 14, "color:var(--f2)")
    tt = lambda p, words, href, tip, more="": f'<a class="wk-tt" href="{href}.dc.html" title="{tip}"><span class="p">{p}</span><span class="n">{more}{words}</span></a>'
    touches = (tt(view("narrows", w, 92, 560, 400, .5) + lp.bell(23.5, 486 * .5 + w / 2 - 280, 454 * .5 + 46 - 200), "The Narrows", "World", "The bell stands on the second post")
               + tt(wave(200, 48, 7), "The music, a little lower", "Sound", "It drops a little under the bell")
               + tt(view("narrows", w, 92, 600, 560, .21, inner=f'<span class="wk-hi" style="bottom:8px;font-size:11px;line-height:14px;padding:3px 8px">Water is coming</span>'), "The screen, once", "DesignHud", "Three words for 3 s, the first time only")
               + tt(f'<svg width="{w}" height="92" aria-hidden="true"><rect width="103" height="92" fill="var(--g-sand)"></rect><rect x="103" width="{w - 103}" height="92" fill="var(--g-sea)"></rect></svg>', "The tide", "GameTimeline", "The sand stays dry for 38 s, as before", lock)
               + tt(view("playtest", w, 92, 600, 400, .3), "The way across", "WorldGreybox", "Crossing takes 31 s, as before", lock))
    head = (f'<div class="row" style="height:32px;gap:12px"><span class="row" style="gap:10px">{av("You")}<b style="font-size:15px;font-weight:600">Add the bell. Keep the tension.</b></span>'
            f'<span class="pp" title="$3.90 so far, about $3 to come" role="img" aria-label="1 of 5 tasks done"><i class="p"></i><i class="r"></i><i class="r"></i><i class="r"></i><i></i></span><span class="grow"></span>{ib("list", "The three choices you had", href="GameDecision.dc.html")}{ib("compare", "The Narrows with and without the bell", href="GameCompare.dc.html")}{ib("undo", "Take the bell out again, all of it")}</div>')
    main = (head + f'<div class="wk-5" style="grid-auto-rows:{h + 36}px;margin-top:12px">{five}</div>'
            f'<div style="margin-top:14px;display:flex;flex-direction:column;gap:8px"><div class="wk-5"><h2 class="wk-hd" style="grid-column:span 3">It also changes</h2><h2 class="wk-hd" style="grid-column:span 2">It leaves alone</h2></div><div class="wk-5">{touches}</div></div>')
    d = lp.deck(lp.main_btn("Play", "play", "Game.dc.html", tip="Play it as it is so far"), lp.voice("L", "Only the post waits for you. Hear the bell when you like.", tail=ib("target", "Look at the post", href="ArtTask.dc.html")), lp.say("Change what you asked for"))
    return page(main, d, **kw)


# ---------------------------------------------------------------- ArtTask
def art(**kw):
    lp = _lp()
    use(LANTERN)
    big = "".join(lp.bell(262, 460, 712, lp.OLD, cls=f"y y{i}" , label="The bell post, turned by hand" if i == 3 else "", inner=lp.model(yaw=y, pitch=12)) for i, y in ((1, -130), (2, -72), (3, -24), (4, 28), (5, 84)))
    ground = ('<svg class="lp-a" style="left:0;top:560px" width="1040" height="174" aria-hidden="true"><defs><radialGradient id="wkgr"><stop offset="0" stop-color="black" stop-opacity=".34"></stop><stop offset="1" stop-color="black" stop-opacity="0"></stop></radialGradient></defs>'
              '<ellipse cx="500" cy="148" rx="190" ry="26" fill="url(#wkgr)"></ellipse><ellipse cx="812" cy="138" rx="110" ry="18" fill="url(#wkgr)"></ellipse></svg>')
    k = 1.7 * 262 / 77.5 / lp.Z
    man = lp.keeper(806 / lp.Z, (700 + lp.OY) / lp.Z, k, .3, style="opacity:.5;--kl:rgb(255,236,160)")
    turn = '<div class="wk-tn" role="img" aria-label="Move across the post to turn it" title="Move across it to turn it">' + "".join(f'<i class="z{i}"></i>' for i in range(1, 6)) + "</div>"
    eye = f'<span class="lp-ey" title="The 3D artist took this picture and looked at it">{ic("eye", 13)}</span>'
    st = lambda p, words, tip, now=False: f'<button class="lp-sr{" now" if now else ""}" title="{tip}"><span class="p">{p}{eye}</span><span class="c">{words}</span></button>'
    turned = lambda yaw, z=36: f'<span style="position:relative;display:block;width:104px;height:92px;background:linear-gradient(color-mix(in srgb,var(--g-sand) 70%,var(--g-rock)),color-mix(in srgb,var(--g-fog) 45%,var(--g-rock)))">{lp.bell(z, 50, 87, lp.OLD, inner=lp.model(yaw=yaw, pitch=14))}</span>'
    steps = ('<div class="lp-a" style="left:20px;top:92px;width:110px;display:flex;flex-direction:column;gap:12px">' + st(turned(66), "In the way", "Revision 1. The arm reached over the path, so the Level designer sent it back") + st(turned(-24), "Turned", "Revision 2. The arm points along the bar, and it is lighter: 620 triangles, not 710", True) + "</div>")
    top = (f'<div class="lp-pl" style="left:20px;top:16px;height:48px;padding:0 16px 0 14px;gap:12px;font-size:15px;font-weight:600">Bell post{state("Finished", words=False)}{lp.WAITS}</div>')
    ck = lp.marks_(("cube", "pass", "Four on the model: 620 of 1,500 triangles, one 512 px texture, 2 materials, collision 0.3 m wide. Passed", 4), ("walk", "pass", "1.2 m stay clear beside the post. Passed", 1), ("", "none", "It has not been played on Windows. That is not counted as passed", "Did not run on Windows"))
    checks_ = f'<div class="lp-pl" style="left:20px;bottom:20px;height:36px;padding:0 14px">{ck}</div>'
    win = lambda p, words, href, tip, h: f'<a class="wk-w" href="{href}.dc.html" title="{tip}"><span class="p" style="height:{h}px">{p}</span><span class="c">{words}</span></a>'
    clear = ('<svg class="lp-a" style="left:0;top:0" width="266" height="232" viewBox="0 -21 266 232" aria-hidden="true"><path d="M118 116L88 26" stroke="white" stroke-width="6"></path><path d="M118 116L88 26M110 119L126 113M80 29L96 23" stroke="var(--ac)" stroke-width="3" fill="none"></path></svg>')
    side = ('<div class="lp-a" style="right:20px;top:16px;width:272px;display:flex;flex-direction:column;gap:14px">'
            + win(lp.cut(266, 296, 555, 385, 1.45), "As you see it", "GamePointed", "The Narrows, second post, at dusk. Open the game there", 296)
            + win(view("playtest", 266, 232, 530, 415, 1.12) + clear, "Room to walk past", "World", "From above: 1.2 m of sand stay clear beside the post", 232) + "</div>")
    links = f'<span class="lp-pl" style="right:312px;top:16px;height:48px;padding:0 6px;gap:2px">{ib("sun", "By day, at dusk, at night")}{ib("grid", "Show the triangles")}{ib("speaker", "Hear the bell", href="SoundBell.dc.html")}{ib("flag", "Your words it came from: Add the bell. Keep the tension.", href="Request.dc.html")}</span>'
    d = lp.deck(btn("See It in the Game", "p", href="GamePointed.dc.html", icon="pad", key="↵"), btn("Keep It", "sc"), lp.voice("AR", "The same wood as the other posts. Only the bell is new."), lp.say("Say what to change", 300),
                btn("Take the Controls", "sc", href="GameHands.dc.html", icon="mouse").replace("<a ", '<a title="Opens the post in Blender. The 3D artist waits until you give it back" ', 1))
    return page(ground + man + big + turn + top + steps + checks_ + links + side + lp.keeper_defs(), d, cls="lp-sg wk-sg", **kw)


# ---------------------------------------------------------------- Team
def team(**kw):
    lp = _lp()
    use(LANTERN)
    im = lambda key, cx, cy, z: view(key, 168, 60, cx, cy, z)
    quick, light, deep = ("Quick", "Opus 5.6 at low effort. Its makers advise to start at medium and test. Change it"), ("Light", "Sonnet 5.6, a smaller model. Change it"), ("Thorough", "Opus 5.6 at high effort. Change it")

    def c(icon, words, tip="", gap="", gtip="", extra=""):
        """One cell. gap: what it cannot do, said as plainly as what it can."""
        a = f'<span title="{tip}">{ic(icon, 15)}{words}{extra}</span>' if words else ""
        g = f'<span class="gp" title="{gtip}"><i>{ic("minus", 9)}</i>{gap}</span>' if gap else ""
        return f'<div class="wk-k">{a}{g}</div>'

    def r(k, name, model_, picture, doing, href, cells, live=True):
        f = (lp.face(k) if live else f'<span class="q">{av(k)}</span>') if k else ""
        m = f'<button class="wk-md" title="{model_[1]}">{model_[0]}{ic("chev", 11)}</button>' if model_ else ""
        return f'<div class="wk-g"><div class="me"><a class="p" href="{href}.dc.html" title="{doing}" aria-label="{doing}"><span class="i">{picture}</span>{f}</a><div><b>{name}</b>{m}</div></div>{"".join(cells)}</div>'

    def held(file, waits=""):
        tip = f"{file} is with you in Blender since 10:00. The 3D artist waits for it" if waits else f"Holds {file}. Nobody else can change it now"
        return f'<span class="wk-lk{" wt" if waits else ""}" style="margin-left:2px" title="{tip}" role="img" aria-label="{tip}">{ic("lock", 13)}</span>'
    hintp = '<span class="lp-a" style="inset:0;background:color-mix(in srgb,var(--g-deep) 38%,black);color:white;display:flex;align-items:center;justify-content:center">' + ic("bell", 20) + "</span>"
    code_ = '<svg width="120" height="54" aria-hidden="true">' + "".join(f'<rect x="{x}" y="{y}" width="{w}" height="4" rx="2" fill="var({c_})"></rect>' for x, y, w, c_ in ((12, 10, 30, "--ac"), (46, 10, 22, "--f3"), (18, 19, 44, "--f3"), (18, 28, 20, "--ok"), (42, 28, 34, "--f3"), (12, 37, 26, "--f3"))) + "</svg>"
    pips_ = '<span class="pp"><i class="p"></i><i class="r"></i><i class="r"></i><i class="r"></i><i></i></span>'
    rows_ = (
        r("", "Everyone", None, lp.cut(168, 60, 530, 392, .52), "The Narrows, as they all see it", "Game", [
            c("eye", "The running game", "The current frame, and a camera they can move", "Cannot hear", "Their runs are silent. You can hear it"),
            c("pad", "Plays, out of sight", "Runs the game and presses its buttons"), c("book", "Your goal and rules", "The goal, the task, the design book, and lessons from earlier tasks"),
            c("compare", "Old against new", "The same play again, and the pictures compared", "Not how it feels", "Feel stays with you")])
        + r("L", "Lead", deep, pips_, "Keeps the five tasks of your bell together", "Request", [c("board", "All the work", "Every task and who has it"), c("users", "Hands it out", "Splits what you say, and gives each part to one of them"), c("check", "What you decided", "Every choice you made"), c("gauge", "The money", "Stays under $120 this week")], False)
        + r("GD", "Game designer", quick, im("gull", 600, 350, .2), "Asked how the Keeper gets up Gull Steps", "WorldGreybox", [c("film", "The play tests", "Where runs end"), c("sliders", "Tunes the numbers", "With Optuna"), c("flag", "The three pillars", "And the one rule: the tide does not wait"), c("target", "The one rule", "Every idea is held against it")], False)
        + r("LV", "Level designer", quick, im("gull", 690, 330, .34), "The finished look of Gull Steps, third of four", "WorldAgent", [c("map", "The level, from above", "A free camera over the level"), c("hammer", "Godot", "Works in the Godot editor", extra=held("narrows.tscn")), c("clock", "The tide", "38 s of dry sand, 31 s to cross"), c("walk", "The walk", "Walks every path")])
        + r("AR", "3D artist", quick, im("night", 659, 165, .42), "One warm lamp inside the lighthouse", "AssetLamp", [c("cube", "Its own model", "Takes a picture of the model and looks at it"), c("cube", "Blender", "Models, run by script", extra=held("boat.blend", "you")), c("sun", "The look", "The look book: lamp light, 3 materials at most"), c("gauge", "Its weight", "Triangles, textures, collision")])
        + r("SO", "Sound designer", quick, wave(132, 38, 3), "Steps on wet sand, four in turn", "Sound", [c("waveform", "Sound, as a picture", "Waveform and loudness", "Cannot hear it", "Only you can say if it sounds right"), c("waveform", "AudioMass", "Cuts and cleans sound", extra=held("dusk_walk.mid")), c("speaker", "How loud the sea is", "The bell is 9 dB over it"), c("speaker", "Loud enough", "Measured where the player stands")])
        + r("D", "Designer", quick, hintp, "The hint the first time the bell rings", "DesignHud", [c("monitor", "The screen", "The interface over the running game"), c("brush", "SVG-Edit", "Shapes and signs", "No Krita yet", "Krita is not installed, so it cannot paint"), c("sun", "The look", "The look book, and few words on the screen"), c("expand", "Large text", "At 150%")])
        + r("B1", "Builder 1", quick, code_, "Waits for the ring to land, then saves between islands", "Landing", [c("code", "The code", "All of it"), c("code", "C#", "The game’s own scripts"), c("clock", "The tide clock", "TideBell.cs follows it"), c("check", "41 tests", "All passed")], False)
        + r("T1", "Tester 1", light, im("playtest", 560, 400, .28), "Does it ring before the water?", "Landing", [c("diff", "Every change", ""), c("pad", "Only plays", "May test everything and change nothing"), c("list", "The checks", "What each task has to prove"), f'<div class="wk-k">{lp.marks_(("pad", "pass", "3 play tests passed", 3), ("", "none", NORUN, "1 did not run"))}</div>']))
    head = '<div class="wk-g h"><span></span>' + "".join(f"<span>{t}</span>" for t in ("Sees", "Does", "Knows", "Checks")) + "</div>"
    o = lambda k, name, tip: f'<span class="o" title="{tip}">{av(k)}{name}{ib("plus", "Bring in the " + name, size=24)}</span>'
    off = ('<div class="wk-of"><span class="o on" title="How the Keeper moves">' + av("AN") + 'Animator</span><span>Gull Steps needs a step up. About $4.</span>' + btn("Bring In", "p") + '<span class="grow"></span>'
           + o("WR", "Writer", "The story and what is said. About $3") + o("CO", "Composer", "New music, in layers. About $5") + o("RE", "Release engineer", "Builds that others can install. About $2") + "</div>")
    d = lp.deck(lp.main_btn("Play", "play", "Game.dc.html", kind="sc"), lp.voice("AR", "You have the boat. I wait.", tail=ib("undo", "Give the boat back") + ib("cube", "Open the boat", href="AssetBoat.dc.html")), lp.say())
    return page(f'<div style="margin-top:-8px">{head}{rows_}{off}</div>', d, **kw)


# ---------------------------------------------------------------- Landing
def landing(**kw):
    lp = _lp()
    use(LANTERN)
    w, h = 413, 436
    ox, oy = 496, 246

    def scene(under="", over="", brass=None):
        """The same place three times, so that only what differs is seen."""
        return f'<div class="lp-a" style="left:{-ox}px;top:{-oy}px;width:{lp.W}px;height:{lp.H}px">{lp.game_pic(lp.W, 0, brass or lp.OLD, under=under, alt="")}{over}</div>'
    corner = lambda x, y, a, b_: f"M{x} {y + 22 * b_}V{y}H{x + 22 * a}"
    x0, y0, x1, y1 = 56, 60, w - 56, h - 80
    vf = (f'<svg class="wk-vf" style="left:0;top:0" width="{w}" height="{h}" aria-hidden="true"><path d="{corner(x0, y0, 1, 1)}{corner(x1, y0, -1, 1)}{corner(x0, y1, 1, -1)}{corner(x1, y1, -1, -1)}" fill="none" stroke="white" stroke-width="4"></path></svg>')
    plate = lambda *p: f'<span class="lp-pl" style="left:50%;bottom:16px;transform:translateX(-50%);height:36px;padding:0 12px;gap:10px" aria-hidden="true">{"".join(p)}</span>'
    one = scene() + vf + plate(ic("laptop", 18), ic("camera", 18))
    two = unseen(ox, oy) + plate(ic("off", 18))
    three = f'<span class="lp-a" style="inset:0;filter:grayscale(.85) brightness(.92)">{scene(under=lp.gone())}</span>' + plate(ic("undo", 18), lp.face("B1"))

    def way(picture, title, line, button, pick=False):
        return f'<section class="wk-l{" pick" if pick else ""}" aria-label="{title}"><div class="p" style="height:{h}px">{picture}</div><div class="in"><h3>{title}</h3><span>{line}</span>{button}</div></section>'
    tip = lambda b, t: b.replace("<button ", f'<button title="{t}" ', 1)
    ways = (way(one, "Let this Mac look", "It plays one tide. About 2 min, and you can go on.", tip(btn("Run It on This Mac", "p", key="↵"), "If it passes, it lands. If it fails, it goes back to Builder 1"), True)
            + way(two, "Take it unseen", "The bell may ring too late. Nobody has looked.", tip(btn("Land It as Not Checked", "sc"), "The record says: landed by you, one check did not run. The check stays open until it runs"))
            + way(three, "Send it back", "Builder 1 finds a check that needs no picture. About $0.40.", tip(btn("Send Back", "sc"), "It does not land. All its checks run again next time")))
    ck = lp.marks_(("code", "pass", "41 tests of the whole game passed", 41), ("pad", "pass", "3 play tests passed: dry for 38 s as before, one ring each tide, no ring under water", 3), ("", "none", NORUN, "Rings before the water: did not run"))
    head = (f'<div class="row" style="height:32px;gap:16px"><h2 style="font-size:15px;line-height:20px;font-weight:600">The bell’s ring wants to go into the game</h2>{ck}<span class="grow"></span>{ib("diff", "What changed: 3 files")}{ib("flag", "Your words it came from: Add the bell. Keep the tension.", href="Request.dc.html")}</div>')
    d = lp.deck(lp.main_btn("Play", "play", "Game.dc.html", kind="sc", tip="Play the game without the ring"), lp.voice("T1", "The build machine has no screen, so I saw nothing. This Mac has one."), lp.say("Ask Tester 1"))
    return page(head + tide_line(1272) + f'<div class="wk-3" style="margin-top:16px">{ways}</div>', d, **kw)


def tide_line(w=1272, h=54):
    """One tide of 90 s: how long the sand is dry, how long a crossing takes, and where the bell should ring. The bell is dashed: nobody has seen it."""
    x = lambda t: t * w / 90
    y = 40
    t_ = lambda a, b, s_, c="var(--fg)", an="start", wt=600: f'<text x="{a:.1f}" y="{b}" text-anchor="{an}" fill="{c}" font-weight="{wt}">{s_}</text>'
    waves = "".join(f'<path d="M{x(41) + i * 58:.0f} {y + 16 + (i % 3) * 12}q8 -5 16 0t16 0" fill="none" stroke="white" stroke-opacity=".45" stroke-width="1.500" stroke-linecap="round"></path>' for i in range(3, 12))
    keeper_ = _person(x(31), y + h - 8, .5, 'fill="var(--g-light)" stroke="black" stroke-opacity=".5" stroke-width="2"')
    out = (f'<clipPath id="wktl"><rect y="{y}" width="{w}" height="{h}" rx="8"></rect></clipPath><g clip-path="url(#wktl)"><rect y="{y}" width="{x(38):.1f}" height="{h}" fill="var(--g-sand)"></rect><rect x="{x(38):.1f}" y="{y}" width="{x(52):.1f}" height="{h}" fill="var(--g-sea)"></rect>{waves}</g>'
           f'<path d="M10 {y + h - 8}H{x(31) - 14:.1f}" stroke="black" stroke-opacity=".45" stroke-width="2" stroke-dasharray="1 7" stroke-linecap="round"></path>{keeper_}'
           + t_(14, y + 24, "Dry sand", "black") + t_(x(38) + 16, y + 32, "Water", "white")
           + f'<path d="M{x(28):.1f} 32V{y + h}" stroke="var(--fg)" stroke-width="2" stroke-dasharray="4 3"></path><circle cx="{x(28):.1f}" cy="18" r="15" fill="var(--is)" stroke="var(--fg)" stroke-width="2" stroke-dasharray="4 3"></circle>'
             f'<g transform="translate({x(28) - 8:.1f} 10)" fill="none" stroke="var(--fg)" stroke-width="1.400" stroke-linecap="round" stroke-linejoin="round"><path d="{kit_icon("bell")}"></path></g>'
             f'<path d="M{x(28) + 22:.1f} 28H{x(38) - 1:.1f}M{x(28) + 27:.1f} 24l-5 4l5 4M{x(38) - 6:.1f} 24l5 4l-5 4" fill="none" stroke="var(--fg)" stroke-width="1.500"></path>' + t_((x(28) + 18 + x(38)) / 2, 18, "10 s", an="middle"))
    return f'<svg width="{w}" height="{y + h}" viewBox="0 0 {w} {y + h}" role="img" aria-label="One tide: the sand is dry for 38 s, a crossing takes 31 s, and the bell should ring at 28 s, 10 s before the water" style="display:block;margin-top:8px;font:600 13px Inter,system-ui">{out}</svg>'


class _Screens(list):
    """Drawn when it is read: s_loop may still be loading when this module is."""
    def __iter__(self):
        if not len(self):
            self.extend([S("Main", "Work: being made, waits for you, in the game", work(), "work"), S("Request", "One request: what each craft makes for it", request31(), "work"), S("ArtTask", "One task on its stage: the bell post", art(), "work"),
                         S("Team", "The team: sees, does, knows, checks", team(), "work"), S("Landing", "Landing, when a check did not run", landing(), "work")])
        return super().__iter__()


SCREENS = _Screens()
