"""Game › Playtests and Game › Experiments: the depth behind GameRuns, GameFeel and GameTimeline, drawn in the same picture of The Narrows.
One rule holds on all four: people stand in the game in colour, agents as pale figures, and the two are never added together.
  GamePlaytests    the same place seen three ways, as large as each kind of evidence weighs. Is 4 of 5 enough?
  GamePeople       the five people, each at the moment they got stuck, with their voice. Claude reads the words, he hears them
  GameDecision     three futures of one moment, side by side
  GameExperiments  the one knob, tried by agents at ten stops
"""
import kit
from kit import *
from s_game import EDGE, HALF, SAND, ask_
from kit import _spline
from s_loop import (CALM, FOOT, H, NEW, OLD, OY, W, Z, at_xy, bell, deck, defs, flooded, gone, join, keeper_defs, main_btn, near, on_walk, runs_defs, three, voice)
from s_work import shot

USES = ["s_work", "s_loop", "s_game"]

EXTRA_CSS = """
.pt-k{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;color:var(--fg);box-shadow:inset 0 0 0 1.500px var(--fg)}
.pt-k.eng{border-radius:4px}.pt-k.agt{border-radius:50%}.pt-k.ppl{border-radius:50%;background:var(--fg);color:var(--is);box-shadow:none}.pt-k.not{border-radius:50%;color:var(--f2);box-shadow:none;border:1.500px dashed var(--f3)}
.pt-sc{position:absolute;left:0;top:0;transform-origin:0 0;display:block}.pt-pa{position:absolute;overflow:hidden;display:block;color:var(--fg)}.pt-pa:hover{color:var(--fg)}
.pt-f{position:absolute;left:0;top:0;pointer-events:none}.pt-cw{filter:drop-shadow(0 1px 1px rgba(40,50,20,.55))}
.pt-pl{left:20px;top:12px;height:40px;padding:0 14px 0 8px;gap:9px;font-size:15px}.pt-pl b{font-weight:600}
.pt-tg{height:30px;padding:0 11px 0 9px;gap:7px;font-size:13px;font-weight:600}.pt-tg .x{width:9px;height:9px;border-radius:50%;background:var(--g-heat);flex:none}
.pt-go{position:absolute;width:34px;height:34px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.35)}.pt-go:hover{color:var(--ac)}
.pt-w{display:none}.pt-sn{opacity:0;pointer-events:none}.pt-r{position:absolute;opacity:0;width:1px;height:1px}
/* the five people */
.pt-v{position:absolute;right:20px;top:14px;display:flex;gap:10px}.pt-v label{display:block;width:112px;cursor:pointer;position:relative}
.pt-v .p{display:block;position:relative;width:112px;height:80px;border-radius:7px;overflow:hidden;box-shadow:0 0 0 2px white,0 1px 6px rgba(0,0,0,.35)}.pt-v label:hover .p{box-shadow:0 0 0 3px var(--tbb)}
.pt-v label:has(:checked) .p{box-shadow:0 0 0 3px var(--ac),0 0 0 5px white}.pt-v label:has(:focus-visible) .p{outline:2px solid var(--ac);outline-offset:6px}
.pt-v .n{position:absolute;left:6px;top:6px;width:20px;height:20px;border-radius:5px;background:var(--is);color:var(--fg);font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center}.pt-v label:has(:checked) .n{background:var(--ac);color:white}
.pt-v .q{position:absolute;right:6px;top:6px;width:20px;height:20px;border-radius:50%;background:var(--is);color:var(--fg);font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center}
.pt-v .c{position:absolute;left:0;right:0;bottom:0;padding:14px 7px 4px;color:white;font-size:12px;line-height:16px;font-weight:600;background:linear-gradient(transparent,rgba(12,24,34,.78));white-space:nowrap}
.pt-vw{position:relative;flex:none;height:40px;border-radius:6px;background:var(--el);box-shadow:inset 0 0 0 1px var(--bd)}
/* three futures */
.pt-o{position:absolute;top:0;bottom:0;display:flex;flex-direction:column;background:var(--is);cursor:pointer}.pt-o .im{position:relative;flex:none;overflow:hidden;background:var(--g-deep)}
.pt-o .bb{flex:1;display:flex;flex-direction:column;justify-content:space-between;padding:14px 20px 16px;font-size:13px}.pt-o .hh{display:flex;align-items:center;gap:10px;font-size:15px;line-height:20px;font-weight:600}
.pt-o .n{width:24px;height:24px;border-radius:5px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);font-size:13px;display:flex;align-items:center;justify-content:center;flex:none}
.pt-o:has(:checked) .n{background:var(--ac);color:white;box-shadow:none}.pt-o:has(:checked)::after{content:"";position:absolute;inset:0;box-shadow:inset 0 0 0 4px var(--ac);pointer-events:none}.pt-o:hover:not(:has(:checked))::after{content:"";position:absolute;inset:0;box-shadow:inset 0 0 0 2px var(--tbb);pointer-events:none}
.pt-o:has(:focus-visible){outline:2px solid var(--ac);outline-offset:-8px}
.pt-cr{position:relative;height:28px;border-radius:5px;overflow:hidden;background:color-mix(in srgb,var(--g-deep) 82%,white)}.pt-cr>*{position:absolute;top:0;bottom:0;display:flex;align-items:center;font-size:13px;font-weight:600;white-space:nowrap}
.pt-cr .s{left:0;background:color-mix(in srgb,var(--g-sand) 72%,var(--is))}.pt-cr .w{background:var(--f2);color:var(--is);padding-left:8px}
.pt-ev{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}.pt-ev>span{display:flex;align-items:center;gap:8px;white-space:nowrap}
/* the knob */
.pt-kn{position:relative;flex:none;height:262px;border-top:1px solid var(--bd);background:var(--is);font-size:12px}.pt-kn .lb{position:absolute;left:20px;font-weight:600;line-height:16px;white-space:nowrap}
.pt-kn .st{position:absolute;top:0;bottom:0;width:62px;margin-left:-31px;display:block;cursor:pointer;color:var(--f2)}.pt-kn .st:hover{color:var(--fg)}.pt-kn .st>*{position:absolute}
.pt-kn .st i{left:50%;top:175px;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:var(--f3);box-shadow:0 0 0 2px var(--is)}.pt-kn .st .s,.pt-kn .st .t{left:0;right:0;text-align:center;line-height:16px;color:var(--f2)}.pt-kn .st .s{top:190px;font-size:13px}.pt-kn .st .t{top:226px}
.pt-kn .st:has(:checked){color:var(--ac)}.pt-kn .st:has(:checked) i{width:22px;height:22px;margin:-11px 0 0 -11px;background:var(--ac);box-shadow:0 0 0 3px var(--is),0 1px 5px rgba(0,0,0,.35)}.pt-kn .st:has(:checked) .s,.pt-kn .st:has(:checked) .t{color:var(--fg);font-weight:600}.pt-kn .st:has(:focus-visible) i{outline:2px solid var(--ac);outline-offset:4px}
.pt-kn .st.easy:not(:has(:checked)):not(:hover){color:var(--f3)}
"""

