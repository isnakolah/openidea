"""Design: what Lantern Tide should look, read and sound like before it is made. Seven screens, each with the thing itself in front.

  DesignBible       the look book is the game with its rules written on it. One rule is pointed at; the Lead says what a change touches
  DesignLooks       9 December: three looks of one place, and the mixes between them, flipped in place
  DesignBoard       the wall for one place: what he liked, and where in the place it belongs. Take the Controls leads to the paint
  DesignPaint       his own hands: Krita over the picture of the game
  DesignStory       the letter as the Keeper reads it, and the whole story as six pictures. The lines can be typed in
  DesignStoryboard  the opening as pencil frames, one of them being drawn
  DesignHud         the interface on the game, as five kinds of player see it

s_loop draws flame() and tide() from here while this module draws with its parts, so SCREENS is made only when somebody asks for it (__getattr__ at the end)."""
import math
import re

import kit
from kit import *

USES = ["s_work", "s_assets", "s_loop"]
kit.P.setdefault("heart", "M8 13.500C3 10 1.800 7.800 1.800 5.700a3 3 0 0 1 6.200-1.400 3 3 0 0 1 6.200 1.400C14.200 7.800 13 10 8 13.500Z")


# ---------------------------------------------------------------- the game's own two marks. s_loop and the pictures of others use them
_n = [0]
DISC = "color-mix(in srgb,var(--g-deep) 38%,black)"


def flame(level, s=64):
    """How much flame is left. A ring that empties, a flame that shrinks, and a hollow flame when it is out."""
    c = 2 * math.pi * 27
    fl = "M32 14c2 8 12 12 12 23a12 12 0 0 1-24 0c0-6 4-8 5-13c3 2 4 4 4 7c3-4 5-9 3-17Z"
    out = f'<circle cx="32" cy="32" r="31" fill="{DISC}" opacity=".86"></circle><circle cx="32" cy="32" r="27" fill="none" stroke="white" stroke-opacity=".28" stroke-width="4"></circle>'
    if level > 0:
        k = .62 + .38 * level
        out += (f'<circle cx="32" cy="32" r="27" fill="none" stroke="var(--g-flame)" stroke-width="4" stroke-linecap="round" stroke-dasharray="{c * level:.1f} {c:.1f}" transform="rotate(-90 32 32)"></circle>'
                f'<g transform="translate({32 - 32 * k:.1f} {48 - 48 * k:.1f}) scale({k:.2f})"><path d="{fl}" fill="var(--g-flame)" stroke="var(--g-light)" stroke-width="2"></path><path d="M32 47a6 6 0 0 1-5-9c2 1 4-2 4-5c4 3 7 6 7 9a6 6 0 0 1-6 5Z" fill="var(--g-light)"></path></g>')
    else:
        out += f'<path d="{fl}" fill="none" stroke="white" stroke-width="2.200" stroke-dasharray="4 3"></path><path d="M18 46L46 18" stroke="white" stroke-width="3" stroke-linecap="round"></path>'
    word = "out" if level <= 0 else f"{round(level * 100)} percent left"
    return f'<svg width="{s}" height="{s}" viewBox="0 0 64 64" role="img" aria-label="Flame, {word}">{out}</svg>'


def tide(state, s=64):
    """The tide clock: how high the water is, which way it goes, and the bell when the bar is about to flood."""
    _n[0] += 1
    u = f"dgt{_n[0]}"
    lv, turn = {"falling": (42, .22), "rising": (32, .48), "bell": (26, .644)}[state]
    out = f'<defs><clipPath id="{u}"><circle cx="32" cy="32" r="24"></circle></clipPath></defs><circle cx="32" cy="32" r="31" fill="{DISC}" opacity=".9"></circle>'
    out += f'<g clip-path="url(#{u})"><path d="M4 {lv}q7-5 14 0t14 0t14 0t14 0V64H4Z" fill="var(--g-sea)"></path></g>'
    c = 2 * math.pi * 27.5
    out += (f'<circle cx="32" cy="32" r="27.5" fill="none" stroke="white" stroke-opacity=".28" stroke-width="3.500"></circle>'
            f'<circle cx="32" cy="32" r="27.5" fill="none" stroke="var(--g-sand)" stroke-width="3.500" stroke-dasharray="{c * 38 / 90:.1f} {c:.1f}" transform="rotate(30 32 32)"></circle>')
    an = math.radians(turn * 360 - 90)
    out += f'<circle cx="{32 + 27.5 * math.cos(an):.1f}" cy="{32 + 27.5 * math.sin(an):.1f}" r="4.500" fill="white" stroke="black" stroke-width="1.500"></circle>'
    if state == "bell":
        out += '<path d="M21 40q4-4 4-11q0-8 7-9q7 1 7 9q0 7 4 11ZM29 43a3 3 0 0 0 6 0" fill="white" stroke="black" stroke-width="1"></path><path d="M17 24q-3 6 0 12M47 24q3 6 0 12" fill="none" stroke="white" stroke-width="2.200" stroke-linecap="round"></path>'
    else:
        d = "M32 20v22M24 34l8 8l8-8" if state == "falling" else "M32 44V22M24 30l8-8l8 8"
        out += f'<path d="{d}" fill="none" stroke="black" stroke-opacity=".5" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"></path><path d="{d}" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>'
    word = {"falling": "water going down", "rising": "water coming up", "bell": "the bell rings, the bar floods in 10 seconds"}[state]
    return f'<svg width="{s}" height="{s}" viewBox="0 0 64 64" role="img" aria-label="Tide clock: {word}">{out}</svg>'


# ---------------------------------------------------------------- his own hands: paint
def _r(k):
    """The same small disorder every time."""
    v = math.sin(k * 12.9898 + 4.1) * 43758.5453
    return v - math.floor(v)


def stroke(pts, width, col, seed=1, wet=.8):
    """One quick stroke of a bristle brush: many hairs side by side that start and lift unevenly and run dry. wet: 0..1, how much paint."""
    n = max(5, round(width / 1.7))
    out = f'<path d="{kit._spline(pts, closed=False)}" fill="none" stroke="{col}" stroke-width="{width * .7:.1f}" stroke-linecap="round" stroke-linejoin="round" opacity="{.62 * wet:.2f}"></path>'
    for k in range(n):
        q = seed * 31 + k
        off = (k / (n - 1) - .5) * width
        line = []
        for i, (x, y) in enumerate(pts):
            a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
            ln = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
            w = off * (.72 + .5 * math.sin(math.pi * (i + .5) / len(pts)) - .25 * i / len(pts)) + (_r(q * 7 + i) - .5) * 1.6
            line.append((x - (b[1] - a[1]) / ln * w, y + (b[0] - a[0]) / ln * w))
        start, end = 5 * _r(q), 100 - (2 + 26 * (1 - wet * .6) * _r(q + 9) ** 1.5)
        mid = start + (end - start) * (.55 + .3 * _r(q + 3))
        skip = 7 * _r(q + 5) * (1.2 - wet)
        tone = 100 - 13 * _r(q + 2)
        other = "white" if _r(q + 4) > .45 else "var(--g-route)"
        out += (f'<path d="{kit._spline(line, closed=False)}" pathLength="100" fill="none" stroke="color-mix(in srgb,{col} {tone:.0f}%,{other})" stroke-width="{width / n * (1.3 + 1.2 * _r(q + 6)):.1f}" '
                f'stroke-linecap="round" stroke-dasharray="{mid - start:.1f} {skip:.1f} {end - mid:.1f} 300" stroke-dashoffset="{-start:.1f}" opacity="{.34 + .42 * _r(q + 8):.2f}"></path>')
    return out


