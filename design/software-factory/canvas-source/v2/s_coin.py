"""The same factory on a game: task #7, Score 10 per coin, from candidate A to a restored version. Sample project: Coin Run."""
from kit import *

use(COIN)

BR7 = "factory/7-score-per-coin"
FILES = [("Coin.cs", False), ("ScoreKeeper.cs", False)]

# The three checks of #7, locked when the plan was approved.
C7 = ["The first coin gives 10", "Collect 3 coins: score should be 30", "A restart sets the score back to 0"]

EXTRA_CSS = """
.cr-g{position:relative;width:100%;height:100%;overflow:hidden}
.cr-g.p1 .pl2{left:32%!important;bottom:42%!important}.cr-g.p3 .pl2{left:59%!important;bottom:56%!important}
.cr-st{flex:none;display:flex;gap:28px;padding:12px 16px 14px;border-top:1px solid var(--bd)}
.cr-cl{flex:none;display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;border-top:1px solid var(--bd);font-size:12px;color:var(--f2);white-space:nowrap}
.cr-tk{position:relative;flex:1;height:32px;margin:0 24px 0 6px}
.cr-tk>u{position:absolute;left:0;right:0;top:8px;height:4px;border-radius:2px;background:var(--ce)}.cr-tk>s{position:absolute;left:0;top:8px;height:4px;border-radius:2px;background:var(--f2)}
.cr-tk>i{position:absolute;top:5px;width:10px;height:10px;margin-left:-5px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 2px var(--is)}.cr-tk>i.x{background:var(--dg);border-radius:2px}
.cr-tk>b{position:absolute;top:17px;transform:translateX(-50%);font-size:11px;line-height:14px;font-weight:400;color:var(--f2)}.cr-tk>b.x{color:var(--dg);font-weight:600}
.cr-tk>em{position:absolute;top:0;width:2px;height:20px;margin-left:-1px;background:var(--fg)}
.cr-cm{display:flex;gap:8px;padding:10px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce)}.cr-cm.on{box-shadow:inset 0 0 0 2px var(--ac)}
.cr-n{width:20px;height:20px;border-radius:5px;background:var(--ac);color:white;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.cr-rp{display:flex;gap:8px;align-items:flex-start;font-size:12px;line-height:17px}
.cr-k{display:grid;grid-template-columns:104px repeat(3,minmax(0,1fr));column-gap:20px;row-gap:12px;align-items:start}
.cr-k>.lb{font-size:12px;font-weight:600;padding-top:4px}.cr-k>.lb span{display:block;font-weight:400;font-size:11px;line-height:15px;color:var(--f2)}
.cr-st .kv{margin:0}.cr-st .tbl td{vertical-align:middle;height:33px;padding-top:3px;padding-bottom:3px}
.cr-g .pop,.cr-g .pill{font:400 12px/17px Inter,system-ui,sans-serif}
.cr-d .dot.w{height:8px;padding:0;border-radius:50%}
.cr-rn{border-radius:8px;background:var(--el);padding:8px 10px;display:flex;flex-direction:column;gap:5px;font-size:12px;line-height:17px}
.cr-box{height:312px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);overflow:hidden;display:flex;flex-direction:column}
"""


# ---------------------------------------------------------------- shared parts
def res(spent):
    return f"CPU 3 of 10 · Memory 6 of 16 GB (measured) · ${spent} of $15"


def places(state="run"):
    return place("#7 Score 10 per coin", state, on=True) + place("#9 Moving platform", "run")


def title7():
    return '<span class="m" style="font-weight:400">#7</span> Score 10 per coin'


TOOLS = ib("clock", "History of this task", size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24)
BACK = btn("Back to Work", "gh", href="CoinBoard.dc.html", key="⌘[", small=True)
COINS = [(28, 46), (39, 32), (50, 46)]  # where the three coins of the level are, in percent


def game(score, taken=3, per="10 per coin", extra="", near=False):
    """The game with the player where the last coin was taken. near=True draws round 2's smaller gap."""
    co = "".join(f'<i class="co" style="left:{x}%;top:{y}%"></i>' for x, y in COINS[taken:])
    if near:
        co += '<i class="pf" style="left:49%;top:44%;width:7%"></i>'
    return f'<div class="cr-g p{taken}">{coinrun(score, 0, per, extra=co + extra)}</div>'


