"""One home, two windows: the factory without the IDE, the command line, missing runners, Quipu and the limits."""
from kit import *

use(TFT)

BR42 = "factory/42-mobile-checkout"
C42 = ["Order summary shows items, total and time", "Pay is visible and reachable at 375 px", "Declined card: message shown, table kept",
       "Retry after a decline charges once", "Keyboard reaches every field, focus is visible", "No layout jump when the keyboard opens"]
TOOLS = ib("clock", "History of this task", size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24)

# A third sample project, already managed by Quipu on GitHub.
PARCEL = dict(name="Parcel Desk", ini="PD", color="rgb(94,74,140)", wash="rgba(94,74,140,.2)", surface=("globe", "Browser"),
              stage=None, host=None)

EXTRA_CSS = """
.hs-f{display:flex;gap:8px;align-items:flex-start}.hs-f svg{margin-top:2px;color:var(--f2)}
.hs-mb{display:flex;align-items:center;gap:8px;height:26px;padding:0 10px;border-radius:6px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);font-size:12px;align-self:flex-start;white-space:nowrap}
.hs-lm{position:relative;height:8px;border-radius:2px;background:var(--bd);overflow:hidden}
.hs-lm i{position:absolute;left:0;top:0;bottom:0;display:block}.hs-lm .u{background:var(--ac)}
.hs-lm .r{background:repeating-linear-gradient(135deg,var(--ac) 0 2px,transparent 2px 5px)}.hs-lm .p{width:2px;background:var(--fg)}
.hs-l{display:grid;grid-template-columns:62px 1fr 96px;gap:3px 10px;align-items:center;font-size:12px;line-height:17px}
.hs-l .n{grid-column:2 / 4;color:var(--f2);font-size:11px;line-height:15px}
.hs-box{border-radius:8px;box-shadow:inset 0 0 0 1px var(--bd);padding:8px 10px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}
.hs-k{display:inline-block;width:14px;height:8px;position:relative;border-radius:2px;overflow:hidden;background:var(--bd);flex:none}
"""


# ---------------------------------------------------------------- shared by the board screens
def lead_tools(paused_ok=True):
    pause = btn("Pause the factory", "gh", icon="pause", small=True) if paused_ok else ""
    return pause + ib("clock", "Earlier conversations", size=24)


def lead(body, foot, width=360, tools=None, end=False):
    return panel("Lead", body, tools=lead_tools() if tools is None else tools, foot=foot, width=width, end=end, label="Lead")


def ask(draft=""):
    return composer("<b>Lead</b>", "Ask about anything the team is doing. Asking never pauses the work.", draft=draft)


def box(inner):
    """A quiet framed record that wraps its text."""
    return f'<div class="hs-box">{inner}</div>'


def fact(icon, text):
    return f'<div class="hs-f">{ic(icon, 14)}<span>{text}</span></div>'


def radio(label, on, tail=""):
    return (f'<label class="row" style="font-size:13px"><input type="radio" name="home"{" checked" if on else ""}>'
            f'<span class="b">{label}</span>{tail}</label>')


