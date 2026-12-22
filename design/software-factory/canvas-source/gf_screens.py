"""All screens of the reworked Game factory designs. Run: python3 gf_screens.py"""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gf_base import *

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "project")


def say(t): return f"<p>{t}</p>"
def hd(t): return f'<p class="hd">{t}</p>'
def res(img, t): return f'<div class="res"><img src="{IMG[img]}" alt=""><span>{t}</span></div>'
def me(t): return f'<p class="me">{t}</p>'
def li(icon, t): return f'<div class="row s" style="align-items:flex-start;gap:6px">{ic(icon, 14, "margin-top:1px;color:var(--f2)")}<span>{t}</span></div>'
def lk(t, href=None): return f'<a class="lk" href="{href}">{t}</a>' if href else f'<button class="lk">{t}</button>'


def game(img, alt, inner=""):
    return f'<div class="stage"><img class="fill" src="{IMG[img]}" alt="{alt}">{inner}</div>'


def pill(t, pos, icon=None, tag="span"):
    i = ic(icon, 14) if icon else ""
    return f'<{tag} class="pill" style="{pos}">{i}{t}</{tag}>'


PLAY = pill("Play it yourself", "left:12px;bottom:12px", "pad", "button")
NOLINE = "No versions yet. Each piece that passes its checks lands here as a version you can play or go back to."


# ---------------------------------------------------------------- main screen
def main(theme="light", sm=False, overlay=""):
    tb = toolbar("Running", "Gull Steps, waiting for your answer")
    st = game("gull", "The game running: stone steps rise from the sea to a lighthouse at dusk", PLAY)
    b = bar("Keep Gull Steps as the third island?",
            "<b>Claude suggests keeping it.</b> Played start to finish 12 times; every run reached the lighthouse. "
            "The climb takes 4 minutes, not the planned 3.",
            [("film", "Watch the fastest run", "#"), ("check", "12 of 12 runs finished"), ("gauge", "Smooth on this Mac")],
            [("Ask for changes", "sc", "Reject.dc.html"), ("Keep it", "p", "Playtest.dc.html")], count="1 of 1")
    ln = line([vt("home", "Home Rock", href="Undo.dc.html", alt="Version 11"), vt("homen", "Night falls", href="Undo.dc.html", alt="Version 12"),
               vt("narrows", "The Narrows", href="Undo.dc.html", alt="Version 13")],
              [wt("Gull Steps", "Played 12 times. Waiting for you", "you"),
               wt("Old Chapel", "Building the bell tower"),
               wt("Tide sounds", "Being played, 6 of 9 checks"),
               wt("Lantern oil", "Starts when you answer", icon="clock")],
              "3 builders, each on its own part",
              "<span><b>13 versions</b> in the game</span><span>3 pieces being made</span>")
    cl = claude(
        say("Gull Steps is ready for you. I held it back until it passed every check we wrote in the plan.")
        + hd("Proof")
        + res("gull", "Played start to finish 12 times. Fastest run: 3 min 40 s. " + lk("Watch it"))
        + li("check", "The lantern goes out in water on every step.")
        + li("check", "No step can be skipped by jumping.")
        + hd("Not checked")
        + li("warn", "How it feels with a controller. Only you can judge whether the climb is fun.")
        + hd("Meanwhile")
        + say("Old Chapel and the tide sounds carry on. Nothing else waits on this answer."))
    return app(4, gmain("game", tb, st, b, ln), cl, theme=theme, sm=sm, overlay=overlay)


B_CSS = """
.board{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,1fr);gap:12px;padding:4px 12px 12px;overflow:hidden}
.colh{display:flex;align-items:center;gap:6px;font-weight:600;height:28px}
.card{border-radius:8px;background:var(--el);overflow:hidden;margin-bottom:8px;display:flex;flex-direction:column}
.card img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block}
.cx{padding:8px 10px 10px;display:flex;flex-direction:column;gap:2px;font-size:12px;line-height:17px}
.cx b{font-size:13px;font-weight:600}
.card.you{background:var(--is);outline:1px solid var(--ac);outline-offset:-1px}
"""


def main_b():
    def card(title, text, img=None, cls="", extra=""):
        im = f'<img src="{IMG[img]}" alt="">' if img else ""
        return f'<div class="card {cls}">{im}<div class="cx"><b>{title}</b><span class="m">{text}</span>{extra}</div></div>'

    def col(name, n, cards, dot=False):
        d = '<span class="dot"></span>' if dot else ""
        return f'<section><h2 class="colh">{d}{name}<span class="m" style="font-weight:400">{n}</span></h2>{"".join(cards)}</section>'

    yes = ('<div class="btns" style="margin-top:8px"><a class="btn p sm" href="Playtest.dc.html">Keep it</a>'
           '<a class="btn sc sm" href="Reject.dc.html">Ask for changes</a></div>')
    board = ('<div class="tabs"><span class="tab on">' + ic("flag", 14, "color:var(--lk)") + 'Work</span>'
             '<a class="tab" href="Main.dc.html">' + ic("pad", 14) + 'Game</a><a class="tab" href="Plan.dc.html">' + ic("doc", 14) + 'Plan</a></div>'
             '<div class="board">'
             + col("Building", "2", [card("Old Chapel", "Building the bell tower. No picture yet."),
                                     card("Lantern oil", "Starts when a builder is free.")])
             + col("Being played", "1", [card("Tide sounds", "6 of 9 checks passed so far.", "map")])
             + col("Needs you", "1", [card("Gull Steps", "Keep it as the third island? Played 12 times, every run reached the lighthouse.", "gull", "you", yes)], True)
             + col("In the game", "13", [card("The Narrows", "Version 13, today", "narrows"), card("Night falls", "Version 12, today", "homen"),
                                         card("Home Rock", "Version 11, yesterday", "home")])
             + "</div>")
    side = ('<aside class="isl cp" aria-label="Game and Claude">'
            + '<div class="gtb" role="toolbar" aria-label="Game"><button class="ib" aria-label="Restart the game">' + ic("restart") + '</button>'
            + '<button class="ib" aria-label="Stop the game">' + ic("stop") + '</button><span class="b" role="status">Running</span><span class="grow"></span>'
            + '<button class="ib" aria-label="Fill the window with the game">' + ic("expand") + '</button></div>'
            + '<div class="stage" style="flex:none;height:191px"><img class="fill" src="' + IMG["gull"] + '" alt="The game running, small: Gull Steps"></div>'
            + '<div class="ch" style="border-top:1px solid var(--bd)"><h2 class="b grow">Claude</h2><button class="btn gh sm">' + ic("pause", 14) + 'Pause work</button></div>'
            + '<div class="cb">' + say("Gull Steps is ready for you. Old Chapel and the tide sounds carry on.")
            + hd("Not checked") + li("warn", "How the climb feels with a controller.") + '</div>'
            + '<div class="cmp"><label for="msgb" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Message Claude</label>'
            + '<textarea id="msgb" placeholder="Say what to change"></textarea><div class="row"><span class="grow"></span>'
            + '<button class="ib" aria-label="Send">' + ic("send") + '</button></div></div></aside>')
    return app(4, board, side)


# ---------------------------------------------------------------- flow
def idea():
    def opt(title, text, pick=False):
        tg = '<span class="tag">Claude suggests this</span>' if pick else ""
        return f'<div class="opt{" pick" if pick else ""}"><b style="font-size:13px">{title}</b><span class="m">{text}</span>{tg}</div>'
    pane = ('<div class="pane"><div class="col grow" style="max-width:760px;margin:0 auto">'
            '<div class="sec"><p class="lab">Your idea</p><p class="q" style="margin:0;line-height:22px">A lighthouse keeper carries a lantern between five islands at dusk. '
            'The sandbars only dry at low tide, and water puts the lantern out.</p></div>'
            '<div class="sec"><p class="lab">Answered</p><div class="row">' + ic("check", 14, "color:var(--ok)")
            + '<span>1. Who is it for?</span><span class="m">People who like calm puzzle games</span><span class="grow"></span>' + lk("Change") + '</div></div>'
            '<div class="sec"><p class="lab">Question 2 of 3: what should make it hard?</p><div class="row" style="align-items:stretch;gap:12px">'
            + opt("The tide", "Paths appear and vanish on a timer. Easy to understand, and the cheapest to build.", True)
            + opt("Darkness", "You only see what the lantern lights. Moodier, but needs more art before it can be judged.")
            + opt("Both, gently", "A slow tide and soft darkness. Most to build and to balance.")
            + '</div></div>'
            '<div class="row m"><span style="width:14px;height:14px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2);flex:none"></span>'
            '<span>3. How long should one play-through take?</span></div>'
            '</div></div>')
    b = bar("What should make the game hard?",
            "<b>Claude suggests the tide.</b> One more question after this, then you get a one-page plan. Nothing is built until you approve it.",
            [], [("Skip, you choose", "gh"), ("Both, gently", "sc", "Plan.dc.html"), ("Darkness", "sc", "Plan.dc.html"), ("The tide", "p", "Plan.dc.html")])
    cl = claude(me("A lighthouse keeper carries a lantern between five islands at dusk. The sandbars only dry at low tide, and water puts the lantern out.")
                + say("I can build that. Three short questions first, so the plan is yours and not my guess.")
                + say("Skip any of them and I will choose, and tell you what I chose."), pause=False)
    return app(0, gmain("plan", "", pane, b, line([], [], empty=NOLINE)), cl, spent="Nothing spent yet")


