"""Plan: how far is my game? Five pages, one shell.

Where things sit, so that nothing jumps from one page to the next:
  top left      the five steps of making a game, as pictures, with "you are here". Release has its own five, in the same place
  the stage     the thing itself: the map of his game, the pictures to tick, the build that came back
  bottom right  one strip: what the game is made of, or how the players did
  the deck      the loop's: one main button, the Lead's one line, "Say something"
PlanReadiness is the front, for someone new to making games. Pointing at a place is PlanPlace, and leads to PlanSlice, where he ticks it off.
"""
import contextlib

import kit
from kit import *
from s_game import CALM, crop
from s_loop import H, OLD, W, close, cursor, deck, defs, face, flooded, game_pic, say, three, voice
from s_work import shot

USES = ["s_loop", "s_work"]

EXTRA_CSS = """
.pl-c{position:absolute;background:var(--is);color:var(--fg);border-radius:10px;box-shadow:0 1px 6px rgba(0,0,0,.24)}
/* the five steps */
.pl-st{left:20px;top:12px;padding:8px 10px 9px;display:flex;gap:10px}.pl-s{display:block;width:118px;font-size:13px;line-height:18px;color:var(--fg)}.pl-s:hover{color:var(--fg)}
.pl-s .p{position:relative;display:block;width:118px;height:72px;border-radius:6px;overflow:hidden;margin-bottom:6px;background:var(--el)}.pl-s:hover .p{box-shadow:0 0 0 2px var(--ac)}
.pl-s.n .p{box-shadow:0 0 0 2px var(--is),0 0 0 4px var(--ac)}.pl-s.o .p{background:none;border:1.500px dashed var(--f3);display:flex;align-items:center;justify-content:center;color:var(--f3)}
.pl-s b{display:flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap}.pl-s .m{display:block;padding-left:20px;font-size:12px;line-height:16px;white-space:nowrap}
.pl-o{width:14px;height:14px;border-radius:50%;flex:none;display:inline-flex;align-items:center;justify-content:center;color:white}
.pl-o.y{background:var(--ok)}.pl-o.n{box-shadow:inset 0 0 0 1.500px var(--ac);background:radial-gradient(circle,var(--ac) 0 3px,transparent 3.600px)}.pl-o.o{box-shadow:inset 0 0 0 1.500px var(--f3)}.pl-o.d{border:1.500px dashed var(--f3);color:var(--f2)}
.pl-ov{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:9px;color:white;background:color-mix(in srgb,var(--g-deep) 62%,black 12%);background:color-mix(in srgb,color-mix(in srgb,var(--g-deep) 60%,black) 66%,transparent)}
.pl-ov>span{display:flex;flex-direction:column;align-items:center;gap:4px}
/* the strip of parts */
.pl-pt{right:20px;bottom:18px;display:flex;padding:6px}.pl-pt>a{display:flex;flex-direction:column;align-items:center;gap:5px;width:76px;padding:8px 0 9px;border-radius:7px;font-size:12px;line-height:16px;color:var(--fg)}.pl-pt>a:hover{background:var(--hv);color:var(--fg)}
.pl-pt>b{display:flex;align-items:center;padding:0 12px 0 10px;margin-right:4px;font-size:13px;font-weight:600;white-space:nowrap;border-right:1px solid var(--bd)}
.pl-pt svg{color:var(--f2)}.pl-pt.on{box-shadow:0 0 0 2px var(--ac),0 1px 6px rgba(0,0,0,.24)}
/* on the map */
.pl-n{position:absolute;display:flex;align-items:center;gap:9px;height:32px;padding:0 11px;border-radius:8px;background:var(--is);color:var(--fg);box-shadow:0 1px 5px rgba(0,0,0,.25);font-size:15px;font-weight:600;white-space:nowrap}.pl-n:hover{color:var(--fg);box-shadow:0 0 0 2px var(--ac),0 1px 5px rgba(0,0,0,.25)}
.pl-w{position:absolute;display:flex;align-items:center;gap:8px;color:white;font-size:13px;line-height:18px;font-weight:600;white-space:nowrap;text-shadow:0 0 3px rgba(12,24,34,.8),0 0 8px rgba(12,24,34,.6),0 1px 2px rgba(12,24,34,.75)}.pl-w:hover{color:white}.pl-w.r{flex-direction:row-reverse}.pl-w .lp-f{text-shadow:none}
.pl-hot{position:absolute;border-radius:12px}.pl-hot:hover{box-shadow:0 0 0 2px white}
.pl-ph{position:absolute;border-radius:9px;border:3px solid var(--am);box-shadow:0 2px 10px rgba(0,0,0,.35);overflow:hidden;display:block}
.pl-ph:hover{outline:2px solid white}
/* the brief */
.pl-b{position:absolute;inset:0;background:var(--is);display:flex;flex-direction:column}
.pl-hero{position:relative;height:326px;flex:none;overflow:hidden;color:white}.pl-hero .pitch{position:absolute;left:20px;top:80px;width:272px;font-size:15px;line-height:23px;transform:scale(1.25);transform-origin:0 0}
.pl-hero .pitch b{display:block;margin-top:12px;font-weight:600}
.pl-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;padding:16px 20px 0}.pl-3>a{position:relative;display:block;height:232px;border-radius:8px;overflow:hidden;color:var(--fg)}.pl-3>a:hover{box-shadow:0 0 0 2px var(--is),0 0 0 4px var(--ac);color:var(--fg)}
.pl-lb{position:absolute;left:10px;bottom:10px;display:flex;align-items:center;gap:8px;height:32px;padding:0 11px;border-radius:7px;background:var(--is);color:var(--fg);box-shadow:0 1px 5px rgba(0,0,0,.25);font-size:15px;font-weight:600;white-space:nowrap}
.pl-ln{flex:1;display:flex;align-items:center;justify-content:space-between;padding:0 20px;font-size:13px}.pl-ln>div{display:flex;align-items:center;gap:10px}.pl-ln .mks .nm{font-size:13px}
.pl-why{position:relative;border-radius:6px;padding:5px 8px;margin-left:-8px;font-size:13px;box-shadow:0 0 0 2px var(--ac);background:var(--is);font-weight:600}
/* ticking a place off */
.pl-t{position:absolute;inset:0;background:var(--is);display:flex;gap:20px;padding:16px 20px 18px}
.pl-home{position:relative;width:286px;flex:none;border-radius:8px;overflow:hidden}
.pl-g{flex:1;min-width:0;display:flex;flex-direction:column}.pl-g h2{display:flex;align-items:center;gap:10px;font-size:15px;line-height:24px;font-weight:600}.pl-g h2 .m{font-weight:400}
.pl-g h3{display:flex;align-items:center;gap:8px;font-size:13px;line-height:20px;font-weight:600;margin:12px 0 8px}
.pl-4{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.pl-k{display:flex;flex-direction:column;min-width:0;border-radius:8px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--ce);color:var(--fg)}.pl-k:hover{color:var(--fg);box-shadow:0 0 0 2px var(--ac)}
.pl-k .p{position:relative;flex:1;min-height:0;overflow:hidden;display:block;background:var(--el);margin:1px 1px 0;border-radius:7px 7px 0 0}.pl-k .c{height:40px;flex:none;display:flex;align-items:center;gap:8px;padding:0 10px;font-size:13px;font-weight:600;white-space:nowrap}.pl-k .c .r{margin-left:auto;font-weight:400;color:var(--f2)}
.pl-k.wt{box-shadow:0 0 0 3px var(--am)}.pl-k.d{box-shadow:none;border:1.500px dashed var(--f3)}.pl-k.d .p{margin:0}
.pl-tk{width:20px;height:20px;border-radius:50%;flex:none;display:inline-flex;align-items:center;justify-content:center;background:var(--ok);color:white}.pl-tk.wt{background:var(--am);color:black}.pl-tk.h{background:none;box-shadow:inset 0 0 0 1.500px var(--f3);color:var(--f2)}.pl-tk.d{background:none;border:1.500px dashed var(--f3);color:var(--f2)}
.pl-ear{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 6px rgba(0,0,0,.35)}
/* out to players */
.pl-q{position:absolute;display:flex;align-items:center;gap:9px;height:36px;padding:0 12px 0 10px;border-radius:9px;background:var(--is);color:var(--fg);box-shadow:0 1px 6px rgba(0,0,0,.28);font-size:13px;font-weight:600;white-space:nowrap}.pl-q:hover{color:var(--fg);box-shadow:0 0 0 2px var(--ac),0 1px 6px rgba(0,0,0,.28)}.pl-q .m{font-weight:400;display:inline-flex;align-items:center;gap:5px}
.pl-lv{right:20px;bottom:18px;display:flex;align-items:center;gap:18px;height:62px;padding:0 18px 0 14px;font-size:13px;white-space:nowrap}.pl-lv a{display:flex;align-items:center;gap:7px;color:var(--fg)}.pl-lv b{font-size:15px;font-weight:600}
.pl-pl{display:flex;flex-direction:column;align-items:center;gap:4px;width:30px;color:var(--f2)}
"""