def label(text, left, top, bad=False):
    """A small label drawn on the game picture."""
    st = "background:var(--dg);color:var(--is)" if bad else "background:var(--ok);color:var(--is)"
    return f'<span class="anno" style="left:{left};top:{top};{st}">{text}</span>'


def clip(now, total, pct, marks, playing=False, right=""):
    """The played clip: a track with one mark per coin. marks: (percent, label, bad)."""
    m = "".join(f'<i class="{"x" if b else ""}" style="left:{p}%"></i><b class="{"x" if b else ""}" style="left:{p}%">{t}</b>' for p, t, b in marks)
    return (f'<div class="cr-cl" role="group" aria-label="Played clip">{ib("pause" if playing else "play", "Pause the clip" if playing else "Play the clip", size=24)}'
            f'<span>{now} of {total}</span><div class="cr-tk"><u></u><s style="width:{pct}%"></s>{m}<em style="left:{pct}%"></em></div>{right}</div>')


def strip(*cols):
    return '<div class="cr-st">' + "".join(f'<div class="sec grow">{c}</div>' for c in cols) + "</div>"


def people(t1="idle", b1="on #9"):
    return people_bar([("L", "idle"), ("B1", b1), ("T1", t1)])


def task(thread, facts_, ppl, foot="", say="Message the task. Type @ to ask one person."):
    return panel(title7(), thread, facts=facts_, tools=TOOLS, people=ppl, foot=foot + composer("<b>Everyone on #7</b>", say))


def nw(t):
    return f'<span class="nw">{t}</span>'


# ---------------------------------------------------------------- 1. the board
def coin_board(**kw):
    use(COIN)
    planned = kcol("Planned", "ordered by the Lead", [
        kcard("#8", "Double jump", "Starts when Builder 1 is free.", checks=("----", "4 checks"), sz="Medium", tags=tag("Next")),
        kcard("#10", "Sound on coin", "After #7, so each coin makes one sound.", checks=("--", "2 checks"), sz="Small"),
        kcard("#11", "Second level", "Later. Needs #8 and #9.", checks=("-----", "5 checks"), sz="Large", pr="Low"),
    ], foot=f'<button class="chip c" title="Ask the Lead for something new">{ic("plus", 14)}Ask the Lead</button>')
    building = kcol("Building", "1 of 1", [
        kcard("#9", "Moving platform", "A platform that carries the player across.", who=["B1"], live="B1", since="2 min", sz="Medium"),
    ], slots=(1, 1))
    testing = kcol("Testing", "1 of 1", [
        kcard("#7", "Score 10 per coin", "Candidate A. Collecting three coins now.", who=["T1"], live="T1", checks=("pr-", "1 of 3 so far"),
              since="2 min", sz="Small", pr="High", href="CoinTask.dc.html"),
    ], slots=(1, 1))
    needs = kcol("Needs you", "0 of 3", [ghost("Nothing is waiting for you.")], slots=(0, 3))
    done = kcol("Done", "2 versions", [
        kcard("#5", "Player movement", "Version 2 · today 11:20", who=["B1", "T1"], cost="$0.90", sz="Small"),
    ], foot='<button class="lk s" style="align-self:flex-start">1 earlier version</button>')
    main = (tabs("work")
            + flow("<b>Flowing.</b> 1 card done today · nothing sent back · nothing is stuck",
                   ib("filter", "Filter the board", size=24) + ib("search", "Find a task", size=24))
            + board([planned, building, testing, needs, done]))
    lk7 = '<a class="lk" href="CoinTask.dc.html">#7</a>'
    right = panel("Lead", briefing([
        ("Now", f"Tester 1 is playing {lk7} Score 10 per coin. Builder 1 has started #9 Moving platform."),
        ("Since", "Since you left at 11:30: #7 was built in 12 minutes and handed to Tester 1."),
        ("Next", "#8 Double jump, when Builder 1 is free."),
        ("Watch", "Nothing. One Builder and one Tester fit easily on this Mac."),
    ], "Updated 14:17"), tools=btn("Pause the factory", "gh", icon="pause", small=True) + ib("clock", "Earlier conversations", size=24),
        foot=composer("<b>Lead</b>", "Ask about anything the team is doing. Asking never pauses the work."), width=360, end=False, label="Lead")
    return app(main, right, places=place("#7 Score 10 per coin", "run", href="CoinTask.dc.html") + place("#9 Moving platform", "run"), right_on="lead",
               needs=0, factory="Factory running · 1 building · 1 testing", res=res(2), **kw)


