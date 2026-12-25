"""Setting up: a game starts by saying it; then what the team can see and do, what the game stands on, and where ready-made things come from.
The three studio pages open as a page beside the six places, like a file does, so that pointing, the deck and "Say something" work here as everywhere.
  NewGame       his sentence, and three games it could become: one verb each, drawn on the picture
  SetTools      the engines behind the stages. In colour: connected. In pencil: missing. And what only he can do
  SetEngine     the game itself, with every ready-made part named where you see it. The one with news is pointed at
  SetLibraries  what is in the game from free libraries, what is open to the team, and the doors that need his key
Every version, size and licence is one click down: on the card of a thing, and in the list behind the list icon."""
import kit
from kit import *
from s_assets import _mark as flame_hud
from s_design import DUSK, stroke
from s_loop import bell as bell_
from s_loop import FOOT, H, NEW, SW, SX, W, close, deck, defs, face, game_pic, join, keeper_defs, main_btn, say, three, voice

USES = ["s_work", "s_assets", "s_loop"]

EXTRA_CSS = """
.su-pg{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;padding:12px 20px 0;--am:oklch(from var(--wn) .76 .15 72)}
.su-pg h2{font-size:15px;line-height:20px;font-weight:600;height:20px;margin-bottom:8px}
.su-tl.no .su-se>span:first-child{min-width:102px}
.su-row{display:grid;gap:16px}.su-row+.su-hs{margin-top:20px}.su-hs{display:grid;gap:16px}
.su-tl{position:relative;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:var(--is);box-shadow:0 0 0 1px var(--ce);color:var(--fg);min-width:0;text-align:left}
a.su-tl:hover,button.su-tl:hover,div.su-tl:hover{color:var(--fg);box-shadow:0 0 0 2px var(--ac)}
.su-tl>.p{position:relative;display:block;overflow:hidden;flex:none}.su-tl>.c{display:flex;flex-direction:column;gap:5px;padding:9px 12px 0;min-width:0}
.su-tl .n{display:flex;align-items:baseline;gap:7px;font-size:15px;line-height:20px;font-weight:600;white-space:nowrap}.su-tl .n .m{font-size:12px;font-weight:400}.su-tl .n .lp-dot{align-self:center;margin-left:1.400px}
.su-tl .big{position:absolute;inset:0;border-radius:10px}.su-tl .n .en{position:relative;display:inline-flex;align-items:center;gap:4px;align-self:center;height:20px;padding:0 6px;border-radius:5px;box-shadow:inset 0 0 0 1px var(--ce);font-size:12px;line-height:16px;font-weight:400;color:var(--f2)}
.su-tl .n .en:hover{color:var(--fg);box-shadow:inset 0 0 0 1px var(--ac)}
.su-hud{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:8px}.su-sg{width:56px;height:56px;border-radius:50%;background:color-mix(in srgb,var(--g-deep) 46%,black);color:white;display:flex;align-items:center;justify-content:center}
.su-tl.su-s>.c{padding:7px 10px 0}.su-tl.su-s .n{font-size:13px;line-height:18px;gap:6px}
.su-tl.no{box-shadow:0 0 0 1.500px var(--am)}.su-tl.no:hover{box-shadow:0 0 0 2px var(--ac)}
.su-se{display:flex;gap:16px;font-size:13px;line-height:18px;white-space:nowrap}.su-se>span{display:inline-flex;align-items:center;gap:5px}.su-se .off{color:var(--f2)}.su-se .off svg{opacity:.75}
.su-in{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.su-gd{background:linear-gradient(color-mix(in srgb,var(--g-sand) 70%,var(--g-rock)),color-mix(in srgb,var(--g-fog) 45%,var(--g-rock)))}
.su-sea .wvx path{stroke:white}.su-sea .wvx{opacity:.92}.su-sea{background:linear-gradient(color-mix(in srgb,var(--g-deep) 70%,black),color-mix(in srgb,var(--g-deep) 45%,black));color:white}
.su-ic{position:absolute;right:8px;top:8px;width:24px;height:24px;border-radius:50%;background:var(--is);color:var(--fg);display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.su-fc{position:absolute;right:10px;bottom:10px}
.su-ask{display:flex;align-items:center;gap:10px;height:44px;padding:0 6px 0 10px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);font-size:15px;font-weight:600;background:var(--is)}.su-ask .av{width:24px;height:24px;border-radius:5px;font-size:11px}
.su-d{position:relative;display:block;border-radius:10px;overflow:hidden;background:var(--is);color:var(--fg);box-shadow:0 0 0 1px var(--ce);text-align:left}.su-d:hover{box-shadow:0 0 0 2px var(--ac)}.su-d.on{box-shadow:0 0 0 3px var(--ac)}
.su-d .c{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:0 10px 0 14px;height:72px}
.su-ok{position:absolute;right:12px;top:12px;width:28px;height:28px;border-radius:50%;background:var(--ac);color:white;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px white}
.su-lb{position:absolute;display:flex;align-items:center;gap:7px;height:30px;padding:0 11px 0 9px;border-radius:7px;background:var(--is);color:var(--fg);box-shadow:0 1px 5px rgba(0,0,0,.25);font-size:13px;font-weight:600;white-space:nowrap}.su-lb .m{font-weight:400;font-size:12px}
.su-lb:hover{box-shadow:0 0 0 2px var(--ac),0 1px 5px rgba(0,0,0,.25);color:var(--fg)}
.su-dv{width:1px;height:16px;background:var(--ce)}
.su-no{width:15px;height:15px;border-radius:50%;border:1.500px dashed var(--f3);display:inline-flex;align-items:center;justify-content:center;color:var(--f2);flex:none}
.su-key{display:flex;align-items:center;height:32px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);padding:0 2px 0 10px;color:var(--f3);background:var(--is);width:230px;flex:none;gap:7px}
"""
kit.P.setdefault("grab", "M5.600 9V3.900a1 1 0 0 1 2 0V7M7.600 7V2.900a1 1 0 0 1 2 0V7M9.600 7V3.700a1 1 0 0 1 2 0V9.500c0 2.800-1.500 4.500-3.900 4.500-1.900 0-2.900-.900-3.800-2.500L2.300 8.900c-.500-1 .800-1.800 1.500-.900L5.600 10")
kit.P.setdefault("ear", "M4.600 6.300a3.700 3.700 0 0 1 7.400 0c0 2.900-2.500 3-2.800 5.200-.200 1.700-1.100 2.700-2.300 2.700a2.200 2.200 0 0 1-2.200-2.200M6.700 6.500a1.700 1.700 0 0 1 3.300 0c0 1.200-1.100 1.300-1.200 2.400")
kit.P.setdefault("tide", "M1.500 6q2.200-2.200 4.300 0t4.300 0 4.300 0M1.500 10.500q2.200-2.200 4.300 0t4.300 0 4.300 0")


