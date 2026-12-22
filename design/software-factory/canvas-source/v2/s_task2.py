"""Task #42 from the Lead's grant to Done, its history, and what the other kinds of card open. Table for Two."""
from kit import *

use(TFT)

BR42 = "factory/42-mobile-checkout"
C42 = ["Order summary shows items, total and time", "Pay is visible and reachable at 375 px", "Declined card: message shown, table kept",
       "Retry after a decline charges once", "Keyboard reaches every field, focus is visible", "No layout jump when the keyboard opens"]
TOOLS = ib("clock", "History of this task", size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24)
TOOLS_H = ib("clock", "History of this task", on=True, size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24)
BACK = btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True)
OTHERS = place("#42 Finish mobile checkout", "run", href="TaskTesting.dc.html") + place("#44 Payment recovery", "run", href="Board.dc.html")


_kv = kv


# ---------------------------------------------------------------- small helpers
def kv(pairs):
    """The kit's kv() without the browser's own margin on <dl>."""
    return _kv(pairs).replace('<dl class="kv">', '<dl class="kv" style="margin:0">', 1)


def title(n, name):
    return f'<span class="m" style="font-weight:400">{n}</span> {name}'


def places42(state):
    return place("#42 Finish mobile checkout", state, on=True) + place("#44 Payment recovery", "run", href="Board.dc.html")


def page_tab(name, icon):
    """The tab row with one page that is not a code file (a brief, a history) in front."""
    return tabs(name, [(name, False)]).replace(ic("code", 14) + name, ic(icon, 14) + name)


def go(text, href, icon):
    """A link to one exact record: a message, a candidate, a run, a grant or a version."""
    return f'<a class="lk row g4 t" style="align-self:flex-start" href="{href}">{ic(icon, 12)}{text}</a>'


def quiet(text, icon="info"):
    return f'<div class="dl" style="padding-left:28px">{ic(icon, 12)}<span>{text}</span></div>'


def bullets(rows, icon="check"):
    return '<ul class="col g4 s">' + "".join(f'<li class="row g6 top">{ic(icon, 14, "color:var(--f2);margin-top:2px")}<span>{r}</span></li>' for r in rows) + "</ul>"


def para(text):
    return f'<p style="line-height:19px;text-wrap:pretty">{text}</p>'


def head(name, meta):
    return f'<div class="col g2"><h2 class="b" style="font-size:15px;line-height:20px">{name}</h2><div class="row g6 s m wrap">{meta}</div></div>'


