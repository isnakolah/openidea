"""An autonomous team: what the owner delegated, what the Lead decides, and what still comes to the owner.
Sample project: Table for Two, on the day of task #42."""
from kit import *

use(TFT)

BR44 = "factory/44-payment-recovery"
HOLD = "src/payments/rules/hold.ts"

EXTRA_CSS = """
.au-two{display:grid;grid-template-columns:1fr 1fr;gap:12px 28px}
.au-li{display:flex;align-items:flex-start;gap:7px;font-size:12px;line-height:17px;padding:2px 0}.au-li svg{margin-top:2px;color:var(--f2)}
.au-code{border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);overflow:hidden;flex:none;display:flex}
.au-code .ed{padding:4px 0;font-size:12px;line-height:20px}
.au-next{display:grid;grid-template-columns:48px 1fr;gap:3px 8px;border-top:1px solid var(--ce);margin-top:2px;padding-top:6px;color:var(--f2)}
.au-next a{color:var(--fg)}
.au-kv{margin:0}.au-fg{color:var(--fg)}.dot.au-w{background:var(--wn)}
.au-by{display:flex;gap:6px;align-items:flex-start}
"""


_kv, _card, _dock = kv, card, dock


def kv(pairs):
    """The kit's list without the browser's own margin above and below it."""
    return _kv(pairs).replace('class="kv"', 'class="kv au-kv"')


def _calm(h):
    """A request box whose text keeps the normal colour, with a round dot."""
    return h.replace('"card wn"', '"card wn au-fg"').replace('"dock wn"', '"dock wn au-fg"').replace("dot w", "dot au-w")


def card(*a, **k):
    return _calm(_card(*a, **k))


def dock(*a, **k):
    return _calm(_dock(*a, **k))


def mono(t):
    return f'<span class="mono">{t}</span>'


def link(n, screen):
    return f'<a class="lk" href="{screen}.dc.html">{n}</a>'


def back():
    return btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True)


def num(n, title):
    return f'<span class="m" style="font-weight:400">{n}</span> {title}'


TOOLS = ib("clock", "History of this task", size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24)
PAUSE = btn("Pause the factory", "gh", icon="pause", small=True)


def places(on="", at42="TaskReturn"):
    return (place("#42 Finish mobile checkout", "run", href=at42 + ".dc.html")
            + place("#44 Payment recovery", "run", on=on == "44", href=None if on == "44" else "GrantDenied.dc.html")
            + (place("#50 Authorise the card", "need", on=True) if on == "50" else ""))


# ---------------------------------------------------------------- the board behind, at a given minute
def c_planned(n, held=""):
    """A Planned card. held: replaces the line and adds the Held tag."""
    t, line, ck, sz, pr = {
        "#47": ("Email confirmation", "Starts when a Builder is free.", ("----", "4 checks"), "Medium", "Normal"),
        "#48": ("Regression test: Pay stays visible with the keyboard open", "Linked to #42. Approved by the Lead.", None, "Small", "Normal"),
        "#51": ("Single-page checkout", "After the release.", None, "Large", "Normal"),
        "#52": ("Staff view of the day", "After #47.", ("-----", "5 checks"), "Large", "Normal"),
        "#53": ("Opening hours editor", "Later, before polish.", ("---", "3 checks"), "Small", "Low"),
    }[n]
    tags = tag("Held", "w") if held else tag("Next") if n == "#47" else ""
    return kcard(n, t, held or line, checks=ck, sz=sz, pr=pr, tags=tags)


def c43(since):
    return kcard("#43", "Table plan drag", "Dragging a table onto the floor plan.", who=["B3"], live="B3", since=since, sz="Large")


def c44(since):
    return kcard("#44", "Payment recovery copy", "Rewording the declined-card message.", who=["B2"], live="B2", since=since, sz="Medium",
                 pr="High", href="GrantDenied.dc.html")


def c45(since, line="Measuring the menu page on a slow connection.", ck=("pr-", "1 of 3 so far")):
    return kcard("#45", "Menu photos load fast", line, who=["T2"], live="T2", checks=ck, since=since, sz="Small")


def c46(since, line="Small fixes on narrow screens."):
    return kcard("#46", "Phone layout polish", line, who=["B1"], live="B1", since=since, sz="Small", pr="Low")


def c50(since, cls="you"):
    return kcard("#50", "Authorise the card when the table is held", "Changes a payment rule. The Lead cannot approve that.", who=["L"],
                 since=since, sz="Medium", pr="High", cls=cls, href="Decision.dc.html")