EXTRA_CSS = """
.dg-w{display:none}.dg-r{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.app:has(#g1:checked) .g1,.app:has(#g2:checked) .g2,.app:has(#g3:checked) .g3,.app:has(#g4:checked) .g4,.app:has(#g5:checked) .g5{display:block}
.dg-in{display:inline-flex}.dg-off{display:none}.app:has(#dgt:checked) .dg-in{display:none}.app:has(#dgt:checked) .dg-off{display:inline-flex}.app:has(#dgt:checked) div.dg-off,.app:has(#dgt:checked) svg.dg-off{display:block}
.dg-hand{position:relative;cursor:pointer}.dg-hand input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.dg-hand:has(:focus-visible){outline:2px solid var(--ac);outline-offset:2px}
.dg-hand span{align-items:center;gap:6px}.lp-dk .btn.dg-b{height:32px}
/* the look book */
.dg-rl{position:absolute;height:30px;padding:0 6px 0 10px;gap:8px;font-size:13px;font-weight:600;cursor:pointer}.dg-rl:hover{background:var(--el);color:var(--fg)}.dg-rl .av{width:18px;height:18px;font-size:11px;border-radius:4px;margin-left:3px}
.dg-rl.on{box-shadow:0 0 0 2px var(--ac),0 1px 5px rgba(0,0,0,.22)}
.dg-pal{position:absolute;left:20px;right:20px;bottom:16px;height:56px;display:flex;border-radius:8px;box-shadow:0 0 0 2px var(--is),0 1px 6px rgba(0,0,0,.35)}
.dg-pal label{position:relative;flex:1;cursor:pointer;color:var(--k)}.dg-pal label:first-child input,.dg-pal label:first-child{border-radius:7px 0 0 7px}.dg-pal label:last-child input,.dg-pal label:last-child{border-radius:0 7px 7px 0}
.dg-pal input{appearance:none;-webkit-appearance:none;border:0;padding:0;display:block;width:100%;height:56px;cursor:pointer;background:none;overflow:hidden}.dg-pal input::-webkit-color-swatch-wrapper{padding:0}.dg-pal input::-webkit-color-swatch{border:0;border-radius:0}
.dg-pal span{position:absolute;left:10px;bottom:7px;font-size:12px;line-height:16px;font-weight:600;pointer-events:none}.dg-pal svg{position:absolute;right:9px;top:9px;opacity:.5;pointer-events:none}.dg-pal label:hover svg{opacity:1}.dg-pal label:hover{box-shadow:0 0 0 3px var(--ac);z-index:1}.dg-pal label:has(:focus-visible){box-shadow:0 0 0 3px var(--ac);z-index:1}
.dg-sp{position:absolute;opacity:0;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;box-shadow:0 0 0 3px var(--ac),0 0 0 5px white,inset 0 0 0 1.500px white;pointer-events:none}
.dg-to{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.dg-to a{display:block;color:var(--fg);font-size:12px;line-height:16px}.dg-to a:hover{color:var(--fg)}.dg-to .p,.dg-ph>.p{background:none}.dg-to .p{position:relative;display:block;height:72px;border-radius:6px;overflow:hidden;margin-bottom:4px}.dg-to a:hover .p{box-shadow:0 0 0 2px var(--ac)}
.dg-cr .lp-3{grid-template-columns:122px max-content 1fr;gap:8px}.dg-cr .lp-3>button{justify-content:center}
/* the versions of a thing, flipped in place: as on GameCompare */
.dg-v{position:absolute;display:flex;gap:12px}.dg-v label{display:block;width:132px;cursor:pointer;position:relative}.dg-v .p{display:block;position:relative;width:132px;height:88px;border-radius:7px;overflow:hidden;box-shadow:0 0 0 2px white,0 1px 6px rgba(0,0,0,.35)}
.dg-v label:has(:checked) .p{box-shadow:0 0 0 3px var(--ac),0 0 0 5px white}.dg-v label:has(:focus-visible) .p{outline:2px solid var(--ac);outline-offset:6px}
.dg-v .n{position:absolute;left:6px;top:6px;width:20px;height:20px;border-radius:5px;background:var(--is);color:var(--fg);font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}.dg-v label:has(:checked) .n{background:var(--ac);color:white}
.dg-v .c{position:absolute;left:0;right:0;bottom:0;padding:16px 8px 5px;color:white;font-size:13px;line-height:17px;font-weight:600;background:linear-gradient(transparent,rgba(12,24,34,.78))}
.dg-v .bad{position:absolute;right:6px;top:6px;width:20px;height:20px;border-radius:50%;background:var(--is);color:var(--dg);display:flex;align-items:center;justify-content:center}
.dg-full{position:absolute!important;left:0;top:0;width:1312px;height:698px;overflow:hidden}
.dg-mx{position:relative;height:24px;margin-top:10px}.dg-mx u{position:absolute;left:66px;right:66px;top:10px;height:4px;border-radius:2px;background:white;box-shadow:0 1px 4px rgba(0,0,0,.45)}
.dg-mx label{position:absolute;top:0;width:28px;height:24px;margin-left:-14px;display:flex;align-items:center;justify-content:center;cursor:pointer}.dg-mx i{width:12px;height:12px;border-radius:50%;background:white;box-shadow:0 1px 4px rgba(0,0,0,.5)}
.app:has(#g1:checked) .m1 i,.app:has(#g2:checked) .m2 i,.app:has(#g3:checked) .m3 i,.app:has(#g4:checked) .m4 i,.app:has(#g5:checked) .m5 i{width:22px;height:22px;background:var(--ac);box-shadow:0 0 0 3px white,0 1px 5px rgba(0,0,0,.5)}
.dg-lp{position:absolute;width:168px;height:168px;border-radius:50%;overflow:hidden;box-shadow:0 0 0 4px white,0 3px 14px rgba(0,0,0,.4)}
/* the wall */
.dg-wall{position:relative;flex:1;min-height:0;overflow:hidden;background:radial-gradient(760px 520px at 47% 42%,color-mix(in srgb,var(--g-light) 30%,transparent),transparent 76%),linear-gradient(color-mix(in srgb,var(--g-sand) 40%,var(--g-rock)),color-mix(in srgb,var(--g-rock) 78%,var(--g-deep)))}
.dg-ph{position:absolute;display:block;padding:6px;background:white;border-radius:3px;box-shadow:0 2px 3px rgba(40,24,10,.25),0 8px 20px rgba(40,24,10,.28);color:black}.dg-ph>.p{position:relative;display:block;overflow:hidden}.dg-ph:hover,.dg-ph:focus-visible{outline:3px solid var(--ac);outline-offset:0;z-index:3}
.dg-ph .lp-nm{opacity:0;left:50%;top:-32px;transform:translateX(-50%);z-index:4}.dg-ph:hover .lp-nm,.dg-ph:focus-visible .lp-nm{opacity:1}
.dg-no{position:absolute;width:26px;height:26px;border-radius:50%;background:var(--is);color:var(--fg);font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.4)}
.dg-ht{position:absolute;right:-10px;bottom:-10px;width:30px;height:30px;border-radius:50%;background:var(--is);color:var(--dg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.35)}.dg-ht svg{fill:currentColor}
.dg-hw{font-family:"Excalifont","Virgil","Bradley Hand","Segoe Print",cursive;font-size:15px;line-height:20px;font-weight:600}
.dg-nt{position:absolute;padding:14px 14px 16px;color:black;background:color-mix(in srgb,var(--g-light) 88%,white);box-shadow:0 2px 3px rgba(40,24,10,.22),0 6px 14px rgba(40,24,10,.22)}
.dg-bw{position:relative;display:block;width:64px;height:42px;border-radius:6px;overflow:hidden;box-shadow:0 0 0 2px var(--is),0 1px 6px rgba(0,0,0,.3)}.dg-bw:hover{box-shadow:0 0 0 2px var(--ac),0 1px 6px rgba(0,0,0,.3)}
.dg-dr{position:absolute;width:190px;height:88px;border-radius:6px;border:2px dashed rgba(255,255,255,.75);color:white;font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;text-shadow:0 1px 2px rgba(40,24,10,.6)}.dg-dr:hover{background:rgba(255,255,255,.16)}
/* his own hands: Krita */
.dg-kr{flex:1;min-height:0;display:flex}.dg-dk{flex:none;background:var(--is);display:flex;flex-direction:column;gap:8px;padding:12px;font-size:12px;line-height:18px}
.dg-br{display:block;border-radius:6px;box-shadow:inset 0 0 0 1px var(--bd)}.dg-br.on{background:var(--sel);box-shadow:inset 0 0 0 2px var(--lk)}
.dg-sw{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.dg-sw button{height:36px;border-radius:6px}.dg-sw .on{outline:2px solid var(--lk);outline-offset:2px}
.dg-ly{display:flex;align-items:center;gap:8px;height:44px;padding:0 6px;border-radius:6px}.dg-ly.on{background:var(--sel)}.dg-ly>.th{width:44px;height:30px;border-radius:3px;overflow:hidden;position:relative;flex:none;background:var(--ce)}
/* the letter */
.dg-pp{position:absolute;color:rgb(58,38,22);background:radial-gradient(130% 90% at 30% 20%,rgb(255,249,230),rgb(247,231,192) 62%,rgb(228,203,154));box-shadow:0 1px 2px rgba(50,28,10,.4),0 14px 34px rgba(30,18,8,.42)}
.dg-pp p{position:relative;transform-origin:0 0;transform:scale(1.5)}.dg-pp [contenteditable]{display:block;text-wrap:balance;border-radius:3px;outline:0;cursor:text}.dg-pp [contenteditable]:hover{background:color-mix(in srgb,var(--ac) 14%,transparent)}.dg-pp [contenteditable]:focus{background:color-mix(in srgb,var(--ac) 14%,transparent);box-shadow:0 0 0 1.500px var(--ac)}
.dg-be{position:absolute;display:block;color:white;border-radius:8px;box-shadow:0 0 0 2px white,0 1px 6px rgba(0,0,0,.4);overflow:hidden}.dg-be:hover{color:white;box-shadow:0 0 0 3px var(--ac),0 0 0 5px white}.dg-be.on{box-shadow:0 0 0 3px var(--ac),0 0 0 5px white}
.dg-be .c{position:absolute;left:0;right:0;bottom:0;padding:18px 9px 6px;font-size:13px;line-height:17px;font-weight:600;background:linear-gradient(transparent,rgba(12,24,34,.8))}
.dg-be .k{position:absolute;right:6px;top:6px;width:20px;height:20px;border-radius:50%;background:var(--is);color:var(--ok);display:flex;align-items:center;justify-content:center}
/* the opening */
.dg-fr{position:relative;overflow:hidden;background:rgb(246,241,230)}.dg-fr .skt{gap:0}.dg-fr .pp0{border-radius:0;box-shadow:none}
.dg-rf{position:absolute;overflow:hidden;box-shadow:0 0 0 6px white,0 10px 30px rgba(20,14,8,.4)}
.dg-fs{position:absolute;left:20px;right:20px;display:flex;gap:4px}.dg-fs>*{position:relative;display:block;height:88px;border-radius:5px;overflow:hidden;color:black;background:white}.dg-fs>*:hover{box-shadow:0 0 0 3px var(--ac)}.dg-fs>.on{box-shadow:0 0 0 3px var(--ac),0 0 0 5px white;z-index:1}
.dg-fs .n{position:absolute;left:5px;top:5px;min-width:20px;height:20px;border-radius:5px;background:var(--is);color:var(--fg);font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}.dg-fs .k{position:absolute;right:5px;top:5px;width:20px;height:20px;border-radius:50%;background:var(--is);color:var(--ok);display:flex;align-items:center;justify-content:center}
.dg-fs .ro .skt{opacity:.42}.dg-fs .f0{position:absolute;inset:0}
/* the interface */
.dg-sc{position:absolute;left:0;top:0;width:1312px;height:698px;overflow:hidden;transform-origin:50% 50%}
.dg-mk{position:absolute;display:block;line-height:0;transform-origin:var(--o);border-radius:50%;cursor:grab}.dg-mk::after{content:"";position:absolute;inset:-4px;border-radius:50%}.dg-mk:hover::after,.dg-mk:focus-visible::after{box-shadow:0 0 0 2px white,0 0 0 4px var(--ac)}
.dg-mk>.lp-nm,.dg-hi>.lp-nm{opacity:0;bottom:calc(100% + 10px);line-height:18px;pointer-events:none}.dg-mk:hover>.lp-nm,.dg-mk:focus-visible>.lp-nm,.dg-hi:hover>.lp-nm,.dg-hi:focus-visible>.lp-nm{opacity:1}
.dg-hi{position:absolute;left:50%;display:flex;align-items:center;gap:8px;padding:7px 14px 7px 10px;border-radius:8px;background:color-mix(in srgb,var(--g-deep) 38%,black);color:white;font-size:15px;line-height:20px;font-weight:600;white-space:nowrap;transform-origin:50% 100%;cursor:grab}.dg-hi:hover{box-shadow:0 0 0 1px white,0 0 0 2.500px var(--ac)}
.app:is(:has(#g3:checked),:has(#g4:checked)) .dg-sc{left:97px;width:1118px;transform:translateY(53px) scale(.72);border-radius:34px;box-shadow:0 0 0 26px rgb(28,30,34),0 0 0 28px rgb(78,82,90),0 34px 60px rgba(0,0,0,.5)}
.app:is(:has(#g3:checked),:has(#g4:checked)) .dg-gm{transform:translateX(-97px)}.app:is(:has(#g3:checked),:has(#g4:checked)) .dg-mk{scale:1.7}
.app:has(#g3:checked) .dg-hi{--s:3}.app:has(#g4:checked) .dg-hi{--s:5.500}.app:has(#g5:checked) .dg-sc{filter:grayscale(1)}
.app:has(#dgt:checked) .dg-mk::after,.app:has(#dgt:checked) .dg-hi{box-shadow:0 0 0 1.500px white,0 0 0 3px var(--ac)}
"""