def tft_board(*, limit=False):
    """The board at 10:10, with links."""
    planned = kcol("Planned", "ordered by the Lead", [
        kcard("#47", "Email confirmation", "Starts when a Builder is free.", checks=("----", "4 checks"), sz="Medium", tags=tag("Next")),
        kcard("#52", "Staff view of the day", "After #47. Needs the booking list from #41.", checks=("-----", "5 checks"), sz="Large"),
        kcard("#53", "Opening hours editor", "Later, before polish.", checks=("---", "3 checks"), sz="Small", pr="Low"),
    ])
    building = kcol("Building", "3 of 3", [
        kcard("#44", "Payment recovery copy", "Rewording the declined-card message.", who=["B2"], live="B2", since="38 min", sz="Medium", pr="High"),
        kcard("#43", "Table plan drag", "Dragging a table onto the floor plan.", who=["B3"], live="B3", since="1 h 12 min", sz="Large"),
        kcard("#46", "Phone layout polish", "Small fixes while #42 is being tested.", who=["B1"], live="B1", since="9 min", sz="Small", pr="Low"),
        ghost("<b>Held.</b> A fourth Builder waits for memory: 11 of 16 GB is in use."),
    ], slots=(3, 3))
    testing = kcol("Testing", "2 of 2", [
        kcard("#42", "Finish mobile checkout", "Candidate A. One check failed, one still running.", who=["T1"], live="T1",
              checks=("pfpppr", "4 of 6 so far"), since="11 min", sz="Medium", pr="High", href="TaskTesting.dc.html"),
        kcard("#45", "Menu photos load fast", "Measuring the menu page on a slow connection.", who=["T2"], live="T2",
              checks=("pr-", "1 of 3 so far"), since="6 min", sz="Small"),
    ], slots=(2, 2))
    needs = kcol("Needs you", "2 of 3" if limit else "1 of 3", [
        kcard("#50", "Authorise the card when the table is held", "Changes a payment rule. The Lead cannot approve that.", who=["L"],
              since="waiting 12 min", sz="Medium", pr="High", cls="you", href="Decision.dc.html"),
    ] + ([kcard("Limit", "Raise disk to 60 GB?", "Holds #52 only.", who=["L"], since="waiting 2 min", cls="you")] if limit else []),
        slots=(2 if limit else 1, 3))
    done = kcol("Done", "6 versions", [
        kcard("#41", "Booking form", "Version 6 · today 08:52", who=["B2", "T1"], cost="$3.20", sz="Medium"),
        kcard("#40", "Menu page", "Version 5 · yesterday", who=["B1", "T2"], cost="$4.05", sz="Medium"),
        kcard("#38", "Home page", "Version 4 · 20 Dec", who=["B1", "T1"], cost="$2.10", sz="Small"),
    ])
    return [planned, building, testing, needs, done]


PLACES = place("#42 Finish mobile checkout", "run", href="TaskTesting.dc.html") + place("#44 Payment recovery", "run")


# ---------------------------------------------------------------- 1. where the factory lives
def host_choice(**kw):
    tree = (tree_row("table-for-two", 0, "folder", open_=True) + tree_row("src", 1, "folder", open_=True)
            + tree_row("booking", 2, "folder", open_=False) + tree_row("checkout", 2, "folder", open_=True)
            + tree_row("CheckoutPage.tsx", 3, "code", on=True) + tree_row("PayFooter.tsx", 3, "code")
            + tree_row("layout", 2, "folder", open_=False) + tree_row("payments", 2, "folder", open_=False)
            + tree_row("tests", 1, "folder", open_=False) + tree_row("package.json", 1) + tree_row("README.md", 1))
    code = editor([
        (1, '<span class="k">import</span> { PayFooter } <span class="k">from</span> <span class="st">"./PayFooter"</span>;', ""),
        (2, '<span class="k">import</span> { OrderSummary } <span class="k">from</span> <span class="st">"./OrderSummary"</span>;', ""),
        (3, "", ""),
        (4, '<span class="k">export function</span> CheckoutPage({ booking }: Props) {', ""),
        (5, '  <span class="k">return</span> (', ""), (6, "    &lt;main&gt;", ""), (7, "      &lt;OrderSummary booking={booking} /&gt;", ""),
        (8, "      &lt;PayFooter total={booking.deposit} /&gt;", ""), (9, "    &lt;/main&gt;", ""), (10, "  );", ""), (11, "}", "")])
    main = ('<div class="tabs"><span class="tab cur">' + ic("code", 14) + "CheckoutPage.tsx" + ic("x", 12) + "</span></div>" + code)
    server = optcard(
        radio("A server", True, '<span class="grow"></span>' + tag("Suggested", "a")),
        '<div class="col g6" style="padding:4px 0 8px">'
        + fact("clock", "Keeps working when the IDE is closed and this Mac sleeps.")
        + fact("shield", "Linux enforces the CPU and memory limits. A worker cannot go past them.")
        + fact("link", "This Mac and a command line both connect to it over SSH.") + "</div>",
        pick=True,
        foot=('<div class="col g6" style="margin-top:auto"><span class="m">Server</span>'
              f'<button class="fld" aria-label="Server: atlas">{ic("server", 14, "color:var(--f2)")}<span class="grow">atlas</span>'
              f'<span class="m">SSH</span>{ic("chev", 14, "color:var(--f2)")}</button>'
              f'<div class="hs-f ok" role="status">{ic("check", 14, "color:var(--ok)")}<span>Connected. Linux, 8 cores, 16 GB memory.</span></div>'
              '<div class="row g6 m t"><span class="grow">Checked just now: sign-in, Git, free disk, limits.</span><button class="lk">Check Again</button></div></div>'))
    mac = optcard(
        radio("This Mac", False),
        '<div class="col g6" style="padding:4px 0 8px">'
        + fact("clock", "Works only while this Mac is awake. You can still close the IDE.")
        + fact("gauge", "macOS does not enforce the limits. Use is <b class=\"b\">measured</b>, and the factory holds new starts when a limit is reached.")
        + fact("pad", "Needed for a Godot game: the Game tab runs on macOS only.") + "</div>")
    body = ('<p class="m" style="text-align:center">The factory has one home. You choose it once for this project.</p>'
            f'<div class="row g12" style="align-items:stretch">{server}{mac}</div>'
            + box('<div class="hs-f">' + ic("archive", 14) + '<span><b class="b">Kept in the home:</b> the task record, conversations, proof and skills. '
                   "The IDE and the command line keep a copy for reading, marked with its time.</span></div>"
                   '<div class="hs-f">' + ic("info", 14) + '<span>The factory gets its own account on atlas and works on a clone there. Your files on this Mac stay where they are.</span></div>'))
    foot = (btn("Back", "gh", href="Enable.dc.html") + '<span class="grow"></span>' + btn("Cancel", "sc", key="esc")
            + btn("Use atlas", "p", href="Activation.dc.html", key="⏎"))
    return app(main, left=left_panel("Project", tree, width=270), left_on="project", right_on=None, host=None, factory="Factory not set up yet",
               res="", needs=0, overlay=dialog("Where should the factory live?", body, foot, width=760), **kw)