# ---------------------------------------------------------------- the shell of the studio pages
VIEWS = [("Engines", "SetTools"), ("Built on", "SetEngine"), ("Libraries", "SetLibraries")]


def studio(on, body, deck_, tools="", **kw):
    """A page of the studio: opened beside the six places, closed like a file."""
    use(LANTERN)
    t = tabs("Studio", files=[("Studio", False)])
    t = t.replace(ic("code", 14) + "Studio", ic("gear", 14) + "Studio", 1)
    row = "".join(f'<a href="{f}.dc.html" class="sct{" on" if n == on else ""}" role="tab" aria-selected="{"true" if n == on else "false"}">{n}</a>' for n, f in VIEWS)
    sec = f'<div class="scts"><div class="sctl" role="tablist" aria-label="Views of the studio">{row}</div><span class="grow"></span><div class="row g6 sctt">{tools}</div></div>'
    kw.setdefault("places", place("Lead", "run", on=True) + place("#33 Bell post", "need", href="ArtTask.dc.html") + place("#34 Ring 10 s before the bar floods", "run", href="Landing.dc.html"))
    return app(t + sec + body + deck_, right_on=None, crumbs=["lantern-tide", "Studio", on], **kw)


def heads(cols, *items):
    """Titles over a row of tiles: (words, tip, how many columns it spans)."""
    return f'<div class="su-hs" style="grid-template-columns:{cols}">' + "".join(f'<h2 style="grid-column:span {n}"{f" title={chr(34)}{t}{chr(34)}" if t else ""}>{w}</h2>' for w, t, n in items) + "</div>"