# ---------------------------------------------------------------- 2. the candidate under test
def coin_task(**kw):
    use(COIN)
    main = (tabs("result", FILES)
            + game_bar("Playtester is playing", chip("Candidate A · 4d7e1b2", "lock", framed=True),
                       tail=where("Exactly what Tester 1 is testing", "You are looking at exactly what Tester 1 is testing. Builder 1's edits do not change this.") + BACK)
            + stage(game("Score 10", 1, extra=label("+10", "28%", "44%")), dark=True)
            + strip(hd("Checks on candidate A") + checks([("p", C7[0], "passed"), ("r", C7[1], "1 of 3 coins"), ("-", C7[2], "not run")]),
                    hd("How this is tested") + '<p class="s m">The Playtester presses the same keys a player would. Every run is recorded, '
                    'so the proof is a clip you can play and pause.</p>'))
    thread = (msg("L", "14:02", f'{at("Builder-1")} Please make every coin worth 10. Show the score at the top left.',
                  below=delivery("B1", "answered", "picked up 14:02"))
              + activity("Builder 1 worked 12 min · Edited 2 files · Ran 5 commands")
              + msg("B1", "14:14", f'{at("Tester")} Candidate A is ready. Please collect the coins and check the score.',
                    below=attach("diff", "Candidate A", "4d7e1b2 · 2 files, +24 −3") + delivery("T1", "picked", "14:15 · the only Tester"))
              + event("<b>Moved to Testing</b> · 14:15")
              + msg("T1", "14:17", "Check 1 passed: the first coin gave 10. I am collecting the other two now.", live=True))
    f = tag("Testing", "a") + tag("Candidate A", "q") + size("Small") + prio("High") + nw("2 min in Testing")
    return app(main, task(thread, f, people("working")), branch=BR7, worktree=True, places=places(), right_on="task", needs=0,
               factory="Factory running · 1 building · 1 testing", res=res(2),
               below=stepline("T1", 2, 3, "Check 2: collect 3 coins, score should be 30", "Jumping to the second coin", "live"), **kw)


# ---------------------------------------------------------------- 3. sent back, corrected, passed
def coin_return(**kw):
    use(COIN)
    marks = (label("+10", "27.5%", "46%") + label("+1", "39%", "32%", True) + label("+1", "50%", "46%", True)
             + '<span class="pin bad" style="left:113px;top:26px" aria-label="Failed here">!</span>' + label("Expected 30", "132px", "18px", True)
             + '<span class="pill" style="left:50%;bottom:7%;transform:translateX(-50%)">Paused at 0:12, after the third coin</span>')
    main = (tabs("result", FILES)
            + game_bar("Clip from the Playtester", seg(["Candidate A", "Candidate B"], 0, "Which candidate to look at"), mode="stopped",
                       tail=where("The clip that sent A back · B is Version 3", "This is the clip that sent candidate A back. Candidate B fixed it and is now Version 3.") + BACK)
            + stage(game("Score 12", 3, extra=marks), dark=True)
            + clip("0:12", "0:14", 86, [(22, "+10", False), (52, "+1", True), (84, "+1", True)])
            + strip(f'<div class="row">{hd("Candidate A")}<span class="grow"></span>{tag("Sent back · 2 of 3", "r")}</div>'
                    + checks([("p", C7[0], "passed"), ("f", C7[1], "12, failed"), ("p", C7[2], "passed")]),
                    f'<div class="row">{hd("Candidate B")}<span class="grow"></span>{tag("Version 3 · 3 of 3", "g")}</div>'
                    + checks([("p", C7[0], "passed"), ("p", C7[1], "30, passed"), ("p", C7[2], "passed")])))
    thread = (msg("T1", "14:19", f'Two of three passed. {at("Builder-1")} The first coin gives 10, the next ones give 1. After three coins the score is 12.',
                  below=attach("clip", "Three coins, score 12", "0:14 · fails at 0:12") + delivery("B1", "answered", "picked up 14:20, after a step on #9"))
              + event("<b>Moved back to Building</b> · sent back 1×")
              + activity("Builder 1 worked 5 min · Edited 1 file · Ran 3 commands")
              + msg("B1", "14:26", f'{at("Tester-1")} Candidate B is ready. Only the first coin used the new value. Now every coin does.',
                    below=attach("diff", "Candidate B", "9c03af5 · 1 file, +2 −2") + delivery("T1", "answered", "picked up 14:26"))
              + msg("T1", "14:30", "Three of three passed. Three coins, score 30.", below=attach("clip", "Three coins, score 30", "0:14 · candidate B"))
              + event("<b>Version 3</b> · moved to Done · 14:31"))
    f = tag("Done", "g") + tag("Version 3", "q") + size("Small") + prio("High") + nw("29 min, sent back once")
    return app(main, task(thread, f, people()), branch=BR7, worktree=True, places=places("done"), right_on="task", needs=0,
               factory="Factory running · 1 building", res=res(2), **kw)