# ---------------------------------------------------------------- the map, with Gull Steps as the grey blocks it still is
_G = lambda pct: f"color-mix(in srgb,white {pct}%,var(--g-deep))"
VIEW = (-6, -8, 654, 389)


def _box(cx, cy, a, h, tone=0, grid=0):
    """A block seen as the map is seen: its top, its lit side and its dark side."""
    b = a * .56
    top = f"M{cx - a:.1f} {cy:.1f}L{cx:.1f} {cy - b:.1f}L{cx + a:.1f} {cy:.1f}L{cx:.1f} {cy + b:.1f}Z"
    out = (f'<path d="M{cx - a:.1f} {cy:.1f}L{cx:.1f} {cy + b:.1f}v{h}L{cx - a:.1f} {cy + h:.1f}Z" fill="{_G(74 + tone)}"></path>'
           f'<path d="M{cx + a:.1f} {cy:.1f}L{cx:.1f} {cy + b:.1f}v{h}L{cx + a:.1f} {cy + h:.1f}Z" fill="{_G(52 + tone)}"></path><path d="{top}" fill="{_G(88 + tone)}"></path>')
    ln = ""
    for i in range(1, grid):
        t = i / grid
        ln += f"M{cx - a + a * t:.1f} {cy - b * t:.1f}l{a:.1f} {b:.1f}M{cx - a + a * t:.1f} {cy + b * t:.1f}l{a:.1f} {-b:.1f}"
    return out + (f'<path d="{ln}" fill="none" stroke="{_G(66)}" stroke-width=".5"></path>' if ln else "")