NO = f'<i class="su-no">{ic("minus", 10)}</i>'


def sense(icon, word, ok=True, tip=""):
    """What the team can do with it: an eye or a hand, and one word. Not yet: grey, with the dashed mark of what did not happen."""
    return f'<span class="{"" if ok else "off"}" title="{tip or word}">{ic(icon, 16)}{word}{"" if ok else NO}</span>'


def shot(key, w, h, cx, cy, k, bell=False, inner="", alt="", style=""):
    """A detail of a picture, k pixels for each of its own, with (cx, cy) in the middle as far as the edges allow. bell: the new post stands on The Narrows."""
    x, y = min(0, max(w - 1200 * k, w / 2 - cx * k)), min(0, max(h - 675 * k, h / 2 - cy * k))
    post = bell_(47 * k, FOOT[0] * k + x, FOOT[1] * k + y, NEW) if bell else ""
    return (f'<span style="position:relative;display:block;flex:none;overflow:hidden;width:{w}px;height:{h}px;{style}">'
            + pic(key, alt, style=f"position:absolute;max-width:none;left:{x:.1f}px;top:{y:.1f}px;width:{1200 * k:.1f}px;height:{675 * k:.1f}px") + post + inner + "</span>")


def tile(h, picture, name, by="", line="", href=None, tip="", cls="", mark="", height=None):
    b = f'<span class="m">{by}</span>' if by else ""
    inner = f'<span class="p" style="height:{h}px">{picture}</span><span class="c"><span class="n">{name}{mark}{b}</span>{line}</span>'
    st = f' style="height:{height}px"' if height else ""
    return f'<a class="su-tl {cls}" href="{href}.dc.html" title="{tip}"{st}>{inner}</a>' if href else f'<button class="su-tl {cls}" title="{tip}"{st}>{inner}</button>'


def painted(w, h, cx, cy, k):
    """What he painted in Krita over the game's picture of Gull Steps (DesignPaint), k pixels for each of the picture's own."""
    x, y = w / 2 - cx * k, h / 2 - cy * k
    warm, gold = "var(--g-light)", "color-mix(in srgb,var(--g-flame) 52%,var(--g-light))"
    work = "".join(stroke(q, t, c, n, o) for q, t, c, n, o in (
        (((602, 398), (634, 409), (668, 402)), 22, gold, 5, .5), (((578, 350), (612, 372), (664, 374), (728, 352)), 27, gold, 6, .75), (((586, 321), (630, 338), (690, 339), (752, 317)), 25, warm, 7, .95),
        (((704, 300), (726, 304), (748, 301)), 13, warm, 11, .8), (((612, 470), (655, 476), (704, 467)), 9, gold, 8, .55), (((640, 489), (668, 492), (692, 487)), 7, warm, 9, .5)))
    return (pic("gullfar", "Gull Steps at dusk, with your brush strokes on the third step", style=f"position:absolute;max-width:none;left:{x:.0f}px;top:{y:.0f}px;width:{1200 * k:.0f}px;height:{675 * k:.0f}px") + DUSK
            + f'<svg style="position:absolute;inset:0" width="{w}" height="{h}" viewBox="{-x / k:.1f} {-y / k:.1f} {w / k:.1f} {h / k:.1f}" aria-hidden="true">{work}</svg>')


def boat(w, h):
    """The rowing boat, cut out of the game."""
    pts = [(311.2, 578), (314.8, 573), (329.5, 566.3), (344.4, 561.5), (374, 554.8), (404, 551.4), (422, 551.1), (441, 551.8), (456, 553.7), (471, 557.4), (483, 561.8), (494, 569), (495.2, 590), (494.6, 597), (463.6, 607.6), (429.3, 616), (401, 619.2),
           (383, 619.6), (365, 618.7), (333.7, 612.8), (314.6, 605.6)]
    k = w * .74 / 184
    x, y = w / 2 - 403 * k, h / 2 - 585 * k
    clip = ",".join(f"{a / 12:.2f}% {b / 6.75:.2f}%" for a, b in pts)
    sh = f'<span style="position:absolute;left:{w * .15:.0f}px;top:{h / 2 + 18 * k:.0f}px;width:{w * .7:.0f}px;height:{16 * k:.0f}px;border-radius:50%;background:rgba(0,0,0,.45);filter:blur(5px)"></span>'
    return sh + pic("home", "", style=f"position:absolute;max-width:none;left:{x:.1f}px;top:{y:.1f}px;width:{1200 * k:.1f}px;height:{675 * k:.1f}px;clip-path:polygon({clip})")