# ---------------------------------------------------------------- 2. closing the IDE
def closed(**kw):
    use(COIN)
    planned = kcol("Planned", "ordered by the Lead", [
        kcard("#9", "Moving platform", "Starts when Builder 1 is free.", checks=("---", "3 checks"), sz="Medium", tags=tag("Next")),
        kcard("#8", "Double jump", "After #9.", checks=("----", "4 checks"), sz="Medium"),
        kcard("#10", "Sound on coin", "After #7, so each coin makes one sound.", checks=("--", "2 checks"), sz="Small"),
    ])
    building = kcol("Building", "1 of 1", [
        kcard("#7", "Score 10 per coin", "Changing the score rule.", who=["B1"], live="B1", since="6 min", sz="Small", pr="High", href="CoinTask.dc.html")], slots=(1, 1))
    testing = kcol("Testing", "0 of 1", [ghost("Nothing to test yet. #7 comes here next.")], slots=(0, 1))
    needs = kcol("Needs you", "0 of 3", [ghost("Nothing needs you.")], slots=(0, 3))
    done = kcol("Done", "2 versions", [
        kcard("#5", "Player movement", "Version 2 · today 11:20", who=["B1", "T1"], cost="$0.90", sz="Small")])
    main = tabs("work") + flow("<b>Flowing.</b> 1 building · nothing is stuck") + board([planned, building, testing, needs, done])
    upd = briefing([("Now", "Builder 1 is on #7 Score 10 per coin."), ("Next", "Tester 1 plays it when a candidate is ready."),
                    ("Watch", "This Mac has to stay awake while the team works.")], "Updated just now", earlier=False)
    keep = optcard(
        radio("Keep it running in the background", True),
        '<p class="m">The team carries on while this Mac is awake. The menu bar shows it, and you can pause it or open the IDE from there.</p>'
        f'<div class="row g6" style="padding-top:4px"><span class="m t">In the menu bar</span><div class="hs-mb" role="img" aria-label="Menu bar item: Coin Run, 1 building">{ic("bolt", 14)}<span class="b">Coin Run</span><span class="m">1 building</span></div></div>', pick=True)
    pause = optcard(
        radio("Pause it, then quit", False),
        '<p class="m">Builder 1 finishes the current step and the work is saved. The team starts again when you open Coin Run.</p>')
    body = (f'<div class="col g6"><h3 class="b">Coin Run is working on this Mac</h3><p class="m s">What should happen to it when OpenIDEA quits?</p></div>'
            f'<div class="row g12" style="align-items:stretch">{keep}{pause}</div>'
            + box('<div class="hs-f">' + ic("server", 14) + '<span><b class="b">Table for Two keeps working on atlas.</b> There is nothing to choose: '
                   "closing the IDE changes nothing on a server.</span></div>"
                   '<div class="hs-f">' + ic("chat", 14) + "<span>When you open either project again, the status bar and the Lead's update say what happened while you were away.</span></div>"))
    foot = ('<span class="m s">Asked once. Change it in Settings, Software Factory.</span><span class="grow"></span>' + btn("Cancel", "sc", key="esc") + btn("Quit", "p", key="⏎"))
    out = app(main, lead(upd, ask()), places=place("#7 Score 10 per coin", "run", href="CoinTask.dc.html"),
              factory="Factory running · 1 building · 0 testing", res="Limits on this Mac are measured", needs=0,
              overlay=dialog("Quit OpenIDEA?", body, foot, width=700), **kw)
    use(TFT)
    return out