DONE41 = kcard("#41", "Booking form", "Version 6 · today 08:52", who=["B2", "T1"], cost="$3.20", sz="Medium")
DONE40 = kcard("#40", "Menu page", "Version 5 · yesterday", who=["B1", "T2"], cost="$4.05", sz="Medium")
DONE38 = kcard("#38", "Home page", "Version 4 · 20 Dec", who=["B1", "T1"], cost="$2.10", sz="Small")
EARLIER = '<button class="lk s" style="align-self:flex-start">{} earlier versions</button>'
DONE = kcol("Done", "6 versions", [DONE41, DONE40, DONE38], foot=EARLIER.format(3))


def work(cols, text, dot="g", aside=1):
    right = (f'<button class="lk">Set aside: {aside}</button>' + ib("filter", "Filter the board", size=24) + ib("search", "Find a task", size=24))
    return tabs("work") + flow(text, right).replace("dot g", f"dot {dot}") + board(cols)


def lead(rows, when, body="", foot="", ask="Ask about anything the team is doing. Asking never pauses the work."):
    return panel("Lead", (briefing(rows, when) if rows else "") + body, tools=PAUSE + ib("clock", "Earlier conversations", size=24),
                 foot=foot + composer("<b>Lead</b>", ask), width=360, end=False, label="Lead")