def plan():
    def ms(n, t, c):
        return (f'<div class="row" style="align-items:flex-start;padding:5px 0;border-bottom:1px solid var(--bd)"><span class="m" style="width:16px">{n}</span>'
                f'<div class="col grow"><span class="b">{t}</span><span class="s m">{c}</span></div></div>')

    def rule(icon, t, c):
        return (f'<div class="row s" style="align-items:flex-start;padding:4px 0">{ic(icon, 14, "margin-top:1px;color:var(--f2)")}'
                f'<span class="b" style="width:130px;flex:none">{t}</span><span class="m">{c}</span></div>')
    left = ('<div class="col" style="flex:1;min-width:0">'
            '<div class="sec"><p class="lab">The game in one line</p><p>Carry a lantern across five islands before night falls, using sandbars that only dry at low tide.</p></div>'
            '<div class="sec"><p class="lab">The one rule</p><p>Water puts the lantern out. Everything else follows from that.</p></div>'
            '<div class="sec"><p class="lab">What is in, later, and left out</p>'
            '<table class="tbl s"><thead><tr><th scope="col" style="width:34%">In the first version</th><th scope="col" style="width:33%">Later</th><th scope="col" style="width:33%">Left out</th></tr></thead>'
            '<tbody><tr><td>Five islands</td><td>Photo mode</td><td>Combat</td></tr><tr><td>A tide that rises and falls</td><td>A sixth island</td><td>Other players</td></tr>'
            '<tr><td>Dusk turning to night</td><td>Controller rumble</td><td>Spoken dialogue</td></tr></tbody></table></div>'
            '<div class="sec"><p class="lab">The risky question, answered first</p><p>Is crossing a drying sandbar with a lantern fun, with grey boxes and nothing else? The prototype answers only this.</p></div>'
            '<div><p class="lab">Limits</p><p>Money: up to $120. This computer: up to 8 CPU cores, 16 GB of memory and 40 GB of storage, '
            'cleaned automatically. Claude stays inside them, keeps a record, and asks before going over.</p></div></div>')
    right = ('<div class="col" style="flex:1;min-width:0">'
             '<div class="sec"><p class="lab">Milestones. Each one ends with you playing it.</p>'
             + ms(1, "Prototype", "Check: you can cross one sandbar; the lantern goes out in water.")
             + ms(2, "First finished island", "Check: Home Rock looks and sounds final and runs smoothly.")
             + ms(3, "All five islands", "Check: the whole game can be played from start to end.")
             + ms(4, "Playtest", "Check: five people finish it without help.")
             + ms(5, "Release", "Check: the store's own checklist. You press the button.")
             + '</div><div><p class="lab">House rules</p>'
             + rule("check", "Claude decides alone", "Anything inside this plan that can be undone.")
             + rule("chat", "Claude asks you", "Look, feel and difficulty. Changing the plan. Going over budget. Being stuck twice.")
             + rule("lock", "Always you", "Spending money, publishing, signing, deleting, messaging players.")
             + '</div></div>')
    b = bar("Build this plan?",
            "<b>Claude suggests yes.</b> The prototype comes first and answers one question. You decide again before anything else is built.",
            [("doc", "One page, in plain words")], [("Change something", "sc"), ("Approve the plan", "p", "Prototype.dc.html")])
    cl = claude(say("Here is the plan on one page. I kept it to what a player will see.")
                + hd("What I chose for you")
                + li("check", "The camera follows behind the keeper, so wading is easy to read.")
                + li("check", "Keyboard first. Controller comes later.")
                + say("To change a line, click it or tell me."), placeholder="Say what to change in the plan", pause=False)
    return app(1, gmain("plan", "", f'<div class="pane">{left}{right}</div>', b, line([], [], empty=NOLINE)), cl, spent="Nothing spent yet")


def prototype():
    tb = toolbar("Running", "Prototype: grey boxes on purpose")
    st = game("grey", "The prototype running: a blue capsule stands on grey blocks", PLAY)
    b = bar("Is crossing the sandbar fun?",
            "<b>Play it for two minutes before you answer.</b> Claude can prove that it works, not that it is fun. "
            "It crossed 10 times; the lantern went out twice when the tide turned early.",
            [("film", "Watch one crossing", "#"), ("check", "4 of 4 checks passed")],
            [("Stop here", "gh"), ("Change it", "sc"), ("Yes, keep going", "p", "FirstLevel.dc.html")])
    ln = line([vt("grey", "Slow tide", "on", alt="Prototype, try 3")],
              [], "Waiting for your answer before building more")
    cl = claude(say("This tests the idea, not the look. Nothing here is meant to be pretty.")
                + hd("Proof") + res("grey", "Crossed 10 times. The lantern went out in water every time it should. " + lk("Watch"))
                + hd("Also tried, and set aside")
                + li("x", "A fast tide: it felt rushed.") + li("x", "Two lanterns: it was confusing.")
                + say("Both are kept, so you can play them if you want to compare.")
                + hd("Not checked") + li("warn", "Whether it is fun. That one is yours."))
    return app(2, gmain("game", tb, st, b, ln), cl, spent="Spent $4 of $120")


def first_level():
    tg = ('<span class="tg" role="group" aria-label="Look"><button class="on" aria-pressed="true">Dusk</button>'
          '<button aria-pressed="false">Night</button></span>')
    tb = toolbar("Running", "Home Rock, finished", tg)
    st = game("home", "The game running: Home Rock at dusk with a cottage, a lighthouse and a boat", PLAY)
    b = bar("Is this the game you want to make?",
            "<b>Claude suggests yes, with the dusk look.</b> Home Rock is finished the way every island will be. "
            "After this, changing the look means redoing islands.",
            [("sides", "Compare dusk and night", "#"), ("check", "9 of 9 checks passed"), ("gauge", "Smooth on this Mac")],
            [("Stop here", "gh"), ("Change it", "sc"), ("Yes, build the rest", "p", "Production.dc.html")])
    ln = line([vt("grey", "Prototype", alt="Version 3"), vt("home", "Home Rock", "on", alt="Version 8")],
              [], "The other four islands start when you say yes")
    cl = claude(say("This is the gate. Until now we were finding the game; after it, we build it.")
                + hd("Proof") + res("home", "Played start to finish 9 times at dusk. " + lk("Watch"))
                + res("homen", "The same island after dark. " + lk("Switch to it"))
                + hd("Not checked") + li("warn", "Windows and Linux.") + li("warn", "A controller.")
                + say("If it is not right, say what is off, or go back to the prototype. Stopping here is a fair answer too."))
    return app(3, gmain("game", tb, st, b, ln), cl, spent="Spent $19 of $120")


def production():
    tb = toolbar("Running", "The newest version: The Narrows")
    st = game("narrows", "The game running: the keeper in a yellow coat crosses a sandbar towards a striped lighthouse", PLAY)
    b = bar("Nothing needs you right now",
            "Three pieces are being built and played. Gull Steps is next, and will ask for you once it has passed its checks. "
            "The game above is the newest version: play it any time.",
            [], [("See Gull Steps", "sc", "Main.dc.html")], kind="none")
    ln = line([vt("home", "Home Rock", href="Undo.dc.html", alt="Version 11"), vt("homen", "Night falls", href="Undo.dc.html", alt="Version 12"),
               vt("narrows", "The Narrows", "on", alt="Version 13")],
              [wt("Gull Steps", "Being played, 10 of 12 runs", href="Main.dc.html"),
               wt("Old Chapel", "Building the bell tower"),
               wt("Tide sounds", "Building"),
               wt("Lantern oil", "Waiting for a free builder", icon="clock")],
              "3 builders, each on its own part")
    cl = claude(hd("Went into the game today")
                + res("narrows", "The Narrows, the second island. " + lk("Play it"))
                + res("homen", "Night now falls over six minutes. " + lk("Play it"))
                + hd("Who is doing what")
                + li("spin", "Builder 1: Gull Steps. Touches only that island.")
                + li("spin", "Builder 2: Old Chapel.")
                + li("spin", "Builder 3: tide sounds.")
                + li("pad", "The Playtester plays every piece before you see it.")
                + say("I will only interrupt you for a decision."))
    return app(4, gmain("game", tb, st, b, ln), cl)


def playtest():
    pins = ('<span class="pin" style="left:56%;top:46%;width:30px;height:30px;margin:-15px 0 0 -15px" title="9 players lost the lantern here">9</span>'
            '<span class="pin" style="left:37%;top:62%" title="3 players lost the lantern here">3</span>'
            '<span class="pin" style="left:46%;top:54%" title="1 player lost the lantern here">1</span>')
    tb = toolbar("Playtest map", "The Narrows, seen from above", mode="stopped")
    st = game("map", "A map of The Narrows from above, with numbers where players lost the lantern",
              pins + pill("24 people played. Numbers show where the lantern went out.", "left:12px;top:12px"))
    b = bar("Give more warning before the tide turns?",
            "<b>Claude suggests yes.</b> 9 of 24 players lost the lantern on the second half of The Narrows, all within 5 seconds of the tide turning. "
            "A bell 8 seconds earlier would warn them.",
            [("film", "Watch 3 of the 9", "#"), ("flag", "2 smaller findings", "#")],
            [("Leave it hard", "sc"), ("Add the bell", "p", "Fix.dc.html")], count="1 of 1")
    ln = line([vt("narrows", "The Narrows", alt="Version 13"), vt("gull", "Gull Steps", alt="Version 14"), vt("homen", "All five islands", "on", alt="Version 19")],
              [wt("Chapel door", "Being played, 3 of 5 checks"), wt("Tide bell", "Starts if you say yes", icon="clock")],
              "1 builder working")
    cl = claude(say("24 people from your invite list played version 19. I watched the recordings and did not coach anyone.")
                + hd("What they did")
                + li("check", "19 of 24 finished without help.")
                + li("warn", "9 lost the lantern at the same spot on The Narrows.")
                + li("warn", "3 missed the first sandbar and waited a full tide.")
                + hd("Not tested")
                + li("warn", "Players who have never used a keyboard to move.")
                + say("You sent the invitations. I never message players myself."))
    return app(5, gmain("game", tb, st, b, ln), cl, spent="Spent $71 of $120")


def fix():
    tb = toolbar("Replay", "The same walk, before and after", mode="stopped")
    st = ('<div class="stage" style="display:flex;gap:2px">'
          '<div style="position:relative;flex:1"><img class="fill" src="' + IMG["lit"] + '" alt="Before: the keeper wades chest-deep and the lantern is still lit">'
          + pill("Before, version 21", "left:12px;top:12px")
          + '<span class="pin" style="left:calc(48% + 28px);top:calc(52% - 22px)" title="Your comment">1</span></div>'
          '<div style="position:relative;flex:1"><img class="fill" src="' + IMG["out"] + '" alt="After: the same walk, and the lantern is out">'
          + pill("After, not in the game yet", "left:12px;top:12px") + '</div></div>')
    b = bar("Is the lantern fixed?",
            "<b>Claude suggests keeping the fix.</b> You commented on the lantern staying lit under water. It now goes out at chest height. "
            "The same walk was replayed 20 times: out every time.",
            [("film", "Replay the walk", "#"), ("check", "20 of 20 replays")],
            [("Not fixed", "sc", "Reject.dc.html"), ("Keep the fix", "p", "Polish.dc.html")], count="1 of 1")
    ln = line([vt("gull", "Chapel door", alt="Version 20"), vt("narrows", "Tide bell", "on", alt="Version 21")],
              [wt("Lantern in water", "Fixed and replayed. Waiting for you", "you", rnd=2), wt("Gull cries", "Building")],
              "1 builder working")
    cl = claude(me('<span class="chip" style="color:var(--fg);margin-right:4px">' + ic("note", 14) + 'Pinned on The Narrows: the lantern</span><br>@Claude This should have gone out here.')
                + say("You are right. The water check used the keeper's feet, not the lantern's height.")
                + hd("Proof") + res("out", "Your exact walk, replayed 20 times. The lantern goes out each time.")
                + hd("Also checked") + li("check", "Shallow water still leaves it lit.") + li("check", "Raising the lantern still keeps it dry.")
                + say("The older version stays on the line if you want to compare."))
    return app(5, gmain("game", tb, st, b, ln), cl, spent="Spent $78 of $120")