def walker(w, h, n=3, k=1.3, step=58, dx=0):
    """The Keeper walking: where he was, fainter, and where he is."""
    out = ""
    for i in range(n):
        x = w / 2 + (i - (n - 1) / 2) * step + dx
        out += f'<g transform="translate({x:.0f} {h * .84:.0f}) scale({k})" opacity="{(.22, .45, 1)[i + 3 - n]}"><use href="#lpk"></use></g>'
    return f'<svg style="position:absolute;inset:0" width="{w}" height="{h}" aria-hidden="true">{out}</svg>'


def engine_tile(h, picture, name, engines_, line, href, tip, wants=False):
    """A thing the team makes: its picture and name, a mark for each engine behind it, and what the team can do. The tile opens the stage; a mark takes the controls."""
    marks_ = "".join(f'<a class="en" href="{to}.dc.html" title="{t}">{n}</a>' for n, to, t in engines_)
    dot = '<i class="lp-dot" role="img" aria-label="Waits for you"></i>' if wants else ""
    return (f'<div class="su-tl{" no" if wants else ""}"><span class="p" style="height:{h}px">{picture}</span><a class="big" href="{href}.dc.html" title="{tip}" aria-label="{name}: {tip}"></a>'
            f'<span class="c"><span class="n">{name}{dot}<span class="row" style="gap:6px;margin-left:2px">{marks_}</span></span>{line}</span></div>')


MORE = lambda: ib("list", "Everything installed: versions, sizes and licences", size=24) + ib("restart", "Look for what is on this Mac", size=24)


# ---------------------------------------------------------------- 1 NewGame
def newgame(**kw):
    # Which of these three is my game?
    use(LANTERN)
    pw, ph, k = 412, 610, .905

    def way(key, cx, path, tip_):
        """One game: its picture, and what you do in it drawn on the picture as one line."""
        ox, oy = cx - pw / 2 / k, 0
        (x1, y1), (x0, y0) = tip_, (tip_[0] - path[1][0], tip_[1] - path[1][1])
        import math
        a = math.degrees(math.atan2(y1 - y0, x1 - x0))
        line = (f'<svg style="position:absolute;inset:0" width="{pw}" height="{ph}" viewBox="{ox:.1f} {oy} {pw / k:.1f} {ph / k:.1f}" aria-hidden="true"><path d="{path[0]}" fill="none" stroke="white" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"></path>'
                f'<path d="{path[0]}" fill="none" stroke="var(--ac)" stroke-width="3.500" stroke-linecap="round" stroke-dasharray="1 9"></path>'
                f'<path transform="translate({x1} {y1}) rotate({a:.0f})" d="M-4 -10L16 0L-4 10Z" fill="var(--ac)" stroke="white" stroke-width="2.500" stroke-linejoin="round"></path></svg>')
        return shot(key, pw, ph, cx, 337, k, style="", inner=line)
    games = [
        ("Cross", "before the water comes back", "the tide", "narrows", 640, ("M552 404C600 388 650 362 700 352C752 344 792 312 806 262", (2, -12)), (808, 252), True),
        ("Climb", "to the light at the top", "the climb", "gull", 648, ("M484 398Q522 340 566 384Q590 296 654 312Q694 236 748 268Q784 206 818 232", (10, 10)), (822, 236), False),
        ("Row", "from shore to shore", "the boat", "home", 518, ("M506 596C578 640 672 634 722 574", (8, -10)), (726, 566), False)]
    cards = ""
    for name, rest, make, key, cx, path, tip_, on in games:
        ok = f'<span class="su-ok">{ic("check", 16)}</span>' if on else ""
        cards += (f'<button class="su-d{" on" if on else ""}" aria-pressed="{"true" if on else "false"}" aria-label="{name} {rest}">{way(key, cx, path, tip_)}{ok}<span class="c"><span class="col" style="gap:3px">'
                  f'<span style="font-size:15px;line-height:20px"><b class="b">{name}</b> {rest}</span><span class="row g6 m" style="font-size:12px;line-height:16px" title="Walking, the camera, sky, water, sound and menus come ready-made. This has to be made">{ic("hammer", 14)}New to make: {make}</span></span></span></button>')
    ask = (f'<div class="su-ask" role="textbox" aria-label="Your game in one sentence">{av("You")}<span class="grow">A quiet 3D walk between islands at dusk. No fighting.</span>{ib("restart", "Three other games from the same words")}{ib("mic", "Hold to talk")}</div>')
    body = (f'<div class="su-pg" style="padding-top:14px"><h2 class="sr">A new game</h2>{ask}<div style="display:grid;grid-template-columns:repeat(3,412px);gap:18px;margin-top:16px">{cards}</div></div>')
    d = deck(main_btn("Start", "play", "EmptyGame.dc.html", key="↵"),
             voice("L", "I would cross: water makes a quiet walk tense. You walk it today, in grey blocks.",
                   tail=ib("gear", "Called Lantern Tide for now, in ~/dev/lantern-tide, made with Godot 4.8. Change any of it")), say("Or describe another", 300))
    return app(body + d, project=False, right_on=None, factory="", res="", host=None, **kw)


