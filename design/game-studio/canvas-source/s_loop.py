"""Game, the loop: play, pause, point, say, watch, keep, kept, and his own hands in Blender. Nine screens that play as one by clicking.
Then three more ways to direct, made of the same parts: this like that, an agent's unfinished work in his game, the playtest runs as figures.

Where things sit, on all of them, so that nothing jumps from one to the next:
  the picture   everything between the section row and the deck. What he can point at is drawn on it, never beside it
  top left      the place and how far it is. Top right: small windows on what each agent makes now, one for each agent at work
  the deck      one row under the picture: the main button in the corner, then one strip or one voice
  the card      stands on the left edge of the strip and points at the thing. It is the message box while he points; the Lead panel stays closed
  the Lead      opens when there is something to follow, as a stack of moments: one card for each thing he said, newest first
Parts for the kit (they know nothing of this screen): model/bell, outline, hot, strip, deck, voice, say, windows, thing_card, compose, three, tile, moment, older, live_tile, heard, marks_, kept_card, ring_on, node.
Of the game's picture: near (the near hill, mended), gone (the bar without the Keeper), keeper (the Keeper anywhere), flooded, figure and crowd (runs as figures).
"""
import math
import re

import kit
import s_work
from kit import *
from s_design import flame, tide
from s_work import shot

USES = ["s_work", "s_assets"]
W, WO, H = 1312, 946, 698  # the picture with the Lead closed, with the Lead open, and its height
DECK = 56
Z, OY = 1.35, 30           # how large the game is drawn, and how much of its sky is cut
BTN, SX, SW = 120, 152, 440  # the main button, and where the strip begins and how wide it is

EXTRA_CSS = """
.lp-b{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}.lp-b,.lp-mo{--am:oklch(from var(--wn) .76 .15 72)}
.lp-st{position:relative;flex:1;min-height:0;overflow:hidden;background:var(--g-deep)}.lp-a{position:absolute}
.lp-pl{position:absolute;background:var(--is);color:var(--fg);border-radius:8px;box-shadow:0 1px 5px rgba(0,0,0,.22);display:flex;align-items:center;white-space:nowrap}
.lp-at{left:20px;top:12px;height:36px;padding:0 12px;gap:10px;font-size:15px;font-weight:600}.lp-at:hover{color:var(--fg);background:var(--el)}
.lp-dk{height:56px;flex:none;display:flex;align-items:center;gap:12px;padding:0 20px;border-top:1px solid var(--bd);background:var(--is)}
.lp-dk .btn.w{width:120px;height:32px;padding:0}.lp-vo{display:flex;align-items:center;gap:8px;min-width:0;font-size:13px}.lp-vo .av{width:24px;height:24px;border-radius:5px;font-size:11px}
.lp-say{display:flex;align-items:center;height:32px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);padding:0 2px 0 12px;color:var(--f3);background:var(--is)}
.lp-bell{--w:color-mix(in srgb,var(--g-route) 72%,var(--g-rock));--l:color-mix(in srgb,var(--g-light) 45%,white);--r:color-mix(in srgb,var(--g-flame) 46%,var(--g-light));--i:color-mix(in srgb,var(--g-deep) 45%,black);--s:color-mix(in srgb,var(--g-rock) 80%,var(--g-fog))}
.lp-m path{fill:currentColor;stroke:currentColor;stroke-width:1.100}
.lp-ol{filter:drop-shadow(1.500px 0 0 white) drop-shadow(-1.500px 0 0 white) drop-shadow(0 1.500px 0 white) drop-shadow(0 -1.500px 0 white)}
.lp-rg{filter:drop-shadow(2px 0 0 var(--ac)) drop-shadow(-2px 0 0 var(--ac)) drop-shadow(0 2px 0 var(--ac)) drop-shadow(0 -2px 0 var(--ac)) drop-shadow(1px 0 0 white) drop-shadow(-1px 0 0 white) drop-shadow(0 1px 0 white) drop-shadow(0 -1px 0 white)}
.lp-hot{position:absolute;display:block}.lp-hot>svg{position:absolute;left:0;top:0;overflow:visible;opacity:0}.lp-hot>.lp-nm{opacity:0}
.lp-hot.on>*,.lp-hot:hover>*,.lp-hot:focus-visible>*{opacity:1}.lp-hs:has(.lp-hot:hover) .lp-hot.on:not(:hover)>*{opacity:0}
.lp-nm{position:absolute;display:flex;align-items:center;gap:7px;height:26px;padding:0 10px;border-radius:6px;background:var(--is);color:var(--fg);box-shadow:0 1px 5px rgba(0,0,0,.25);font-size:13px;font-weight:600;white-space:nowrap}
.lp-dot{width:8px;height:8px;border-radius:50%;background:var(--am);flex:none}
.lp-pin{position:absolute;width:34px;height:42px;margin:-42px 0 0 -17px;display:block;filter:drop-shadow(0 1px 3px rgba(0,0,0,.4))}
.lp-ws{position:absolute;left:192px;top:12px;display:flex;gap:6px}.lp-wn{position:relative;display:block;width:64px;height:42px;border-radius:6px;box-shadow:0 0 0 2px var(--is),0 1px 6px rgba(0,0,0,.35)}.lp-wn>.p{display:flex;align-items:center;justify-content:center;width:64px;height:42px;border-radius:6px;overflow:hidden;background:var(--is);position:relative}
.lp-wn:hover,.lp-wn.on{box-shadow:0 0 0 2px var(--ac),0 1px 6px rgba(0,0,0,.35)}
.lp-f{position:relative;width:22px;height:22px;border-radius:50%;background:var(--is);display:inline-flex;align-items:center;justify-content:center;flex:none;box-shadow:0 1px 3px rgba(0,0,0,.35)}
.lp-f::before{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid var(--ce);border-top-color:var(--ac);border-right-color:var(--ac)}.lp-f .av{background:none;box-shadow:none;color:var(--fg);width:auto;height:auto;font-size:11px}
.lp-f.b{width:34px;height:34px}.lp-f.b::before{border-width:3px}.lp-f.b .av{font-size:11px}.lp-wn .lp-f{position:absolute;right:-5px;bottom:-7px}
.lp-sp{position:relative;display:flex;gap:2px;height:40px;flex:none;cursor:ew-resize}.lp-sp>button{position:relative;flex:1;min-width:0;height:40px;overflow:hidden;cursor:ew-resize}.lp-sp>button:first-of-type{border-radius:5px 0 0 5px}.lp-sp>button:hover{outline:2px solid var(--ac);outline-offset:-2px}
.lp-sp .t{position:absolute;bottom:1px;font-size:11px;line-height:15px;font-weight:600;color:white;text-shadow:0 0 3px black,0 1px 2px black;pointer-events:none}
.lp-sp .h{position:absolute;right:-2px;top:-4px;bottom:-4px;width:4px;border-radius:2px;background:var(--ac);box-shadow:0 0 0 1.500px var(--is)}
.lp-sp .e{position:absolute;top:2px;width:16px;height:16px;margin-left:-8px;border-radius:50%;background:var(--is);display:flex;align-items:center;justify-content:center;pointer-events:none}
.lp-fr{position:absolute;left:0;top:0}.lp-fr>img{position:absolute;left:0;top:0;width:100%;height:100%;max-width:none}
.lp-cd{position:absolute;background:var(--is);border-radius:10px;box-shadow:0 0 0 2px var(--ac),0 6px 20px rgba(0,0,0,.28);padding:12px;display:flex;flex-direction:column;gap:10px;font-size:13px}
.lp-cd .hdr{display:flex;align-items:center;gap:8px;height:28px}.lp-cd .hdr b{font-size:15px;font-weight:600}
.lp-cp{border-radius:8px;box-shadow:inset 0 0 0 1px var(--ac),0 0 0 1px var(--ac);padding:8px;display:flex;flex-direction:column;gap:8px}
.lp-ch{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 6px 0 3px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);background:var(--el);color:var(--fg);font-size:12px;align-self:flex-start;white-space:nowrap}.lp-ch:hover{color:var(--fg);background:var(--hv)}.lp-ch.on{background:var(--sel);box-shadow:inset 0 0 0 1px var(--ac)}
.lp-ch .p{display:block;width:32px;height:22px;border-radius:4px;overflow:hidden;flex:none;position:relative}
.lp-3{display:grid;grid-template-columns:auto auto auto;justify-content:space-between;gap:6px}.lp-3 button{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 8px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);font-size:12px;white-space:nowrap}.lp-3 button:hover{background:var(--hv)}.lp-3 svg{color:var(--f2)}
.lp-tl{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12px;line-height:16px}.lp-tl>.p{position:relative;border-radius:6px;overflow:hidden;background:var(--el);display:flex;align-items:center;justify-content:center;gap:10px;box-shadow:inset 0 0 0 1px var(--bd)}
.lp-mo{flex:none;border-radius:10px;box-shadow:inset 0 0 0 1px var(--ce);overflow:hidden;background:var(--is);display:flex;flex-direction:column}.lp-mo .in{padding:10px 12px 12px;display:flex;flex-direction:column;gap:10px}
.lp-mo .q{font-size:15px;line-height:20px;font-weight:600}.lp-rd{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:18px}.lp-rd .av{margin-top:-1px}
.lp-lv{position:relative;border-radius:8px;overflow:hidden;color:var(--fg);display:block;box-shadow:inset 0 0 0 1px var(--ce)}.lp-lv .p{position:relative;display:block;overflow:hidden}.lp-lv .c{display:flex;align-items:center;gap:8px;padding:7px 10px;font-size:12px;line-height:16px}
.lp-ol2{display:flex;align-items:center;gap:10px;padding:6px 10px 6px 6px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--bd);font-size:12px;line-height:16px;color:var(--fg);flex:none}.lp-ol2:hover{background:var(--el);color:var(--fg)}.lp-ol2>.p{width:52px;height:34px;border-radius:5px;overflow:hidden;flex:none;position:relative;background:var(--el);display:flex;align-items:center;justify-content:center}
.lp-mk{display:flex;gap:14px;align-items:center}.lp-mk>span{display:inline-flex;align-items:center;gap:3px;font-size:12px}.lp-mk .no{width:14px;height:14px;border-radius:50%;border:1.500px dashed var(--f3);display:inline-flex;align-items:center;justify-content:center;color:var(--f2)}
.lp-hd{position:absolute;display:flex;align-items:center;gap:7px;height:32px;padding:0 12px 0 9px;border-radius:8px;background:var(--is);color:var(--fg);box-shadow:0 1px 5px rgba(0,0,0,.25);font-size:13px;white-space:nowrap;cursor:pointer;user-select:none}.lp-hd:active{background:var(--sel)}
.lp-st:has(.lp-hd:active) .lp-now{visibility:hidden}
.lp-sg{position:relative;flex:1;min-height:0;overflow:hidden;background:radial-gradient(520px 420px at 44% 40%,color-mix(in srgb,var(--g-light) 38%,transparent),transparent 72%),linear-gradient(color-mix(in srgb,var(--g-sand) 72%,var(--g-rock)),color-mix(in srgb,var(--g-fog) 52%,var(--g-rock)) 46%,color-mix(in srgb,var(--g-deep) 72%,var(--g-rock)))}
.lp-sr,.lp-cr{position:relative;display:block;padding:3px;border-radius:9px;background:var(--is);color:var(--fg);box-shadow:0 1px 6px rgba(0,0,0,.35);font-size:12px;line-height:16px;text-align:left}.lp-sr>.p,.lp-cr>.p{position:relative;display:block;border-radius:6px;overflow:hidden;background:color-mix(in srgb,var(--g-fog) 52%,var(--g-rock))}.lp-sr>.c,.lp-cr>.c{display:block;padding:5px 6px 4px}.lp-sr.now,.lp-sr:hover{box-shadow:0 0 0 3px var(--ac),0 1px 6px rgba(0,0,0,.35)}
.lp-ey{position:absolute;right:4px;top:4px;width:20px;height:20px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center}
.lp-tx{padding:2px 7px 3px;border-radius:5px;background:var(--is);color:var(--fg)}
.lp-sg:has(.s0:hover) .lp-big{--r:color-mix(in srgb,var(--g-flame) 46%,var(--g-light))!important;--k:black!important}.lp-sg:has(.s1:hover) .lp-big{--r:color-mix(in srgb,var(--g-flame) 88%,var(--g-light))!important;--k:black!important}
.lp-o{width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1.500px var(--f3)}.lp-dk .ib.f{width:32px;height:32px;box-shadow:inset 0 0 0 1px var(--ce)}
/* kept */
.lp-ok{position:absolute;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:var(--is);color:var(--ok);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.lp-kp{display:flex;align-items:center;gap:10px;height:40px;padding:0 10px 0 3px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);font-size:13px;color:var(--fg);white-space:nowrap;flex:none}.lp-kp:hover{background:var(--el);color:var(--fg)}.lp-kp .p{width:52px;height:34px;border-radius:6px;overflow:hidden;flex:none}
/* his own hands: Blender */
.lp-bl{flex:1;min-height:0;display:flex;flex-direction:column}.lp-bl .f3d .stx{left:auto;right:12px;bottom:10px}
.lp-sel{filter:drop-shadow(1px 0 0 var(--g-flame)) drop-shadow(-1px 0 0 var(--g-flame)) drop-shadow(0 1px 0 var(--g-flame)) drop-shadow(0 -1px 0 var(--g-flame))}
.lp-sh{flex:none;position:relative;height:252px;border-top:1px solid var(--bd);background:radial-gradient(circle at 1px 1px,color-mix(in srgb,var(--f3) 45%,transparent) 1px,transparent 1.400px) 0 0/20px 20px,var(--is);overflow:hidden}
.lp-nd{position:absolute;border-radius:6px;background:var(--el);box-shadow:0 0 0 1px var(--bd),0 3px 10px rgba(0,0,0,.35);font-size:11px;line-height:16px;color:var(--fg)}.lp-nd.on{box-shadow:0 0 0 1.500px white,0 3px 10px rgba(0,0,0,.35)}.lp-nd>b{display:block;padding:3px 9px;border-radius:6px 6px 0 0;font-weight:600;color:white}
.lp-nd .r{position:relative;display:flex;align-items:center;height:22px;padding:0 9px;gap:8px}.lp-nd .r i{margin-left:auto;font-style:normal;font-variant-numeric:tabular-nums}.lp-nd .r.o{justify-content:flex-end}
.lp-nd .r::before{content:"";position:absolute;left:-4px;width:8px;height:8px;border-radius:50%;background:var(--sk,var(--f2))}.lp-nd .r.o::before{left:auto;right:-4px}.lp-nd .r.n::before{display:none}.lp-sq{width:44px;height:14px;border-radius:3px;margin-left:auto;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25)}
/* this like that */
.lp-tk{display:flex;gap:6px}.lp-tk button{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;height:28px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);font-size:12px;color:var(--f2)}.lp-tk button:hover{background:var(--hv)}.lp-tk button.on{background:var(--sel);box-shadow:inset 0 0 0 1px var(--ac);color:var(--fg)}
/* trying an agent's work */
.lp-tr{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 4px var(--ac),inset 0 0 0 5.500px white}
.lp-hi{position:absolute;display:flex;align-items:center;gap:8px;padding:7px 14px 7px 10px;border-radius:8px;background:color-mix(in srgb,var(--g-deep) 38%,black);color:white;font-size:15px;line-height:20px;font-weight:600;white-space:nowrap;transform:translateX(-50%) scale(1.25)}
/* the runs */
.lp-gh{color:white}.lp-cw{position:absolute;inset:0;pointer-events:none;filter:drop-shadow(0 1px 1px rgba(40,50,20,.55))}.lp-gx{color:color-mix(in srgb,var(--g-deep) 72%,black)}.lp-bf{display:none}.lp-b:has(#lpr0:checked) .lp-bf{display:block}.lp-b:has(#lpr0:checked) .lp-wi{display:none}
.lp-vo .lp-bf,.lp-vo .lp-wi{font-size:13px}
.lp-sw2{display:flex;height:32px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);flex:none;font-size:13px}.lp-sw2 label{position:relative;display:flex;align-items:center;padding:0 12px;border-radius:6px;cursor:pointer;color:var(--f2)}.lp-sw2 input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.lp-sw2 label:has(:checked){background:var(--sel);box-shadow:inset 0 0 0 1px var(--ac);color:var(--fg)}.lp-sw2 label:has(:focus-visible){outline:2px solid var(--ac);outline-offset:2px}
.lp-tg{position:absolute;height:30px;padding:0 11px 0 9px;gap:7px;font-size:13px;font-weight:600;transform:translateX(-50%)}.lp-tg .x{width:9px;height:9px;border-radius:50%;background:var(--g-heat);flex:none}
@media (prefers-reduced-motion:no-preference){.lp-sw{animation:lpsw 3.200s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 0}@keyframes lpsw{from{transform:rotate(-3.500deg)}to{transform:rotate(3.500deg)}}.lp-f::before{animation:lpsp 2.400s linear infinite}@keyframes lpsp{to{transform:rotate(360deg)}}}
"""
kit.P.setdefault("ask", "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM6.200 6.400a1.850 1.850 0 1 1 2.700 1.650c-.600.300-.900.650-.900 1.250M8 11.300h.01")