def polish():
    tg = ('<span class="tg" role="group" aria-label="Far shadows"><button aria-pressed="false">With</button>'
          '<button class="on" aria-pressed="true">Without</button></span>')
    tb = toolbar("Running", "Home Rock at night, without far shadows", tg)
    st = game("homen", "The game running: Home Rock at night under a full moon", PLAY)
    b = bar("Drop far-away shadows so older laptops run smoothly?",
            "<b>Claude suggests yes.</b> On a 2019 laptop the game stutters on Gull Steps. Without shadows beyond the next island it is smooth, "
            "and the picture above is what players would see.",
            [("sides", "Compare both", "#"), ("gauge", "Measured on 2 Macs"), ("warn", "Not measured: Windows")],
            [("Keep the shadows", "sc"), ("Drop them", "p", "Release.dc.html")], count="1 of 1")
    ln = line([vt("narrows", "Tide bell", alt="Version 21"), vt("out", "Lantern fix", alt="Version 22"), vt("homen", "Menu and pause", "on", alt="Version 24")],
              [wt("Far shadows", "Measured. Waiting for you", "you"), wt("Credits", "Building")],
              "1 builder working")
    cl = claude(say("All five islands are playable, so this is the time to polish, not before.")
                + hd("Measured")
                + li("gauge", "2023 MacBook: smooth with or without.")
                + li("gauge", "2019 MacBook: stutters with, smooth without.")
                + hd("Not measured")
                + li("warn", "Windows and Linux. I have no such machine to play on.")
                + say("Switch between the two above and look at the far islands. If you cannot see the difference, players will not."))
    return app(6, gmain("game", tb, st, b, ln), cl, spent="Spent $96 of $120")


def release():
    def row(icon, t, c, col="var(--ok)"):
        return (f'<div class="row" style="align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--bd)">{ic(icon, 16, "margin-top:1px;color:" + col)}'
                f'<div class="col grow"><span>{t}</span><span class="s m">{c}</span></div></div>')
    left = ('<div class="col" style="flex:1.1;min-width:0"><p class="lab">What players will see on the store</p>'
            '<img src="' + IMG["narrows"] + '" alt="Store picture: the keeper on the sandbar at dusk" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block">'
            '<p class="b" style="margin-top:10px">Lantern Tide</p><p class="s m" style="max-width:440px">Carry a lantern across five islands before night falls. '
            'The sandbars only dry at low tide, and water puts the light out.</p></div>')
    right = ('<div class="col" style="flex:1;min-width:0"><p class="lab">Before release</p>'
             + row("check", "All five islands finished and played", "Version 26. 30 of 30 full play-throughs.")
             + row("check", "Playtest fixes are in", "The bell, the lantern, the first sandbar.")
             + row("check", "Store page written and approved by you", "Claude drafted it. You changed two lines.")
             + row("check", "Store page public as “coming soon”", "For 16 days. The store asks for at least 14.")
             + row("check", "The store reviewed the game", "Passed. You sent it for review; Claude cannot.")
             + row("lock", "Press Release", "Only you. An approved game does not release itself.", "var(--f2)")
             + '</div>')
    b = bar("Release Lantern Tide on Steam?",
            "<b>Everything on the list is done.</b> Claude cannot press this for you. Once it is public, you can update the game, "
            "but you cannot take back that people have it.",
            [("lock", "Only you can do this"), ("warn", "Cannot be undone")],
            [("Not yet", "sc"), ("Release on Steam", "p", "Live.dc.html")], count="1 of 1")
    ln = line([vt("out", "Lantern fix", alt="Version 22"), vt("homen", "Menu and pause", alt="Version 24"), vt("narrows", "Release build", "on", alt="Version 26")],
              [], "Building is paused until you decide")
    cl = claude(say("The game is ready and the store has approved it. The last step is yours.")
                + hd("What happens when you press it")
                + li("check", "Version 26 goes public at the price you set.")
                + li("check", "I start reading player reports and bring you only patterns.")
                + hd("What I did not do")
                + li("lock", "Set the price, sign the store agreement, or press Release.")
                + say("If you want to wait, nothing is lost. The build stays approved."), pause=False)
    return app(7, gmain("release", "", f'<div class="pane">{left}{right}</div>', b, ln), cl, spent="Spent $104 of $120")


def live():
    tb = toolbar("Running", "Update 1.1, not public yet")
    st = game("home", "The game running: Home Rock at dusk", PLAY)
    b = bar("Ship update 1.1 on Friday?",
            "<b>Claude suggests yes.</b> It fixes the two problems players report most: a quiet bell, and saving on some Windows PCs. "
            "No photo mode yet.",
            [("flag", "41 reports, 2 patterns", "#"), ("check", "Both fixes replayed 20 times"), ("lock", "Publishing is yours")],
            [("Call the game finished", "gh"), ("Hold it", "sc"), ("Ship 1.1 on Friday", "p")], count="1 of 1")
    ln = line([vt("narrows", "1.0, public now", alt="Version 1.0")],
              [wt("Update 1.1", "Played and ready. Waiting for you", "you"),
               wt("Photo mode", "Back at prototype: is it fun?"),
               wt("Windows saves", "In 1.1. Checked on 2 PCs", icon="check")],
              "1 builder working")
    cl = claude(say("Lantern Tide has been public for nine days. I read every report and grouped them.")
                + hd("What players say")
                + li("warn", "The tide bell is too quiet with music on. 17 reports.")
                + li("warn", "Saving fails on some Windows PCs. 9 reports.")
                + li("check", "The rest are one-offs. I kept them in a list.")
                + hd("Next")
                + say("One dated update at a time. Photo mode went back to the prototype stage: it gets built only if it is fun with grey boxes.")
                + say("When you want to stop, “Call the game finished” freezes it at the last public version."))
    return app(8, gmain("game", tb, st, b, ln), cl, spent="Spent $9 since release")


# ---------------------------------------------------------------- moments
def first_launch():
    pane = ('<div class="pane"><div class="col" style="width:560px;margin:auto;gap:12px">'
            '<label class="q" for="idea" style="margin:0">What game do you want to make?</label>'
            '<textarea id="idea" class="fld" style="height:88px;font-size:15px;line-height:22px;padding:10px 12px" '
            'placeholder="One sentence is enough. For example: a lighthouse keeper carries a lantern between islands at dusk."></textarea>'
            '<p class="s m">Or start from an example</p>'
            '<div class="row" style="flex-wrap:wrap"><button class="btn sc sm">A lantern and a rising tide</button>'
            '<button class="btn sc sm">A delivery drone in a storm</button><button class="btn sc sm">A garden that grows at night</button></div>'
            '</div></div>')
    b = bar("Describe your game in one sentence",
            "Claude asks up to three questions, then shows you a one-page plan. Nothing is built, and nothing is spent, until you approve it.",
            [], [("Start", "p", "Idea.dc.html")])
    cl = claude(say("Hello. Tell me the game as you would tell a friend. It does not need to be complete.")
                + say("You will not need to write code or learn a game engine. You play, point and decide; I build."), pause=False,
                placeholder="Or say it here")
    return app(-1, gmain("plan", "", pane, b, line([], [], empty="Versions of your game will line up here, newest on the right. Every one stays playable.")),
               cl, project=False, status="No project open", spent="", space="")


def back():
    def row(img, t, c):
        return (f'<div class="row" style="align-items:flex-start;gap:10px"><img src="{IMG[img]}" alt="" style="width:96px;height:54px;object-fit:cover;border-radius:4px;flex:none">'
                f'<div class="col s"><span class="b" style="font-size:13px">{t}</span><span class="m">{c}</span>{lk("Play it")}</div></div>')
    side = ('<div class="col" style="width:312px;flex:none;padding:14px 16px;gap:12px;background:var(--is);color:var(--fg)">'
            '<div><h2 class="b">While you were away</h2><p class="s m">8 hours. 3 pieces went into the game.</p></div>'
            + row("gull", "Gull Steps", "The third island. 12 of 12 runs.")
            + row("homen", "Night falls", "Dusk to dark in six minutes.")
            + row("narrows", "Tide bell", "Rings before the tide turns.")
            + '<div><p class="lab">Set aside</p><p class="s">Fishing failed its checks twice, so I stopped it. ' + lk("See why", "Help.dc.html") + '</p></div>'
            '<div><p class="lab">Money</p><p class="s">$31 overnight. $69 of $120 so far.</p></div>'
            '<div><p class="lab">Next</p><p class="s">Old Chapel, once you have answered.</p></div></div>')
    tb = toolbar("Running", "The newest version, 16")
    st = ('<div class="stage" style="display:flex"><div style="position:relative;flex:1"><img class="fill" src="' + IMG["narrows"]
          + '" alt="The game running: the keeper crosses a sandbar towards a lighthouse">' + PLAY + '</div>' + side + '</div>')
    b = bar("The Long Bar is too long for one tide. Add a resting rock?",
            "<b>Claude suggests a resting rock.</b> It keeps the island's size and gives a place to wait. "
            "Two decisions were waiting, so builders stopped starting new islands.",
            [("film", "Watch a failed crossing", "#"), ("check", "0 of 12 runs crossed")],
            [("Shorten it instead", "sc"), ("Add a rock", "p", "Main.dc.html")], count="1 of 2")
    ln = line([vt("homen", "Night falls", alt="Version 14"), vt("gull", "Gull Steps", alt="Version 15"), vt("narrows", "Tide bell", "on", alt="Version 16")],
              [wt("The Long Bar", "Played. Waiting for you", "you"), wt("Chapel bell", "Played. Waiting for you", "you"),
               wt("Wave foam", "Small polish while you decide")],
              "No new islands until you answer")
    cl = claude(say("Welcome back. The short version is beside the game; this is what needs you.")
                + hd("Two decisions, in the order they block work")
                + li("point", "The Long Bar: a rock or a shorter bar.")
                + li("point", "Chapel bell: which of two sounds.")
                + hd("What I decided alone")
                + li("check", "Moved the boat on Home Rock so it no longer blocks the path.")
                + li("check", "Fixed a flicker in the lighthouse beam.")
                + say("Each of those is a version on the line. You can go back on any of them."))
    return app(4, gmain("game", tb, st, b, ln), cl, spent="Spent $69 of $120")


def failed_build():
    tb = toolbar("Running", "The last working version, 13")
    banner = ('<div class="note" role="alert">' + ic("warn", 14, "color:var(--wn)") + '<span>The newest change did not build. You are playing the last version that works.</span>'
              '<span class="grow"></span>' + lk("Show the error") + '</div>')
    st = game("narrows", "The game still running: the keeper on the sandbar", PLAY)
    b = bar("A change did not build. Claude is fixing it.",
            "The game above still works and stays playable. If the second try also fails, Claude stops that piece and asks you. "
            "You do not need to read the error.",
            [], [("Undo that change", "sc")], kind="none")
    ln = line([vt("home", "Home Rock", alt="Version 11"), vt("homen", "Night falls", alt="Version 12"), vt("narrows", "The Narrows", "on", alt="Version 13")],
              [wt("Old Chapel", "Did not build. Fixing, try 1 of 2", icon="warn"), wt("Tide sounds", "Building"), wt("Gull Steps", "Being played, 4 of 12 runs")],
              "3 builders, each on its own part")
    cl = claude(say("The bell tower change broke the build. Nothing you can play was affected.")
                + hd("What happened")
                + li("warn", "A new bell part was named twice. The game could not be put together.")
                + li("spin", "The builder is renaming it now.")
                + hd("What stays true")
                + li("check", "The last working game keeps running.")
                + li("check", "The other two pieces are in their own copies and carry on.")
                + say("I will tell you only if it fails again."))
    return app(4, gmain("game", tb, st, b, ln, banner), cl,
               idea="Works today: the last working game keeps running after a failed build. The rest is a design idea.")