# ---------------------------------------------------------------- 4. point at the game and say it
def comment(n, where, status, text, replies="", acts="", on=False):
    return (f'<section class="cr-cm {"on" if on else ""}" aria-label="Comment {n}"><span class="cr-n">{n}</span><div class="col g6 grow">'
            f'<div class="row g6"><span class="t m el">{where}</span><span class="grow"></span>{status}</div><p>{text}</p>{replies}'
            f'<div class="row g4" style="margin-left:-8px">{acts}</div></div></section>')


def coin_pin(**kw):
    use(COIN)
    pins = ('<span class="pin" style="left:99px;top:13px" aria-label="Comment 1, on the score">1</span>'
            '<span class="pin" style="left:54%;top:45.500%" aria-label="Comment 2, on the platform">2</span>'
            '<div class="pop" style="left:calc(54% + 18px);top:calc(45.500% + 22px);width:264px">'
            '<div class="fld foc" role="textbox" aria-label="Comment 2">This gap is too wide</div>'
            f'<div class="row g6"><span class="m t grow">Draft. {kbd("⏎")} keeps it, {kbd("esc")} removes it.</span></div></div>'
            '<span class="pill" style="left:50%;bottom:7%;transform:translateX(-50%)">Paused at 0:12. Click anything to pin a comment.</span>')
    main = (tabs("result", FILES)
            + game_bar("Paused by you", ib("pin", "Pin a comment on the game", on=True, size=24) + chip("Version 3", "flag", framed=True), mode="stopped")
            + stage(game("Score 30", 3, extra=pins), dark=True)
            + clip("0:12", "0:14", 86, [(22, "+10", False), (52, "+10", False), (84, "+10", False)]))
    q = tag("Draft", "w")
    a = lambda t: btn(t, "gh", small=True)
    c1 = comment(1, "Pin on the score · Version 3 · 0:12", tag("Claude replied", "a"), "Make it 20 per coin",
                 f'<div class="cr-rp">{av("B1", True)}<div><b class="b">Builder 1</b> <span class="t m">14:41</span><br>I am on it. Three coins will then give 60.</div></div>'
                 f'<div class="cr-rp">{av("You", True)}<div class="grow"><b class="b">You</b> {q}<br>Every coin, in every level.</div></div>',
                 a("Reply") + a("Resolve") + a("Add as criterion"))
    c2 = comment(2, "Pin on a platform · Version 3 · 0:12", q, "This gap is too wide", "", a("Resolve") + a("Add as criterion"), on=True)
    rnd = (f'<section class="cr-rn" aria-label="Round 2"><div class="row g6 b">{ic("restart", 14)}Round 2 of #7 Score 10 per coin</div>'
           '<p class="m">Your first comment started this round at 14:40. What you send now joins it. No new task was made.</p>'
           '<a class="lk" href="CoinRound.dc.html">Open round 2</a></section>')
    foot = (f'<div class="row" style="flex:none;padding:10px 12px;border-top:1px solid var(--bd)"><span class="s m grow">Builder 1 reads them at the next step.</span>'
            f'{btn("Send 2 drafts", "p", key="⌘⏎")}</div>')
    right = panel("Comments", rnd + c1 + c2, facts=seg(["Open · 2", "Resolved · 0"], 0, "Which comments to show"),
                  tools=ib("filter", "Filter comments", size=24) + ib("dots", "More", size=24), foot=foot, end=False)
    return app(main, right, branch=BR7, worktree=True, places=places("run"), right_on="comments", needs=0,
               factory="Factory running · 1 building", res=res(2), **kw)