# ---------------------------------------------------------------- small parts of these pages
_LOOP = ("W WO H Z OY SX SW FOOT OLD NEW KEEPER LAMP CALM bell close cut defs game_pic at_xy hot ring_on ringed join cursor face windows deck main_btn voice say three marks_ older shot keeper keeper_defs").split()


def _parts():
    """The loop's own parts, taken when the first screen is drawn: s_loop itself needs flame() and tide() from here."""
    import s_loop
    globals().update({k: getattr(s_loop, k) for k in _LOOP if k != "shot"}, shot=s_loop.shot)


SIZE = dict(deeplit=(800, 500), deepout=(800, 500), playtest=(1200, 700))
q_ = lambda s, old, new: s.replace(old, new, 1)


def cutout(key, w, h, cx, cy, z, inner="", alt="", style=""):
    """A piece of a picture, z px for each of its own, centred on (cx, cy)."""
    pw, ph = SIZE.get(key, (1200, 675))
    x, y = min(0, max(w - pw * z, w / 2 - cx * z)), min(0, max(h - ph * z, h / 2 - cy * z))
    return (f'<span style="position:relative;display:block;width:{w}px;height:{h}px;overflow:hidden;{style}">'
            f'{pic(key, alt, style=f"position:absolute;max-width:none;left:{x:.0f}px;top:{y:.0f}px;width:{pw * z:.0f}px;height:{ph * z:.0f}px")}{inner}</span>')


def full(key, z=1.0934, oy=20, alt=None, over="", look_="", cls=""):
    """A picture of the game that fills the stage."""
    im = pic(key, alt, style=f"position:absolute;max-width:none;object-fit:fill;left:0;top:{-oy}px;width:{1200 * z:.0f}px;height:{675 * z:.0f}px")
    return f'<span class="dg-full {"lkx " + look_ if look_ else ""} {cls}">{im}{over}</span>'


def glow(x, y, rx, ry, a=80, c="var(--g-light)"):
    return (f'<span style="position:absolute;pointer-events:none;mix-blend-mode:screen;left:{x - rx:.0f}px;top:{y - ry:.0f}px;width:{2 * rx}px;height:{2 * ry}px;background:radial-gradient(closest-side,color-mix(in srgb,{c} {a}%,transparent),'
            f'color-mix(in srgb,{c} {a * .5:.0f}%,transparent) 34%,color-mix(in srgb,{c} {a * .15:.0f}%,transparent) 68%,transparent)"></span>')


def page(sec, stage, deck_, tools="", card="", **kw):
    """The loop's frame on the Design tab: the thing, and one row under it."""
    main = tabs("design") + sections("design", sec, tools) + f'<div class="lp-b">{defs()}{stage}{deck_}{card}</div>'
    kw.setdefault("run", "up")
    kw.setdefault("places", place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))
    return app(main, right_on=None, **kw)


def plate(name, tip, how="", href="", icon=""):
    s = state(how, words=False) if how else ""
    i = ic(icon, 16, "color:var(--f2)") if icon else ""
    return f'<a class="lp-pl lp-at" href="{href}.dc.html" title="{tip}">{i}{name}{s}</a>' if href else f'<div class="lp-pl lp-at" title="{tip}">{i}{name}{s}</div>'


def atwork(k, text):
    """Who is at work here, and one line."""
    return f'<div class="lp-pl" style="left:20px;top:12px;height:48px;padding:0 16px 0 8px;gap:10px;font-size:15px;font-weight:600">{face(k, True)}{text}</div>'


def take(tip, back="Give It Back"):
    """His own hands, on the same screen: the switch between watching and doing."""
    return (f'<label class="btn sc dg-b dg-hand" title="{tip}"><input type="checkbox" id="dgt" aria-label="Take the controls"><span class="dg-in">{ic("mouse", 14)}Take the Controls</span><span class="dg-off">{ic("back", 14)}{back}</span></label>')


def pills(name, items, on, more=""):
    """Versions of the thing, flipped in place. items: (number of the state, name, picture, tooltip, extra)."""
    t = "".join(f'<label title="{tip}"><input class="dg-r" type="radio" name="{name}" id="g{i}"{" checked" if i == on else ""} aria-label="{t}"><span class="p">{p}<span class="n">{k + 1}</span>{x}<span class="c">{t}</span></span></label>'
                for k, (i, t, p, tip, x) in enumerate(items))
    return t + more


each = lambda f, n: "".join(f'<span class="dg-w g{i}">{f[i]}</span>' for i in n)


# ---------------------------------------------------------------- 1. the look book is the game, with its rules written on it
PALETTE = [("sand", "Dry sand", "Safe to walk", "black", (600, 385)), ("wet", "Wet sand", "Water is near", "black", (655, 402)), ("sea", "Shallows", "Up to the knee", "black", (610, 350)), ("deep", "Deep water", "Puts the flame out", "white", (690, 520)),
           ("grass", "Grass", "Tops of islands", "black", (900, 270)), ("rock", "Rock", "Sides of islands", "white", (880, 330)), ("fog", "Fog", "Far things", "black", (300, 230)), ("light", "Lamp light", "The lantern and what it lights", "black", (552, 377)),
           ("flame", "Flame orange", "Only what people made", "white", (800, 135))]


def bible(**kw):
    # What must everything in this game look like, and what happens if I change that?
    use(LANTERN)
    lx, ly = at_xy(552, 377)
    names = {"AR": "3D artist", "LV": "Level designer", "D": "Designer", "B1": "Builder 1", "SO": "Sound designer"}

    def rule(x, y, icon, text, who, tip, to=None, on=False):
        a = "".join(av(k) for k in who)
        ln = ""
        if to:
            (x0, y0), (x1, y1) = to
            ln = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><path d="M{x0} {y0}L{x1} {y1}" stroke="white" stroke-width="2"></path>'
                  f'<circle cx="{x1}" cy="{y1}" r="5" fill="none" stroke="white" stroke-width="2"></circle></svg>')
        t = f"{tip} Read by: {', '.join(names[k] for k in who)}"
        return f'{ln}<button class="lp-pl dg-rl" style="left:{x}px;top:{y}px" title="{t}">{ic(icon, 16, "color:var(--f2)")}{text}<span class="row" style="gap:0;margin-left:2px">{a}</span></button>'
    rules = (rule(424, 166, "eye", "Fog from 40 m", ("LV",), "Far islands go pale, so the next one always shows.", ((540, 196), (598, 232)))
             + rule(868, 552, "sun", "Low sun, long shadows", ("LV", "AR"), "The sun stands 12 degrees above the sea.", ((960, 552), (858, 478)))
             + rule(1078, 344, "user", "Orange: people made it", ("AR",), "Orange is for what people made: stripes, boat, brass.", ((1160, 344), (1122, 232)))
             + rule(196, 486, "cube", "Nothing thinner than 5 cm", ("AR",), "Thin things flicker at a distance.", ((412, 516), (441, 592)))
             + rule(24, 420, "layers", "3 materials at most", ("AR",), "Flat colour and one gradient. No photo textures.", ((110, 450), (128, 512))))

    def ruler(x, y0, y1, text, side, tip):
        lab = f"right:{W - x + 9}px;top:{(y0 + y1) / 2 - 11:.0f}px" if side == "l" else f"left:{x - 22}px;top:{y1 + 4}px"
        return (f'<svg class="lp-a" style="left:{x - 7}px;top:{y0:.0f}px;pointer-events:none" width="14" height="{y1 - y0:.0f}" aria-hidden="true"><path d="M1 1.500H13M1 {y1 - y0 - 1.5:.0f}H13M7 2V{y1 - y0 - 2:.0f}" stroke="black" stroke-opacity=".5" stroke-width="5"></path>'
                f'<path d="M1 1.500H13M1 {y1 - y0 - 1.5:.0f}H13M7 2V{y1 - y0 - 2:.0f}" stroke="white" stroke-width="2.200"></path></svg><button class="lp-tx lp-a" style="{lab};font-size:13px;line-height:17px;font-weight:600;white-space:nowrap" title="{tip}">{text}</button>')
    sizes = ruler(631, 438, 584, "1.9 m", "l", "The bell post is 1.9 m. Every size is held against the Keeper") + ruler(782, 418, 526, "1.7 m", "r", "The Keeper is 1.7 m. Every size is held against them")
    pal, spots = "", ""
    for i, (k, n, use_, ink, at_) in enumerate(PALETTE):
        px, py = at_xy(*at_)
        pal += f'<label class="c{i}" style="--k:{ink}" title="{n}. {use_}. Click to change it"><input type="color" value="#{HEX[k]}" aria-label="{n}, {use_}"><span>{n}</span>{ic("brush", 14)}</label>'
        spots += f'<span class="dg-sp s{i}" style="left:{px:.0f}px;top:{py:.0f}px"></span>'
    show = "<style>" + "".join(f".lp-st:has(.c{i}:hover) .s{i}{{opacity:1}}" for i in range(len(PALETTE))) + "</style>"
    pal = f'<div class="dg-pal" style="{kit._GL}" role="group" aria-label="The colours. Read by the 3D artist, the Level designer and the Designer">{pal}</div>'
    looks_ = "".join(f'<a class="lp-wn{" on" if k == "last" else ""}" href="DesignLooks.dc.html" title="{LOOKS[k]}{": chosen by you on 9 December" if k == "last" else ""}" aria-label="{LOOKS[k]}"><span class="p">{look("home", k, alt="", style="width:64px;height:42px")}</span></a>' for k in ("last", "blue", "fog"))
    looks_ = f'<div class="lp-ws" style="left:142px" role="group" aria-label="The three looks you chose from">{looks_}</div>'
    over = (sizes + rules + spots + join(752, 328, lx, ly) + ring_on(LAMP) + pal)
    # the rule he points at
    lit = "color-mix(in srgb,var(--g-light) 78%,white);--k:var(--g-flame)"
    chip_ = f'<span class="lp-ch"><span class="p">{cutout("narrows", 32, 22, 552, 377, .8)}</span>One flame</span>'
    comp = (f'<div class="lp-cp" role="group" aria-label="Say how the rule should change">{chip_}<div class="row g6"><span class="grow" style="font-size:15px;line-height:20px;padding-left:4px">The bell may glow too.<span style="display:inline-block;width:1px;height:17px;background:var(--fg);vertical-align:-3px;margin-left:1px"></span></span>'
            f'{ib("mic", "Hold to talk")}{btn("Send", "p", href="GameCompare.dc.html", key="↵")}</div></div>')
    tw = 122
    to = [("The bell", close(tw, 72, lit, ppm=52, at=(.24, 1.42)) + glow(74, 38, 54, 46, 90), "It becomes the second light on the bar", "GameCompare"),
          ("The far lamp", cutout("night", tw, 72, 662, 170, .42), "It is no longer the only light you walk toward", "WorldLight"),
          ("Dark water", cutout("deepout", tw, 72, 385, 270, .34), "With the lantern out, the bell would still show the way", "GameXray")]
    tiles = "".join(f'<a href="{h}.dc.html" title="{t}"><span class="p">{p}</span>{n}</a>' for n, p, t, h in to)
    read = "".join(av(k, True) for k in ("AR", "LV", "D", "B1"))
    card = (f'<section class="lp-cd dg-cr" style="left:674px;top:14px;width:404px" aria-label="The rule: one flame"><div class="hdr"><b>One flame</b><span class="row" style="gap:3px;margin-left:2px" title="Read by: 3D artist, Level designer, Designer, Builder 1">{read}</span><span class="grow"></span>'
            f'<span class="row" style="gap:0;margin-right:-6px">{ib("clock", "This rule since 9 December: never changed")}{ib("x", "Close (esc)")}</span></div>{comp}'
            f'<div class="lp-rd">{av("L")}<p class="grow">This touches three things.</p></div><div class="dg-to">{tiles}</div>'
            + three(("heart", "Keep for good", "A promise: whatever breaks it does not get into your game"), ("brush", "Only while it rings", "The rule stays, with one exception"), ("ask", "Why one?", "Ask the Lead. Nothing is changed")) + "</section>")
    held = marks_(("brush", "fail", "On the palette: Failed. 3 assets use colours that are not in the look book. Open Assets to see them", 3), ("cube", "pass", "Inside the triangle budget: Passed. The fullest is the rowing boat, 4,820 of 6,000"),
                  ("image", "pass", "Textures of 1024 px or smaller: Passed"))
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc"), f'<a href="Assets.dc.html" style="color:var(--fg)" title="Is everything held to the look book?">{held}</a>', voice("L", "Three assets are off the palette."))
    st = f'<div class="lp-st">{show}{game_pic(W, 0, NEW)}{over}{plate("Last light", "The look you chose on 9 December. Everyone who makes something reads this page first")}{looks_}</div>'
    return page("direction", st, d, ib("compare", "The three looks, as you chose between them", size=24, href="DesignLooks.dc.html") + ib("clock", "What changed in the look book", size=24), card=card, **kw)


