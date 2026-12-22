"""Remember, learn and reclaim: links, the owner's own edits, search, cleanup, retrospective, skills.
Sample project: Table for Two. Links and ManualEdits are on the day of #42 (22 Dec); the rest is two days later (24 Dec)."""
from kit import *

use(TFT)

EXTRA_CSS = r"""
.mem-rel{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--f2);white-space:nowrap}
.mem-rel b{color:var(--fg);font-weight:600}
.mem-ln{height:1px;background:var(--f3);flex:1;min-width:12px}
.mem-cen{border-radius:8px;box-shadow:inset 0 0 0 2px var(--ac);padding:12px;display:flex;flex-direction:column;gap:12px;font-size:12px;line-height:17px;min-width:0}
.mem-hit{background:var(--bwn);color:var(--fg);box-shadow:0 0 0 1px var(--bdwn);border-radius:2px}
.mem-r{display:flex;gap:8px;width:100%;padding:8px 10px;border-radius:6px;font-size:12px;line-height:17px;align-items:flex-start}
.mem-r:hover{background:var(--hv)}.mem-r.on{background:var(--sel)}
.mem-r .mem-q{color:var(--fg);display:block}.mem-r .mem-w{color:var(--f2);font-size:11px;display:block}
.mem-r.on .mem-w{color:var(--fg)}
.mem-focus{border-radius:8px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ac);padding:10px}
.mem-sk{display:grid;grid-template-columns:minmax(0,1fr) 124px 132px 106px;gap:12px;align-items:center;padding:6px 10px;font-size:12px;line-height:17px}
.mem-sk+.mem-sk{border-top:1px solid var(--bd)}
.mem-box{border-radius:6px;background:var(--el);padding:8px 10px;display:flex;flex-direction:column;gap:5px}
.mem-warn{border-radius:8px;background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn);padding:8px 10px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}
.mem-kv dl{margin:0}
.mem-side{flex-wrap:nowrap}.mem-side svg{align-self:flex-start;margin-top:2px}
.mem-dd{display:inline-flex;align-items:center;justify-content:space-between;gap:6px;height:24px;width:100%;padding:0 8px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--ce);background:var(--is);font-size:12px;white-space:nowrap}
"""

BR42 = "factory/42-mobile-checkout"
FILES = [("PayFooter.tsx", False)]
PL42 = place("#42 Finish mobile checkout", "run", on=True) + place("#44 Payment recovery", "run", href="Board.dc.html")