def _gull():
    out = ""
    for (_, cx, cy, _rx, _ry, _s, h), tall in reversed(list(zip(kit._ISLES[3:], ((-5, 9), (6, 9), (-6, 9), (2, 30))))):
        a = 22 if h < 20 else 25
        out += _box(cx, cy + h, a + 4, 3.5, -8) + _box(cx, cy, a, h, 0, 4) + _box(cx + tall[0], cy - tall[1] - 1, 4.6 if tall[1] > 20 else 2.6, tall[1], 6)
    return out


@contextlib.contextmanager
def _rough(view):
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


def game_map(w, h, view=VIEW, extra=""):
    with _rough(view):
        return lt_map(w, h, labels=False, extra=extra).replace('x="-30%" y="-30%" width="160%" height="160%"', 'x="-70%" y="-70%" width="240%" height="240%"')


def calm(svg, *boxes):
    """Take the small waves out of the places where words stand. boxes: (left, top, right, bottom)."""
    return re.sub(r"M(\d+) (\d+)q4-4 8 0t8 0", lambda m: "" if any(l - 18 < int(m[1]) < r_ + 4 and t - 6 < int(m[2]) < b + 8 for l, t, r_, b in boxes) else m[0], svg)


S_ = min(W / (VIEW[2] - VIEW[0]), H / (VIEW[3] - VIEW[1]))


def at_map(x, y):
    """A point of the world, on the stage."""
    return (W - S_ * (VIEW[0] + VIEW[2])) / 2 + S_ * x, (H - S_ * (VIEW[1] + VIEW[3])) / 2 + S_ * y


def ring_narrows():
    """The ring round The Narrows: its bar and its island, as one shape."""
    i = kit._ISLES[2]
    x0, y0 = at_map(0, 0)
    both = (kit._blob(i[1], i[2] + 6, i[3] + 5, i[4] + 10, i[5], .1, 28), kit._strip(kit._BARS[1], (.09, .3, .5, .75, 1), lambda t: 12))
    t = f'transform="translate({x0:.1f} {y0:.1f}) scale({S_:.4f})"'
    band = lambda n, out, col: (f'<mask id="plm{n}" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><g {t}>' + "".join(f'<path d="{d}" fill="white" stroke="white" stroke-width="{out}" stroke-linejoin="round"></path>' for d in both)
                                + "".join(f'<path d="{d}" fill="black" stroke="black" stroke-width="5" stroke-linejoin="round"></path>' for d in both) + f'</g></mask><rect width="{W}" height="{H}" fill="{col}" mask="url(#plm{n})"></rect>')
    return f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true">{band(1, 10.5, "white")}{band(2, 8.7, "var(--ac)")}</svg>'


# ---------------------------------------------------------------- the shell
def dot(kind):
    return f'<i class="pl-o {kind}">{ic("check", 10, "stroke-width:2.200") if kind == "y" else ic("minus", 10) if kind == "d" else ""}</i>'


SAY = {"y": "Done", "n": "You are here", "o": "Still to come", "d": "Not all of it ran"}


def steps(items, label):
    """Five steps as pictures. items: (kind, name, question, picture, screen, tooltip). kind: y done | n here | o to come | d something in it did not run."""
    out = "".join(f'<a class="pl-s {k}" href="{to}.dc.html" title="{SAY[k]}. {tip}"{" aria-current=" + chr(34) + "step" + chr(34) if k == "n" else ""}><span class="p">{p}</span><b>{dot(k)}{n}</b><span class="m">{q}</span></a>'
                  for k, n, q, p, to, tip in items)
    return f'<nav class="pl-c pl-st" aria-label="{label}">{out}</nav>'


TW, TH = 118, 72