# ---------------------------------------------------------------- 2. three looks of one place
DAY9 = dict(LANTERN, needs="DesignLooks.dc.html")


def looks(**kw):
    # Which of these is my game?
    use(DAY9)
    soft = lambda k, a: f'<span class="dg-full" style="opacity:{a}">{full("home", look_=k, alt="")}</span>'
    # g1 blue, g2 blue and last, g3 last, g4 last and fog, g5 fog
    # where the light ends on the near hill the picture has teeth: the same picture, softened, along that line only
    line_ = "%3Csvg xmlns='http://www.w3.org/2000/svg' width='1312' height='698'%3E%3Cdefs%3E%3Cfilter id='b' x='-10%25' y='-60%25' width='120%25' height='220%25'%3E%3CfeGaussianBlur stdDeviation='4'/%3E%3C/filter%3E%3C/defs%3E%3Cpath d='M440 412C500 420 540 420 580 414C640 404 700 398 800 392' fill='none' stroke='white' stroke-width='24' stroke-linecap='round' filter='url(%23b)'/%3E%3C/svg%3E"
    mend = lambda k: f'<span class="dg-full" style="-webkit-mask-image:url(&quot;data:image/svg+xml,{line_}&quot;);mask-image:url(&quot;data:image/svg+xml,{line_}&quot;)"><span class="dg-full" style="filter:blur(6px)">{full0("home", look_=k, alt="")}</span></span>'
    full0 = globals()["full"]
    full = lambda key, look_="", alt=None: f'<span class="dg-full">{full0(key, look_=look_, alt=alt)}{mend(look_)}</span>'
    views = {1: full("home", look_="blue"), 2: full("home", look_="last") + soft("blue", .5), 3: full("home", look_="last"), 4: full("home", look_="last") + soft("fog", .55), 5: full("home", look_="fog")}
    th = lambda k: look("home", k, alt="", style="position:absolute;inset:0")
    items = [(1, "Blue hour", th("blue"), "Cold, quiet, lonely. $26, 2 days. Press 1", ""), (3, "Last light", th("last"), "Warm, low, watchful. $31, 3 days. Press 2", ""), (5, "Morning fog", th("fog"), "Pale, soft, uncertain. $18, 2 days. Press 3", "")]
    stops = "".join(f'<label class="m{i}" style="left:{66 + k * 72}px" title="{t}">' + (f'<input class="dg-r" type="radio" name="look" id="g{i}" aria-label="{t}">' if i in (2, 4) else f'<input class="dg-r" type="radio" name="look2" aria-label="{t}" disabled>') + "<i></i></label>"
                    for k, (i, t) in enumerate(((1, "Blue hour"), (2, "Half blue hour, half last light"), (3, "Last light"), (4, "Half last light, half morning fog"), (5, "Morning fog"))))
    stops = re.sub(r'<label class="m([135])"([^>]*)><input[^>]*>', r'<label for="g\1" class="m\1"\2>', stops)
    pick = f'<div style="position:absolute;right:20px;bottom:14px"><div class="dg-v" style="position:relative" role="radiogroup" aria-label="Three looks. Flip with 1, 2 and 3">{pills("look", items, 3)}</div><div class="dg-mx" title="Drag between two to mix them"><u></u>{stops}</div></div>'
    # the test: can you see where the sand gets wet?
    lens = lambda k: look("narrows", k, alt="", style="position:absolute;left:-1041px;top:-640px;width:2160px;height:1215px")
    ltest = {1: lens("blue"), 2: lens("last") + f'<span style="position:absolute;inset:0;opacity:.5">{lens("blue")}</span>', 3: lens("last"), 4: lens("last") + f'<span style="position:absolute;inset:0;opacity:.55">{lens("fog")}</span>', 5: lens("fog")}
    no = "<span class='row g6'>" + '<span class="lp-mk"><span class="no" role="img" aria-label="Did not run">' + ic("minus", 10) + "</span></span>Did not run</span>"
    res = {1: f'1.6 to 1{verdict("fail")}', 2: no, 3: f'3.1 to 1{verdict("pass")}', 4: no, 5: f'2.2 to 1{verdict("pass")}'}
    test = (f'<div class="dg-lp" style="left:28px;bottom:58px">{each(ltest, range(1, 6))}</div><div class="lp-pl" style="left:20px;bottom:18px;height:32px;padding:0 12px;gap:8px;font-size:13px;font-weight:600" title="Wet sand against dry sand, from 30 m. At least 2 to 1 is needed: reading the water is what this game is about">'
            f'Wet sand{"".join(f"<span class={chr(34)}dg-w g{i}{chr(34)}><span class={chr(34)}row g6{chr(34)}>{res[i]}</span></span>" for i in range(1, 6))}</div>')
    z, oy = 1.0934, 20

    def pt(name, pts, side="top"):
        """Something of this picture he can point at."""
        import s_loop
        keep = s_loop.Z, s_loop.OY
        s_loop.Z, s_loop.OY = z, oy
        try:
            return hot(name, pts, 0, side=side)
        finally:
            s_loop.Z, s_loop.OY = keep
    things = (pt("The sky", [(60, 60), (560, 60), (560, 190), (60, 190)]) + pt("The lit windows", [(394, 312), (456, 312), (456, 331), (394, 331)]) + pt("The lamp", [(640, 88), (690, 118), (690, 156), (626, 156), (626, 118)], "left")
              + pt("The sea", [(880, 430), (1180, 430), (1180, 560), (800, 560)]) + pt("The rowing boat", [(311, 572), (350, 554), (430, 550), (494, 564), (496, 598), (420, 624), (340, 620), (314, 606)]) + pt("The Keeper", [(466, 306), (480, 300), (492, 308), (500, 340), (500, 376), (464, 376)], "left"))
    line = {1: "Lonely. But you cannot see the sand get wet.", 2: "Colder shadows, same sun. I have not tried it.", 3: "You see the water coming. My pick.", 4: "Warm, with soft edges. I have not tried it.", 5: "Cheapest. The far shore fades away."}
    cost = {1: "$26, 2 days", 2: "", 3: "$31, 3 days", 4: "", 5: "$18, 2 days"}
    d = deck(main_btn("Pick This", "check", "DesignBible.dc.html", key="↵", tip="Everything is made in this look from now on. The others are kept"), voice("L", each(line, range(1, 6))),
             f'<span class="b">{each(cost, range(1, 6))}</span>', say("Or say what is missing", 340))
    st = f'<div class="lp-st">{each(views, range(1, 6))}<div class="lp-hs">{things}</div>{plate("Which look?", "The same place in three looks. The one you pick is the rule for everything", icon="eye")}{test}{pick}</div>'
    return page("direction", st, d, "<span>Wednesday 9 December</span>", factory="Factory running · 2 making · 1 needs you", res="CPU 3 of 12 · Memory 9 of 24 GB · Disk 61 of 378 GB · $14 of $120", places=place("Choosing the look", "need", href="DesignLooks.dc.html"), **kw)