# ---------------------------------------------------------------- 6. the grant
def grant(**kw):
    """10:41. One shared file, asked for and granted inside the task. The owner clicked nothing."""
    use(TFT)
    k, s, c = (lambda t: f'<span class="k">{t}</span>'), (lambda t: f'<span class="st">{t}</span>'), (lambda t: f'<span class="cm">{t}</span>')
    n = lambda t: f'<span class="nu">{t}</span>'
    code = [
        (1, f'{k("import")} {{ onViewportChange }} {k("from")} {s("&quot;./viewport&quot;")};', ""),
        (2, "", ""),
        (3, c("/** Space the on-screen keyboard takes from the bottom of the page, in px. */"), ""),
        (4, f'{k("export function")} keyboardInset(): {k("number")} {{', ""),
        (5, f'  {k("const")} full = window.innerHeight;', "del"),
        (6, f'  {k("const")} seen = document.documentElement.clientHeight;', "del"),
        (7, f'  {k("return")} full - seen;', "del"),
        (5, f'  {k("const")} view = window.visualViewport;', "add"),
        (6, f'  {k("if")} (!view) {k("return")} {n("0")};', "add"),
        (7, f'  {k("const")} covered = window.innerHeight - view.height - view.offsetTop;', "add"),
        (8, f'  {k("return")} Math.max({n("0")}, Math.round(covered));', "add"),
        (9, "}", ""),
        (10, "", ""),
        (11, c("/** Calls back when the keyboard opens, closes or changes height. */"), ""),
        (12, f'{k("export function")} onInsetChange(fn: (inset: {k("number")}) =&gt; {k("void")}): () =&gt; {k("void")} {{', ""),
        (13, f'  {k("return")} onViewportChange(() =&gt; fn(keyboardInset()));', "del"),
        (13, f'  {k("let")} last = keyboardInset();', "add"),
        (14, f'  {k("return")} onViewportChange(() =&gt; {{', "add"),
        (15, f'    {k("const")} next = keyboardInset();', "add"),
        (16, f'    {k("if")} (next === last) {k("return")};', "add"),
        (17, "    last = next;", "add"),
        (18, "    fn(next);", "add"),
        (19, "  });", "add"),
        (20, "}", ""),
        (21, "", "add"),
        (22, c("/** Keeps a control above the keyboard without fixing it to the bottom. */"), "add"),
        (23, f'{k("export function")} keepInView(el: HTMLElement): () =&gt; {k("void")} {{', "add"),
        (24, f'  {k("return")} onInsetChange(() =&gt; el.scrollIntoView({{ block: {s("&quot;nearest&quot;")} }}));', "add"),
        (25, "}", "add"),
    ]
    bar = (f'<div class="gtb" role="toolbar" aria-label="Changes"><span class="mono">src/layout/keyboardInset.ts</span>'
           f'<span class="ok">+16</span><span class="dg">−4</span><span class="grow"></span>'
           f'{chip("Edited under a grant from the Lead · ended 10:41", "shield", framed=True)}'
           f'{ib("hi", "Previous change", size=24)}{ib("lo", "Next change", size=24)}</div>')
    main = tabs("keyboardInset.ts", [("PayFooter.tsx", False), ("keyboardInset.ts", False)]) + bar + editor(code)
    f1 = '<span class="mono">src/layout/keyboardInset.ts</span>'
    ask = access("ended", "Builder 1 · #42", f1, [
        ("Asked", "wn", "10:26", "Pay moves with the keyboard. This file measures it."),
        ("Granted", "ok", "10:26", "By the Lead. One file, this attempt only."),
        ("Ended", "", "10:41", "At handoff, after 15 min."),
    ], note='On top of <span class="mono">src/checkout/**</span> and tests. The rest of <span class="mono">src/layout</span> stays closed.',
        foot='<span>1 file changed</span><button class="lk">Diff</button><button class="lk">Shared layout tests, passed</button>')
    thread = (
        msg("B1", "10:26", f'{at("Lead")} I need to edit the shared keyboard inset helper. The checkout component alone cannot keep Pay visible. One file, this attempt only.',
            below=ask + delivery("L", "answered", "10:26"))
        + msg("L", "10:26", "Approved for this attempt. Run the shared layout tests before handing it back.",
              below=access_line("open", "Access granted", "one file · until handoff"))
        + activity("10:31 · One-page checkout · 2 messages", "Show")
        + '<div style="padding-left:28px;display:flex">' + access_line("ended", "Access ended", "10:41 · at handoff") + "</div>"
        + quiet("You did not need to do anything.", "check")
    )
    right = panel(title("#42", "Finish mobile checkout"), thread, tools=TOOLS,
                  facts=tag("Testing", "a") + tag("Candidate B", "q") + size("Medium") + prio("High") + '<span class="nw">sent back once</span>',
                  people=people_bar([("L", "idle"), ("B1", "handed off"), ("T1", "working"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #42</b>", "Message the task. Type @ to ask one person."))
    a = dict(branch=BR42, worktree=True, places=places42("run"), right_on="task", needs=1,
             factory="Factory running · 3 building · 2 testing · 1 needs you", res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $23 of $60")
    return app(main, right, **{**a, **kw})


# ---------------------------------------------------------------- 7. passed and integrated
def passed(**kw):
    """10:58. Two proofs: the Tester's on the candidate, the factory's on the integrated result."""
    use(TFT)
    p1 = card(f'<span class="row g6">{av("T1", True)}Tester 1 proved the candidate<span class="grow"></span><span class="m t" style="font-weight:400">c81d4b7 · 10:55</span></span>',
              checks([("p", t, "passed") for t in C42]), foot='<span class="m t">Run on candidate B alone, before it joined the rest of the project.</span>')
    join = f'<div class="row g6 s m" style="padding-left:12px">{ic("lo", 14)}<span>Candidate B was integrated on <span class="mono">main</span></span></div>'
    p2 = card(f'<span class="row g6">{av("F", True)}The factory proved the integrated result<span class="grow"></span><span class="m t" style="font-weight:400">e2b7a90 · 10:58</span></span>',
              checks([("p", "The same six checks, run again on <span class=\"mono\">main</span>", "6 passed"), ("p", "The whole test suite", "41 passed"),
                      ("p", "Saved as Version 7", "current"), ("p", "Recovery point", "kept")]),
              kind="okc", foot='<span class="m t">Run again because <span class="mono">main</span> also holds everyone else\'s work.</span>')
    acts = ('<div class="row g6">' + btn("What changed from A to B", "sc", href="TaskHistory.dc.html", icon="diff", small=True)
            + btn("Play the proof, 0:38", "gh", icon="film", small=True) + "</div>")
    side = f'<div class="col" style="flex:1;min-width:0;max-width:460px;gap:10px">{p1}{join}{p2}{acts}</div>'
    main = (tabs("result", [("CheckoutPage.tsx", False), ("PayFooter.tsx", False)])
            + browser_bar("atlas:5173/checkout", chips=chip("Candidate B · c81d4b7", "lock", framed=True),
                          tail=where('<b class="b">Done</b> · Version 7 on main', "#42 is done. Mobile checkout is on main as Version 7.", "ok") + BACK)
            + stage(checkout("B") + side))
    thread = (
        msg("B1", "10:41", f'{at("Tester-1")} Candidate B is ready for another run.',
            below=attach("diff", "Candidate B", "c81d4b7 · 3 files, +41 −17") + delivery("T1", "answered", "10:55"))
        + activity("Tester 1 worked 14 min · Ran 6 checks")
        + msg("T1", "10:55", "Six of six passed. Here is the proof.",
              below=attach("clip", "Checkout at 375 px", "Recording · 0:38") + attach("run", "Measurements", "Layout shift 0.02 when the keyboard opens"))
        + event("<b>Integrated on main</b> · e2b7a90 · 10:58")
        + event("<b>Six checks and 41 tests passed on main</b>")
        + event("<b>Moved to Done</b> · 10:58")
        + done_card(7, "10:58", [("$4.10", "cost"), ("1 h 46 min", "request to done"), ("2 rounds", "sent back once")],
                    [(47, "Building", "var(--ac)"), (17, "Testing", "var(--ok)"), (25, "Building", "var(--ac)"), (14, "Testing", "var(--ok)"), (3, "Merging", "var(--f3)")],
                    btn("What changed", "gh", icon="diff", href="TaskHistory.dc.html", small=True) + btn("Play the proof", "gh", icon="film", small=True))
    )
    right = panel(title("#42", "Finish mobile checkout"), thread, tools=TOOLS,
                  facts=tag("Done", "g") + tag("Version 7", "q") + size("Medium") + prio("High") + '<span class="nw">$4.10</span>',
                  people=people_bar([("L", "idle"), ("B1", "on #46"), ("T1", "idle"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #42</b>", "Ask about this task, or say what to change."))
    a = dict(branch=BR42, worktree=True, places=places42("done"), right_on="task", needs=1,
             factory="Factory running · 3 building · 1 testing · 1 needs you", res="CPU 4 of 8 · Memory 10 of 16 GB · Disk 18 of 40 GB · $24 of $60")
    return app(main, right, **{**a, **kw})


# ---------------------------------------------------------------- 8. history
def history(**kw):
    """The whole trace of #42, and what changed between the two candidates."""
    use(TFT)
    row = lambda text, *links: f'<span>{text}</span><span class="row g12 wrap" style="row-gap:0">{"".join(links)}</span>'
    trace = hist([
        ("09:12", "L", row("Lead asked Builder 1 to build it", go("First message", "TaskBuilding.dc.html", "chat"))),
        ("09:58", "B1", row("Builder 1 handed over candidate A", go("Candidate A · a3f9c1e", "TaskHandoff.dc.html", "diff"))),
        ("09:59", "T1", row("Tester 1 picked it up, moved to Testing", go("Run on candidate A", "TaskTesting.dc.html", "check"))),
        ("10:09", "You", row("You asked why check 2 failed", go("Question and answer", "TaskTesting.dc.html", "chat"))),
        ("10:14", "T1", row("Five of six passed. <b class=\"b\">Sent back</b>", go("Message", "TaskReturn.dc.html", "chat"), go("Recording at 0:41", "TaskReturn.dc.html", "film"))),
        ("10:18", "B1", row("Builder 1 asked the Designer where Pay goes", go("Message", "TaskReturn.dc.html", "chat"))),
        ("10:24", "D", row("Designer said where Pay belongs", go("Annotated layout", "TaskReturn.dc.html", "target"))),
        ("10:26", "L", row("Lead let Builder 1 edit one shared file", go("Grant, ended 10:41", "TaskGrant.dc.html", "shield"))),
        ("10:31", "You", row("You asked for a one-page checkout", go("Your message", "TaskScope.dc.html", "chat"))),
        ("10:33", "L", row("Lead made it a separate task, planned after the release", go("#51 Single-page checkout", "TaskScope.dc.html", "link"))),
        ("10:41", "B1", row("Builder 1 handed over candidate B", go("Candidate B · c81d4b7", "TaskGrant.dc.html", "diff"))),
        ("10:55", "T1", row("Six of six passed", go("Run on candidate B", "TaskPassed.dc.html", "check"), go("Recording, 0:38", "TaskPassed.dc.html", "film"))),
        ("10:58", "F", row("Integrated on main, moved to Done", go("Version 7 · e2b7a90", "TaskPassed.dc.html", "flag"))),
    ]).replace('<div class="hr">', '<div class="hr" aria-current="true" style="background:var(--tb)">', 1)
    left = (f'<section class="sec" style="flex:1;gap:8px">{head("History of #42", "<span>09:12 to 10:58</span><span>·</span><span>sent back once</span><span>·</span><span>$4.10</span>")}'
            f'{trace}</section>')
    cap = lambda name, sha, t: f'<div class="row g6 s"><b class="b">{name}</b><span class="m mono">{sha}</span><span class="grow"></span>{t}</div>'
    pair = (f'<div class="row g16 top"><div class="col g6">{cap("Candidate A", "a3f9c1e", "")}{checkout("A", 212)}</div>'
            f'<div class="col g6">{cap("Candidate B", "c81d4b7", "")}{checkout("B", 212)}</div></div>')
    files = lst([f'<span class="mono el">{f}</span><span class="grow"></span><span class="ok">+{a}</span><span class="dg">−{d}</span>'
                 for f, a, d in [("src/checkout/CheckoutPage.tsx", 16, 3), ("src/checkout/PayFooter.tsx", 9, 10), ("src/layout/keyboardInset.ts", 16, 4)]])
    chk = card("", f'<div class="row g6"><span class="grow">{C42[1]}</span><span class="row g4 dg">{ic("x", 14)}A failed</span>{ic("arrow", 12, "color:var(--f2)")}<span class="row g4 ok">{ic("check", 14)}B passed</span></div>'
               '<span class="m t">The other five checks passed on both.</span>')
    rightc = (f'<section class="sec" style="width:440px;flex:none;gap:10px">{head("What changed between A and B", "<span>3 files, +41 −17</span><span>·</span><span>one check went from failed to passed</span>")}'
              f'{pair}{chk}{files}</section>')
    main = page_tab("History of #42", "clock") + f'<div class="pane two">{left}{rightc}</div>'
    thread = (
        event("<b>Start of #42</b> · from the approved plan")
        + msg("L", "09:12", f'{at("Builder-1")} Please implement mobile checkout using the approved layout.', below=delivery("B1", "answered", "picked up 09:12"))
        + activity("Builder 1 worked 46 min · Edited 6 files · Ran 14 commands")
        + msg("B1", "09:58", f'{at("Tester")} Candidate A is ready. Please verify the narrow layout and payment recovery.',
              below=attach("diff", "Candidate A", "a3f9c1e · 6 files, +212 −38") + delivery("T1", "answered", "09:59 · Tester 2 was busy on #45"))
        + event("<b>Moved to Testing</b> · 09:59")
        + msg("You", "10:09", f'{at("Tester-1")} Why did check 2 fail?')
        + msg("T1", "10:09", "At 375 px the footer is fixed to the bottom and covers Pay. I can scroll, but Pay never comes out from under it.")
    )
    jump = f'<div class="row" style="justify-content:center;padding:0 8px 8px;flex:none">{btn("Go to the latest message, 10:58", "sc", icon="lo", small=True)}</div>'
    right = panel(title("#42", "Finish mobile checkout"), thread, tools=TOOLS_H, end=False,
                  facts=tag("Done", "g") + tag("Version 7", "q") + size("Medium") + prio("High") + '<span class="nw">$4.10</span>',
                  people=people_bar([("L", "idle"), ("B1", "on #46"), ("T1", "idle"), ("D", "idle")]),
                  foot=jump + composer("<b>Everyone on #42</b>", "Ask about this task, or say what to change."))
    a = dict(branch=BR42, worktree=True, places=places42("done"), right_on="task", needs=1,
             factory="Factory running · 3 building · 1 testing · 1 needs you", res="CPU 4 of 8 · Memory 10 of 16 GB · Disk 18 of 40 GB · $24 of $60")
    return app(main, right, **{**a, **kw})


# ---------------------------------------------------------------- a Planned card
def email_design():
    return ('<div class="ph" style="width:260px" role="img" aria-label="The Designer\'s confirmation email, narrow">'
            '<div class="hh"><span>Table for Two</span><span class="mu" style="font-weight:400">Email</span></div>'
            '<div class="bb"><span class="h1">Your table is booked</span><div class="bx"><div class="rw"><b>Sat 9 Jan, 19:30</b><span>2 guests</span></div>'
            '<div class="rw mu"><span>Window table</span><span>Table 7</span></div></div>'
            '<span class="mu">Need to change something? Call 555&nbsp;0142.</span></div></div>')


def planned(**kw):
    """The owner clicked #47 in Planned. Nothing has started, so this is the brief on main."""
    use(TFT)
    left = (f'<div class="col" style="flex:1;min-width:0;gap:16px">'
            + head("Email confirmation", size("Medium") + prio("Normal") + "<span>first in Planned</span>")
            + f'<section class="sec">{hd("Outcome")}{para("A guest who books a table gets an email with everything they need to turn up.")}</section>'
            + f'<section class="sec">{hd("What is in")}' + bullets(["One email, sent when the booking is saved", "Date, time, guests, table and the phone number", "A wide and a narrow layout"]) + "</section>"
            + f'<section class="sec">{hd("What is not in")}' + bullets(["Reminders the day before", "Changing or cancelling from the email", "Mail to real guests: a test mailbox is used until launch"], "x") + "</section>"
            + f'<section class="sec">{hd("Needs")}<div class="row g6 s">{ic("check", 14, "color:var(--ok)")}<span>The booking record from <a class="lk" href="TaskDone.dc.html">#41 Booking form</a></span>{tag("Done", "g")}</div></section>'
            + f'<section class="sec">{hd("Design")}<div class="row g16 top">{email_design()}</div></section></div>')
    start = card("Starts when a Builder is free, in about 20 minutes",
                 '<span class="m">Nothing to start by hand. The Lead gives it to the first free Builder, and its worktree is made then.</span>', icon="clock",
                 foot=btn("Ask the Lead to change it", "sc", icon="chat", small=True) + btn("Hold this task", "gh", icon="pause", small=True))
    ck = card(f'<span class="row g6">Four checks<span class="grow"></span><span class="chip t" style="height:17px;font-weight:400">{ic("lock", 12)}locked with the plan</span></span>',
              checks([("-", "The email arrives within one minute of booking", "not run"), ("-", "Date, time, guests and table match the booking", "not run"),
                      ("-", "If sending fails, it is retried and the booking is kept", "not run"), ("-", "No card details appear in the email", "not run")]))
    main = (page_tab("#47 Email confirmation", "doc")
            + note("#47 has not started, so it has no worktree yet. You are still on main.", "info", BACK)
            + f'<div class="pane two">{left}<div class="col g12" style="width:420px;flex:none">{start}{ck}</div></div>')
    thread = (
        msg("L", "Yesterday 15:05", f'{at("Architect")} {at("Designer")} What does the email need from the booking, and what should it look like?',
            below=delivery("A", "answered", "15:12") + delivery("D", "answered", "15:48"))
        + msg("A", "Yesterday 15:12", "Five things: name, date and time, guests, table and email address. #41 saves them in one record, so #47 only reads it. Start it after #41.")
        + msg("D", "Yesterday 15:48", "Both layouts are attached. Date and time come first, because that is what people open the email for.",
              below=attach("design", "confirmation-email-narrow.png", "375 px") + attach("design", "confirmation-email-wide.png", "600 px"))
        + event("<b>You approved the plan</b> · yesterday 16:10 · checks locked")
        + event("<b>#41 is done</b> · 08:52 · nothing holds #47 back")
    )
    right = panel(title("#47", "Email confirmation"), thread, tools=TOOLS,
                  facts=tag("Planned") + tag("Next", "q") + size("Medium") + '<span class="nw">4 checks</span>',
                  people=people_bar([("L", "idle"), ("A", "idle"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #47</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, **{**dict(places=OTHERS, right_on="task"), **kw})


# ---------------------------------------------------------------- a Done card
def booking_form():
    fld = lambda t: f'<div class="in" style="flex:1">{t}</div>'
    two = lambda a, b: f'<div style="display:flex;gap:8px">{fld(a)}{fld(b)}</div>'
    return ('<div class="ph" style="width:300px" role="img" aria-label="The booking form at 375 px, Version 6">'
            '<div class="hh"><span>Table for Two</span><span class="mu" style="font-weight:400">Step 1 of 3</span></div>'
            f'<div class="bb"><span class="h1">Book a table</span>{two("Sat 9 Jan", "19:30")}{two("2 guests", "Window table")}{fld("Your name").replace("flex:1", "flex:none")}{fld("Email").replace("flex:1", "flex:none")}'
            '<div class="bx"><div class="rw"><span>Table 7 is free at 19:30</span></div><div class="rw mu"><span>Held for 10 minutes while you book</span></div></div>'
            '<div class="pay">Hold my table</div></div><div class="ft"><span>Questions? Call 555 0142</span><span>Terms</span></div></div>')


def done(**kw):
    """The owner clicked #41 in Done. The accepted version, and one way back into a workspace."""
    use(TFT)
    facts = kv([("Accepted", "Version 6, today 08:52, on <span class=\"mono\">main</span>"),
                ("Built by", f'<span class="row g6">{av("B2", True)}Builder 2</span>'), ("Verified by", f'<span class="row g6">{av("T1", True)}Tester 1</span>'),
                ("Cost", "$3.20")])
    ck = card("Five checks passed", checks([("p", t, "passed") for t in [
        "Shows only times with a free table", "A chosen table is held for 10 minutes", "Typed details stay after an error", "Keyboard reaches every field", "One record is saved per booking"]]))
    links = lst([f'{ic(i, 14, "color:var(--f2)")}<button class="lk">{t}</button><span class="grow"></span><span class="m t">{m}</span>' for i, t, m in [
        ("diff", "What changed", "candidate A to main"), ("film", "Proof", "recording and test run"), ("chat", "Conversation from the start", "every message kept")]])
    ws = card("The worktree was cleaned up", '<span>Recreating it gives you the branch and files as they were at Version 6, in a worktree on atlas where you can run and edit them. It takes about a minute. Version 6 does not change.</span>',
              icon="archive", foot=btn("Recreate the workspace", "sc", icon="restart", small=True))
    col = (f'<div class="col" style="flex:1;min-width:0;gap:14px">{head("Booking form", tag("Done", "g") + tag("Version 6", "q") + size("Medium"))}'
           f'{para("A guest can pick a time, a party size and a table, and the table is held while they book. Every booking is saved as one record.")}{facts}{ck}{links}{ws}</div>')
    main = (page_tab("#41 Booking form", "doc")
            + note("#41 is done. This is the version that was accepted. You are still on main.", "info", BACK)
            + f'<div class="pane two"><div class="col g6" style="padding:1px">{booking_form()}<span class="m t">Version 6 at 375 px, from the proof</span></div>{col}</div>')
    thread = (
        msg("B2", "08:31", f'{at("Tester")} Candidate A is ready. Please check held tables and the error messages.',
            below=attach("diff", "Candidate A", "Booking form and booking record") + delivery("T1", "answered", "08:47"))
        + event("<b>Moved to Testing</b> · 08:32")
        + activity("Tester 1 worked 15 min · Ran 5 checks")
        + msg("T1", "08:47", "Five of five passed. Two people cannot hold the same table. Proof attached.",
              below=attach("clip", "Booking a table at 375 px", "Recording"))
        + event("<b>Integrated on main, moved to Done</b> · 08:52")
        + done_card(6, "08:52", [("$3.20", "cost"), ("5 of 5", "checks passed"), ("1 round", "passed first time")], (), btn("What changed", "gh", icon="diff", small=True) + btn("Play the proof", "gh", icon="film", small=True))
        + event("<b>Worktree cleaned up</b> · conversation and proof kept")
    )
    right = panel(title("#41", "Booking form"), thread, tools=TOOLS,
                  facts=tag("Done", "g") + tag("Version 6", "q") + size("Medium") + '<span class="nw">$3.20</span>',
                  people=people_bar([("L", "idle"), ("B2", "on #44"), ("T1", "on #42")]),
                  foot=composer("<b>Everyone on #41</b>", "Ask about this task, or say what to change."))
    return app(main, right, **{**dict(places=OTHERS, right_on="task"), **kw})


# ---------------------------------------------------------------- the workspace cannot be opened
def floor_plan():
    """The last picture Builder 3 attached. currentColor only, so it stays the user's own light page in both themes."""
    def tb(x, y, w, h, n, dash=False):
        st = "dashed" if dash else "solid"
        return (f'<span style="position:absolute;left:{x}%;top:{y}%;width:{w}px;height:{h}px;border:1px {st} currentColor;border-radius:6px;'
                f'display:flex;align-items:center;justify-content:center;font-weight:600">{n}</span>')
    return ('<div class="wd" style="flex:none;height:236px" role="img" aria-label="Floor plan with table 7 being dragged to the window">'
            '<div style="display:flex;justify-content:space-between;padding:8px 12px;font-weight:600"><span>Floor plan</span><span style="font-weight:400">Saturday evening</span></div>'
            f'<div style="position:relative;flex:1;margin:0 12px 12px;border:1px solid currentColor;border-radius:6px">'
            f'{tb(6, 14, 54, 40, 1)}{tb(6, 58, 54, 40, 2)}{tb(30, 14, 88, 40, 4)}{tb(30, 58, 54, 40, 5)}{tb(78, 14, 54, 40, 7, True)}{tb(60, 54, 54, 40, 7)}'
            '<span style="position:absolute;right:12px;bottom:8px">Window side</span></div></div>')


def unavailable(**kw):
    """The owner clicked #43 while atlas is not answering. The window stays where it was and shows what this Mac has."""
    use(TFT)
    top = card("The worktree for #43 is on atlas, and atlas is not answering",
               '<span style="color:var(--fg)">This window did not switch. Below is what this Mac last received, at 10:20. The team may still be working on atlas; this Mac cannot see it until the connection is back.</span>',
               kind="wn", icon="warn", foot=btn("Reconnect", "p", icon="restart", small=True) + btn("Back to Work", "sc", href="Board.dc.html", key="⌘[", small=True)
               + '<span class="t" style="color:var(--f2)">Also trying on its own. Last try 10:23.</span>')
    left = (f'<section class="sec" style="flex:1;gap:8px">{hd("Last picture from Builder 3 · 10:02")}{floor_plan()}'
            f'<div class="sec" style="margin-top:8px">{hd("Last step received · 10:20")}<div class="row g6 s">{av("B3", True)}<span>Adding a way to move a table with the arrow keys</span></div></div></section>')
    name = lambda t, c: f'<button class="lk">{t}</button>' if c == "m" else f"<span>{t}</span>"
    rows = lst([f'{ic(i, 14, "color:var(--f2)")}{name(t, c)}<span class="grow"></span><span class="{c} t nw">{m}</span>' for i, t, m, c in [
        ("chat", "Conversation", "up to 10:20", "m"), ("doc", "Brief and checks", "up to 10:20", "m"), ("diff", "Summary of changes", "up to 10:20", "m"),
        ("folder", "Files and editor", "on atlas only", "wn"), ("term", "Terminal and running app", "on atlas only", "wn")]])
    ck = card("Checks", '<span class="m">None run yet. #43 has not reached Testing.</span>')
    rightc = f'<div class="col g12" style="width:380px;flex:none"><section class="sec">{hd("What this Mac has, and what it does not")}{rows}</section>{ck}</div>'
    body = (f'<div class="pane">{head("Table plan drag", tag("Building", "a") + size("Large") + "<span>as of 10:20</span>")}{top}'
            f'<div class="row top" style="gap:28px">{left}{rightc}</div></div>')
    main = page_tab("#43 Table plan drag", "doc") + body
    thread = (
        msg("L", "08:58", f'{at("Builder-3")} Please build moving a table by dragging it on the floor plan. The brief and the design are attached.',
            below=attach("design", "floor-plan-drag.png", "From the Designer") + delivery("B3", "picked", "08:58").replace(ic("spin", 12), ic("clock", 12)))
        + activity("Builder 3 worked 1 h 4 min")
        + msg("B3", "10:02", "Dragging works with a mouse and by touch. Next I am adding a way to do it with the keyboard.",
              below=attach("shot", "floor-plan.png", "Table 7 on its way to the window"))
        + activity("Builder 3 worked 18 min, up to 10:20")
        + event("<b>Last received from atlas</b> · 10:20")
    )
    off = ib("send", "Send. Off until atlas answers", size=24, extra=' disabled style="opacity:.45"')
    cmp_ = composer("<b>Everyone on #43</b>", "Write now, send later. Your draft is kept on this Mac.").replace(ib("send", "Send", size=24), off)
    why = f'<div class="row g6 s wn" style="padding:0 14px 6px;flex:none">{ic("warn", 14)}<span>Sending is off until atlas answers.</span></div>'
    right = panel(title("#43", "Table plan drag"), thread, tools=TOOLS,
                  facts=tag("Building", "a") + size("Large") + '<span class="nw">as of 10:20</span>',
                  people=people_bar([("L", "not known"), ("B3", "not known"), ("D", "not known")]), foot=why + cmp_)
    pl = place("#42 Finish mobile checkout", "unk", href="TaskReturn.dc.html") + place("#44 Payment recovery", "unk", href="Board.dc.html")
    a = dict(places=pl, right_on="task", lost=True, factory="At 10:20: 3 building · 1 testing · 1 needs you", res="")
    return app(main, right, **{**a, **kw})


SCREENS = [
    S("TaskGrant", "6. Extra access: asked and granted inside the task", grant(), "task"),
    S("TaskPassed", "7. Done: the candidate is proved, then the integrated result", passed(), "task"),
    S("TaskHistory", "8. History: every step, and what changed between A and B", history(), "task"),
    S("TaskPlanned", "Clicking a Planned card: the brief", planned(), "task"),
    S("TaskDone", "Clicking a Done card: the accepted version", done(), "task"),
    S("TaskUnavailable", "When the workspace cannot be opened", unavailable(), "task"),
]
