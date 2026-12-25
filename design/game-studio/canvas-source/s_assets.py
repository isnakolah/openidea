"""Assets: everything the game is made of, as things he looks at and points at. The agents work the tools; he watches, says, and takes the controls when he wants to.

  Assets         the wall: every thing as its picture, how far it is, what waits. The table is a switch on the same page
  AssetBoat      a model's page: the boat, large. He points at a part of it (the oars) and says it
  AssetBlender   the same boat in Blender, his own hands on it
  AssetKeeper    a character's page: he moves, and each movement is a picture. One has no movement yet, and it says so
  AssetLamp      a stage: the 3D artist at the lamp. Where its window on the game leads
  Asset2D        the flame icon in Pixelorama, his own hands on it
  AssetLibrary   something new, found: he asks in his words, and tries each find in the place it is for
  AssetGenerate  something new, made: three rocks made from his words, and what it still takes to put one in the game

Parts others may use: the models (boat_parts, keeper_faces, lighthouse_faces, tree_faces, post_faces, stair_faces, rock_faces, parts_svg, fit, on_stage), wall_tile, part_card, plate, his (his words over a picture), swap (radio pictures that change the stage).
"""
import re

import s_loop as L
from kit import *
from s_work import shot

USES = ["s_loop", "s_work"]
# the loop's own styles come along, so that a page of this module still looks right when only this module's styles are loaded (s_states does that)
EXTRA_CSS = L.EXTRA_CSS + """
.at-body{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.at-two{flex:1;min-height:0;display:flex;overflow:hidden}
.at-hd{flex:none;display:flex;align-items:center;gap:10px;min-height:48px;padding:0 20px;white-space:nowrap}.at-hd>.ib:last-child{margin-right:-6px}
.at-hd .nm{font-size:15px;font-weight:600}
.at-side{flex:none;display:flex;flex-direction:column;min-height:0;border-left:1px solid var(--bd);overflow:hidden}
.at-sec{display:flex;flex-direction:column;gap:6px;padding:12px 16px;min-width:0}.at-sec+.at-sec{border-top:1px solid var(--bd)}.at-side>.at-sec{padding-right:20px}.at-lf>.at-sec{padding-left:20px}.at-side.lf>.at-sec{padding-left:20px;padding-right:16px}.at-sec>.row>.ib:last-child{margin-right:-5px}
.at-cut{position:relative;display:block;flex:none;overflow:hidden}.at-cut img{position:absolute;max-width:none;object-fit:fill}.at-cut svg{position:absolute;inset:0}
.at-pv{position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:32px;border-radius:4px;background:var(--el);box-shadow:inset 0 0 0 1px var(--bd);overflow:hidden;color:var(--f2);flex:none}
.at-pv.tx{box-shadow:none}.at-pv.dk{background:var(--g-deep);box-shadow:none}
.at-t{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;font-size:12px;line-height:16px}
.at-t th{height:26px;padding:0 8px;text-align:left;font-size:11px;font-weight:600;color:var(--f2);background:var(--el);border-top:1px solid var(--bd);border-bottom:1px solid var(--bd);white-space:nowrap}
.at-t td{height:39px;padding:0 8px;border-bottom:1px solid var(--bd);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.at-t th:first-child,.at-t td:first-child{padding-left:20px}.at-t td:last-child{padding-right:15px}.at-t tr:hover td{background:var(--el)}
.at-t tr.bad td{background:var(--bwn)}.at-t tr.on td{background:var(--sel)}
.at-n{display:flex;align-items:center;gap:10px;min-width:0}.at-n .c{min-width:0;display:flex;flex-direction:column}.at-n b{font-weight:600;font-size:13px}.at-n a:hover{text-decoration:underline}
.at-n .f{font:400 11px/14px "JetBrains Mono",ui-monospace,Menlo,monospace;color:var(--f2);overflow:hidden;text-overflow:ellipsis}
.at-st{display:inline-flex;align-items:center;gap:6px}.at-st .q{display:inline-flex;gap:2px}.at-st .q i{width:5px;height:9px;border-radius:1px;box-shadow:inset 0 0 0 1px var(--f3)}.at-st .q i.f{background:var(--f2);box-shadow:none}.at-st.ac .q i{background:var(--ok);box-shadow:none}
.at-rv{display:inline-flex;align-items:center;gap:5px}
.at-tl{width:34px;flex:none;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0;background:var(--el);border-right:1px solid var(--bd)}
.at-mn{height:28px;flex:none;display:flex;align-items:center;gap:14px;padding:0 10px;font-size:12px;color:var(--f2);background:var(--el);border-bottom:1px solid var(--bd);white-space:nowrap}.at-mn b{color:var(--fg);font-weight:600}
.at-ps{flex:none;display:flex;flex-direction:column;background:var(--is);border-left:1px solid var(--bd);font-size:12px;line-height:17px;min-height:0;overflow:hidden}
.at-ph{height:26px;flex:none;display:flex;align-items:center;gap:6px;padding:0 10px;font-size:11px;font-weight:600;color:var(--f2);background:var(--el);border-bottom:1px solid var(--bd)}
.at-ol{display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;white-space:nowrap}.at-ol.on{background:var(--sel)}.at-ol .r{margin-left:auto;display:flex;color:var(--f2)}.at-ol.off{color:var(--f3)}
.at-pr{display:grid;grid-template-columns:74px 1fr 1fr 1fr;gap:4px;align-items:center;padding:0 10px;font-size:11px;line-height:16px;color:var(--f2)}.at-pr i{font-style:normal;height:20px;border-radius:3px;background:var(--fr);color:var(--fg);display:flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}
.at-tm{flex:none;background:var(--is);border-top:1px solid var(--bd);font-size:11px;color:var(--f2)}
.at-chk{background:repeating-conic-gradient(var(--ce) 0 25%,var(--el) 0 50%) 0 0/32px 32px}
.at-sw{width:26px;height:26px;border-radius:3px;box-shadow:inset 0 0 0 1px #00000026;flex:none}.at-sw.on{box-shadow:0 0 0 2px var(--is),0 0 0 4px var(--ac)}
.at-kd{display:flex;flex-wrap:wrap;gap:6.500px}.at-kd>*{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);font-size:12px;color:var(--f2)}.at-kd>.on{background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);color:var(--fg)}.at-t.l td{height:36px}.at-st.ac .q i{background:var(--ok);box-shadow:none}.at-px{display:block;flex:none}
/* models */
.at-m{display:block;overflow:visible;flex:none}.at-sh{fill:rgb(28,24,44);opacity:.34;filter:blur(7px)}
.at-p{transition:filter .1s}button.at-pb{position:absolute;display:block}
.at-sg{position:relative;flex:1;min-height:0;overflow:hidden;background:radial-gradient(620px 460px at 46% 40%,color-mix(in srgb,var(--g-light) 42%,transparent),transparent 72%),linear-gradient(color-mix(in srgb,var(--g-sand) 74%,var(--g-rock)),color-mix(in srgb,var(--g-fog) 50%,var(--g-rock)) 54%,color-mix(in srgb,var(--g-deep) 66%,var(--g-rock)))}
.at-sg.nt{background:radial-gradient(560px 460px at 42% 44%,color-mix(in srgb,var(--g-light) 34%,transparent),transparent 74%),linear-gradient(color-mix(in srgb,var(--g-deep) 78%,black),color-mix(in srgb,var(--g-deep) 72%,var(--g-sea)) 60%,color-mix(in srgb,var(--g-deep) 60%,black))}
.at-g0{background:linear-gradient(color-mix(in srgb,var(--g-sand) 72%,var(--g-rock)),color-mix(in srgb,var(--g-fog) 48%,var(--g-rock)))}.at-g1{background:linear-gradient(color-mix(in srgb,var(--g-deep) 80%,black),color-mix(in srgb,var(--g-deep) 70%,var(--g-sea)))}
.at-sg .lp-sr>.p.at-g1,.at-g1{background:linear-gradient(color-mix(in srgb,var(--g-deep) 80%,black),color-mix(in srgb,var(--g-deep) 70%,var(--g-sea)))}.at-sg .lp-sr .c,.at-w .c{display:flex;align-items:center;gap:6px;white-space:nowrap}.at-w .c>b{font-weight:600}
/* the wall */
.at-wall{flex:1;min-height:0;overflow:hidden;padding:12px 20px 0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));grid-auto-rows:153px;gap:12px;background:var(--is)}
.at-w{position:relative;display:flex;flex-direction:column;min-width:0;border-radius:9px;overflow:hidden;color:var(--fg);background:var(--is);box-shadow:0 0 0 1px var(--bd);font-size:13px;line-height:18px;text-align:left}.at-w:hover{color:var(--fg);box-shadow:0 0 0 2px var(--ac)}
.at-w>.p{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden}.at-w>.p.w{background:var(--el);color:var(--f2)}.at-w>.c{height:32px;flex:none;padding:0 10px}.at-w>.c .stm{margin-left:auto}
.at-w .lp-f{position:absolute;right:8px;top:8px}.sctt>.at-vw:last-child{margin-right:-5px}.at-w .at-tg{color:var(--fg);position:absolute;left:8px;top:8px;display:flex;align-items:center;gap:6px;height:24px;padding:0 8px 0 6px;border-radius:6px;background:var(--is);font-size:12px;box-shadow:0 1px 4px rgba(0,0,0,.25)}
.at-w .pl{position:absolute;right:8px;bottom:8px;width:28px;height:28px;border-radius:50%;background:var(--is);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.25);color:var(--fg)}
.at-tb{display:none;flex:1;min-height:0;overflow:hidden;background:var(--is)}.at-vw{position:relative;display:inline-flex}.at-vw input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.at-vw:has(:checked) .ib{background:var(--tb);color:var(--lk)}.at-vw:has(:focus-visible){outline:2px solid var(--ac);outline-offset:1px;border-radius:6px}
.isl:has(#attb:checked) .at-tb{display:block}.isl:has(#attb:checked) .at-wall{display:none}
.app.small .at-wall{grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:132px}.app.small .at-xs{display:none!important}
/* choosing among pictures: one of them is on the stage */
.at-ch{position:relative;cursor:pointer}.at-ch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.at-ch:has(:checked){box-shadow:0 0 0 3px var(--ac),0 1px 6px rgba(0,0,0,.35)}.at-ch:has(:focus-visible){outline:2px solid white;outline-offset:4px}
.at-o{display:none}""" + "".join(f".lp-b:has(#at{g}{i}:checked) .at-o.{g}{i}{{display:block}}" for g in "krm" for i in range(1, 7)) + """
.at-no{outline:2px dashed color-mix(in srgb,var(--f3) 80%,transparent);outline-offset:-5px;border-radius:9px}
.at-tk{position:absolute;display:flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 8px;border-radius:7px;background:var(--is);color:var(--fg);font-size:13px;font-weight:600;white-space:nowrap;box-shadow:0 1px 5px rgba(0,0,0,.25)}a.at-tk:hover{color:var(--fg);background:var(--el)}
@media (prefers-reduced-motion:no-preference){
.at-mvw{animation:atw .5s ease-in-out infinite alternate}@keyframes atw{from{transform:rotate(-1.800deg) translateY(0)}to{transform:rotate(1.800deg) translateY(-4px)}}
.at-mvi{animation:ati 1.800s ease-in-out infinite alternate}@keyframes ati{from{transform:scaleY(1)}to{transform:scaleY(1.012)}}
.at-mvr{animation:atr 1.300s ease-in-out infinite alternate}@keyframes atr{from{transform:rotate(-2deg) translateX(-6px)}to{transform:rotate(1.500deg) translateX(8px)}}
.at-gr{animation:atg 1s linear infinite}@keyframes atg{to{transform:translateX(-120px)}}}
.at-spn{position:relative;display:inline-flex;width:20px;height:20px;border-radius:50%;border:3px solid var(--ce);border-top-color:var(--ac);border-right-color:var(--ac);flex:none}
"""

# ---------------------------------------------------------------- a real thing cut out of a real picture of the game
_SZ = {"home": (1200, 675), "narrows": (1200, 675), "deeplit": (800, 500), "gull": (1200, 675), "grey": (1200, 675), "playtest": (1200, 700)}


def _arc(cx, cy, rx, ry, a0, a1, n=14):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


