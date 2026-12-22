"""Work: the board, the Lead, the team. Sample project: Table for Two.

Board, Briefing, TeamView and Routing show the day of task #42 between 10:10 and 10:14, so they share one board.
Handoffs is 11:20 the same day, PlanTalk 16:30 the same day, Morning 08:30 the next day."""
from kit import *

use(TFT)


EXTRA_CSS = """
.wk-on{border-radius:8px;background:var(--el);padding:10px;display:flex;flex-direction:column;gap:10px;font-size:12px;line-height:17px}
.wk-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.wk-tile{display:flex;flex-direction:column;padding:7px 8px 6px;border-radius:6px;background:var(--is);box-shadow:inset 0 0 0 1px var(--bd);min-width:0}
.wk-tile b{font-size:15px;line-height:20px;font-weight:600;white-space:nowrap}.wk-tile span{font-size:11px;line-height:15px;color:var(--f2);white-space:nowrap}
.wk-tile i{font-style:normal;font-size:11px;line-height:15px;color:var(--f3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wk-tile.ok b{color:var(--ok)}.wk-tile.wn b{color:var(--wn)}
.wk-night{position:relative;height:32px;margin:0 6px}
.wk-night .trk{position:absolute;left:-6px;right:-6px;top:5px;height:4px;border-radius:2px;background:var(--ce)}
.wk-night .dt{position:absolute;top:2px;width:10px;height:10px;margin-left:-5px;border-radius:50%;background:var(--f3);box-shadow:0 0 0 2px var(--el)}
.wk-night .dt.ok{background:var(--ok)}.wk-night .dt.wn{background:var(--wn)}
.wk-night .lb{position:absolute;top:17px;font-size:11px;line-height:15px;color:var(--f3);white-space:nowrap;transform:translateX(-50%)}
.wk-night .lb.l{transform:none;left:-6px}.wk-night .lb.r{transform:none;right:-6px}
.wk-ev{display:grid;grid-template-columns:34px 14px 1fr auto;column-gap:6px;row-gap:6px;align-items:start}
.wk-ev .tm{color:var(--f2);font-variant-numeric:tabular-nums}.wk-ev svg{margin-top:2px;color:var(--f2)}.wk-ev .ok svg{color:var(--ok)}.wk-ev .wn svg{color:var(--wn)}
.wk-ev .ct{color:var(--f2);font-variant-numeric:tabular-nums;text-align:right}
.wk-sp{display:grid;grid-template-columns:64px 1fr auto;gap:8px;align-items:center}.wk-sp .nt{grid-column:2 / 4;color:var(--f2);font-size:11px;line-height:15px;margin-top:-5px}
.wk-prev{display:flex;align-items:center;gap:6px;border-top:1px solid var(--bd);padding-top:6px;font-size:12px;color:var(--f2)}
.wk-ln{display:grid;grid-template-columns:16px 1fr;gap:2px 6px;font-size:12px;line-height:17px;align-items:start}.wk-ln svg{margin-top:2px;color:var(--f2)}
.wk-doc{display:flex;flex-direction:column;gap:18px;max-width:760px;width:100%}
.wk-h{font-size:15px;font-weight:600;line-height:20px}
.wk-pl{display:grid;grid-template-columns:20px 40px 1fr 66px 62px 104px;gap:8px;align-items:center;min-height:30px;padding:4px 8px;font-size:13px;line-height:18px;border-bottom:1px solid var(--bd)}
.wk-pl .c{font-size:12px;color:var(--f2);white-space:nowrap}
.wk-prop{margin:6px 0;border-radius:8px;border:2px solid var(--ac);overflow:hidden}
.wk-prop .wk-pl{border-bottom:0;padding:4px 6px}.wk-prop .rm{background:var(--del)}.wk-prop .ad{background:var(--add)}
.wk-prop .rm s{color:var(--f2)}
.wk-st{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--f2);flex-wrap:wrap}.wk-st b{color:var(--fg);font-weight:600}
.wk-r{display:flex;gap:7px;align-items:center;padding:4px 6px;border-radius:6px;width:100%}.wk-r.on{background:var(--sel)}button.wk-r:hover{background:var(--hv)}button.wk-r.on:hover{background:var(--sel)}
.wk-r .n{width:58px;flex:none;font-weight:600;font-size:12px;white-space:nowrap}.wk-r .d{font-size:12px;color:var(--f2)}
.wk-r.on .d{color:var(--fg)}
.wk-in{margin:4px 0 6px 11px;border-left:2px solid var(--ac);padding:2px 8px 2px 17px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}
.wk-soft{background:var(--el);box-shadow:none}
.wk-fp{position:relative;height:440px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);background:repeating-linear-gradient(0deg,var(--bd) 0 1px,transparent 1px 40px),repeating-linear-gradient(90deg,var(--bd) 0 1px,transparent 1px 40px),var(--is);overflow:hidden}
.wk-tb{position:absolute;border-radius:6px;background:var(--el);box-shadow:inset 0 0 0 1px var(--f2);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;color:var(--fg)}
.wk-tb.want{background:none;box-shadow:none;border:2px dashed var(--ac);color:var(--lk)}.wk-tb.got{background:var(--bdg);box-shadow:inset 0 0 0 2px var(--dg);color:var(--dg)}
"""