# the brass as it was, the first try, and as it is when he sees it again
# (its colour, and what its shade goes to)
OLD = "color-mix(in srgb,var(--g-flame) 46%,var(--g-light));--k:black"
TRY = "color-mix(in srgb,var(--g-flame) 88%,var(--g-light));--k:black"
NEW = "color-mix(in srgb,var(--g-light) 62%,oklch(from var(--g-flame) .84 .17 74));--k:color-mix(in srgb,var(--g-flame) 62%,var(--g-route))"
WORDS = "Warmer, closer to the lantern."


# ---------------------------------------------------------------- the bell post: one drawing, used at every size and in every brass
_NAMES = ((s_work._WOOD, "w"), (s_work._BALL, "l"), (s_work._BRASS, "r"), (s_work._IRON, "i"), (s_work._STONE, "s"))


def _paths(faces, yaw, pitch):
    """The kit's own drawing of these faces, 100 px a metre, with short names for its colours so that a page can change the brass."""
    all_, s_work._BELL = s_work._BELL, faces
    try:
        svg = s_work.bell_svg(100, yaw=yaw, pitch=pitch, ground=False)
    finally:
        s_work._BELL = all_
    out = "".join(re.findall(r"<path[^>]*></path>", svg))
    for long_, short in _NAMES:
        out = out.replace(long_, f"var(--{short})")
    out = re.sub(r'fill="([^"]*)" stroke="[^"]*" stroke-width="[^"]*"', r'color="\1"', out)
    return re.sub(r"(var\(--r\) \d+%),black", r"\1,var(--k)", out)


def model(yaw=-24, pitch=14, swing=False, cls=""):
    mid = lambda f, i: sum(p[i] for p in f[0]) / len(f[0])
    hangs = lambda f: f[1] == s_work._BRASS or (f[1] == s_work._IRON and mid(f, 0) > .4)
    a, b = [f for f in s_work._BELL if not hangs(f)], [f for f in s_work._BELL if hangs(f)]
    return f'<g class="lp-m">{_paths(a, yaw, pitch)}<g class="{"lp-sw" if swing else ""} {cls}">{_paths(b, yaw, pitch)}</g></g>'


def defs():
    """Once on a page: the drawing that every bell() on it repeats."""
    return f'<svg width="0" height="0" class="lp-a" aria-hidden="true"><defs><g id="lpb">{model()}</g></defs></svg>'


def bell(ppm, x, y, brass=OLD, cls="", label="", inner=None, soft=0):
    """The post with its foot at (x, y), ppm pixels a metre."""
    a = f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    f = f"filter:blur({soft}px);" if soft else ""
    return (f'<svg class="mdl lts lp-bell {cls}" {a} width="{1.8 * ppm:.1f}" height="{2.6 * ppm:.1f}" viewBox="0 0 180 260" '
            f'style="position:absolute;background:none;overflow:visible;{f}left:{x - .9 * ppm:.1f}px;top:{y - 2.34 * ppm:.1f}px;--r:{brass}">{inner or "<use href=" + chr(34) + "#lpb" + chr(34) + "></use>"}</svg>')


def close(w, h, brass=OLD, ppm=60, at=(.30, 1.52), bg=True, inner=None, cls=""):
    """The bell itself on a quiet ground: at is the point of the model, in metres, that stands in the middle."""
    g = "background:linear-gradient(color-mix(in srgb,var(--g-sand) 70%,var(--g-rock)),color-mix(in srgb,var(--g-fog) 45%,var(--g-rock)));" if bg else ""
    return f'<span style="position:relative;display:block;width:{w}px;height:{h}px;overflow:hidden;{g}">{bell(ppm, w / 2 - at[0] * ppm, h / 2 + at[1] * ppm, brass, inner=inner, cls=cls)}</span>'


# ---------------------------------------------------------------- the game
FOOT = (486, 454)  # of the second post, in the picture


# the near hill in the picture has teeth where its light ends, and hard steps along its edge. These lines are the same edges, smooth
_CREST = "M-4 397.500C28 392 62 388.500 100 388.500C140 389 172 393 190 401.500C197 405 201 407.500 205 409"
_RIDGE = "M205 409C214 405.500 226 405.500 236 410C250 417 266 437 285 462.500C300 481 318 503 327 520C334 533 339 541 343 550C346 580 341 625 303 678"
_LIGHT = "M188 400C201 406 210 418 207.500 432C203 456 192 482 181 502C168 526 130 546 98 568C68 589 36 612 -4 636"
_grad = lambda i, y0, y1, *st: (f'<linearGradient id="{i}" gradientUnits="userSpaceOnUse" x1="0" y1="{y0}" x2="0" y2="{y1}">' + "".join(f'<stop offset="{(y - y0) / (y1 - y0):.3f}" stop-color="rgb({c})"></stop>' for y, c in st) + "</linearGradient>")