# ---------------------------------------------------------------- 2 SetTools
def engines(**kw):
    # What can my team see and do, and what is missing?
    w, h = 306, 274
    ear = f'<span title="Claude cannot hear. It reads a sound as a picture. You listen">{ic("ear", 16)}You hear{av("You", True)}</span>'
    paint = f'<span title="In Krita, over a picture of the game">{ic("brush", 16)}You paint{av("You", True)}</span>'
    se = lambda *x: f'<span class="su-se">{"".join(x)}</span>'
    game_ = shot("narrows", w, h, 600, 400, .8, bell=True, style="", alt="The Narrows, running")
    hud_ = f'<span class="su-hud">{flame_hud(56)}<span class="su-sg" role="img" aria-label="The bell sign">{ic("bell", 28)}</span></span>'
    big = [
        engine_tile(h, game_ + f'<span class="su-fc">{face("LV")}</span>', "The game", [("Godot", "WorldEditor", "Take the controls: Godot 4.8 .NET. MIT")],
                    se(sense("eye", "Sees it", tip="Looks at the running game, from anywhere"), sense("pad", "Plays it", tip="Presses the buttons, out of your sight")), "Game", "Play it. The Level designer is working in it"),
        engine_tile(h, close(w, h, NEW, ppm=150, at=(.32, 1.5)) + f'<span class="su-fc">{face("AR")}</span>', "Models", [("Blender", "GameHands", "Take the controls: Blender 5.3. GPL-3")],
                    se(sense("eye", "Sees them", tip="Takes a picture of its work and looks at it"), sense("grab", "Shapes them")), "GameWatch", "Watch the 3D artist at the bell"),
        engine_tile(h, painted(w, h, 660, 330, .6) + hud_ + f'<span class="su-fc">{face("D")}</span>', "2D", [("Pixelorama", "Asset2D", "Take the controls: Pixelorama 1.2, for pixels. MIT"), ("SVG-Edit", "DesignHud", "SVG-Edit, for shapes and signs. MIT"),
                    ("Krita", "DesignPaint", "Take the controls: Krita 6.0, for painting. GPL-3")],
                    se(sense("eye", "Sees it", tip="Looks at your painting and builds toward it"), sense("grab", "Draws icons")) + se(paint, sense("brush", "Team paints", False, "Not yet: the team cannot work Krita")), "DesignHud", "The Designer draws the icons. You paint", wants=True),
        engine_tile(h, f'<span class="su-in su-sea">{wave(238, 96, 1)}</span><span class="su-fc">{face("SO")}</span>', "Sound", [("AudioMass", "SoundClip", "Take the controls: AudioMass, for cutting. MIT"), ("Signal", "SoundNotes", "Take the controls: Signal 0.5, for music as notes. MIT")],
                    se(sense("eye", "Sees it", tip="Reads a sound as this picture, and its loudness"), sense("grab", "Cuts it")) + se(ear), "SoundBell", "Hear the bell, three ways")]
    sh, sw = 178, 148

    def small(name, picture, tip, cls="", mark="", atlas=False):
        a = f'<span class="su-ic" title="The fine ones are made on atlas">{ic("server", 14)}</span>' if atlas else ""
        return tile(sh, picture + a, name, tip=tip, cls="su-s " + cls, mark=mark, href="AssetGenerate")
    wv = lambda seed, off=False: f'<span class="su-in" style="background:var(--el);color:var(--f2)">{wave(116, 56, seed)}</span>'
    makes = [
        small("Pictures", shot("gull", sw, sh, 690, 250, .5, style="", alt=""), "FLUX.2 klein, on this Mac. 5 GB of memory"),
        small("Models", f'<span class="su-in su-gd"></span>{boat(sw, sh)}', "From a picture. TripoSR on this Mac, TripoSG and TRELLIS.2 on atlas", atlas=True),
        small("Movement", f'<span class="su-in su-gd"></span>{walker(sw, sh, k=1, step=36, dx=-5)}', "From a video of you. MediaPipe, on this Mac"),
        small("Voices", wv(9), "Kokoro, on this Mac. Until real voices are recorded"),
        small("Music", wv(5), "ACE-Step 1.5, on this Mac. The game and Blender pause while it runs"),
        small("Effects", wv(3), "MOSS-SoundEffect 2, on this Mac")]
    only = lambda icon, words, to, tip: (f'<a class="su-tl su-s" href="{to}.dc.html" title="{tip}"><span class="p" style="height:{sh}px;background:var(--tb);color:var(--lk)"><span class="su-in">{ic(icon, 44)}</span></span><span class="c"><span class="n">{words}</span></span></a>')
    r1 = "repeat(4,306px)"
    r2 = "repeat(6,minmax(0,1fr)) 145px 145px"
    body = ('<div class="su-pg">' + keeper_defs() + heads(r1, ("Your team works with these", "", 4)) + f'<div class="su-row" style="grid-template-columns:{r1};grid-auto-rows:362px">{"".join(big)}</div>'
            + '<div style="display:grid;grid-template-columns:950px 306px;gap:16px;margin-top:24px">'
            + f'<section><h2>And makes these when you ask</h2><div style="display:grid;grid-template-columns:repeat(6,1fr);gap:12px;grid-auto-rows:214px">{"".join(makes)}</div></section>'
            + f'<section><h2>Only you can</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;grid-auto-rows:214px">{only("ear", "Hear it", "SoundBell", "Claude reads a sound as a picture. How it sounds is yours to say")}{only("pad", "Feel it", "GameFeel", "Claude can play, but not tell if it feels right")}</div></section></div></div>')
    d = deck(btn("Let the Team Paint", "p", icon="link", key="↵").replace("<button ", '<button title="Connects your team to Krita" ', 1), voice("L", "Only you paint by hand now. Connecting Krita takes about 2 min."), say("Ask what they can do", 440))
    return studio("Engines", defs() + body, d, MORE(), **kw)