def help_():
    tb = toolbar("Running", "Gull Steps, the try that failed")
    st = game("gull", "The game running: Gull Steps, with a marker on the third step",
              '<span class="pin" style="left:56%;top:55%;background:#8f5a04" title="Where the keeper slides off">!</span>'
              + pill("The keeper slides off here", "left:calc(56% + 20px);top:calc(55% - 13px)") + PLAY)
    b = bar("Gull Steps is stuck: the keeper slides off a step",
            "Two builders tried three ways; each failed the same check. <b>Claude suggests a flat landing</b> on each step. "
            "Only this island has stopped.",
            [("film", "Watch it fail", "#"), ("doc", "What was tried", "#")],
            [("Drop this island", "gh"), ("Start it again fresh", "sc"), ("Use flat landings", "p", "Main.dc.html")], kind="stop")
    ln = line([vt("home", "Home Rock", alt="Version 11"), vt("homen", "Night falls", alt="Version 12"), vt("narrows", "The Narrows", "on", alt="Version 13")],
              [wt("Gull Steps", "Stopped after 2 tries. Needs you", "stuck"), wt("Old Chapel", "Building the bell tower"), wt("Tide sounds", "Being played, 6 of 9 checks")],
              "2 builders working, 1 stopped")
    cl = claude(say("I could not solve this one, so I stopped instead of trying a fourth time.")
                + hd("What was tried")
                + li("x", "Rougher steps: the keeper still slid when turning.")
                + li("x", "Slower walking on steps: it passed, but felt like wading.")
                + li("x", "A fresh builder, starting over: the same slide.")
                + hd("Why I think it fails")
                + say("The steps are steeper than the keeper can stand on. That is a level question, not a bug.")
                + hd("My suggestion")
                + say("Flat landings every third step. It changes how the island looks, so it is your call."))
    return app(4, gmain("game", tb, st, b, ln), cl)


def reject():
    on = f'<button class="btn sm on2" aria-pressed="true">{ic("note", 14)}Comment mode</button>'
    tb = toolbar("Paused for comments", "Click the game where it is wrong", on, mode="stopped")
    pop = ('<div class="pop" style="width:300px;left:calc(46% + 18px);top:calc(58% - 60px)">'
           '<div class="row s"><span class="pinb">2</span><label class="b" for="c2">Pinned at this spot</label></div>'
           '<p class="t m">On Gull Steps: the gap before the third step</p>'
           '<textarea id="c2" class="fld s" style="height:52px">@Claude Too wide to jump with the lantern raised.</textarea>'
           '<div class="row s"><span class="chip">' + ic("film", 14) + 'Picture of this moment attached</span><span class="grow"></span>'
           '<button class="ib" aria-label="Add draft" style="background:var(--ac);color:#fff">' + ic("send", 14) + '</button></div>'
           '<label class="row s" style="gap:6px"><input type="checkbox" checked>Also check this on every future version</label>'
           '<p class="t m">@Claude sends it to Claude. Without it, the comment is a note to yourself.</p></div>')
    st = game("gull", "The game paused: Gull Steps with two numbered comments",
              '<span class="pin" style="left:69%;top:36%">1</span><span class="pin" style="left:46%;top:58%">2</span>' + pop)
    b = bar("What should change on Gull Steps?",
            "Click the game where it is wrong and write a comment, the same way as on a document or on code. "
            "Claude rebuilds only this island. The game itself stays as it is.",
            [("note", "2 drafts")], [("Cancel", "sc", "Main.dc.html"), ("Send 2 drafts to Claude", "p", "Round.dc.html")])
    ln = line([vt("home", "Home Rock", alt="Version 11"), vt("homen", "Night falls", alt="Version 12"), vt("narrows", "The Narrows", alt="Version 13")],
              [wt("Gull Steps", "Collecting your comments", "you"), wt("Old Chapel", "Building the bell tower"), wt("Tide sounds", "Being played, 6 of 9 checks")],
              "2 builders working")

    def thr(n, where, text, foot):
        return (f'<article class="thr"><div class="row"><span class="pinb">{n}</span><span class="b">You</span><span class="m">Draft</span><span class="grow"></span>'
                f'<button class="ib" aria-label="Remove comment {n}" style="width:22px;height:22px">{ic("x", 12)}</button></div>'
                f'<div class="res"><img src="{IMG["gull"]}" alt=""><span class="m">Pinned on Gull Steps: {where}</span></div>'
                f'<p><span style="color:var(--lk)">@Claude</span> {text}</p><p class="t m">{foot}</p></article>')
    side = ('<aside class="isl cp" aria-label="Comments"><div class="ch"><h2 class="b grow">Comments</h2>'
            '<span class="tg" role="group" aria-label="Show"><button class="on" aria-pressed="true">Open 2</button><button aria-pressed="false">Resolved</button></span></div>'
            '<div class="cb">'
            + thr(1, "the lighthouse door", "I walked past the door twice. Make it easier to see.", "Picture attached. Also a check from now on.")
            + thr(2, "the gap before the third step", "Too wide to jump with the lantern raised.", "Picture attached. Also a check from now on.")
            + hd("When you send them")
            + li("check", "Claude rebuilds only Gull Steps, then answers in each thread with a clip of the same spot.")
            + li("check", "A thread closes when you keep the result. You can reopen it.")
            + hd("One way to comment, everywhere")
            + li("doc", "On documents, code and diffs: OpenIDEA's Comments, as they are.")
            + li("pad", "On a running game: this design.")
            + li("expand", "Later, on any software you build: a web page, a phone screen.")
            + '</div></aside>')
    return app(4, gmain("game", tb, st, b, ln), side, right="comments",
               idea="Comments exist in OpenIDEA for documents and code. On a running game they are a design idea.")


def round2():
    tg = ('<span class="tg" role="group" aria-label="Compare"><button aria-pressed="false">Before</button>'
          '<button class="on" aria-pressed="true">After</button><button aria-pressed="false">Side by side</button></span>')
    tb = toolbar("Running", "Gull Steps, round 2: ready 9 minutes after you asked", tg)
    st = game("gull", "The game running: Gull Steps after your two comments",
              '<span class="pin done" style="left:69%;top:36%" title="Comment 1, done">1</span>'
              '<span class="pin done" style="left:46%;top:58%" title="Comment 2, done">2</span>'
              + pill("Door is wider, with a lamp over it", "left:calc(69% + 20px);top:calc(36% - 13px)", "check")
              + pill("Gap is a third shorter", "left:calc(46% + 20px);top:calc(58% - 13px)", "check") + PLAY)
    b = bar("Keep round 2 of Gull Steps?",
            "<b>Claude suggests keeping it.</b> Both of your comments are done. Only the two checks they touch were replayed: "
            "6 of 6 runs. Nothing else on the island changed.",
            [("film", "Before and after", "#"), ("check", "6 of 6 runs"), ("clock", "9 minutes")],
            [("Another round", "sc", "Reject.dc.html"), ("Keep it", "p", "Playtest.dc.html")], count="1 of 1")
    ln = line([vt("home", "Home Rock", alt="Version 11"), vt("homen", "Night falls", alt="Version 12"), vt("narrows", "The Narrows", alt="Version 13")],
              [wt("Gull Steps", "Round 2 replayed. Waiting for you", "you", rnd=2), wt("Old Chapel", "Building the bell tower"),
               wt("Tide sounds", "Being played, 8 of 9 runs")],
              "2 builders working")

    def thr(n, text, reply):
        return (f'<article class="thr"><div class="row"><span class="pinb" style="background:var(--ok)">{n}</span><span class="b">You</span>'
                f'<span class="m">14:20</span><span class="grow"></span><span class="m">Answered 14:29</span></div>'
                f'<p><span style="color:var(--lk)">@Claude</span> {text}</p>'
                f'<div class="res"><img src="{IMG["gull"]}" alt=""><span><b>Claude</b> {reply} <button class="lk">See the same spot</button></span></div></article>')
    side = ('<aside class="isl cp" aria-label="Comments"><div class="ch"><h2 class="b grow">Comments</h2>'
            '<span class="tg" role="group" aria-label="Show"><button class="on" aria-pressed="true">Open 2</button><button aria-pressed="false">Resolved</button></span></div>'
            '<div class="cb">'
            + thr(1, "I walked past the door twice. Make it easier to see.", "The door is a third wider and a lamp hangs over it.")
            + thr(2, "Too wide to jump with the lantern raised.", "The gap is a third shorter. Crossed 6 times with the lantern raised.")
            + hd("This round")
            + li("clock", "9 minutes from your comments to a version you can play.")
            + li("check", "Only Gull Steps was rebuilt, and only the 2 checks your comments touch were replayed.")
            + li("check", "Both comments are now checks on every future version.")
            + hd("Rounds so far")
            + li("right", "Round 1: built, played 12 times. You asked for 2 changes.")
            + li("right", "Round 2: this one. Keeping it closes both threads.")
            + hd("Small changes stay quick")
            + say("A change like this skips the full playtest. A big one goes back on the board as a card, and Claude says which it is before starting.")
            + '</div></aside>')
    return app(4, gmain("game", tb, st, b, ln), side, right="comments",
               idea="Design idea. Rounds, before and after, and comments on a running game are not built.")


def testing():
    over = f'<button class="btn sm on2">{ic("pad", 14)}Take over</button>'
    tb = toolbar("The Playtester is playing", "Gull Steps, run 7 of 12, at 4 times speed", over, mode="busy")
    st = game("gull", "The game running fast while the Playtester plays Gull Steps",
              pill("Reading the game itself, not only the picture", "left:12px;top:12px", "gauge")
              + pill("Keeper: step 3, lantern lit, 1.4 m above water", "left:calc(56% + 16px);top:calc(55% - 13px)")
              + pill("Door: 11 m ahead", "left:calc(69% + 16px);top:calc(36% - 13px)")
              + pill("58 frames a second", "left:12px;bottom:12px", "check"))
    b = bar("Nothing needs you. The Playtester is testing Gull Steps.",
            "You can watch, take over, or leave. It plays 12 runs, 3 at a time out of sight, "
            "and comes back with a clip of the exact moment if one fails.",
            [("film", "6 runs passed so far"), ("gauge", "Smooth so far")], [("Open the board", "sc", "Work.dc.html")], kind="none")
    ln = line([vt("home", "Home Rock", alt="Version 11"), vt("homen", "Night falls", alt="Version 12"), vt("narrows", "The Narrows", "on", alt="Version 13")],
              [wt("Gull Steps", "Being played, run 7 of 12"), wt("Old Chapel", "Building the bell tower"),
               wt("Lantern oil", "Starts when a builder is free", icon="clock")],
              "2 builders and the Playtester")
    cl = claude(say("The Playtester tests like a player and like an engineer. It has the same access to the game that the game's own code has.")
                + hd("How each check is being tested")
                + li("check", "Reach the lighthouse: played start to finish.")
                + li("check", "Lantern out in water: walked in, read its state.")
                + li("spin", "No step skipped: trying every jump, 240 tries.")
                + li("spin", "About 3 minutes: timed on the game's own clock.")
                + li("spin", "Smooth: every frame measured.")
                + hd("What it can do in the game")
                + li("pad", "Play it: keys, mouse and controller.")
                + li("search", "Read anything in the game, not only the picture.")
                + li("clock", "Pause, step a frame, speed up, repeat a moment.")
                + li("undo", "Jump to any spot and come back to it.")
                + li("warn", "Break it on purpose with odd inputs.")
                + li("film", "Record a clip and the numbers for every run.")
                + hd("What it cannot do")
                + li("lock", "Change the game or its checks. A failure goes back to the builder with the clip."))
    return app(4, gmain("game", tb, st, b, ln), cl,
               idea="Design idea. Today agents can press keys, take pictures and read output; nothing more.")