def near(ox=0, oy=OY, z=Z):
    """The near hill and the first post, mended: laid over the picture, in its own colours. (ox, oy): what is cut from the picture, in px on the screen."""
    line = lambda d, c, w, more="": f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" {more}></path>'
    defs_ = (_grad("lpn1", 400, 640, (400, "96,107,51"), (448, "78,93,48"), (505, "74,91,46"), (530, "90,98,57"), (556, "122,109,80"), (580, "122,101,88"), (640, "110,91,89"))
             + _grad("lpn2", 400, 640, (400, "137,147,67"), (430, "141,149,67"), (460, "125,141,66"), (490, "131,147,67"), (520, "157,163,75"), (640, "162,163,72"))
             + _grad("lpn3", 405, 678, (405, "92,103,49"), (425, "116,106,68"), (440, "140,112,90"), (464, "139,116,98"), (500, "134,108,87"), (545, "139,111,92"), (600, "125,102,90"), (678, "112,92,86"))
             + _grad("lpn4", 458, 511, (458, "112,74,54"), (468, "88,59,45"), (482, "67,45,33"), (511, "57,38,29"))
             + '<radialGradient id="lpn5" cx=".42" cy=".36" r=".68"><stop offset="0" stop-color="rgb(243,232,219)"></stop><stop offset=".6" stop-color="rgb(230,214,199)"></stop><stop offset="1" stop-color="rgb(196,176,158)"></stop></radialGradient>'
             + f'<clipPath id="lpnh"><path d="{_CREST}{_RIDGE.replace("M205 409", "", 1)}L-4 678Z"></path></clipPath><clipPath id="lpnl"><path d="{_LIGHT}L-4 380H188Z"></path></clipPath>'
             + "".join(f'<filter id="lpnb{n}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="{n}"></feGaussianBlur></filter>' for n in (2, 5)))
    sand = line("M289 463C304 480 323 503 332 520C339 533 344 541 347 547", "rgb(171,141,107)", 9, 'filter="url(#lpnb2)"')
    side = f'<g clip-path="url(#lpnh)">{line(_RIDGE, "url(#lpn3)", 13, "filter=" + chr(34) + "url(#lpnb2)" + chr(34))}{line(_LIGHT, "url(#lpn1)", 40, "filter=" + chr(34) + "url(#lpnb5)" + chr(34))}<g clip-path="url(#lpnl)">{line(_LIGHT, "url(#lpn2)", 64, "filter=" + chr(34) + "url(#lpnb5)" + chr(34))}</g></g>'
    rim = line(_CREST, "rgb(104,115,54)", 1.6) + line(_RIDGE, "url(#lpn3)", 2) + line("M267 436C272 430.500 281 427 288 427C296 428 302 433 305 440", "rgb(112,101,117)", 2)
    post = ('<path d="M324.400 456H337L344.600 508.500C342 512.500 332 512.500 329.200 509.500Z" fill="rgb(171,141,107)" stroke="rgb(171,141,107)" stroke-width="2.400"></path><path d="M324.800 456H336.600L344 508.200C341.500 511.600 332.500 511.600 329.800 509Z" fill="url(#lpn4)"></path>'
            '<path d="M333.500 460L340.500 510.500C343 510 344 509 344 508.200L336.600 456Z" fill="black" fill-opacity=".10"></path><circle cx="328.500" cy="450.300" r="10" fill="url(#lpn5)"></circle>')
    return (f'<svg class="lp-a" style="left:{-ox:.1f}px;top:{380 * z - oy:.1f}px;pointer-events:none" width="{360 * z:.1f}" height="{295 * z:.1f}" viewBox="0 380 360 295" aria-hidden="true"><defs>{defs_}</defs>{sand}{side}{rim}{post}</svg>')


def game_pic(w, ox, brass=OLD, over="", alt="The Narrows at dusk: the Keeper walks past the bell post with the lantern lit", now="", under=""):
    b = bell(47 * Z, FOOT[0] * Z - ox, FOOT[1] * Z - OY, brass, soft=.3, cls=now)
    return shot("narrows", w, H, (ox + w / 2) / Z, (OY + H / 2) / Z, Z, alt=alt, style="position:absolute;left:0;top:0", inner=near(ox) + under + b + over)


def at_xy(x, y, ox=0):
    return x * Z - ox, y * Z - OY


KEEPER = [(514, 349), (516, 341), (521, 336), (526, 333), (532, 336), (537, 341), (539, 349), (538, 353), (537, 358), (534, 363), (536, 365), (540, 385), (545.5, 403), (540, 409), (530, 411.5), (518, 409), (511.5, 404), (515, 385), (519, 365), (520, 363), (517, 358), (516, 353)]
LAMP = [(543.5, 368), (546, 366.5), (557, 366.5), (560.5, 369), (560.5, 387), (551, 388), (544, 384)]
_pct = lambda pts: "polygon(" + ",".join(f"{x / 12:.2f}% {y / 6.75:.2f}%" for x, y in pts) + ")"


def spot(t):
    """Where the Keeper stood at second t of this run, in the picture, and how large. As on GameTimeline: sets out at 0:20, waits at the second post, goes on at 0:40."""
    a, b, c = (358, 490), (513, 431), (529, 410)
    k = min(1, max(0, (t - 20) / 11))
    x, y = a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k
    if t > 40:
        x, y = c
    return x, y, (44 + (y - 403) * (54.4 - 44) / 51) / 45.4


def frame(t, w, h, z=.24, brass=OLD):
    """The game at second t: the same picture, the Keeper put where the run had it. Small only."""
    x, y, k = spot(t)
    pw, ph = 1200 * z, 675 * z
    ox, oy = min(max((x + 22) * z - w / 2, 0), pw - w), min(max((y - 34) * z - h / 2, 0), ph - h)
    im = lambda st: pic("narrows", "", style=st)
    moved = ""
    if t <= 40:
        gone = [(508, 330), (564, 330), (566, 372), (548, 390), (549, 414), (508, 414)]
        src = [(a - 100, b + 27) for a, b in gone]
        go = f"transform-origin:{529 / 12:.2f}% {410 / 6.75:.2f}%;transform:translate({(x - 529) * z:.1f}px,{(y - 410) * z:.1f}px) scale({k:.2f})"
        moved = im(f"clip-path:{_pct(src)};transform:translate({100 * z:.1f}px,{-27 * z:.1f}px)") + im(f"clip-path:{_pct(KEEPER)};{go}") + im(f"clip-path:{_pct(LAMP)};{go}")
    return (f'<span class="lp-fr" style="left:{-ox:.1f}px;top:{-oy:.1f}px;width:{pw:.1f}px;height:{ph:.1f}px">{im("")}{moved}{bell(47 * z, FOOT[0] * z, FOOT[1] * z, brass)}</span>')


def _keeper():
    """The Keeper as the game has him, drawn, so that he can stand anywhere. His foot is at (0, 0), 76 high; --kl is his lantern."""
    g = lambda i, a, b, x="0 0 1 0": '<linearGradient id="{}" x1="{}" y1="{}" x2="{}" y2="{}"><stop offset="0" stop-color="rgb({})"></stop><stop offset="1" stop-color="rgb({})"></stop></linearGradient>'.format(i, *x.split(), a, b)
    return (g("lpk1", "233,196,28", "250,214,26") + g("lpk2", "244,198,30", "222,164,14", "0.3 0 0.7 1") + g("lpk3", "246,230,200", "232,206,160", "0 0 0 1")
            + '<g id="lpk"><circle cx="-2.500" cy="-56.500" r="10.500" fill="url(#lpk3)"></circle><path d="M-11 -47H6.500L16.500 -8C16 -3 12 0 1 .500C-10 0 -17.500 -3 -17.500 -7Z" fill="url(#lpk1)"></path><path d="M6.500 -47L16.500 -8C16 -4 13 -1.500 6 -.300L2 -47Z" fill="rgb(255,224,60)" fill-opacity=".45"></path>'
              '<path d="M-15 -59.500C-15 -71 -9 -77.500 -2.500 -77.500S10.500 -71 10.500 -59.500C6 -56.800 -10.500 -56.800 -15 -59.500Z" fill="url(#lpk2)"></path><rect x="14.500" y="-43.500" width="17" height="21" rx="3" style="fill:var(--kl,rgb(254,253,236))"></rect></g>')


def keeper(x, y, k=1.0, glow=.8, ox=0, cls="", style=""):
    """The Keeper with his foot at (x, y) in the picture, k as large as he is beside the bell. glow: how much light his lantern throws. Needs keeper_defs() on the page."""
    px, py = at_xy(x, y, ox)
    q = k * Z
    halo = f'<circle cx="23" cy="-33" r="62" fill="url(#lpkg)" opacity="{glow}"></circle>' if glow else ""
    return f'<svg class="lp-a {cls}" style="left:{px - 90 * q:.1f}px;top:{py - 100 * q:.1f}px;pointer-events:none;{style}" width="{180 * q:.1f}" height="{130 * q:.1f}" viewBox="-90 -100 180 130" aria-hidden="true">{halo}<use href="#lpk"></use></svg>'


def keeper_defs():
    return ('<svg width="0" height="0" class="lp-a" aria-hidden="true"><defs>' + _keeper() + '<radialGradient id="lpkg"><stop offset="0" stop-color="rgb(255,244,190)" stop-opacity=".95"></stop><stop offset=".3" stop-color="rgb(255,236,170)" stop-opacity=".5"></stop>'
            '<stop offset="1" stop-color="rgb(255,230,160)" stop-opacity="0"></stop></radialGradient></defs></svg>')


def gone(ox=0):
    """The bar without the Keeper: sea and sand over the place where he stood, and his lamp light off the sand."""
    edge = "M500 393.800C517 391.500 531 386 543 379.500C552 374.500 560 369.500 569 365.500C578 361.800 586 358.300 595 355"
    fade = "mask-image:linear-gradient(90deg,transparent 35.8%,black 36.6%,black 41.6%,transparent 42.3%)"
    sea = [(503, 324), (582, 324), (582, 361), (569, 366), (556, 372.500), (543, 380), (522, 390), (503, 394)]
    return (pic("narrows", "", style=f"position:absolute;max-width:none;width:{1200 * Z:.0f}px;height:{675 * Z:.0f}px;left:{74 * Z - ox:.1f}px;top:{-OY}px;clip-path:{_pct([(a - 74, b) for a, b in sea])};{fade}")
            + f'<svg class="lp-a" style="left:{430 * Z - ox:.1f}px;top:{300 * Z - OY:.1f}px;pointer-events:none" width="{330 * Z:.1f}" height="{220 * Z:.1f}" viewBox="430 300 330 220" aria-hidden="true"><defs>'
            + '<linearGradient id="lpg2" gradientUnits="userSpaceOnUse" x1="500" y1="0" x2="590" y2="0"><stop offset="0" stop-color="rgb(240,220,161)"></stop><stop offset=".6" stop-color="rgb(243,228,172)"></stop><stop offset="1" stop-color="rgb(236,214,156)"></stop></linearGradient>'
              '<radialGradient id="lpg3" gradientUnits="userSpaceOnUse" cx="560" cy="402" r="128" gradientTransform="translate(560 402) scale(1 .62) translate(-560 -402)"><stop offset="0" stop-color="rgb(206,186,160)"></stop><stop offset=".5" stop-color="rgb(220,204,184)"></stop><stop offset="1" stop-color="white"></stop></radialGradient>'
              '<filter id="lpgb" x="-20%" y="-90%" width="140%" height="280%"><feGaussianBlur stdDeviation="3"></feGaussianBlur></filter><filter id="lpgc" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.200"></feGaussianBlur></filter>'
              f'<clipPath id="lpgs"><path d="{edge}V430H500Z"></path></clipPath><clipPath id="lpgw"><path d="{edge}V318H500Z"></path></clipPath>'
              f'<clipPath id="lpgt"><path d="M430 409C452 401 480 395.500 500 393.800{edge[len("M500 393.800"):]}C612 349 640 340 672 338L760 356V520H430Z"></path></clipPath></defs>'
              f'<g clip-path="url(#lpgw)"><path d="{edge}" fill="none" stroke="rgb(163,187,180)" stroke-width="20" filter="url(#lpgb)"></path></g>'
              f'<g clip-path="url(#lpgs)"><path d="M503 386L570 360L590 350V384C594 390 592 394 586 397L556 412L540 416H512L503 408Z" fill="url(#lpg2)" filter="url(#lpgb)"></path><path d="{edge}" fill="none" stroke="rgb(224,200,146)" stroke-width="3" filter="url(#lpgc)"></path></g>'
              '<rect x="430" y="300" width="330" height="220" fill="url(#lpg3)" clip-path="url(#lpgt)" style="mix-blend-mode:multiply"></rect></svg>')


LOOK = "Look back at"