# ---------------------------------------------------------------- 3 SetEngine
def built_on(**kw):
    # What does my game stand on, and is anything new?
    def lb(x, y, icon, name, by, tip, right=False, extra=""):
        side = f"right:{x}px" if right else f"left:{x}px"
        return f'<button class="su-lb" style="{side};top:{y}px" title="{tip}">{ic(icon, 15)}{name}<span class="m">{by}</span>{extra}</button>'
    x0, y0, x1, y1 = 640, 356, 936, 622
    c = 30
    frame_ = "".join(f'<path d="{p}"></path>' for p in (f"M{x0} {y0 + c}V{y0}H{x0 + c}", f"M{x1 - c} {y0}H{x1}V{y0 + c}", f"M{x1} {y1 - c}V{y1}H{x1 - c}", f"M{x0 + c} {y1}H{x0}V{y1 - c}"))
    draw = (f'<svg class="lp-a" style="left:0;top:0;pointer-events:none" width="{W}" height="{H}" aria-hidden="true"><g fill="none" stroke="white" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">{frame_}</g>'
            f'<g fill="none" stroke="var(--ac)" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round">{frame_}</g></svg>')
    names = (lb(700, 92, "sun", "Sky", "Sky3D", "Sky3D 2.1. The sun, the colours of dusk, the fog")
             + lb(156, 15, "list", "Menus", "Game Template", "Maaack Game Template 1.8. Title, options, loading")
             + lb(962, 520, "pad", "Controls", "G.U.I.D.E", "G.U.I.D.E 0.15. Keyboard and gamepad. It does not name Godot 4.8: tried in a copy on 2 December, passed")
             + lb(830, 652, "tide", "Water", "Bounded Buoyancy", "Bounded Buoyancy 2.8. What things float in. Tried in a copy on 2 December, passed")
             + lb(456, 526, "speaker", "Sound", "Sound Manager", "Sound Manager. Plays the bell, the music and the sea. Tried in a copy on 2 December, passed")
             + lb(560, 652, "chat", "Words", "Dialogue Manager", "Dialogue Manager 4.3. The hint, and all that is said"))
    test = (f'<div class="su-lb" style="left:20px;bottom:16px;gap:9px;padding:0 10px"><span class="m">Only for testing</span>'
            f'<span class="row" title="LimboConsole: commands while the game runs">{ic("term", 15)}</span><span class="row" title="Debug Draw 3D: routes and tide lines">{ic("target", 15)}</span>'
            f'<span class="row g6" title="gdUnit4 6.2.3. Its version for Godot 4.8 is not out yet, so 2 tests did not run">{ic("bug", 15)}2 did not run<i class="su-no">{ic("minus", 10)}</i></span></div>')
    plate = f'<a class="lp-pl lp-at" href="SetTools.dc.html" title="Godot 4.8 .NET, C#. MIT. What your team can do with it">{ic("cube", 16)}Godot 4.8</a>'
    top, cw = 226, SW + 24
    tw = 140
    spot = lambda key, cx, cy, k, n: f'<span class="col g4" style="font-size:12px;line-height:16px">{shot(key, tw, 74, cx, cy, k, alt="", bell=key == "narrows")}{n}</span>'
    places_ = f'<div style="display:grid;grid-template-columns:repeat(3,{tw}px);gap:10px">{spot("home", 560, 330, .19, "Home Rock")}{spot("narrows", 600, 330, .19, "The Narrows")}{spot("gull", 640, 330, .19, "Gull Steps")}</div>'
    links = ib("code", "Pinned at a81c37f in ggg.lock") + ib("doc", "MIT licence, recorded") + ib("clock", "What changed in 0.12") + '<span class="su-dv" style="margin:0 4px"></span>' + ib("x", "Close (esc)")
    card = (f'<section class="lp-cd" style="left:{SX - 12}px;top:{top}px;width:{cw}px" aria-label="Camera"><div class="hdr"><b>Camera</b><i class="lp-dot" role="img" aria-label="Something new"></i><span class="m s nw">Phantom Camera 0.12 is out</span><span class="grow"></span><span class="row" style="gap:0;margin-right:-6px">{links}</span></div>'
            f'<div class="lp-rd">{av("L")}<p class="grow">I play these three in a copy, then show you both.</p></div>{places_}'
            + f'<div class="row" style="gap:8px">{btn("Try It in a Copy", "p", icon="layers", key="↵")}<div class="lp-say grow">Say what you think<span class="grow"></span>{ib("mic", "Hold to talk")}</div></div>'
            + three(("check", "Stay on 0.11", "Nothing changes. I ask again at the next version"), ("brush", "Follow me closer", "A change to the game, with the camera you have"), ("ask", "What does it do?", "Ask the Lead. Nothing is changed")) + "</section>")
    st = f'<div class="lp-st">{game_pic(W, 0, NEW)}{draw}{names}{test}{plate}{join(SX + SW + 12, 374, x0, 374)}</div>'
    d = deck(main_btn("Play", "play", "Game.dc.html", kind="sc"), voice("L", "The tide, the lantern and the Keeper are our own."), say("Ask about anything"))
    return studio("Built on", f'<div class="lp-b">{defs()}{st}{card}</div>', d, MORE(), **kw)