# ---------------------------------------------------------------- 3. the wall for one place
DUSK = ('<span style="position:absolute;inset:0;mix-blend-mode:multiply;background:linear-gradient(rgb(74,92,146),rgb(142,132,172) 24%,rgb(238,150,116) 47%,color-mix(in srgb,var(--g-deep) 60%,var(--g-fog)) 62%,color-mix(in srgb,var(--g-deep) 90%,black))"></span>')


def board(**kw):
    # What should this place feel like?
    use(LANTERN)
    dusk = DUSK
    n = lambda i, x, y: f'<span class="dg-no" style="left:{x}px;top:{y}px" title="Picture {i} belongs here">{i}</span>'
    bw, bh, z = 748, 520, .80
    bx = lambda x: x * z - 98
    by = lambda y: y * z
    big = cutout("gullfar", bw, bh, 590, 300, z, dusk + glow(bx(462), by(396), 190, 120, 72) + glow(bx(470), by(386), 34, 34, 90) + glow(bx(834), by(92), 110, 90, 100) + n(1, round(bx(834)) + 46, 44) + n(2, round(bx(470)) + 60, 296) + n(3, round(bx(760)), 408),
                 alt="Gull Steps as it is in the game, seen at dusk")

    def ph(x, y, rot, p, name, by="", i=0, heart=False, href="", cls=""):
        num = f'<span class="dg-no" style="left:-9px;top:-9px">{i}</span>' if i else ""
        ht = f'<span class="dg-ht" title="You kept this: Love this light" role="img" aria-label="You love this one">{ic("heart", 16)}</span>' if heart else ""
        return f'<button class="dg-ph" style="left:{x}px;top:{y}px;transform:rotate({rot}deg)" aria-label="{name}" title="{by}"><span class="p">{p}</span>{num}{ht}<span class="lp-nm">{name}</span></button>'
    paint = "".join(f'<svg class="lp-a" style="left:{6 + k * 44}px;top:{8 + (k % 2) * 5}px;overflow:visible" width="42" height="52" aria-hidden="true">{stroke([(8, 6), (30, 12), (10, 24), (34, 32), (14, 46)], 13, c, 20 + k, .9)}</svg>'
                    for k, c in enumerate(("var(--g-light)", "color-mix(in srgb,var(--g-flame) 52%,var(--g-light))", "var(--g-rock)", "color-mix(in srgb,var(--g-deep) 58%,var(--g-route))", "var(--g-deep)")))
    paint = f'<span style="position:relative;display:block;width:230px;height:70px;background:rgb(250,247,240)">{paint}</span>'
    items = (ph(276, 84, 0, big, "Gull Steps now", "The game, a minute ago. It changes when they work on it")
             + ph(32, 88, -2, cutout("night", 196, 146, 662, 170, .56), "One lit lamp", "From the opening. Put here by the Designer", 1)
             + ph(38, 290, 1.4, cut(196, 146, 556, 388, .92, NEW), "Lamp light on sand", "From The Narrows, at 0:29", 2, heart=True)
             + ph(30, 494, -1, cutout("deepout", 196, 126, 385, 300, .5), "Dark water", "From The Narrows, with the lantern out. Put here by the Designer", 3)
             + ph(1078, 108, 1.8, f'<span style="display:block;width:200px;height:113px;overflow:hidden">{sketch("gull", alt="", style="width:200px")}</span>', "A sketch", "Generated, to look at. A sketch never goes into the game")
             + ph(1062, 280, -1.2, paint, "Five colours", "Mixed from the look book by the Designer")
             + '<div class="dg-nt dg-hw" style="left:1080px;top:414px;width:190px;transform:rotate(1.4deg)" title="Your note"><span>What do you notice first? If it is not the light, change something else.</span></div>'
             + f'<button class="dg-dr" style="left:1080px;top:572px" title="Drop a picture here, or paste one. Claude asks what you like about it">{ic("plus", 16)}Drop a picture</button>')
    mini = [("Looks", cutout("home", 64, 42, 560, 260, .1)), ("The Narrows", cutout("narrows", 64, 42, 560, 380, .14)), ("The Keeper", cutout("deeplit", 64, 42, 345, 260, .22)), ("Opening", cutout("night", 64, 42, 440, 330, .18))]
    boards_ = ('<div class="lp-a row" style="right:20px;top:12px;gap:8px" role="group" aria-label="Other boards">' + "".join(f'<button class="dg-bw" aria-label="Board: {t}" title="Board: {t}">{p}</button>' for t, p in mini)
               + f'<span class="lp-pl" style="position:relative;height:42px;width:42px;justify-content:center">{ib("plus", "New board, or drop a picture anywhere", size=32)}</span></div>')
    st = f'<div class="dg-wall">{atwork("D", "Gull Steps at dusk")}{boards_}{items}</div>'
    d = deck(btn("Build Toward This", "p", icon="check", href="WorldAgent.dc.html").replace("<a ", '<a style="height:32px" title="The Level designer works until Gull Steps looks like this wall" ', 1), voice("D", "You love number 2. Should all of it glow like that?"), say("Say something", 300),
             btn("Take the Controls", "sc", href="DesignPaint.dc.html", icon="brush").replace("<a ", '<a style="height:32px" title="Paint over the picture yourself, in Krita" ', 1))
    return page("boards", st, d, ib("search", "Search every board", size=24), **kw)