def making():
    """Where he is in making a game. The same strip on every page that shows it."""
    return steps([
        ("y", "Idea", "What is it?", crop("night", TW, TH, 505, 335, .5), "PlanBrief", "A page you accepted on 4 December. Open the brief"),
        ("y", "Rough", "Is it fun?", crop("grey", TW, TH, 560, 380, .22), "WorldGreybox", "Grey blocks, to test the walk before anyone makes it pretty. Makers call this a greybox"),
        ("y", "One place", "Is it good?", crop("home", TW, TH, 610, 250, .22), "PlanSlice", "Home Rock, made as good as the whole game should be. Makers call this a vertical slice"),
        ("n", "Whole game", "Is it all there?", game_map(TW, TH), "PlanReadiness", "1 of 3 places is accepted"),
        ("o", "Players", "Can they get it?", ic("users", 24), "PlanRelease", "Five invited people have a playtest build. Everyone else comes last"),
    ], "The five steps of making a game")


PARTS = [("map", "World", "World", "The places and the ways between them"), ("walk", "Characters", "AssetKeeper", "Who is in it: the Keeper"), ("sun", "Look", "DesignBible", "Light and colour"),
         ("music", "Sound", "Sound", "Music, sea, bell and steps. Claude cannot hear them. You can"), ("pad", "Feel", "GameFeel", "How it is to play: the walk, the tide"),
         ("book", "Story", "DesignStory", "What it tells, and the opening"), ("layers", "Screen", "DesignHud", "What stands on the screen while you play")]


def parts(marks_, whose, on=False):
    """What a game is made of, and how far each part is: of the whole game, or of the place he points at."""
    out = "".join(f'<a href="{to}.dc.html" title="{tip}. {whose}: {STATES[n - 1]}">{ic(i, 18)}<span>{name}</span>{state(STATES[n - 1], words=False)}</a>' for (i, name, to, tip), n in zip(PARTS, marks_))
    return f'<div class="pl-c pl-pt{" on" if on else ""}" role="group" aria-label="What the game is made of. {whose}"><b>{whose}</b>{out}</div>'


def screen(sec, stage_, deck_, tools="", **kw):
    use(LANTERN)
    main = tabs("plan") + sections("plan", sec, tools) + f'<div class="lp-b">{defs()}<div class="lp-st">{stage_}</div>{deck_}</div>'
    kw.setdefault("places", place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))
    return app(main, right_on=None, **kw)


def go(text, href, icon=None, tip="", w=None):
    """The one main button of the deck."""
    return btn(text, "p", href=href + ".dc.html", icon=icon, key="↵").replace("<a ", f'<a title="{tip or text}" style="height:32px;{f"width:{w}px;padding:0" if w else ""}" ', 1)


NOT_RUN = f'<i class="pl-o d" style="display:inline-flex;vertical-align:0;margin-left:7px;border-color:white;color:white;text-shadow:none" role="img" aria-label="One check did not run">{ic("minus", 10)}</i>'


# ---------------------------------------------------------------- 1. how far is my game?
def worker(k, x, y, words, to, tip, left=False):
    side = f"right:{W - x - 17:.0f}px" if left else f"left:{x - 17:.0f}px"
    return f'<a class="pl-w{" r" if left else ""}" style="{side};top:{y - 17:.0f}px" href="{to}.dc.html" title="{PEOPLE[k][0]}: {tip}">{face(k, True)}{f"<span>{words}</span>" if words else ""}</a>'


def world(words=True, pointed=False):
    """His game from above: its places, how far each is, who is at work where, and what waits."""
    at = at_map
    bx, by, nx, ny = kit._barpt(kit._BARS[1], .35)
    px, py = at(bx + nx * 7.5, by + ny * 7.5 - 8)

    def island(to, tip, x, y, w, h):
        a, b = at(x, y)
        return f'<a class="pl-hot" href="{to}.dc.html" aria-label="{tip}" title="{tip}" style="left:{a:.0f}px;top:{b:.0f}px;width:{w * S_:.0f}px;height:{h * S_:.0f}px"></a>'

    def name(t, how, x, y, to, tip):
        a, b = at(x, y)
        return f'<a class="pl-n" style="left:{a:.0f}px;top:{b:.0f}px" href="{to}.dc.html" title="{tip}">{t}{state(how, words=False)}</a>'
    m = calm(game_map(W, H), (0, 0, 690, 150), (600, 560, W, H), (820, 60, 1130, 230), (380, 380, 560, 470), (690, 440, 1130, 560), (440, 560, 700, 698))
    g = "" if pointed else (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><path d="M{px:.1f} {py:.1f}V{py - 52:.1f}" stroke="var(--am)" stroke-width="3"></path>'
                            f'<circle cx="{px:.1f}" cy="{py:.1f}" r="5.500" fill="var(--am)" stroke="white" stroke-width="2"></circle></svg>'
                            f'<a class="pl-ph" style="left:{px - 62:.0f}px;top:{py - 144:.0f}px;width:124px;height:94px" href="GamePointed.dc.html" title="The bell post is new, and waits for you" aria-label="The bell post is new, and waits for you">'
                            + shot("narrows", 118, 88, 506, 401, .75, bell=True, alt="", style="") + "</a>")
    w = lambda t: t if words else ""
    lamp, gull, test, hint, sand = at(150, 238), at(512, 66), at(352, 236), at(300, 268), at(208, 304)
    who = (worker("AR", *lamp, w("Lighting the lamp"), "AssetLamp", "one warm lamp inside the lighthouse") + worker("LV", *gull, w("Shaping the rocks"), "WorldAgent", "the finished look of Gull Steps, third of four steps", True)
           + worker("T1", *test, w("Testing the bell") and "Testing the bell" + NOT_RUN, "Landing", "does it ring 10 s before the water? One check did not run") + worker("D", *hint, w("Writing the hint"), "DesignHud", "the hint the first time the bell rings")
           + worker("SO", *sand, w("Steps on sand"), "Sound", "steps on wet sand, four in turn"))
    names = (name("Home Rock", "Accepted", 78, 356, "PlanSlice", "Home Rock: you accepted it on 18 December") + name("The Narrows", "Finished", 440, 214, "PlanPlace", "The Narrows: finished, and being played. Next step: you accept it")
             + name("Gull Steps", "Rough", 436, 20, "GameGoal", "Gull Steps: rough. You can play it from end to end"))
    hots = island("PlanSlice", "Home Rock", 30, 236, 164, 116) + island("PlanPlace", "The Narrows", 272, 130, 208, 130) + island("GameGoal", "Gull Steps", 484, 0, 156, 140)
    return m + (ring_narrows() if pointed else "") + hots + g + who + names