# ---------------------------------------------------------------- 5. before and after
def coin_round(**kw):
    use(COIN)
    def half(title, t, g):
        return (f'<div style="flex:1;min-width:0;height:min(360px,40vh);position:relative">{g}'
                f'<span class="pill" style="left:10px;bottom:10px;transform:none">{t}</span></div>')
    head = lambda word, what: f'<b class="b">{word}</b> · {what}'
    pair = (half("", head("Before", "Version 3 · 10 per coin"), game("Score 30", 3))
            + half("", head("After", "Candidate C, for Version 4 · 20 per coin"), game("Score 60", 3, "20 per coin", near=True)))
    changed = table(["What changed", "Before", "After"], [
        ["Score per coin", "10", '<b class="b">20</b>'],
        ["Score after 3 coins", "30", '<b class="b">60</b>'],
        ["Gap to the second platform", "Wide", '<b class="b">Half as wide</b>'],
    ])
    crit = card("Add as criterion: a coin is worth 20", '<span class="m">Your request becomes a lasting check. Every later version must pass it.</span>',
                icon="shield", foot=btn("Add as criterion", "sc", small=True))
    took = (f'<div class="row s m"><b class="b" style="color:var(--fg)">Ready 6 min after you asked</b><span>Round 2 cost $0.30</span></div>'
            + kv([("14:40", "You pinned “Make it 20 per coin”"), ("14:44", "Builder 1 handed over candidate C"), ("14:46", "Tester 1 played it and confirmed both comments")]))
    main = (tabs("result", FILES)
            + game_bar("Round 2 of #7", seg(["Before", "After", "Side by side"], 2, "Compare") + chip("Candidate C · e51b88c", "lock", framed=True), mode="stopped")
            + f'<div class="stage dk" style="flex:none;gap:2px;background:var(--is)">{pair}</div>'
            + clip("0:12", "0:14", 86, [(22, "Coin 1", False), (52, "Coin 2", False), (84, "Coin 3", False)], right="<span>Same moves in both</span>")
            + f'<div class="cr-st" style="flex:1"><div class="sec" style="flex:1.2">{changed}</div><div class="sec g16" style="flex:1;gap:14px">{took}{crit}</div></div>')
    thread = (event("<b>Round 2</b> · started from 2 comments · 14:40")
              + msg("You", "14:40", "Make it 20 per coin", below='<div class="dl">' + ic("pin", 12) + "<span>Pinned on the score, Version 3 at 0:12</span></div>")
              + msg("You", "14:42", "This gap is too wide", below='<div class="dl">' + ic("pin", 12) + "<span>Pinned on a platform, Version 3 at 0:12</span></div>")
              + activity("Builder 1 worked 3 min · Edited 2 files · Ran 4 commands")
              + msg("B1", "14:44", f'{at("Tester-1")} Candidate C is ready. Coins give 20 and the gap is half as wide.', below=delivery("T1", "answered", "picked up 14:44"))
              + msg("T1", "14:46", "Both comments are done. Three coins give 60, and the gap is easy to jump.", below=attach("clip", "Three coins, score 60", "0:14 · candidate C")))
    dk = '<div class="cr-d">' + dock("1 of 1", "Keep 20 per coin as Version 4?", '<span class="m">Stop ends round 2 and leaves Version 3 as it is.</span>',
              btn("Keep", "p", key="⏎", small=True) + btn("Ask for changes", "sc", href="CoinPin.dc.html", small=True) + btn("Stop", "gh", key="esc", small=True)) + "</div>"
    f = tag("Needs you", "w") + tag("Round 2", "q") + tag("Candidate C", "q") + size("Small") + nw("ready 14:46")
    return app(main, task(thread, f, people(), dk), branch=BR7, worktree=True, places=places("need"), right_on="task",
               factory="Factory running · 1 building · 1 needs you", res=res(3), **kw)