_LANT = [(379, 243.6), (402.4, 241.4), (409.6, 249.8), (409.6, 280.6), (386, 283.8), (379, 274.4)]
SHAPE = {  # name: (picture, alt, outlines in the picture's own pixels)
    "boat": ("home", "The rowing boat", [[(311.2, 578), (312, 575), (314.8, 573), (319.2, 570.5), (329.5, 566.3), (344.4, 561.5), (359, 557.8), (374, 554.8), (389, 552.7), (404, 551.4), (422, 551.1), (441, 551.8), (456, 553.7), (471, 557.4),
                                          (483, 561.8), (491.5, 566.5), (494, 569), (494.6, 581), (495.2, 590), (494.6, 597), (481.5, 602), (463.6, 607.6), (448.7, 611.7), (429.3, 616), (415.8, 618), (401, 619.2), (383, 619.6), (365, 618.7),
                                          (348.7, 616.5), (333.7, 612.8), (322, 608.8), (314.6, 605.6), (313.3, 596), (311.7, 583)]]),
    "keeper": ("deeplit", "The Keeper: yellow coat and hat, the lantern in one hand", [
        [(323.4, 204)] + [(365, 204)] + _arc(344.2, 211, 20.9, 21.1, 0, 180, 24),
        _arc(343.8, 203.5, 25.2, 29.4, 180, 360, 28) + _arc(343.8, 203.5, 25.2, 5.6, 0, 180, 20),
        _arc(345.3, 233, 16.3, 4.2, 180, 360, 8) + [(379, 316)] + _arc(348.3, 316, 30.7, 7, 0, 180, 12) + [(317.6, 316)],
        _LANT]),
    "lighthouse": ("narrows", "The lighthouse", [[(807.1, 35.5), (828.5, 59.5), (819.6, 61.5), (819.6, 80.5), (831.4, 81.8), (831, 88.8), (820.4, 91.5), (820.4, 127), (818.6, 195), (817, 235.5), (800, 237.4), (779, 237), (762.6, 233.8),
                                                  (767.6, 198), (773, 166), (778.2, 132), (783.2, 92.6), (774.6, 89.2), (774.6, 82), (788.3, 80.5), (788.6, 62.4), (781.4, 61)]]),
    "tree": ("gull", "A pine tree", [[(624, 199.5), (636, 230), (646, 258), (641, 260.3), (640, 262), (651.2, 285), (646, 288.6), (627, 291.6), (626.6, 300.5), (618.6, 300.5), (618, 291.6), (604, 290), (594, 285.5), (606.5, 262), (606, 260.3), (600, 258), (610, 231)]]),
    "rock": ("home", "A sea rock", [[(721.6, 478.5), (724.4, 472.4), (731, 469.3), (740.5, 468.4), (750.5, 467.6), (760.5, 467.6), (767, 469.8), (774.3, 474), (783.3, 483), (789.6, 492), (790.6, 501), (789, 510), (783, 519.6), (772, 527.3), (758.8, 530),
                                     (751, 529.7), (743.5, 524.6), (734.4, 513), (726.1, 500.7), (722.4, 491)]]),
    "post": ("deeplit", "A post of the sandbar", [_arc(201.3, 323, 20.2, 19.1, 118, 402, 24) + [(222, 377.5), (217.5, 382.5), (209.5, 385), (201.3, 383.3)]]),
    "house": ("home", "The keeper's house", [[(377.4, 263.4), (476.5, 263), (484, 286), (474.6, 298), (465, 298.500), (465, 342), (383, 343.5), (380.5, 299), (368.6, 299)]]),
    "lantern": ("deeplit", "The lantern", [_LANT]),
}


def _smooth(q, m=5):
    """Rounds an outline through its points; a turn of more than 40 degrees stays a corner."""
    n, out = len(q), []
    tan = []
    for i in range(n):
        a, b, c = q[i - 1], q[i], q[(i + 1) % n]
        t = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0])
        t = abs((t + math.pi) % (2 * math.pi) - math.pi)
        tan.append((0, 0) if t > .7 else ((c[0] - a[0]) / 2, (c[1] - a[1]) / 2))
    for i in range(n):
        (x0, y0), (x1, y1), (u0, v0), (u1, v1) = q[i], q[(i + 1) % n], tan[i], tan[(i + 1) % n]
        d = math.hypot(x1 - x0, y1 - y0)
        f0, f1 = min(1, d / (math.hypot(u0, v0) or 1)), min(1, d / (math.hypot(u1, v1) or 1))
        for j in range(m):
            t = j / m
            a, b, c, e = 2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, 3 * t * t - 2 * t ** 3, t ** 3 - t * t
            out.append((a * x0 + b * u0 * f0 + c * x1 + e * u1 * f1, a * y0 + b * v0 * f0 + c * y1 + e * v1 * f1))
    return out


def cut(name, w, h, pad=.08, filt="", over="", shadow=False, outline=""):
    """A thing of the game on its own, cut from a real picture: w by h pixels. over: SVG in the picture's pixels, drawn on top."""
    key, alt, polys = SHAPE[name]
    iw, ih = _SZ[key]
    if name in ("boat", "rock"):
        polys = [_smooth(q) for q in polys]
    xs, ys = [p[0] for q in polys for p in q], [p[1] for q in polys for p in q]
    bw, bh = max(xs) - min(xs), max(ys) - min(ys)
    k = min(w * (1 - 2 * pad) / bw, h * (1 - 2 * pad) / bh)
    ox, oy = w / 2 - k * (min(xs) + bw / 2), h / 2 - k * (min(ys) + bh / 2)

    def im(poly, a, fx=1.0, fy=1.0, ax=0.0, ay=0.0):
        """fx, fy stretch the picture about (ax, ay): the hem of the coat is under water in the picture."""
        c = ",".join(f"{(ax + (x - ax) / fx) / iw * 100:.2f}% {(ay + (y - ay) / fy) / ih * 100:.2f}%" for x, y in poly)
        return pic(key, a, style=f"left:{ox + k * (ax - ax * fx):.1f}px;top:{oy + k * (ay - ay * fy):.1f}px;width:{iw * k * fx:.1f}px;height:{ih * k * fy:.1f}px;clip-path:polygon({c})" + (f";filter:{filt}" if filt else ""))
    out = ""
    if shadow:
        out += (f'<svg width="{w}" height="{h}" aria-hidden="true" style="filter:blur({max(2, k * 1.6):.0f}px)"><ellipse cx="{w / 2 + k * bw * .02:.0f}" cy="{oy + k * (max(ys) - bh * .06):.0f}" rx="{k * bw * .5:.0f}" ry="{k * bh * (.16 if bw > bh else .05):.0f}" fill="black" fill-opacity=".5"></ellipse></svg>')
    for i, q in enumerate(polys):
        if name == "keeper" and i == 1:  # the hat, a little longer, so it covers the dark line under its brim
            out += im(q, "", 1.03, 1.12, 343.8, 174)
        elif name == "keeper" and i == 2:
            out += im(q, "", 1.36, 2.14, 339.6, 245.9)
        else:
            out += im(q, alt if i == 0 else "")
    if outline:
        d = "".join("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in q) + "Z" for q in polys)
        over = f'<path d="{d}" fill="none" stroke="{outline}" stroke-width="{2 / k:.2f}" stroke-linejoin="round"></path>' + over
    if over:
        out += f'<svg width="{w}" height="{h}" viewBox="{-ox / k:.2f} {-oy / k:.2f} {w / k:.2f} {h / k:.2f}" aria-hidden="true">{over}</svg>'
    return f'<span class="at-cut" style="width:{w}px;height:{h}px">{out}</span>'


def middle(inner, up=0):
    return f'<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding-bottom:{up}px">{inner}</div>'


# ---------------------------------------------------------------- small previews
PL = place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html")


def pv(inner, cls=""):
    return f'<span class="at-pv {cls}">{inner}</span>'


def pvc(name, filt="", bg=""):
    out = pv(cut(name, 44, 32, .07, filt))
    return out.replace("at-pv ", f"at-pv {bg} ", 1) if bg else out


def pvp(key, x, y, w, filt=""):
    """A texture or a picture: the w pixels from (x, y) of a real picture."""
    k = 44 / w
    f = f";filter:{filt}" if filt else ""
    return pv(pic(key, "", style=f"position:absolute;max-width:none;left:{-x * k:.1f}px;top:{-y * k:.1f}px;width:{_SZ[key][0] * k:.1f}px;height:{_SZ[key][1] * k:.1f}px{f}"), "tx")


def state(s):
    n = {"Stand-in": 1, "Rough": 2, "Finished": 3, "Accepted": 4}[s]
    q = "".join('<i class="f"></i>' if i < n else "<i></i>" for i in range(4))
    return f'<span class="at-st {"ac" if n == 4 else ""}"><span class="q" aria-hidden="true">{q}</span>{s}</span>'


def rev(n, older=None):
    """The revision, and the older one the game still has, if it is not this one."""
    if older is not None:
        return f'<span class="at-rv wn">{ic("warn", 14)}<span><b class="b">{n}</b> · the game still has revision {older}</span></span>'
    return f'<span class="at-rv">{ic("check", 14, "color:var(--ok)")}<span><b class="b">{n}</b><span class="m"> · in the game</span></span></span>'


def budget(pct, text):
    return f'<span class="at-bg">{meter(pct, "wn" if pct > 100 else "")}<span>{text}</span></span>'


# ---------------------------------------------------------------- the things of the game, as models: drawn, so they are sharp at any size, can be turned, and every part can be pointed at
# colour: what it is in the game's evening light. Twenty-two shades of each, as classes
_COL = dict(o=(222, 112, 44), b=(150, 88, 48), e=(92, 54, 38), i=(74, 72, 86), y=(247, 208, 30), h=(240, 186, 28), s=(244, 226, 194), l=(255, 250, 226), g=(158, 148, 164), m=(158, 176, 66), t=(140, 172, 88), r=(226, 92, 56), c=(244, 236, 226),
            d=(226, 196, 142), u=(178, 184, 194), n=(255, 226, 150), p=(255, 232, 168), a=(208, 166, 88))
_LV = 22


def _shade(c, k):
    """k 0 to 1: a cool dark, the colour itself at .72, a little sun at 1."""
    dark, sun = (46, 34, 58), (255, 244, 214)
    if k < .72:
        q = k / .72
        f = lambda v, d: d + (v - d) * (.30 + .70 * q)
        return tuple(round(f(v, d)) for v, d in zip(c, dark))
    q = (k - .72) / .28 * .34
    return tuple(round(v + (s - v) * q) for v, s in zip(c, sun))


EXTRA_CSS += ".at-m path{stroke-width:.7;stroke-linejoin:round}" + "".join(
    ".at-m .%s%d{fill:rgb(%d,%d,%d);stroke:rgb(%d,%d,%d)}" % ((k, i) + _shade(c, i / (_LV - 1)) * 2) for k, c in _COL.items() for i in range(_LV)) + "\n"


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _unit(v):
    k = math.sqrt(sum(x * x for x in v)) or 1
    return tuple(x / k for x in v)


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


_SUN = _unit((-.55, .62, .60))


def _draw(faces, yaw, pitch, far=11.0, fine=False):
    """The faces that look at us, back to front, as paths: 100 units a metre, y down, the model's origin at (0, 0). far: how far away we stand, in metres.
    fine: every face its own exact shade, for a thing that fills the stage."""
    ca, sa, cb, sb = math.cos(math.radians(yaw)), math.sin(math.radians(yaw)), math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    out = []

    def view(p):
        x, z = p[0] * ca + p[2] * sa, -p[0] * sa + p[2] * ca
        return x, p[1] * cb - z * sb, p[1] * sb + z * cb
    for pts, col in faces:
        v = [view(p) for p in pts]
        q = [(x * 100 * far / (far - z), -y * 100 * far / (far - z)) for x, y, z in v]
        area = sum(q[i - 1][0] * q[i][1] - q[i][0] * q[i - 1][1] for i in range(len(q)))
        if area >= -.02:
            continue
        nx, ny, nz = _unit(_cross(_sub(v[1], v[0]), _sub(v[2], v[0]))) if len(v) == 3 else _unit(_cross(_sub(v[2], v[0]), _sub(v[3 % len(v)], v[1])))
        lt = max(0, nx * _SUN[0] + ny * _SUN[1] + nz * _SUN[2])
        k = .16 + .74 * lt + .10 * max(0, ny)
        if col in "lnp":
            k = .74 + .22 * k
        elif col in "yhsc":
            k = .34 + .66 * k
        c = 'style="fill:rgb(%d,%d,%d);stroke:rgb(%d,%d,%d)"' % (_shade(_COL[col], min(1, max(0, k))) * 2) if fine else 'class="%s%d"' % (col, min(_LV - 1, max(0, round(k * (_LV - 1)))))
        out.append((sum(p[2] for p in v) / len(v), c, "M" + "L".join("%.1f %.1f" % p for p in q) + "Z"))
    out.sort(key=lambda t: t[0])
    return "".join(f'<path {c} d="{d}"></path>' for _, c, d in out)


def _turn(prof, n=28, cx=0.0, cz=0.0, a0=0.0):
    """A turned part from its profile, bottom to top: (radius, height, colour of the band that starts here)."""
    f = []
    at = lambda r, y, i: (cx + r * math.cos(a0 + 2 * math.pi * i / n), y, cz + r * math.sin(a0 + 2 * math.pi * i / n))
    for (r0, y0, c), (r1, y1, _) in zip(prof, prof[1:]):
        for i in range(n):
            p = [at(r0, y0, i), at(r1, y1, i), at(r1, y1, i + 1), at(r0, y0, i + 1)]
            if r1 < .002:
                p = [p[0], p[1], p[3]]
            elif r0 < .002:
                p = [p[0], p[1], p[2]]
            f.append((p, c))
    return f


def _box(x0, y0, z0, x1, y1, z1, c):
    p = lambda i, j, k: ((x0, x1)[i], (y0, y1)[j], (z0, z1)[k])
    return [([p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)], c), ([p(1, 0, 0), p(0, 0, 0), p(0, 1, 0), p(1, 1, 0)], c), ([p(1, 0, 1), p(1, 0, 0), p(1, 1, 0), p(1, 1, 1)], c),
            ([p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)], c), ([p(0, 1, 1), p(1, 1, 1), p(1, 1, 0), p(0, 1, 0)], c), ([p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)], c)]