def undo():
    tb = toolbar("Running", "An older version: 12, Night falls")
    st = game("homen", "The game running an older version: Home Rock at night",
              pill("You are playing version 12, from yesterday. Nothing has changed yet.", "left:12px;top:12px", "clock") + PLAY)
    b = bar("Go back to version 12?",
            "The Narrows and Gull Steps leave the game but are kept on the line, so you can return to them. "
            "<b>Not undone:</b> the $9 they cost. Nothing was published.",
            [("undo", "2 versions set aside, not deleted")],
            [("Stay on the newest", "sc", "Main.dc.html"), ("Go back to version 12", "p", "Production.dc.html")])
    ln = line([vt("home", "Home Rock", alt="Version 11"), vt("homen", "Night falls", "on", alt="Version 12"),
               vt("narrows", "The Narrows", "off", alt="Version 13, would be set aside"), vt("gull", "Gull Steps", "off", alt="Version 14, would be set aside")],
              [wt("Old Chapel", "Paused while you look", icon="pause"), wt("Tide sounds", "Paused while you look", icon="pause")],
              "Paused")
    cl = claude(say("You are looking at an older version. Play it first; going back only happens when you press the button.")
                + hd("If you go back")
                + li("undo", "The Narrows and Gull Steps are set aside, not deleted.")
                + li("check", "Old Chapel restarts from version 12.")
                + hd("What cannot be undone")
                + li("warn", "Money already spent: $9 on the two versions.")
                + li("lock", "Anything published. Nothing has been, so far.")
                + say("Tell me what was wrong with the newer versions and I will keep it out of the next try."))
    return app(4, gmain("game", tb, st, b, ln), cl)


# ---------------------------------------------------------------- the factory for any software
def pips(code, label):
    n = len(code)
    ok = code.count("p")
    said = (f"{ok} of {n} checks passed" + (f", {code.count('w')} off plan" if "w" in code else "")) if ok or "w" in code else f"{n} checks, not run yet"
    return (f'<span class="pp" role="img" aria-label="{said}">' + "".join(f'<i class="{c if c in "pw" else ""}"></i>' for c in code)
            + f'<span>{label}</span></span>')


def kcard(t, st, who=None, img=None, cls="", href=None, foot=None, pp=None, meter=None, tag=None, n=None, since=None, cost=None):
    """One card. who=(initials, name). pp=(code, label): p passed, w off plan, - not run. meter=(percent, label)."""
    im = f'<img src="{IMG[img]}" alt="">' if img else ""
    num = f'<span class="kn">{n}</span>' if n else ""
    tg = f'<span class="kt">{tag}</span>' if tag else ""
    pr = pips(*pp) if pp else ""
    mt = (f'<span class="mt" role="img" aria-label="{meter[1]}" style="margin-top:3px"><i style="width:{meter[0]}%;background:var(--ok)"></i></span>'
          f'<span class="kw">{meter[1]}</span>') if meter else ""
    bits = []
    if who:
        bits.append(f'<span class="av" title="{who[1]}">{who[0]}</span>')
    if since:
        bits.append(f'<span>{since}</span>')
    bits.append('<span class="grow"></span>')
    if cost:
        size, _, money = cost.partition(" · ")
        if money:
            bits.append(f'<span title="What it cost to build and test">{money}</span>')
        k = {"Small": 1, "Medium": 2, "Large": 3}[size]
        bits.append(f'<span class="sz sz{k}" title="How big this card is: Small, Medium or Large">{size}</span>')
    kf = f'<span class="kf">{"".join(bits)}</span>' if (who or since or cost) else ""
    f = f'<span class="kw">{foot}</span>' if foot else ""
    inner = f'{im}<div class="kx">{tg}<b>{num}{t}</b><span class="m">{st}</span>{pr}{mt}{f}{kf}</div>'
    c = f"kc {cls}".strip()
    return f'<a class="{c}" href="{href}">{inner}</a>' if href else f'<div class="{c}">{inner}</div>'


def kcol(name, note, cards, extra="", slots=None):
    """slots=(filled, total) draws the column's limit as dots in its header."""
    wl = ""
    if slots:
        wl = (f'<span class="wl" role="img" aria-label="{slots[0]} of {slots[1]} places used">'
              + "".join(f'<i class="{"f" if k < slots[0] else ""}"></i>' for k in range(slots[1])) + '</span>')
    return f'<section class="bc" aria-label="{name}"><h2 class="bh">{name}<span>{note}</span>{wl}</h2>{"".join(cards)}{extra}</section>'


def ghost(t):
    return f'<div class="gs">{t}</div>'


def flow(text, aside):
    return (f'<div class="fl" role="status"><span class="dot" aria-hidden="true"></span><span><b>Flowing.</b> {text}</span>'
            f'<span class="grow"></span><button class="lk">{aside}</button></div>')


def member(av, name, role, doing):
    return (f'<div class="hl"><span class="av">{av}</span><div class="col grow"><span><b>{name}</b> <span class="m">{role}</span></span>'
            f'<span class="m">{doing}</span></div></div>')


def hand(av, frm, to, at, text):
    return (f'<div class="hl"><span class="av">{av}</span><div class="col grow"><span><b>{frm}</b> to {to} <span class="m">{at}</span></span>'
            f'<span>{text}</span></div></div>')


ASK = f'<button class="btn gh sm" style="align-self:flex-start;margin-left:-8px">{ic("note", 14)}Ask Claude for something new</button>'


def work(panel="team"):
    sel = "you sel" if panel == "card" else "you"
    board = (flow("3 cards done today · 1 was sent back and fixed · a card takes about 1 h 40 min · nothing is stuck", "Set aside: 2")
             + '<div class="bw">'
             + kcol("Planned", "kept by Claude",
                    [kcard("Lantern oil", "Starts when a builder is free.", n="1", tag="Next", pp=("----", "4 checks"), cost="Small"),
                     kcard("The Long Bar", "The fifth island. After Old Chapel.", n="2", pp=("-----", "5 checks"), cost="Large"),
                     kcard("Menu and pause", "Later, before polish.", n="3", pp=("---", "3 checks"), cost="Medium")], ASK)
             + kcol("Building", "2 of 4", [kcard("Old Chapel", "Building the bell tower.", ("B2", "Builder 2"), img="grey", pp=("-----", "not tested yet"),
                                                 since="38 min", cost="Large"),
                                           kcard("Wave foam", "Small polish while Gull Steps waits.", ("B1", "Builder 1"), pp=("--", "not tested yet"),
                                                 since="9 min", cost="Small")],
                    ghost("<b>Open place.</b> Lantern oil starts when Tide sounds has been tested.")
                    + ghost("<b>Held.</b> A fourth builder waits for memory."), slots=(2, 4))
             + kcol("Testing", "1", [kcard("Tide sounds", "The Tester is on run 7.", ("T", "Tester"), pp=("ppp-", "3 of 4 so far"),
                                                meter=(78, "Run 7 of 9, 6 passed"), since="6 min", cost="Small")])
             + kcol("Needs you", "1 of 3", [kcard("Gull Steps", "Keep it as the third island? The climb takes 4 minutes, the plan said 3.", ("B1", "Built by Builder 1"),
                                                  "gull", sel, "WorkCard.dc.html", pp=("ppppw", "12 of 12 runs"), tag="Sent back once, fixed",
                                                  since="20 min", cost="Large · $6")], slots=(1, 3))
             + kcol("Done", "13 versions", [kcard("The Narrows", "Version 13 · today · $7", img="narrows", href="Undo.dc.html"),
                                                    kcard("Night falls", "Version 12 · today · $5", img="homen", href="Undo.dc.html"),
                                                    kcard("Home Rock", "Version 11 · 20 Dec · $9", img="home", href="Undo.dc.html")],
                    '<button class="lk s" style="align-self:flex-start">10 earlier versions</button>')
             + "</div>")
    b = bar("Keep Gull Steps as the third island?",
            "<b>Claude suggests keeping it.</b> Played start to finish 12 times; every run reached the lighthouse. "
            "The climb takes 4 minutes, not the planned 3.",
            [("pad", "Play it first", "Main.dc.html"), ("check", "12 of 12 runs finished")],
            [("Ask for changes", "sc", "Reject.dc.html"), ("Keep it", "p", "Playtest.dc.html")], count="1 of 1")
    if panel == "lead":
        upd = ('<section class="ru" aria-label="Rolling update"><div class="row"><span class="b">Update</span><span class="m">14:05, kept current</span>'
               '<span class="grow"></span><button class="lk">Earlier</button></div>'
               '<p><b>Now.</b> 2 cards building, 1 in testing, 1 waiting for you.</p>'
               '<p><b>Since 13:00.</b> The Narrows is done. Gull Steps was sent back once, fixed, and is with you.</p>'
               '<p><b>Next.</b> Lantern oil starts in about 10 minutes.</p>'
               '<p><b>Watch.</b> Memory is nearly full, so a fourth builder is held.</p></section>')
        body = (upd
                + me("Why did Gull Steps take so long?")
                + say("The Tester sent it back once: the keeper slid off step 3. The fix took Builder 1 50 of its 90 minutes. " + lk("Open the card", "WorkCard.dc.html"))
                + me("If I drop the Long Bar, what changes?")
                + say("Release comes about a day sooner. Old Chapel becomes the last island. Nothing being built is affected.")
                + '<div class="row"><button class="btn sc sm">Raise it as a decision</button><button class="btn gh sm">Not now</button></div>'
                + '<p class="s m">Talking here never pauses the team. I do not build. I see the board, every hand-off, the proof, the cost and the limits.</p>')
        cl = claude(body, placeholder="Ask about anything the team is doing", pause=False)
    elif panel == "team":
        body = (member("C", "Claude", "leads; talk to it any time", "Waiting for your answer on Gull Steps")
                + member("B1", "Builder 1", "Gull Steps", "Polishing wave foam while Gull Steps waits")
                + member("B2", "Builder 2", "Old Chapel", "Building the bell tower")
                + member("B3", "Builder 3", "sounds", "Waiting for the Tester")
                + member("T", "Tester", "tests every card", "Testing Tide sounds, run 7 of 9")
                + member("You", "You", "decide", "1 decision waiting")
                + hd("Hand-offs today")
                + hand("B1", "Builder 1", "Tester", "13:10", "Gull Steps is ready to test.")
                + hand("T", "Tester", "Builder 1", "13:22", "Run 4 failed: the keeper slid off step 3. " + lk("Clip"))
                + hand("B1", "Builder 1", "Tester", "13:41", "Added a landing on each step. Ready again.")
                + hand("T", "Tester", "Claude", "14:02", "12 of 12 runs pass. Not checked: a controller.")
                + hand("C", "Claude", "you", "14:05", "Gull Steps needs your eye."))
        cl = claude(body, title="Team", placeholder="Tell Claude what the team should do")
    else:
        def chk(ok, t, r):
            return (f'<div class="row s" style="align-items:flex-start;gap:6px">{ic("check" if ok else "warn", 14, "margin-top:1px;color:var(--f2)")}'
                    f'<span class="grow">{t}</span><span class="m nw">{r}</span></div>')
        body = ('<div><p class="b">Gull Steps</p><p class="s m">Needs you since 14:05. Built by Builder 1, tested by the Tester.</p></div>'
                + hd("Goal") + say("The third island: stepping stones up to a lighthouse. Reach the top with the lantern lit.")
                + hd("May touch") + li("lock", "Only the Gull Steps island. Nothing shared.")
                + '<p class="hd">Checks ' + ic("lock", 12, "vertical-align:-2px") + ' written in the plan, builders cannot change them</p>'
                + chk(True, "Reach the lighthouse, lantern lit", "12 of 12") + chk(True, "Lantern goes out in water", "12 of 12")
                + chk(True, "No step can be skipped", "12 of 12") + chk(True, "Smooth on this Mac", "yes")
                + chk(False, "Climb in about 3 minutes", "took 4")
                + hd("History")
                + li("right", "Built, then sent back once: the keeper slid off step 3.")
                + li("right", "Built again with a landing on each step. Passed.")
                + hd("Proof") + res("gull", "The fastest run, 3 min 40 s. " + lk("Watch it"))
                + hd("Size and cost") + say("Large. It cost $6 to build and test."))
        cl = claude(body, title="Card", placeholder="Comment on this card")
    return app(4, tabs("work") + board + b, cl, right="claude" if panel == "lead" else "team")