# ---------------------------------------------------------------- 1. what was delegated
def delegation(**kw):
    """10:30. The owner looks up what they handed over. One dialog, nothing to answer."""
    def items(icon, rows):
        return "".join(f'<div class="au-li">{ic(icon, 13)}<span>{r}</span></div>' for r in rows)

    facts = kv([
        ("Goal", '<b class="b">Usable mobile checkout</b>'),
        ("Allowed areas", mono("src/checkout/**") + " and tests. " + mono("src/layout/**") + " when a worker asks the Lead."),
        ("Protected", mono("src/payments/rules/**") + ". Nobody edits these unless you allow it."),
        ("Team", "The Lead, up to 3 Builders and 2 Testers. Specialists when the Lead needs them."),
        ("Limits", "$60, of which $22 is spent · 16 GB of memory · 40 GB of disk"),
        ("Review date", '<b class="b">Friday 8 January.</b> After that day nothing new starts until you renew this.'),
    ])
    two = ('<div class="au-two"><section class="sec" style="gap:2px"><h3 class="b">The Lead decides alone</h3>'
           + items("check", ["Assign and reassign tasks", "Create and approve linked tasks inside the goal",
                             "Give a worker extra access inside the allowed areas, for one attempt", "Replace a stuck worker", "Reorder the backlog"])
           + '</section><section class="sec" style="gap:2px"><h3 class="b">Comes to you</h3>'
           + items("user", ["Spending beyond the limit", "Publishing and signing", "Permanent deletion", "Messages to people outside the project",
                            "Any change in a protected area", "Changing a locked check"])
           + "</section></div>")
    proof = ('<div class="card" style="flex-direction:row;gap:8px;background:var(--is)">' + ic("shield", 16, "margin-top:1px;color:var(--f2)")
             + '<span><b class="b">A Tester\'s proof is not permission to merge.</b> The factory merges only when the independent checks '
               "also pass on the integrated result. The Lead cannot pass a check.</span></div>")
    uses = ('<section class="sec" style="gap:2px"><div class="row"><h3 class="b grow">Recent uses</h3>'
            + f'<a class="lk s" href="GrantLedger.dc.html">Access the Lead has given</a></div>'
            + table(["When", "What", "Reason", "Decided by"], [
                ["10:26", "Gave Builder 1 one shared file on " + link("#42", "TaskGrant"), "The checkout component alone cannot keep Pay visible.", '<span class="nw">The Lead</span>'],
                ["10:16", 'Approved <span class="nw">#48</span> Regression test', "Check 2 failed on #42. A test stops it from coming back. Small, inside the goal.", '<span class="nw">The Lead</span>'],
                ["09:58", "Did not approve " + link("#50", "Decision"), "It changes a payment rule. You kept those.", '<span class="nw"><b class="b wn">You</b>, still waiting</span>'],
            ]) + "</section>")
    dlg = dialog("What you delegated to the Lead", facts + two + proof + uses,
                 btn("Pause the factory", "sc", icon="pause") + '<span class="s m">Work stops at a safe point. Nothing is lost.</span><span class="grow"></span>'
                 + btn("Change…", "sc") + btn("Close", "p", href="Board.dc.html", key="esc"), width=820)
    cols = [
        kcol("Planned", "ordered by the Lead", [
            kcard("#46", "Phone layout polish", "Builder 1 returns to it after #42.", sz="Small", pr="Low"), c_planned("#47"), c_planned("#48"), c_planned("#52"), c_planned("#53")]),
        kcol("Building", "3 of 3", [
            kcard("#42", "Finish mobile checkout", "Moving the footer off Pay.", who=["B1"], live="B1", since="14 min", sz="Medium", pr="High",
                  tags=tag("Sent back 1×", "q"), href="TaskReturn.dc.html"), c44("58 min"), c43("1 h 32 min")], slots=(3, 3)),
        kcol("Testing", "1 of 2", [c45("26 min")], slots=(1, 2)),
        kcol("Needs you", "1 of 3", [c50("waiting 32 min")], slots=(1, 3)), DONE]
    right = lead([("Now", "3 building, 1 in testing. Builder 1 is fixing " + link("#42", "TaskReturn") + "."),
                  ("Since", "I gave Builder 1 one shared file and approved #48."),
                  ("Next", "#46, then #47."),
                  ("Needs you", link("#50", "Decision") + " would change a payment rule.")], "Updated 10:30")
    return app(work(cols, "<b>Flowing.</b> 1 card done today · 1 sent back · nothing is stuck"), right, places=places(), overlay=dlg,
               factory="Factory running · 3 building · 1 testing · 1 needs you", res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $22 of $60", **kw)


# ---------------------------------------------------------------- 2. narrowed, declined, revoked
def record(word, icon, when, says, rows):
    """The Lead's answer to a request for access: one compact record under the worker's message. No buttons."""
    return card(f'{word} by the Lead <span class="m t" style="font-weight:400">{when}</span>', f'<span>{says}</span>' + kv(rows), icon=icon)


def grant_denied(**kw):
    """10:20. Task #44: three requests for access that did not simply end in yes."""
    k, st = (lambda t: f'<span class="k">{t}</span>'), (lambda t: f'<span class="st">{t}</span>')
    code = editor([
        (1, k("import") + " { formatTime } " + k("from") + " " + st('"../time"'), ""),
        (2, k("import") + " { InlineMessage } " + k("from") + " " + st('"./InlineMessage"'), ""),
        (3, "", ""),
        (4, k("type") + " Props = {", ""),
        (5, "  reason: DeclineReason", ""),
        (6, "  heldUntil: Date", ""),
        (7, "  onTryAnother: () =&gt; " + k("void"), ""),
        (8, "}", ""),
        (9, "", ""),
        (10, '<span class="cm">// The wording lives here. What is charged, and when, is decided in src/payments.</span>', "add"),
        (11, k("const") + " NEXT_STEP: Record&lt;DeclineReason, string&gt; = {", "add"),
        (12, "  declined: " + st('"Try another card."') + ",", "add"),
        (13, "  expired: " + st('"This card has expired. Try another card."') + ",", "add"),
        (14, "  offline: " + st('"We could not reach your bank. Try again."') + ",", "add"),
        (15, "}", "add"),
        (16, "", ""),
        (17, k("export function") + " DeclinedMessage({ reason, heldUntil, onTryAnother }: Props) {", ""),
        (18, "  " + k("return") + " (", ""),
        (19, "    &lt;InlineMessage kind=" + st('"error"') + " role=" + st('"alert"') + "&gt;", "mod"),
        (20, "      &lt;strong&gt;Your card was declined.&lt;/strong&gt;", "mod"),
        (21, "      &lt;p&gt;Your table is held until {formatTime(heldUntil)}.&lt;/p&gt;", "mod"),
        (22, '      &lt;p&gt;{NEXT_STEP[reason]}&lt;/p&gt;', "mod"),
        (23, '      &lt;button onClick={onTryAnother}&gt;Use another card&lt;/button&gt;<span class="ag" data-n="Builder 2"></span>', ""),
        (24, "    &lt;/InlineMessage&gt;", ""),
        (25, "  )", ""),
        (26, "}", ""),
    ])
    main = (tabs("DeclinedMessage.tsx", [("DeclinedMessage.tsx", False), ("CheckoutPage.tsx", False)])
            + note("You are in Builder 2's worktree for #44.", "info", back()) + code)
    thread = (
        msg("B2", "09:41", f'{at("Lead")} The longer message needs room on narrow screens. I need to edit {mono("src/layout/**")}.',
            below=access("revoked", "Builder 2 · #44", f'<s>src/layout/**</s>{ic("arrow", 12)}{mono("MessageBar.tsx")}', [
                ("Asked", "wn", "09:41", "The longer message needs room on narrow screens."),
                ("Narrowed", "ok", "09:42", "By the Lead: one file is enough. This attempt only."),
                ("Revoked", "dg", "10:17", "By the Lead, early. The reason is below."),
            ], note="The Lead gave one file, for this attempt only.", compact=True))
        + msg("B2", "10:05", f'{at("Lead")} The old wording is set in {mono("src/payments/charge.ts")}. Can I change it there?',
              below=access("declined", "Builder 2 · #44", mono("src/payments/charge.ts"), [
                  ("Asked", "wn", "10:05", "The old wording is set in that file."),
                  ("Declined", "dg", "10:06", "By the Lead: it decides when a card is charged."),
              ], foot="<span>Nothing was given. The file was not touched.</span>"))
        + msg("B2", "10:16", "The shared layout tests fail with my change to the message bar: 2 of 14.",
              below=access_line("revoked", "Access revoked by the Lead", "10:17 · " + mono("MessageBar.tsx"))
              + '<div class="dl" style="margin-top:2px"><span>“Other pages use that bar.” Edit undone, tests pass again.</span></div>')
        + msg("B2", "10:18", "Understood. I am using the checkout message box.", live=True)
    )
    right = panel(num("#44", "Payment recovery copy"), thread, tools=TOOLS,
                  facts=tag("Building", "a") + size("Medium") + prio("High") + '<span class="nw">48 min in Building</span>',
                  people=people_bar([("L", "idle"), ("B2", "working")]),
                  foot=composer("<b>Everyone on #44</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, branch=BR44, worktree=True, places=places("44"), right_on="task",
               factory="Factory running · 3 building · 1 testing · 1 needs you", **kw)


# ---------------------------------------------------------------- 3 and 4. #50, from the team's side and from the owner's
FACTS50 = tag("Needs you", "w") + size("Medium") + prio("High")
PEOPLE50 = people_bar([("L", "idle"), ("B2", "on #44")])


def hold_lines():
    k, c = (lambda t: f'<span class="k">{t}</span>'), (lambda t: f'<span class="cm">{t}</span>')
    n = lambda t: f'<span class="nu">{t}</span>'
    return [
        (1, k("import") + " { authorise, release } " + k("from") + ' <span class="st">"../card"</span>', ""),
        (2, k("import") + " { tables } " + k("from") + ' <span class="st">"../../tables"</span>', ""),
        (3, "", ""),
        (4, k("const") + " HOLD_MINUTES = " + n("10"), ""),
        (5, "", ""),
        (6, c("// Holding a table never touches the card."), ""),
        (7, k("export async function") + " holdTable(booking: Booking) {", ""),
        (8, "  " + k("const") + " hold = " + k("await") + " tables.hold(booking.table, HOLD_MINUTES)", ""),
        (9, "  " + k("return") + " { hold }", ""),
        (10, "}", ""),
        (11, "", ""),
        (12, c("// The card is authorised here, when the customer confirms."), ""),
        (13, k("export async function") + " confirmBooking(booking: Booking, card: Card) {", ""),
        (14, "  " + k("const") + " payment = " + k("await") + " authorise(card, booking.deposit)", ""),
        (15, "  " + k("if") + " (!payment.ok) " + k("return") + " declined(payment.reason)", ""),
        (16, "  " + k("return") + " tables.book(booking, payment)", ""),
        (17, "}", ""),
        (18, "", ""),
        (19, k("export async function") + " holdExpired(booking: Booking) {", ""),
        (20, "  " + k("await") + " tables.free(booking.table)", ""),
        (21, "}", ""),
    ]


ASK50 = (f'{at("Lead")} The message in #44 says the table is held, but the card is only authorised later. '
         f'I need to change {mono(HOLD)} so that the card is authorised when the table is held.')


def owner_exception(**kw):
    """10:02. The request has just left the Lead's authority. Nobody waits idle."""
    main = (tabs("hold.ts", [("hold.ts", False)])
            + note("<b class=\"b\">Protected.</b> You kept " + mono("src/payments/rules/**") + " for yourself. Agents can read this file. They cannot edit it.", "info", back())
            + editor(hold_lines()))
    thread = (
        event("<b>Opened from #44</b> by Builder 2 · 09:56")
        + msg("B2", "09:57", ASK50, below=attach("diff", "Proposed change, not applied", "hold.ts · +8 −7", href="Decision.dc.html") + delivery("L", "answered", "09:58"))
        + msg("L", "09:58", f'{at("Builder-2")} This changes a payment rule. The owner kept those, so I cannot approve it. I have asked the owner. '
              "Until then, finish #44 with the rule as it is today: say how long the table is held and nothing about the card.",
              below=card("Waiting for the owner", kv([
                  ("Asked for", "Edit " + mono("hold.ts") + " for #50"), ("Given", "Nothing yet"),
                  ("Sent", "09:58. #50 is in Needs you."), ("Meanwhile", "Builder 2 goes on with #44. No other task waits for this.")]),
                  kind="wn", icon="clock", foot=f'<a class="lk" href="Decision.dc.html">Open the decision</a>') + delivery("B2", "answered", "09:59"))
        + event("<b>Moved to Needs you</b> · 09:58")
        + msg("B2", "09:59", "Understood. I am back on #44. The proposed change stays here, not applied.")
    )
    right = panel(num("#50", "Authorise the card when the table is held"), thread, facts=FACTS50 + '<span class="nw">waiting 4 min</span>', tools=TOOLS, people=PEOPLE50,
                  foot=composer("<b>Everyone on #50</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, places=places("50", at42="TaskTesting"), right_on="task", **kw)


def decision(**kw):
    """10:12. The owner opened #50 from Needs you: the evidence on the left, one question on the right."""
    k = lambda t: f'<span class="k">{t}</span>'
    diff = '<div class="au-code">' + editor([
        (6, '<span class="cm">// Holding a table never touches the card.</span>', "del"),
        (6, '<span class="cm">// The card is authorised first. No table is held for a card that fails.</span>', "add"),
        (7, k("export async function") + " holdTable(booking: Booking) {", "del"),
        (7, k("export async function") + " holdTable(booking: Booking, card: Card) {", "add"),
        (8, "  " + k("const") + " payment = " + k("await") + " authorise(card, booking.deposit)", "add"),
        (9, "  " + k("if") + " (!payment.ok) " + k("return") + " declined(payment.reason)", "add"),
        (10, "  " + k("const") + " hold = " + k("await") + " tables.hold(booking.table, HOLD_MINUTES)", ""),
        (9, "  " + k("return") + " { hold }", "del"),
        (11, "  " + k("return") + " { hold, payment }", "add"),
        (12, "}", ""),
        ("", '<span class="cm">6 lines not shown</span>', "cur"),
        (19, k("export async function") + " holdExpired(booking: Booking) {", ""),
        (20, "  " + k("await") + " release(booking.payment)", "add"),
    ]) + "</div>"

    def side(title, pay, more):
        return f'<div class="optc"><b class="b">{title}</b><span>{pay}</span><span class="m">{more}</span></div>'

    pane = ('<div class="pane" style="gap:18px">'
            '<section class="sec"><h2 class="b" style="font-size:15px;line-height:20px">The card would be authorised when the table is held, not when the booking is confirmed</h2>'
            '<div class="row" style="align-items:stretch;gap:12px;margin-top:4px">'
            + side("Today", "The customer gets the table for 10 minutes. The card is checked only at the end, when they confirm.",
                   "If the card fails then, they start again with little time left.")
            + side("With this change", "The card is checked first. If it works, the bank reserves the $20.00 deposit and the table is held.",
                   "If they do not confirm in 10 minutes, the $20.00 is released. Nothing is charged.")
            + "</div></section>"
            '<section class="sec"><h3 class="b">The Lead recommends: allow</h3><div class="au-by" style="font-size:12px;line-height:17px">' + av("L", True)
            + "<span style=\"max-width:680px\">A customer finds out about a bad card while there is still time to use another one. The change is one file and stays inside the $60 limit. "
              "The cost to customers: a reserved $20.00 shows on their statement earlier.</span></div></section>"
            f'<section class="sec"><div class="row"><h3 class="b">Proposed change</h3><span class="m s">{HOLD} · +8 −7 · not applied. Not shown: confirmBooking no longer authorises the card.</span></div>{diff}</section>'
            '<div class="au-two"><section class="sec"><h3 class="b">What it affects</h3>'
            + kv([(link("#44", "GrantDenied"), "Payment recovery copy: the message could also say that the card was checked."),
                  ("#47", "Email confirmation: the email would show a reserved deposit. Not started yet.")])
            + '</section><section class="sec"><h3 class="b">Check that would be added</h3><div class="ck">' + ic("plus", 14, "color:var(--f2)")
            + "<span>A held table that is not confirmed in 10 minutes releases the card, and nothing is charged.</span></div></section></div>"
            "</div>")
    main = (tabs("hold.ts: proposed change", [("hold.ts: proposed change", False)]) + note("You are looking at #50. Nothing has been changed yet.", "info", back()) + pane)
    thread = (
        msg("B2", "09:57", ASK50, below=delivery("L", "answered", "09:58"))
        + msg("L", "09:58", "This changes a payment rule. The owner kept those, so I have asked the owner. Finish #44 with today's rule meanwhile.",
              below=delivery("You", "queued", "waiting 14 min"))
    )
    dk = dock("1 of 1", "Let Builder 2 change this payment rule?",
              kv([("Allow", "Builder 2 edits this one file. The access ends when the change goes to a Tester."),
                  ("Changes", "Say what you want instead. You get a new proposal."),
                  ("Decline", "The rule stays as it is and #50 closes. #44 is not affected.")]),
              btn("Allow for #50 only", "p", key="⏎", small=True) + btn("Ask for changes", "sc", small=True) + btn("Decline", "gh", key="esc", small=True), kind="wn")
    right = panel(num("#50", "Authorise the card when the table is held"), thread, facts=FACTS50 + '<span class="nw">waiting 14 min</span>', tools=TOOLS, people=PEOPLE50,
                  foot=dk + composer("<b>Everyone on #50</b>", "Ask a question first. The decision waits."))
    return app(main, right, places=places("50", at42="TaskTesting"), right_on="task", **kw)


# ---------------------------------------------------------------- 5. three decisions wait
def dock_queue(count, question, body, buttons, waiting):
    """dock() with the waiting requests under it. waiting: (label, markup) rows, the existing 'Next' and '+1 more'."""
    rows = "".join(f"<span>{a}</span><span class=\"el\">{b}</span>" for a, b in waiting)
    d = dock(count, question, body, buttons, kind="wn")
    return d[:-len("</section>")] + f'<div class="au-next">{rows}</div></section>'


def decisions3(**kw):
    """11:10. Needs you is full, so the factory finishes what it has and starts nothing."""
    held = "Waits until you answer one decision."
    cols = [
        kcol("Planned", "held", [c_planned("#47", held), c_planned("#52", held), c_planned("#53", held), c_planned("#51")]),
        kcol("Building", "2 of 3", [
            kcard("#48", "Regression test: Pay stays visible with the keyboard open", "Started before the hold, so it goes on.", who=["B2"], live="B2", since="8 min", sz="Small"),
            c46("29 min"), ghost("<b>Held.</b> One place is free. Nothing new starts while three decisions wait.")], slots=(2, 3)),
        kcol("Testing", "2 of 2", [
            kcard("#44", "Payment recovery copy", "Candidate A. No check has failed.", who=["T1"], live="T1", checks=("pr--", "1 of 4 so far"), since="10 min", sz="Medium", pr="High"),
            c45("1 h 6 min", "Last measurement on a slow connection.", ("ppr", "2 of 3 so far"))], slots=(2, 2)),
        kcol("Needs you", "3 of 3", [
            kcard("#43", "Table plan drag", "Built and tested. Does dragging feel right?", who=["B3", "T1"], checks=("pppp", "4 of 4"), since="4 min", cost="$6.30", sz="Large", cls="you sel"),
            c50("waiting 1 h 12 min"),
            kcard("#54", "Publish Version 7", "Puts it on the public address. Only you can publish.", who=["L"], since="waiting 8 min", sz="Small", cls="you")], slots=(3, 3)),
        kcol("Done", "7 versions", [
            kcard("#42", "Finish mobile checkout", "Version 7 · today 10:58", who=["B1", "T1"], cost="$4.10", sz="Medium", href="TaskDone.dc.html"), DONE41, DONE40], foot=EARLIER.format(4)),
    ]
    dk = dock_queue("1 of 3", "Table plan drag is ready. Keep it?",
                    '<span>All 4 checks passed. No check can say if dragging feels right, so this one is yours. The Lead recommends Keep. '
                    '<button class="lk">Try it in the Browser</button></span>'
                    + kv([("Keep", "It lands as the next version."), ("Changes", "Your words start a new round."), ("Stop", "Work ends. What was built is kept aside.")]),
                    btn("Keep", "p", key="⏎", small=True) + btn("Ask for changes", "sc", small=True) + btn("Stop", "gh", key="esc", small=True),
                    [("Next", '<a href="Decision.dc.html">#50 Change a payment rule</a>'), ("+1 more", '<span style="color:var(--fg)">#54 Publish Version 7</span>')])
    right = lead([("Now", "2 building, 2 in testing. They carry on."),
                  ("Since", link("#42", "TaskDone") + " landed as Version 7 at 10:58."),
                  ("Next", "#47 Email confirmation, as soon as you answer any one of the three."),
                  ("Needs you", "Three decisions. They are below, one at a time.")], "Updated 11:10", foot=dk)
    return app(work(cols, "<b>New work is held.</b> Three decisions wait for you. Work in progress continues. One answer lets new work start.", dot="au-w"),
               right, places=place("#44 Payment recovery", "run") + place("#43 Table plan drag", "need"), needs=3,
               factory="Factory running · 2 building · 2 testing · 3 need you", res="CPU 4 of 8 · Memory 9 of 16 GB · Disk 18 of 40 GB · $27 of $60", **kw)


# ---------------------------------------------------------------- 6. the record of access
def grant_ledger(**kw):
    """10:44. A record the owner can open. Nothing in it asks for an answer."""
    def who(key):
        return f'<span class="row g6 nw">{av(key, True)}{PEOPLE[key][0]}</span>'

    rows = [
        [who("T2"), "#45", "Start a browser on atlas for slow-connection runs", "10:31",
         '<b class="b">End of this run</b>, 11:15 at the latest', "1 of 3 measurements so far", f'<span class="row g6">{access_tag("open")}{btn("Revoke", "sc", small=True)}</span>'],
        [who("B1"), link("#42", "TaskGrant"), "Edit " + mono("src/layout/&#8203;keyboardInset.ts"), "10:26", "Ended at handoff, 10:41", "1 file changed. The shared layout tests passed.", access_tag("ended")],
        [who("B2"), link("#44", "GrantDenied"), "Edit " + mono("src/payments/&#8203;charge.ts"), '<span class="m nw">Not given</span>', '<span class="m">Asked 10:05</span>', "Never used. The wording stayed in checkout.", access_tag("declined")],
        [who("B2"), link("#44", "GrantDenied"), "Edit " + mono("src/layout/&#8203;MessageBar.tsx"), "09:42", "Ended early, 10:17", "1 file changed, then undone. Shared layout tests failed.", access_tag("revoked")],
    ]
    body = ('<p class="s m">Extra access, on top of what each role always has. This is a record: nothing here needs an answer. '
            "Each entry is also in its task's conversation.</p>"
            + '<div class="card" style="padding:2px 4px;background:var(--is)">' + table(["Who", "Task", "What", "Given", "Until", "Used for", "State"], rows) + "</div>"
            + f'<p class="s m">Requests outside what you delegated are not listed here. They come to you: {link("#50", "Decision")} is waiting. '
              f'<a class="lk" href="Delegation.dc.html">What you delegated to the Lead</a></p>')
    dlg = dialog("Access the Lead has given", body,
                 btn("Pause the factory", "sc", icon="pause") + '<span class="grow"></span>' + btn("Close", "p", href="Board.dc.html", key="esc"), width=960)
    cols = [
        kcol("Planned", "ordered by the Lead", [c_planned("#47"), c_planned("#48"), c_planned("#51"), c_planned("#52"), c_planned("#53")]),
        kcol("Building", "3 of 3", [c44("1 h 12 min"), c43("1 h 46 min"), c46("3 min")], slots=(3, 3)),
        kcol("Testing", "2 of 2", [
            kcard("#42", "Finish mobile checkout", "Candidate B. No check has failed.", who=["T1"], live="T1", checks=("pr----", "1 of 6 so far"), since="3 min", sz="Medium", pr="High",
                  tags=tag("Sent back 1×", "q")), c45("40 min")], slots=(2, 2)),
        kcol("Needs you", "1 of 3", [c50("waiting 46 min")], slots=(1, 3)), DONE]
    right = lead([("Now", "3 building, 2 in testing. " + link("#42", "TaskPassed") + " is back with Tester 1."),
                  ("Since", "Builder 1's access to one shared file ended at handoff."),
                  ("Next", "#47 when a Builder is free."),
                  ("Needs you", link("#50", "Decision") + " would change a payment rule.")], "Updated 10:44",
                 body='<a class="lk s" style="align-self:flex-start" href="GrantLedger.dc.html">Access the Lead has given: 1 active</a>')
    return app(work(cols, "<b>Flowing.</b> 1 card done today · 1 sent back · nothing is stuck"), right, places=places(at42="TaskPassed"), overlay=dlg,
               res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $24 of $60", **kw)


# ---------------------------------------------------------------- 7. the Lead does not answer
def queued(text):
    """delivery() for the Lead without the name, so the wait stays on one line in the narrow Lead panel."""
    return f'<div class="dl q">{ic("clock", 12)}<b>Queued</b><span>· {text}</span></div>'


def lead_offline(**kw):
    """10:57, with the recovery at 11:02 as the later lines of the same conversation."""
    wait = "Ready. Starts when the Lead is back."
    cols = [
        kcol("Planned", "nothing new starts", [c_planned("#47", wait), c_planned("#48", wait), c_planned("#51"), c_planned("#52", "After #47.")]),
        kcol("Building", "3 of 3", [
            c44("1 h 25 min"), c43("1 h 59 min"),
            c46("16 min", "Working on the parts that need no extra access.")], slots=(3, 3)),
        kcol("Testing", "2 of 2", [
            kcard("#42", "Finish mobile checkout", "Candidate B passed. The factory is merging it. No decision needed.", who=["T1"], checks=("pppppp", "6 of 6"), since="16 min",
                  sz="Medium", pr="High", href="TaskPassed.dc.html"), c45("53 min", ck=("ppr", "2 of 3 so far"))], slots=(2, 2)),
        kcol("Needs you", "1 of 3", [c50("waiting 59 min")], slots=(1, 3)), DONE]
    told = card("The Lead is not answering",
                "<span>Its provider reached a usage limit at 10:48. It is retried every minute, so you can simply wait.</span>"
                + kv([("Continues", "Work that needs no decision"), ("Waits", "2 requests, in the order they came"), ("Starts", "Nothing new"),
                      ("Approved", "Nothing. Nobody decides in the Lead's place.")]),
                kind="wn", icon="clock", foot=btn("Restart the Lead on the fallback model", "sc", small=True))
    body = (told
            + msg("B1", "10:51 · on #46", f'{at("Lead")} I need to edit {mono("src/layout/spacing.ts")}. One file, this attempt only.',
                  below=queued("the Lead has not picked this up for 6 min"))
            + msg("T2", "10:54 · on #45", f'{at("Lead")} Can I keep the test browser until 11:30?', below=queued("second in line, for 3 min"))
            + event("<b>Later: the Lead came back</b> · 11:02")
            + msg("L", "11:02", "I am back on my usual model. I took the two requests in order. #42 landed as Version 7 at 10:58 without me. New work can start again.",
                  below='<div class="dl">' + ic("arrow", 12) + av("B1", True) + "<span>#46</span>" + ic("check", 12) + "<b>Approved</b><span>one file, this attempt · 11:02</span></div>"
                        + '<div class="dl">' + ic("arrow", 12) + av("T2", True) + "<span>#45</span>" + ic("check", 12) + "<b>Approved</b><span>until 11:30 · 11:03</span></div>"))
    right = lead(None, "", body=body, ask="You can write now. The Lead reads it when it is back.")
    return app(work(cols, "<b>Working without the Lead.</b> 2 requests wait for it · work in progress continues · nothing new starts", dot="au-w"), right, places=places(at42="TaskPassed"),
               factory="Factory running, Lead not answering · 3 building · 2 testing · 1 needs you", res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $25 of $60", **kw)


SCREENS = [
    S("Delegation", "What you delegated to the Lead", delegation(), "auto"),
    S("GrantDenied", "Narrowed, declined, revoked: the Lead's other answers", grant_denied(), "auto"),
    S("OwnerException", "A request leaves the Lead's authority", owner_exception(), "auto"),
    S("Decision", "The owner decides one thing: #50", decision(), "auto"),
    S("Decisions3", "Three decisions wait, so new work is held", decisions3(), "auto"),
    S("GrantLedger", "Access the Lead has given", grant_ledger(), "auto"),
    S("LeadOffline", "The Lead does not answer, then comes back", lead_offline(), "auto"),
]