def strip(w=SW, n=7, end=41, span=30, events=((38, "bell", "The bell rang, 10 s before the water"),), brass=OLD, tip=LOOK):
    """The last seconds as frames. He drags back through it, and Claude gets the same frames: always these seven, wider where there is room. (n stays for older calls.)"""
    n = 7
    step = span / (n - 1)
    fw = (w - 2 * (n - 1)) / n
    s = lambda t: f"0:{round(t):02d}"
    safe = "Dragging only looks: nothing changes until you say something" if tip == LOOK else ""
    b = "".join(f'<button aria-label="{tip} {s(end - span + i * step)}" title="{tip} {s(end - span + i * step)}{". " + safe if safe else ""}">{frame(end - span + i * step, fw, 40, brass=brass)}</button>' for i in range(n))
    e = "".join(f'<span class="e" style="left:{(t - end + span) / span * (w - fw) + fw / 2:.0f}px" title="{tx}">{ic(i, 11)}</span>' for t, i, tx in events)
    return (f'<div class="lp-sp" style="width:{w}px" role="group" aria-label="The last {span} seconds. {safe or "Drag to go back"}"{f" title={chr(34)}{safe}{chr(34)}" if safe else ""}>{b}<span class="t" style="left:5px">{s(end - span)}</span>'
            f'<span class="t" style="right:7px">{s(end)}</span>{e}<span class="h" aria-hidden="true"></span></div>')


# ---------------------------------------------------------------- pointing
def outline(w, h, d, vb):
    return f'<svg width="{w:.0f}" height="{h:.0f}" viewBox="{vb}" aria-hidden="true"><path d="{d}" fill="white" fill-opacity=".10" stroke="white" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"></path></svg>'


def hot(name, pts, ox=0, href=None, on=False, news=False, drawn="", side="top"):
    """Something he can point at: a thin outline and its name, on hover and on focus. pts: its shape, in the picture. drawn: its outline, if it has a better one."""
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    x0, y0 = at_xy(min(xs), min(ys), ox)
    w, h = (max(xs) - min(xs)) * Z, (max(ys) - min(ys)) * Z
    d = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in pts) + "Z"
    o = drawn or outline(w, h, d, f"{min(xs)} {min(ys)} {max(xs) - min(xs)} {max(ys) - min(ys)}")
    pos = f"left:{w / 2:.0f}px;top:-34px;transform:translateX(-50%)" if side == "top" else f"right:{w + 2:.0f}px;top:2px"
    nm = f'<span class="lp-nm" style="{pos}">{"<i class=" + chr(34) + "lp-dot" + chr(34) + "></i>" if news else ""}{name}</span>'
    st = f'style="left:{x0:.0f}px;top:{y0:.0f}px;width:{w:.0f}px;height:{h:.0f}px"'
    c = f'class="lp-hot{" on" if on else ""}"'
    return f'<a {c} href="{href}" aria-label="{name}" {st}>{o}{nm}</a>' if href else f'<button {c} aria-label="{name}" {st}>{o}{nm}</button>'


def things(ox=0):
    def post(x, y, r, fx, fy, w):  # its ball, then its foot
        ball = [(x + r * math.cos(math.radians(a_)), y + r * math.sin(math.radians(a_))) for a_ in range(125, 416, 29)]
        return ball + [(fx + w, fy), (fx - w, fy)]
    tower = [(806, 33), (831, 60), (821, 63), (821, 80), (834, 81), (833, 91), (823, 92), (821, 239), (761, 236), (779, 92), (772, 91), (772, 81), (787, 80), (787, 62), (780, 60)]
    sand = [(596, 359), (619, 346), (664, 340), (700, 341), (718, 347), (741, 377), (675, 397), (650, 405), (640, 414), (625, 425), (600, 428), (585, 431), (571, 440), (560, 420), (560, 390)]
    return (hot("Lighthouse", tower, ox, side="left") + hot("The sand", sand, ox) + hot("First post", post(328.6, 450.4, 10.5, 336.5, 511, 7.5), ox) + hot("Third post", post(601.4, 359, 7, 601.5, 404, 5), ox)
            + hot("Fourth post", post(687, 337.5, 6.5, 686.5, 372, 4.5), ox) + hot("The Keeper", KEEPER, ox) + hot("The lantern", LAMP, ox))


def bell_hot(ox=0, **kw):
    x, y = at_xy(*FOOT, ox)
    pts = [(472, 349), (520, 349), (520, 458), (472, 458)]
    x0, y0 = at_xy(472, 349, ox)
    o = bell(47 * Z, x - x0, y - y0, cls="lp-ol")
    return hot("Bell post", pts, ox, drawn=o, **kw)


def ringed(ox=0, brass=OLD):
    return bell(47 * Z, *at_xy(*FOOT, ox), brass, cls="lp-rg")


def join(x0, y0, x1, y1):
    """The short line from a card to the thing it speaks about."""
    d = f"M{x0} {y0}L{x1} {y1}"
    return (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><path d="{d}" stroke="white" stroke-width="5"></path><path d="{d}" stroke="var(--ac)" stroke-width="2.500"></path>'
            f'<circle cx="{x1}" cy="{y1}" r="4.500" fill="var(--ac)" stroke="white" stroke-width="1.500"></circle></svg>')


def pin(x, y, icon, tip, href):
    return (f'<a class="lp-pin" style="left:{x:.0f}px;top:{y:.0f}px" href="{href}" aria-label="{tip}" title="{tip}"><svg width="34" height="42" viewBox="0 0 34 42" aria-hidden="true">'
            f'<path d="M17 41C12 34 2 27 2 16.500a15 15 0 0 1 30 0C32 27 22 34 17 41Z" fill="var(--am)" stroke="white" stroke-width="2"></path></svg><span class="lp-a" style="left:8px;top:8px;color:black">{ic(icon, 18)}</span></a>')


def cursor(x, y):
    return (f'<svg class="lp-a" style="left:{x}px;top:{y}px;pointer-events:none" width="18" height="24" viewBox="0 0 18 24" aria-hidden="true"><path d="M2 1.500v17l4.200-4 2.700 6.300 3-1.300-2.700-6.200H15Z" '
            f'fill="black" stroke="white" stroke-width="1.500" stroke-linejoin="round"></path></svg>')


# ---------------------------------------------------------------- who is at work, as pictures
def face(k, big=False):
    return f'<span class="lp-f{" b" if big else ""}">{av(k)}</span>'


def windows(ar="lamp", on=None, brass=TRY):
    """A small window on what each agent makes now. As many as the status bar counts."""
    hint = '<span class="p" style="background:color-mix(in srgb,var(--g-deep) 38%,black)"><span style="color:white">' + ic("bell", 18) + "</span></span>"
    im = lambda key, cx, cy, z: f'<span class="p">{pic(key, "", style=f"position:absolute;max-width:none;width:{1200 * z:.0f}px;height:{675 * z:.0f}px;left:{32 - cx * z:.0f}px;top:{21 - cy * z:.0f}px")}</span>'
    items = [("LV", im("gull", 690, 330, .16), "Level designer: the finished look of Gull Steps, third of four steps", "WorldAgent"),
             ("AR", im("night", 659, 160, .26), "3D artist: one warm lamp inside the lighthouse", "AssetLamp") if ar == "lamp" else
             ("AR", f'<span class="p">{close(64, 42, brass, ppm=40)}</span>', "3D artist: the brass of the bell", "GameWatch"),
             ("SO", f'<span class="p">{wave(48, 26, 3)}</span>', "Sound designer: steps on wet sand, four in turn", "Sound"),
             ("D", hint, "Designer: the hint the first time the bell rings", "DesignHud"),
             ("T1", im("playtest", 520, 400, .16), "Tester 1: does it ring 10 s before the water? One check did not run", "Landing")]
    return ('<div class="lp-ws" role="group" aria-label="Who is at work, 5">'
            + "".join(f'<a class="lp-wn{" on" if k == on else ""}" href="{to}.dc.html" aria-label="{t}" title="{t}">{p}{face(k)}</a>' for k, p, t, to in items) + "</div>")


# ---------------------------------------------------------------- the deck
def deck(*parts):
    return f'<div class="lp-dk">{"".join(parts)}</div>'


def main_btn(text, icon, href, key="space", kind="p", tip=""):
    return btn(text, kind + " w", href=href, icon=icon, key=key).replace("<a ", f'<a title="{tip or text}" ', 1)


def voice(who, text, tail=""):
    """The conversation while it is closed: one line, with the answers that take one click."""
    t = tail.replace('class="ib"', 'class="ib f"')
    return f'<div class="lp-vo" style="flex:1">{av(who)}<p>{text}</p>{f"<span class={chr(34)}row g6{chr(34)} style={chr(34)}margin-left:4px{chr(34)}>{t}</span>" if t else ""}</div>'


def say(words="Say something", w=440):
    return f'<div class="lp-say" style="width:{w}px;flex:none" role="textbox" aria-label="{words}" title="Type, or hold the microphone and talk"><span class="grow">{words}</span>{ib("mic", "Hold to talk", href="GameNotes.dc.html")}</div>'


def place_plate():
    return f'<a class="lp-pl lp-at" href="World.dc.html" title="The Narrows: finished, and being played. Next step: you accept it">The Narrows{state("Finished", words=False)}</a>'


def hud(water="bell"):
    """The game's own two marks, as on DesignHud. They belong to the game, not to the app. water: falling | rising | bell."""
    return f'<span class="lp-a" style="left:20px;bottom:16px">{flame(.9, 58)}</span><span class="lp-a" style="right:20px;bottom:16px">{tide(water, 58)}</span>'


def screen(picture, over, deck_, right="", card="", who="lamp", top=True, water="bell", **kw):
    use(LANTERN)
    tools = (ib("speaker", "Sound is on", size=24) + ib("clock", "The whole last minute", size=24, href="GameTimeline.dc.html") + ib("compare", "Versions to flip through", size=24, href="GameCompare.dc.html")
             + ib("expand", "Fill the window", size=24))
    st = f'<div class="lp-st">{picture}{hud(water)}{over}{place_plate()}{windows(who)}</div>' if top else picture
    main = tabs("game") + sections("game", "play", tools) + f'<div class="lp-b">{defs()}{st}{deck_}{card}</div>'
    kw.setdefault("places", place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))
    return app(main, right, right_on="lead" if right else None, run="up", **kw)


# ---------------------------------------------------------------- the card on the thing, which is also the message box
def chip_(open_=False):
    p = f'<span class="p">{close(32, 22, ppm=22)}</span>'
    tip = "What Claude gets with your words"
    return f'<a class="lp-ch{" on" if open_ else ""}" href="{"GamePointed" if open_ else "GamePack"}.dc.html" aria-expanded="{"true" if open_ else "false"}" title="{tip}">{p}Bell post{ic("chev", 12)}</a>'


def compose(open_=False):
    return (f'<div class="lp-cp" role="group" aria-label="Say what you think">{chip_(open_)}<div class="row g6"><span class="grow" style="font-size:15px;line-height:20px;padding-left:4px">{WORDS}<span style="display:inline-block;width:1px;height:17px;background:var(--fg);vertical-align:-3px;margin-left:1px"></span></span>'
            f'{ib("mic", "Hold to talk")}{btn("Send", "p", href="GameSaid.dc.html", key="↵")}</div></div>')


def three(*items):
    return '<div class="lp-3" role="group" aria-label="Suggestions">' + "".join(f'<button title="{tip}">{ic(i, 14)}{t}</button>' for i, t, tip in items) + "</div>"