def limits():
    def row(name, val, pct, note):
        return (f'<div class="col" style="gap:4px"><div class="row s"><span class="b">{name}</span><span class="grow"></span><span>{val}</span></div>'
                f'<div class="mt" role="img" aria-label="{name}: {val}"><i style="width:{pct}%"></i></div><p class="t m">{note}</p></div>')

    def rc(at, t):
        return f'<div class="rc"><span>{at}</span><span>{t}</span></div>'
    pop = ('<section class="pop" aria-label="Limits for this project" style="width:400px;right:14px;bottom:38px;padding:14px;gap:10px">'
           '<div><h2 class="b">Limits for this project</h2><p class="s m">What this project may use while it works. It stays inside them, and waits when one is reached.</p></div>'
           '<p class="hd" style="margin:0">This computer</p>'
           + row("CPU", "5 of 8 cores", 62, "Builds share these. One builder pauses while you play.")
           + row("Memory", "13 of 16 GB", 81, "3 builders running. A fourth waits until memory is free.")
           + row("Storage", "18 of 40 GB", 45, "Versions 6 GB, builders' copies 9 GB, clips 3 GB.")
           + '<p class="hd" style="margin:0">Money</p>'
           + row("Spent", "$38 of $120", 32, "At this pace, about $95 by release.")
           + '<p class="hd" style="margin:0">Record, kept all the time</p>'
           + rc("14:02", "Cleaned 11 GB of old build files. Nothing you can go back to was removed.")
           + rc("13:20", "Builder 3 waited 4 minutes for memory.")
           + rc("Today", "Peak: 6 cores, 14 GB memory, 21 GB storage.")
           + '<div class="row s" style="gap:6px">' + ic("lock", 14, "color:var(--f2)") + '<span class="grow">Deleting a version stays with you.</span>'
           '<button class="lk">See the full record</button></div>'
           '<div class="row"><button class="btn sc sm">Change limits</button><button class="btn gh sm">Clean up now</button></div></section>')
    return main(overlay=pop)


def web_work():
    use(WEB)
    board = (flow("2 cards done today · 1 was sent back and fixed · a card takes about 50 min · nothing is stuck", "Set aside: 1")
             + '<div class="bw">'
             + kcol("Planned", "kept by Claude",
                    [kcard("Email confirmation", "Starts when the booking form is kept.", n="1", tag="Next", pp=("---", "3 checks"), cost="Small"),
                     kcard("Staff view of the day", "Starts when a builder is free.", n="2", pp=("----", "4 checks"), cost="Medium"),
                     kcard("Cancel a booking", "Later.", n="3", pp=("---", "3 checks"), cost="Small")], ASK)
             + kcol("Building", "2 of 4", [kcard("Opening hours", "Building the hours editor.", ("B2", "Builder 2"), pp=("----", "not tested yet"),
                                                 since="22 min", cost="Medium"),
                                           kcard("Phone layout", "Small polish while the form waits.", ("B1", "Builder 1"), pp=("--", "not tested yet"),
                                                 since="6 min", cost="Small")],
                    ghost("<b>Open place.</b> Staff view of the day starts when Table plan has been tested.")
                    + ghost("<b>Open place.</b> Nothing else is ready to start."), slots=(2, 4))
             + kcol("Testing", "1", [kcard("Table plan", "The Tester is on booking 9.", ("T", "Tester"), pp=("pp-", "2 of 3 so far"),
                                                 meter=(75, "Booking 9 of 12, 8 passed"), since="4 min", cost="Medium")])
             + kcol("Needs you", "1 of 3", [kcard("Booking form", "Keep the two-step form? The plan said one step.", ("B1", "Built by Builder 1"), cls="you",
                                                  href="WebApp.dc.html", pp=("pppw", "20 of 20 bookings"), tag="Sent back once, fixed",
                                                  since="12 min", cost="Medium · $4")], slots=(1, 3))
             + kcol("Done", "6 versions", [kcard("Home page", "Version 6 · today · $3"), kcard("Menu page", "Version 5 · today · $4"),
                                                  kcard("Header and footer", "Version 4 · 20 Dec · $2")],
                    '<button class="lk s" style="align-self:flex-start">3 earlier versions</button>')
             + "</div>")
    b = bar("Keep the two-step booking form?",
            "<b>Claude suggests keeping it.</b> The Tester booked a table 20 times, on a phone-size and a desktop-size window. "
            "The plan said one step; two fit a phone screen.",
            [("globe", "Try it first", "WebApp.dc.html"), ("check", "20 of 20 bookings")],
            [("Ask for changes", "sc"), ("Keep it", "p")], count="1 of 1")
    body = (member("C", "Claude", "leads, owns the plan", "Waiting for your answer on the booking form")
            + member("B1", "Builder 1", "booking", "Polishing the phone layout while the form waits")
            + member("B2", "Builder 2", "opening hours", "Building the hours editor")
            + member("T", "Tester", "uses every piece like a visitor", "Booking a table, 9 of 12")
            + member("You", "You", "decide", "1 decision waiting")
            + hd("Hand-offs today")
            + hand("B1", "Builder 1", "Tester", "10:40", "The booking form is ready to try.")
            + hand("T", "Tester", "Builder 1", "10:52", "On a phone the Book button is off screen. " + lk("Clip"))
            + hand("B1", "Builder 1", "Tester", "11:15", "Split into two steps. Ready again.")
            + hand("T", "Tester", "Claude", "11:31", "20 of 20 bookings go through. Not checked: a screen reader.")
            + hand("C", "Claude", "you", "11:33", "The booking form needs your eye."))
    out = app(4, tabs("work") + board + b, claude(body, title="Team", placeholder="Tell Claude what the team should do"),
              status="Sample project: a web app", spent="Spent $22 of $80", space="CPU 2 of 8 · Memory 4 of 16 GB · Storage 3 of 20 GB")
    use(GAME)
    return out


def web_app():
    use(WEB)
    def field(l, v):
        return (f'<span style="flex:1;background:#fff;border:1px solid #c9c3b6;border-radius:6px;padding:6px 10px"><span style="display:block;font-size:11px;color:#57606a">{l}</span>{v}</span>')

    def vth(cap):
        th = ('<span style="display:block;width:92px;height:52px;border-radius:4px;background:#f4f1ea;box-shadow:inset 0 0 0 1px var(--ce);padding:7px">'
              '<span style="display:block;height:5px;width:36px;background:#2c6e78;border-radius:2px"></span>'
              '<span style="display:block;height:4px;width:70px;background:#c9c3b6;border-radius:2px;margin-top:7px"></span>'
              '<span style="display:block;height:4px;width:52px;background:#c9c3b6;border-radius:2px;margin-top:4px"></span></span>')
        return f'<button class="vt">{th}<span>{cap}</span></button>'
    tg = ('<span class="tg" role="group" aria-label="Window size"><button class="on" aria-pressed="true">Desktop</button>'
          '<button aria-pressed="false">Phone</button></span>')
    tb = ('<div class="gtb" role="toolbar" aria-label="Browser"><button class="ib" aria-label="Back">' + ic("back") + '</button>'
          '<button class="ib" aria-label="Reload">' + ic("restart") + '</button>'
          '<span class="fld s" style="width:auto;flex:1;max-width:380px;padding:3px 8px">localhost:5173/book</span>'
          '<span class="b" role="status">Running</span><span class="grow"></span>' + tg + '</div>')
    st = ('<div class="stage" role="img" aria-label="The web app running: step 1 of 2 of a booking form" style="background:#f4f1ea;color:#1f2328;display:flex;justify-content:center">'
          '<div style="width:520px;padding-top:28px;display:flex;flex-direction:column;gap:14px">'
          '<div class="row" style="gap:20px"><span style="font-weight:600;font-size:15px;color:#2c6e78">Table for Two</span><span class="grow"></span>'
          '<span>Menu</span><span>Find us</span><span style="font-weight:600">Book</span></div>'
          '<span style="font-size:22px;font-weight:600;margin-top:20px">Book a table</span>'
          '<span style="color:#57606a">Step 1 of 2: when, and how many</span>'
          '<div class="row" style="gap:12px">' + field("Date", "Sat 9 May") + field("Time", "19:30") + field("People", "2") + '</div>'
          '<span style="align-self:flex-start;background:#2c6e78;color:#fff;border-radius:6px;padding:8px 22px;font-weight:600">Next</span>'
          '<span style="color:#57606a;font-size:12px">You can change or cancel up to two hours before.</span></div></div>')
    b = bar("Keep the two-step booking form?",
            "<b>Claude suggests keeping it.</b> The Tester booked a table 20 times, on a phone-size and a desktop-size window. "
            "The plan said one step; two fit a phone screen.",
            [("film", "Watch a booking", "#"), ("check", "20 of 20 bookings"), ("gauge", "Opens in under a second")],
            [("Ask for changes", "sc"), ("Keep it", "p")], count="1 of 1")
    ln = line([vth("Header and footer"), vth("Menu page"), vth("Home page")],
              [wt("Booking form", "Booked 20 times. Waiting for you", "you"), wt("Opening hours", "Building the hours editor"),
               wt("Table plan", "Being checked, 8 of 12"), wt("Email confirmation", "Starts when you answer", icon="clock")],
              "2 builders, each on its own part")
    cl = claude(say("The booking form is ready for you. Same factory as a game; the Browser tab is what plugs in.")
                + hd("Proof") + li("check", "Booked start to finish 20 times, 10 at each window size.")
                + li("check", "A full table is refused with a clear message.")
                + li("check", "The page opens in under a second.")
                + hd("Not checked") + li("warn", "A screen reader. Whether the wording sounds like your restaurant.")
                + hd("Meanwhile") + say("Opening hours and the table plan carry on."))
    out = app(4, gmain("game", tb, st, b, ln), cl, status="Sample project: a web app", spent="Spent $22 of $80", space="CPU 2 of 8 · Memory 4 of 16 GB · Storage 3 of 20 GB")
    use(GAME)
    return out