def readiness(**kw):
    # How far is my game, and what is next for me?
    st = world() + making() + parts((2, 3, 3, 2, 3, 2, 1), "Whole game")
    d = deck(go("Look at the Bell", "GamePointed", tip="The bell post, in the game"), voice("L", "The bell post is next. Then The Narrows is yours to accept."), say())
    return screen("readiness", st, d, ib("clock", "Your game a week ago", size=24), **kw)


# ---------------------------------------------------------------- 2. pointing at a place
def place_(**kw):
    # What is left here?
    cx, cy, cw = 164, 172, 456
    q = lambda icon, tip, to: ib(icon, tip, href=to + ".dc.html")
    links = (q("play", "Play The Narrows", "Game") + q("map", "The level, as it is made", "WorldAgent") + q("users", "Who played it, and where they stopped", "GamePlaytests") + q("check", "What finished means here", "PlanSlice")
             + '<span style="width:1px;height:16px;background:var(--ce);margin:0 4px"></span>' + ib("x", "Close (esc)", href="PlanReadiness.dc.html"))
    chip_ = (f'<button class="lp-ch" title="What Claude gets with your words: this place, its seven parts, who is at work here and what players did">'
             f'<span class="p">{crop("narrows", 32, 22, 640, 330, .05)}</span>The Narrows{ic("chev", 12)}</button>')
    typed = 'What is left before it is done?<span style="display:inline-block;width:1px;height:17px;background:var(--fg);vertical-align:-3px;margin-left:1px"></span>'
    card = (f'<section class="lp-cd" style="left:{cx}px;top:{cy}px;width:{cw}px" aria-label="The Narrows"><div class="hdr"><b>The Narrows</b>{state("Finished", words=False)}<span class="grow"></span><span class="row" style="gap:0;margin-right:-6px">{links}</span></div>'
            f'<div class="lp-cp" role="group" aria-label="Say what you think">{chip_}<div class="row g6"><span class="grow" style="font-size:15px;line-height:20px;padding-left:4px">{typed}</span>{ib("mic", "Hold to talk")}{btn("Send", "p", href="PlanSlice.dc.html", key="↵")}</div></div>'
            + three(("check", "Accept it", "You see first what is ticked, and what is not"), ("brush", "Make it lonelier", "A change of mood: the Lead says first what it touches"), ("ask", "Why is sound behind?", "The Lead answers. Nothing is changed")) + "</section>")
    ex, ey = at_map(383, 172)
    join_ = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><path d="M{cx + cw} {cy + 120}L{ex:.0f} {ey:.0f}" stroke="white" stroke-width="5"></path><path d="M{cx + cw} {cy + 120}L{ex:.0f} {ey:.0f}" stroke="var(--ac)" stroke-width="2.500"></path>'
             f'<circle cx="{ex:.0f}" cy="{ey:.0f}" r="4.500" fill="var(--ac)" stroke="white" stroke-width="1.500"></circle></svg>')
    st = world(words=False, pointed=True) + making() + parts((3, 3, 3, 2, 3, 2, 2), "The Narrows", on=True) + join_ + card
    d = deck(btn("Play", "sc w", href="Game.dc.html", icon="play", key="space"), voice("L", "Point at any place, or any part."))
    return screen("readiness", st, d, ib("clock", "Your game a week ago", size=24), **kw)