def thing_card(top, body, h=None, news="New today, by the 3D artist"):
    links = (ib("cube", "The model and its checks", href="ArtTask.dc.html") + ib("map", "Where it stands in the world", href="World.dc.html") + ib("speaker", "Its sound", href="SoundBell.dc.html")
             + ib("flag", "The request it belongs to: a warning bell before the bar floods", href="Request.dc.html")
             + '<span style="width:1px;height:16px;background:var(--ce);margin:0 4px"></span>' + ib("x", "Close (esc)", href="GamePaused.dc.html"))
    return (f'<section class="lp-cd" style="left:{SX - 12}px;top:{top}px;width:{SW + 24}px;{f"height:{h}px" if h else ""}" aria-label="Bell post"><div class="hdr"><b>Bell post</b>{state("Finished", words=False)}'
            f'<i class="lp-dot" style="margin-left:4px" title="New, and it waits for you" role="img" aria-label="New, and it waits for you"></i><span class="m s">{news}</span><span class="grow"></span><span class="row" style="gap:0;margin-right:-6px">{links}</span></div>{body}</section>')


def tile(w, h, picture, words, tip, cls=""):
    return f'<div class="lp-tl {cls}" style="width:{w}px" title="{tip}"><span class="p" style="height:{h}px">{picture}</span><span>{words}</span></div>'


# ---------------------------------------------------------------- the Lead, as a stack of moments
def moment(picture, words, *rows, waits=False):
    """One thing he said, from the moment he pointed to the moment he keeps it."""
    return f'<section class="lp-mo" aria-label="{words}">{picture}<div class="in"><p class="q row" style="gap:8px"><span class="grow">{words}</span>{WAITS if waits else ""}</p>{"".join(rows)}</div></section>'


WAITS = '<i class="lp-dot" title="Waits for you" role="img" aria-label="Waits for you"></i>'


def older(picture, words, right, href, tip):
    return f'<a class="lp-ol2" href="{href}.dc.html" title="{tip}"><span class="p">{picture}</span><span class="grow">{words}</span>{right}</a>'


def reading(text, tip="Not what I meant"):
    return f'<div class="lp-rd">{av("L")}<p class="grow">{text}</p>{ib("undo", tip, size=24)}</div>'


def cut(w, h, cx, cy, z, brass=OLD, ring=False, over="", style=""):
    """A piece of this moment, near the bell."""
    x, y = w / 2 - cx * z, h / 2 - cy * z
    b = bell(47 * z, FOOT[0] * z + x, FOOT[1] * z + y, brass, cls="lp-rg" if ring else "")
    return shot("narrows", w, h, cx, cy, z, alt="", style=style, inner=b + over)


STACK = 336
SEEN = lambda: (f'<div style="position:relative">{cut(STACK, 128, 535, 398, 1.02, ring=True)}<button class="lp-pl" style="left:8px;bottom:8px;height:26px;padding:0 9px 0 6px;gap:5px;font-size:12px" title="Play this moment again">{ic("play", 12)}0:41</button></div>')


def lead(card, placeholder, to="<b>Lead</b>"):
    pips_ = '<span class="pp" role="img" aria-label="1 of 5 tasks done"><i class="p"></i><i class="r"></i><i class="r"></i><i class="r"></i><i></i></span>'
    before = (older(f'<span style="display:flex">{wave(40, 24, 1)}</span>', "Add the bell. Keep the tension.", pips_, "Request", "09:28. One request, five tasks: 1 done")
              + older(pic("home", "", style="height:34px;object-position:60% 40%"), "Home Rock, accepted", ic("check", 14, "color:var(--ok)"), "PlanSlice", "Accepted on 18 December"))
    return panel("Lead", card + before, tools=ib("clock", "Everything you said", size=24), width=360, end=False, label="Lead", foot=composer(to, placeholder))


def marks_(*items):
    """Checks as marks: (icon, what became of it, tooltip) and, if it has one, a word: how many checks, or for one that did not run, which."""
    out = ""
    for icon, res, tip, *word in items:
        w = f'<span style="{"margin-left:3px" if res == "none" else ""}">{word[0]}</span>' if word else ""
        m = w + ic("check", 13, "color:var(--ok)") if res == "pass" else w + ic("x", 13, "color:var(--dg)") if res == "fail" else f'<span class="no">{ic("minus", 10)}</span>{w or "Did not run"}'
        out += f'<span role="img" aria-label="{tip}" title="{tip}">{ic(icon, 15, "color:var(--f2)") if icon else ""}{m}</span>'
    return f'<div class="lp-mk" role="group" aria-label="What was checked">{out}</div>'


# ---------------------------------------------------------------- 1
def game(**kw):
    # Play it. Is anything wrong?
    x, y = at_xy(FOOT[0], 350)
    over = pin(x + 1, y - 2, "bell", "The bell post is new. Look at it", "GamePointed.dc.html")
    d = deck(main_btn("Pause", "pause", "GamePaused.dc.html"), voice("L", "Does the bell post fit?", tail=ib("check", "It fits. Keep it") + ib("target", "Look at it up close", href="GamePointed.dc.html")), say())
    return screen(game_pic(W, 0), over, d, **kw)


# ---------------------------------------------------------------- 2
def paused(**kw):
    # What do you want to point at?
    x, y = at_xy(FOOT[0], FOOT[1])
    over = f'<div class="lp-hs">{things()}{bell_hot(href="GamePointed.dc.html", on=True, news=True, side="left")}</div>' + cursor(round(x) + 6, round(y) - 62)
    how = btn("How It Works", "sc", href="GameXray.dc.html", icon="eye").replace("<a ", '<a style="height:32px" title="Show what rings, floods, blocks and makes sound" ', 1)
    d = deck(main_btn("Play", "play", "Game.dc.html"), strip(), how, voice("L", "Click anything you see."), say(w=340))
    return screen(game_pic(W, 0), over, d, **kw)


# ---------------------------------------------------------------- 3
TOP = 282


def pointed(**kw):
    # What do you think of it?
    body = compose() + three(("check", "Keep it", "It fits. Nothing else has to change"), ("brush", "Make the bell bigger", "So that it can be seen from the shore"), ("ask", "Why the second post?", "Ask the Lead. Nothing is changed"))
    over = join(SX + SW + 12, TOP + 168, 643, TOP + 168) + ringed()
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc"), strip(), voice("L", "Does the bell post fit?"))
    return screen(game_pic(W, 0), over, d, card=thing_card(TOP, body), **kw)


# ---------------------------------------------------------------- 4
def pack(**kw):
    # What does Claude get?
    c, g = 138, 13
    ww, z_, (mx, my) = 2 * c + g, .92, (545, 390)
    px, py = ww / 2 + (490 - mx) * z_, 61 + (408 - my) * z_
    mark_ = f'<svg class="lp-a" style="left:0;top:0" width="{ww}" height="122" aria-hidden="true"><circle cx="{px:.0f}" cy="{py:.0f}" r="9" fill="none" stroke="white" stroke-width="5"></circle><circle cx="{px:.0f}" cy="{py:.0f}" r="9" fill="none" stroke="var(--ac)" stroke-width="3"></circle></svg>'
    see = tile(ww, 122, cut(ww, 122, mx, my, z_, over=mark_), "What you see", "This frame at full size, and the exact spot you clicked")
    ics = "".join(f'<span title="{t}">{ic(i, 14)}</span>' for i, t in (("cube", "bell_post.blend, revision 2"), ("code", "TideBell.cs, which rings it"), ("waveform", "bell_warning.wav"), ("clock", "Its last two changes: the arm turned along the bar, and 710 triangles became 620")))
    it = tile(c, 122, close(c, 122, ppm=60, at=(.2, 1.33)) + f'<span class="lp-pl" style="left:6px;right:6px;bottom:6px;height:24px;border-radius:6px;justify-content:space-around">{ics}</span>', "All about the post", "Its model, script, sound and last two changes")
    fig = ('<svg width="44" height="50" viewBox="0 0 44 50" aria-hidden="true"><path d="M2 48H42" stroke="var(--ce)"></path><rect x="7" y="7" width="7" height="41" rx="2" fill="var(--g-route)"></rect><path d="M26 48l2.500-24h7l2.500 24Z" fill="var(--g-light)" stroke="var(--g-flame)" stroke-width="1"></path>'
           '<circle cx="32" cy="17" r="6" fill="var(--g-light)" stroke="var(--g-flame)" stroke-width="1"></circle></svg>')
    book = tile(c, 68, '<span style="width:34px;height:34px;border-radius:50%;background:var(--g-light);box-shadow:0 0 0 1px var(--ce),0 0 12px 3px var(--g-light)"></span>' + fig, "Look book: lamp light", "The part of the look book that applies: lamp light, at most 3 materials, and the sizes: the post 1.9 m, the Keeper 1.7 m")
    hand = lambda k, i: f'<span class="col" style="align-items:center;gap:4px">{av(k)}{ic(i, 14, "color:var(--f2)")}</span>'
    who = tile(c, 68, hand("AR", "cube") + hand("LV", "map") + hand("SO", "waveform") + hand("B1", "code"), "Who can change it", "3D artist with Blender, Level designer with Godot, Sound designer with AudioMass, Builder 1 with C#")
    kind_ = lambda i, k, t: f'<span class="row" style="gap:6px;font-size:13px;font-weight:600;color:var(--fg)" title="{t}">{ic(i, 16, "color:var(--f2)")}<span>{k}</span></span>'
    after = tile(c, 68, f'<span style="position:relative;display:block;border-radius:5px;overflow:hidden;box-shadow:0 0 0 2px var(--is),0 1px 4px rgba(0,0,0,.3)">{cut(66, 48, 512, 392, .56)}<span class="lp-ey" style="right:2px;top:2px">{ic("eye", 13)}</span></span>'
                 + f'<span class="col" style="gap:5px">{kind_("cube", 4, "Four on the model: triangles, textures, materials, collision")}{kind_("walk", 1, "One in the game: 1.2 m stay clear beside the post")}</span>',
                 "A picture, then 5 checks", "Whoever changes it takes a picture in the game and looks at it before it is called done. Then Tester 1 runs the five checks of the post again")
    grid = f'<div class="col" style="gap:10px"><div class="row top" style="gap:{g}px">{see}{it}</div><div class="row top" style="gap:{g}px">{book}{who}{after}</div></div>'
    body = compose(True) + f'<p class="b" style="margin-top:2px">Claude gets this with your words</p>{grid}<div class="lp-a" style="left:12px;bottom:6px">{strip(tip="Claude sees")}</div>'
    over = join(SX + SW + 12, TOP + 168, 643, TOP + 168) + ringed()
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc"), f'<span style="width:{SW}px;flex:none"></span>', voice("L", "Does the bell post fit?"))
    return screen(game_pic(W, 0), over, d, card=thing_card(TOP, body, h=754 - TOP - 2, news=""), **kw)


# ---------------------------------------------------------------- 5
OX = 232
BUSY = dict(needs=0, factory="Factory running · 4 making · 1 testing", places=place("Lead", "run", on=True) + place("#33 Bell post", "run", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))


def live_tile(line, href=None, h=112, who="AR"):
    p = f'<span class="p" style="height:{h}px">{close(STACK - 24, h, TRY, ppm=112, at=(.34, 1.45), inner=model(swing=True))}</span>'
    c = f'<span class="c">{face(who)}<span class="grow">{line}</span></span>'
    return f'<a class="lp-lv" href="{href}" title="Watch the work">{p}{c}</a>' if href else f'<div class="lp-lv">{p}{c}</div>'


def said(**kw):
    # Did they understand me?
    card = moment(SEEN(), WORDS, reading("A change. The 3D artist takes it: about&nbsp;8&nbsp;min, about&nbsp;$0.30."), live_tile("Holding the brass next to the lantern", "GameWatch.dc.html"),
                  f'<div class="row">{btn("Watch", "p", href="GameWatch.dc.html", icon="eye")}<span class="grow"></span>{ib("stop", "Stop this. The bell stays as it was")}</div>')
    x, y = at_xy(FOOT[0], 350, OX)
    over = (f'<a class="lp-a" style="left:{x - 17:.0f}px;top:{y - 40:.0f}px" href="GameWatch.dc.html" aria-label="The 3D artist is at work on the bell. Watch" title="The 3D artist is at work on the bell. Watch">{face("AR", True)}</a>')
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc", tip="Go on playing. The new bell comes to you"), strip(WO - SX - 20))
    return screen(game_pic(WO, OX), over, d, lead(card, "Say something"), who="bell", **BUSY, **kw)