# ---------------------------------------------------------------- the three kinds of evidence: one mark each, the same on every screen
KIND = {"ppl": ("user", "People"), "agt": ("pad", "Agents, playing"), "eng": ("cpu", "Agents, looking inside")}
SAYS = {"ppl": "People who had never seen the game. The only proof that it is understood, or fun",
        "agt": "Agents that only see and press what a player can. Their sound is off. They show what can be found, never what is fun",
        "eng": "Agents that read the game from inside. They prove that a rule holds and a thing can be done"}


def kind(k):
    """The mark of a kind of evidence. Solid: people. Ring: an agent that plays. Square: an agent that looks inside."""
    return f'<span class="pt-k {k}" role="img" aria-label="{KIND[k][1]}" title="{SAYS[k]}">{ic(KIND[k][0], 14)}</span>'


# ---------------------------------------------------------------- who stands where, in the game's own picture
def _on(x, y, k, inner):
    px, py = at_xy(x, y)
    return f'<g transform="translate({px:.1f} {py:.1f}) scale({k * Z:.3f})">{inner}</g>'


def _layer(inner, cls="pt-cw"):
    return f'<svg class="pt-f {cls}" width="{W}" height="{H}" viewBox="0 0 {W} {H}" aria-hidden="true">{inner}</svg>'


_RINGS = "".join(f'<ellipse cx="4" cy="-24" rx="{rx}" ry="{ry}" fill="none" stroke="white" stroke-width="{w}" stroke-opacity="{o}"></ellipse>' for rx, ry, w, o in ((26, 6.5, 2, ".85"), (38, 10, 1.3, ".45")))