def _bar(a, b, r0, r1, c, n=8, flat=1.0):
    """A round bar from a to b, with its ends. flat: how thin it is, seen from above."""
    d = _unit(_sub(b, a))
    s = _unit(_cross(d, (0, 1, 0)))
    u = _cross(s, d)
    ring = lambda q, r: [tuple(q[k] + r * (math.cos(t) * s[k] + math.sin(t) * u[k] * flat) for k in range(3)) for t in (2 * math.pi * i / n for i in range(n))]
    p, q = ring(a, r0), ring(b, r1)
    return [([p[i], p[(i + 1) % n], q[(i + 1) % n], q[i]], c) for i in range(n)] + [(p[::-1], c), (q, c)]


# ---- the rowing boat, 3.1 m: painted wood, bare wood, iron
def _hull(paint="o", wood="b", rubbed=False):
    L, n = 1.55, 26
    xs = [-L * math.cos(math.pi * i / n) for i in range(n + 1)]
    half = lambda x: .07 + .59 * max(0, 1 - abs(x / 1.6) ** 2.3) ** .85
    top, bot = lambda x: .50 + .11 * (x / L) ** 2, lambda x: .05 * (x / L) ** 4
    rows = [(1, 1), (.955, .70), (.89, .36), (.80, 0)]   # (how wide, how high) down the side
    o = lambda x, j, s: (x * (1 - .02 * j), bot(x) + (top(x) - bot(x)) * rows[j][1], s * half(x) * rows[j][0])
    inn = lambda x, y, s, k=1.0: (x * .945, y, s * max(.01, half(x) - .085) * k)
    out, ins, rim = [], [], []
    for x0, x1 in zip(xs, xs[1:]):
        for s in (1, -1):
            for j in range(3):
                p = [o(x0, j + 1, s), o(x1, j + 1, s), o(x1, j, s), o(x0, j, s)]
                out.append((p if s > 0 else p[::-1], paint))
            t0, t1 = top(x0), top(x1)
            p = [inn(x0, t0, s), inn(x1, t1, s), inn(x1, .17, s, .90), inn(x0, .17, s, .90)]
            ins.append((p if s > 0 else p[::-1], paint))
            p = [o(x0, 0, s), o(x1, 0, s), inn(x1, t1, s), inn(x0, t0, s)]
            bare = rubbed and .08 < (x0 + x1) / 2 < .72
            rim.append((p if s > 0 else p[::-1], wood if bare else paint))
        ins.append(([inn(x0, .17, 1, .90), inn(x1, .17, 1, .90), inn(x1, .17, -1, .90), inn(x0, .17, -1, .90)], wood))
    for e in (0, n):  # the blunt ends
        x = xs[e]
        for j in range(3):
            p = [o(x, j + 1, -1), o(x, j + 1, 1), o(x, j, 1), o(x, j, -1)]
            out.append((p if e == 0 else p[::-1], paint))
        t = top(x)
        p = [o(x, 0, -1), o(x, 0, 1), inn(x, t, 1), inn(x, t, -1)]
        rim.append((p if e == 0 else p[::-1], paint))
        p = [inn(x, .17, -1, .9), inn(x, .17, 1, .9), inn(x, t, 1), inn(x, t, -1)]
        ins.append((p[::-1] if e == 0 else p, paint))
    return out, ins, rim, half, top


OX_ = .38  # where the oars lie on the rim


def boat_parts(rev=3, oar=1.95, sweep=-.34):
    """The boat as (part, faces), in the order they are drawn. rev 1 the stand-in, 2 thin oarlocks, 3 in the game, 4 with the paint rubbed off. oar: how far an oar reaches past the rim."""
    paint, wood, iron = ("u", "u", "u") if rev == 1 else ("o", "b", "i")
    out, ins, rim, half, top = _hull(paint, wood, rev == 4)
    zr, yr = half(OX_) - .042, top(OX_)
    parts = [("Hull", ins), ("Bench", _box(-.34, .33, -.56, -.06, .385, .56, wood))]
    far, near_, locks = [], [], []
    for s in (1, -1):
        lock = (OX_, yr + .075, s * zr)
        w = .012 if rev == 2 else .024
        if rev != 1:
            locks += [(s, _box(OX_ - .075, yr, s * zr - .035, OX_ + .075, yr + .025, s * zr + .035, "i") + _bar((OX_ - .052, yr, s * zr), (OX_ - .062, yr + .15, s * zr), w, w, "i", 6) + _bar((OX_ + .052, yr, s * zr), (OX_ + .062, yr + .15, s * zr), w, w, "i", 6))]
        d = _unit((sweep, -.20, s * 1.0))
        go = lambda t: tuple(lock[k] + d[k] * t for k in range(3))
        inner = _bar(go(-.52), go(-.34), .021, .021, wood, 8) + _bar(go(-.34), go(0), .030, .030, wood, 8)
        blade = _bar(go(oar - .50), go(oar - .36), .034, .088, paint, 8, .22) + _bar(go(oar - .36), go(oar), .088, .10, paint, 8, .16)
        outer = _bar(go(0), go(oar - .48), .030, .026, wood, 8) + blade
        (near_ if s > 0 else far).extend([inner, outer])
    lk = dict(locks)
    return ([("Far oar", far[1])] + parts + [("Hull", out), ("Hull", rim)] + ([("Oarlocks", lk[-1])] if lk else []) + [("Far oar", far[0])] + ([("Oarlocks", lk[1])] if lk else []) + [("Oars", near_[1] + near_[0])])


def parts_svg(parts, yaw, pitch, mark=(), far=11.0, fine=False):
    """The parts in their order. mark: {part: class} puts a class on a part, for its ring and its outline."""
    mark = dict(mark)
    return "".join(f'<g class="{("at-p " + mark.get(n, "")).strip()}">{_draw(f, yaw, pitch, far, fine)}</g>' for n, f in parts)