# ---------------------------------------------------------------- 6
def heard(who, words, tip):
    """His words reached the one who works, while the work goes on."""
    return f'<div class="lp-rd" title="{tip}">{av(who)}<p class="grow">{words}</p>{ic("check", 14, "color:var(--ok);margin-top:2px")}</div>'


def watch(**kw):
    # What are they doing?
    big = bell(330, 262, 860, NEW, cls="lp-big", label="The bell, close, as the 3D artist has it now", inner=model(yaw=-20, pitch=12, swing=True))
    eye = f'<span class="lp-ey" title="The 3D artist took this picture and looked at it">{ic("eye", 13)}</span>'

    def step(n, p, words, tip, now=False, seen=True):
        return f'<button class="lp-sr s{n}{" now" if now else ""}" title="{tip}"><span class="p">{p}{eye if seen else ""}</span><span class="c">{words}</span></button>'
    steps = (step(0, cut(104, 72, 505, 392, .98), "Before", "The bell as you saw it at 0:41") + step(1, cut(104, 72, 505, 392, .98, TRY), "Too orange", "First try, in the game. It looked like rust, so it went back")
             + step(2, cut(104, 72, 505, 392, .98, NEW), "Closer", "Second try, in the game") + step(3, close(104, 72, NEW, ppm=68), "Now", "What is being made now", now=True, seen=False))
    ref = (f'<div class="lp-a" style="right:20px;top:92px;width:232px"><div class="lp-cr"><span class="p">{shot("narrows", 226, 146, 556, 378, 1.7, alt="The lantern, as you see it at 0:41", style="")}</span><span class="c" style="font-size:13px;line-height:18px;font-weight:600;padding:7px 7px 6px">“{WORDS}”</span></div></div>'
           f'<div class="lp-a" style="right:20px;bottom:24px;width:232px;display:grid;grid-template-columns:110px 110px;gap:12px">{steps}</div>')
    top = f'<div class="lp-pl" style="left:20px;top:12px;height:48px;padding:0 16px 0 8px;gap:10px;font-size:15px;font-weight:600">{face("AR", True)}Holding the brass next to the lantern<span class="m s" style="font-weight:400">about 4 min left</span></div>'
    st = f'<div class="lp-sg">{big}{ref}{top}{windows("bell", on="AR", brass=NEW).replace(chr(34) + "lp-ws" + chr(34), chr(34) + "lp-ws" + chr(34) + " style=" + chr(34) + "left:auto;right:20px" + chr(34), 1)}</div>'
    card = moment(SEEN(), WORDS, reading("A change. The 3D artist takes it: about&nbsp;8&nbsp;min, about&nbsp;$0.30."), '<p class="q" style="border-top:1px solid var(--bd);padding-top:10px">Leave the wood dark.</p>',
                  heard("AR", "Heard. Only the brass changes.", "It reached the 3D artist at the next step, 10:26"))
    d = deck(btn("Back to the Game", "p", href="GameKeep.dc.html", icon="pad", key="esc"), '<span class="grow"></span>',
             btn("Take the Controls", "sc", href="GameHands.dc.html", icon="mouse").replace("<a ", '<a title="Opens the bell in Blender. The 3D artist waits until you give it back" ', 1))
    return screen(st, "", d, lead(card, "Say something while they work", "<b>3D artist</b>"), top=False, **BUSY, **kw)


# ---------------------------------------------------------------- 7
def keep(**kw):
    # Is it right now?
    half = lambda b, w: f'<figure style="margin:0;flex:1;position:relative">{cut(167, 150, 512, 392, 1.55, b)}<figcaption class="lp-tx lp-a" style="left:8px;bottom:6px;font-size:12px;font-weight:600">{w}</figcaption></figure>'
    proof = f'<div style="display:flex;gap:2px;position:relative">{half(OLD, "Before")}{half(NEW, "Now")}<span class="lp-ey" title="The 3D artist took both pictures at 0:41 and looked at them">{ic("eye", 13)}</span></div>'
    checks_ = marks_(("cube", "pass", "Four on the model: 620 of 1,500 triangles, one 512 px texture, 2 materials, collision 0.3 m wide. All as before. Passed", 4), ("walk", "pass", "1.2 m clear beside the post, as before. Passed", 1),
                     ("", "none", "This change has not been played on Windows. It is not counted as passed", "Did not run on Windows"))
    undo = btn("Undo the Brass", "sc").replace("<button ", '<button title="Only this: the brass goes back to revision 2. Everything else stays" ', 1)
    card = moment(proof, WORDS, checks_, f'<div class="row">{btn("Keep It", "p", href="GameKept.dc.html", key="↵")}{undo}</div>', waits=True)
    x, y = at_xy(FOOT[0], FOOT[1], OX)
    was = bell(47 * Z, x, y, OLD, soft=.3)
    hold = f'<button class="lp-hd" style="left:{x - 168:.0f}px;top:{y - 88:.0f}px" title="Press and hold: the bell as it was" aria-label="Press and hold to see the bell as it was">{ic("compare", 16)}Hold for before</button>'
    d = deck(main_btn("Play On", "play", "Game.dc.html", kind="sc", tip="Go on from 0:41, where you stopped"), strip(WO - SX - 20, brass=NEW))
    over = f'<span class="lp-now">{bell(47 * Z, x, y, NEW, soft=.3)}</span>' + hold
    return screen(game_pic(WO, OX, OLD), over, d, lead(card, "Not quite? Say it."), **kw)


# ---------------------------------------------------------------- 8
CALM = dict(needs=0, factory="Factory running · 4 making · 1 testing", places=place("Lead", "run", on=True) + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))


def kept_card(picture, words, tip, href, undo):
    """What he kept, folded: the picture, his words, a tick, and the way back."""
    return f'<a class="lp-kp" href="{href}" title="{tip}"><span class="p">{picture}</span>{words}{ic("check", 14, "color:var(--ok)")}</a>{ib("undo", undo).replace("class=" + chr(34) + "ib", "class=" + chr(34) + "ib f", 1)}'


def kept(**kw):
    # It is done. What comes next?
    x, y = at_xy(FOOT[0], 350)
    ok = f'<span class="lp-ok" style="left:{x + 1:.0f}px;top:{y - 20:.0f}px" role="img" aria-label="Kept" title="You kept it at 10:31. It is in the game">{ic("check", 16)}</span>'
    who = windows().replace("DesignHud.dc.html", "GameTry.dc.html").replace("the hint the first time the bell rings", "the hint the first time the bell rings. Play it as it is now")
    card_ = kept_card(close(52, 34, NEW, ppm=34), WORDS, "Kept at 10:31. Open the card", "GameKeep.dc.html", "Take it back. Only this: the brass goes back to revision 2")
    next_ = voice("L", "When the hint is ready, agents play The Narrows again.", tail=ib("pad", "Play the hint as it is now", href="GameTry.dc.html") + ib("walk", "Where their runs end, as figures in the game", href="GameRuns.dc.html"))
    d = deck(main_btn("Pause", "pause", "GameLike.dc.html"), card_, next_, say(w=280))
    pic_ = game_pic(W, 0, NEW, under=gone(), over=keeper(850, 254, .48), alt="The Narrows at dusk: the Keeper has crossed and stands at the lighthouse with the lantern lit. The bell on its post is warm brass")
    return screen(keeper_defs() + pic_, ok, d, water="rising", **{**CALM, **kw}).replace(windows(), who)


# ---------------------------------------------------------------- 9
def node(x, y, w, title, hue, rows, on=False):
    """A node of Blender's shader editor. rows: (words, value or "", kind) with kind in | out | none, and its colour when it carries one."""
    r = "".join(f'<div class="r {dict(out="o", none="n").get(k, "")}" style="--sk:{c}"><span>{t}</span>{v}</div>' for t, v, k, c in rows)
    return f'<div class="lp-nd{" on" if on else ""}" style="left:{x}px;top:{y}px;width:{w}px"><b style="background:{hue}">{title}</b>{r}</div>'


