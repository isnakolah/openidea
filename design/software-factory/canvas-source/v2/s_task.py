"""Task #42, Finish mobile checkout: one task from the first request to Done. Sample project: Table for Two."""
import re

from kit import *

use(TFT)

BR42 = "factory/42-mobile-checkout"
PL42 = place("#42 Finish mobile checkout", "run", on=True) + place("#44 Payment recovery", "run", href="Board.dc.html")
FILES = [("CheckoutPage.tsx", False), ("PayFooter.tsx", False)]
# From 09:59 the owner has an unsaved edit in PayFooter.tsx. It stays unsaved, and marked, on every later screen.
FILES_ED = [("CheckoutPage.tsx", False), ("PayFooter.tsx", True)]

# The six checks of #42, locked when the plan was approved. Used on every screen of this task.
C42 = ["Order summary shows items, total and time", "Pay is visible and reachable at 375 px", "Declined card: message shown, table kept",
       "Retry after a decline charges once", "Keyboard reaches every field, focus is visible", "No layout jump when the keyboard opens"]


def facts(col, cand, since, extra=""):
    return (tag(col, "a") + (tag(cand, "q") if cand else "") + size("Medium") + prio("High")
            + f'<span class="nw">{since}</span>' + extra)


def title42():
    return '<span class="m" style="font-weight:400">#42</span> Finish mobile checkout'


def facts_back(since):
    return tag("Building", "a") + tag("Sent back 1×", "w") + size("Medium") + prio("High") + f'<span class="nw">{since}</span>'


TOOLS = ib("clock", "History of this task", size=24) + ib("link", "Linked work", size=24) + ib("dots", "More", size=24)


BACK = btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True)


def here_bar(text, full):
    """The same arrival note for a screen with an address bar: it goes into that row, as browser_bar(tail=...)."""
    return where(text, full) + BACK


def here(text, actions=""):
    """The one-line arrival note: where the click took you, and Back."""
    return note(text, "info", actions + BACK)


_TOK = re.compile(r"(?P<cm>//.*)|(?P<st>\"[^\"]*\"|`[^`]*`)|(?P<k>\b(?:import|from|export|function|const|let|return|type|if)\b)|(?P<nu>\b\d+\b)")


def code(src, marks=None, first=1):
    """Source text to editor() lines. marks: {line number: 'add' | 'mod' | 'cur' ...}.
    <<me>> is the owner's caret, <<B1>> is Builder 1's."""
    marks = marks or {}
    out = []
    for i, line in enumerate(src.strip("\n").split("\n"), first):
        h, pos = "", 0
        for m in _TOK.finditer(line):
            h += esc(line[pos:m.start()]) + f'<span class="{m.lastgroup}">{esc(m.group())}</span>'
            pos = m.end()
        h += esc(line[pos:])
        h = h.replace(esc("<<me>>"), '<span class="crt"></span>').replace(esc("<<B1>>"), '<span class="ag" data-n="Builder 1"></span>')
        out.append((i, h, marks.get(i, "")))
    return editor(out)


def info(text):
    """A quiet factual line under a message. Long text wraps beside the icon."""
    return f'<div class="dl" style="flex-wrap:nowrap;align-items:flex-start">{ic("info", 12, "margin-top:2px")}<span>{text}</span></div>'


def rows(pairs):
    """kv() without the browser's own space above and below the list."""
    return kv(pairs).replace('class="kv"', 'class="kv" style="margin:0"')


def layout():
    """The Designer's marked-up layout, each note next to the thing it is about."""
    h = re.sub(r"left:150px;top:226px", "right:8px;top:251px", checkout("annot"))
    return re.sub(r"left:162px;top:356px", "right:8px;top:303px", h)


def request():
    """09:12, the message that started the task."""
    return msg("L", "09:12", f'{at("Builder-1")} Please implement mobile checkout using the approved layout.',
               below=card("Done means these six checks pass", checks([("-", c, "") for c in C42]),
                          foot='<span class="m t">Locked when the plan was approved. None has run yet.</span>')
               + delivery("B1", "picked", "09:12"))