def lead_panel(body="", draft="", width=360, rows=None, when="Updated 10:10", update=None):
    rows = rows or [
        ("Now", "3 building, 2 in testing. " + '<a class="lk" href="TaskTesting.dc.html">#42</a> failed one check on candidate A.'),
        ("Since", "Since you left at 08:40: #41 Booking form is done. 2 requests between teammates, both answered."),
        ("Next", "#47 Email confirmation starts when a Builder is free, in about 20 minutes."),
        ("Watch", "Memory is at 11 of 16 GB, so a fourth Builder is held."),
        ("Needs you", '<a class="lk" href="Decision.dc.html">#50</a> would change a payment rule. That is yours to decide.'),
    ]
    return panel("Lead", (update or briefing(rows, when)) + body, tools=btn("Pause the factory", "gh", icon="pause", small=True) + ib("clock", "Earlier conversations", size=24),
                 foot=composer("<b>Lead</b>", "Ask about anything the team is doing. Asking never pauses the work.", draft=draft), width=width, end=False, label="Lead")


def cols(sel42=False, sel43=False, tags43="", swap=False):
    c52 = kcard("#52", "Staff view of the day", "Once #43 is done. Needs its table plan." if swap else "After #47. Needs the booking list from #41.", checks=("-----", "5 checks"), sz="Large", pr="Normal")
    c53 = kcard("#53", "Opening hours editor", "After #47. Needs nothing else." if swap else "Later, before polish.", checks=("---", "3 checks"), sz="Small", pr="Low")
    planned = kcol("Planned", "ordered by the Lead", [
        kcard("#47", "Email confirmation", "Starts when a Builder is free.", checks=("----", "4 checks"), sz="Medium", pr="Normal", tags=tag("Next")),
    ] + ([c53, c52] if swap else [c52, c53]), foot=f'<button class="chip c" title="Ask the Lead for something new">{ic("plus", 14)}Ask the Lead</button>')
    building = kcol("Building", "3 of 3", [
        kcard("#44", "Payment recovery copy", "Rewording the declined-card message.", who=["B2"], live="B2", since="38 min", sz="Medium", pr="High"),
        kcard("#43", "Table plan drag", "Dragging a table onto the floor plan.", who=["B3"], live="B3", since="1 h 12 min", sz="Large", pr="Normal",
              href="Handoffs.dc.html", cls="sel" if sel43 else "", tags=tags43),
        kcard("#46", "Phone layout polish", "Small fixes while #42 is being tested.", who=["B1"], live="B1", since="9 min", sz="Small", pr="Low"),
        ghost("<b>Held.</b> A fourth Builder waits for memory: 11 of 16 GB is in use."),
    ], slots=(3, 3))
    testing = kcol("Testing", "2 of 2", [
        kcard("#42", "Finish mobile checkout", "Candidate A. One check failed, one still running.", who=["T1"], live="T1", checks=("pfpppr", "4 of 6 so far"),
              since="11 min", sz="Medium", pr="High", href="TaskTesting.dc.html", cls="sel" if sel42 else ""),
        kcard("#45", "Menu photos load fast", "Measuring the menu page on a slow connection.", who=["T2"], live="T2", checks=("pr-", "1 of 3 so far"),
              since="13 min", sz="Small", pr="Normal"),
    ], slots=(2, 2))
    needs = kcol("Needs you", "1 of 3", [
        kcard("#50", "Authorise the card when the table is held", "Changes a payment rule. The Lead cannot approve that.", who=["L"], since="waiting 12 min",
              sz="Medium", pr="High", cls="you", href="Decision.dc.html"),
    ], slots=(1, 3))
    done = kcol("Done", "6 versions", [
        kcard("#41", "Booking form", "Version 6 · today 08:52", who=["B2", "T1"], cost="$3.20", sz="Medium"),
        kcard("#40", "Menu page", "Version 5 · yesterday", who=["B1", "T2"], cost="$4.05", sz="Medium"),
        kcard("#38", "Home page", "Version 4 · 20 Dec", who=["B1", "T1"], cost="$2.10", sz="Small"),
    ], foot='<button class="lk s" style="align-self:flex-start">3 earlier versions</button>')
    return [planned, building, testing, needs, done]