# ---------------------------------------------------------------- 3. the brief
def brief(**kw):
    # Is this still the game I want?
    hero = (f'<header class="pl-hero">{crop("night", W, 326, 596, 216, 1.1, alt="Home Rock at night: the Keeper with the lit lantern, below the lighthouse")}'
            '<div class="pitch">A keeper walks from island to island at dusk, carrying the one flame that can relight the lighthouses.<b>Water puts it out.</b></div>'
            f'<span class="lp-pl lp-at" title="Accepted by you on 4 December. A change to this page needs your yes">Lantern Tide{state("Accepted", words=False)}</span></header>')

    def pillar(p, name, tip, to):
        return f'<a href="{to}.dc.html" title="{tip}">{p}<span class="pl-lb">{ic("check", 14, "color:var(--ok)")}{name}</span></a>'
    pw, ph = 415, 232
    tense = f'<span style="position:absolute;left:-585px;top:-352px;width:{W}px;height:{H}px">{game_pic(W, 0, OLD, alt="The Keeper on the last dry sand, the far half of the bar under water", under=flooded())}</span>'
    water = crop("playtest", pw, ph, 640, 350, .46, alt="The bar from above: pale sand is dry, dark sand is wet", ph=700)
    flame_ = f'<span style="position:absolute;inset:0">{pic("deepout", "In deep water the lantern is out", style="position:absolute;max-width:none;width:720px;height:450px;left:-160px;top:-118px")}</span>'
    three_ = (pillar(tense, "Quiet tension", "Checked in playtests: under 5 s to spare at the far side. Passed", "GamePlaytests") + pillar(water, "Read the water", "Checked in the look: wet and dry sand can be told apart from 30 m. Passed", "WorldLight")
              + pillar(flame_, "One flame", "Checked in the game: deep water puts the lantern out, every time. Passed", "DesignBible"))
    runs = marks([("macos", "macOS", "yes"), ("windows", "Windows", "yes"), ("linux", "Linux", "yes"), ("web", "The web", "no", "C# games cannot be built for the web")], reasons="")
    no = "".join(f'<span class="row g6" title="{tip}">{ic("x", 13, "color:var(--f3)")}{t}</span>' for t, tip in
                 (("Fighting", "Nobody chases you. The sea does the work"), ("Collecting things", "You carry one flame"), ("Playing together", "One keeper"), ("A fourth island", "A good idea for it waits for another game")))
    facts = (f'<div class="pl-ln"><div>{ic("map", 16, "color:var(--f2)")}<button class="pl-why" style="margin-left:0">Three islands, about 25 minutes<span class="lp-nm" style="left:0;top:-34px">{ic("ask", 14)}Why this?</span></button></div><div>{runs}</div><div style="gap:20px">{no}</div></div>')
    st = f'<div class="pl-b">{hero}<div class="pl-3">{three_}</div>{facts}</div>' + cursor(212, 656)
    d = deck(btn("Change It", "p", icon="brush").replace("<button ", '<button title="Say what should be different. The Lead shows what it touches before you say yes" style="height:32px" ', 1),
             voice("L", "It was five. One island took nine days, so you cut two."), say())
    return screen("brief", st, d, ib("diff", "What changed since you accepted it: one line, on 12 December", size=24) + ib("clock", "Earlier versions", size=24), **kw)