def handoff_a():
    """The first round up to 09:59: the request, the work, candidate A picked up by Tester 1."""
    return (msg("L", "09:12", f'{at("Builder-1")} Please implement mobile checkout using the approved layout.',
                below=delivery("B1", "answered", "picked up 09:12"))
            + activity("Builder 1 worked 46 min · Edited 6 files · Ran 14 commands")
            + msg("B1", "09:58", f'{at("Tester")} Candidate A is ready. Please verify the narrow layout and payment recovery.',
                  below=attach("diff", "Candidate A", "a3f9c1e · 6 files, +212 −38") + delivery("T1", "picked", "09:59 · Tester 2 is busy on #45"))
            + event("<b>Moved to Testing</b> · 09:59"))


def sent_back():
    """The return, 10:14 to 10:24: the failure, the question to the Designer and the answer."""
    return (msg("T1", "10:14", f'Five of six passed. {at("Builder-1")} The footer covers Pay at 375 px. Recording attached.',
                below=attach("clip", "Check 2 on candidate A", "0:52 · screenshot at 0:41")
                + delivery("B1", "picked", "10:16 · queued 2 min behind #46"))
            + event("<b>Back to Building</b> · 10:16 · sent back once")
            + msg("B1", "10:18", f'{at("Designer")} Can you confirm where the payment action belongs?',
                  below=delivery("D", "answered", "10:24 · picked up 10:19"))
            + msg("D", "10:24", "Keep it below the order summary. Here is the annotated narrow layout.",
                  below=attach("design", "checkout-375-annotated.png", "Two notes on the approved layout")
                  + info("<b>Builder 1 still owns #42.</b> The Designer answered and is not on the task.")))


EVERYONE = "<b>Everyone on #42</b>"
ASK = "Message the task. Type @ to ask one person."

CHECKOUT_0930 = """
import { useState } from "react";
import { OrderSummary } from "./OrderSummary";
import { CardFields, emptyCard } from "./CardFields";
import { DeclinedNotice } from "./DeclinedNotice";
import { PayFooter } from "./PayFooter";
import { usePayment } from "./usePayment";

export function CheckoutPage({ booking }: Props) {
  const [card, setCard] = useState(emptyCard);
  const payment = usePayment(booking.id);

  return (
    <main className="checkout">
      <h1>Confirm and pay</h1>
      <OrderSummary
        items={booking.items}
        total={booking.deposit}
        time={booking.time}
      />
      {payment.declined && <DeclinedNotice heldFor={10} />}
      <CardFields value={card} onChange={setCard} />
      <button
        className="pay"
        disabled={payment.busy}
        onClick={() => payment.submit(card)}<<B1>>
      >
        Pay {formatMoney(booking.deposit)}
      </button>
    </main>
  );
}
"""

PAYFOOTER_0959 = """
import styles from "./PayFooter.module.css";

type Props = { phone: string };

// Contact details and terms, at the bottom of checkout.
export function PayFooter({ phone }: Props) {
  return (
    <footer className={styles.footer}>
      <span>
        Questions? Call{" "}
        <a href={`tel:${phone}`}>{phone}<<me>>
      </span>
      <a href="/terms">Terms</a>
    </footer>
  );
}
"""

CHECKOUT_1026 = """
export function CheckoutPage({ booking }: Props) {
  const [card, setCard] = useState(emptyCard);
  const payment = usePayment(booking.id);
  const inset = useKeyboardInset();

  return (
    <main className="checkout">
      <h1>Confirm and pay</h1>
      <OrderSummary
        items={booking.items}
        total={booking.deposit}
        time={booking.time}
      />
      {payment.declined && <DeclinedNotice heldFor={10} />}
      <CardFields value={card} onChange={setCard} />
      <PayButton
        amount={booking.deposit}
        busy={payment.busy}
        clearance={inset.bottom}<<B1>>
        onPay={() => payment.submit(card)}
      />
      <PayFooter phone={booking.phone} />
    </main>
  );
}
"""