DAY1 = dict(factory="Factory running · 3 building · 1 testing · 1 needs you", needs=1,
            res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $23 of $60")
DAY3 = dict(factory="Factory running · 2 building · 1 testing · nothing needs you", needs=0,
            res="CPU 4 of 8 · Memory 9 of 16 GB · Disk 17 of 40 GB · $34 of $60")


def facts(col, cand, since, extra=""):
    return (tag(col, "a") + (tag(cand, "q") if cand else "") + size("Medium") + prio("High")
            + f'<span class="nw">{since}</span>' + extra)


def title42():
    return '<span class="m" style="font-weight:400">#42</span> Finish mobile checkout'


def tools(link_on=False):
    return ib("clock", "History of this task", size=24) + ib("link", "Linked work", on=link_on, size=24) + ib("dots", "More", size=24)


def tabs_with(on, files, icons):
    """tabs(), with an icon that fits a tab that is not a code file. icons: {tab name: icon}."""
    t = tabs(on, files)
    for name, icon in icons.items():
        t = t.replace(ic("code", 14) + name, ic(icon, 14) + name)
    return t


SELR = ' style="background:var(--sel)"'


def lk(text, href="#"):
    return f'<a class="lk" href="{href}">{text}</a>'


# ---------------------------------------------------------------- 1. Links
def links(**kw):
    def rel(words, side):
        ln = '<span class="mem-ln" style="{}"></span>'
        if side == "l":
            return f'<div class="mem-rel"><span>{words}</span>{ln.format("margin-right:-20px")}</div>'
        return f'<div class="mem-rel">{ln.format("margin-left:-20px;flex:none;width:32px")}<span>{words}</span></div>'

    def head(t, sub):
        return f'<div class="bh" style="height:20px"><h2>{t}</h2><span>{sub}</span></div>'

    before = (head("Before", "what #42 builds on")
              + '<div class="col g6">' + rel("<b>planned in</b>", "l")
              + f'<a class="kc" href="PlanTalk.dc.html"><div class="kh">{ic("chat", 14, "color:var(--f2)")}<span class="kn">Talk with the Lead</span></div>'
                '<b class="ktl">Mobile checkout: layout and six checks</b><span class="kl">You approved the plan here. The checks were locked.</span></a></div>'
              + '<div class="col g6">' + rel("<b>depends on</b>", "l")
              + kcard("#41", "Booking form", "Done · Version 6. Gives checkout the booking.", sz="Medium", href="#")
              + f'<div class="row g6 s" style="padding-left:10px">{ic("branch", 12, "color:var(--f2)")}<span>{lk("#52")} Staff view of the day <b class="b">depends on</b> #41 too</span></div></div>')
    centre = (head("#42 Finish mobile checkout", "")
              + '<div class="mem-cen" style="flex:1">'
              + f'<div class="col g6">{hd("Stays on this card")}'
                f'<div class="row g6">{tag("Round 1")}<span>Candidate A, sent back 10:14</span></div>'
                f'<div class="mem-box"><div class="row g6">{av("T1", True)}<span>“The footer covers Pay at 375 px.”</span></div>'
                f'<span class="m">Same result, one correction. The comment became the next round, not a new task.</span></div>'
                f'<div class="row g6">{tag("Round 2", "a")}<span>Builder 1 is on it since 10:16</span></div></div>'
              + f'<div class="col g6">{hd("Merged into this card")}'
                f'<div class="mem-box"><div class="row g6"><span class="m">#49</span><b class="b grow">Pay hidden on small phones</b></div>'
                f'<span><b class="b">duplicate</b> of #42, found by Tester 2. Their message now sits in this conversation.</span>'
                f'<div class="row">{btn("Undo the Merge", "sc", small=True)}</div></div></div>'
              + '</div>')
    after = (head("After", "what came out of #42")
             + '<div class="col g6">' + rel("<b>child</b> · <b>discovered during</b>", "r")
             + kcard("#48", "Regression test: Pay stays visible with the keyboard open", "Approved by the Lead, inside your goal.", sz="Small", tags=tag("Planned", "q"), href="#") + '</div>'
             + '<div class="col g6">' + rel("<b>related</b>", "r")
             + kcard("#51", "Single-page checkout", "A different outcome. The Lead planned it for after the release.", sz="Large", tags=tag("Planned", "q"), href="TaskScope.dc.html") + '</div>'
             + f'<div class="col g6">{rel("<b>regression of</b>", "r")}'
               + ghost("None. If #42 breaks later, the new task is linked here.") + '</div>')
    grid = (f'<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.12fr) minmax(0,1fr);gap:20px">'
            f'<div class="col g12">{before}</div><div class="col g12">{centre}</div><div class="col g12">{after}</div></div>')
    ch = '<button class="lk" style="align-self:flex-start">Change</button>'
    def hrow(t):
        return f'<div class="row top"><span class="grow">{t}</span>{ch}</div>'
    log = ('<div class="sec"><div class="row"><h3 class="hd grow">Who linked what</h3><span class="m t">Every link shows on both tasks. Changing one keeps the earlier link in this list.</span></div>'
           + hist([("10:33", "L", hrow("Added #51 as <b class=\"b\">related</b>, from your question about one page. Planned for after the release.")),
                   ("10:20", "L", hrow("Merged #49 as a <b class=\"b\">duplicate</b> and told Tester 2.")),
                   ("10:17", "L", hrow("Made #48 a <b class=\"b\">child</b> of #42, from Tester 1’s failed check.")),
                   ("08:36", "L", hrow("Linked the plan talk and #41 as a <b class=\"b\">dependency</b>, when you approved the plan."))]) + '</div>')
    main = (tabs_with("Links of #42", FILES + [("Links of #42", False)], {"Links of #42": "link"})
            + f'<div class="pane" style="gap:20px">{grid}{log}</div>')

    menu = ('<div class="menu" role="menu" style="position:relative;margin:-4px 0 0 28px;align-self:flex-start;width:308px">'
            f'<button class="mi" role="menuitem">{ic("chat", 14)}Reply</button>'
            f'<button class="mi on" role="menuitem">{ic("link", 14)}Make This a Linked Task{kbd("↩")}</button>'
            f'<button class="mi" role="menuitem">{ic("doc", 14)}Copy Link to This Message</button>'
            '<span class="mh2" style="border-top:1px solid var(--bd);margin-top:4px;padding-top:6px;line-height:15px">No form. The Lead writes the title and checks, and links it as “discovered during #42”.</span></div>')
    picked = (f'<div class="msg" style="border-radius:8px;background:var(--el);margin:0 -8px;padding:6px 8px">{av("B1", live=True)}<div class="mb"><div class="mh"><b>Builder 1</b><span>10:35</span><span class="grow"></span></div>'
              '<p>The Terms link in the footer opens a page that does not exist yet. That is not part of #42, so I left it alone.</p></div>'
              f'{ib("dots", "More for this message", on=True, size=24)}</div>')
    thread = (msg("T1", "10:14", f'Five of six passed. {at("Builder-1")} The footer covers Pay at 375 px. Recording attached.',
                  below=delivery("B1", "picked", "10:16"))
              + event("<b>Round 2</b> · back in Building")
              + msg("You", "10:31", "Could we redesign the whole checkout as one page?")
              + msg("L", "10:33", f'That is a different outcome from #42, so I made it a linked task: {lk("#51 Single-page checkout", "TaskScope.dc.html")}. '
                    "It is planned for after the release. The footer fix continues.")
              + picked + menu)
    right = panel(title42(), thread, facts=facts("Building", "Round 2", "20 min in Building"), tools=tools(True), end=False,
                  people=people_bar([("L", "idle"), ("B1", "working"), ("T1", "idle"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #42</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, branch=BR42, worktree=True, places=PL42, right_on="task", **{**DAY1, **kw})


# ---------------------------------------------------------------- 2. ManualEdits
def manual_edits(**kw):
    def filerow(name, path, n, on=False):
        return (f'<button class="rowb {"on" if on else ""}" style="margin:0 6px;font-size:12px">{ic("code", 14, "color:var(--f2)")}<span class="nw">{name}</span>'
                f'<span class="m t el grow">{path}</span><span class="m t nw">{n}</span></button>')
    left = left_panel("Commit", (
        f'<div class="col g2"><div class="row g6" style="padding:4px 14px"><b class="b">#42</b><span class="m t grow">this worktree</span>{tag("Round 2", "a")}</div>'
        + filerow("PayFooter.tsx", "src/checkout", "+2 −2", on=True) + filerow("PayFooter.css", "src/checkout", "+1 −1")
        + '<p class="m t" style="padding:4px 14px 0">Your edits belong to #42 because you made them in its worktree.</p></div>'
        + '<div style="height:1px;background:var(--bd);margin:12px 0 8px"></div>'
        + f'<div class="col g2"><div class="row g6" style="padding:4px 14px"><b class="b grow">Unassigned edits · 1 file</b>{tag("Draft", "q")}</div>'
        + '<p class="m t" style="padding:0 14px 4px">On main, in no task</p>'
        + filerow("MenuList.css", "src/menu", "+4 −1")
        + '<div class="col" style="padding:10px 14px 0;gap:8px;font-size:12px;line-height:17px">'
          '<b class="b">Where does this edit belong?</b>'
        + '<div class="col g2">' + btn("Attach to #46", "p").replace('class="btn', 'style="align-self:flex-start;min-width:132px" class="btn') + '<span class="m t">Suggested. #46 Phone layout polish changes the same list.</span></div>'
        + '<div class="col g2">' + btn("Make It a Task").replace('class="btn', 'style="align-self:flex-start;min-width:132px" class="btn') + '<span class="m t">The Lead writes the title and checks from your diff.</span></div>'
        + '<div class="col g2">' + btn("Leave It").replace('class="btn', 'style="align-self:flex-start;min-width:132px" class="btn') + '<span class="m t">Stays a draft on main. No agent touches it.</span></div>'
        + '</div></div>'), width=290, tools=ib("dots", "More", size=24))

    def c(t):
        return esc(t)
    k = lambda t: f'<span class="k">{t}</span>'
    s = lambda t: f'<span class="st">{esc(t)}</span>'
    one = [("11", f'  {k("export function")} PayFooter({c("{ phone }: Props")}) {c("{")}', ""),
           ("12", f'    {k("return")} (', ""),
           ("13", f'−     {c("<footer className=")}{s(chr(34) + "pay-footer" + chr(34))}{c(">")}', "del"),
           ("13", f'+     {c("<footer className=")}{s(chr(34) + "pay-footer" + chr(34))}{c(" id=")}{s(chr(34) + "help" + chr(34))}{c(">")}', "add"),
           ("14", f'        {c("<span>Questions? Call {phone}</span>")}', ""),
           ("15", f'−       {c("<Link to=")}{s(chr(34) + "/terms" + chr(34))}{c(">Terms</Link>")}', "del"),
           ("15", f'+       {c("<Link to=")}{s(chr(34) + "/terms" + chr(34))}{c(">Booking terms</Link>")}', "add"),
           ("16", f'      {c("</footer>")}', ""), ("17", "    );", ""), ("18", f'  {c("}")}', "")]
    two = [("8", f'  .pay-footer {c("{")}', ""), ("9", "    position: static;", ""),
           ("10", f'−   padding: <span class="nu">8px 12px</span>;', "del"),
           ("10", f'+   padding: <span class="nu">12px 16px</span>;', "add"),
           ("11", "    justify-content: space-between;", ""), ("12", f'  {c("}")}', "")]

    def filehead(n, d):
        return (f'<div class="row g6 s" style="padding:6px 14px;background:var(--el);border-bottom:1px solid var(--bd)">{ic("code", 14, "color:var(--f2)")}'
                f'<b class="b">{n}</b><span class="m">src/checkout</span><span class="grow"></span><span class="m">{d}</span></div>')
    main = (tabs_with("Your edits", [("Your edits", False)], {"Your edits": "diff"}).replace('<span class="so"> · stage 5 of 9</span>', "")
            + f'<div class="gtb"><b class="b">Your edits in round 2</b><span class="m">2 files, +3 −3 · 10:35 to 10:37</span><span class="grow"></span>'
              f'{ib("back", "Previous change", size=24)}{ib("right", "Next change", size=24)}{btn("Undo These Edits", "gh", small=True)}</div>'
            + filehead("PayFooter.tsx", "+2 −2") + editor(one).replace('class="ed"', 'class="ed" style="flex:none"')
            + filehead("PayFooter.css", "+1 −1").replace("padding:6px 14px;", "padding:6px 14px;border-top:1px solid var(--bd);") + editor(two))

    grouped = (f'<div class="msg you">{av("You")}<div class="mb"><div class="row g6 s" style="min-height:20px"><b class="b" style="font-size:13px">You edited 2 files</b>'
               f'<span class="m t">10:37 · round 2 · +3 −3</span><span class="grow"></span><button class="lk t" aria-expanded="true">Diff is open</button></div>'
               + delivery("B1", "seen", "told at 10:37")
               + f'<div class="dl mem-side">{ic("info", 12)}<span>Grouped after you stopped typing. Nothing was asked while you typed.</span></div></div></div>')
    thread = (msg("B1", "10:18", f'{at("Designer")} Can you confirm where the payment action belongs?', below=delivery("D", "answered", "picked up 10:19"))
              + msg("D", "10:24", "Keep it below the order summary. Here is the annotated narrow layout.",
                  below=attach("design", "checkout-375-annotated.png", "2 notes on the narrow layout"))
              + msg("B1", "10:26", f'{at("Lead")} I need to edit the shared keyboard inset helper. One file, this attempt only.',
                    below=delivery("L", "answered", "10:26 · approved for this attempt"))
              + activity("Builder 1 worked 11 min · Edited 1 file")
              + grouped
              + msg("B1", "10:38", "Seen. I keep your wider footer and the “Booking terms” label. Both files stay yours; my fix goes on in "
                    '<span class="mono">keyboardInset.ts</span>.', live=True))
    right = panel(title42(), thread, facts=facts("Building", "Round 2", "22 min in Building"), tools=tools(),
                  people=people_bar([("L", "idle"), ("B1", "working"), ("T1", "idle"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #42</b>", "Message the task. Type @ to ask one person."))
    below = stepline("B1", 4, 6, "PayFooter.tsx is yours", "Builder 1 works around it until you give it back.", "yours")
    return app(main, right, left=left, left_on="commit", branch=BR42, worktree=True, places=PL42, right_on="task", below=below, **{**DAY1, **kw})


# ---------------------------------------------------------------- two days later: the window behind the search and the settings
def later_board():
    planned = kcol("Planned", "ordered by the Lead", [
        kcard("#52", "Staff view of the day", "Next. Needs the booking list from #41.", checks=("-----", "5 checks"), sz="Large", tags=tag("Next")),
        kcard("#53", "Opening hours editor", "Later, before polish.", checks=("---", "3 checks"), sz="Small", pr="Low"),
        kcard("#51", "Single-page checkout", "After the release.", sz="Large", href="TaskScope.dc.html")])
    building = kcol("Building", "2 of 3", [
        kcard("#43", "Table plan drag", "Dragging a table onto the floor plan.", who=["B3"], live="B3", since="today", sz="Large"),
        kcard("#47", "Email confirmation", "Writing the message guests get.", who=["B2"], live="B2", since="34 min", sz="Medium")], slots=(2, 3))
    testing = kcol("Testing", "1 of 2", [
        kcard("#48", "Regression test: Pay stays visible with the keyboard open", "Running on candidate A.", who=["T1"], live="T1", checks=("pr", "1 of 2 so far"), since="8 min", sz="Small")], slots=(1, 2))
    needs = kcol("Needs you", "0 of 3", [ghost("Nothing needs you.")], slots=(0, 3))
    done = kcol("Done", "10 versions", [
        kcard("#46", "Phone layout polish", "Version 10 · yesterday", who=["B1", "T2"], cost="$1.90", sz="Small"),
        kcard("#44", "Payment recovery copy", "Version 8 · 22 Dec", who=["B2", "T1"], cost="$2.75", sz="Medium"),
        kcard("#42", "Finish mobile checkout", "Version 7 · 22 Dec", who=["B1", "T1"], cost="$4.10", sz="Medium", href="TaskDone.dc.html")])
    return (tabs("work") + flow("<b>Flowing.</b> Nothing is stuck", ib("filter", "Filter the board", size=24) + ib("search", "Find a task", size=24))
            + board([planned, building, testing, needs, done]))


def later_lead(body="", rows=None):
    rows = rows or [("Now", "2 building, 1 in testing."), ("Since", "Since yesterday 17:30: #46 is done."), ("Next", "#52 Staff view of the day."),
                    ("Watch", "Nothing."), ("Needs you", "Nothing. The Lead settled 6 requests since yesterday.")]
    return panel("Lead", briefing(rows, "Updated 09:05") + body, tools=btn("Pause the factory", "gh", icon="pause", small=True) + ib("clock", "Earlier conversations", size=24),
                 foot=composer("<b>Lead</b>", "Ask about anything the team is doing. Asking never pauses the work."), width=360, end=False, label="Lead")


# ---------------------------------------------------------------- 3. Memory
def thumb(kind):
    """The checkout at half size, as the still of a recording or a screenshot."""
    over = (f'<span class="pill" style="left:8px;bottom:8px;padding:2px 8px;font-size:11px">{ic("play", 12)}0:41 of 0:52</span>' if kind == "clip"
            else '<span class="pill" style="left:8px;bottom:8px;padding:2px 8px;font-size:11px">Screenshot at 0:41</span>')
    lab = "Play the recording from 0:41" if kind == "clip" else "Open the screenshot"
    return (f'<button aria-label="{lab}" title="{lab}" style="position:relative;width:166px;height:188px;flex:none;border-radius:6px;overflow:hidden;background:var(--el);box-shadow:inset 0 0 0 1px var(--ce)">'
            f'<span style="position:absolute;left:8px;top:8px;width:300px;transform:scale(.5);transform-origin:0 0;display:block">{checkout("A").replace("<div", "<span").replace("</div>", "</span>")}</span>{over}</button>')


def memory(**kw):
    H = '<span class="mem-hit">footer</span>'
    Hc = '<span class="mem-hit">Footer</span>'

    def res(who, quote, where, on=False, extra="", icon=None):
        a = av(who, True) if who else f'<span class="av s sys">{ic(icon, 11)}</span>'
        cur = ' aria-current="true"' if on else ""
        return (f'<button class="mem-r {"on" if on else ""}"{cur}>{a}<span class="grow"><span class="mem-q">{quote}</span><span class="mem-w">{where}</span>{extra}</span></button>')
    results = (
        res("T1", f"The {H} covers Pay at 375 px. Recording attached.", "Tester 1 · #42 Finish mobile checkout · 22 Dec, 10:14", on=True)
        + res("T1", f"At 375 px the {H} is fixed to the bottom and covers Pay.", "Tester 1, answering you · #42 · 22 Dec, 10:09")
        + res("D", f"{Hc} scrolls, never fixed", "Designer · checkout-375-annotated.png · #42 · 22 Dec, 10:24")
        + res("B2", f"The {H} uses the same spacing as the header now.", "Builder 2 · #38 Home page · 19 Dec, 15:20",
              extra=f'<span class="row g6" style="margin-top:3px">{tag("Replaced later", "q")}<span class="mem-w">Builder 1 took over #38 on 20 Dec</span></span>')
        + res(None, f"Add site {H} with phone number", "Commit on main · 3 Dec, before the factory", icon="commit",
              extra=f'<span class="row g6" style="margin-top:3px">{tag("Partial history", "w")}<span class="mem-w">Rebuilt from Git. No transcript exists.</span></span>'))
    filt = "".join(f'<button class="chip f">{ic(i, 14)}{t}{ic("chev", 12)}</button>' for i, t in
                   [("board", "Any task"), ("user", "Anyone"), ("clock", "Any time"), ("flag", "Any version")])

    def jump(icon, t, sub, href="#"):
        return f'<a class="att" style="flex:1;align-self:stretch" href="{href}">{ic(icon, 14, "color:var(--f2)")}<span class="col" style="min-width:0"><b style="font-weight:400;color:var(--fg)">{t}</b><span class="nw">{sub}</span></span></a>'
    preview = (
        f'<div class="row g6" style="padding:10px 16px;border-bottom:1px solid var(--bd)"><span class="m">#42</span><b class="b">Finish mobile checkout</b>{tag("Done", "g")}<span class="grow"></span><span class="m s">Version 7 · 22 Dec</span></div>'
        '<div class="col g12" style="flex:1;min-height:0;overflow:hidden;padding:12px 16px">'
        + msg("B1", "22 Dec, 09:58", f'{at("Tester")} Candidate A is ready. Please verify the narrow layout and payment recovery.')
        + '<div class="mem-focus">'
        + msg("T1", "22 Dec, 10:14", f'Five of six passed. {at("Builder-1")} The {H} covers Pay at 375 px. Recording attached.',
              below=f'<div class="row" style="margin:4px 0 2px">{thumb("clip")}{thumb("shot")}</div>' + delivery("B1", "answered", "picked up 10:16"))
        + '</div>'
        + msg("B1", "22 Dec, 10:41", f'{at("Tester-1")} Candidate B is ready for another run.')
        + f'<div class="col g6">{hd("From this exchange")}<div class="row">'
        + jump("list", "Transcript", "Tester 1, 09:59 to 10:14") + jump("diff", "Diff A to B", "3 files, +41 −17")
        + jump("check", "Run on A", "5 of 6 passed") + jump("flag", "Version 7", "main at e2b7a90", "TaskDone.dc.html") + '</div></div></div>')
    pop = ('<div class="dlg" role="dialog" aria-label="Search Everywhere" style="width:1080px;max-width:calc(100% - 24px);height:690px;top:64px;background:var(--is)">'
           '<div class="row g4" style="padding:8px 12px 4px" role="tablist">'
           + "".join(f'<button class="tab {"on" if t == "History" else ""}" role="tab" aria-selected="{"true" if t == "History" else "false"}">{t}</button>' for t in ["All", "Files", "Symbols", "Actions", "Text", "History"])
           + f'<span class="grow"></span><span class="m s">Press Shift twice to search from anywhere</span></div>'
           + f'<div class="row" style="padding:4px 12px 10px;border-bottom:1px solid var(--bd)"><div class="fld foc" role="searchbox" aria-label="Search the history" style="flex:1;font-size:13px">{ic("search", 14, "color:var(--f2)")}<span>footer<span style="display:inline-block;width:1px;height:14px;background:var(--fg);vertical-align:-2px;margin-left:1px"></span></span></div>{filt}</div>'
           + '<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">'
           + f'<div class="col g2" style="width:420px;flex:none;border-right:1px solid var(--bd);padding:8px"><span class="hd" style="padding:2px 10px 4px">5 results, best match first</span>{results}</div>'
           + f'<div class="col grow">{preview}</div></div>'
           + f'<div class="row" style="padding:10px 16px;border-top:1px solid var(--bd);background:var(--el)"><span class="m s grow">Worktree tft-42 was cleaned up on 23 Dec. Everything above was kept.</span>'
           + btn("Recreate the Workspace", "sc", href="Restore.dc.html", key="⌘↩") + btn("Open the Task", "p", href="TaskDone.dc.html", key="↩") + '</div></div>')
    return app(later_board(), later_lead(), places=place("#43 Table plan drag", "run"), right_on="lead", overlay=pop, **{**DAY3, **kw})


# ---------------------------------------------------------------- 4. Restore
def restore(**kw):
    def step(state, t, r):
        return (state, t, r)
    steps = checks([step("p", "Version 7 checked out at <span class=\"mono\">e2b7a90</span>", "09:16"),
                    step("p", "Branch and open files put back", "09:16"),
                    step("p", "Conversation, proof and transcripts in place", "never removed"),
                    step("u", '<b class="b">Dependencies are not installed</b>', "09:17")])
    made = card("Workspace for #42 recreated in 40 seconds", steps
                + f'<div class="mem-warn" style="margin-top:4px"><span>The package registry could not be reached from atlas. You can read and edit the code now. Running the page needs the install.</span>'
                  f'<div class="row g6">{btn("Retry the Install", "p", icon="restart", small=True)}<span class="m">Tried once, at 09:17</span></div></div>', icon="restart")

    def ln(icon, col, t, why, r=""):
        return f'{ic(icon, 14, f"color:var(--{col})")}<span class="nw" style="width:212px;flex:none">{t}</span><span class="m grow">{why}</span><span class="nw m">{r}</span>'
    receipt = ('<section class="col g12"><div class="row" style="align-items:baseline"><h2 class="b" style="font-size:15px">Cleanup, 23 Dec at 02:10</h2><span class="m grow">1.3 GB freed. Nothing was lost.</span>'
               '<button class="lk s">Earlier cleanups</button></div>'
               + f'<div class="col g6">{hd("Reclaimed")}' + lst([ln("archive", "f2", "Worktree tft-42", "#42 is done and Version 7 holds all of its files", "1.3 GB")]) + '</div>'
               + f'<div class="col g6">{hd("Kept from #42")}' + lst([
                   ln("check", "ok", "Conversation", "Every message, from 09:12 to 10:58"),
                   ln("check", "ok", "Proof", "2 recordings, the screenshot, the measurements"),
                   ln("check", "ok", "Transcripts", "Lead, Builder 1, Tester 1, Designer"),
                   ln("check", "ok", "Version 7", "The recovery point on main")]) + '</div>'
               + f'<div class="col g6">{hd("Left alone")}' + lst([
                   ln("lock", "f2", "Worktree tft-43", "Builder 3 has uncommitted work in it"),
                   ln("lock", "f2", "Worktree tft-46", "You edited a file in it"),
                   ln("lock", "f2", "Shared dependency cache", "In use by 2 worktrees")]) + '</div>'
               + f'<div class="row g6 s">{ic("restart", 14, "color:var(--f2)")}<span><b class="b">03:05 atlas restarted.</b> One message on #43 was waiting for Tester 2. It was delivered by itself at 03:07, once.</span></div></section>')
    main = (tabs_with("Cleanup, 23 Dec", FILES + [("Cleanup, 23 Dec", False)], {"Cleanup, 23 Dec": "archive"})
            + note("You are in the recreated worktree for #42, at Version 7.", "info", btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True))
            + f'<div class="pane" style="gap:24px">{made}{receipt}</div>')
    thread = (msg("B1", "22 Dec, 10:41", f'{at("Tester-1")} Candidate B is ready for another run.',
                  below=attach("diff", "Candidate B", "c81d4b7 · 3 files, +41 −17"))
              + msg("T1", "22 Dec, 10:55", "Six of six passed. Here is the proof.",
                    below=attach("clip", "Recording of candidate B", "0:38 · layout shift 0.02", "TaskPassed.dc.html"))
              + event("<b>Version 7</b> · main at e2b7a90 · 22 Dec, 10:58")
              + event("Worktree reclaimed · 23 Dec, 02:10")
              + event("<b>You recreated the workspace</b> · 24 Dec, 09:16"))
    fct = tag("Done", "g") + tag("Version 7", "q") + size("Medium") + '<span class="nw">1 h 46 min</span><span class="nw">$4.10</span>'
    right = panel(title42(), thread, facts=fct, tools=tools(),
                  people=people_bar([("L", "idle"), ("B1", "idle"), ("T1", "on #48"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #42</b>", "Ask about #42. A new request becomes a linked follow-up."))
    pl = place("#42 Finish mobile checkout", "done", on=True) + place("#43 Table plan drag", "run")
    return app(main, right, branch=BR42, worktree=True, places=pl, right_on="task", **{**DAY3, **kw})


# ---------------------------------------------------------------- 5. Retro
def retro(**kw):
    T42 = lk("#42", "TaskHistory.dc.html")

    def bar(label, val, pct, kind, tasks):
        return (f'<div style="display:grid;grid-template-columns:116px 1fr 70px;gap:8px;align-items:center"><span>{label}</span>{meter(pct, kind)}<span class="nw" style="text-align:right">{val}</span></div>')

    def block(title, body):
        return f'<section class="col g6 s" style="line-height:17px">{hd(title)}{body}</section>'
    evidence = (
        block("Where the time went", bar("Building", "7 h 40 min", 100, "", "") + bar("Testing", "2 h 10 min", 28, "", "")
              + bar("Waiting for a Tester", "52 min", 11, "wn", "") + bar("Fixing returns", "41 min", 9, "wn", "")
              + f'<span class="m">The waits were on {lk("#44")} and {lk("#46")}: both Testers were busy. The return was {T42}.</span>')
        + block("Sent back, and why", f'<div class="row g6 top">{ic("undo", 14, "margin-top:1px")}<span>{T42} once: <b class="b">layout at 375 px</b>. The footer covered Pay. 41 minutes from the failed check to six of six.</span></div>'
                '<span class="m">The other six tasks passed on their first run.</span>')
        + block("Found too late", f'<div class="row g6 top">{ic("warn", 14, "margin-top:1px")}<span>{lk("#40 Menu page")} was accepted with slow photos. {lk("#45")} fixed them a day later. #40 had no check for loading time.</span></div>')
        + block("How the model choices worked out", table(["Work", "Model", "Tasks", "Sent back"], [
            ["Medium tasks", "Sonnet 5.6, high effort", f'{lk("#40")} {lk("#41")} {T42} {lk("#44")}', "1"],
            ["Small tasks", "Sonnet 5.6, medium effort", f'{lk("#38")} {lk("#45")} {lk("#46")}', "0"]], right=(3,))
            + '<span class="m">Too few tasks to change anything yet.</span>'))

    def prop(n, title, body, src, first=False):
        return (f'<div class="card" style="gap:6px;padding:10px 12px{";box-shadow:inset 0 0 0 1px var(--ac)" if first else ""}"><div class="row g6 top"><span class="m" style="font-size:13px">{n}</span><b class="b" style="font-size:13px;line-height:18px">{title}</b></div>'
                f'{body}<div class="row g6">{btn("Approve", "p" if first else "sc", small=True)}{btn("Decline", "gh", small=True)}<span class="grow"></span><span class="m t">From {src}</span></div></div>')
    props = ('<div class="row" style="align-items:baseline"><h2 class="b" style="font-size:13px">Three proposals</h2><span class="m s">Each becomes a linked task only if you approve it.</span></div>'
             + prop(1, "Run a 375 px check on every checkout change", '<span>The Builder runs it before asking for a Tester. On #42 it would have caught the footer before Testing and <b class="b">saved one return, 41 minutes</b>.</span>', T42, True)
             + prop(2, "Add a loading time check to every page with photos", '<span>It would have caught the slow menu photos before #40 was accepted.</span>', lk("#40") + ", " + lk("#45"))
             + prop(3, "Keep one Tester free while a High card is being built", '<span>It would have removed most of the 52 minutes of waiting.</span>', lk("#44") + ", " + lk("#46"))
             + f'<div class="col g6" style="margin-top:6px">{hd("An earlier proposal, and what it did")}'
             + card("Compare every checkout change at 1280 px", '<span>Approved 14 Dec. Since it was added: <b class="b">4 checkout tasks, 0 layout returns</b> at that width. The return on #42 was at 375 px, which it does not cover.</span>'
                    f'<div class="row g6">{btn("Keep It", "sc", small=True)}{btn("Remove It", "gh", small=True)}<span class="grow"></span><span class="m t">Sample figures</span></div>', kind="okc", icon="check")
             + '</div>')
    main = (tabs("plan")
            + f'<div class="gtb">{seg([("Plan", "PlanTalk.dc.html"), "Retrospective"], 1, "Plan or retrospective")}<b class="b" style="margin-left:6px">Build, 18 to 24 Dec</b><span class="m">7 tasks done · asked for by you, 09:20</span><span class="grow"></span><span class="m">Sample figures</span></div>'
            + f'<div class="pane two"><div class="col" style="flex:1;min-width:0;gap:22px">{evidence}</div><div class="col g12" style="flex:1.12;min-width:0">{props}</div></div>')
    body = (msg("You", "09:20", "How is the Build stage going? What should we do differently?")
            + msg("L", "09:22", "The review is in the Plan tab. Seven tasks are done and one was sent back. Waiting for a Tester cost more time than fixing.")
            + msg("L", "09:22", "I would start with the 375 px check. It is small, and the same idea already works at 1280 px.",
                  below=f'<div class="dl mem-side">{ic("info", 12)}<span>The next review comes at the end of Build, or when you ask.</span></div>'))
    right = panel("Lead", body, tools=btn("Pause the factory", "gh", icon="pause", small=True) + ib("clock", "Earlier conversations", size=24),
                  foot=composer("<b>Lead</b>", "Ask about anything the team is doing. Asking never pauses the work."), width=360, end=False)
    return app(main, right, places=place("#43 Table plan drag", "run"), right_on="lead", **{**DAY3, **kw})


# ---------------------------------------------------------------- 6 and 7. Skills, in Settings
NAV = ["Appearance", "Editor", "Version Control", "Agents", "  Providers", "  Coding Agents", "  Swarm", "  Permissions", "  Rules & Memory", "  Skills",
       "  MCP", "  Agent Plugins", "  Automations", "  Observability", "Software Factory"]


def in_settings(content, footer="", **kw):
    dlg = settings("Settings", [esc(n) for n in NAV], "Skills", content, footer, width=1080, height=740)
    return app(later_board(), later_lead(), places=place("#43 Table plan drag", "run"), right_on="lead", overlay=dlg, **{**DAY3, **kw})


def skills_view(**kw):
    def mode(m, name):
        return f'<button class="mem-dd" aria-label="Mode of {name}: {m}">{m}{ic("chev", 12, "color:var(--f2)")}</button>'

    def row(name, line, src, who, m, extra="", sel=False):
        nm = f'<a class="b lk" href="SkillUpdate.dc.html">{name}</a>' if sel else f'<b class="b">{name}</b>'
        return (f'<div class="mem-sk"{SELR if sel else ""}><div class="col" style="min-width:0"><span>{nm}</span><span class="m">{line}</span>{extra}</div>'
                f'<span class="m">{src}</span><span>{who}</span>{mode(m, name)}</div>')

    def group(title, sub, rows):
        return (f'<section class="col g6"><div class="row" style="align-items:baseline"><h3 class="b">{title}</h3><span class="m s grow">{sub}</span></div>'
                f'<div class="lst">{rows}</div></section>')
    head = '<div class="mem-sk hd" style="padding:4px 10px"><span>Skill</span><span>Source</span><span>Used by</span><span>Mode</span></div>'

    def choice(path, text):
        return (f'<div class="row s" style="line-height:17px"><span class="mono" style="width:150px;flex:none">{path}</span><span class="grow">{text}</span>'
                f'{btn("Open SKILL.md", "gh", small=True)}{btn("Use This One", "sc", small=True)}</div>')
    clash = (f'<div class="mem-warn"><div class="row g6 b">{ic("warn", 14)}<span>Two different skills are named “verify”. Which one should the team use?</span></div>'
             + choice(".agents/skills", "Runs the tests and checks the types") + choice(".claude/skills", "Runs the tests only")
             + '<span class="m">You choose once, for every worktree. Until then no agent gets either.</span></div>')
    off = f'<span class="row g4 wn" style="align-items:flex-start">{ic("off", 12, "margin-top:3px")}<span>Codex cannot use this skill. It reads its own copy, which may be older. Tasks that need it go to Claude.</span></span>'
    project = group("Table for Two", "shared by all worktrees of this project",
                    head + row("mobile-layout-check", "Measures a page at phone widths and records the proof.", ".agents/skills", "Testers", "Auto", sel=True)
                    + row("guest-copy", "The wording rules for messages guests read.", ".claude/skills", "Builders, Designer", "Auto")
                    + row("booking-data", "Fills the database with sample bookings.", ".agents/skills", "Builders, Testers", "Slash only", extra=off))
    personal = group("Your library", "yours, on every project",
                     row("plain-words", "Short, plain sentences in everything the team writes.", "Installed by you", "Everyone", "Auto")
                     + row("pr", "Writes the text of a pull request.", "Installed by you", "Lead", "Slash only")
                     + row("tidy-imports", "Sorts imports in the files you name.", "Installed by you", "Nobody", "Off"))
    folders = ", ".join(f"{d}/skills" for d in [".agents", ".openidea", ".claude", ".github", ".codex", ".cursor"])
    content = (f'<div class="row"><h2 class="b" style="font-size:15px">Skills</h2><span class="grow"></span><div class="fld" role="searchbox" aria-label="Find a skill" style="width:200px;color:var(--f3)">{ic("search", 14)}Find a skill</div>'
               f'{btn("Install Skill…", "sc")}{btn("Open SKILL.md", "sc")}</div>'
               + clash + project
               + f'<span class="m t" style="margin-top:-6px">Looked in {folders}</span>' + personal)
    return in_settings(content, **kw)


def skill_update(**kw):
    k = lambda t: f'<span class="k">{t}</span>'
    diff = [("12", "  ## Widths to measure", ""),
            ("13", "− - 375 px", "del"),
            ("13", "+ - 375 px, with the keyboard closed and open", "add"),
            ("14", "+ - 320 px", "add"),
            ("15", "  - 768 px", ""), ("", "  …", ""),
            ("21", "+ Fail if a fixed bar covers a button.", "add")]
    changed = (f'<section class="col g6"><div class="row g6"><h3 class="b grow">What changed since version 3</h3><button class="lk s">Full diff</button></div>'
               f'<div class="lst"><div class="row g6 s" style="padding:6px 10px;border-bottom:1px solid var(--bd)">{ic("doc", 14, "color:var(--f2)")}<b class="b grow">SKILL.md</b><span class="m">+3 −1</span></div>'
               + editor(diff).replace('class="ed"', 'class="ed" style="flex:none;font-size:12px;line-height:20px"') + '</div>'
               '<span class="m s">No new scripts, tools or network access.</span></section>')

    def wt(name, who, icon, col, state):
        return f'<span style="width:76px;flex:none">{name}</span><span class="m grow">{who}</span>{ic(icon, 14, f"color:var(--{col})")}<span class="nw">{state}</span>'
    where = (f'<section class="col g6"><h3 class="b">Where it applies</h3>'
             + lst([wt("main", "new work starts here", "check", "ok", "Version 4"), wt("tft-43", "Builder 3", "check", "ok", "Version 4"),
                    wt("tft-47", "Builder 2", "check", "ok", "Version 4"), wt("tft-48", "Tester 1, in a run", "spin", "ac", "Finishes on version 3")])
             + '<span class="m s">All worktrees switched together. A task that was already running finishes on the version it started with, and says so.</span></section>')
    vers = (f'<section class="col g6"><h3 class="b">Versions</h3>'
            + table(["Version", "Digest", "In use", "Runs", ""], [
                [f'<b class="b">4</b> {tag("Current", "g")}', '<span class="mono">b61f0e2</span>', "since 24 Dec, 09:02", "0", ""],
                ['<b class="b">3</b>', '<span class="mono">4e7a09c</span>', "17 to 24 Dec", "5", '<button class="lk">Compare</button>'],
                ['<b class="b">2</b>', '<span class="mono">d20c5b8</span>', "15 to 17 Dec", "2", '<button class="lk">Compare</button>']], right=(3, 4)) + '</section>')
    run = (f'<section class="col g6 mem-kv"><h3 class="b">A past run keeps its own record</h3>'
           + card("Tester 1 on #42, candidate B", kv([("When", "22 Dec, 10:55"), ("Result", "Six of six passed"),
                                                     ("Skill used", '<b class="b">mobile-layout-check, version 3</b> · <span class="mono">4e7a09c</span>')])
                  + '<span class="m">The update did not change this record.</span>', icon="check",
                  foot=btn("Open the Run", "sc", href="TaskPassed.dc.html", small=True) + btn("Open SKILL.md as It Was", "gh", small=True)) + '</section>')
    content = (f'<div class="row"><a class="chip c" href="SkillsView.dc.html" style="margin-left:-6px">{ic("back", 14)}Skills</a><h2 class="b" style="font-size:15px">mobile-layout-check</h2><span class="m s grow">Table for Two · .agents/skills · used by Testers</span>'
               f'{btn("Open SKILL.md", "sc")}</div>'
               f'<div class="card okc" style="flex-direction:row;align-items:center;gap:8px">{ic("check", 14, "color:var(--ok)")}<span class="grow"><b class="b">Version 4 now applies to every worktree.</b> You approved it at 09:02 today. One run is finishing on version 3.</span>'
               f'{btn("Roll Back to Version 3", "sc", icon="undo", small=True)}</div>'
               f'<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px 24px;margin-top:4px">{changed}{where}{vers}{run}</div>')
    return in_settings(content, **kw)


SCREENS = [
    S("Links", "Linked work: nothing has to be filed", links(), "memory"),
    S("ManualEdits", "Your own edits are captured too", manual_edits(), "memory"),
    S("Memory", "Two days later: one word finds the exact exchange", memory(), "memory"),
    S("Restore", "Cleanup, and getting a workspace back", restore(), "memory"),
    S("Retro", "Retrospective: evidence, then at most three proposals", retro(), "memory"),
    S("SkillsView", "One Skills view: the project's and your own", skills_view(), "memory"),
    S("SkillUpdate", "A skill changes everywhere at once, and can go back", skill_update(), "memory"),
]