# ---------------------------------------------------------------- 4 SetLibraries
def libraries(**kw):
    # What did we take, and which door is still closed?
    w, h = 241, 400
    lic = lambda t: f'<span class="m" style="font-size:12px;line-height:16px">{t}</span>'
    big = [
        tile(h, shot("gull", w, h, 632, 262, 1.6, style="", alt="A pine tree on Gull Steps"), "Trees", "Kenney", href="AssetLibrary", tip="Kenney Nature Kit. CC0. Added on 2 December"),
        tile(h, shot("narrows", w, h, 330, 150, 1.35, style="", alt="The sky at dusk"), "Dusk sky", "Poly Haven", href="WorldLight", tip="One sky, 6.1 MB. CC0. Added on 2 December"),
        tile(h, shot("narrows", w, h, 640, 420, 1.4, style="", alt="Wet sand"), "Sand", "ambientCG", href="AssetLibrary", tip="Wet and dry sand. CC0. Added on 2 December"),
        tile(h, f'<span class="su-in su-gd"></span>{walker(w, h, k=1.9, step=54, dx=-8)}', "Steps", "Quaternius", href="AssetKeeper", tip="Universal Animation Library: idle and walk. CC0. Added on 2 December"),
        tile(h, shot("narrows", w, h, 960, 560, 1.7, inner=f'<span class="su-in su-sea" style="background:none">{wave(188, 110, 2)}</span>'), "Sea and wind", "Sonniss", href="Sound", tip="Studio recordings, royalty-free. Added on 2 December")]
    body = '<div class="su-pg">' + keeper_defs() + heads("repeat(5,241px)", ("In your game", "", 5)) + f'<div class="su-row" style="grid-template-columns:repeat(5,241px);grid-auto-rows:444px;gap:16.750px">{"".join(big)}</div>'
    sh = 100
    lb = lambda icon, name, tip, cls="", mark="": tile(sh, f'<span class="su-in" style="background:var(--el);color:var(--f2)">{ic(icon, 44)}</span>', name, tip=tip, cls="su-s " + cls, mark=mark, height=136)
    lock = lambda t: f'<span style="display:inline-flex;align-self:center;color:var(--f2)" title="{t}">{ic("key", 14)}</span>'
    dot = '<i class="lp-dot" role="img" aria-label="Waits for you"></i>'
    rest = (lb("walk", "KayKit", "Low-poly people with movements. CC0") + lb("image", "OpenGameArt", "2D art, models, sounds. CC0, CC-BY or GPL, each its own") + lb("bone", "Rokoko", "Movement recorded from people. Royalty-free"))
    shut = (lb("waveform", "Freesound", "Recorded sounds. CC0, CC-BY or CC-BY-NC, each its own. Short previews now, whole recordings with a free key", "no", dot)
            + lb("cube", "Poly Pizza", "Single models by many people. CC0 or CC-BY. Needs a free key") + lb("walk", "Mixamo", "Movements fitted to a model. Royalty-free. Sign in with an Adobe account"))
    body += (f'<div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:24px"><section class="grow"><h2>Open to your team</h2><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">{rest}</div></section>'
             f'<section class="grow"><h2>Needs your key</h2><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">{shut}</div></section></div></div>')
    d = deck(btn("Get the Key", "p", icon="key", key="↵"), voice("L", "The harbour bell is only a preview. A free key gets it whole.").replace("flex:1", "flex:none"), f'<div class="su-key" role="textbox" aria-label="The key">Paste it here</div>', '<span class="grow"></span>', say("Say something", 340))
    return studio("Libraries", body, d, ib("book", "The credits, made from what you took", size=24) + MORE(), **kw)


SCREENS = [
    S("NewGame", "A new game: say it, then choose one of three", newgame(), "setup"),
    S("SetTools", "What your team can see and do, and what is missing", engines(), "setup"),
    S("SetEngine", "What the game is built on, named where you see it", built_on(), "setup"),
    S("SetLibraries", "Free libraries: what is in your game, and what needs your key", libraries(), "setup"),
]