def kinds():
    def card(icon, t, c):
        return (f'<section class="col" style="flex:1;border-radius:8px;background:var(--el);padding:12px 14px;gap:4px">'
                f'<h2 class="row b">{ic(icon, 16, "color:var(--f2)")}{t}</h2><p class="s m" style="line-height:17px">{c}</p></section>')
    rows = [
        ("3D game", "Game", "Plays it start to finish, records a clip, measures smoothness", "Is it fun? Does it look right?", "Game tab and game tools (a proof, on this branch)"),
        ("Web app", "Browser", "Uses the page like a visitor at two window sizes and records it", "Is it clear? Does it sound like you?", "Browser and browser tools"),
        ("API or service", "Requests", "Runs request flows and compares the answers with the plan", "Is this the behaviour you want?", "HTTP client, flows and flow tools"),
        ("Phone app", "Phone", "Taps through each screen on a phone preview", "Does it feel right in the hand?", "Android preview exists; driving it by agents is not checked"),
        ("Library or command-line tool", "Tests", "Runs the tests and the example commands", "Is this the interface you want?", "Test runner and terminal tools"),
        ("Data work", "Data", "Runs queries against sample data and compares the numbers", "Are these the right numbers?", "Database tools"),
    ]
    tr = "".join(f'<tr><th scope="row" class="b">{a}</th><td>{b}</td><td>{c}</td><td>{d}</td><td class="m">{e}</td></tr>' for a, b, c, d, e in rows)
    return ('<div class="app sheet" style="width:1440px;height:900px"><main class="isl" style="padding:32px 40px;overflow:visible;gap:20px">'
            '<div><h1 class="q" style="margin:0 0 4px">One factory, any software</h1>'
            '<p class="m" style="max-width:860px">The factory is the same for everything: a plan, a board, a team, one decision at a time, versions to go back to, and limits it stays inside. '
            'A kind of software plugs in by supplying five things. Games are the first kind being built; the others are ideas that reuse what OpenIDEA already has.</p></div>'
            '<div><h2 class="b" style="margin-bottom:6px">What never changes</h2><div class="row" style="align-items:stretch;gap:12px">'
            + card("doc", "Plan", "One page, approved by you. Checks written before building.")
            + card("board", "Board and team", "The same on every project: Planned, Building, Testing, Needs you, Done. You follow the work here.")
            + card("chat", "One decision at a time", "With proof and a recommendation, on every tab.")
            + card("undo", "Versions", "Every finished card is a version you can go back to.")
            + card("lock", "Limits and locks", "Limits on money, CPU, memory and storage, with a record. A fixed list only you can do.")
            + '</div></div>'
            '<div><h2 class="b" style="margin-bottom:6px">What a kind of software supplies</h2><div class="row" style="align-items:stretch;gap:12px">'
            + card("pad", "1. A result tab", "Where the running thing is shown and can be tried.")
            + card("play", "2. Tools to drive it", "Run, steer, look, read what it printed.")
            + card("check", "3. A way to prove", "How its checker tests a card, and what proof looks like.")
            + card("note", "4. A place for comments", "So you can pin a comment on the running thing.")
            + card("flag", "5. Its own words", "Only inside its own tab, and its stage names. The board reads the same for every kind.")
            + '</div></div>'
            '<div><h2 class="b" style="margin-bottom:6px">Kinds of software</h2>'
            '<table class="tbl"><thead><tr><th scope="col" style="width:15%">Kind</th><th scope="col" style="width:9%">Result tab</th>'
            '<th scope="col" style="width:30%">How its checker proves a card</th><th scope="col" style="width:20%">What only you judge</th>'
            '<th scope="col" style="width:26%">In OpenIDEA today</th></tr></thead><tbody>' + tr + '</tbody></table></div></main></div>')


# ---------------------------------------------------------------- documents
FIND = [
    ("Factories", "Toyota machines stop themselves when something is abnormal, which is what lets one person look after many of them.",
     "Lean Enterprise Institute: Jidoka", "https://www.lean.org/lexicon-terms/jidoka/",
     "Screens stay quiet while work goes well. Only a problem asks for you, and only the piece with the problem stops."),
    ("Factories", "The andon board shows the state of each station, not its activity, and the cord calls the team leader before it stops the line.",
     "Lean Enterprise Institute: Andon", "https://www.lean.org/lexicon-terms/andon/",
     "One lamp and one plain line per piece, no activity feed. Claude retries a stuck piece once before you are asked."),
    ("Factories", "Pull, not push: a step makes something only when the next step has room for it.",
     "Lean Enterprise Institute: Pull production", "https://www.lean.org/lexicon-terms/pull-production/",
     "When decisions pile up for you, builders stop starting new pieces. Finished work never queues up unseen."),
    ("Factories", "Tesla automated the Model 3 line too far, too early. Elon Musk called the excessive automation a mistake.",
     "CBS News interview, April 2018", "https://www.cbsnews.com/news/elon-musk-tesla-model-3-problems-interview-today-2018-04-13/",
     "The first prototype and the first finished island are approved with you playing. Unattended building starts only after that gate."),
    ("Factories", "At the GM plant before NUMMI, stopping the line was punished, so workers passed defects on.",
     "This American Life, episode 561", "https://www.thisamericanlife.org/561/transcript",
     "A stopped piece is calm amber, never alarm red. Nothing on screen counts or rewards how much was produced."),
    ("Software factories", "Agents with equal status and shared locks stalled. A planner handing tasks to workers that do not coordinate with each other scaled.",
     "Cursor: Scaling long-running autonomous coding", "https://cursor.com/blog/scaling-agents",
     "One voice, always called Claude, owns the plan. Each builder owns one named part in its own copy of the project."),
    ("Software factories", "A lone agent built a game that did not respond to input and judged it fine. A separate evaluator that used the app caught such faults.",
     "Anthropic: Harness design for long-running apps", "https://www.anthropic.com/engineering/harness-design-long-running-apps",
     "A separate Playtester plays every piece. A builder cannot mark its own work as done."),
    ("Software factories", "Agents tend to declare the job finished too early, and to satisfy narrow tests without solving the problem.",
     "Anthropic: Effective harnesses for long-running agents", "https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents",
     "Checks are written in the plan, before building. You see “12 of 12 runs” with the clip, never a bare tick."),
    ("Software factories", "With several agents running, the person reviewing their work becomes the bottleneck.",
     "Simon Willison: Embracing the parallel coding agent lifestyle", "https://simonwillison.net/2025/Oct/5/parallel-coding-agents/",
     "One decision at a time, with its evidence and a recommendation beside it. The count of waiting decisions is capped."),
    ("Software factories", "Multi-agent systems use many times the tokens of a single conversation.",
     "Anthropic: How we built our multi-agent research system", "https://www.anthropic.com/engineering/built-multi-agent-research-system",
     "Money spent and the budget are always in the status bar. Going over budget is a question for you, not a surprise."),
    ("Game studios", "Mark Cerny: do not schedule production until a first playable level has proved the game.",
     "Mark Cerny: Method (talk slides)", "https://www.slideshare.net/holtt/cerny-method",
     "A visible gate in the stage marker between finding the game and building it. The gate is one finished island that you play."),
    ("Game studios", "Prototype the toy first, quickly and with rough art; most prototypes should be thrown away.",
     "Game Developer: How to prototype a game in under 7 days", "https://www.gamedeveloper.com/game-platforms/how-to-prototype-a-game-in-under-7-days",
     "The prototype is grey boxes on purpose and asks one question: is it fun? Discarded tries are shown, not hidden."),
    ("Game studios", "Supercell stops most of its games before launch and treats that as a normal result.",
     "Supercell: Learning from failures", "https://supercell.com/en/news/learning-from-failures/",
     "Every stage ends with keep, change or stop. “Stop here” is an ordinary button, not a warning."),
    ("Game studios", "Valve watched people play Half-Life without helping them, and fixed the places where they got stuck.",
     "Valve: design process paper", "https://www.jmeiners.com/shamans/papers/art/half_life_design.pdf",
     "Playtest results are drawn on the map where they happened, with one suggested fix. The finding is no longer buried in a chat."),
    ("Game studios", "Steam needs a public “coming soon” page and a review before release, and an approved game does not release itself.",
     "Steamworks: Release process", "https://partner.steamgames.com/doc/store/releasing",
     "Release is a short checklist that ends in one button only you can press."),
    ("Directing Claude", "Claude works much better when it has a way to verify its own work.",
     "Claude Code: Best practices", "https://code.claude.com/docs/en/best-practices",
     "Every piece carries its proof: played, recorded, measured. The plan lists the checks before anything is built."),
    ("Directing Claude", "People approved 93% of permission prompts, so prompts for every action protect little.",
     "Anthropic: Claude Code auto mode", "https://www.anthropic.com/engineering/claude-code-auto-mode",
     "No prompts for ordinary work. A short fixed list always asks you: money, publishing, signing, deleting, messaging players."),
    ("Directing Claude", "Checkpoints let you rewind an agent's changes, but not actions that reached the outside world.",
     "Claude Code: Checkpointing", "https://code.claude.com/docs/en/checkpointing",
     "Every piece that enters the game is a version you can play and go back to. What cannot be undone is said before you press."),
    ("Overseeing work", "People are poor at watching an automated process for the rare moment it goes wrong.",
     "Bainbridge: Ironies of automation (1983)", "https://ckrybus.com/static/papers/Bainbridge_1983_Automatica.pdf",
     "You are never asked to watch. You are asked to play, because fun is the one thing only you can judge."),
    ("Overseeing work", "Good control-room screens are grey, and use colour only for what is abnormal.",
     "ISA: The high-performance HMI", "https://www.isa.org/web/acom/article/the-high-performance-hmi",
     "Colour appears only on what needs you. Run and Stop are no longer green and red at rest."),
    ("Overseeing work", "Airbus's dark cockpit: when everything is normal, no light is on.",
     "FlightGlobal: Airbus at thirty", "https://flightglobal.com/airbus-at-thirty-technology-innovations/35502.article",
     "Healthy builders show no badges and no ticks. The old screens repeated “working” in four places."),
    ("Overseeing work", "App builders let you click an element and then say what to change about it.",
     "Lovable: Visual edits", "https://docs.lovable.dev/features/visual-edit",
     "Comment mode on the running game: it pauses, and your pin carries the object and a picture. It is OpenIDEA's own Comments, so it can later serve any software, not only games."),
]