INSET_1033 = """
// The space the on-screen keyboard takes from the bottom of the page.
// Shared by every page with a form.
export type Inset = { bottom: number };

export function readInset(view: VisualViewport): Inset {
  const covered = window.innerHeight - view.height - view.offsetTop;
  return { bottom: Math.max(0, Math.round(covered)) };
}

export function watchInset(onChange: (inset: Inset) => void) {
  const view = window.visualViewport;
  if (!view) return () => {};

  let last = -1;
  const update = () => {
    const inset = readInset(view);
    if (inset.bottom === last) return;
    last = inset.bottom;
    onChange(inset);
  };

  view.addEventListener("resize", update);
  view.addEventListener("scroll", update);<<B1>>
  update();

  return () => {
    view.removeEventListener("resize", update);
    view.removeEventListener("scroll", update);
  };
}
"""


def building(**kw):
    """Step 1, 09:30. One click on the card in Building: Builder 1's worktree, live, with the request that started it."""
    main = (tabs("CheckoutPage.tsx", FILES)
            + here("You are in Builder 1's worktree for #42. Builder 1 is editing this file now.")
            + code(CHECKOUT_0930, {4: "add", 6: "add", 10: "add", 20: "add", 22: "add", 23: "add", 24: "add", 25: "add cur"}))
    thread = (request()
              + msg("B1", "09:14", "Starting with the order summary and card fields, then the declined card, then the footer.")
              + activity("Builder 1 is working · 18 min · Edited 4 files · Ran 6 commands"))
    right = panel(title42(), thread, facts=facts("Building", "", "18 min in Building"), tools=TOOLS,
                  people=people_bar([("L", "idle"), ("B1", "working")]), foot=composer(EVERYONE, ASK))
    places = place("#42 Finish mobile checkout", "run", on=True) + place("#43 Table plan drag", "run", href="Board.dc.html")
    return app(main, right, branch=BR42, worktree=True, places=places, right_on="task", needs=0,
               factory="Factory running · 3 building · nothing needs you",
               res="CPU 4 of 8 · Memory 9 of 16 GB · Disk 17 of 40 GB · $18 of $60",
               below=stepline("B1", 7, 12, "Connect the Pay button to the payment call",
                              "The button is off while a payment runs, so a retry cannot charge twice", "live"), **kw)