# ---------------------------------------------------------------- 4. his own hands
def paint_(**kw):
    # Let me show you.
    use(LANTERN)
    cw, ch, z, ox, oy = 1058, 664, 1.032, 112, 16
    c = lambda *pts: [(x * z - ox, y * z - oy) for x, y in pts]
    warm, gold, dusk = "var(--g-light)", "color-mix(in srgb,var(--g-flame) 52%,var(--g-light))", "color-mix(in srgb,var(--g-deep) 58%,var(--g-route))"
    work = ('<g opacity=".78">' + stroke(c((846, 247), (872, 253), (900, 263), (922, 279), (930, 298)), 19, dusk, 3, .7) + stroke(c((914, 262), (927, 292), (933, 330), (930, 372)), 15, dusk, 4, .45) + "</g>"
            + stroke(c((602, 398), (634, 409), (668, 402)), 22, gold, 5, .5) + stroke(c((578, 350), (612, 372), (664, 374), (728, 352)), 27, gold, 6, .75)
            + stroke(c((586, 321), (630, 338), (690, 339), (752, 317)), 25, warm, 7, .95) + stroke(c((704, 300), (726, 304), (748, 301)), 13, warm, 11, .8)
            + stroke(c((612, 470), (655, 476), (704, 467)), 9, gold, 8, .55) + stroke(c((640, 489), (668, 492), (692, 487)), 7, warm, 9, .5))
    bx, by = c((754, 317))[0]
    tip = f'<circle cx="{bx:.1f}" cy="{by:.1f}" r="15" fill="none" stroke="black" stroke-opacity=".55" stroke-width="3"></circle><circle cx="{bx:.1f}" cy="{by:.1f}" r="15" fill="none" stroke="white" stroke-width="1.500"></circle>'
    canvas_ = (f'<div style="position:relative;width:{cw}px;height:{ch}px;overflow:hidden;flex:none">{pic("gullfar", "Gull Steps at dusk, with your warm brush strokes on the third step and a long shadow behind the lighthouse", style=f"position:absolute;max-width:none;left:-{ox}px;top:-{oy}px;width:{1200 * z:.0f}px;height:{675 * z:.0f}px")}{DUSK}{glow(*c((470, 386))[0], 170, 110, 60)}{glow(*c((470, 384))[0], 34, 34, 80)}'
               f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{cw}" height="{ch}" aria-hidden="true">{work}{tip}</svg></div>')
    wave_ = [(9, 26), (20, 16), (32, 24), (45, 14)]
    kinds = [("Soft brush", f'<path d="{kit._spline(wave_, closed=False)}" fill="none" stroke="var(--fg)" stroke-width="13" stroke-linecap="round" opacity=".75" style="filter:blur(2.500px)"></path>'),
             ("Dry brush", stroke(wave_, 15, "var(--fg)", 2, .5)), ("Pen", f'<path d="{kit._spline(wave_, closed=False)}" fill="none" stroke="var(--fg)" stroke-width="2.500" stroke-linecap="round"></path>'),
             ("Rubber", '<path d="M17 27l12-15 11 8-9 11h-10Z" fill="none" stroke="var(--fg)" stroke-width="1.600" stroke-linejoin="round"></path><path d="M22 20.500l11 8" stroke="var(--fg)" stroke-width="1.600"></path>')]
    pressed = ' aria-pressed="true"'
    brushes = "".join(f'<button class="dg-br{" on" if n == "Dry brush" else ""}" aria-label="{n}" title="{n}"{pressed if n == "Dry brush" else ""}><svg width="54" height="40" viewBox="0 0 54 40" style="display:block" aria-hidden="true">{b_}</svg></button>' for n, b_ in kinds)
    left = f'<div class="dg-dk" style="width:78px" role="toolbar" aria-label="Brushes" aria-orientation="vertical">{brushes}</div>'
    order = ("light", "flame", "sand", "wet", "grass", "rock", "fog", "sea", "deep")
    called = {p[0]: p[1] for p in PALETTE}
    # the palette is the look book's, by day: the tool is dark, the colours are not
    sw = "".join(f'<button class="{"on" if k == "light" else ""}" style="background:var(--g-{k})" aria-label="{called[k]}" title="{called[k]}"></button>' for k in order)
    mini = f'<svg width="44" height="30" viewBox="440 214 480 327" aria-hidden="true" style="display:block">{work}</svg>'
    lay = (f'<div class="dg-ly on"><span class="th">{mini}</span><span class="grow">Your paint</span></div>'
           f'<div class="dg-ly"><span class="th">{pic("gullfar", "", style="height:30px")}{DUSK}</span><span class="grow">Game picture</span></div>')
    pinned = "".join(f'<button style="border-radius:6px;overflow:hidden;display:block" title="{t}" aria-label="{t}">{p}</button>' for t, p in
                     (("From the board: lamp light on sand. Click to pick a colour from it", cut(150, 96, 556, 388, .7, NEW)), ("From the board: one lit lamp. Click to pick a colour from it", cutout("night", 150, 96, 662, 170, .42))))
    right = (f'<div class="dg-dk" style="width:174px"><div class="dg-sw" style="{kit._GL}" role="group" aria-label="Colours of the look book">{sw}</div><div class="col g2" style="margin-top:12px" role="group" aria-label="Layers">{lay}</div>'
             f'<div class="col g8" style="margin-top:auto;gap:12px;{kit._GL}" role="group" aria-label="From the board">{pinned}</div></div>')
    t = tool("Krita 6.0", "gull_steps_dusk.kra", f'<div class="dg-kr">{left}<div style="{kit._GL}">{canvas_}</div>{right}</div>', who="you", waits="LV", state="Not saved yet", tools=ib("undo", "Undo (⌘Z)", size=24))
    d = deck(btn("Give It Back", "p", href="WorldAgent.dc.html", icon="back").replace("<a ", '<a style="height:32px" title="The Level designer looks at your picture and goes on from there" ', 1), voice("LV", "Paint how it should feel. I build toward your picture."))
    return page("boards", f'<div class="lp-bl">{t}</div>', d, **kw)


# ---------------------------------------------------------------- 5. the letter, and the story it belongs to
NOTE = ["When the bell rings, count to ten. Then the sand is gone.", "Do not run. Walk, and hold the flame high.", "I tied the rope to the tide. It rings without me now."]


def story(**kw):
    # Do these words belong in my game?
    use(LANTERN)
    pw, ph_, k, pt_ = 512, 376, 1.5, 88
    said = {1: "The first draft said hurry. The Keeper cannot run, so now it says walk."}
    lines = "".join(f'<span contenteditable="true" role="textbox" aria-label="Line {i + 1} of the letter" title="{said.get(i, "Click to write it yourself")}" style="margin-bottom:13px">{t}</span>' for i, t in enumerate(NOTE))
    nail = '<svg class="lp-a" style="left:248px;top:9px" width="18" height="18" aria-hidden="true"><circle cx="9" cy="10" r="7" fill="black" fill-opacity=".25"></circle><circle cx="9" cy="8" r="6.500" fill="rgb(92,84,80)"></circle><circle cx="7" cy="6" r="2" fill="white" fill-opacity=".6"></circle></svg>'
    paper = (f'<section class="dg-pp" aria-label="The bell-ringer’s letter" style="left:56px;top:{pt_}px;width:{pw}px;height:{ph_}px;clip-path:polygon(0 1%,18% 0,46% .8%,77% 0,100% .7%,99.4% 34%,100% 68%,99.2% 99%,71% 100%,38% 99.3%,12% 100%,.6% 99.2%,0 62%,.7% 30%)">'
             f'{nail}<p class="dg-hw" style="left:44px;top:52px;width:{(pw - 68) / k:.0f}px">{lines}</p>'
             f'<div class="lp-a row" style="left:44px;right:36px;bottom:30px;gap:12px;border-top:1.500px solid rgba(58,38,22,.25);padding-top:16px"><svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="19" r="11" fill="var(--g-light)"></circle><path d="M4 16a13 13 0 0 1 26 0c-6 3-20 3-26 0Z" fill="oklch(.8 .16 85)"></path></svg>'
             f'<p class="dg-hw" style="width:220px;height:32px;transform:scale(1.35);line-height:24px"><span contenteditable="true" role="textbox" aria-label="What the Keeper answers" title="The Keeper answers. Click to write it yourself">Then I will listen for you.</span></p></div></section>')
    hear = f'<button class="lp-pl" style="left:448px;top:{pt_ + ph_ - 66}px;height:36px;padding:0 12px 0 9px;gap:7px;font-size:13px;font-weight:600" title="Hear it. A stand-in voice, until a person reads it">{ic("play", 16, "color:var(--ok)")}0:16</button>'
    tw, th = 184, 92
    KEPT_ = f'<span class="k" role="img" aria-label="Kept" title="Kept">{ic("check", 12)}</span>'
    beats = [("Opening", cutout("night", tw, th, 540, 235, .30), "The Keeper lights the lantern. Kept", KEPT_, "DesignStoryboard"), ("Home Rock", cutout("home", tw, th, 480, 330, .34), "The first letter. Kept", KEPT_, ""),
             ("The Narrows", cutout("narrows", tw, th, 540, 390, .34), "The bell-ringer’s letter. It waits for you", '<i class="lp-dot lp-a" style="right:9px;top:9px;box-shadow:0 0 0 2px white"></i>', ""), ("Gull Steps", cutout("gullfar", tw, th, 640, 330, .24), "The last light. Kept", KEPT_, ""),
             ("Ending", cutout("night", tw, th, 662, 190, .38), "Three lights at once. Kept", KEPT_, "")]
    gap = (W - 40 - 5 * tw) / 4
    row, top = "", H - 18 - th
    links = ""
    for i, (n, p, t, x, href) in enumerate(beats):
        left = 20 + i * (tw + gap)
        el = f'a href="{href}.dc.html"' if href else "button"
        row += f'<{el} class="dg-be{" on" if n == "The Narrows" else ""}" style="left:{left:.0f}px;top:{top}px;width:{tw}px;height:{th}px" title="{t}">{p}{x}<span class="c">{n}</span></{el.split()[0]}>'
        if i < 4:
            a, b = left + tw + 8, left + tw + gap - 8
            links += f'<path d="M{a:.0f} {top + th / 2}H{b:.0f}M{b - 8:.0f} {top + th / 2 - 7}l7 7-7 7"></path>'
    fx = 20 + 3 * (tw + gap)
    fork = f'<button class="dg-be" style="left:{fx + 92:.0f}px;top:{top - 72}px;width:148px;height:56px" title="A branch: if the lantern is out when you arrive. “You came anyway. Sit. I have a match.”">{cutout("deepout", 148, 56, 385, 270, .3)}<span class="c">Lantern out</span></button>'
    links += f'<path d="M{fx + 46:.0f} {top - 8}V{top - 34}q0-10 10-10H{fx + 82:.0f}M{fx + 248:.0f} {top - 44}H{fx + tw + gap + 60:.0f}q10 0 10 10V{top - 10}" stroke-dasharray="5 6"></path>'
    svg = f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g stroke="black" stroke-opacity=".4" stroke-width="6">{links}</g><g stroke="white" stroke-width="2.500">{links}</g></svg>'
    fx_, fy = at_xy(*FOOT)
    rope = hot("A rope worn thin: not here yet", [(486, 370), (506, 370), (506, 410), (486, 410)])
    st = (f'<div class="lp-st">{game_pic(W, 0, NEW, alt="The Keeper stands at the second post of The Narrows, where the letter is nailed")}<div class="lp-hs">{rope}</div>{join(564, 440, fx_ - 9, fy - 84)}{paper}{hear}'
          f'<div class="lp-pl lp-at" title="You find it at the second post of The Narrows. It opens when the Keeper stops there; the tide does not wait">The bell-ringer’s letter<i class="lp-dot" title="Waits for you" role="img" aria-label="Waits for you"></i></div>{svg}{row}{fork}</div>')
    d = deck(main_btn("Keep It", "check", "DesignStory.dc.html", key="↵", tip="The letter goes into the game as it is"), voice("WR", "Click a line to write it yourself."), say("Or say what is wrong with it"))
    return page("story", st, d, ib("play", "Read the whole story from the start", size=24) + ib("eye", "Told without words: 3 of 5 things are in the game. Not yet: a rope worn thin, a lamp with a match beside it", size=24) + ib("list", "Every line of the game", size=24), **kw)


# ---------------------------------------------------------------- 6. the opening, as pencil frames
FRAMES = [  # seconds, what happens, camera, picture, the point at its centre, how close
    (5, "Four steps, no light", "Still. Wide, from the sea", "gull", 50, 50, 1.0), (5, "One light is left", "Slow push in, from 60 m", "night", 52, 45, 1.25),
    (4, "Somebody is home", "Push in to the window", "night", 37, 46, 3.4), (6, "The Keeper takes the lantern", "Cut back, 3 m away", "night", 43, 46, 2.0),
    (4, "The flame catches", "Closer. Hold for two beats", "deeplit", 43, 58, 2.3), (6, "Out of the door", "Follow from the side, 6 m", "home", 42, 46, 1.7),
    (5, "The sand is dry", "Rise to 8 m, look along the bar", "narrows", 45, 58, 1.7), (5, "The first step is yours", "Settle where play begins", "home", 50, 50, 1.0)]


def pencil(i, w, h, alt=None):
    """Frame i, w by h, cut from a 16:9 pencil picture."""
    _, what, _, key, cx, cy, z = FRAMES[i]
    fw = max(w, h * 16 / 9) * z
    fh = fw * 9 / 16
    x, y = min(0, max(w - fw, w / 2 - cx / 100 * fw)), min(0, max(h - fh, h / 2 - cy / 100 * fh))
    f = sketch(key, alt=what if alt is None else alt, style=f"position:absolute;width:{fw:.0f}px;left:{x:.0f}px;top:{y:.0f}px")
    return f'<span class="dg-fr" style="display:block;width:{w}px;height:{h}px">{f}</span>'


_INK = "rgb(48,46,52)"


def _line(pts, w=2.2, o=.75, seed=1, passes=2, j=1.4, close=False):
    """One pencil line: drawn twice, never quite the same."""
    out = ""
    for q in range(passes):
        k = seed * 17 + q * 5
        d = kit._spline([(x + (_r(k + i * 3) - .5) * 2 * j, y + (_r(k + i * 3 + 1) - .5) * 2 * j) for i, (x, y) in enumerate(pts)], closed=close)
        out += f'<path d="{d}" stroke-width="{w * (1 - .3 * q):.1f}" opacity="{o * (1 - .35 * q):.2f}"></path>'
    return out


def _hatch(clip, x0, y0, x1, y1, step=8, lean=.7, w=1.5, o=.5, seed=3, run=14):
    """Shade: many short leaning strokes inside a shape."""
    d, y, i = "", y0 - (x1 - x0) * lean, 0
    while y < y1:
        a, b = _r(seed + i) * 14, _r(seed + i * 2 + 7) * run
        d += f"M{x0 - a:.0f} {y + (x1 - x0) * lean + _r(i + seed) * 3:.0f}L{x1 + b:.0f} {y + _r(i * 3 + seed) * 3:.0f}"
        y += step * (.8 + .4 * _r(i + 40))
        i += 1
    return f'<g clip-path="url(#{clip})"><path d="{d}" stroke-width="{w}" opacity="{o}"></path></g>'


def catches(u, w, h, done=True):
    """Frame 5, drawn in pencil: the Keeper bends over the lantern, and the flame catches. 800 by 450. done: how far it is drawn."""
    hat = [(146, 178), (150, 112), (188, 72), (238, 62), (290, 72), (328, 112), (336, 180)]
    brim = [(128, 176), (180, 194), (242, 199), (306, 192), (356, 172)]
    face_ = [(172, 194), (178, 236), (204, 268), (242, 278), (280, 266), (304, 234), (310, 194)]
    coat = [(206, 270), (166, 300), (128, 368), (104, 456)]
    coat2 = [(278, 268), (318, 288), (356, 322), (404, 344), (440, 350)]
    arm = [(440, 384), (396, 390), (350, 380), (318, 366)]
    lamp_ = (_line([(452, 206), (456, 270), (450, 334)], 3, .9, 11) + _line([(560, 206), (556, 270), (562, 334)], 3, .9, 12) + _line([(438, 206), (506, 203), (574, 206)], 3.4, .9, 13) + _line([(440, 206), (474, 176), (506, 172), (540, 176), (572, 206)], 3, .9, 14)
             + _line([(484, 173), (486, 152), (526, 152), (528, 173)], 2.6, .85, 15) + _line([(434, 336), (506, 340), (578, 336)], 3.4, .9, 16) + _line([(434, 338), (432, 362), (506, 368), (580, 362), (578, 338)], 3, .9, 17)
             + _line([(446, 200), (440, 130), (470, 82), (506, 70), (544, 82), (574, 130), (566, 200)], 2.6, .85, 18) + _line([(484, 208), (483, 332)], 1.4, .4, 19) + _line([(530, 208), (531, 332)], 1.4, .4, 20))
    fl = [(507, 214), (522, 246), (532, 276), (526, 304), (506, 314), (486, 304), (480, 278), (494, 256)]
    rays = ""
    for i in range(22):
        a = i / 22 * 2 * math.pi + .1
        if abs(math.sin(a)) > .96:
            continue
        r0, r1 = 92 + 12 * _r(i), 128 + 54 * _r(i + 9)
        rays += _line([(506 + r0 * math.cos(a), 268 + r0 * math.sin(a) * .95), (506 + r1 * math.cos(a), 268 + r1 * math.sin(a) * .95)], 1.8, .42, 60 + i, 1)
    table = _line([(-6, 408), (200, 404), (420, 402), (640, 399), (806, 396)], 2.6, .8, 30)
    hand_ = _line([(812, 214), (740, 236), (676, 262), (640, 268)], 2.4, .7, 31) + _line([(812, 318), (744, 322), (690, 318), (650, 308)], 2.4, .7, 32) + _line([(676, 262), (640, 256), (618, 270), (614, 292), (634, 308), (664, 312), (690, 318)], 2.6, .8, 33) + _line([(622, 276), (574, 264), (534, 254)], 3.2, .85, 34)
    ink = _line(hat, 3.4, .9, 1) + _line(brim, 3.8, .95, 2) + _line(face_, 2.8, .85, 3) + _line(coat, 3.2, .9, 4) + _line(coat2, 3.2, .9, 5) + _line(arm, 3, .85, 6) + _line([(318, 366), (326, 400), (328, 456)], 2.8, .8, 9) + _line([(436, 346), (460, 344), (468, 362), (458, 384), (436, 386)], 3, .9, 7) + _line([(182, 180), (200, 120), (236, 84)], 1.6, .4, 8)
    P_ = lambda pts: "M" + "L".join(f"{x} {y}" for x, y in pts) + "Z"
    clips = (f'<clipPath id="{u}a"><path d="{P_(hat + brim[::-1])}"></path></clipPath><clipPath id="{u}b"><path d="{P_([(172, 194), (178, 236), (204, 268), (242, 278), (280, 266), (304, 234), (310, 194)])}"></path></clipPath>'
             f'<clipPath id="{u}c"><path d="{P_(coat + [(318, 456), (318, 366), (350, 380), (440, 384), (440, 350)] + coat2[::-1][1:])}"></path></clipPath><clipPath id="{u}d"><path d="M0 0H800V404H0Z{P_(hat + [(356, 172), (310, 200), (304, 234), (278, 268)] + coat2[1:] + [(440, 384), (318, 366), (318, 456)] + coat[::-1])}" clip-rule="evenodd"></path></clipPath>'
             f'<radialGradient id="{u}g" gradientUnits="userSpaceOnUse" cx="506" cy="266" r="430"><stop offset=".30" stop-color="black"></stop><stop offset=".62" stop-color="rgb(110,110,110)"></stop><stop offset="1" stop-color="white"></stop></radialGradient><mask id="{u}m" maskUnits="userSpaceOnUse" x="0" y="0" width="800" height="450"><rect width="800" height="450" fill="url(#{u}g)"></rect></mask>'
             f'<radialGradient id="{u}w" gradientUnits="userSpaceOnUse" cx="506" cy="266" r="210"><stop offset="0" stop-color="rgb(255,214,110)" stop-opacity=".75"></stop><stop offset="1" stop-color="rgb(255,226,150)" stop-opacity="0"></stop></radialGradient>'
             f'<linearGradient id="{u}e" gradientUnits="userSpaceOnUse" x1="560" y1="180" x2="640" y2="200"><stop offset="0" stop-color="white"></stop><stop offset="1" stop-color="black"></stop></linearGradient><mask id="{u}n" maskUnits="userSpaceOnUse" x="-10" y="-10" width="830" height="480"><rect x="-10" y="-10" width="830" height="480" fill="url(#{u}e)"></rect></mask>')
    dark = f'<g mask="url(#{u}m)">{_hatch(u + "d", -10, -10, 810, 410, 9, .55, 2, .62, 3)}{_hatch(u + "d", -10, -10, 810, 410, 13, -.35, 1.6, .42, 5)}</g>'
    shade = _hatch(u + "a", 130, 60, 236, 200, 8, .8, 1.8, .5, 8, 56) + _hatch(u + "b", 160, 190, 206, 290, 7, .8, 1.6, .5, 9, 46) + _hatch(u + "c", 90, 262, 244, 460, 9, .8, 1.9, .55, 10, 70)
    warm = f'<circle cx="506" cy="266" r="210" fill="url(#{u}w)" stroke="none"></circle><path d="{kit._spline(fl)}" fill="rgb(255,206,92)" stroke="none"></path>'
    body = warm + dark + shade + ink + lamp_ + rays + _line(fl, 2.8, .9, 40, close=True) + _line([(506, 314), (506, 334)], 3, .9, 41)
    drawn = f'<g mask="url(#{u}n)">{body}{table}</g>' if done != "all" else body + table + hand_
    # what the pencil has not reached: only where things will go
    guess = f'<g opacity=".34">{table}{hand_}<circle cx="650" cy="286" r="42" stroke-width="1.500"></circle><path d="M560 262L812 250M600 300L812 268" stroke-width="1.300"></path></g>' if done != "all" else ""
    return (f'<svg style="display:block;background:rgb(247,243,233)" width="{w}" height="{h}" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" fill="none" stroke="{_INK}" stroke-linecap="round" stroke-linejoin="round" role="img" '
            f'aria-label="Pencil frame: the Keeper bends over the lantern and the flame catches"><defs>{clips}</defs>{guess}{drawn}</svg>')


def storyboard(**kw):
    # Does the opening take me into the game?
    use(LANTERN)
    cur = 4
    bw, bh, bt = 800, 450, 76
    bl = (W - bw) // 2
    sw = lambda i: f'{FRAMES[i][1]}. {FRAMES[i][2]}'
    side = (f'<button class="dg-rf" style="left:{bl - 28 - bw}px;top:{bt}px;opacity:.72" aria-label="Frame 4: {sw(3)}" title="Frame 4: {sw(3)}">{pencil(3, bw, bh, "")}</button>'
            f'<button class="dg-rf" style="left:{bl + bw + 28}px;top:{bt}px;opacity:.72" aria-label="Frame 6: {sw(5)}" title="Frame 6: {sw(5)}"><span style="display:block;opacity:.3">{pencil(5, bw, bh, "")}</span></button>')
    # being drawn: finished where the pencil has been, only faint beyond it
    guide = f'<svg class="lp-a" style="left:0;top:0" width="{bw}" height="{bh}" fill="none" stroke="black" stroke-opacity=".10" aria-hidden="true"><path d="M{bw / 3:.0f} 0V{bh}M{bw * 2 / 3:.0f} 0V{bh}M0 {bh / 3:.0f}H{bw}M0 {bh * 2 / 3:.0f}H{bw}"></path></svg>'
    px, py = 616, 288
    pen = (f'<svg class="lp-a" style="left:{px}px;top:{py - 58}px" width="60" height="60" viewBox="0 0 60 60" aria-hidden="true"><path d="M3 57l5-15L44 6l10 10L18 52Z" fill="rgb(236,176,62)" stroke="black" stroke-width="1.500" stroke-linejoin="round"></path><path d="M3 57l5-15 10 10Z" fill="rgb(244,222,184)" stroke="black" stroke-width="1.500" stroke-linejoin="round"></path><path d="M3 57l2-6 4 4Z" fill="black"></path></svg>'
           f'<span class="lp-a" style="left:{px + 52}px;top:{py - 84}px">{face("D", True)}</span>')
    his = (f'<svg class="lp-a dg-off" style="left:0;top:0" width="{bw}" height="{bh}" fill="none" stroke="var(--ac)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path transform="translate(50 50)" d="M470 150C430 128 384 152 380 206C378 262 424 296 474 286C526 274 548 226 526 180C514 158 494 148 462 152M630 350C600 340 566 318 540 290M544 314L538 288L562 294"></path></svg>')
    big = (f'<div class="dg-rf" style="left:{bl}px;top:{bt}px;width:{bw}px;height:{bh}px;box-shadow:0 0 0 6px white,0 0 0 9px var(--ac),0 14px 40px rgba(20,14,8,.45)" title="Frame 5: {sw(4)}">{catches("dgp", bw, bh)}{guide}{his}<div class="dg-in" style="display:contents"></div></div>'
           f'<div class="lp-a dg-in" style="left:{bl}px;top:{bt}px">{pen}</div>')
    tools_ = (f'<div class="dg-off"><div class="lp-pl" style="left:{bl + 14}px;top:{bt + 14}px;padding:4px;gap:4px" role="toolbar" aria-label="Your pencil">{ib("brush", "Pencil", on=True, size=32)}{ib("arrow", "Arrow", size=32)}{ib("minus", "Rub out", size=32)}{ib("undo", "Undo", size=32)}</div></div>')
    # the forty seconds: every frame as wide as it is long
    n, gap = len(FRAMES), 4
    play = 116
    room = W - 40 - gap * n - play
    strip_, x = "", 0
    for i, (s, what, cam, *_r) in enumerate(FRAMES):
        w = room * s / 40
        kept = f'<span class="k" title="Kept on 21 December" role="img" aria-label="Kept">{ic("check", 12)}</span>' if i < 4 else ""
        strip_ += f'<button class="{"on" if i == cur else "ro" if i > cur else ""}" style="width:{w:.1f}px" aria-label="Frame {i + 1}: {what}" title="{what}. {cam}. {s} s">{catches("dgq", round(w) + 1, 88, "all") if i == cur else pencil(i, round(w) + 1, 88, "")}<span class="n">{i + 1}</span>{kept}</button>'
    strip_ += (f'<a href="Game.dc.html" style="width:{play}px" title="Your hands take over here. Same place, same light, no jump: Passed" aria-label="Play from here">{cutout("home", play, 88, 480, 340, .3)}'
               f'<span class="lp-a" style="left:0;right:0;bottom:0;padding:14px 8px 5px;color:white;font-size:13px;line-height:17px;font-weight:600;background:linear-gradient(transparent,rgba(12,24,34,.8))">You play</span></a>')
    ww = W - 40 - gap - play
    music = f'<div class="lp-pl" style="left:20px;bottom:14px;width:{ww}px;height:34px;overflow:hidden" title="Dusk walk, the calm layer. The flame catches on its second beat">{wave(ww, 30, 2, played=.5)}</div>'
    now = f'<span class="lp-a" style="left:{20 + room / 2 + gap * 4 - 2:.0f}px;bottom:10px;width:4px;height:146px;border-radius:2px;background:var(--ac);box-shadow:0 0 0 1.500px white;pointer-events:none"></span>'
    st = f'<div class="dg-wall">{side}{big}{tools_}<div class="dg-fs" style="bottom:56px">{strip_}</div>{music}{now}<div class="dg-in">{atwork("D", "Drawing frame 5")}</div><div class="dg-off">{atwork("D", "You are drawing").replace(face("D", True), av("You")).replace("padding:0 16px 0 8px", "padding:0 16px 0 12px")}</div></div>'
    line = '<span class="dg-in">The flame catches, right on the music.</span><span class="dg-off">I wait. Show me.</span>'
    d = deck(btn("Play", "p w", icon="play", key="space").replace("<button ", '<button title="The forty seconds, with the music. Rough frames too" ', 1), voice("D", line), say("Say something", 380), take("Draw on this frame yourself. The Designer waits"))
    return page("storyboards", st, d, ib("speaker", "Sound is on", size=24) + ib("restart", "From the start", size=24), **kw)


# ---------------------------------------------------------------- 7. the interface, on the game
def hud(**kw):
    # Can everybody read this?
    use(LANTERN)
    name = lambda t, s: f'<span class="lp-nm" style="{s}">{t}</span>'
    mk = 76
    fl = f'<span class="dg-w g1 g3 g4 g5">{flame(.7, mk)}</span><span class="dg-w g2">{flame(0, mk)}</span>'
    td = f'<span class="dg-w g1 g3 g4 g5">{tide("bell", mk)}</span><span class="dg-w g2">{tide("rising", mk)}</span>'
    marks_2 = (f'<button class="dg-mk" style="left:24px;bottom:24px;--o:0 100%" aria-label="The flame: how much light is left">{fl}{name("How much light is left", "left:0")}</button>'
               f'<button class="dg-mk" style="right:24px;bottom:24px;--o:100% 100%" aria-label="The tide clock: when the water comes">{td}{name("When the water comes", "right:0")}</button>')
    words = f'<span class="dg-w g1 g3 g4 g5"><button class="dg-hi" style="bottom:36px;transform:translateX(-50%) scale(var(--s,1.6))" title="#35. Shown once, the first time the bell rings, for 3 s">{ic("bell", 18)}Water is coming</button></span>'
    kx, ky = at_xy(552, 377)
    dim = lambda st: f'<span style="position:absolute;inset:0;mix-blend-mode:multiply;background:{st}"></span>'
    lamp = "M" + "L".join(f"{(x - 536) * Z:.1f} {(y - 360) * Z:.1f}" for x, y in LAMP) + "Z"
    dark = (f'<span class="dg-w g2"><span class="dg-full">{dim("color-mix(in srgb,var(--g-deep) 66%,white)")}{dim(f"radial-gradient(230px 130px at {kx:.0f}px {ky + 30:.0f}px,color-mix(in srgb,var(--g-deep) 50%,var(--g-rock)),transparent)")}'
            f'<svg class="lp-a" style="left:{(536 * Z):.1f}px;top:{360 * Z - OY:.1f}px" width="40" height="44" aria-hidden="true"><path d="{lamp}" fill="rgb(74,70,74)" stroke="rgb(48,46,52)" stroke-width="1"></path></svg></span></span>')
    # his own hands: where things may sit
    safe = ('<div class="dg-off"><span class="lp-a" style="left:20px;top:20px;right:20px;bottom:20px;box-shadow:inset 0 0 0 1.500px white;border-radius:4px;opacity:.8;pointer-events:none"></span>'
            '<span class="lp-a" style="left:50%;top:20px;bottom:20px;width:1.500px;background:white;opacity:.55;pointer-events:none"></span></div>')
    drag = f'<div class="dg-off"><span class="lp-pl" style="left:50%;transform:translateX(-50%);bottom:106px;padding:0 12px;height:32px;gap:8px;font-size:13px">{ic("mouse", 16)}Drag anything. It snaps to the lines</span></div>'
    screen_ = f'<div class="dg-sc"><div class="dg-gm" style="position:absolute;left:0;top:0">{game_pic(W, 0, NEW)}{dark}</div>{safe}{marks_2}{words}</div>{drag}'
    tiny = lambda f, t, s=26: f'<span class="lp-a" style="left:8px;top:28px;line-height:0">{f}</span><span class="lp-a" style="right:8px;top:28px;line-height:0">{t}</span>'
    g = lambda more="", st="": cutout("narrows", 132, 88, 560, 390, .27, more, style=st)
    bar = lambda w, h=9: f'<span class="lp-a" style="left:{66 - w / 2}px;bottom:28px;width:{w}px;height:{h}px;border-radius:3px;background:rgb(16,28,36)"><span class="lp-a" style="left:16%;right:16%;top:{h / 2 - 1.2}px;height:2.400px;border-radius:2px;background:white"></span></span>'
    pad_ = lambda inner: f'<span style="position:absolute;inset:0;background:rgb(120,112,106)"></span><span style="position:absolute;left:14px;top:9px;width:104px;height:58px;border-radius:9px;background:rgb(28,30,34)"></span><span style="position:absolute;left:23px;top:14px;width:86px;height:48px;border-radius:3px;overflow:hidden">{inner}</span>'
    mini = lambda w: cutout("narrows", 86, 48, 560, 390, .16, f'<span class="lp-a" style="left:3px;bottom:3px;line-height:0">{flame(.7, 15)}</span><span class="lp-a" style="right:3px;bottom:3px;line-height:0">{tide("bell", 15)}</span><span class="lp-a" style="left:{43 - w / 2}px;bottom:4px;width:{w}px;height:{w / 5.2:.0f}px;border-radius:2px;background:rgb(16,28,36)"><span class="lp-a" style="left:14%;right:14%;top:42%;height:16%;background:white"></span></span>')
    bad = f'<span class="bad" role="img" aria-label="Failed">{ic("x", 13)}</span>'
    items = [(1, "The bell rings", g(tiny(flame(.7, 26), tide("bell", 26))), "5.2 to 1 on the brightest picture, 11.4 to 1 on the darkest. At least 4.5 is needed. Passed", ""),
             (2, "Lantern out", cutout("deepout", 132, 88, 385, 300, .34, tiny(flame(0, 26), tide("rising", 26))), "The flame is hollow and struck through, so nobody has to see its colour. Passed", ""),
             (3, "Small screen", pad_(mini(38)), "A 7 inch handheld, 1280 × 800. Passed", ""), (4, "Big words", pad_(mini(66)), "Text at 150% on the handheld: the words cover both marks. Failed", bad),
             (5, "No colour", g(tiny(flame(.7, 26), tide("bell", 26)), "filter:grayscale(1)"), "The shapes differ too, so it works without colour. Passed", "")]
    row = f'<div class="dg-v" style="left:50%;top:16px;transform:translateX(-50%)" role="radiogroup" aria-label="Five ways to see it. Flip with 1 to 5">{pills("see", items, 1)}</div>'
    line = {1: "Two marks, three words. Too much?", 2: "A hollow flame, for when it is dark.", 3: "Everything fits.", 4: "The words cover both marks. I am moving them up.", 5: "The shapes still tell you."}
    d = deck(main_btn("Try It", "pad", "GameTry.dc.html", key="↵", tip="Play with the words in your game. Only you see them"), voice("D", f'<span class="dg-in">{each(line, range(1, 6))}</span><span class="dg-off">I wait. Move what you like.</span>'), say("Say something", 380), take("Move the marks and the words yourself. The Designer waits"))
    st = f'<div class="lp-st" style="background:linear-gradient(rgb(108,102,98),rgb(74,72,74))">{screen_}{row}</div>'
    return page("interface", st, d, **kw)


HEX = dict(re.findall(r"--g-(\w+):#(\w{6})", kit._GL))


def __getattr__(name):
    if name != "SCREENS":
        raise AttributeError(name)
    _parts()
    out = [S("DesignBible", "Design: the look book is the game, with its rules on it", bible(), "design"), S("DesignLooks", "Design: which look? 9 December", looks(), "design"),
           S("DesignBoard", "Design: the wall for Gull Steps at dusk", board(), "design"), S("DesignPaint", "Design: your own hands, paint over the game in Krita", paint_(), "design"),
           S("DesignStory", "Design: the letter, and the story it belongs to", story(), "design"), S("DesignStoryboard", "Design: the opening, being drawn", storyboard(), "design"),
           S("DesignHud", "Design: the interface, on the game", hud(), "design")]
    use(LANTERN)
    globals()["SCREENS"] = out
    return out