def board_main(sel42=False, sel43=False, tags43="", swap=False):
    return (tabs("work")
            + flow("<b>Flowing.</b> 1 card done today · 1 sent back · a card takes about 1 h 30 min · nothing is stuck",
                   '<button class="lk">Set aside: 1</button>' + ib("filter", "Filter the board", size=24) + ib("search", "Find a task", size=24))
            + board(cols(sel42, sel43, tags43, swap)))


PLACES = place("#42 Finish mobile checkout", "run", href="TaskTesting.dc.html") + place("#44 Payment recovery", "run")


def work(**kw):
    return app(board_main(), lead_panel(), places=PLACES, right_on="lead", **kw)


# ---------------------------------------------------------------- small parts of this module
L42 = '<a class="lk" href="TaskTesting.dc.html">#42</a>'
L43 = '<a class="lk" href="Handoffs.dc.html">#43</a>'
L50 = '<a class="lk" href="Decision.dc.html">#50</a>'


def lines(rows):
    """Short facts, one per line, each with an icon. rows: (icon, html)."""
    return '<div class="wk-ln">' + "".join(f"{ic(i, 12)}<span>{t}</span>" for i, t in rows) + "</div>"


def kvt(pairs):
    """kv() without the browser's own margin around a <dl>."""
    return kv(pairs).replace('class="kv"', 'class="kv" style="margin:0"')


def ask_owner(count, question, body, buttons):
    """dock() with a round dot (the kit's 'dot w' also picks up the title bar's .w padding)."""
    return dock(count, question, body, buttons).replace('class="dot w"', 'class="dot" style="background:var(--wn)"')


def narrow(main):
    """The same board beside a wide panel: a shorter note so the column heads do not touch."""
    return main.replace("ordered by the Lead", "in order")


def side(text, icon="info"):
    """A quiet line under a message that is not a delivery."""
    return f'<div class="dl">{ic(icon, 12)}<span>{text}</span></div>'


# ---------------------------------------------------------------- Briefing, 10:12
def brief(**kw):
    rows = [
        ("Now", f"3 building, 2 in testing. {L42} failed one check."),
        ("Since", "#41 is done since 08:40. 2 requests answered."),
        ("Next", "#47 Email confirmation, in about 20 minutes."),
        ("Watch", "Memory is at 11 of 16 GB, so a fourth Builder is held."),
        ("Needs you", f"{L50} would change a payment rule. Yours to decide."),
    ]
    up = briefing(rows, "Updated 10:10").replace('<button class="lk">Earlier</button>', '<button class="lk" aria-expanded="true">Hide earlier</button>')
    prev = (f'<button class="wk-prev" aria-expanded="false" style="width:100%">{ic("right", 12)}<span class="nw">08:40</span>'
            '<span class="el">#41 in testing, #43 just started, nothing needed you</span></button>')
    up = up.replace("</section>", prev + "</section>")
    did = card("Noticed and handled without asking you", lines([
        ("restart", "09:20 · Provider did not answer. Approved fallback took over."),
        ("hand", f"09:40 · {L43} failed twice. New approach, moved to Builder 3."),
        ("pause", "10:08 · Memory was filling up. A fourth Builder is held."),
    ]))
    ask = msg("You", "10:11", "Why is #43 taking so long?")
    ans = msg("L", "10:11", f"The drag maths. Two attempts failed on {L43}: at 09:14 a dropped table landed in the wrong place, and at 09:32 it was "
              "right only until you zoomed. At 09:40 I changed the approach, once. It is moving again.",
              below=side("Answered on the side. All five workers kept going."))
    prop = card("Changed: #52 now waits behind #53", '<span>#52 Staff view of the day needs the table plan from #43. #53 Opening hours editor needs nothing.</span>'
                + kvt([("#53", "starts next after #47"), ("#52", "starts once #43 is done"), ("#47", "no change")]),
                icon="check", foot=btn("Undo", "sc", small=True) + '<span class="m t">Decided by the Lead, 10:11.</span>')
    return app(narrow(board_main(swap=True)), lead_panel(did + ask + ans + f'<div style="padding-left:28px">{prop}</div>', width=440, update=up), places=PLACES, right_on="lead", **kw)


# ---------------------------------------------------------------- PlanTalk, 16:30 the same day
def prow(n, num, title, sz, chk, state, cls="", mark="", strike=False):
    t = f"<s>{title}</s>" if strike else title
    return (f'<div class="wk-pl {cls}"><span class="m s">{mark or n}</span><span class="m">{num}</span><span>{t}</span>'
            f'<span>{size(sz)}</span><span class="c">{chk}</span><span class="c">{state}</span></div>')