# ---------------------------------------------------------------- 6. go back without losing anything
def coin_restore(**kw):
    use(COIN)
    r = lambda n: btn(f"Restore Version {n}", "gh", small=True)
    b = lambda t: f'<b class="b">{t}</b>'
    rows = [
        [b("Version 5"), b("10 per coin again. The same game as Version 3."), "Restored by you", "15:06", tag("Running now", "a")],
        ["Version 4", "20 per coin, smaller gap", "#7, round 2", "14:47", r(4)],
        ["Version 3", "10 per coin", "#7, round 1", "14:31", tag("Same as Version 5", "q")],
        ["Version 2", "Player movement", "#5", "11:20", r(2)],
        ["Version 1", "First level you can walk through", "#3", "Yesterday", r(1)],
    ]
    main = (tabs("result", FILES)
            + game_bar("Running", chip("Version 5", "flag", framed=True))
            + note("<b class=\"b\">Version 3 is back, as Version 5.</b> A coin gives 10 again. To undo this, restore Version 4.", "okn", btn("Restore Version 4", "sc", icon="undo", small=True))
            + stage(game("Score 10", 1, extra=label("+10", "28%", "44%")), dark=True)
            + f'<div class="cr-st" style="flex-direction:column;gap:4px">{hd("Versions")}{table(["Version", "What it changed", "From", "When", ""], rows, right=(4,), sel=0)}</div>')
    thread = (msg("T1", "14:46", "Both comments are done. Three coins give 60, and the gap is easy to jump.")
              + msg("You", "14:47", "Keep")
              + event("<b>Version 4</b> · 20 per coin · 14:47")
              + msg("You", "15:05", "20 makes the level too easy. Go back to 10 per coin.", below='<div class="dl">' + ic("undo", 12) + "<span>You restored Version 3</span></div>")
              + event("<b>Version 5</b> · same as Version 3 · 15:06")
              + msg("T1", "15:07", "Three of three passed on Version 5. Three coins, score 30.", below=attach("clip", "Three coins, score 30", "0:14 · Version 5"))
              + msg("L", "15:07", "The smaller gap was part of round 2, so it went back too. If you want it with 10 per coin, say so and it becomes round 3."))
    f = tag("Done", "g") + tag("Version 5", "q") + size("Small") + nw("2 rounds, 1 restore")
    return app(main, task(thread, f, people()), branch=BR7, worktree=True, places=places("done"), right_on="task", needs=0,
               factory="Factory running · 1 building", res=res(3), **kw)


# ---------------------------------------------------------------- 7. any kind of software
SVC = dict(name="Postcode Lookup", ini="PL", color="var(--f2)", wash="transparent", surface=("server", "Requests"), stage=None, host=None)


def request_pair():
    """A tiny request and its response, the proof of a service with no screen."""
    return ('<div class="mono" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px;line-height:18px">'
            '<div><span class="m">Request</span><br><b class="b">GET</b> /postcodes/ZZ99</div>'
            '<div style="border-top:1px solid var(--bd);padding-top:8px"><span class="m">Response · 12 ms</span><br><b class="b ok">404</b> Not found<br>'
            '{<br>&nbsp;&nbsp;"error": "unknown postcode",<br>&nbsp;&nbsp;"postcode": "ZZ99"<br>}</div></div>')