def blender():
    """The bell post open in Blender: its Shading workspace, with the brass selected. Nothing of ours is in here but the card with his words."""
    vw, vh = 1312 - 34 - 252, 366
    menu = ('<div class="at-mn"><span>File</span><span>Edit</span><span>Render</span><span>Window</span><span>Help</span><span class="tdv" style="margin:0"></span><span>Layout</span><span>Modeling</span><span>UV Editing</span><b>Shading</b><span>Rendering</span>'
            '<span class="grow"></span><span>Object Mode</span><span class="row g4">' + ic("grid", 13) + "Snap</span></div>")
    tl = '<div class="at-tl">' + ib("target", "Select", on=True, size=24) + ib("plus", "Move", size=24) + ib("turn", "Rotate", size=24) + ib("sliders", "Scale", size=24) + ib("brush", "Annotate", size=24) + ib("minus", "Measure", size=24) + "</div>"
    big = bell(292, 560, 664, NEW, label="The bell post in Blender, its bell selected", inner=model(yaw=-20, pitch=12, cls="lp-sel"))
    his = (f'<div class="lp-cr lts" style="position:absolute;left:16px;top:16px;width:232px"><span class="p" title="The game at 0:41. It changes when you save">{cut(226, 150, 520, 388, 1.55, NEW)}</span>'
           f'<span class="c" style="font-size:13px;line-height:18px;font-weight:600;padding:7px 7px 6px">“{WORDS}”</span></div>')
    view = frame3d(big + his, stats="Material Preview · Bell · 620 triangles", tools="", gizmo=True)
    ol = lambda n, d_, i, on=False, off=False: f'<div class="at-ol{" on" if on else ""}{" off" if off else ""}" style="padding-left:{8 + d_ * 14}px">{ic(i, 13)}{n}<span class="r">{ic("off" if off else "eye", 13)}</span></div>'
    outl = '<div class="at-ph">Outliner</div><div style="padding:4px 0">' + ol("Bell post", 0, "folder") + ol("Post", 1, "cube") + ol("Arm", 1, "cube") + ol("Bell", 1, "cube", on=True) + ol("Collision", 1, "grid", off=True) + "</div>"
    sw = lambda c: f'<span class="at-sw" style="width:16px;height:16px;background:{c}"></span>'
    mat = lambda c, n, on=False: f'<div class="at-ol{" on" if on else ""}" style="padding:0 10px">{sw(c)}{n}</div>'
    pr = lambda n, v: f'<div class="at-pr"><span>{n}</span><i style="grid-column:span 3">{v}</i></div>'
    col = NEW.split(";")[0]
    prop = ('<div class="at-ph" style="border-top:1px solid var(--bd)">Material</div><div style="padding:4px 0">' + mat("var(--g-route)", "Wood") + mat(col, "Brass", True) + "</div>"
            '<div class="at-ph" style="border-top:1px solid var(--bd)">Surface</div><div class="col" style="gap:5px;padding:8px 0">' + pr("Shader", "Principled BSDF") + pr("Base Color", f'<span style="width:100%;height:100%;border-radius:3px;background:{col}"></span>') + pr("Metallic", "0.00") + pr("Roughness", "0.62") + pr("Alpha", "1.00") + "</div>"
            '<div class="at-ph" style="border-top:1px solid var(--bd)">Settings</div><div class="col" style="gap:5px;padding:8px 0">' + pr("Culling", "Backface") + pr("Shadow", "On") + "</div>")
    side = f'<div class="at-ps" style="width:252px">{outl}{prop}</div>'
    # the shader: a colour, times the shared texture, into the surface
    y_, g_, m_ = "color-mix(in srgb,var(--g-light) 70%,var(--g-flame))", "var(--f2)", "color-mix(in srgb,var(--g-grass) 70%,white)"
    src, mix, shd, out = "color-mix(in srgb,var(--g-heat) 70%,black)", "color-mix(in srgb,var(--g-route) 82%,white)", "color-mix(in srgb,var(--g-grass) 62%,black)", "color-mix(in srgb,var(--g-heat) 45%,black)"
    sq = f'<span class="lp-sq" style="background:{col}"></span>'
    wheel = ('<div class="r n" style="height:112px;justify-content:center;gap:12px"><span style="position:relative;width:96px;height:96px;border-radius:50%;background:radial-gradient(circle,white,transparent 70%),conic-gradient(from 90deg,hsl(0 90% 60%),hsl(300 90% 60%),hsl(240 90% 60%),hsl(180 90% 50%),hsl(120 80% 50%),hsl(60 95% 55%),hsl(0 90% 60%))">'
             f'<span style="position:absolute;left:69px;top:27px;width:13px;height:13px;border-radius:50%;background:{col};box-shadow:0 0 0 2px white,0 0 0 3px black"></span></span>'
             f'<span style="position:relative;width:12px;height:96px;border-radius:3px;background:linear-gradient(white,black)"><span style="position:absolute;left:-2px;right:-2px;top:9px;height:4px;border-radius:2px;background:white;box-shadow:0 0 0 1px black"></span></span></div>')
    tex = '<div class="r n" style="height:60px;padding:4px 9px"><span style="flex:1;height:52px;border-radius:3px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.10) 0 3px,transparent 3px 9px),linear-gradient(90deg,var(--g-route) 0 62%,color-mix(in srgb,var(--g-light) 70%,var(--g-flame)) 62%)"></span></div>'
    wire = lambda a, b, c, d_, k: f'<path d="M{a} {b}C{a + (c - a) * .5:.0f} {b} {a + (c - a) * .5:.0f} {d_} {c} {d_}" fill="none" stroke="black" stroke-width="5" stroke-opacity=".45"></path><path d="M{a} {b}C{a + (c - a) * .5:.0f} {b} {a + (c - a) * .5:.0f} {d_} {c} {d_}" fill="none" stroke="{k}" stroke-width="2.200"></path>'
    wires = f'<svg class="lp-a" style="left:0;top:26px" width="1060" height="226" aria-hidden="true">{wire(246, 59, 520, 81, y_)}{wire(476, 145, 520, 103, y_)}{wire(670, 59, 716, 81, y_)}{wire(886, 59, 930, 59, m_)}</svg>'
    nodes = (node(66, 34 - 8, 180, "Brass colour", src, [("Color", "", "out", y_), ("", "", "none", g_)], on=True).replace('<div class="r n" style="--sk:var(--f2)"><span></span></div>', wheel)
             + node(296, 112, 180, "Image Texture", mix, [("Color", "", "out", y_), ("bell_post.png", "<i>512 px</i>", "none", g_)]) + node(520, 26, 150, "Multiply", mix, [("Color", "", "out", y_), ("A", "", "in", y_), ("B", "", "in", y_)])
             + node(716, 26, 170, "Principled BSDF", shd, [("BSDF", "", "out", m_), ("Base Color", "", "in", y_), ("Metallic", "<i>0.00</i>", "in", g_), ("Roughness", "<i>0.62</i>", "in", g_), ("Emission", "<i>0.00</i>", "in", g_), ("Normal", "", "in", g_)])
             + node(930, 26, 110, "Material Output", out, [("Surface", "", "in", m_), ("Volume", "", "in", m_)]))
    nodes = re.sub(r"top:(\d+)px;width", lambda m: f"top:{int(m.group(1)) + 14}px;width", nodes)
    shader = (f'<div class="lp-sh"><div class="at-ph" style="position:relative;gap:14px"><b style="color:var(--fg)">Shader Editor</b><span>Object</span><span>View</span><span>Add</span><span>Node</span><span class="grow"></span><span>Bell › Brass</span></div>{wires.replace("top:26px", "top:14px")}{nodes}</div>')
    body = menu + f'<div style="flex:1;min-height:0;display:flex"><div class="col grow" style="min-height:0"><div style="flex:1;min-height:0;display:flex">{tl}{view}</div>{shader}</div>{side}</div>'
    return tool("Blender 5.3", "bell_post.blend", body, who="you", waits="AR", state="Not saved yet", tools=ib("undo", "Leave the file as the 3D artist had it", size=24) + ib("clock", "Revisions of this file", size=24))


def hands(**kw):
    # Let me do it myself.
    d = deck(btn("Give It Back", "p", href="GameWatch.dc.html", icon="back").replace("<a ", '<a title="The 3D artist looks at what you changed, and goes on from there" ', 1),
             voice("AR", "I wait. When you save, it is in the game."))
    kw = {**BUSY, "factory": "Factory running · 3 making · 1 testing", **kw}
    return screen(f'<div class="lp-bl">{blender()}</div>', "", d, top=False, **kw)


# ================================================================ more ways to direct
TOWER = [(788, 62), (821, 62), (821, 80), (834, 81), (833, 91), (772, 91), (772, 81), (788, 80)]


def ring_on(pts, ox=0):
    """The ring round something that is not the bell."""
    x0, y0 = min(p[0] for p in pts), min(p[1] for p in pts)
    w, h = max(p[0] for p in pts) - x0, max(p[1] for p in pts) - y0
    x, y = at_xy(x0, y0, ox)
    d = "M" + "L".join(f"{a} {b}" for a, b in pts) + "Z"
    line = lambda c, k: f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{k}" vector-effect="non-scaling-stroke" stroke-linejoin="round"></path>'
    return f'<svg class="lp-a" style="left:{x:.1f}px;top:{y:.1f}px;overflow:visible" width="{w * Z:.1f}" height="{h * Z:.1f}" viewBox="{x0} {y0} {w} {h}" aria-hidden="true">{line("white", 6)}{line("var(--ac)", 3.5)}</svg>'


def tag(x, y, words, side="left"):
    return f'<span class="lp-nm" style="{side}:{x:.0f}px;top:{y:.0f}px">{words}</span>'


def like(**kw):
    # Make this like that.
    lx, ly = at_xy(804, 72)
    lamp = (f'<span class="lp-now"><svg class="lp-a" style="left:{lx - 150:.0f}px;top:{ly - 150:.0f}px;pointer-events:none" width="300" height="300" viewBox="-150 -150 300 300" aria-hidden="true"><defs><radialGradient id="lplg"><stop offset="0" stop-color="rgb(255,244,190)" stop-opacity=".95"></stop>'
            '<stop offset=".25" stop-color="rgb(255,232,160)" stop-opacity=".55"></stop><stop offset="1" stop-color="rgb(255,226,150)" stop-opacity="0"></stop></radialGradient><linearGradient id="lplh"><stop offset="0" stop-color="rgb(250,232,176)"></stop><stop offset=".45" stop-color="rgb(255,253,234)"></stop><stop offset="1" stop-color="rgb(246,222,160)"></stop></linearGradient></defs>'
            f'<circle r="140" fill="url(#lplg)"></circle><rect x="{(788 - 804) * Z:.1f}" y="{(63 - 72) * Z:.1f}" width="{33 * Z:.1f}" height="{18 * Z:.1f}" fill="url(#lplh)"></rect></svg></span>')
    ax, ay = at_xy(552, 366)
    bx, by = at_xy(772, 86)
    arc = f"M{ax:.0f} {ay - 6:.0f}C{ax + 10:.0f} {ay - 190:.0f} {bx - 210:.0f} {by + 40:.0f} {bx - 16:.0f} {by + 2:.0f}"
    way = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><path d="{arc}" fill="none" stroke="white" stroke-width="5.500" stroke-linecap="round"></path><path d="{arc}" fill="none" stroke="var(--ac)" stroke-width="2.500" stroke-linecap="round" stroke-dasharray="1 8"></path>'
           f'<path d="M{bx - 24:.0f} {by - 6:.0f}L{bx - 7:.0f} {by + 1:.0f}L{bx - 22:.0f} {by + 12:.0f}Z" fill="var(--ac)" stroke="white" stroke-width="2" stroke-linejoin="round"></path></svg>')
    hold = f'<button class="lp-hd" style="left:{lx + 58:.0f}px;top:{ly - 16:.0f}px" title="Press and hold: the lamp as it is" aria-label="Press and hold to see the lamp as it is">{ic("compare", 16)}Hold for before</button>'
    over = lamp + way + ring_on(TOWER) + ring_on(LAMP) + tag(ax + 28, ay + 2, "The lantern") + tag(W - bx + 30, by - 58, 'The lamp <span class="m" style="font-weight:400" title="Quick and rough. The 3D artist makes the real one">a sketch</span>', "right") + hold
    thumb = lambda cx, cy, z, more="": f'<span class="p">{cut(32, 22, cx, cy, z, NEW, over=more)}</span>'
    chip2 = lambda p_, t, tip: f'<button class="lp-ch" title="{tip}" style="padding-right:9px">{p_}{t}</button>'
    glow = '<span class="lp-a" style="left:10px;top:7px;width:12px;height:7px;background:rgb(255,250,222);box-shadow:0 0 8px 5px rgba(255,236,170,.8)"></span>'
    box = (f'<div class="lp-cp" role="group" aria-label="Make this like that"><div class="row" style="gap:8px;font-size:13px">{chip2(thumb(804, 70, .42, glow), "The lamp", "The one that changes. Click to pick another")}like{chip2(thumb(549, 376, .62), "The lantern", "The one to take from. Click to pick another")}</div>'
           f'<div class="row g6"><span class="grow" style="font-size:15px;line-height:20px;padding-left:4px">But a little weaker.<span style="display:inline-block;width:1px;height:17px;background:var(--fg);vertical-align:-3px;margin-left:1px"></span></span>{ib("mic", "Hold to talk")}{btn("Send", "p", key="↵")}</div></div>')
    take = '<div class="lp-tk" role="group" aria-label="What to take">' + "".join(f'<button class="{"on" if on else ""}" aria-pressed="{"true" if on else "false"}" title="{t}">{ic(i, 14)}{n}</button>' for n, i, on, t in (
        ("Colour", "brush", True, "Take its colour"), ("Glow", "sun", True, "Take how it shines"), ("Size", "expand", False, "Leave its size"), ("Shape", "cube", False, "Leave its shape"))) + "</div>"
    card = (f'<section class="lp-cd" style="left:{SX - 12}px;top:{TOP + 40}px;width:{SW + 24}px" aria-label="Make this like that"><div class="hdr"><b>Make this like that</b><span class="grow"></span>{ib("x", "Close (esc)", href="GameKept.dc.html")}</div>{box}{take}</section>')
    d = deck(main_btn("Play", "play", "GameKept.dc.html", kind="sc"), strip(brass=NEW), voice("AR", "I am making this lamp. This goes in now."))
    return screen(game_pic(W, 0, NEW), over, d, card=card, **{**CALM, **kw}).replace(windows(), windows(on="AR"))