# ---------------------------------------------------------------- 4. one place, ticked off
def slice_(**kw):
    # Is The Narrows as good as Home Rock?
    tw, th = 232, 244

    def tick(kind, name, p, to, tip, right=""):
        mk = {"y": f'<i class="pl-tk">{ic("check", 13, "stroke-width:2")}</i>', "wt": f'<i class="pl-tk wt">{ic("eye", 13)}</i>', "h": f'<i class="pl-tk h">{ic("speaker", 13)}</i>', "d": f'<i class="pl-tk d">{ic("minus", 12)}</i>'}[kind]
        return f'<a class="pl-k{" " + kind if kind != "y" else ""}" href="{to}.dc.html" title="{tip}"><span class="p">{p}</span><span class="c">{mk}{name}{f"<span class=r>{right}</span>" if right else ""}</span></a>'
    look_ = crop("narrows", tw, th, 800, 170, .86, alt="The lighthouse of The Narrows in low warm light")
    walk = f'<span style="position:absolute;left:-612px;top:-392px;width:{W}px;height:{H}px">{game_pic(W, 0, OLD, alt="The Keeper walks past the bell post")}</span>'
    post = close(tw, th, OLD, ppm=92, at=(.14, 1.2))
    sound = f'<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:.8">{wave(tw - 24, 120, 1)}</span><span class="pl-ear">{ic("play", 24)}</span>'
    water = f'<span style="position:absolute;inset:0">{pic("deepout", "In deep water the lantern is out", style="position:absolute;max-width:none;width:624px;height:390px;left:-170px;top:-92px")}</span>'
    head = lambda c, x, t: f'<circle cx="{x}" cy="9" r="7"></circle><path d="M{x - 11} 34c0-9 4-14 11-14s11 5 11 14Z"></path>'
    ppl = "".join(f'<g fill="{"white" if i < 4 else "none"}" stroke="white" stroke-width="{0 if i < 4 else 1.6}">{head(0, 16 + i * 30, "")}</g>' for i in range(5))
    people = (crop("narrows", tw, th, 805, 225, 1.0) + f'<svg class="lp-a" style="left:{(tw - 152) // 2}px;top:176px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))" width="152" height="38" viewBox="0 0 152 38" aria-hidden="true">{ppl}</svg>')
    beat = "M0 30" + "".join(f"L{i * 6} {30 - 5 * math.sin(i * 1.7) - (22 if i == 25 else 0):.1f}" for i in range(1, 40))
    fast = (crop("narrows", tw, th, 400, 275, .74) + f'<svg class="lp-a" style="left:0;bottom:0" width="{tw}" height="64" viewBox="0 0 {tw} 64" aria-hidden="true"><rect width="{tw}" height="64" fill="black" fill-opacity=".5"></rect><path d="{beat}" transform="translate(0 14)" fill="none" stroke="white" stroke-width="1.800" stroke-linejoin="round"></path></svg>')
    win = f'<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--f3)">{ic("windows", 72)}</span>'
    you = (tick("y", "Look", look_, "WorldLight", "You ticked it: warm, low sun, as on Home Rock") + tick("y", "Walk", walk, "GameFeel", "You ticked it: the steady walk") + tick("wt", "Bell post", post, "GamePointed", "The one decision that waits: is this the bell post?", "waits for you")
           + tick("h", "Bell sound", sound, "SoundBell", "The recorded bell, in the game since 10:05 and measured. Nobody has heard it. Nothing waits for it", "not heard yet"))
    team = (tick("y", "Water puts it out", water, "Game", "Deep water puts the lantern out, every time") + tick("y", "New players", people, "GamePeople", "Five people who had never seen it. Four crossed without help", "4 of 5")
            + tick("y", "Smooth", fast, "GameTimeline", "Runs evenly on this Mac, from shore to shore", "on this Mac") + tick("d", "Windows", win, "OtherPlatform", "Not counted as passed: no Windows machine here", "did not run"))
    home = (f'<a class="pl-home" href="World.dc.html" title="Accepted by you on 18 December. It took 9 days and $212">{crop("home", 286, H - 34, 585, 330, 1.06, alt="Home Rock at sunset")}'
            f'<span class="lp-pl" style="left:10px;top:10px;height:36px;padding:0 12px;gap:10px;font-size:15px;font-weight:600">Home Rock{state("Accepted", words=False)}</span></a>')
    grid = (f'<section class="pl-g"><h2>The Narrows{state("Finished", words=False)}<span class="m">As good as Home Rock?</span></h2>'
            f'<h3>{av("You", True)}Only you can say</h3><div class="pl-4">{you}</div><h3>{av("T1", True)}Played and measured</h3><div class="pl-4">{team}</div></section>')
    d = deck(go("Look at the Bell", "GamePointed", tip="The bell post, in the game"), btn("Accept The Narrows", "sc", href="PlanReadiness.dc.html").replace("<a ", '<a style="height:32px" title="The bell post is open, nobody has heard its sound, and Windows did not run. You can accept it all the same" ', 1),
             voice("L", "The bell post waits for you. Its sound is in, not heard yet."), say(w=340))
    out = screen("slice", f'<div class="pl-t">{home}{grid}</div>', d, ib("play", "Play The Narrows", size=24, href="Game.dc.html"), **kw)
    return out


OS = {"macos": "macOS", "windows": "Windows", "linux": "Linux", "handheld": "a Linux handheld"}
HELP = '<i class="pl-o" style="box-shadow:inset 0 0 0 1.500px var(--wn);color:var(--wn);font-size:11px;font-style:normal;font-weight:600;line-height:14px">?</i>'