# ---------------------------------------------------------------- 3. the connection is lost
def held_composer(draft, reason):
    """The message box with a kept draft that cannot be sent now."""
    return (f'<div class="cmp" role="group" aria-label="Message"><div class="to">To <b>Lead</b><span class="grow"></span><span>Draft kept</span></div>'
            f'<div class="tx d">{draft}</div><div class="row g6"><span class="t wn grow">{reason}</span>'
            f'<button class="btn sm" disabled aria-label="Send. {reason}">Send</button></div></div>')


def off_place(label):
    return place(label, "unk")


def reconnect(**kw):
    cols = [
        kcol("Planned", "ordered by the Lead", [
            kcard("#47", "Email confirmation", "Starts when a Builder is free.", checks=("----", "4 checks"), sz="Medium", tags=tag("Next")),
            kcard("#52", "Staff view of the day", "After #47. Needs the booking list from #41.", checks=("-----", "5 checks"), sz="Large"),
            kcard("#53", "Opening hours editor", "Later, before polish.", checks=("---", "3 checks"), sz="Small", pr="Low")]),
        kcol("Building", "3 of 3", [
            kcard("#44", "Payment recovery copy", "Rewording the declined-card message.", who=["B2"], sz="Medium", pr="High"),
            kcard("#43", "Table plan drag", "Dragging a table onto the floor plan.", who=["B3"], sz="Large"),
            kcard("#46", "Phone layout polish", "Small fixes while #42 is being tested.", who=["B1"], sz="Small", pr="Low")], slots=(3, 3)),
        kcol("Testing", "2 of 2", [
            kcard("#42", "Finish mobile checkout", "Candidate A. Tester 1 picked it up at 09:59.", who=["T1"], checks=("p-----", "1 of 6"), sz="Medium", pr="High"),
            kcard("#45", "Menu photos load fast", "Measuring the menu page on a slow connection.", who=["T2"], checks=("---", "0 of 3"), sz="Small")], slots=(2, 2)),
        kcol("Needs you", "1 of 3", [
            kcard("#50", "Authorise the card when the table is held", "Answer it when atlas is connected, or from the command line.", who=["L"],
                  sz="Medium", pr="High")], slots=(1, 3)),
        kcol("Done", "6 versions", [
            kcard("#41", "Booking form", "Version 6 · today 08:52", who=["B2", "T1"], cost="$3.20", sz="Medium"),
            kcard("#40", "Menu page", "Version 5 · yesterday", who=["B1", "T2"], cost="$4.05", sz="Medium"),
            kcard("#38", "Home page", "Version 4 · 20 Dec", who=["B1", "T1"], cost="$2.10", sz="Small")])]
    stamp = (f'<div class="fl">{ic("clock", 14)}<span class="el"><b>As of 10:02.</b> This Mac\'s copy, for reading. Cards cannot be opened or answered until atlas is connected.</span></div>')

    def st(icon, colour, words, detail, action=""):
        return f'{ic(icon, 14, f"color:var(--{colour})")}<span class="b nw">{words}</span><span class="m el">{detail}</span><span class="grow"></span>{action}'
    after = ('<section style="flex:none;padding:0 12px 12px" aria-label="What this window says next"><div class="col g6">' + hd("What this window says next")
             + lst([st("spin", "ac", "Reconnecting to atlas…", "The board stays as of 10:02 until the first new event arrives."),
                    st("check", "ok", "Reconnected. Caught up on 14 events.", "The board is current again. Your draft is ready to send.", '<button class="lk nw">Show the 14</button>'),
                    st("info", "f2", "Another window took over this remote session", "This one keeps its copy, for reading.", '<button class="lk nw">Use It Here</button>')])
             + "</div></section>")
    main = (tabs("work") + note("<b class=\"b\">Lost the connection to atlas.</b> The factory keeps working there. This window does not start a second one.", "",
                                btn("Reconnect via SSH", "p", small=True))
            + stamp + board(cols) + after)
    right = lead(briefing([
        ("Now", "3 building, 2 in testing. Candidate A of #42 is with Tester 1."),
        ("Next", "#47 Email confirmation, when a Builder is free."),
        ("Watch", "Memory is at 11 of 16 GB, so a fourth Builder is held."),
        ("Needs you", "#50 would change a payment rule. It waits for you. Nobody else answers it."),
    ], "As of 10:02", earlier=False),
        held_composer("After #42, can we look at the booking email? I want it to show the table number.", "Not sent: atlas is not connected."),
        tools=ib("clock", "Earlier conversations", size=24))
    return app(main, right, lost=True, places=off_place("#42 Finish mobile checkout") + off_place("#44 Payment recovery"),
               factory="Last known at 10:02 · 3 building · 2 testing · 1 needs you", res="Limits not known while disconnected", **kw)