def made_it(n, k=.38, gap=0):
    """n agent runs in front of the lighthouse, as on GameRuns: three rows, pale, their lanterns lit."""
    rows = [n // 3 + (1 if r < n % 3 else 0) for r in range(3)]
    out = "".join(_on(806 + (i - (c - 1) / 2) * (gap or (31 if n <= 21 else 28)) + (r - 1) * 10, 244 + r * 12, k, '<use href="#lpq" style="color:white;--kl:rgb(255,240,176)"></use>') for r, c in enumerate(rows) for i in range(c))
    return _layer(out)


def caught(n, only=None):
    """n agent runs in the water on the far half, dark, their lanterns out."""
    spots = only or [(18, 0), (22, 0), (26, 0), (20, 9), (24, 7), (16, 2), (19, -8), (23, -7), (17, 11), (21, 12), (25, -5), (27, 5), (28.5, -1), (15, -5), (18.6, 15), (22.6, 13), (20.8, -11), (24.6, 14), (16.6, -9), (26.6, 11), (14.6, 7), (19.4, 4), (23.4, 3), (28, 8)][:n]
    at = sorted(((on_walk(t)[0], on_walk(t)[1] + dy, on_walk(t)[2] * .8) for t, dy in spots), key=lambda p: p[1])
    one = _RINGS + '<use href="#lpq" style="color:color-mix(in srgb,var(--g-deep) 72%,black);--kl:color-mix(in srgb,var(--g-rock) 60%,black)" clip-path="url(#lpqc)"></use>'
    return _layer("".join(_on(x, y, k, one) for x, y, k in at), "")


def person(x, y, k=1.0, wet=False, glow=.8):
    """A person's Keeper: in colour. wet: up to the waist in the water, the lantern out."""
    if wet:
        return _layer(_on(x, y, k, _RINGS + '<use href="#lpk" style="--kl:color-mix(in srgb,var(--g-rock) 55%,black)" clip-path="url(#lpqc)"></use>'), "")
    return _layer(_on(x, y, k, f'<circle cx="23" cy="-33" r="62" fill="url(#lpkg)" opacity="{glow}"></circle><use href="#lpk"></use>'), "")


def at_door(n):
    """n people in front of the lighthouse, in colour."""
    return "".join(person(778 + i * 27, 262 + (i % 2) * 5, .62, glow=.35) for i in range(n))


def scene(who="", flood=False, post=NEW, over="", alt="The Narrows at dusk, seen from the shore"):
    """The Narrows with nobody on it, then whoever stands there now. post: the brass of the bell, or None where there was no bell yet."""
    b = bell(47 * Z, *at_xy(*FOOT), post, soft=.3) if post else ""
    return shot("narrows", W, H, (W / 2) / Z, (OY + H / 2) / Z, Z, alt=alt, style="position:absolute;left:0;top:0", inner=near(0) + gone() + (flooded() if flood else "") + b + who + over)


def view(w, h, x, y, k, inner):
    """A piece of the scene: k as large, with (x, y) of it in the corner."""
    return f'<span style="position:absolute;left:0;top:0;width:{w}px;height:{h}px;overflow:hidden"><span class="pt-sc" style="width:{W}px;height:{H}px;transform:translate({-x * k:.1f}px,{-y * k:.1f}px) scale({k})">{inner}</span></span>'


def tg(x, y, inner, tip="", anchor="50%"):
    return f'<span class="lp-pl pt-tg" style="left:{x:.0f}px;top:{y:.0f}px;transform:translateX(-{anchor})" title="{tip}">{inner}</span>'


OK = ic("check", 15, "color:var(--ok)")


# ---------------------------------------------------------------- the frame all four share
def window(sec, stage, deck_, card="", needs="", waits="#36 Play it again", on="", **kw):
    use(LANTERN)
    t = lambda key, i, tip, to: ib(i, tip, on=key == on, size=24, href=to + ".dc.html")
    tools = (t("runs", "walk", "Where the 24 runs ended, as figures in the game", "GameRuns") + t("people", "users", "The five people, one by one", "GamePeople") + t("decision", "flag", "What you decided at 09:27, and what you saw then", "GameDecision") + t("timeline", "clock", "The last run, second by second", "GameTimeline")
             if sec == "playtests" else t("feel", "sliders", "The other knob: how fast the Keeper walks", "GameFeel") + ib("clock", "Earlier experiments", size=24) + ib("plus", "Ask for a new experiment", size=24))
    main = tabs("game") + sections("game", sec, tools) + f'<div class="lp-b">{defs()}{keeper_defs()}{runs_defs()}{stage}{deck_}{card}</div>'
    base = dict(CALM) if not needs else dict(needs=1, places=place("Lead", "run", on=True) + place(waits, "need", href=f"{needs}.dc.html"))
    out = app(main, right_on=None, run="up", **{**base, **kw})
    return out.replace('class="it nw" href="ArtTask.dc.html"', f'class="it nw" href="{needs}.dc.html"') if needs else out


def tall(b, tip):
    """A button of the deck, as high as the main one."""
    return b.replace("<a ", f'<a style="height:32px" title="{tip}" ', 1).replace("<button ", f'<button style="height:32px" title="{tip}" ', 1)


# ---------------------------------------------------------------- 1. GamePlaytests
def playtests(**kw):
    # What do we really know, and is it enough?
    PW, G, RW, RH = 756, 4, 552, 347

    def pane(k, asks, box, inner, href, tip):
        x, y, w, h = box
        return (f'<section class="pt-pa" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px" aria-label="{KIND[k][1]}">{inner}<span class="lp-pl pt-pl" title="{SAYS[k]}">{kind(k)}<b>{KIND[k][1]}</b><span class="m" style="font-size:13px">{asks}</span></span>'
                f'<a class="pt-go" style="right:16px;bottom:16px" href="{href}.dc.html" aria-label="{tip}" title="{tip}">{ic("play", 16)}</a></section>')
    # people: in colour, and the largest, because nothing else proves that it is understood
    ox = 470
    x3, y3, k3 = on_walk(20.3)
    sx, sy = at_xy(x3, y3)
    ppl = view(PW, H, ox, 0, 1, scene(at_door(4) + person(x3, y3, k3, wet=True), flood=True, alt="Four people's Keepers stand at the lighthouse. The fifth stands in the water with the lantern out"))
    said = (f'<a class="lp-pl" style="left:{sx - ox:.0f}px;top:{sy + 22:.0f}px;transform:translateX(-22%);height:40px;padding:0 14px 0 10px;gap:8px;font-size:15px;font-weight:600" href="GamePeople.dc.html" title="Player 3, at 6:48. Hear them say it">{ic("speaker", 16, "color:var(--f2)")}“I was sure I was safe.”</a>')
    dx, dy = at_xy(818, 292)
    ppl += tg(dx - ox, dy, f"{OK}4 of 5 made it alone", "Before the bell: 3 of 5. One needed help, one gave up") + said
    # agents that play: pale, as on GameRuns
    ks = .60
    vx, vy = 392, 122
    at_ = lambda x, y: ((at_xy(x, y)[0] - vx) * ks, (at_xy(x, y)[1] - vy) * ks)
    agt = view(RW, RH, vx, vy, ks, scene(made_it(21) + caught(3), flood=True, alt="21 pale figures at the lighthouse, 3 dark ones in the water"))
    ax, ay = at_(812, 288)
    bx, by = at_(650, 432)
    agt += tg(ax, ay, f"{OK}21 of 24", "Before the bell: 15") + tg(bx, by, '<i class="x"></i>3 caught', "All three set off late")
    # agents that look inside: the shapes under the picture, as on GameXray
    dd = lambda pts, c=True: _spline(pts, closed=c)
    lines_ = (f'<path d="{dd(SAND)}" fill="white" fill-opacity=".16" stroke="white" stroke-width="3" stroke-dasharray="8 6"></path><path d="{dd(HALF)}" fill="var(--g-deep)" fill-opacity=".62"></path>'
              f'<path d="{dd(EDGE, False)}" fill="none" stroke="white" stroke-width="9" stroke-linecap="round"></path><path d="{dd(EDGE, False)}" fill="none" stroke="var(--ac)" stroke-width="5" stroke-linecap="round"></path>'
              + "".join(f'<path d="M{506 - r * .8:.0f} {404 - r * .6:.0f}A{r} {r} 0 0 0 {506 - r * .8:.0f} {404 + r * .6:.0f}" fill="none" stroke="white" stroke-width="3.500" stroke-linecap="round"></path>' for r in (46, 60, 74)))
    x = f'<svg class="pt-f" style="top:{-OY}px" width="{1200 * Z:.0f}" height="{675 * Z:.0f}" viewBox="0 0 1200 675" aria-hidden="true">{lines_}</svg>'
    eng = view(RW, RH, vx, vy, ks, scene(over=x, alt="The Narrows with its rules drawn on it: the sand, the half that floods first, the line that rings the bell"))
    res = lambda i, t, tip, ok=True: f'<span class="row" style="gap:5px" role="img" aria-label="{tip}" title="{tip}">{ic(i, 15, "color:var(--f2)")}{ic("check", 14, "color:var(--ok)") if ok else t}</span>'
    none = '<span class="lp-mk"><span class="no">' + ic("minus", 10) + "</span></span>"
    eng += (f'<span class="lp-pl" style="left:20px;bottom:18px;height:30px;padding:0 12px 0 10px;gap:14px;font-size:13px;font-weight:600">{res("walk", "", "The bar is dry for 38 s and a crossing takes 31 s. Passed")}{res("bell", "", "The bell rings once each tide, 10 s before the water. Passed")}'
            f'{res("tide", "", "No bell when the bar is already under water. Passed")}{res("camera", none + "Did not run", "A picture of the bell ringing. No picture could be taken on the build machine. Did not run, so it is not counted as passed", False)}</span>')
    st = ('<div class="lp-st" style="background:var(--is)">' + pane("ppl", "do they get it?", (0, 0, PW, H), ppl, "GamePeople", "Watch the five people")
          + pane("agt", "can it be found?", (PW + G, 0, RW, RH), agt, "GameRuns", "See all 24 runs in the game") + pane("eng", "can it be done?", (PW + G, RH + G, RW, RH), eng, "Landing", "Open the check that did not run") + "</div>")
    d = deck(main_btn("It Is Enough", "check", "PlanReadiness.dc.html", key="↵", tip="The playtest of The Narrows is finished. You can take it back"), tall(btn("Ask Five More", "sc"), "Five new people play build 0.3. About a day"),
             voice("L", "4 of 5, up from 3. I would keep it."), ask_("Ask about anything", 340))
    d = d.replace('class="btn p w"', 'class="btn p w" style="width:142px"', 1)
    return window("playtests", st, d, needs="GamePlaytests", **kw)


# ---------------------------------------------------------------- 2. GamePeople
# player: (device, its name, how it went, short name of the moment, words, seconds of silence, where the Keeper stands, wet, flood, suggestions)
FIVE = [
    ("macos", "this Mac", "", "Stands still", "“Is that a bell? Oh — run.”", "12 s", (529, 410, 1.0), False, False,
     (("check", "Leave it", "Nothing changes"), ("brush", "Ring it sooner", "Ask for it: about 5 min"), ("ask", "Why did they stop?", "They thought the post was a lamp to light"))),
    ("windows", "a Windows laptop", "", "Waits a tide", "“I will wait until it comes back.”", "52 s", (346, 505, 1.32), False, True,
     (("check", "Leave it", "Nothing changes"), ("brush", "Show the way back", "Ask for it: about 20 min"), ("ask", "Is a tide too long?", "One tide is 90 s. The bar is under water for 52 of them"))),
    ("macos", "this Mac", "?", "Light goes out", "“I was sure I was safe.”", "9 s", None, True, True,
     (("check", "Leave it", "One in five may need help"), ("brush", "Ring it twice", "Ask for it: about 5 min"), ("ask", "What put it out?", "Water puts the lantern out. It is the one rule of the game"))),
    ("windows", "a Windows laptop", "", "Looks back", "“I liked that nothing hurries me except the water.”", "5 s", (552, 420, 1.04), False, False,
     (("heart", "Keep this", "Agents play this moment again after later work, and tell you if it has changed"), ("brush", "More water sound", "Ask for it: about 10 min"), ("ask", "Is that praise?", "They said it when asked what they liked"))),
    ("handheld", "a handheld", "", "Walks on", "“What was the bell for?”", "0 s", (601 + 14, 398, .95), False, False,
     (("check", "Leave it", "They knew the second time"), ("brush", "Say it once", "The hint: “Water is coming”. It is being made"), ("ask", "Did they hear it?", "Yes. The bell was 9 dB over the tide there"))),
]


def talk(silence, w=440, seed=0):
    """Their voice around the moment: they speak, fall silent, speak again. The silence is where they were stuck."""
    n = float(silence.split()[0])
    gap = 0 if not n else 70 + min(n, 52) * 2.6
    a = (w - 24 - gap) * .42
    bars, x = "", 12.0
    import math
    while x < w - 12:
        inside = a + 12 <= x <= a + 12 + gap
        if not inside:
            t = x * .21 + seed * 2.3
            v = abs(math.sin(t) * math.sin(t * .37 + seed) + .35 * math.sin(t * 1.9)) * 13 + 1.5
            v *= .35 if math.sin(x * .045 + seed) < -.72 else 1
            bars += f"M{x:.1f} {20 - v:.1f}V{20 + v:.1f}"
        x += 3.4
    still = (f'<path d="M{a + 16:.0f} 20H{a + 8 + gap:.0f}" stroke="var(--f3)" stroke-width="1.600" stroke-dasharray="2 4" stroke-linecap="round"></path><rect x="{a + 12 + gap / 2 - 21:.0f}" y="10" width="42" height="20" rx="5" fill="var(--el)"></rect>'
             f'<text x="{a + 12 + gap / 2:.0f}" y="24.500" text-anchor="middle" font-size="13" font-weight="600" fill="var(--fg)">{silence}</text>') if gap else ""
    at = a + 12 + gap
    tip = f"They say nothing for {silence}, then they speak" if gap else "They do not stop"
    return (f'<div class="pt-vw" style="width:{w}px" title="{tip}"><svg width="{w}" height="40" viewBox="0 0 {w} 40" role="img" aria-label="Their voice. {tip}" style="display:block;font-family:Inter,system-ui"><path d="{bars}" stroke="var(--f2)" stroke-width="1.700" stroke-linecap="round" fill="none"></path>{still}'
            f'<path d="M{at:.0f} 2V38" stroke="var(--ac)" stroke-width="3" stroke-linecap="round"></path></svg></div>')


def people(**kw):
    # What stopped each of them?
    scenes = tiles = cards = strips = ""
    CX, CY, CW = 140, 268, 464
    for i, (dev, on_, res, short, words, still, foot, wet, flood, sug) in enumerate(FIVE, 1):
        x, y, k = foot or on_walk(20.3)
        me = person(x, y, k, wet=wet)
        pic_ = scene(me, flood=flood, alt=f"Player {i}: {short.lower()}")
        scenes += f'<span class="pt-sn q{i}">{pic_}</span>'
        px, py = at_xy(x, y)
        q = .50 if i != 2 else .42
        tiles += (f'<label title="Player {i}, on {on_}. Press {i}"><input class="pt-r" type="radio" name="who" id="p{i}"{" checked" if i == 3 else ""} aria-label="Player {i}: {short}"><span class="p">'
                  f'{view(112, 80, px - 56 / q, py - 52 * k * Z - 34 / q, q, pic_)}<span class="n">{i}</span>{"<span class=q title=" + chr(34) + "Needed help" + chr(34) + ">?</span>" if res else ""}<span class="c">{short}</span></span></label>')
        how = f'<span class="pt-k not" style="border-style:solid;border-color:var(--fg);color:var(--fg);width:20px;height:20px;font-size:12px;font-weight:600" role="img" aria-label="Needed help">?</span><span class="s">Needed help</span>' if res else f'{ic("check", 15, "color:var(--ok)")}<span class="s">Made it alone</span>'
        body = (f'<div class="hdr"><b>Player {i}</b><span class="row g6" style="margin-left:4px">{how}</span><span class="grow"></span><span title="Played on {on_}" role="img" aria-label="Played on {on_}" style="color:var(--f2);display:flex">{ic(dev, 16)}</span>'
                f'<span style="width:1px;height:16px;background:var(--ce);margin:0 2px 0 4px"></span><span class="row" style="gap:0;margin-right:-6px">{ib("film", "Their whole session")}{ib("doc", "What they answered afterwards")}</span></div>'
                f'<div class="row" style="gap:8px"><p class="grow" style="font-size:15px;line-height:22px;font-weight:600">{words}</p>{ib("speaker", "Hear how they say it")}</div>'
                f'<div class="lp-say" style="height:36px" role="textbox" aria-label="Say what you think"><span class="grow">Say what you think</span>{ib("mic", "Hold to talk", href="GameNotes.dc.html")}</div>' + three(*sug))
        # the line leaves the card on the side the Keeper stands
        end = (px - 24 * k, py - 58 * k * Z) if i != 2 else (px + 4, py - 80 * k * Z)
        start = (CX + CW, CY + 74) if i != 2 else (px + 4, CY + 174)
        cards += f'<div class="pt-w p{i}">{join(round(start[0]), round(start[1]), round(end[0]), round(end[1]))}<section class="lp-cd" style="left:{CX}px;top:{CY}px;width:{CW}px" aria-label="Player {i}">{body}</section></div>'
        strips += f'<span class="pt-w p{i}">{talk(still, seed=i)}</span>'
    plate_ = f'<a class="lp-pl pt-pl" href="GamePlaytests.dc.html" title="{SAYS["ppl"]}. They played alone, on build 0.3, and pressed Help if they were stuck">{kind("ppl")}<b>4 of 5 made it alone</b></a>'
    st = f'<div class="lp-st">{scenes}{plate_}<div class="pt-v" role="radiogroup" aria-label="Five people, each where they got stuck">{tiles}</div></div>'
    d = deck(btn("Listen", "p w", icon="speaker", key="space").replace("<button ", '<button title="Play this moment, with their voice" ', 1), strips, voice("L", "I only read their words. You can hear them."), ask_("Say something", 300))
    return window("playtests", st, d, card=cards, needs="GamePlaytests", on="people", **kw)


# ---------------------------------------------------------------- 3. GameDecision
def crossing(dry, spare, w):
    """One low tide on one scale for all three: the sand, the 31 s walk of those who arrive, what is left, then the water."""
    k = w / 56
    a = dry - spare
    left = f'<b style="font-weight:600">{spare:g} s to spare</b>'
    return (f'<div class="pt-cr" role="img" aria-label="Dry for {dry} s. {spare:g} s to spare" title="Dry for {dry} s. The walk takes 31 s. On average {spare:g} s are left"><span class="s" style="width:{dry * k:.0f}px"></span>'
            f'<span class="w" style="left:{(a - 31) * k:.0f}px;width:{31 * k:.0f}px">{ic("walk", 15)}</span><span style="left:{a * k:.0f}px;width:{spare * k:.0f}px;background:var(--g-light);color:black;justify-content:center">{left if spare > 9 else ""}</span>'
            + (f'<span style="left:{dry * k + 10:.0f}px;color:white">{left}</span>' if spare <= 9 else "") + "</div>")


def decision(**kw):
    # Which of these three games do I want?
    CW, G, PH, K = 436, 2, 510, .733
    arcs = "".join(f'<path d="M{FOOT[0] + 20 + sx * r * .8:.0f} {404 - r * .6:.0f}A{r} {r} 0 0 {1 if sx > 0 else 0} {FOOT[0] + 20 + sx * r * .8:.0f} {404 + r * .6:.0f}" fill="none" stroke="white" stroke-width="3" stroke-linecap="round"></path>' for r in (38, 50) for sx in (1,))
    ring = f'<svg class="pt-f" style="top:{-OY}px" width="{1200 * Z:.0f}" height="{675 * Z:.0f}" viewBox="0 0 1200 675" aria-hidden="true">{arcs}</svg>'
    vx = 628
    sets = (
        ("A", "A warning bell", scene(made_it(21, gap=22) + caught(3), True, OLD, ring, "A bell on the second post. 21 figures at the lighthouse, 3 in the water"), 21, crossing(38, 4.6, CW - 40), None),
        ("B", "10 more seconds", scene(made_it(23, gap=22), False, None, alt="The bar is still dry. 23 figures at the lighthouse"), 23, crossing(48, 14, CW - 40), None),
        ("C", "Leave it", scene(made_it(15, gap=22) + caught(9), True, None, alt="15 figures at the lighthouse, 9 in the water"), 15, crossing(38, 3.9, CW - 40), "3 of 5"),
    )
    cols = ""
    for i, (n, name, pic_, ok, cross, ppl) in enumerate(sets, 1):
        who = (f'<span title="{SAYS["ppl"]}">{kind("ppl")}<b class="b">{ppl}</b> made it</span>' if ppl else
               f'<span class="m" title="People have not played this yet. Whichever you pick, five new people play it next"><span class="pt-k not">{ic("user", 14)}</span>Not played yet</span>')
        cols += (f'<label class="pt-o" style="left:{(i - 1) * (CW + G)}px;width:{CW}px"><input class="pt-r" type="radio" name="fut" id="d{i}"{" checked" if i == 1 else ""} aria-label="{n}. {name}">'
                 f'<span class="im" style="height:{PH}px">{view(CW, PH, vx, 0, K, pic_)}</span>'
                 f'<span class="bb"><span class="hh"><span class="n">{n}</span>{name}</span>{cross}'
                 f'<span class="pt-ev"><span title="{SAYS["agt"]}">{kind("agt")}<b class="b">{ok} of 24</b> made it</span>{who}</span></span></label>'
                 f'<a class="pt-go" style="left:{(i - 1) * (CW + G) + CW - 50}px;top:{PH - 50}px" href="Game.dc.html" aria-label="Play {n} now" title="Play {n} now. Only you can say how it feels">{ic("play", 16)}</a>')
    head = ('<div class="lp-pl" style="left:20px;top:12px;height:auto;align-items:flex-start;padding:10px 16px 10px 14px;gap:10px;font-size:15px;line-height:20px;font-weight:600"><i class="lp-dot" style="margin-top:6px" title="Waits for you" role="img" aria-label="Waits for you"></i><span>The water catches 9 of 24.<br>What do we change?</span></div>')
    st = f'<div class="lp-st" style="background:var(--is)">{cols}{head}</div>'
    pick = lambda *t: "".join(f'<span class="pt-w d{i}">{x}</span>' for i, x in enumerate(t, 1))
    go = main_btn("THIS", "check", "Game.dc.html", key="↵", tip="Five new people play it next").replace('w"', 'w" style="width:172px"', 1).replace("THIS", pick("Add the Bell", "Give 10 Seconds", "Leave It"), 1)
    d = deck(go, voice("L", pick("My pick. Play it: I cannot feel it.", "Safest. Is it still exciting?", "They never see it coming.")), ask_("Or say what you want", 340))
    return window("playtests", st, d, needs="GameDecision", waits="What do we change?", on="decision", **kw)


# ---------------------------------------------------------------- 4. GameExperiments
# seconds dry: (runs that made it with the bell, seconds to spare, the same before the bell)
SWEEP = [(30, 0, None, 0, None), (32, 4, .6, 2, .7), (34, 10, 1.9, 5, 1.7), (36, 17, 3.2, 10, 2.9), (38, 21, 4.6, 15, 3.9),
         (40, 22, 6.3, 18, 5.8), (42, 22, 8.2, 20, 7.9), (45, 23, 11.2, 22, 10.9), (48, 24, 14.3, 23, 14.0), (50, 24, 16.1, 23, 15.8)]


def tower(n):
    """24 runs as a stack of small figures, three wide: as many filled as made it."""
    f = lambda i, on: (f'<use href="#lpq" transform="translate({8.5 + (i % 3) * 15:.1f} {116 - (i // 3) * 14.200:.1f}) scale(.165)" style="{"--kl:currentColor" if on else "color:var(--bd);--kl:var(--bd)"}"></use>')
    return f'<svg style="left:8px;top:32px" width="46" height="120" viewBox="0 0 46 120" aria-hidden="true">{"".join(f(i, i < n) for i in range(24))}</svg>'


def experiments(**kw):
    # Where on the knob is it still tense?
    PH, L, TX = 436, 132, 1140
    x = lambda s: L + 40 + (s - 30) * (TX - 80) / 20
    crowds, stops, tags = "", "", ""
    dy = 212  # how much of the sky is left out
    for s, a, am, n, nm in SWEEP:
        for m, ok, sp in (("b", a, am), ("n", n, nm)):
            tx, ty = at_xy(838, 284)
            bx, by = at_xy(on_walk(18)[0] + 55, on_walk(18)[1] + 28)
            crowds += f'<span class="pt-w s{s}{m}">{made_it(ok) if ok else ""}{caught(24 - ok) if ok < 24 else ""}</span>'
            tags += (f'<span class="pt-w s{s}{m}">{tg(tx, ty - dy, f"{OK}{ok} of 24", "Agents that play. Their sound is off") if ok else ""}'
                     + (tg(bx, by - dy, f'<i class="x"></i>{24 - ok} caught') if ok < 24 else "") + "</span>")
        t = lambda v: "–" if v is None else f"{v:.1f}"
        stops += (f'<label class="st{" easy" if s > 39 else ""}" style="left:{x(s):.0f}px" title="Dry for {s} s"><input class="pt-r" type="radio" name="dry" id="s{s}"{" checked" if s == 38 else ""} aria-label="Dry for {s} seconds: {a} of 24 with the bell, {n} before">'
                  f'<span class="pt-w pt-now" style="inset:0;pointer-events:none">{tower(a).replace("<svg style=" + chr(34), "<svg style=" + chr(34) + "position:absolute;")}</span><span class="pt-w pt-was" style="inset:0;pointer-events:none">{tower(n).replace("<svg style=" + chr(34), "<svg style=" + chr(34) + "position:absolute;")}</span>'
                  f'<i></i><span class="s">{s}</span><span class="t"><span class="pt-w pt-now">{t(am)}</span><span class="pt-w pt-was">{t(nm)}</span></span></label>')
    seen = (f'<div class="lp-st" style="flex:none;height:{PH}px"><span class="pt-sc" style="top:{-dy}px;width:{W}px;height:{H}px">{scene(flood=True, post=None, alt="The Narrows with the 24 runs of this stop: pale at the lighthouse, dark in the water")}<span class="pt-w pt-now">{bell(47 * Z, *at_xy(*FOOT), NEW, soft=.3)}</span>{crowds}</span>{tags}'
            + '<span class="lp-pl pt-pl" title="Agents tried ten stops, with and without the bell, 24 runs each. 14 minutes, $3.10. Optuna 5.1 chose the stops">' + kind("agt") + "<b>How long is the bar dry?</b></span></div>")
    edge = x(39)
    band = (f'<span class="lp-a" style="left:{L}px;width:{edge - L:.0f}px;top:0;bottom:0;background:color-mix(in srgb,var(--g-sand) 26%,var(--is))"></span><span class="lp-a" style="left:{edge:.0f}px;top:0;bottom:0;border-left:1.500px dashed var(--f3)"></span>'
            f'<b class="lp-a b" style="left:{L + 12}px;top:8px;font-size:13px" title="On average, for the runs that made it">Under 5 s to spare</b><span class="lp-a m" style="left:{edge + 12:.0f}px;top:8px;font-size:13px" title="On average, for the runs that made it">More</span>')
    knob = (f'<div class="pt-kn" role="radiogroup" aria-label="Seconds the bar stays dry">{band}<span class="lp-a" style="left:{x(30):.0f}px;width:{x(50) - x(30):.0f}px;top:173px;height:4px;border-radius:2px;background:var(--ce)"></span>'
            f'<span class="lb" style="top:84px">Made it</span><span class="lb" style="top:167px">Dry, seconds</span><span class="lb" style="top:226px;font-weight:400;color:var(--f2)">To spare</span>{stops}</div>')
    flip = '<div class="lp-sw2" role="radiogroup" aria-label="Which build"><label><input type="radio" name="bl" id="bn">Before the bell</label><label><input type="radio" name="bl" id="bb" checked>With the bell</label></div>'
    nums = "".join(f'<span class="pt-w x{s[0]}">{s[0]} s</span>' for s in SWEEP)
    keep_ = "".join(f'<span class="pt-w x{q[0]}">{"Keep" if q[0] == 38 else "Use"} {q[0]} s</span>' for q in SWEEP)
    play = main_btn("PLAY", "play", "Game.dc.html", tip="Agents cannot feel tension. Play it and decide").replace('w"', 'w" style="width:144px"', 1).replace("PLAY", f'<span class="row" style="gap:4px">Play {nums}</span>', 1)
    d = deck(play, tall(btn("KEEP", "sc", key="↵"), "This becomes how long the bar is dry. You can take it back").replace("KEEP", keep_, 1), flip, voice("L", "38 s is the last close one. Is it tense? Play it."), ask_("Say something", 260))
    out = window("experiments", f"{seen}{knob}", d, on="", **kw)
    return out


def _show(ids):
    return "".join(f".app:has(#{i}:checked) .{c}{{display:block}}" for i, c in ids)


EXTRA_CSS += ("".join(f".app:has(#p{i}:checked) .q{i}{{opacity:1}}" for i in range(1, 6)) + _show([(f"p{i}", f"p{i}") for i in range(1, 6)] + [(f"d{i}", f"d{i}") for i in range(1, 4)] + [("bb", "pt-now"), ("bn", "pt-was")] + [(f"s{r[0]}", f"x{r[0]}") for r in SWEEP])
              + "".join(f".app:has(#s{r[0]}:checked):has(#b{m}:checked) .s{r[0]}{m}{{display:block}}" for r in SWEEP for m in "bn") + "\n")

SCREENS = [
    S("GamePlaytests", "What do we really know? The same place, seen three ways", playtests(), "game"),
    S("GamePeople", "The five people, each where they got stuck", people(), "game"),
    S("GameDecision", "A decision: three futures of one moment", decision(), "game"),
    S("GameExperiments", "The one knob, tried at ten stops while you were away", experiments(), "game"),
]