# ---------------------------------------------------------------- 5. out to players
def release(**kw):
    # What came back, and does the next build go out?
    z, ox, oy = 1.12, 14, 18
    p = lambda x, y: (x * z - ox, y * z - oy)
    pic_ = f'<span class="lp-a" style="left:{-ox}px;top:{-oy}px;width:{1200 * z:.0f}px;height:{675 * z:.0f}px">{pic("home", "Home Rock at sunset, where the game stopped for two players: at the rowing boat", style="width:100%;height:100%")}</span>'
    boat = "M311 571C316 562 336 556 372 553C410 549 455 551 480 558C490 561 495 565 495 571L494 598C480 612 450 622 412 626C372 629 334 622 315 611Z"
    ring = (f'<svg class="lp-a" style="left:{-ox}px;top:{-oy}px;pointer-events:none" width="{1200 * z:.0f}" height="{675 * z:.0f}" viewBox="0 0 1200 675" aria-hidden="true"><path d="{boat}" fill="none" stroke="white" stroke-width="6"></path><path d="{boat}" fill="none" stroke="var(--ac)" stroke-width="3.200"></path></svg>')
    icons = lambda *n: "".join(f"<span>{ic(i, 18)}{m}</span>" for i, m in n)
    small = crop("narrows", TW, TH, 640, 330, .14)
    ok, no = ic("check", 12, "stroke-width:2"), ic("minus", 12)
    shelf = steps([
        ("y", "Built", "For whom?", small + f'<span class="pl-ov">{icons(("macos", ""), ("windows", ""), ("linux", ""))}</span>', "SetEngine", "Build 0.3 for macOS, Windows and Linux. The Mac and Windows builds are signed"),
        ("d", "Tried here", "Does it run?", small + f'<span class="pl-ov">{icons(("macos", ok), ("windows", no), ("linux", ok))}</span>', "OtherPlatform", "Played on this Mac and on atlas. On Windows it did not run: no Windows machine here"),
        ("y", "Sent", "Who gets it?", f'<span class="pl-ov" style="background:var(--g-deep)">{ic("lock", 24)}</span>', "SetTools", "A private page on itch. Five invited people, today 14:05"),
        ("y", "Played", "Is it liked?", crop("playtest", TW, TH, 560, 380, .16, ph=700), "GamePeople", "All five played it. Watch them"),
        ("n", "Came back", "What broke?", crop("home", TW, TH, 403, 580, .5), "PlanRelease", "7 reports with 4 causes. The fourth, a hint missing on Linux, is mended"),
    ], "Out to players, in five steps")

    def note_(x, y, to, tip, words, n, os_, fate):
        a, b = p(x, y)
        return f'<a class="pl-q" style="left:{a:.0f}px;top:{b:.0f}px" href="{to}.dc.html" title="{tip}">{fate}{words}<span class="m">{"".join(ic(o, 14) for o in os_)}{n}</span></a>'
    mended, later, seen = f'<i class="pl-o d" style="width:18px;height:18px">{ic("minus", 11)}</i>', ic("clock", 16, "color:var(--f2)"), HELP.replace("font-size:11px", "font-size:12px;width:18px;height:18px")
    notes = (note_(505, 578, "AssetBoat", "Boarding the boat twice stopped the game. Builder 1 mended it, and played the moment again 20 times here: Passed. On Windows: Did not run", "“It closed itself…”", "2×", ("windows",), mended)
             + note_(772, 208, "Main", "Half a second of nothing at the lighthouse door. Planned, not begun", "Stutters at the door", "3×", ("macos", "windows"), later)
             + note_(860, 426, "GamePeople", "The lantern went out past the second post. This player needed help", "“I was sure I was safe.”", "1×", ("macos",), seen))
    tie = lambda x0, y0, x1, y1: (lambda a, b: f'<path d="M{a[0]:.0f} {a[1]:.0f}L{b[0]:.0f} {b[1]:.0f}" stroke="white" stroke-width="2"></path><circle cx="{b[0]:.0f}" cy="{b[1]:.0f}" r="5" fill="white" stroke="var(--f2)" stroke-width="1.500"></circle>')(p(x0, y0), p(x1, y1))
    ties = f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true">{tie(780, 226, 676, 302)}{tie(930, 432, 884, 390)}</svg>'
    who = "".join(f'<a class="pl-pl" href="GamePeople.dc.html" title="Player {i + 1}, {OS[o]}: {t}">{ic(o, 18)}{dot("y") if good else HELP}</a>' for i, (o, t, good) in enumerate(
        [("macos", "finished without help", 1), ("windows", "finished without help. The game stopped once", 1), ("macos", "needed help once", 0), ("windows", "finished without help. The game stopped once", 1), ("handheld", "finished without help", 1)]))
    live = f'<div class="pl-c pl-lv" role="group" aria-label="How the five players did"><span class="row g4">{who}</span><a href="GamePeople.dc.html" title="Five invited people, all new to the game"><b>4 of 5</b>finished without help</a></div>'
    d = deck(go("Build 0.4", "Game", "hammer", "About 6 minutes on this Mac. Nothing is sent: you play it first", 120), voice("L", "The boat is mended. Only Windows players can prove it."), say())
    tools = ib("list", "Everything 7 reports say, in GlitchTip", size=24, href="SetTools.dc.html") + ib("book", "Credits: 212 things, 164 made here, 41 from libraries, 7 generated", size=24, href="AssetLibrary.dc.html") + ib("clock", "Builds 0.1, 0.2 and 0.3", size=24)
    for k, v in CALM.items():
        kw.setdefault(k, v)
    return screen("release", pic_ + ring + shelf + ties + notes + live, d, tools, **kw)


SCREENS = [
    S("PlanReadiness", "How far is my game?", readiness(), "plan"),
    S("PlanPlace", "Point at a place: what is left here?", place_(), "plan"),
    S("PlanSlice", "One place, ticked off beside the one you accepted", slice_(), "plan"),
    S("PlanBrief", "The brief: one page, every line can be asked about", brief(), "plan"),
    S("PlanRelease", "Out to players, and what came back", release(), "plan"),
]