# ---------------------------------------------------------------- 4. the command line
def cli(**kw):
    k = lambda t: f'<span class="k">{t}</span>'
    code = editor([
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
        (20, "  " + k("await") + ' release(booking.payment)  <span class="cm">// added in revision 4</span>', "add"),
        (21, "  " + k("await") + " tables.free(booking.table)", ""),
        (22, "}", "")])
    main = (tabs("hold.ts", [("hold.ts", False)])
            + '<div class="gtb"><span class="mono el">src/payments/rules/hold.ts</span>' + tag("Protected", "w")
            + '<span class="m el">Proposed for #50. Not applied yet.</span><span class="grow"></span>' + tag("d-17 · revision 4", "q")
            + "</div>" + code)
    pr = '<span class="pm">you@atlas:~/table-for-two$</span> '
    text = "\n".join([
        pr + "factory status --project checkout",
        "Table for Two on atlas · running · 10:38",
        "3 building · 1 testing · 1 needs you",
        "",
        pr + "factory decisions list",
        '<span class="h">ID     TASK  REVISION  WAITING  QUESTION</span>',
        "d-17   #50   4         40 min   Authorise the card when the table is held?",
        "",
        pr + "factory decision approve d-17 --revision 3",
        '<span class="e">Not accepted.</span> You reviewed revision 3. d-17 is now at revision 4. Nothing changed.',
        "To read what changed: factory decision show d-17",
        "",
        pr + "factory decision approve d-17 --revision 4",
        '<span class="o">Approved</span> d-17, revision 4, at 10:40. For #50 only. It starts when a Builder is free.',
    ])
    tw = toolwin("Terminal", note("Proposed commands. The command line is not built yet.", "info") + term(text), height=378,
                 tools='<span class="m s">atlas over SSH</span>' + ib("plus", "New terminal", size=24) + ib("x", "Hide the terminal", size=24))
    answered = (f'<section class="dock" aria-label="Answered"><div class="dh">{ic("check", 14, "color:var(--ok)")}<b class="b ok">Approved</b>'
                '<span>1 of 1 answered</span><span class="grow"></span><span>d-17 · revision 4</span></div>'
                '<p class="dq">Authorise the card when the table is held?</p>'
                '<div class="card okc"><span>Answered from the command line at 10:40.</span></div>'
                '<div class="row g6">' + btn("Open #50", "sc", href="Decision.dc.html", small=True) + '<span class="m t">Nothing else needs you.</span></div></section>')
    thread = (msg("L", "10:06", "Revision 4 of #50 also releases the card when the hold ends. A customer who leaves is not charged.",
                  below=attach("diff", "Revision 4 of d-17", "1 line added since revision 3"))
              + event("<b>d-17 now at revision 4</b> · older answers are refused here too")
              + msg("L", "10:40", "Thank you. I have your approval for #50 only. The rest of the payment rules stay protected."))
    return app(main, lead(thread, answered + ask(), end=True), below=tw, left_on="terminal",
               places=place("#42 Finish mobile checkout", "run", href="TaskReturn.dc.html") + place("#44 Payment recovery", "run"),
               factory="Factory running · 3 building · 1 testing · nothing needs you", needs=0, res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB", **kw)


# ---------------------------------------------------------------- 5. a check with no runner
def missing_runner(**kw):
    frame = ('<div class="col" style="width:300px;height:480px;flex:none;border:1px dashed var(--f3);border-radius:14px">'
             + empty("No picture yet", "atlas cannot open the page at 375 × 812. Nobody has seen checks 2 and 6 pass or fail.") + "</div>")
    ck = card("Checks on candidate A", checks([
        ("p", C42[0], "passed"), ("u", C42[1], "Not run: no runner"), ("p", C42[2], "passed"),
        ("p", C42[3], "passed"), ("p", C42[4], "passed"), ("u", C42[5], "Not run: no runner")]),
        foot='<span class="b s wn">Proof pending: 4 of 6.</span><span class="m t">A check that did not run is never counted as passed. #42 stays in Testing.</span>')
    yes, no = (lambda t: f'<span class="row g4">{ic("check", 12, "color:var(--ok)")}{t}</span>'), (lambda t: f'<span class="row g4 wn">{ic("off", 12)}{t}</span>')
    rn = card("Who can run what", table(["Runner", "atlas", "This Mac"], [
        ["Tests and build", yes("Ready"), '<span class="m">Not used</span>'],
        ["Desktop-size browser", yes("Ready"), '<span class="m">Not used</span>'],
        ["Phone-size browser", no("Not installed"), yes("Ready while the IDE is open")]]))
    main = (tabs("result", [("CheckoutPage.tsx", False)])
            + browser_bar("atlas:5173/checkout", chips=chip("Candidate A · a3f9c1e", "lock", framed=True))
            + note("Checks 2 and 6 have not run. They need a phone-size browser, and atlas does not have one.")
            + stage(frame + f'<div class="col g12" style="flex:1;min-width:0;max-width:460px">{ck}{rn}</div>'))
    choice = card("Two ways to finish the proof",
                  '<span class="m">Run them here: Tester 1 uses the browser on this Mac. Keep the IDE open until they end. atlas records the result.</span>'
                  '<span class="m">Install on atlas: once, and later checks run with the IDE closed.</span>',
                  foot=btn("Run these two on this Mac", "p", small=True, key="⏎") + btn("Install the runner on atlas…", "sc", small=True))
    thread = (msg("B1", "09:58", f'{at("Tester")} Candidate A is ready. Please verify the narrow layout and payment recovery.',
                  below=attach("diff", "Candidate A", "a3f9c1e · 6 files, +212 −38") + delivery("T1", "answered", "picked up 09:59"))
              + event("<b>Moved to Testing</b> · 09:59")
              + msg("T1", "10:07", f'{at("Lead")} Four checks passed. I could not run 2 and 6: atlas has no phone-size browser. I cannot pass this candidate without them.',
                    below=delivery("L", "answered", "10:08"))
              + msg("L", "10:08", "I asked for the runner on this Mac. It works only while the IDE is open, so it starts when you say so. Tester 1 helps on #45 until then.",
                    below=choice))
    right = panel('<span class="m" style="font-weight:400">#42</span> Finish mobile checkout', thread,
                  facts=tag("Testing", "a") + tag("Candidate A", "q") + size("Medium") + prio("High") + '<span class="nw">waiting for a runner</span>', tools=TOOLS,
                  people=people_bar([("L", "idle"), ("B1", "on #46"), ("T1", "on #45"), ("D", "idle")]),
                  foot=composer("<b>Everyone on #42</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, branch=BR42, worktree=True, right_on="task",
               places=place("#42 Finish mobile checkout", "", on=True) + place("#44 Payment recovery", "run", href="Board.dc.html"), **kw)


# ---------------------------------------------------------------- 6. a project Quipu already manages
def quipu(**kw):
    use(PARCEL)

    def gh(state):
        return f'<span class="row g4 t m"><span class="el">{state}</span><span class="grow"></span>{ic("link", 12)}<span>GitHub</span></span>'

    def c(n, title, line, state, tags="", cls="", **k):
        return kcard(n, title, line, extra=gh(state), href="#", tags=tags, cls=cls, **k)
    cols = [
        kcol("Planned", "", [c("#1048", "Print labels in batches", "", "Ready"), c("#1051", "Search by postcode", "", "Backlog"),
                             c("#1053", "Late parcel notice", "Blocked by #1044.", "Blocked")]),
        kcol("Building", "", [c("#1044", "Scan with the phone camera", "Claimed today 08:20.", "In progress")]),
        kcol("Testing", "", [c("#1041", "Depot opening hours", "Merged. Waiting for the Writer's receipt.", "Evidence pending", tag("Not done yet", "w")),
                             c("#1039", "Signature on delivery", "Pull request open. Proof expected after the next sync.", "In review", tag("Proof late", "w"))]),
        kcol("Needs you", "", [c("#1046", "Keep parcel photos for 30 days", "Waits for an owner's approval on GitHub.", "Backlog")]),
        kcol("Done", "", [c("#1036", "Return a parcel", "Receipt recorded yesterday.", "Done"), c("#1032", "Driver sign-in", "Receipt recorded 19 Dec.", "Done")])]
    main = (tabs("work")
            + note('<b class="b">Read-only.</b> Quipu manages this project. GitHub and Quipu\'s Writer stay in charge, and nothing here changes them.', "info")
            + f'<div class="fl">{ic("eye", 14)}<span class="el"><b>Inspection mode.</b> Read from GitHub at 10:10. A card opens its Issue.</span><span class="grow"></span>'
              + btn("Sync Now", "gh", icon="restart", small=True) + "</div>"
            + board(cols))
    body = (msg("L", "10:10", "I read the Issues and placed them on the board. No Builders or Testers work here while Quipu is in charge.")
            + card("Two cards are not settled", kv([
                ("#1041", "Merged, but the Writer has not sent its receipt. It moves to Done when that arrives."),
                ("#1039", "Its proof has not arrived. I show it as missing, not as passed.")]), icon="clock")
            + card("What would you like to do?",
                   '<span class="m">Planning a move shows which Issues, links and open pull requests would come across. It changes nothing until you accept it.</span>',
                   foot=btn("Keep inspecting", "p", small=True) + btn("Plan a move…", "sc", small=True)))
    out = app(main, lead(body, composer("<b>Lead</b>", "Ask about this project. The Lead can read it, not change it."),
                         tools=ib("clock", "Earlier conversations", size=24)),
              factory="Inspection mode · managed by Quipu", res="Synced 10:10", needs=0, **kw)
    use(TFT)
    return out


# ---------------------------------------------------------------- 7. the limits
def limit_row(label, value, used, reserved, peak, text, by):
    """A limit with three marks: in use (solid), reserved for running tasks (striped), recorded peak (line). Percent of the limit."""
    return (f'<div class="hs-l"><span class="b">{label}</span>'
            f'<div class="hs-lm" role="img" aria-label="{used} percent used, {reserved} percent reserved, peak {peak} percent">'
            f'<i class="r" style="width:{reserved}%"></i><i class="u" style="width:{used}%"></i><i class="p" style="left:{peak}%"></i></div>'
            f'<span class="nw" style="text-align:right">{value}</span><span class="n">{text}<br>{by}</span></div>')


def resources(**kw):
    main = (tabs("work") + flow("<b>Flowing.</b> 1 card done today · 1 sent back · a card takes about 1 h 30 min · nothing is stuck") + board(tft_board(limit=True)))
    right = lead(briefing([
        ("Now", "3 building, 2 in testing."),
        ("Since", "Since you left at 08:40: #41 Booking form is done."),
        ("Watch", "Memory is at 11 of 16 GB, so a fourth Builder is held."),
        ("Needs you", '<a class="lk" href="Decision.dc.html">#50</a>, and whether to raise the disk limit.'),
    ], "Updated 10:10"), ask())
    enf = f'<span class="ok">{ic("lock", 11, "vertical-align:-1px")} Enforced by Linux on atlas</span>'
    cnt = "Counted by the factory, which holds new starts"
    legend = ('<div class="row g12 t m"><span class="row g4"><span class="hs-k hs-lm" style="background:var(--ac)"></span>In use</span>'
              '<span class="row g4"><span class="hs-k hs-lm"><i class="r" style="width:100%"></i></span>Reserved for running tasks</span>'
              '<span class="row g4"><span style="width:2px;height:10px;background:var(--fg)"></span>Peak today</span></div>')
    left = ('<div class="col g12" style="flex:1;min-width:0">'
            + limit_row("CPU", "5 of 8 cores", 62, 75, 88, "6 reserved · peak 7 at 09:41", enf)
            + limit_row("Memory", "11 of 16 GB", 69, 81, 84, "13 GB reserved · peak 13.4 GB at 09:41", enf)
            + limit_row("Disk", "18 of 40 GB", 45, 65, 47, "26 GB reserved · peak 19 GB at 08:50", cnt)
            + limit_row("Spend", "$21 of $60", 35, 47, 35, "$28 with what running tasks may still use", cnt)
            + legend
            + box(f'<div class="row g6">{ic("pause", 14)}<b class="b">A fourth Builder is held</b></div><span>It needs about 4 GB. 13 of 16 GB is reserved, so it would not fit. It starts when a task ends and frees memory. Nothing for you to do.</span>')
            + "</div>")
    req = dock("Limit", "Raise disk from 40 to 60 GB?",
               '<span>#52 Staff view of the day needs about 16 GB. With the 26 GB reserved, that passes 40 GB. Only #52 waits for this.</span>'
               '<span><b class="b">The Lead suggests cleaning up instead.</b> 6.1 GB of finished worktrees and build caches can go. #52 then fits. Versions, proof and conversations are kept.</span>',
               btn("Clean up 6.1 GB now", "p", small=True, key="⏎") + btn("Raise to 60 GB", "sc", small=True) + btn("Not now", "gh", small=True, key="esc"))
    req = (req.replace('class="dock "', 'class="dock" style="margin:0;background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn)"')
           .replace('class="dot w"', 'class="dot" style="background:var(--wn)"'))
    cost = ('<div class="sec">' + hd("Cost of finished tasks")
            + table(["Task", "Version", "Cost"], [["#41 Booking form", "6", "$3.20"], ["#40 Menu page", "5", "$4.05"], ["#38 Home page", "4", "$2.10"]], right=(2,))
            + '<span class="m t">A running task shows its cost when it is built and tested.</span></div>'
            + '<div class="row g6 s top">' + tag("Estimate", "q") + '<span>#47 Email confirmation: about $4, based on #40 and #41.</span></div>')
    pop = (f'<section class="pop" role="dialog" aria-label="Limits" style="right:62px;bottom:36px;width:846px;padding:12px 16px 14px;gap:12px">'
           f'<div class="row"><h2 class="b" style="font-size:13px">Limits for Table for Two</h2><span class="m">on atlas, at 10:10</span><span class="grow"></span>'
           f'{btn("Change Limits…", "gh", small=True)}{ib("x", "Close", size=24)}</div>'
           f'<div class="row top" style="gap:20px">{left}<div class="col g12" style="flex:1;min-width:0">{req}{cost}</div></div></section>')
    return app(main, right, places=PLACES, overlay=pop, factory="Factory running · 3 building · 2 testing · 2 need you", needs=2, **kw)


SCREENS = [
    S("HostChoice", "Where the factory lives: a server or this Mac", host_choice(), "host"),
    S("Closed", "Closing the IDE: a server keeps working, this Mac asks once", closed(), "host"),
    S("Reconnect", "Connection lost: a dated copy, a kept draft, nothing pretends", reconnect(), "host"),
    S("Cli", "The command line: the same decision, answered once", cli(), "host"),
    S("MissingRunner", "No runner for a check: not run is never a pass", missing_runner(), "host"),
    S("QuipuLinked", "A project Quipu manages: inspection first", quipu(), "host"),
    S("Resources", "Limits: what is used, reserved, held and asked", resources(), "host"),
]
use(TFT)