# ---- the Keeper, 1.7 m
def keeper_faces(n=36, lamp=(.52, .74, .06), low=0.0):
    m = max(6, n // 4)
    a = lambda r, y0, y1, k: [(r * math.cos(t), (y0 + y1) / 2 + (y1 - y0) / 2 * math.sin(t)) for t in (math.pi * (-.5 + i / k) for i in range(k + 1))]
    coat = _turn([(.0, .005, "y"), (.30, .0, "y"), (.375, .035, "y"), (.385, .09, "y")] + [(.385 - .19 * t, .09 + .95 * t, "y") for t in (.95,)] + [(.15, 1.07, "y"), (.0, 1.08, "y")], n)
    head = _turn([(r, y, "s") for r, y in a(.232, 1.03, 1.50, max(8, n // 3))], n)
    hat = _turn([(.0, 1.325, "h"), (.24, 1.32, "h"), (.283, 1.335, "h"), (.287, 1.36, "h")] + [(.284 * math.cos(t), 1.36 + .345 * math.sin(t), "h") for t in (math.pi / 2 * i / m for i in range(1, m))] + [(.0, 1.706, "h")], n)
    x, y, z = lamp
    w, h, d = .175, .22, .13
    lant = [(q, "l" if i == 0 else "p") for i, (q, _) in enumerate(_box(x - w, y - h, z - d, x + w, y + h, z + d, "l"))]
    return coat, head, hat, lant


def _pose(faces, lean=0.0, side=0.0, up=0.0, turn=0.0, x=0.0, z=0.0):
    """Leans forward about the feet, tips to the side, turns, lifts."""
    a, b, c = math.radians(lean), math.radians(side), math.radians(turn)
    out = []
    for pts, col in faces:
        q = []
        for px, py, pz in pts:
            pz, py = pz * math.cos(a) + py * math.sin(a), py * math.cos(a) - pz * math.sin(a)
            px, py = px * math.cos(b) + py * math.sin(b), py * math.cos(b) - px * math.sin(b)
            px, pz = px * math.cos(c) + pz * math.sin(c), pz * math.cos(c) - px * math.sin(c)
            q.append((px + x, py + up, pz + z))
        out.append((q, col))
    return out


# ---- what else stands on the islands
def lighthouse_faces(lit=False, n=30):
    r = lambda y: .98 - .30 * y / 5.2
    band = [(0, "c"), (1.05, "r"), (2.05, "c"), (3.1, "r"), (4.1, "c"), (5.2, "c")]
    tower = _turn([(r(y), y, c) for y, c in band], n)
    top = _turn([(.0, 5.18, "i"), (1.0, 5.2, "i"), (1.02, 5.36, "i"), (.62, 5.38, "i"), (.0, 5.39, "i")], n)
    room = _turn([(.52, 5.38, "n" if lit else "g"), (.50, 6.28, "g"), (.0, 6.29, "g")], n)
    roof = _turn([(.0, 6.24, "r"), (.82, 6.25, "r"), (.0, 7.15, "r")], n)
    door = [([(-.24, .02, 1.0), (.24, .02, 1.0), (.23, .86, .95), (-.23, .86, .95)], "e")]
    return [("Tower", tower), ("Door", door), ("Gallery", top), ("Lamp", room), ("Roof", roof)]


def tree_faces(n=14, dark=False):
    return [("Tree", _turn([(.10, 0, "e"), (.09, .5, "e")], 8)), ("Tree", _turn([(.0, .42, "t"), (.72, .40, "t"), (.33, 1.12, "t"), (.0, 1.14, "t")], n)), ("Tree", _turn([(.0, 1.0, "t"), (.54, .98, "t"), (.0, 2.35, "t")], n))]


def post_faces():
    a = [(.16 * math.cos(t), 1.98 + .16 * math.sin(t), "l") for t in (math.pi * (-.5 + i / 8) for i in range(9))]
    return [("Post", _turn([(.12, 0, "b"), (.105, 1.85, "b")], 12)), ("Lamp", [(p, "s") for p, _ in _turn(a, 16)])]


def stair_faces():
    f = []
    for i in range(4):
        f.append(("Step", _box(-.9 + i * .5, 0, -.7, -.4 + i * .5, .35 * (i + 1), .7, "u")))
    return f


def _ico(sub):
    p = (1 + 5 ** .5) / 2
    v = [_unit(q) for q in ((-1, p, 0), (1, p, 0), (-1, -p, 0), (1, -p, 0), (0, -1, p), (0, 1, p), (0, -1, -p), (0, 1, -p), (p, 0, -1), (p, 0, 1), (-p, 0, -1), (-p, 0, 1))]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    t = [(v[a], v[b], v[c]) for a, b, c in f]
    mid = lambda a, b: _unit(tuple((x + y) / 2 for x, y in zip(a, b)))
    for _ in range(sub):
        t = [q for a, b, c in t for q in ((a, mid(a, b), mid(c, a)), (b, mid(b, c), mid(a, b)), (c, mid(c, a), mid(b, c)), (mid(a, b), mid(b, c), mid(c, a)))]
    return t


def rock_faces(seed, sub=2, size=(1.0, .72, .8), moss=.5, rough=.16, sharp=0.0, base="g"):
    """A rock: a ball pushed in and out. moss: how much of its top is green, 0 to 1. sharp: cut by flat planes, as a broken stone is."""
    rnd = lambda k: (math.sin(seed * 91.7 + k * 47.3) * 43758.5453) % 1
    w = [(_unit((rnd(i) - .5, rnd(i + 20) - .5, rnd(i + 40) - .5)), 1.4 + 3.2 * rnd(i + 60), 6.28 * rnd(i + 80)) for i in range(7)]
    planes = [(_unit((rnd(i + 100) - .5, .9 * rnd(i + 120) - .25, rnd(i + 140) - .5)), .62 + .22 * rnd(i + 160)) for i in range(9)]

    def push(p):
        k = 1 + rough * sum(math.sin(f * 2 * (p[0] * a[0] + p[1] * a[1] + p[2] * a[2]) + ph) for a, f, ph in w) / 2.6
        q = tuple(c * k for c in p)
        if sharp:
            for a, h in planes:
                d = sum(x * y for x, y in zip(q, a))
                if d > h:
                    q = tuple(x - y * (d - h) * sharp for x, y in zip(q, a))
        y = q[1] * size[1]
        return q[0] * size[0], max(y, -.42 * size[1]) + .42 * size[1], q[2] * size[2]
    out = []
    for t in _ico(sub):
        p = [push(q) for q in t]
        n = _unit(_cross(_sub(p[1], p[0]), _sub(p[2], p[0])))
        c = tuple(sum(q[k] for q in t) / 3 for k in range(3))
        wob = .22 * math.sin(5 * c[0] + seed) * math.cos(6 * c[2] - seed)
        out.append((p[::-1] if False else p, "m" if moss and n[1] + wob > 1.02 - moss * .95 and c[1] > -.1 else base))
    return out


def fit(inner, box, w, h, pad=.06, cls="", label="", shadow=True, over="", style="", ground=None):
    """A drawing in w by h pixels. box: (x0, y0, x1, y1) of the model, 100 to the metre, that has to be seen. shadow: a soft one on the ground at y = 0."""
    x0, y0, x1, y1 = box
    k = min(w * (1 - 2 * pad) / (x1 - x0), h * (1 - 2 * pad) / (y1 - y0))
    vx, vy, vw, vh = (x0 + x1) / 2 - w / 2 / k, (y0 + y1) / 2 - h / 2 / k, w / k, h / k
    sh = ""
    if shadow:
        g = ground or ((x0 + x1) / 2, min(0, y1 - 4) if y1 < 8 else 0, (x1 - x0) * .46, (x1 - x0) * .10)
        sh = f'<ellipse class="at-sh" cx="{g[0]:.0f}" cy="{g[1]:.0f}" rx="{g[2]:.0f}" ry="{g[3]:.0f}"></ellipse>'
    a = f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    return f'<svg class="at-m {cls}" {a} width="{w}" height="{h}" viewBox="{vx:.1f} {vy:.1f} {vw:.1f} {vh:.1f}" style="{style}">{sh}{inner}{over}</svg>'
# ---------------------------------------------------------------- shared by the screens
W, H = L.W, L.H
_box_of = lambda s: (lambda n: (min(a for a, _ in n), min(b for _, b in n), max(a for a, _ in n), max(b for _, b in n)))([(float(a), float(b)) for a, b in re.findall(r"[ML](-?[\d.]+) (-?[\d.]+)", s)])


def view(parts, yaw, pitch, w="100%", h="100%", pad=.08, label="", mark=(), shadow=True, far=11.0, box=None, cls="", style="", fine=False):
    """A thing, whole, in the middle of its tile. w and h: pixels, or the whole tile."""
    s = parts_svg(parts, yaw, pitch, mark, far, fine)
    x0, y0, x1, y1 = box or _box_of(s)
    dx, dy = (x1 - x0) * pad, (y1 - y0) * pad
    sh = f'<ellipse class="at-sh" cx="{(x0 + x1) / 2:.0f}" cy="{y1 - (y1 - y0) * .05:.0f}" rx="{(x1 - x0) * .46:.0f}" ry="{max(5, min((x1 - x0) * .10, (y1 - y0) * .16)):.0f}"></ellipse>' if shadow else ""
    a = f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    return f'<svg class="at-m {cls}" {a} width="{w}" height="{h}" viewBox="{x0 - dx:.1f} {y0 - dy:.1f} {x1 - x0 + 2 * dx:.1f} {y1 - y0 + 2 * dy:.1f}" style="{style}">{sh}{s}</svg>'


def on_stage(inner, k, ox, oy, label="", shadow=None, w=W, h=H, cls="", move="", style=""):
    """A model on a stage of w by h: k pixels a centimetre, its origin at (ox, oy). shadow: (x, y, rx, ry) in the model's centimetres. move: the class of its movement."""
    sh = '<ellipse class="at-sh" cx="%s" cy="%s" rx="%s" ry="%s"></ellipse>' % shadow if shadow else ""
    a = f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    return (f'<svg class="at-m lp-a {cls}" {a} style="left:0;top:0;{style}" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><g transform="translate({ox} {oy}) scale({k})">{sh}'
            f'<g{f" class={chr(34)}{move}{chr(34)}" if move else ""}>{inner}</g></g></svg>')


def spot_of(p, yaw, pitch, k, ox, oy, far=11.0):
    """Where a point of the model is on the stage."""
    ca, sa, cb, sb = math.cos(math.radians(yaw)), math.sin(math.radians(yaw)), math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    x, z = p[0] * ca + p[2] * sa, -p[0] * sa + p[2] * ca
    y, z = p[1] * cb - z * sb, p[1] * sb + z * cb
    f = 100 * far / (far - z)
    return ox + k * x * f, oy - k * y * f


def plate(inner, x=20, y=12, tip="", href="", h=36):
    st = f'style="left:{x}px;top:{y}px;height:{h}px"'
    return f'<a class="lp-pl lp-at" {st} href="{href}" title="{tip}">{inner}</a>' if href else f'<div class="lp-pl lp-at" {st} title="{tip}">{inner}</div>'


def his(words, picture, w, h, tip="", cls=""):
    """His words, over the picture they are about."""
    return f'<div class="lp-cr {cls}" style="width:{w}px" title="{tip}"><span class="p" style="height:{h}px">{picture}</span><span class="c" style="font-size:13px;line-height:18px;font-weight:600;padding:7px 7px 6px">{words}</span></div>'


def page(sec, body, dk, right="", tools="", **kw):
    kw.setdefault("places", PL)
    main = tabs("assets") + sections("assets", sec, tools) + f'<div class="lp-b">{L.defs()}{body}{dk}</div>'
    return app(main, right, right_on=kw.pop("right_on", "lead" if right else None), **kw)


def tip_(html, tip):
    """A tooltip on a button or a link the kit made."""
    return re.sub(r"<(a|button) ", lambda m: f'<{m.group(1)} title="{tip}" ', html, count=1)


def radio(g, i, on, label):
    return f'<input type="radio" name="at{g}" id="at{g}{i}" aria-label="{label}"{" checked" if on else ""}>'


def swap(g, items):
    """One of several, on the stage: shown while its picture in the strip is chosen."""
    return "".join(f'<div class="at-o {g}{i}">{x}</div>' for i, x in enumerate(items, 1))


BOAT = lambda: view(boat_parts(3, 1.5), -28, 24, pad=.03, label="The rowing boat")
_flat = lambda parts: sum(parts, [])


def _keeper_parts(lamp=(.52, .74, .06), n=28, **pose):
    c, s, h, l = (_pose(f, **pose) for f in keeper_faces(n, lamp))
    return [("Coat", c), ("Head", s), ("Hat", h), ("Lantern", l)]


# ---------------------------------------------------------------- 1 the wall
def wall_tile(name, picture, mark, href="", size="", tip="", face="", waits="", play="", ground="at-g0", cls=""):
    """One thing as its picture. size: "2x2" is two columns by two rows. face: who works on it now. waits: two or three words on what is the matter, only if something is."""
    c, r = map(int, size.split("x")) if size else (1, 1)
    st = (f"grid-column:span {c};" if c > 1 else "") + (f"grid-row:span {r}" if r > 1 else "")
    more = (L.face(face) if face else "") + (f'<span class="at-tg">{waits}</span>' if waits else "") + (f'<span class="pl" title="{play}">{ic("play", 14)}</span>' if play else "")
    body = f'<span class="p {ground}">{picture}{more}</span><span class="c"><b class="el">{name}</b>{L.state(mark, words=False)}</span>'
    t = f' title="{tip}"' if tip else ""
    return f'<a class="at-w {cls}" style="{st}" href="{href}.dc.html"{t}>{body}</a>' if href else f'<button class="at-w {cls}" style="{st}"{t}>{body}</button>'


def _crop(key, x, y, w, filt=""):
    """A texture: the w pixels from (x, y) of a real picture, as large as its tile."""
    f = f";filter:{filt}" if filt else ""
    k = 330 / w
    return pic(key, "", style=f"position:absolute;max-width:none;left:{-x * k:.0f}px;top:{-y * k:.0f}px;width:{_SZ[key][0] * k:.0f}px;height:{_SZ[key][1] * k:.0f}px{f}")


def _table(small):
    """The same things as rows: for who wants the file, the licence and where each came from."""
    def r(p, name, file, st, rv, src, lic, used):
        return (f'<tr><td><span class="at-n">{p}<span class="c"><b>{name}</b><span class="f">{file}</span></span></span></td><td>{state(st)}</td><td>{rv}</td><td class="at-xs">{src}</td><td class="at-xs">{lic}</td><td>{used}</td></tr>')
    A, V, N = "3D artist", "Original", "The Narrows"
    rows = (r(pvc("rock"), "Sea rock", "sea_rock.blend", "Finished", rev(2, 1), A, V, "The Narrows, Gull Steps") + r(pvc("lantern", bg="dk"), "The lantern", "lantern.blend", "Finished", rev(4, 3), A, V, "Everywhere")
            + r(pvc("post", "saturate(.5)"), "Bell post", "bell_post.blend", "Finished", rev(2), A, V, "The Narrows, second post") + r(pvp("grey", 620, 110, 340), "Stair block, tall", "step_tall.tscn", "Stand-in", rev(1), "Level designer", V, "Gull Steps")
            + r(pvp("home", 520, 400, 130, "hue-rotate(58deg) saturate(.75) brightness(.8)"), "Dark moss", "moss_dark.png", "Rough", rev(1), "FLUX.2 klein", V, '<span class="wn">Off the look: too blue</span>')
            + r(pvc("boat"), "Rowing boat", "boat.blend", "Accepted", rev(3), A, V, "Home Rock, Gull Steps") + r(pvc("keeper"), "The Keeper", "keeper.blend", "Accepted", rev(5), A, V, "Everywhere") + r(pvc("lighthouse"), "Lighthouse", "lighthouse.blend", "Accepted", rev(4), A, V, "All three islands")
            + r(pvc("tree"), "Pine tree", "pine_a.glb", "Finished", rev(1), "Kenney", "CC0", "All three islands") + r(pvp("playtest", 540, 368, 66), "Sand, wet", "sand_wet.png", "Finished", rev(2), "ambientCG", "CC0", N) + r(pv(ic("walk", 18)), "Steady walk", "keeper_walk.res", "Accepted", rev(3), "Quaternius", "CC0", "The Keeper")
            + r(pv(wave(36, 22, 1)), "Warning bell", "bell_warning.wav", "Finished", rev(1), "Sound designer", V, "The Narrows, second post") + r(pv(wave(36, 22, 2)), "The tide comes in", "tide_rising.ogg", "Accepted", rev(2), "Sound designer", V, "The Narrows, Gull Steps")
            + r(pv(wave(36, 22, 5)), "Gulls, far off", "gulls_far.ogg", "Finished", rev(1), "Freesound", "CC BY 4.0", "Home Rock, Gull Steps") + r(pv(ic("music", 17)), "Dusk walk, calm", "dusk_walk.ogg", "Finished", rev(2), "Composer", V, "Everywhere")
            + r(pv(flame(26)), "Flame icon", "flame.pxo", "Finished", rev(2), "Designer", V, "Interface") + r(pv('<b class="b" style="font-size:15px;color:var(--fg)">Aa</b>'), "Andika", "andika.ttf", "Accepted", rev(1), "SIL", "Open Font", "Interface"))
    hs = [("Name", "20%", ""), ("How far", "12%", ""), ("Revision", "23%", ""), ("Made by", "14%", "at-xs"), ("Licence", "11%", "at-xs"), ("Used", "20%", "")]
    return '<div class="at-tb"><table class="at-t l"><thead><tr>' + "".join(f'<th class="{c}" style="width:{w}">{h}</th>' for h, w, c in hs) + f"</tr></thead><tbody>{rows}</tbody></table></div>"


def assets_all(theme="light", small=False, **kw):
    # What is my game made of, and what needs me?
    use(LANTERN)
    t = wall_tile
    dot = '<i class="lp-dot"></i>'
    post = f'<span style="position:absolute;inset:0;overflow:hidden">{L.bell(150 if small else 215, *((150, 330) if small else (178, 465)), L.OLD, label="The bell post")}</span>'
    lit = lambda a: f'<span class="lp-a" style="left:50%;top:{a}%;width:150px;height:150px;margin:-75px 0 0 -75px;background:radial-gradient(circle,rgba(255,232,160,.75),transparent 68%)"></span>'
    house = lit(24) + '<span style="position:absolute;inset:0">' + view(lighthouse_faces(True), 14, 4, far=60, pad=.05, shadow=False, label="The lighthouse") + "</span>"
    wv = lambda s, w=150: wave(w, 60, s)
    tiles = [
        t("Bell post", post, "Finished", "GamePointed", "2x2", "New today, by the 3D artist. Only you can say if it fits", waits=f"{dot}Does it fit?"),
        t("The Keeper", view(_keeper_parts(n=36), 14, 7, pad=.10, label="The Keeper", fine=True), "Accepted", "AssetKeeper", "1x2"),
        t("Lighthouse", house, "Accepted", "AssetLamp", "1x2", "The 3D artist makes its lamp now. Watch", face="AR", ground="at-g1"),
        t("Rowing boat", BOAT(), "Accepted", "AssetBoat", "2x1"),
        t("Sea rock", view([("Rock", rock_faces(14, moss=0, size=(1, .8, .8)))], 24, 16, pad=.14), "Finished", "ImportFailed", waits=f'{ic("x", 13, "color:var(--dg)")}Import failed', tip="Revision 2 did not import. The game still has revision 1"),
        t("The lantern", lit(50) + '<span style="position:absolute;inset:0">' + view([("L", keeper_faces()[3])], -26, 14, pad=.28, shadow=False, far=5) + "</span>", "Finished", tip="Revision 4 is not in the game yet. The game still has revision 3", ground="at-g1", waits=ic("download", 13) + "Newer"),
        t("Stair block", view(stair_faces(), -28, 20, pad=.16), "Stand-in", "WorldGreybox", tip="One of nine grey blocks left, all on Gull Steps. The Level designer replaces them now", face="LV"),
        t("Pine tree", view(tree_faces(), 0, 8, pad=.08), "Finished", tip="From the free library Kenney"),
        t("Dark moss", _crop("home", 520, 400, 130, "hue-rotate(58deg) saturate(.75) brightness(.8)"), "Rough", waits=f'{ic("warn", 13, "color:var(--wn)")}Too blue', tip="Three assets are off the look: two too blue, one too shiny"),
        t("Wet sand", _crop("playtest", 520, 350, 110), "Finished", tip="From the free library ambientCG"),
        t("Warning bell", wv(1), "Finished", "SoundBell", play="Hear it", ground="w"),
        t("Steps on wet sand", wv(3), "Rough", "Sound", face="SO", tip="The Sound designer makes four, in turn", ground="w"),
        t("Tide comes in", wv(2), "Accepted", "Sound", play="Hear it", ground="w"),
        t("Dusk walk", f'<span style="color:var(--f2)">{ic("music", 40)}</span>', "Finished", "SoundMusic", play="Hear it", ground="w"),
        t("Flame icon", flame(84), "Finished", "Asset2D", ground="at-g1"),
        t("Steady walk", view(_keeper_parts(side=7, turn=-10), 14, 7, pad=.10), "Accepted", "AssetKeeper", play="See it move"),
        t("Hill rock", view([("R", rock_faces(33, 2, moss=.7))], 20, 16, pad=.14), "Finished"),
        t("Andika", '<b style="font-size:15px;transform:scale(3.4);color:var(--fg)">Aa</b>', "Accepted", ground="w", tip="The letters of the game, from SIL"),
    ]
    # there is always more below: the next row looks over the edge
    if small:
        tiles = tiles[:4] + tiles[4:9] + tiles[10:12]
    more = [t("Post", view(post_faces(), 0, 10, pad=.05), "Accepted"), t("Gulls, far off", wv(5), "Finished", ground="w"), t("Tide clock", _clock(84), "Accepted", ground="w"), t("Young pine", view(tree_faces(10), 0, 8), "Finished"),
            t("Bell icon", _bell(84), "Rough", ground="w"), t("Shore rock", view([("R", rock_faces(8, size=(1.1, .5, .8), moss=.5))], 20, 16, pad=.14), "Finished")]
    table = f'<label class="at-vw" title="Show as a table"><input type="checkbox" id="attb" aria-label="Show as a table"><span class="ib s24">{ic("list", 14)}</span></label>'
    tools = ib("search", "Find an asset", size=24) + ib("sun", "Show the three that are off the look", size=24) + ib("cube", "Show the nine that are still grey blocks", size=24) + table
    d = L.deck(tip_(btn("Something New", "p", href="AssetLibrary.dc.html", icon="plus"), "Say what you need. The Lead looks for it, or has it made"),
               L.voice("L", "A sea rock did not import. The game keeps the old one.", ib("eye", "See why it did not import", href="ImportFailed.dc.html")), "" if small else L.say("Say something", 340))
    return page("all", f'<div class="at-wall" {free("a wall of pictures, large and small")}>{"".join(tiles + more)}</div>{_table(small)}', d, tools=tools, theme=theme, small=small, **kw)


# ---------------------------------------------------------------- 2 the rowing boat
CHIP = "Chip the paint where the oars rub."


def part_card(name, of, picture, words, three_, x, y, w=464, links="", tip="What Claude gets with your words"):
    """The loop's card, for a part of a thing: its name, what it belongs to, his words, three things to say."""
    cur = '<span style="display:inline-block;width:1px;height:17px;background:var(--fg);vertical-align:-3px;margin-left:1px"></span>'
    chip_ = f'<button class="lp-ch" title="{tip}"><span class="p">{picture}</span>{name}{ic("chev", 12)}</button>'
    box = (f'<div class="lp-cp" role="group" aria-label="Say what you think">{chip_}<div class="row g6"><span class="grow" style="font-size:15px;line-height:20px;padding-left:4px">{words}{cur}</span>{ib("mic", "Hold to talk")}{btn("Send", "p", key="↵", href="AgentAsks.dc.html")}</div></div>')
    return (f'<section class="lp-cd" style="left:{x}px;top:{y}px;width:{w}px" aria-label="{name}, {of}"><div class="hdr"><b>{name}</b><span class="m s">{of}</span><span class="grow"></span><span class="row" style="gap:0;margin-right:-6px">{links}'
            f'<span style="width:1px;height:16px;background:var(--ce);margin:0 4px"></span>{ib("x", "Close (esc)")}</span></div>{box}{L.three(*three_)}</section>')


def _moored(w, h):
    """Gull Steps with the boat at its foot."""
    b = view(boat_parts(3, 1.2), 32, 24, 50, 32, pad=0, shadow=False, style="position:absolute;left:%dpx;top:%dpx;-webkit-mask-image:linear-gradient(black 76%%,transparent 96%%);mask-image:linear-gradient(black 76%%,transparent 96%%)" % (w * .40, h * .56))
    return shot("gull", w, h, 640, 440, .30, alt="", style="", inner=b)


def asset_boat(theme="light", small=False, engine=True, **kw):
    """engine=False: Blender is not connected. The page still shows the boat; it does not pretend that anyone can change it."""
    # Is this the boat I want?
    use(LANTERN)
    yaw, pitch = -30, 25
    k, ox, oy = (1.24, 380, 218) if small else (2.16, 706, 306)
    point = engine and not small
    big = on_stage(parts_svg(boat_parts(3), yaw, pitch, {"Oars": "lp-rg"} if point else (), fine=True), k, ox, oy, label="The rowing boat: orange hull, one bench, two long oars in iron oarlocks", shadow=(6, 34, 170, 40))
    eye = f'<span class="lp-ey" title="The 3D artist took this picture and looked at it">{ic("eye", 13)}</span>'

    def step(p, words, tip, now=False, seen=True):
        p = p if seen else f'<span style="display:block;opacity:.62">{p}</span>'
        return f'<button class="lp-sr {"now" if now else ""}" title="{tip}"><span class="p at-g0{"" if seen else " at-no"}" style="height:72px">{p}{eye if seen else ""}</span><span class="c">{words}</span></button>'
    th = lambda r: view(boat_parts(r, 1.5), yaw, pitch, 104, 72, pad=.07)

    def lock(r):  # the near oarlock, close, without its oar
        x_, y_ = spot_of((OX_, .60, .60), yaw, pitch, 2.3, 0, 0)
        return on_stage(parts_svg([p for p in boat_parts(r) if "oar" not in p[0].lower().replace("oarlock", "")], yaw, pitch), 2.3, round(50 - x_), round(34 - y_), w=104, h=72, style="position:absolute")
    steps = (step(th(1), "Stand-in", "Revision 1, 16 December: one grey material") + step(lock(2), "Thin oarlocks", "Revision 2, 18 December. You said they vanish from the shore")
             + step(lock(3), "In the game", "Revision 3, 23 December: twice as thick, and iron. You accepted it", now=True) + step(lock(4), f"{av('AR', True)}Next", f"Revision 4, not made yet: “{CHIP}”", seen=False))
    used = (f'<a class="lp-sr" href="Game.dc.html" title="Where it is in the game: Home Rock"><span class="p">{shot("home", 104, 72, 415, 560, .46, alt="", style="")}</span><span class="c">Home Rock</span></a>'
            f'<a class="lp-sr" href="WorldGreybox.dc.html" title="Where it is in the game: Gull Steps"><span class="p">{_moored(104, 72)}</span><span class="c">Gull Steps</span></a>')
    grid = lambda pos, inner, col="110px 110px": f'<div class="lp-a" style="right:20px;{pos};display:grid;grid-template-columns:{col};gap:12px">{inner}</div>'
    if small:
        right_ = grid("bottom:16px", steps, "110px 110px 110px 110px")
    else:
        right_ = grid("top:12px", used) + grid("bottom:20px", steps)
    name = plate("Rowing boat" + L.state("Accepted", words=False), tip="All assets", href="Assets.dc.html")
    over, d = "", ""
    if point:
        tx, ty = spot_of((.38 - .34 * 1.42, .59 - .28, .54 + 1.38), yaw, pitch, k, ox, oy)
        cy = 494
        links = ib("walk", "The Row movement: the Keeper’s hands hold these oars", href="AssetKeeper.dc.html") + ib("clock", "What changed on the oars before")
        pict = on_stage(parts_svg(boat_parts(3), yaw, pitch), .16, 19, 11, w=32, h=22, style="position:absolute")
        over = L.join(round(tx), cy + 2, round(tx), round(ty)) + part_card("Oar", "of the rowing boat", f'<span class="at-g0" style="position:absolute;inset:0">{pict}</span>', "Too long for such a small boat.", (
            ("check", "Leave it long", "Both stay as they are. The Lead will not ask again"), ("sliders", "A third shorter", "Both oars. The Row movement is changed with them"), ("ask", "What is an oarlock?", "Ask the Lead. Nothing is changed")), 20, cy, links=links)
    if engine:
        d = L.deck(L.main_btn("Play", "play", "Game.dc.html", kind="sc", tip="Play from Home Rock, beside the boat"), L.voice("AR", CHIP.replace("Chip", "Next, I chip")),
                   tip_(btn("Take the Controls", "sc", href="AssetBlender.dc.html", icon="mouse"), "Opens the boat in Blender. The 3D artist waits until you give it back"))
    else:
        d = L.deck(tip_(btn("Connect Blender", "p", href="SetTools.dc.html", icon="download"), "Until then you can look, turn it and write what you want changed"), L.voice("AR", "I cannot change models yet: Blender is not connected."), "" if small else L.say(w=340))
    tools = ib("turn", "Turn it: drag anywhere", size=24) + ib("sun", "See it in the light of another hour", size=24) + ib("back", "The one before: Bell post", size=24, href="GamePointed.dc.html") + ib("right", "The next one: Lighthouse", size=24, href="AssetLamp.dc.html")
    return page("models", f'<div class="at-sg">{big}{right_}{name}{over}</div>', d, tools=tools, theme=theme, small=small, **kw)


# ---------------------------------------------------------------- 3 the boat in Blender, his own hands
def _uv(w, h):
    """The boat's skin laid flat: two sides, the rim, the floor, the bench and the oars, painted."""
    o, b = "rgb(212,106,42)", "rgb(150,88,48)"
    side = lambda y: f'<path d="M24 {y + 16}C90 {y - 8} 330 {y - 8} 396 {y + 16}L384 {y + 66}C320 {y + 84} 100 {y + 84} 36 {y + 66}Z" fill="{o}"></path><path d="M30 {y + 40}C100 {y + 22} 320 {y + 22} 390 {y + 40}" fill="none" stroke="rgb(176,82,34)" stroke-width="2"></path>'
    rim = lambda y: f'<path d="M24 {y}C120 {y - 20} 300 {y - 20} 396 {y}V{y + 14}C300 {y - 6} 120 {y - 6} 24 {y + 14}Z" fill="{o}"></path>'
    chips = "".join(f'<path d="M{x} {y}l{a} -5 9 3 5 6-7 4-{a} 1-6-4Z" fill="{b}"></path>' for x, y, a in ((236, 197, 12), (252, 199, 16), (244, 203, 8), (240, 233, 14), (258, 235, 10)))
    oar = lambda y: f'<rect x="24" y="{y}" width="230" height="7" rx="3" fill="{b}"></rect><path d="M254 {y + 1}L282 {y - 7}H364V{y + 14}H282L254 {y + 6}Z" fill="{o}"></path>'
    floor = f'<path d="M36 352C110 318 310 318 384 352C310 386 110 386 36 352Z" fill="{b}"></path>'
    bench = "".join(f'<rect x="{x}" y="400" width="{q}" height="30" fill="{b}"></rect>' for x, q in ((36, 168), (212, 168)))
    ln = "".join(f"M{36 + i * 29} 326V378" for i in range(13))
    return (f'<svg width="{w}" height="{h}" viewBox="0 0 420 460" role="img" aria-label="The painted skin of the boat, laid flat"><rect width="420" height="460" fill="rgb(38,40,46)"></rect>{side(14)}{side(104)}{rim(204)}{rim(240)}{chips}{oar(276)}{oar(300)}{floor}<path d="{ln}" stroke="rgb(122,70,38)" stroke-width="1"></path>{bench}'
            '<circle cx="256" cy="218" r="20" fill="none" stroke="white" stroke-width="1.500"></circle></svg>')


def asset_blender(**kw):
    # Let me do it myself.
    use(LANTERN)
    menu = ('<div class="at-mn"><span>File</span><span>Edit</span><span>Render</span><span>Window</span><span>Help</span><span class="tdv" style="margin:0"></span><span>Layout</span><span>Modeling</span><span>UV Editing</span><b>Texture Paint</b><span>Shading</span>'
            '<span class="grow"></span><span>Texture Paint</span><span class="row g4">' + ic("sides", 13) + "Mirror Z</span></div>")
    tl = '<div class="at-tl">' + ib("brush", "Draw", on=True, size=24) + ib("wand", "Soften", size=24) + ib("layers", "Clone", size=24) + ib("grid", "Fill", size=24) + ib("off", "Mask", size=24) + ib("target", "Pick a colour", size=24) + "</div>"
    yaw, pitch, k, ox, oy = -30, 32, 2.0, 330, 386
    bx, by = spot_of((.38, .52, .56), yaw, pitch, k, ox, oy)
    m = on_stage(parts_svg(boat_parts(4), yaw, pitch, fine=True), k, ox, oy, w=660, h=640, style="z-index:1", label="The rowing boat in Blender, the paint rubbed off its rim at the oars", shadow=(6, 40, 170, 40))
    ring = f'<svg class="lp-a" style="z-index:1;left:{bx - 24:.0f}px;top:{by - 24:.0f}px" width="48" height="48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="none" stroke="white" stroke-width="1.500"></circle></svg>'
    see = '<span class="lp-a" style="z-index:1;left:16px;top:16px">' + his(f"“{CHIP}”", shot("home", 194, 96, 404, 580, 1.05, alt="The boat at Home Rock", style=""), 200, 96, "What you said about the boat. It changes in the game when you save", "lts") + "</span>"
    v3 = frame3d(m + ring + see, stats="", tools="", gizmo=True)
    img = f'<div class="col" style="width:392px;flex:none;border-right:1px solid var(--bd);background:var(--is)"><div class="at-ph" style="gap:14px"><b style="color:var(--fg)">Image Editor</b><span>View</span><span>Image</span><span class="grow"></span><span>boat_paint.png</span></div><div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:var(--fr)">{_uv(376, 412)}</div></div>'
    ol = lambda n, dep, i, on=False, off=False: f'<div class="at-ol{" on" if on else ""}{" off" if off else ""}" style="padding-left:{8 + dep * 14}px">{ic(i, 13)}{n}<span class="r">{ic("off" if off else "eye", 13)}</span></div>'
    outl = '<div class="at-ph">Outliner</div><div style="padding:4px 0">' + ol("Rowing boat", 0, "folder") + ol("Hull", 1, "cube", on=True) + ol("Bench", 1, "cube") + ol("Oars", 1, "cube") + ol("Oarlocks", 1, "cube") + ol("Collision", 1, "grid", off=True) + "</div>"
    pr = lambda n, v: f'<div class="at-pr"><span>{n}</span><i style="grid-column:span 3">{v}</i></div>'
    sw = lambda c, on=False: f'<span class="at-sw{" on" if on else ""}" style="background:rgb{c}"></span>'
    stroke = '<svg width="100%" height="46" viewBox="0 0 200 46" preserveAspectRatio="none" style="display:block" aria-hidden="true"><path d="M14 30c22-20 40 10 62-4s36-16 54-2 34 6 56-8" fill="none" stroke="rgb(150,88,48)" stroke-width="13" stroke-linecap="round" stroke-dasharray="11 3 20 2 7 4"></path></svg>'
    prop = ('<div class="at-ph" style="border-top:1px solid var(--bd)">Brush</div><div class="col" style="gap:6px;padding:8px 0"><div style="padding:0 10px">' + stroke + "</div>" + pr("Brush", "Worn Paint") + pr("Radius", "24 px") + pr("Strength", "0.80") + "</div>"
            '<div class="at-ph" style="border-top:1px solid var(--bd)">Palette</div><div class="row" style="gap:10px;padding:12px 12px">' + sw((150, 88, 48), True) + sw((222, 112, 44)) + sw((122, 70, 38)) + sw((74, 72, 86)) + "</div>"
            '<div class="at-ph" style="border-top:1px solid var(--bd)">Material</div><div class="col" style="gap:6px;padding:8px 0">' + pr("Slot", "Painted wood") + pr("Image", "1024 px") + "</div>")
    body = menu + f'<div style="flex:1;min-height:0;display:flex">{tl}{img}<div class="col grow" style="min-height:0">{v3}</div><div class="at-ps" style="width:224px">{outl}{prop}</div></div>'
    t = tool("Blender 5.3", "boat.blend", body, who="you", waits="AR", state="Not saved yet", tools=ib("undo", "Leave the file as the 3D artist had it", size=24) + ib("clock", "Revisions of this file", size=24))
    d = L.deck(tip_(btn("Give It Back", "p", href="AssetBoat.dc.html", icon="back"), "The 3D artist looks at what you changed, and goes on from there"), L.voice("AR", "I wait. When you save, it is in the game."))
    return page("models", f'<div class="lp-bl">{t}</div>', d, **kw)


# ---------------------------------------------------------------- 4 the Keeper
def _in_boat(n=28):
    p = boat_parts(3, 1.7)
    i = [q for q, _ in p].index("Bench") + 1
    p[i:i] = [("Keeper", f) for _, f in _keeper_parts(lamp=(.60, .50, .0), n=n, side=-7, up=.02)]
    return p


def _halo(x, y, r=120):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="url(#atkh)"></circle>'


def poses():
    """The body once, as <defs>, and the six movements: (name, how far, tooltip, its drawing, how it moves). Origin at his feet, 100 a metre."""
    yaw, pitch = 16, 7
    body = _keeper_parts(n=56)[:3]
    lamp = lambda x, y, z: _halo(*(round(v) for v in spot_of((x, y, z), yaw, pitch, 1, 0, 0))) + parts_svg([("L", keeper_faces(8, (x, y, z))[3])], yaw, pitch, fine=True)
    k = lambda deg=0, dx=0: f'<use href="#atkb" transform="translate({dx} 0) rotate({deg})"></use>'
    rot = lambda q, deg: f'<g transform="rotate({deg})">{q}</g>'
    defs = ('<svg width="0" height="0" class="lp-a at-m" aria-hidden="true"><defs><radialGradient id="atkh"><stop offset="0" stop-color="rgb(255,244,196)" stop-opacity=".95"></stop><stop offset=".3" stop-color="rgb(255,238,176)" stop-opacity=".42"></stop><stop offset="1" stop-color="rgb(255,232,160)" stop-opacity="0"></stop></radialGradient>'
            f'<g id="atkb">{parts_svg(body, yaw, pitch, fine=True)}</g></defs></svg>')
    steps = parts_svg(stair_faces(), -28, 16)
    ghost = f'<g transform="translate(-52 -30)" opacity=".36" style="filter:saturate(.12) brightness(1.35)">{k()}{lamp(.52, .74, .06)}</g>'
    return defs, [
        ("Stand", "Accepted", "From the free library Quaternius. Checked: nothing slides", k() + lamp(.52, .74, .06), "at-mvi"),
        ("Walk", "Accepted", "Steady walk, from Quaternius. Checked: the feet slide less than 1 cm, the hand stays on the lantern", rot(k() + lamp(.52, .74, .06), 6), "at-mvw"),
        ("Carry", "Finished", "From the free library KayKit. Checked: nothing slides", rot(k(), -3) + lamp(.50, 1.20, .16), "at-mvi"),
        ("Row", "Finished", "Made in Blender. Checked: both hands stay on the oars", parts_svg(_in_boat(), -30, 20), "at-mvr"),
        ("Shield", "Rough", "He bends over the flame in the wind. Read from your 6-second film. Checked: nothing slides", rot(k(), 14) + lamp(.42, .62, .42), "at-mvi"),
        ("Step up", "", "No movement yet. Nothing was checked", steps + ghost, "")]


def asset_keeper(**kw):
    # Is he alive? And what can he not do yet?
    use(LANTERN)
    defs, ps = poses()
    bigs, thumbs = [], ""
    kx, ky, kk = 500, 532, 2.72
    for i, (n, mark, tip, s, mv) in enumerate(ps, 1):
        none = not mark
        k, ox, oy, sh = {4: (1.9, 540, 380, (0, 34, 170, 34)), 6: (1.95, 540, 474, None)}.get(i, (kk, kx, ky, (14, 0, 62, 12)))
        gr = ""
        if n == "Walk":  # his steps go by under him
            gr = ('<svg class="lp-a" style="left:0;top:0" width="1312" height="698" aria-hidden="true"><defs><linearGradient id="atfd"><stop offset="0" stop-color="white" stop-opacity="0"></stop><stop offset=".3" stop-color="white"></stop><stop offset=".6" stop-color="white"></stop><stop offset="1" stop-color="white" stop-opacity="0"></stop></linearGradient>'
                  f'<mask id="atmk"><rect x="{kx - 380}" y="{ky - 40}" width="760" height="90" fill="url(#atfd)"></rect></mask></defs><g mask="url(#atmk)"><g class="at-gr" fill="rgb(28,24,44)" fill-opacity=".26">'
                  + "".join(f'<ellipse cx="{kx - 380 + j * 60}" cy="{ky + (4 if j % 2 else 20)}" rx="14" ry="5"></ellipse>' for j in range(16)) + "</g></g></svg>")
        bigs.append(gr + on_stage(s, k, ox, oy, label=f"The Keeper: {n}" + (", not made yet" if none else ""), shadow=sh, move=mv))
        small_ = f'<svg class="at-m" width="124" height="86" viewBox="%d %d %d %d" aria-hidden="true">{s}</svg>' % ((-186, -188, 356, 247) if i == 4 else (-165, -240, 390, 270) if i == 6 else (-122, -186, 281, 195))
        end = L.state(mark, words=False) if mark else f'<span class="lp-mk"><span role="img" aria-label="Did not run" title="Nothing was checked: there is no movement yet"><span class="no">{ic("minus", 10)}</span></span></span>'
        thumbs += f'<label class="lp-sr at-ch" title="{tip}">{radio("k", i, i == 2, n)}<span class="p at-g0{" at-no" if none else ""}" style="height:86px">{small_}</span><span class="c"><span class="grow">{n}</span>{end}</span></label>'
    strip = f'<div class="lp-a" role="radiogroup" aria-label="How he moves" style="left:20px;bottom:20px;display:grid;grid-template-columns:repeat(6,130px);gap:12px">{thumbs}</div>'
    name = plate("The Keeper" + L.state("Accepted", words=False), tip="All assets", href="Assets.dc.html")
    # how tall, and how fast: the two numbers that matter to play
    y0, y1 = ky + 4, ky + 4 - 1.7 * 100 * kk
    rule = (f'<svg class="lp-a" style="left:{kx - 190}px;top:{y1 - 4:.0f}px" width="20" height="{y0 - y1 + 8:.0f}" aria-hidden="true"><path d="M3 4H17M10 4V{y0 - y1 + 4:.0f}M3 {y0 - y1 + 4:.0f}H17" stroke="white" stroke-width="2" fill="none"></path></svg>'
            f'<button class="at-tk" style="left:{kx - 250}px;top:{(y0 + y1) / 2 - 14:.0f}px;padding:0 10px" title="How tall he is. Ten things in the game were made to fit this height">1.7 m</button>')
    speed = f'<a class="at-tk" style="left:{kx + 150}px;top:{ky - 30}px" href="GameFeel.dc.html" title="How fast he walks. Try another speed in the game">{ic("sliders", 15)}2.4 m/s</a>'
    tall = f'<div class="at-o k1">{rule}</div><div class="at-o k2">{rule}{speed}</div>'
    pict = shot("gull", 330, 170, 520, 370, .92, alt="The Keeper at the second step of Gull Steps", style="")
    ask = (f'<section class="lp-mo lp-a" style="right:20px;top:12px;width:330px;box-shadow:0 1px 6px rgba(0,0,0,.35)" aria-label="He cannot step up yet">{pict}<div class="in"><p class="q row" style="gap:8px"><span class="grow">He cannot step up yet</span></p>'
           f'{L.reading("On Gull Steps he slides up. The Animator can fix it, but is not on the team yet.").replace(ib("undo", "Not what I meant", size=24), "")}'
           f'<div class="row">{tip_(btn("Bring In the Animator", "p", href="Team.dc.html"), "They make Step up first: about a day of work")}<span class="grow"></span>{ib("film", "Show it yourself: film a step, and he copies it")}{ib("library", "Look for a step in the free libraries", href="AssetLibrary.dc.html")}</div></div></section>')
    d = L.deck(L.main_btn("Play", "play", "Game.dc.html", kind="sc", tip="Walk with him in The Narrows"), L.voice("L", "Click a movement to see it."), L.say())
    tools = ib("turn", "Turn him: drag anywhere", size=24) + ib("bone", "Show his bones", size=24) + ib("back", "The one before: Lighthouse", size=24, href="AssetLamp.dc.html") + ib("right", "The next one: Pine tree", size=24)
    return page("characters", f'<div class="at-sg">{defs}{swap("k", bigs)}{tall}{strip}{name}{ask}</div>', d, tools=tools, **kw)


# ---------------------------------------------------------------- 5 the lamp, being made
def asset_lamp(**kw):
    # What are they doing?
    use(LANTERN)
    lh = lighthouse_faces(True, 40)
    warm, white, low = "255,206,120", "236,244,255", "255,214,138"

    def lamp(k, ox, oy, w, h, glow, warm, label=""):
        """The top of the lighthouse. glow 0 to 1; warm: the lamp's colour."""
        x, y = ox, oy - 5.83 * 100 * k
        q = f"{warm}{round(glow * 10)}{w}".replace(",", "")
        halo = (f'<defs><radialGradient id="atl{q}"><stop offset="0" stop-color="rgb({warm})" stop-opacity="{.95 * glow:.2f}"></stop><stop offset=".22" stop-color="rgb({warm})" stop-opacity="{.50 * glow:.2f}"></stop><stop offset="1" stop-color="rgb({warm})" stop-opacity="0"></stop></radialGradient></defs>'
                f'<circle cx="0" cy="-583" r="330" fill="url(#atl{q})"></circle>') if glow else ""
        core = (f'<circle cx="0" cy="-583" r="{70 + 110 * glow:.0f}" fill="url(#atl{q})"></circle><ellipse cx="0" cy="-578" rx="{12 + 14 * glow:.0f}" ry="{14 + 18 * glow:.0f}" fill="rgb(255,252,236)" opacity="{min(1, .3 + glow * .7):.2f}" style="filter:blur(5px)"></ellipse>') if glow else ""
        dim = "filter:brightness(.62) saturate(.8) hue-rotate(-8deg)"
        room = parts_svg([("Lamp", [(p, "c" if warm == white and c == "n" else c) for p, c in lh[3][1]])], 0, 3, far=60) if glow else parts_svg([("Lamp", _turn([(.52, 5.38, "i"), (.50, 6.28, "i")], 40))], 0, 3, far=60)
        inner = halo + f'<g style="{dim}">{parts_svg(lh[:2], 0, 3, far=60)}{parts_svg([lh[2]], 0, 3, far=60)}</g>{room}{core}<g style="{dim}">{parts_svg([lh[4]], 0, 3, far=60)}</g>'
        bars = "".join(f"M{x_} -538V-628" for x_ in (-34, 0, 34))
        inner += f'<path d="{bars}" stroke="rgb(52,48,62)" stroke-width="3.500" fill="none"></path>'
        return on_stage(inner, k, ox, oy, w=w, h=h, label=label, style="" if w == W else "position:absolute")
    big = lamp(1.72, 470, 1360, W, H, .74, warm, "The top of the lighthouse at night, its lamp warm and low")
    eye = f'<span class="lp-ey" title="The 3D artist took this picture and looked at it">{ic("eye", 13)}</span>'

    def step(p, words, tip, now=False, seen=True):
        return f'<button class="lp-sr{" now" if now else ""}" title="{tip}"><span class="p at-g1" style="height:72px">{p}{eye if seen else ""}</span><span class="c">{words}</span></button>'
    t = lambda g, c: lamp(.36, 52, 248, 104, 72, g, c)
    steps = (step(t(0, warm), "Before", "The lamp room was dark") + step(t(1, white), "Too white", "First try. It looked like a street lamp, so it went back") + step(t(1, "255,196,96"), "Too strong", "Second try. Warmer, but it hid the stars") + step(t(.62, low), "Now", "What is being made now", True, False))
    ref = f'<div class="lp-a" style="right:20px;top:92px">{his("One lamp, warm and low.", shot("night", 226, 146, 470, 330, 1.25, alt="The lantern on Home Rock at night", style=""), 232, 146, "The task, and the light it must match: the Keeper’s lantern")}</div><div class="lp-a" style="right:20px;bottom:24px;display:grid;grid-template-columns:110px 110px;gap:12px">{steps}</div>'
    top = f'<div class="lp-pl" style="left:20px;top:12px;height:48px;padding:0 16px 0 8px;gap:10px;font-size:15px;font-weight:600">{L.face("AR", True)}Turning the lamp down until the stars show<span class="m s" style="font-weight:400">about 10 min left</span></div>'
    win = L.windows("lamp", on="AR").replace('class="lp-ws"', 'class="lp-ws" style="left:auto;right:20px"', 1).replace("AssetBlender.dc.html", "AssetLamp.dc.html")
    rnd = lambda i: (math.sin(i * 12.9898) * 43758.5453) % 1
    stars = ('<svg class="lp-a" style="left:0;top:0" width="1312" height="698" aria-hidden="true"><g fill="white">'
             + "".join(f'<circle cx="{rnd(i) * 1080:.0f}" cy="{rnd(i + 200) * 560:.0f}" r="{.7 + 1.1 * rnd(i + 400):.1f}" opacity="{min(1, max(0, (math.hypot(rnd(i) * 1080 - 470, rnd(i + 200) * 560 - 360) - 190) / 260)) * (.4 + .5 * rnd(i + 600)):.2f}"></circle>' for i in range(110)) + "</g></svg>")
    d = L.deck(btn("Back to the Game", "p", href="Game.dc.html", icon="pad", key="esc"), '<span class="grow"></span>', L.say("Say something while they work", 340), tip_(btn("Take the Controls", "sc", href="AssetBlender.dc.html", icon="mouse"), "Opens the lighthouse in Blender. The 3D artist waits until you give it back"))
    return page("models", f'<div class="at-sg nt">{stars}{big}{ref}{top}{win}</div>', d, tools=ib("back", "The one before: Rowing boat", size=24, href="AssetBoat.dc.html") + ib("right", "The next one: The Keeper", size=24, href="AssetKeeper.dc.html"), **kw)


# ---------------------------------------------------------------- 6 the flame icon in Pixelorama, his own hands
def _poly(d):
    """A closed path of c, s-less cubic curves, as points. Enough for the flame of the game's own mark."""
    t = re.findall(r"[A-Za-z]|-?\d*\.?\d+", d)
    i, x, y, out, cmd = 0, 0.0, 0.0, [], ""
    while i < len(t):
        if t[i].isalpha():
            cmd = t[i]
            i += 1
            if cmd in "Zz":
                break
        if cmd == "M":
            x, y = float(t[i]), float(t[i + 1])
            i += 2
            out.append((x, y))
        elif cmd == "c":
            v = [float(q) for q in t[i:i + 6]]
            i += 6
            p = [(x, y), (x + v[0], y + v[1]), (x + v[2], y + v[3]), (x + v[4], y + v[5])]
            for j in range(1, 13):
                u = j / 12
                a, b, c, e = (1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3
                out.append((a * p[0][0] + b * p[1][0] + c * p[2][0] + e * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + e * p[3][1]))
            x, y = p[3]
    return out


# the same flame as the game's own mark (s_design.flame), its arcs as curves
_BODY = _poly("M32 14c2 8 12 12 12 23c0 6.600-5.400 12-12 12c-6.600 0-12-5.400-12-12c0-6 4-8 5-13c3 2 4 4 4 7c3-4 5-9 3-17Z")
_CORE = _poly("M32 47c-3.300 0-6-2.400-6-5.400c0-1.300.300-2.400 1-3.600c2 1 4-2 4-5c4 3 7 6 7 9c0 3-2.700 5-6 5Z")


def _in(p, q):
    c = False
    for (x0, y0), (x1, y1) in zip(q, q[1:] + q[:1]):
        if (y0 > p[1]) != (y1 > p[1]) and p[0] < (x1 - x0) * (p[1] - y0) / (y1 - y0) + x0:
            c = not c
    return c


def _flame_px(f=0):
    """The flame, 32 by 32, as {colour: [(x, y)]}. f: one of the four frames of the flicker."""
    sway, tall = (0, 3.2, .8, -2.8)[f % 4], (1, 1.04, .94, 1.02)[f % 4]

    def src(x, y):
        yy = 48.6 - (30.4 - y - .5) * 35.6 / 30.6 / tall
        t = max(0, (49 - yy) / 35)
        return 32 + (x + .5 - 16) * 35.6 / 30.6 - sway * t * t, yy
    out = {}
    body = {(x, y) for y in range(32) for x in range(32) if _in(src(x, y), _BODY)}
    body = {(x, y) for x, y in body if len(body & {(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)}) > 1 or (x, y + 1) in body}
    for x, y in body:
        edge = any(q not in body for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
        c = "var(--g-light)" if edge or _in(src(x, y + 2), _CORE) else "var(--g-heat)" if any(q not in body for q in ((x + 2, y), (x + 3, y))) else "var(--g-flame)"
        out.setdefault(c, []).append((x, y))
    return out


def _flame_svg(f):
    return "".join('<path d="%s" fill="%s"></path>' % ("".join(f"M{x} {y}h1v1h-1z" for x, y in sorted(p)), c) for c, p in sorted(_flame_px(f).items()))


def flame(s, f=0, lines=False):
    g = ""
    if lines:
        d = "".join(f"M{i} 0V32M0 {i}H32" for i in range(33))
        g = f'<path d="{d}" stroke="white" stroke-opacity=".12" stroke-width=".04" fill="none"></path>'
    return f'<svg class="at-px" width="{s}" height="{s}" viewBox="0 0 32 32" shape-rendering="crispEdges" role="img" aria-label="Flame icon, frame {f + 1}">{_flame_svg(f)}{g}</svg>'


def _clock(s):
    return (f'<svg width="{s}" height="{s}" viewBox="0 0 32 32" style="flex:none" role="img" aria-label="Tide clock"><circle cx="16" cy="16" r="13" fill="var(--g-fog)" stroke="var(--g-route)" stroke-width="2"></circle>'
            '<path d="M3.500 18c3-2 5 1.500 8.300 0s5-1.500 8.300 0 5.500 1 8.400 0A13 13 0 0 1 3.500 18Z" fill="var(--g-deep)"></path><path d="M16 16V7" stroke="var(--g-route)" stroke-width="2" stroke-linecap="round"></path></svg>')


def _bell(s):
    return (f'<svg width="{s}" height="{s}" viewBox="0 0 32 32" style="flex:none" role="img" aria-label="Bell icon"><path d="M16 4c5.500 0 8 4 8 9v6l3 5H5l3-5v-6c0-5 2.500-9 8-9Z" fill="var(--g-flame)" stroke="var(--g-route)" stroke-width="2" stroke-linejoin="round"></path>'
            '<path d="M12 9c-1.500 2-1.500 5-1.500 8" stroke="var(--g-light)" stroke-width="2" fill="none" stroke-linecap="round"></path><circle cx="16" cy="27" r="2.500" fill="var(--g-route)"></circle></svg>')


def _mark(s, f=1):
    """The flame where the game shows it: in its ring."""
    i = round(s * .62)
    return (f'<span style="position:relative;display:inline-flex;width:{s}px;height:{s}px;border-radius:50%;background:color-mix(in srgb,var(--g-deep) 46%,black);align-items:center;justify-content:center;flex:none"><svg class="lp-a" style="left:0;top:0" width="{s}" height="{s}" viewBox="0 0 64 64" aria-hidden="true">'
            f'<circle cx="32" cy="32" r="27" fill="none" stroke="var(--g-flame)" stroke-width="4" stroke-linecap="round" stroke-dasharray="150 170" transform="rotate(-90 32 32)"></circle></svg>{flame(i, f)}</span>')


def asset_2d(**kw):
    # Let me do it myself.
    use(LANTERN)
    menu = '<div class="at-mn"><span>File</span><span>Edit</span><span>Select</span><span>Image</span><span>Effects</span><span>View</span><span>Window</span><span>Help</span><span class="grow"></span><span>32 × 32</span><span>1400%</span></div>'
    tl = '<div class="at-tl">' + ib("brush", "Pencil", on=True, size=24) + ib("minus", "Line", size=24) + ib("wand", "Select by colour", size=24) + ib("layers", "Fill", size=24) + ib("target", "Pick a colour", size=24) + ib("compare", "Mirror", size=24) + "</div>"
    see = ('<span class="lp-a" style="left:16px;top:16px">' + his("In the game, dusk and night", '<span style="display:flex;gap:2px;position:absolute;inset:0">' + "".join(f'<span style="position:relative;flex:1;overflow:hidden">{shot(p, 112, 118, x, y, .8, alt="", style="")}<span class="lp-a" style="left:8px;bottom:8px">{_mark(46)}</span></span>' for p, x, y in (("narrows", 545, 400), ("night", 500, 370))) + "</span>", 232, 118, "At its real size, on the brightest and the darkest picture of the game", "lts") + "</span>")
    cx = f'<span class="lp-a" style="left:{14 * 21}px;top:{14 * 9}px;width:14px;height:14px;box-shadow:0 0 0 1.500px white,0 0 0 3px black"></span>'
    canvas_ = f'<div class="grow" style="position:relative;display:flex;align-items:center;justify-content:center;background:var(--fr);min-height:0">{see}<div class="at-chk" style="position:relative;box-shadow:0 0 0 1px var(--ce);margin-left:120px">{flame(448, 1, lines=True)}{cx}</div></div>'
    pal = ["--g-light", "--g-flame", "--g-heat", "--g-route", "--g-sand", "--g-fog", "--g-sea", "--g-deep", "--g-grass", "--g-rock"]
    lay = lambda n, on=False: f'<div class="at-ol {"on" if on else ""}">{ic("layers", 13)}{n}<span class="r">{ic("eye", 13)}</span></div>'
    side = ('<div class="at-ps" style="width:212px"><div class="at-ph">Palette</div><div class="row wrap" style="gap:10px;padding:12px">' + "".join(f'<span class="at-sw{" on" if c == "--g-flame" else ""}" style="background:var({c})" title="From the look book"></span>' for c in pal) + "</div>"
            '<div class="at-ph" style="border-top:1px solid var(--bd)">Layers</div><div style="padding:4px 0">' + lay("Core") + lay("Body", True) + lay("Edge") + "</div>"
            '<div class="at-ph" style="border-top:1px solid var(--bd)">Preview</div><div style="flex:1;display:flex;align-items:center;justify-content:center;gap:20px;min-height:0">' + flame(96, 1) + flame(32, 1) + "</div></div>")
    fr = lambda i: f'<span class="col g4" style="align-items:center"><span class="at-pv" style="width:60px;height:60px;{"box-shadow:inset 0 0 0 2px var(--ac)" if i == 1 else ""}">{flame(48, i)}</span><span>{i + 1}</span></span>'
    frames = ('<div class="at-tm"><div class="row" style="padding:0 10px;height:26px;border-bottom:1px solid var(--bd);background:var(--el)"><b class="b">Flicker</b><span class="grow"></span>' + ic("back", 12) + ic("play", 12, "color:var(--fg)") + ic("right", 12) + '<span style="margin-left:8px">8 FPS</span></div>'
              f'<div class="row g12" style="padding:10px">{"".join(fr(i) for i in range(4))}</div></div>')
    t = tool("Pixelorama 1.2", "flame.pxo", menu + f'<div style="flex:1;min-height:0;display:flex">{tl}<div class="col grow" style="min-height:0">{canvas_}{frames}</div>{side}</div>', who="you", waits="D", state="Not saved yet",
             tools=ib("undo", "Leave the file as the Designer had it", size=24) + ib("clock", "Revisions of this file", size=24))
    d = L.deck(tip_(btn("Give It Back", "p", href="DesignHud.dc.html", icon="back"), "The Designer looks at what you changed, and goes on from there"), L.voice("D", "I wait. When you save, it is in the game."))
    return page("2d", f'<div class="lp-bl">{t}</div>', d, **kw)


# ---------------------------------------------------------------- 7 something new, found
ASK = "A mossy rock, like the ones on Home Rock"
ROCKS = [  # library, licence, how it fits, what the Lead says, the rock
    ("Quaternius", "CC0", "", "It is free, and it has the look. This is the one I would take.", dict(seed=33, sub=2, moss=.70)),
    ("Kenney", "CC0", "", "It is free. Sharper than the rocks you have.", dict(seed=7, sharp=.9, moss=.62)),
    ("KayKit", "CC0", "", "It is free. So flat that the Keeper can stand on it.", dict(seed=8, size=(1.15, .46, .85), moss=.72)),
    ("Poly Pizza", "CC BY", "", "It is free if we name its maker. I add the name to the credits.", dict(seed=3, moss=.50)),
    ("Poly Haven", "CC0", "Too real", "It is made to look like a photo. Beside the Keeper it looks wrong.", dict(seed=21, sub=3, size=(1.1, .7, .85), rough=.24, moss=.25))]


def asset_library(**kw):
    # Which one?
    use(LANTERN)
    z, cx, cy = 2.05, 560, 420
    at = lambda x, y: (W / 2 + (x - cx) * z, H / 2 + (y - cy) * z)
    ground = shot("gull", W, H, cx, cy, z, alt="The second step of Gull Steps: the Keeper beside the place for the rock", style="position:absolute;left:0;top:0")
    rx, ry = at(530, 418)
    model = lambda kw_: [("Rock", rock_faces(**kw_))]
    bigs, thumbs, says = [], "", ""
    for i, (lib, lic, off, line, r) in enumerate(ROCKS, 1):
        s = parts_svg(model(r), 24, 14)
        x0, y0, x1, y1 = _box_of(s)
        if off:  # photographed stone: grain in every face
            s = '<defs><filter id="atgn" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".22" numOctaves="4" seed="4" result="n"></feTurbulence><feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.5 0 0 0 -.52" result="g"></feColorMatrix><feComposite in="g" in2="SourceAlpha" operator="in" result="h"></feComposite><feMerge><feMergeNode in="SourceGraphic"></feMergeNode><feMergeNode in="h"></feMergeNode></feMerge></filter></defs><g style="filter:url(#atgn)">' + s + "</g>"
        bigs.append(on_stage(s, .84, round(rx), round(ry), label=f"The rock from {lib}, on the second step", shadow=(12, -2, (x1 - x0) * .50, 15)))
        warn = f'<span class="wt lp-tx lp-a" style="left:6px;top:6px;display:flex;gap:4px;align-items:center;font-size:12px;padding:3px 7px 3px 5px">{ic("warn", 12, "color:var(--wn)")}{off}</span>' if off else ""
        own = view(model(r), 24, 14, "100%", "100%", pad=.13).replace('<g class="at-p">', '<g class="at-p" style="filter:url(#atgn)">' if off else '<g class="at-p">')
        thumbs += (f'<label class="lp-sr at-ch" title="{line}">{radio("r", i, i == 1, lib)}<span class="p at-g0" style="height:116px">{own}{warn}</span>'
                   f'<span class="c"><span class="grow">{lib}</span><span class="m" title="{"Free. Its maker has to be named" if "BY" in lic else "Free for any use"}">{lic}</span></span></label>')
        says += f'<span class="at-o r{i}">{line}</span>'
    strip = f'<div class="lp-a" role="radiogroup" aria-label="Rocks found" style="left:20px;right:20px;bottom:20px;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px">{thumbs}</div>'
    pin_ = f'<span class="lp-pl" style="left:20px;top:12px;height:52px;padding:0 14px 0 4px;gap:12px;font-size:15px;font-weight:600"><span style="position:relative;display:block;width:66px;height:44px;border-radius:6px;overflow:hidden" title="What you pointed at: the rock on Home Rock">{shot("home", 66, 44, 757, 498, .62, alt="", style="")}</span>“{ASK}”<span style="display:flex;margin-right:-6px">{ib("mic", "Say it another way")}</span></span>'
    d = L.deck(tip_(btn("Put It There", "p", href="WorldAgent.dc.html", key="↵"), "It goes into the game, on the second step. You can undo it"), L.voice("L", says),
               tip_(btn("None of These", "sc", href="AssetGenerate.dc.html", icon="sparkle"), "Have new ones made, from your words"))
    tools = ib("gear", "Which libraries are searched", size=24, href="SetLibraries.dc.html")
    return page("library", f'<div class="at-sg">{ground}{swap("r", bigs)}{strip}{pin_}</div>', d, tools=tools, **kw)


# ---------------------------------------------------------------- 8 something new, made
def asset_generate(**kw):
    # Which of these comes closest?
    use(LANTERN)
    made = [dict(seed=14, sub=3, size=(1.15, .52, .9), moss=.85, rough=.13), dict(seed=33, sub=3, size=(1.15, .56, .9), moss=.90, rough=.16), dict(seed=21, sub=3, size=(1.2, .46, .95), moss=.80, rough=.15)]
    cols, hh = "", 470
    who = parts_svg(_keeper_parts(n=36), 14, 12, fine=True)

    def beside(r, soft=False):  # the rock, and the Keeper behind it: how large it is
        s = parts_svg([("Rock", rock_faces(**r))], 24, 14, fine=True)
        q = ' style="opacity:.6;filter:blur(5px) saturate(.7)"' if soft else ""
        return (f'<svg class="at-m" role="img" aria-label="A rock made from your words, beside the Keeper" width="100%" height="100%" viewBox="-166 -212 344 394" preserveAspectRatio="xMidYMid meet"><ellipse class="at-sh" cx="-62" cy="4" rx="62" ry="11"></ellipse><g transform="translate(-72 0)">{who}</g><g{q}><ellipse class="at-sh" cx="26" cy="96" rx="140" ry="22"></ellipse><g transform="translate(20 92) scale(1.12)">{s}</g></g></svg>')
    for i, r in enumerate(made, 1):
        if i == 3:  # still being made: its picture is there, its shape is not
            pic_ = f'<span style="position:absolute;inset:0">{beside(r, True)}</span><span class="lp-pl" style="left:54%;top:68%;transform:translate(-50%,-50%);height:34px;padding:0 12px;gap:8px;font-size:13px" title="The picture is made. Its shape is made from the picture now"><span class="at-spn"></span>about 40 s</span>'
            cols += f'<div class="lp-sr" style="padding:4px"><span class="p at-g0" style="height:{hh}px">{pic_}</span></div>'
        else:
            cols += (f'<label class="lp-sr at-ch" style="padding:4px" title="Rough: a sketch, not yet a thing for the game">{radio("m", i, i == 2, f"Rock {i}")}<span class="p at-g0" style="height:{hh}px">{beside(r)}</span></label>')
    row = f'<div class="lp-a" role="radiogroup" aria-label="Rocks made for you" style="left:20px;right:20px;top:84px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px">{cols}</div>'
    said = f'<span class="lp-pl" style="left:20px;top:12px;height:52px;padding:0 14px 0 4px;gap:12px;font-size:15px;font-weight:600"><span class="at-g0" style="position:relative;display:block;width:66px;height:44px;border-radius:6px;overflow:hidden" title="The rock from the library, to start from">{view([("R", rock_faces(**ROCKS[0][4]))], 24, 14, 66, 44, pad=.1)}</span>“Like this, but flatter, with more moss”<span style="display:flex;margin-right:-6px">{ib("mic", "Say it another way")}</span></span>'
    # what it still takes to be a thing in the game
    arrow = f'<span style="color:var(--f3);display:flex">{ic("right", 16)}</span>'
    st = lambda pic_, words, tip, on=False: f'<span class="row" style="gap:10px;font-size:13px;{"font-weight:600" if on else ""}" title="{tip}"><span class="at-g0" style="position:relative;display:block;width:88px;height:58px;border-radius:6px;overflow:hidden;{"box-shadow:0 0 0 2px var(--ac)" if on else ""}">{pic_}</span><span>{words}</span></span>'
    pick = made[1]
    wire = view([("R", rock_faces(**{**pick, "moss": 0}))], 24, 18, 88, 58, pad=.1)
    light = view([("R", rock_faces(**{**pick, "sub": 2}))], 24, 18, 88, 58, pad=.1)
    stood = shot("gull", 88, 58, 490, 380, .55, alt="", style="", inner=f'<span class="lp-a" style="left:43px;top:31px">{view([("R", rock_faces(**{**pick, "sub": 2}))], 24, 14, 32, 18, pad=0)}</span>')
    way = (f'<div class="lp-pl" style="left:20px;right:20px;bottom:20px;height:82px;padding:0 20px;justify-content:space-between" role="group" aria-label="What it takes">{st(wire, "You choose a sketch", "48,000 triangles: twenty times too heavy for the game", True)}{arrow}'
           f'{st(light, "The 3D artist rebuilds it", "In Blender, within 2,400 triangles. The agents check it before you see it")}{arrow}{st(stood, "You see it in the game", "On the second step of Gull Steps. Keep it or not")}</div>')
    d = L.deck(tip_(btn("Rebuild This One", "p", key="↵", href="Main.dc.html"), "The 3D artist starts when the lamp is done"), L.voice("L", "A sketch, too heavy for the game. Rebuilding takes about 15 min."),
               ib("server", "Finer edges, made on atlas: too big for this Mac", href="TooBig.dc.html").replace('class="ib"', 'class="ib f"'), L.say("Not quite? Say it", 280))
    tools = ib("cpu", "Made on this Mac, with FLUX.2 klein and TripoSR", size=24, href="SetTools.dc.html") + ib("clock", "Everything made before", size=24)
    return page("generate", f'<div class="at-sg">{row}{said}{way}</div>', d, tools=tools, **kw)


SCREENS = [
    S("Assets", "Everything the game is made of", assets_all(), "assets"),
    S("AssetBoat", "The rowing boat: point at a part of it", asset_boat(), "assets"),
    S("AssetBlender", "Take the controls: the boat in Blender", asset_blender(), "assets"),
    S("AssetLamp", "Watch the 3D artist at the lamp", asset_lamp(), "assets"),
    S("AssetKeeper", "The Keeper, and how he moves", asset_keeper(), "assets"),
    S("Asset2D", "Take the controls: the flame in Pixelorama", asset_2d(), "assets"),
    S("AssetLibrary", "Something new: found, and tried in its place", asset_library(), "assets"),
    S("AssetGenerate", "Something new: made from your words", asset_generate(), "assets"),
]