def try_(**kw):
    # What is it like so far?
    hint = f'<span class="lp-now"><span class="lp-hi" style="left:{W / 2:.0f}px;bottom:30px" role="img" aria-label="The hint: Water is coming">{ic("bell", 18)}Water is coming</span></span>'
    hold = f'<button class="lp-hd" style="left:{W / 2 + 122:.0f}px;bottom:32px" title="Press and hold: the moment without the hint" aria-label="Press and hold to see the moment without the hint">{ic("compare", 16)}Hold for before</button>'
    plate = f'<div class="lp-pl" style="position:relative;height:48px;padding:0 16px 0 8px;gap:10px;font-size:15px;font-weight:600">{face("D", True)}You are playing the hint<span class="m s" style="font-weight:400" title="The words still move up. At 150% text they cover the two marks">unfinished</span></div>'
    st = f'<div class="lp-st">{game_pic(W, 0, NEW)}{hud()}{hint}<div class="lp-tr"></div><div class="lp-a row top" style="left:20px;top:12px;gap:18px">{plate}{windows(on="D").replace(chr(34) + "lp-ws" + chr(34), chr(34) + "lp-ws" + chr(34) + " style=" + chr(34) + "position:relative;left:0;top:0" + chr(34), 1)}</div>{hold}</div>'
    d = deck(btn("Let Go", "p", href="GameKept.dc.html", icon="undo", key="esc").replace('class="btn p', 'class="btn p w', 1).replace("<a ", '<a title="Your game goes on as it was. The Designer goes on too" ', 1), strip(brass=NEW, tip="Play the hint from"), voice("D", "Only you see this. I am still moving the words up."), say("Tell the Designer", 280))
    return screen(st, "", d, top=False, **{**CALM, **kw})


# where a run was at second t of its walk: the posts are at 4, 11, 18 and 24, the lighthouse at 31
_WALK = ((0, 330, 520), (4, 352, 498), (11, 505, 437), (18, 624, 394), (24, 706, 368), (31, 768, 353))
WITH, WAS = ((17, 18), (5, 22), (21, 26)), ((3, 24), (6, 17), (8, 29), (11, 21), (14, 25), (15, 16), (19, 27), (20, 20), (23, 23))
WHERE = lambda t: "at the third post" if t == 18 else "between posts 2 and 3" if t < 18 else "between posts 3 and 4" if t < 24 else "at the fourth post or past it"


def flooded():
    """The far half of the bar under water, as deeplit has it, with the two posts standing in it."""
    top = "M560 371C572 363 590 357 612 349C634 342 655 338 674 338C700 340 726 346 745 356"
    low = "C748 364 744 372 738 377C715 385 690 390 672 397C655 402 646 408 640 416C630 427 612 428 596 430C584 432 572 441 556 446"
    post = lambda x, y0, y1, r, w: (f'<path d="M{x - w} {y0}H{x + w}V{y1}H{x - w}Z" fill="url(#lpfw)"></path><path d="M{x + w * .35} {y0}H{x + w}V{y1}H{x + w * .35}Z" fill="black" fill-opacity=".16"></path><circle cx="{x}" cy="{y0 - 1}" r="{r}" fill="rgb(244,238,230)"></circle>'
                                    f'<ellipse cx="{x}" cy="{y1}" rx="{w * 2.3}" ry="{w * .7}" fill="none" stroke="white" stroke-width="1" stroke-opacity=".7"></ellipse>')
    return (f'<svg class="lp-a" style="left:{530 * Z:.1f}px;top:{320 * Z - OY:.1f}px;pointer-events:none" width="{240 * Z:.1f}" height="{140 * Z:.1f}" viewBox="530 320 240 140" aria-hidden="true"><defs>'
            '<linearGradient id="lpfg" gradientUnits="userSpaceOnUse" x1="556" y1="420" x2="640" y2="372"><stop offset="0" stop-color="rgb(132,186,180)" stop-opacity="0"></stop><stop offset=".4" stop-color="rgb(132,186,180)" stop-opacity=".72"></stop><stop offset="1" stop-color="rgb(112,168,170)" stop-opacity=".93"></stop></linearGradient>'
            '<linearGradient id="lpfw" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="rgb(158,108,66)"></stop><stop offset="1" stop-color="rgb(126,84,54)"></stop></linearGradient><filter id="lpfb" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.400"></feGaussianBlur></filter></defs>'
            f'<path d="{top}{low}Z" fill="url(#lpfg)" stroke="url(#lpfg)" stroke-width="7" filter="url(#lpfb)"></path>'
            '<g fill="none" stroke="white" stroke-linecap="round" stroke-width="1.200" stroke-opacity=".42"><path d="M612 408q9-3 18 0M640 390q8-3 16 0M668 382q8-2.500 15 0M640 362q7-2.500 14 0M716 370q7-2.500 14 0M588 418q8-3 15 0M672 348q7-2 13 0"></path></g>'
            + post(601.4, 360, 393, 7, 4.6) + post(687, 338, 363, 6.2, 4) + "</svg>")


def on_walk(t):
    (a, ax, ay), (b, bx, by) = next((p, q) for p, q in zip(_WALK, _WALK[1:]) if p[0] <= t <= q[0])
    k = (t - a) / (b - a)
    y = ay + (by - ay) * k
    return ax + (bx - ax) * k, y, (44 + (y - 403) * (54.4 - 44) / 51) / 45.4


def figure(x, y, k, lost=False, pick=False):
    """One run, as a figure where it got to: white with its lantern lit, or dark, up to the waist in the water, its lantern out."""
    px, py = at_xy(x, y)
    q = k * Z
    layer = lambda cls, inner: (f'<svg class="lp-a {cls}" style="left:{px - 70 * q:.1f}px;top:{py - 90 * q:.1f}px;pointer-events:none" width="{140 * q:.1f}" height="{110 * q:.1f}" viewBox="-70 -90 140 110" aria-hidden="true">{inner}</svg>')
    if not lost:
        return layer("lp-gh", '<circle cx="23" cy="-33" r="40" fill="url(#lpkg)" opacity=".7"></circle><use href="#lpq" style="--kl:rgb(255,240,176)"></use>')
    rings = "".join(f'<ellipse cx="4" cy="-24" rx="{rx}" ry="{ry}" fill="none" stroke="white" stroke-width="{w}" stroke-opacity="{o}"></ellipse>' for rx, ry, w, o in ((26, 6.5, 2, ".85"), (38, 10, 1.3, ".45")))
    return layer("", rings) + layer("lp-gx" + (" lp-rg" if pick else ""), '<use href="#lpq" style="--kl:color-mix(in srgb,var(--g-rock) 60%,black)" clip-path="url(#lpqc)"></use>')


def runs_defs():
    return ('<svg width="0" height="0" class="lp-a" aria-hidden="true"><defs><clipPath id="lpqc"><path d="M-40 -90H50V-24C40 -18 -32 -18 -40 -24Z"></path></clipPath><g id="lpq"><path d="M-11 -46H6.500L16.500 -8C16 -3 12 0 1 .500C-10 0 -17.500 -3 -17.500 -7Z" fill="currentColor"></path><circle cx="-2.500" cy="-56" r="10" fill="currentColor" fill-opacity=".72"></circle>'
            '<path d="M-15 -59.500C-15 -71 -9 -77.500 -2.500 -77.500S10.500 -71 10.500 -59.500C6 -56.800 -10.500 -56.800 -15 -59.500Z" fill="currentColor"></path><rect x="14.500" y="-43.500" width="17" height="21" rx="3" style="fill:var(--kl)"></rect></g></defs></svg>')


def crowd(n):
    """n runs that made it, in three rows in front of the lighthouse: 21 is three times seven, 15 three times five."""
    k = n // 3
    return '<div class="lp-cw">' + "".join(figure(806 + (i - (k - 1) / 2) * 31 + (r - 1) * 10, 244 + r * 12, .38) for r in range(3) for i in range(k)) + "</div>"


def runs(**kw):
    # Where do they get to?
    def set_(cls, ok, lost, pick, to="GameTimeline", then=" Watch it"):
        fig, hots = "", ""
        for i, (n, t) in enumerate(sorted(lost, key=lambda r: -r[1])):
            x, y, k = on_walk(t)
            y += (-7, 5)[i % 2] if len(lost) > 3 else 0
            fig += figure(x, y, k * .8, lost=True, pick=n == pick)
            hots += f'<a class="lp-a" style="left:{x * Z - 16:.0f}px;top:{y * Z - OY - 66:.0f}px;width:34px;height:66px" href="{to}.dc.html" aria-label="Run {n}, caught {WHERE(t)}.{then}" title="Run {n}, caught {WHERE(t)}.{then}"></a>'
        return f'<div class="{cls}">{crowd(ok)}{fig}{hots}</div>'
    tx, ty = at_xy(838, 284)
    with_, was = set_("lp-wi", 21, WITH, 17), set_("lp-bf", 15, WAS, 0, "GameDecision", " See what was decided")
    x17, y17, _ = on_walk(18)
    tags = "".join(f'<span class="{c}"><span class="lp-pl lp-tg" style="left:{tx:.0f}px;top:{ty:.0f}px">{ic("check", 15, "color:var(--ok)")}{a} of 24 made it</span><span class="lp-pl lp-tg" style="left:{bx:.0f}px;top:{by:.0f}px"><i class="x"></i>{b} caught</span></span>'
                   for c, a, b, bx, by in (("lp-wi", 21, 3, x17 * Z + 74, y17 * Z - OY + 34), ("lp-bf", 15, 9, x17 * Z + 74, y17 * Z - OY + 34)))
    post = f'<span class="lp-wi">{bell(47 * Z, *at_xy(*FOOT), NEW, soft=.3)}</span>'
    pic_ = shot("narrows", W, H, (W / 2) / Z, (OY + H / 2) / Z, Z, alt="The Narrows, paused, with 24 runs as figures: 21 stand at the lighthouse, 3 were caught by the water on the way", style="position:absolute;left:0;top:0", inner=near(0) + gone() + flooded() + post)
    flip = '<div class="lp-sw2" role="radiogroup" aria-label="Which build"><label><input type="radio" name="lpr" id="lpr0">Before the bell</label><label><input type="radio" name="lpr" id="lpr1" checked>With the bell</label></div>'
    line = '<span class="lp-wi">All three set off late. These are agents, not people.</span><span class="lp-bf">The far half floods first. These are agents, not people.</span>'
    go = lambda c, text, icon, to, tip: f'<span class="{c}">{btn(text, "p", href=to + ".dc.html", icon=icon).replace("<a ", f"<a style={chr(34)}width:156px;height:32px;padding:0{chr(34)} title={chr(34)}{tip}{chr(34)} ", 1)}</span>'
    d = deck(go("lp-wi", "Watch This One", "play", "GameTimeline", "Run 17. It set off late. The bell rang before the second post, and it walked on") + go("lp-bf", "See the Decision", "flag", "GameDecision", "The water catches 9 of 24. What do we change?"), flip, voice("T1", line), ib("x", "Put the runs away", href="GameKept.dc.html").replace('class="ib"', 'class="ib f"', 1))
    return screen(keeper_defs() + runs_defs() + pic_, with_ + was + tags, d, water="rising", **{**CALM, **kw})


SCREENS = [
    S("Game", "Play", game(), "loop"),
    S("GamePaused", "Pause: everything can be pointed at", paused(), "loop"),
    S("GamePointed", "Point at the bell post and say it", pointed(), "loop"),
    S("GamePack", "What Claude gets with your words", pack(), "loop"),
    S("GameSaid", "Said: how the Lead read it, and the work", said(), "loop"),
    S("GameWatch", "Watch the 3D artist at the bell", watch(), "loop"),
    S("GameKeep", "Back at the same moment: keep it, or undo it", keep(), "loop"),
    S("GameKept", "Kept: the game goes on, nothing waits", kept(), "loop"),
    S("GameHands", "Take the controls: the bell post in Blender", hands(), "loop"),
    S("GameLike", "Make this like that: point at two things", like(), "direct"),
    S("GameTry", "Play an agent's unfinished work, then let go", try_(), "direct"),
    S("GameRuns", "The 24 runs as figures, where they got to", runs(), "direct"),
]