def kinds_two(**kw):
    def head(p, what):
        return (f'<div class="row"><span class="pj" style="background:{p["color"]}">{p["ini"]}</span><h2 class="b" style="font-size:13px">{p["name"]}</h2>'
                f'<span class="m s el">{what}</span></div>')

    def result(p, inner):
        use(p)
        return f'<div class="cr-box">{tabs("result", stage_marker=False)}<div style="flex:1;min-height:0;overflow:hidden;position:relative">{inner}</div></div>'
    lb = lambda t, s: f'<div class="lb">{t}<span>{s}</span></div>'
    phone = f'<div style="display:flex;justify-content:center;padding-top:10px;background:var(--el);height:100%"><div style="zoom:.72">{checkout("B")}</div></div>'
    cells = [
        "<span></span>", head(TFT, "a web app"), head(COIN, "a game"), head(SVC, "a service with no screen (sketch)"),
        lb("Board card", "the same everywhere"),
        kcard("#42", "Finish mobile checkout", "Version 7", who=["B1", "T1"], checks=("pppppp", "6 of 6"), cost="$4.10", sz="Medium", pr="High", href="TaskDone.dc.html"),
        kcard("#7", "Score 10 per coin", "Version 3", who=["B1", "T1"], checks=("ppp", "3 of 3"), cost="$0.70", sz="Small", pr="High", href="CoinReturn.dc.html"),
        kcard("#4", "Unknown postcode gives 404", "Version 2", who=["B1", "T1"], checks=("pp", "2 of 2"), cost="$0.40", sz="Small"),
        lb("Result tab", "the one tab that differs"),
        result(TFT, phone), result(COIN, game("Score 30", 3)), result(SVC, request_pair()),
        lb("Proof", "made by a Tester, recorded by the factory"),
        attach("clip", "Paying at 375 px", "Recording · 0:38"), attach("clip", "Three coins, score 30", "Played clip · 0:14"),
        attach("run", "GET /postcodes/ZZ99 gives 404", "Request and response · 12 ms"),
        lb("Conversation", "the same everywhere"),
        msg("T1", "10:55", f'{at("Lead")} Six of six passed. Here is the proof.'), msg("T1", "14:30", f'{at("Lead")} Three of three passed. Three coins, score 30.'),
        msg("T1", "16:12", f'{at("Lead")} Two of two passed. An unknown postcode gives 404.'),
    ]
    use(COIN)

    def lst2(title, rows):
        return (f'<section class="sec grow"><h2 class="b">{title}</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 20px" class="s">'
                + "".join(f'<div class="ck">{ic("check", 14, "color:var(--f2)")}<span>{r}</span></div>' for r in rows) + "</div></section>")
    inner = ('<div><h1 class="b" style="font-size:15px;line-height:20px">One factory, any kind of software</h1>'
             '<p class="s m">Read across: the card, the proof and the conversation work the same way. Only the result tab changes with the kind.</p></div>'
             + f'<div class="cr-k">{"".join(cells)}</div>'
             + '<div style="display:flex;gap:40px;border-top:1px solid var(--bd);padding-top:14px">'
             + lst2("The factory provides, for every kind", ["The board and its five columns", "One conversation per task", "Lead, Builders and independent Testers",
                                                             "Candidates, checks and rounds", "Versions you can restore", "Limits for cost, memory and disk"])
             + lst2("A kind adds", ["Its result tab: Browser, Game, Requests", "Its runner: what starts it, and where", "Its proof: a recording, a played clip, a request and its response",
                                    "Its own words inside its tab, such as Playtester"]) + "</div>")
    return sheet(inner, 1440, 900, **{k: v for k, v in kw.items() if k == "theme"})


SCREENS = [
    S("CoinBoard", "1. Work: the same board, on a game", coin_board(), "coin"),
    S("CoinTask", "2. Testing: the Playtester plays candidate A", coin_task(), "coin"),
    S("CoinReturn", "3. Sent back with a clip, corrected, Version 3", coin_return(), "coin"),
    S("CoinPin", "4. Pause, point at it, say it", coin_pin(), "coin"),
    S("CoinRound", "5. Before and after, six minutes later", coin_round(), "coin"),
    S("CoinRestore", "6. Go back to Version 3, nothing lost", coin_restore(), "coin"),
    S("KindsTwo", "7. One factory, any kind of software", kinds_two(), "coin"),
]
use(COIN)