def plan(**kw):
    names = ["Idea", "Plan", "Prototype", "First journey", "Build", "Trial", "Polish", "Release", "Live"]
    st = "".join((ic("right", 12) if i else "")
                 + (tag("Build · now", "a") if i == 4 else f'<span class="row g4">{ic("check", 12) if i < 4 else ""}{n}</span>') for i, n in enumerate(names))
    prop = ('<div class="wk-prop" role="group" aria-label="Edit made by the Lead">'
            + prow(6, "#52", "Staff view of the day, with moving tables", "Large", "5 checks", "Waits for #43", "rm", mark="−", strike=True)
            + prow(6, "#52", "Staff view of the day, read only", "Medium", "3 checks", "Can start tonight", "ad", mark="+")
            + f'<div class="row" style="padding:8px">{av("L", True)}<span class="s grow"><b class="b">Changed by the Lead, 16:31, as you asked.</b> <span class="m">Moving tables comes back as its own task.</span></span>'
            + btn("Undo", "sc", small=True) + "</div></div>")
    doc_ = f"""<div class="wk-doc">
<div class="sec">{hd("Outcome")}<p class="wk-h">Usable mobile checkout</p>
<p class="m s">A guest can book a table and pay the deposit on a phone, without help. Review with you on Friday 8 January.</p></div>
<div class="sec">{hd("Stages")}<div class="wk-st">{st}</div></div>
<div class="sec"><div class="row">{hd("Backlog, in order")}<span class="m t">4 done so far: #38, #40, #41, #42</span></div>
<div class="col" style="border-top:1px solid var(--bd)">
{prow(1, "#50", "Authorise the card when the table is held", "Medium", "4 checks", "Building")}
{prow(2, "#47", "Email confirmation", "Medium", "4 checks", "Building")}
{prow(3, "#45", "Menu photos load fast", "Small", "3 checks", "Building")}
{prow(4, L43, "Table plan drag", "Large", "5 checks", "Testing")}
{prow(5, "#44", "Payment recovery copy", "Medium", "3 checks", "Testing")}
{prop}
{prow(7, "#53", "Opening hours editor", "Small", "3 checks", "Planned")}
{prow(8, "#46", "Phone layout polish", "Small", "2 checks", "Planned")}
{prow(9, "#51", "Single-page checkout", "Large", "Not written", "After release")}
</div></div>
<div class="sec">{hd("Checks")}<p class="s">Every task has its checks written before work starts. Once you approve them, only you can change them.</p>
<p class="s">Only a Tester can pass a check, on the exact candidate. The whole suite runs again on main before a version is made.</p></div>
</div>"""
    switch = f'<div class="gtb">{seg(["Plan", ("Retrospective", "Retro.dc.html")], 0, "Plan or retrospective")}<span class="m" style="margin-left:6px">Changed by the Lead today, 16:31</span></div>'
    main = tabs("plan") + switch + f'<div class="pane" style="align-items:center;padding-top:20px">{doc_}</div>'
    talk = (event("<b>Planning</b> · the Lead changes the plan when you ask")
            + msg("You", "16:27", "#52 looks big. What do the staff need first?")
            + msg("L", "16:28", f"To see who is coming today. Moving tables can wait, and it is the only part that depends on {L43} Table plan drag, which is still in testing.")
            + msg("You", "16:30", "Can we have just the first part sooner?")
            + msg("L", "16:31", "Yes, and I have changed the plan. As a read-only list, #52 goes from Large to Medium, 3 checks instead of 5, and a Builder can start it tonight. "
                  "Moving tables comes back later as its own task.",
                  below=f'<div class="att">{ic("doc", 14)}<div class="col"><b style="font-weight:400;color:var(--fg)">Edit to #52 in the plan</b><span>1 line removed, 1 added · applied 16:31</span></div></div>'
                  + side("The team kept working while you talked.")))
    right = panel("Lead", talk, width=360, tools=ib("clock", "Earlier conversations", size=24), label="Lead",
                  foot=composer("<b>Lead</b> about the plan", "Ask for a change, or ask why something is in the plan."))
    return app(main, right, places=place("#43 Table plan drag", "run", href="Handoffs.dc.html") + place("#47 Email confirmation", "run"), right_on="lead", needs=0,
               factory="Factory running · 3 building · 2 testing · nothing needs you", res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $32 of $60", **kw)


# ---------------------------------------------------------------- Morning, 08:30 the next day
def morning(**kw):
    new = tag("New", "a")
    columns = [
        kcol("Planned", "ordered by the Lead", [
            kcard("#53", "Opening hours editor", "Next, when a Builder is free.", checks=("---", "3 checks"), sz="Small", pr="Low"),
            kcard("#46", "Phone layout polish", "After #52, which touches the same layout files.", checks=("--", "2 checks"), sz="Small", pr="Low"),
            kcard("#51", "Single-page checkout", "After the release, where the Lead planned it.", sz="Large"),
        ], foot=f'<button class="chip c" title="Ask the Lead for something new">{ic("plus", 14)}Ask the Lead</button>'),
        kcol("Building", "3 of 3", [
            kcard("#52", "Staff view of the day", "Today's bookings as a read-only list.", who=["B1"], live="B1", since="1 h 5 min", sz="Medium"),
            kcard("#50", "Authorise the card when the table is held", "You approved the rule change yesterday.", who=["B2"], live="B2", since="2 h 40 min", sz="Medium", pr="High"),
            kcard("#45", "Menu photos load fast", "One photo was still too slow.", who=["B3"], live="B3", since="25 min", sz="Small", tags=tag("Sent back 1×", "w")),
        ], slots=(3, 3)),
        kcol("Testing", "2 of 2", [
            kcard("#43", "Table plan drag", "Candidate B. Zoom now passes.", who=["T1"], live="T1", checks=("pppr-", "3 of 5 so far"), since="14 min", sz="Large", tags=tag("Sent back 1×", "w"), href="Handoffs.dc.html"),
            kcard("#44", "Payment recovery copy", "Candidate B, with the wording for the new rule.", who=["T2"], live="T2", checks=("pr-", "1 of 3 so far"), since="8 min", sz="Medium", pr="High"),
        ], slots=(2, 2)),
        kcol("Needs you", "1 of 3", [
            kcard("#55", "Publish Version 9 to the restaurant's site", "Tested and ready. Only you can publish.", who=["L"], since="since 01:25", sz="Small", pr="High", cls="you"),
        ], slots=(1, 3)),
        kcol("Done", "9 versions", [
            kcard("#48", "Regression test: Pay stays visible with the keyboard open", "Version 9 · 01:20", who=["B3", "T2"], cost="$0.90", sz="Small", tags=new),
            kcard("#47", "Email confirmation", "Version 8 · 22:05", who=["B1", "T1"], cost="$3.30", sz="Medium", tags=new),
            kcard("#42", "Finish mobile checkout", "Version 7 · yesterday", who=["B1", "T1"], cost="$4.10", sz="Medium", href="TaskDone.dc.html"),
        ], foot='<button class="lk s" style="align-self:flex-start">6 earlier versions</button>'),
    ]
    main = (tabs("work") + flow("<b>Overnight.</b> 2 cards done since 18:00 · 1 sent back · nothing is stuck",
                                ib("filter", "Filter the board", size=24) + ib("search", "Find a task", size=24)) + board(columns))
    def tile(n, word, sub_, kind=""):
        return f'<div class="wk-tile {kind}"><b>{n}</b><span>{word}</span><i>{sub_}</i></div>'
    tiles = ('<div class="wk-tiles">' + tile("2", "done", "#47 and #48", "ok") + tile("1", "sent back", "#43", "wn")
             + tile("$6.40", "spent", "$41 of $60") + tile("1.3 GB", "freed", "at 02:10") + "</div>")
    # the night as a line: 18:00 to 08:30 is 870 minutes
    marks = [(8, "", "19:10"), (28, "ok", "22:05"), (39, "wn", "23:40"), (50, "ok", "01:20"), (53, "wn", "01:25"), (57, "", "02:10")]
    night = ('<div class="wk-night" role="img" aria-label="Six things happened between 18:00 and 08:30. They are listed below."><span class="trk"></span>'
             + "".join(f'<span class="dt {k}" style="left:{p}%" title="{t}"></span>' for p, k, t in marks)
             + '<span class="lb l">18:00</span><span class="lb" style="left:41%">midnight</span><span class="lb r">08:30, now</span></div>')
    def ev(t, icon, html, kind="", cost=""):
        return f'<span class="tm">{t}</span><span class="{kind}">{ic(icon, 12)}</span><span>{html}</span><span class="ct">{cost}</span>'
    events = ('<div class="wk-ev">'
              + ev("19:10", "shield", '<b class="b">The Lead added #48</b>, a regression test. Small, inside your goal.')
              + ev("22:05", "check", '<b class="b">#47 Email confirmation</b> is Version 8.', "ok", "$3.30")
              + ev("23:40", "undo", '<b class="b">#43 sent back</b> by Tester 1 for zoom. Candidate B is in testing.', "wn")
              + ev("01:20", "check", '<b class="b">#48 Regression test</b> is Version 9.', "ok", "$0.90")
              + ev("01:25", "warn", '<b class="b">#55 Publish Version 9</b> waits for you, below.', "wn")
              + ev("02:10", "archive", '<b class="b">Worktree tft-42 reclaimed.</b> Conversation and proof kept.')
              + "</div>")
    spend = (f'<div class="wk-sp"><b class="b">Spend</b>{meter(68)}<span class="nw">$41 of $60</span>'
             '<span class="nt">$19 is left. The planned work needs about $14.</span></div>')
    up = ('<section class="wk-on" aria-label="While you were away"><div class="row g6"><span class="b">While you were away</span>'
          '<span class="m t">18:00 to 08:30 · 14 h 30 min</span><span class="grow"></span><button class="lk">Earlier</button></div>'
          + tiles + night + events
          + '<div class="col g6" style="border-top:1px solid var(--bd);padding-top:10px">' + spend
          + "".join(f'<div class="rr" style="display:grid;grid-template-columns:64px 1fr;gap:8px"><b class="b">{a}</b><span>{b}</span></div>' for a, b in [
              ("Now", "3 building, 2 in testing, nothing stuck."),
              ("Next", "#53 Opening hours editor, when a Builder is free.")]) + "</div></section>")
    ask = ask_owner("1 of 1", "Publish Version 9 to the restaurant's site?",
               '<span>Every check passed on Version 9. Guests would see the new checkout and get a confirmation email. Publishing is always yours. The team keeps working either way.</span>',
               btn("Publish Version 9", "p", key="↩") + btn("Try it first", "sc") + btn("Not now", "gh", key="esc"))
    right = panel("Lead", up, width=400, end=False, label="Lead", tools=btn("Pause the factory", "gh", icon="pause", small=True) + ib("clock", "Earlier conversations", size=24),
                  foot=ask + composer("<b>Lead</b>", "Ask about anything that happened overnight."))
    return app(main, right, places=place("#43 Table plan drag", "run", href="Handoffs.dc.html") + place("#52 Staff view", "run"), right_on="lead",
               factory="Factory running · 3 building · 2 testing · 1 needs you", res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 17 of 40 GB · $41 of $60", **kw)


# ---------------------------------------------------------------- TeamView, 10:12
def person(k, what, state="", on=False, live=False):
    nm = PEOPLE[k][0]
    inner = f'{av(k, live=live)}<span class="n">{nm}</span><span class="d el grow">{what}</span>' + (f'<span class="d nw">{state}</span>' if state else "")
    return f'<button class="wk-r {"on" if on else ""}" aria-expanded="{"true" if on else "false"}">{inner}</button>'


def group(name, n):
    return f'<div class="row" style="padding:4px 8px 2px">{hd(name)}<span class="m t">{n}</span></div>'


def team(**kw):
    detail = ('<div class="wk-in">'
              + kvt([("Responsible for", "Building one task at a time and handing over a candidate. Cannot pass its own checks."),
                    ("May always", "Read the project. Edit and run tests in its own worktree."),
                    ("Must ask the Lead", "Shared files, such as <span class=\"mono\">src/layout/**</span>"),
                    ("Never", "Payment rules, publishing, secrets")])
              + f'<div class="row g6 top">{ic("hand", 14, "margin-top:2px;color:var(--f2)")}<span>{L43} <b class="b">moved from Builder 2 to Builder 3</b> at 09:40. <span class="m">'
              'Two attempts at the drag maths failed, so the Lead chose a new approach and fresh eyes. Both diffs and the open requests came along.</span></span></div></div>')
    body = ('<div class="col" style="margin:0 -8px">'
            + group("Working", "6")
            + person("L", "Lead · Fable 5.2 · high · watching all tasks", live=True)
            + person("B1", "Builder · Sonnet 5.6 · medium · #46 Phone layout polish", live=True)
            + person("B2", "Builder · Sonnet 5.6 · medium · #44 Payment recovery copy", live=True)
            + person("B3", "Builder · Sonnet 5.6 · high · #43 Table plan drag", on=True, live=True) + detail
            + person("T1", "Tester · Haiku 5.5 · medium · #42 Finish mobile checkout", live=True)
            + person("T2", "Tester · Haiku 5.5 · low · #45 Menu photos load fast", live=True)
            + '<div style="height:6px"></div>' + group("Idle", "3, using no memory")
            + person("D", "Designer · Sonnet 5.6 · medium · free")
            + person("A", "Architect · Opus 5.6 · high · free")
            + person("R", "Reviewer · Sonnet 5.6 · high · free") + "</div>")
    prop = card("An Accessibility specialist joins for #52 and #53",
                kvt([("Why", "#52 and #53 are tables and forms the staff will use by keyboard. Nobody on the team owns that."),
                    ("Tools", "Read the code, use the browser, run an accessibility scan. No editing."),
                    ("Cost", "About $1 a task, inside the $60. Works only when called."),
                    ("Decided", "By the Lead, 10:12. It would reach you only past the $60 or with new tools.")]),
                kind="wk-soft", icon="users", foot=btn("Undo", "sc", small=True) + '<span class="m t">Joins when #53 starts. No work is waiting for this.</span>')
    right = panel("Team", body, width=450, end=False, tools=ib("plus", "Ask the Lead for a new teammate", size=24) + ib("dots", "More", size=24),
                  foot=f'<div style="padding:0 8px 8px;flex:none">{prop}</div>')
    return app(narrow(board_main(sel43=True, swap=True)), right, places=PLACES, right_on="team", **kw)


# ---------------------------------------------------------------- Routing, 10:14
def routing(**kw):
    head = (f'<div class="row">{av("B3", live=True)}<div class="col grow"><b class="b">Builder 3</b><span class="m s">Working on {L43} Table plan drag for 34 min</span></div></div>')
    now = card("", kvt([("Model", '<b class="b">Opus 5.6</b> <span class="m">· for #43 only, since 10:13</span>'), ("Effort", '<b class="b">High</b> <span class="m">· raised from medium at 09:40</span>'),
                       ("Why this one", "More effort did not settle the zoom maths. The Lead raised the model for this task alone.")]), kind="wk-soft")
    history = ('<div class="sec">' + hd("Model and effort on #43") + hist([
        ("08:58", "B2", "<span>Started on Sonnet 5.6, medium effort.</span>"),
        ("09:20", "F", '<span><b class="b">The provider did not answer.</b> The approved fallback took over: same model, second provider, same price. No work was lost.</span>'),
        ("09:32", "B2", "<span>Second attempt failed. The cause was the maths, not the provider.</span>"),
        ("09:40", "L", '<span><b class="b">Effort raised first, model kept.</b> New approach, moved to Builder 3.</span>'),
        ("10:12", "B3", "<span>Better, but tables still land one cell off when zoomed in. Asked the Lead for a stronger model.</span>"),
        ("10:13", "L", '<span><b class="b">Model raised for #43 only.</b> Sonnet 5.6 comes back when #43 is done.</span>'),
    ]) + "</div>")
    req = '<div style="padding:0 8px 8px;flex:none">' + card("Request settled by the Lead: Opus 5.6 for #43 only",
               kvt([("Asked by", "Builder 3, 10:12, in the task"),
                   ("Answer", '<b class="b">Approved</b> by the Lead, 10:13. Declined: Opus 5.6 for all of Builder 3’s work.'),
                   ("Benefit", "Likely one more attempt instead of several. This is an estimate."),
                   ("Extra", '<b class="b">About $3</b>, inside the $60. Ends when #43 is done.'),
                   ("Tried first", "More effort, at 09:40. The Architect could also check the maths: about $1, slower."),
                   ("Reaches you", "Only if a request would take the goal past $60.")]),
               icon="check", foot=btn("Undo", "sc", small=True) + btn("What the Lead may decide", "gh", href="Delegation.dc.html", small=True)) + "</div>"
    right = panel(f'<span class="m" style="font-weight:400">Team /</span> Builder 3', head + now + history, width=440, end=False, label="Team: Builder 3",
                  tools=ib("back", "Back to the team", size=24) + ib("eye", "Follow Builder 3", size=24), foot=req)
    return app(narrow(board_main(sel43=True, tags43=tag("Opus 5.6", "q"), swap=True)), right, places=PLACES, right_on="team", **kw)


# ---------------------------------------------------------------- Handoffs, 11:20
def floorplan():
    def t(x, y, w, h, name, cls=""):
        return f'<span class="wk-tb {cls}" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px">{name}</span>'
    return ('<div class="wk-fp" role="img" aria-label="The table plan at 150 percent zoom. Table 7 was dropped in the middle of the room and landed one cell to the right.">'
            + t(40, 40, 80, 80, "1") + t(160, 40, 80, 80, "2") + t(280, 40, 80, 80, "3") + t(400, 40, 40, 80, "6")
            + t(40, 200, 80, 40, "8") + t(40, 320, 160, 80, "4") + t(360, 320, 80, 80, "5")
            + t(200, 200, 80, 40, "", "want") + t(240, 200, 80, 40, "7", "got") + "</div>")


def handoffs(**kw):
    plan_ = ('<div class="col g12" style="flex:1;min-width:0;max-width:480px">'
             '<div class="row"><span class="b">Table plan</span><span class="m s">Window room</span><span class="grow"></span><span class="m s">Zoom 150 %</span></div>'
             + floorplan() + '<div class="row g16 s"><span class="row g6"><i style="width:14px;height:10px;border:2px dashed var(--ac);border-radius:2px"></i>Where it was dropped</span>'
             '<span class="row g6"><i style="width:14px;height:10px;border:2px solid var(--dg);border-radius:2px"></i>Where it landed</span></div></div>')
    ck = ('<div style="width:270px;flex:none">' + card("Checks on candidate A", checks([
        ("p", "A table follows the pointer", "passed"), ("p", "It snaps to the nearest cell", "passed"), ("f", "Snapping is right at every zoom", "failed"),
        ("p", "Two tables cannot overlap", "passed"), ("p", "A table can be moved by keyboard", "passed")])) + "</div>")
    main = (tabs("result", [("TablePlan.tsx", False), ("planMath.ts", False)])
            + browser_bar("atlas:5174/staff/table-plan", viewport="1280 × 800", chips=chip("Candidate A · 5d20e7c", "lock", framed=True),
                          tail=where("Builder 3's worktree", "You are in Builder 3's worktree for #43.")
                          + btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True))
            + stage(plan_ + ck))
    thread = (
        msg("A", "09:24", f'{at("Builder-2")} Use one helper for the zoom and drop maths.',
            below=delivery("B2", "moved", "to Builder 3 at 09:40, with this request") + delivery("B3", "answered", "10:46, in candidate A"))
        + event("<b>Builder 3 replaced Builder 2</b> · Builder 2's access to grid.ts ended, not passed on")
        + msg("B3", "10:48", f'{at("Tester")} {at("Designer")} Candidate A is ready to check.',
              below=delivery("T2", "answered", "11:18 · <b>Queued</b> 10:48 · <b>Picked up</b> 10:55")
              + side("Tester 2 finished its run on #45 before starting this one.") + delivery("D", "answered", "10:52 · the drop target is fine"))
        + msg("You", "10:58 · edited 11:02", f'{at("Tester-2")} Please also try it at 150 % zoom.',
              below=delivery("T2", "answered", "told at 11:02 that the message changed")
              + '<div class="dl">' + ic("clock", 12) + '<span>It first said "125 % zoom".</span><button class="lk">Show earlier wording</button></div>')
        + msg("B3", "11:05", f'{at("Reviewer")} Please read the new maths in planMath.ts.',
              below=delivery("R", "failed", "tried 11:05 and 11:07, did not start")
              + delivery("A", "picked", "11:09 · reassigned by the Lead, who saw it fail"))
        + msg("B3", "11:12", f'{at("Lead")} May I edit src/layout/grid.ts?',
              below=delivery("L", "blocked", "Builder 1 is editing it for #46. You are next."))
        + msg("T2", "11:18", f'{at("Builder-3")} Four of five passed. At 150 % a table lands one cell off. <button class="lk">Recording, 0:24</button>', live=False,
              below=delivery("B3", "picked", "11:19").replace("</div>", '<span class="grow"></span>' + btn("Follow Builder 3", "sc", icon="eye", small=True) + "</div>"))
    )
    facts = tag("Building", "a") + tag("Sent back 1×", "w") + size("Large") + '<span class="nw">2 h 22 min since it started</span>'
    right = panel('<span class="m" style="font-weight:400">#43</span> Table plan drag', thread, width=460, facts=facts,
                  tools=ib("clock", "History of this task", size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24),
                  people=people_bar([("L", "idle"), ("B3", "working"), ("T2", "idle"), ("D", "idle"), ("A", "working"), ("R", "did not start")]),
                  foot=composer("<b>Everyone on #43</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, branch="factory/43-table-plan-drag", worktree=True, right_on="task", needs=1,
               places=place("#43 Table plan drag", "run", on=True) + place("#44 Payment recovery", "run", href="Board.dc.html"),
               factory="Factory running · 3 building · 1 testing · 1 needs you", res="CPU 4 of 8 · Memory 10 of 16 GB · Disk 18 of 40 GB · $26 of $60", **kw)


SCREENS = [
    S("Board", "Work: the board is home", work(), "work"),
    S("Briefing", "Talking to the Lead: the rolling update", brief(), "work"),
    S("PlanTalk", "Plan: you ask, the Lead changes it, shown in place", plan(), "work"),
    S("Morning", "The next morning: what happened overnight", morning(), "work"),
    S("TeamView", "The team: who does what, and a specialist the Lead added", team(), "work"),
    S("Routing", "One member: model, effort and a request the Lead settled", routing(), "work"),
    S("Handoffs", "How a request travels", handoffs(), "work"),
]