def handoff(**kw):
    """Step 2, 09:59. You are typing in the worktree while Tester 1 picks up candidate A. Nothing moves you."""
    main = (tabs("PayFooter.tsx", FILES_ED)
            + here("You are in Builder 1's worktree for #42. Your unsaved edit is kept and is not part of candidate A.")
            + code(PAYFOOTER_0959, {10: "mod", 11: "mod cur"}))
    right = panel(title42(), handoff_a(), facts=facts("Testing", "Candidate A", "just moved"), tools=TOOLS,
                  people=people_bar([("L", "idle"), ("B1", "handed off"), ("T1", "working")], menu=role_menu(
                      "Builders", [("B1", "Built candidate A", "Handed off")],
                      [("B2", "#44 Payment recovery copy", "Building"), ("B3", "#43 Table plan drag", "Building")],
                      '<button>Ask one of them here…</button><button>Ask the Lead for another Builder on #42</button>')), foot=composer(EVERYONE, ASK))
    # Over the work area, bottom right: clear of the caret and of the message box.
    offer = (f'<div class="toast tk-offer" role="status"><div class="row top">{av("T1", True, live=True)}<div class="col g2 grow">'
             '<b class="b">#42 moved to Testing</b><span>Tester 1 picked up candidate A.</span>'
             '<span class="m">Your cursor stays where it is.</span></div></div>'
             f'<div class="row g6">{btn("Follow Tester 1", "sc", href="TaskTesting.dc.html", key="⌃⌥F", small=True)}{btn("Not now", "gh", small=True)}</div></div>')
    return app(main, right, branch=BR42, worktree=True, places=PL42, right_on="task", overlay=offer,
               factory="Factory running · 2 building · 2 testing · 1 needs you",
               res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $20 of $60", **kw)


def testing(**kw):
    """Step 3. You reopen #42 from Work and land on candidate A with Tester 1."""
    fail = card(
        "Check 2 failed on candidate A",
        rows([("Check", C42[1]), ("Expected", "The Pay button is fully visible and can be pressed."),
            ("Seen", "A fixed footer, 54 px tall, sits on top of Pay. Scrolling never uncovers it."),
            ("Where", "375 × 812, after filling the card fields · 0:41 in the recording")])
        , kind="dgc", icon="x",
        foot=btn("Play the recording", "sc", icon="film", small=True) + btn("Open the Builder's worktree", "gh", href="TaskBuilding.dc.html", small=True))
    side = (f'<div class="col g12" style="flex:1;min-width:0;max-width:440px">{fail}'
            + card("Checks on candidate A", checks([("p", C42[0], "passed"), ("f", C42[1], "failed"), ("p", C42[2], "passed"),
                                                   ("p", C42[3], "passed"), ("p", C42[4], "passed"), ("r", C42[5], "running")]),
                   foot='<span class="m t">Only a Tester can pass a check. The run is recorded by the factory, not by the Tester.</span>')
            + '</div>')
    main = (tabs("result", FILES_ED)
            + browser_bar("atlas:5173/checkout", chips=chip("Candidate A · a3f9c1e", "lock", framed=True),
                          tail=here_bar("Exactly what Tester 1 is testing", "You are looking at exactly what Tester 1 is testing. Builder 1 has moved on; edits there do not change this."))
            + stage(checkout("A") + side))
    thread = (
        handoff_a()
        + msg("You", "10:09", f'{at("Tester-1")} Why did check 2 fail?')
        + msg("T1", "10:09", "At 375 px the footer is fixed to the bottom and covers Pay. I can scroll, but Pay never comes out from under it. "
              "I am still running check 6 and will report when the run ends.", live=True,
              below=info("Answered on the side. The run did not stop."))
    )
    right = panel(title42(), thread, facts=facts("Testing", "Candidate A", "11 min in Testing"), tools=TOOLS,
                  people=people_bar([("L", "idle"), ("B1", "on #46"), ("T1", "working")]),
                  foot=composer("<b>Everyone on #42</b>", "Message the task. Type @ to ask one person."))
    return app(main, right, branch=BR42, worktree=True, places=PL42, right_on="task",
               below=stepline("T1", 6, 8, "Check 6: no layout jump when the keyboard opens", "Opening the keyboard on the card field and measuring the shift", "live"), **kw)


def returned(**kw):
    """Step 4, 10:24. Sent back once. What failed and the answer to it, side by side."""
    def side(label, tags, pic, title, text, kind=""):
        return (f'<section class="col g12" style="width:300px;flex:none"><div class="row g6"><h3 class="b el">{label}</h3>{tags}</div>'
                f'<div class="tk-pic">{pic}</div>{card(title, f"<span>{text}</span>", kind=kind)}</section>')
    left = side("Candidate A", tag("a3f9c1e", "q") + tag("Check 2 failed", "r"), checkout("A"), "What Tester 1 saw",
                "The footer is fixed to the bottom of the screen. At 375 px it covers Pay, and scrolling never uncovers it.", "dgc")
    right_ = side("Designer's layout", tag("Answer to Builder 1", "a"), layout(), "What changes in the next candidate",
                  "Pay stays below the order summary. The footer scrolls with the page and is never fixed.")
    main = (tabs("result", FILES_ED)
            + browser_bar("atlas:5173/checkout", chips=seg(["Side by side", "Candidate A", "Layout"], 0, "What to show"),
                          tail=here_bar("Back from Testing, 10:16", "You are in Builder 1's worktree for #42. It came back from Testing at 10:16."))
            + stage(left + right_).replace('class="stage "', 'class="stage " style="gap:56px"'))
    right = panel(title42(), sent_back(), facts=facts_back("8 min in Building"),
                  tools=TOOLS, people=people_bar([("L", "idle"), ("B1", "working"), ("T1", "idle")]), foot=composer(EVERYONE, ASK))
    return app(main, right, branch=BR42, worktree=True, places=PL42, right_on="task",
               factory="Factory running · 3 building · 1 testing · 1 needs you",
               res="CPU 4 of 8 · Memory 10 of 16 GB · Disk 18 of 40 GB · $22 of $60",
               below=stepline("B1", 2, 6, "Take the footer out of its fixed position", "The Designer confirmed that Pay belongs below the order summary", "live"), **kw)


def scope(**kw):
    """Step 5, 10:33. A bigger idea, asked while following Builder 1, comes back as a linked task to decide on."""
    main = (tabs("keyboardInset.ts", [("PayFooter.tsx", True), ("keyboardInset.ts", False)])
            + here("You are following Builder 1 on #42. This shared file is open to Builder 1 for this attempt only.")
            + code(INSET_1033, {6: "add", 7: "add", 14: "add", 17: "add", 18: "add", 23: "add cur", 28: "add"}))
    thread = (msg("B1", "10:29", "The helper only hears the keyboard open, not the page scroll after it. I am adding the scroll case.", live=True)
              + activity("Builder 1 is working · 17 min · Edited 3 files · Ran 5 commands")
              + msg("You", "10:31", "Could we redesign the whole checkout as one page?",
                    below=delivery("L", "moved", "10:31 · it goes beyond #42"))
              + msg("L", "10:33", "That is a different outcome from #42, so I made it its own task and planned it for after the release. "
                    "Starting it now would redo the copy Builder 2 is writing on #44. The footer fix on #42 continues.",
                    below=card("#51 Single-page checkout", rows([("Where", "Planned, after the release"), ("Size", size("Large")),
                                                              ("Linked", "Related to #42, from your question at 10:31"),
                                                              ("Reaches you", "Only if it would take the goal past $60")]),
                               icon="link", foot=btn("Open #51", "sc", small=True) + btn("Undo", "gh", small=True)
                               + '<span class="m t">Decided by the Lead. Say so here if you want it sooner.</span>'))
              + event("<b>Lead added #51 to Planned</b> · 10:33"))
    ask = ""
    right = panel(title42(), thread, facts=facts_back("17 min in Building"),
                  tools=TOOLS, people=people_bar([("L", "idle"), ("B1", "working"), ("T1", "idle")], on="B1"),
                  foot=ask + composer("<b>Builder 1</b> on #42", "Ask Builder 1. The work does not stop."))
    return app(main, right, branch=BR42, worktree=True, places=PL42, right_on="task", needs=1,
               factory="Factory running · 3 building · 1 testing · 1 needs you",
               res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $23 of $60",
               below=stepline("B1", 4, 6, "Keep Pay above the keyboard when the page scrolls", "Editing the shared helper, then running the shared layout tests", "live"), **kw)


def typing(**kw):
    """State, 10:26. Two messages arrive while you type. The thread stays put and the draft is untouched."""
    main = (tabs("CheckoutPage.tsx", FILES_ED)
            + here("Builder 2 answered your question on #44 after you left. It is marked unread on #44 above.",
                   btn("Open #44", "gh", href="Board.dc.html", small=True))
            + code(CHECKOUT_1026, {11: "add", 23: "add", 24: "add", 25: "add", 26: "add cur", 27: "add", 28: "add"}, first=8))
    draft = f'{at("Builder-1")} Please keep the phone number in the footer. Guests call it when they'
    new = (f'<div class="tk-newr"><button class="tk-new" title="Show the new messages. Shift+Tab from the message box reaches this button.">'
           f'{ic("chev", 12)}<b>2 new messages</b><span>Builder 1, Lead</span>{kbd("⇧ Tab")}</button></div>')
    right = panel(title42(), sent_back() + '<div style="height:20px;flex:none"></div>',
                  facts=facts_back("10 min in Building"),
                  tools=TOOLS, people=people_bar([("L", "idle"), ("B1", "working"), ("T1", "idle")]), foot=new + composer(EVERYONE, ASK, draft=draft))
    places = place("#42 Finish mobile checkout", "run", on=True) + place("#44 Payment recovery", "done", href="Board.dc.html")
    return app(main, right, branch=BR42, worktree=True, places=places, right_on="task",
               factory="Factory running · 3 building · 1 testing · 1 needs you",
               res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $22 of $60", **kw)


def interrupted(**kw):
    """State, 10:07. atlas restarted the browser runner during check 4. The run went on by itself; nothing was passed by it."""
    what = card("The run was interrupted at check 4 and has resumed",
                rows([("10:06", "<b class=\"b\">Interrupted.</b> atlas restarted the browser runner."),
                    ("10:07", "<b class=\"b\">Resumed by itself</b> from check 4, on the same candidate."),
                    ("Kept", "The results of checks 1 to 3, as recorded before the restart.")]), kind="wn tk-rec", icon="restart")
    runs = card("Checks on candidate A",
                checks([("p", C42[0], "passed"), ("f", C42[1], "failed"), ("p", C42[2], "passed"),
                        ("r", C42[3], "running again"), ("-", C42[4], "not run"), ("-", C42[5], "not run")]),
                foot='<span class="m t">The interruption passed nothing. Check 4 starts again from its first step.</span>')
    safe = card("Last working result: Version 6", '<span class="m">Accepted today at 08:52. It does not include #42 yet.</span>', icon="shield",
                foot=btn("Open Version 6", "sc", small=True))
    side = f'<div class="col g12" style="flex:1;min-width:0;max-width:440px">{what}{runs}{safe}</div>'
    main = (tabs("result", FILES_ED)
            + browser_bar("atlas:5173/checkout", chips=chip("Candidate A · a3f9c1e", "lock", framed=True),
                          tail=here_bar("What Tester 1 is testing · run going again", "You are looking at exactly what Tester 1 is testing. The run is going again; you do not need to do anything."))
            + stage(checkout("A") + side))
    thread = handoff_a() + event("<b>Run interrupted</b> 10:06 · resumed from check 4 at 10:07")
    right = panel(title42(), thread, facts=facts("Testing", "Candidate A", "8 min in Testing"), tools=TOOLS,
                  people=people_bar([("L", "idle"), ("B1", "on #46"), ("T1", "working")]), foot=composer(EVERYONE, ASK))
    return app(main, right, branch=BR42, worktree=True, places=PL42, right_on="task",
               below=stepline("T1", 4, 8, "Check 4: retry after a decline charges once", "Running this check again from its first step after the restart", "live"), **kw)


EXTRA_CSS = """
.toast.tk-offer{right:478px;bottom:48px;width:300px}
.tk-pic{height:348px}
.card.tk-rec{color:var(--fg)}
.tk-newr{position:relative;height:0;flex:none}
.tk-new{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:6px;background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);font-size:12px;white-space:nowrap}
.tk-new b{font-weight:600}.tk-new>span{color:var(--f2)}
"""

SCREENS = [
    S("TaskBuilding", "1. Building: one click from the board into the live worktree", building(), "task"),
    S("TaskHandoff", "2. Handoff: Tester 1 picks it up while you type", handoff(), "task"),
    S("TaskTesting", "3. Testing: the exact candidate, with its Tester", testing(), "task"),
    S("TaskReturn", "4. Sent back: what failed, the answer, and who owns it", returned(), "task"),
    S("TaskScope", "5. A bigger idea becomes a linked task for you to decide", scope(), "task"),
    S("TaskTyping", "Messages arrive while you type: nothing jumps, your draft is kept", typing(), "states"),
    S("TaskInterrupted", "An interrupted test run resumes by itself", interrupted(), "states"),
]