def findings():
    rows = ""
    est = 0
    for area, f, src, url, ch in FIND:
        lines = max(math.ceil(len(f) / 50), math.ceil(len(src) / 28), math.ceil(len(ch) / 70))
        est += lines * 18.2 + 13
        rows += (f'<tr><td class="m">{area}</td><th scope="row">{f}</th>'
                 f'<td><a class="lk" href="{url}" target="_blank" rel="noopener">{src}</a></td><td>{ch}</td></tr>')
    h = int(est + 48 + 64 + 150 + 80)
    body = (f'<div class="app sheet" style="width:1440px;height:{h}px"><main class="isl" style="padding:32px 40px;overflow:visible">'
            '<h1 class="q" style="margin:0 0 4px">What was learned, and what it changed</h1>'
            '<p class="m" style="max-width:820px;margin-bottom:20px">Only findings that changed a screen are listed. Each is in my own words; follow the link for the source. '
            'The full research, with every source and the ones I could not open, is saved in the notes folder beside this project.</p>'
            '<table class="tbl" style="line-height:1.4"><thead><tr><th scope="col" style="width:10%">From</th><th scope="col" style="width:31%">What was learned</th>'
            '<th scope="col" style="width:19%">Source</th><th scope="col" style="width:40%">What it changed in the design</th></tr></thead>'
            f'<tbody>{rows}</tbody></table></main></div>')
    return body, h


def how():
    def box(t, c, last=False):
        arrow = "" if last else ic("right", 16, "color:var(--f2);align-self:center")
        return (f'<div class="col" style="flex:1;min-height:116px;border-radius:8px;background:var(--el);padding:10px 12px;gap:4px">'
                f'<span class="b">{t}</span><span class="s m" style="line-height:17px">{c}</span></div>{arrow}')

    def card(icon, t, items):
        lis = "".join(f'<li style="margin:0 0 4px">{i}</li>' for i in items)
        return (f'<section class="col" style="flex:1;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:12px 14px;gap:6px">'
                f'<h2 class="row b">{ic(icon, 16, "color:var(--f2)")}{t}</h2><ul class="s" style="margin:0;padding-left:18px;line-height:17px">{lis}</ul></section>')
    body = ('<div class="app sheet" style="width:1440px;height:1040px"><main class="isl" style="padding:32px 40px;overflow:visible;gap:20px">'
            '<div><h1 class="q" style="margin:0 0 4px">How Claude drives the work</h1>'
            '<p class="m" style="max-width:820px">Decided before drawing, and visible on every screen. The same pattern runs any software; a game is the first kind. One voice, always called Claude, owns the plan. '
            'Builders build; a separate Playtester proves; you decide what only you can.</p></div>'
            '<div class="row" style="align-items:stretch;gap:6px">'
            + box("Your idea", "One sentence, typed or spoken.")
            + box("Three questions", "Multiple choice. Skip one and Claude chooses, and says what it chose.")
            + box("One-page plan", "What players will see, the checks for each part, the budget. You approve it.")
            + box("Built", "Up to four builders. Each owns one part in its own copy, so they cannot clash.")
            + box("Played", "The Playtester plays it, records a clip and measures. Builders cannot pass their own work.")
            + box("Needs you", "Only for look, feel, scope or a locked action. One at a time, with the proof.")
            + box("In the game", "Becomes a version on the line that you can play or go back to.", True)
            + '</div><div class="row" style="align-items:stretch;gap:12px">'
            + card("check", "Claude decides alone", ["Anything inside the approved plan that can be undone.", "Code, levels, sounds and fixes that pass their checks.",
                                                     "Each such decision is listed in the recap."])
            + card("chat", "Claude asks you", ["Look, feel and difficulty.", "Changing the plan or what is in the game.", "Going over the budget.",
                                               "A piece that has failed twice."])
            + card("lock", "Always you", ["Spending money, publishing, signing, deleting, messaging players.",
                                          "Enforced in the tools, not by good behaviour: Claude cannot switch it off.", "The button states the action."])
            + '</div><div class="row" style="align-items:stretch;gap:12px">'
            + card("warn", "When a builder is stuck, wrong or looping", ["Two failed tries: it stops trying the same thing.",
                                                                       "Claude hands the piece to a fresh builder, once.",
                                                                       "Still failing: only that piece stops. You get one question with what was tried, a clip and a suggestion.",
                                                                       "The last working game keeps running throughout."])
            + card("point", "Stepping in at any moment", ["Pause work is always in the same place.", "Comment on the running game, the same way as on a document or code.",
                                                         "Play any earlier version first, then go back to it.",
                                                         "What cannot be undone is said before you press."])
            + card("clock", "After eight hours away", ["What went into the game, as pictures you can play.",
                                                      "The decisions that wait for you, in the order they block work.",
                                                      "What was set aside, and why.", "Money spent against the budget."])
            + '</div><div><h2 class="b" style="margin-bottom:6px">What works today, and what is only an idea</h2>'
            '<table class="tbl s"><thead><tr><th scope="col" style="width:50%">Works today in OpenIDEA</th><th scope="col" style="width:50%">Only an idea in these designs</th></tr></thead><tbody>'
            '<tr><td>A live Game tab that takes keyboard and mouse (on a Mac)</td><td>The plan, the cards, the stage marker and the decision bar</td></tr>'
            '<tr><td>Rebuild and restart when you press Run or an agent asks for it</td><td>Rebuilding on its own after a change; the Playtester, clips and measurements</td></tr>'
            '<tr><td>Build errors shown while the last working game keeps running</td><td>Versions on the line, going back, comments on a running game</td></tr>'
            '<tr><td>Agent tools to run, stop, steer, take screenshots and read output</td><td>Limits on money, CPU, memory and storage, and their record; playtests with people; the release checklist; the recap</td></tr>'
            '<tr><td>Several agents at once, each in its own copy of the project; comments on documents and code</td><td>The Work board, the team panel, and kinds of software other than a game</td></tr>'
            '</tbody></table></div></main></div>')
    return body


# ---------------------------------------------------------------- build
def build():
    os.makedirs(OUT, exist_ok=True)
    fbody, fh = findings()
    W, H = 1440, 900
    rows = [
        ("The main screen: two directions", [
            ("Main", "A. Stage: the Game tab (recommended)", main(), W, H, True, ""),
            ("MainB", "B. Earlier board idea (became the Work tab)", main_b(), W, H, True, B_CSS),
            ("MainDark", "A in the dark theme", main("dark"), W, H, True, ""),
            ("MainSmall", "A in a small window", main(sm=True), 900, 600, True, "")]),
        ("The factory for any software: the board, the team, limits, and how a kind plugs in", [
            ("Work", "Work: the board and the team", work(), W, H, True, ""),
            ("WorkCard", "Work: a card, opened", work("card"), W, H, True, ""),
            ("Limits", "Limits: CPU, memory, storage, money", limits(), W, H, True, ""),
            ("Kinds", "One factory, any software", kinds(), W, 900, False, ""),
            ("WebWork", "The same board for a web app", web_work(), W, H, True, ""),
            ("WebApp", "A web app plugs in: the Browser tab", web_app(), W, H, True, ""),
            ("Lead", "Talking to the lead, with a rolling update", work("lead"), W, H, True, "")]),
        ("What was learned, and how Claude drives the work", [
            ("Findings", "Findings: source and what changed", fbody, W, fh, True, ""),
            ("HowItRuns", "How Claude drives the work", how(), W, 1040, False, "")]),
        ("The whole flow, with one sample game", [
            ("Idea", "1. Idea", idea(), W, H, True, ""), ("Plan", "2. Plan", plan(), W, H, True, ""),
            ("Prototype", "3. Prototype", prototype(), W, H, True, ""), ("FirstLevel", "4. First finished island", first_level(), W, H, True, ""),
            ("Production", "5. Production, nothing needs you", production(), W, H, True, ""),
            ("Playtest", "6. Playtest", playtest(), W, H, True, ""), ("Fix", "7. Fixing", fix(), W, H, True, ""),
            ("Polish", "8. Polish", polish(), W, H, True, ""), ("Release", "9. Release", release(), W, H, True, ""),
            ("Live", "10. After launch", live(), W, H, True, "")]),
        ("Make-or-break moments", [
            ("FirstLaunch", "First launch, nothing there", first_launch(), W, H, True, ""),
            ("Back", "Back after eight hours", back(), W, H, True, ""),
            ("FailedBuild", "A failed build", failed_build(), W, H, True, ""),
            ("Help", "A builder asks for help", help_(), W, H, True, ""),
            ("Reject", "Rejecting work", reject(), W, H, True, ""),
            ("Round", "A change comes back: round 2", round2(), W, H, True, ""),
            ("Testing", "The Playtester at work", testing(), W, H, True, ""),
            ("Undo", "Undoing", undo(), W, H, True, "")]),
    ]
    boards, order, notes = {}, [], {}
    y = 0
    for ri, (title, items) in enumerate(rows):
        x = 0
        rh = 0
        for name, t, body, w, h, inter, css in items:
            fn = f"{name}.dc.html"
            open(os.path.join(OUT, fn), "w").write(doc(t, body, w, h, css))
            b = {"x": x, "y": y, "w": w, "h": h, "title": t}
            if name not in ("Findings", "HowItRuns", "Kinds"):
                b["expand"] = "fill"
            if inter:
                b["is_interactive"] = True
            boards[fn] = b
            order.append(fn)
            x += w + 80
            rh = max(rh, h)
        notes[f"row{ri + 1}"] = {"x": 0, "y": y - 260, "text": title, "kind": "title1", "maxW": x - 80}
        y += rh + 420
    cj = {"v": 3, "createdOnFiles": {"v": 1, "at": "2026-12-21T18:30:00Z"}, "title": "Game factory in OpenIDEA, reworked",
          "launch": {"view": "canvas"}, "pages": [], "boards": boards, "order": order, "notes": notes, "designSystems": []}
    json.dump(cj, open(os.path.join(OUT, "canvas.json"), "w"), indent=1)
    print(len(order), "artboards; findings height", fh)
    import gf_base
    print("\n".join(gf_base.WARN) or "all decision bars fit")


if __name__ == "__main__":
    build()
