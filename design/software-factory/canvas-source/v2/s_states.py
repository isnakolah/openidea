"""The start page, and the same screens in other conditions: dark, small window, empty, long labels."""
import re

from kit import *

use(TFT)


# ---------------------------------------------------------------- start page
def _lnk(name, label, line=""):
    ln = f'<span class="m s el">{line}</span>' if line else ""
    return f'<a class="rowb" href="{name}.dc.html" style="align-items:baseline;min-height:23px;padding:1px 8px"><span class="lk nw">{label}</span>{ln}</a>'


def _grp(title, items):
    return f'<section class="sec" style="gap:2px">{hd(title)}{"".join(_lnk(*i) for i in items)}</section>'


def _step(n, name, label, line):
    return (f'<a class="rowb" href="{name}.dc.html" style="align-items:flex-start;padding:5px 8px;gap:10px">'
            f'<span class="av" aria-hidden="true">{n}</span><span class="col"><span class="b">{label}</span><span class="m s">{line}</span></span></a>')


def start():
    story = "".join(_step(*s) for s in [
        (1, "TaskBuilding", "Click the card: you are in the Builder's worktree", "The Lead asked @Builder-1. One click lands in the code, with the live agent."),
        (2, "TaskHandoff", "A handoff is a message", "Builder 1 tags @Tester. One Tester picks it up. Your caret does not move."),
        (3, "TaskTesting", "Testing: the exact candidate, with its Tester", "Five of six checks pass. Ask the Tester why, while the run goes on."),
        (4, "TaskReturn", "Sent back with proof, and a question to the Designer", "Queued while the Builder is busy, then picked up. Ownership stays clear."),
        (5, "TaskScope", "A bigger idea becomes linked work", "The Lead makes it task #51 and plans it. The fix carries on."),
        (6, "TaskGrant", "The Builder asks the Lead for one more file", "Granted for one attempt, used, ended. You clicked nothing."),
        (7, "TaskPassed", "Six of six, integrated, Done, with its real cost", "The Tester proved the candidate. The factory proved the result."),
        (8, "TaskHistory", "The whole trace, and what changed between candidates", "From the first message to Version 7."),
    ])
    left = (f'<div class="col g6" style="width:470px;flex:none">{hd("Start here: one task from request to done")}'
            f'<div class="col g2">{story}</div>'
            f'<div class="row g6" style="margin-top:6px">{btn("Open the board", "p", href="Board.dc.html", icon="board")}'
            f'{btn("Start with step 1", "sc", href="TaskBuilding.dc.html")}</div></div>')
    c1 = (_grp("Work: the board is home", [
        ("Board", "The board", "five columns, any project"), ("Briefing", "Talking to the Lead", "the rolling update"),
        ("PlanTalk", "Plan", "the plan and its changes"), ("Morning", "Next morning", "what happened overnight"),
        ("TeamView", "Team", "who is on what"), ("Routing", "Models", "why this model"),
        ("Handoffs", "How a request travels", "every delivery state"),
        ("TaskPlanned", "A Planned card", "the brief"), ("TaskDone", "A Done card", "the accepted version"),
    ]) + _grp("Starting a factory", [
        ("Welcome", "Welcome", ""), ("NewFactory", "New factory project", "one sentence"),
        ("Enable", "Enable in an existing project", ""), ("Rebuild", "Rebuilt from your history", ""),
        ("Activation", "One review", "then it starts"), ("Sources", "Sources", "GitHub, Jira, Azure DevOps"),
        ("FirstBoard", "The first board", ""),
    ]))
    c2 = (_grp("An autonomous team", [
        ("Delegation", "What you delegated", "once"), ("GrantDenied", "Narrowed, declined, revoked", ""),
        ("OwnerException", "Beyond the Lead", "it reaches you"), ("Decision", "One decision", "with its evidence"),
        ("Decisions3", "Three decisions waiting", "work is held"), ("GrantLedger", "Access the Lead has given", ""),
        ("LeadOffline", "The Lead is not answering", ""),
    ]) + _grp("Runs without the IDE", [
        ("HostChoice", "This Mac or a server", ""), ("Closed", "Closing the IDE", ""),
        ("Reconnect", "Reconnecting to the server", "a labelled copy"), ("Cli", "The command line", "a second client"),
        ("MissingRunner", "A check that cannot run here", ""), ("QuipuLinked", "A Quipu project", "inspection first"),
        ("Resources", "Limits", "CPU, memory, disk, spend"),
    ]))
    c3 = (_grp("Remember, learn, reclaim", [
        ("Links", "Linked work", ""), ("ManualEdits", "Your own edits", "captured, never lost"),
        ("Memory", "Search \u201cfooter\u201d", "days later"), ("Restore", "Cleanup and recreate", ""),
        ("Retro", "Retrospective", "evidence, proposals"), ("SkillsView", "Skills", "one view"), ("SkillUpdate", "A skill update", "and roll back"),
    ]) + _grp("The same factory on a game", [
        ("CoinBoard", "Coin Run: the board", ""), ("CoinTask", "A task in the Game tab", ""), ("CoinReturn", "Sent back with a clip", ""),
        ("CoinPin", "Point at it and say", "pins and comments"), ("CoinRound", "Before and after", "six minutes later"),
        ("CoinRestore", "Restore a version", ""), ("KindsTwo", "Any kind of software", ""),
    ]) + _grp("Other conditions", [
        ("BoardDark", "Dark theme", ""), ("BoardSmall", "900 \u00d7 600 window", ""), ("BoardEmpty", "Empty board", ""),
        ("BoardLong", "Long labels", ""), ("TaskTyping", "New messages while typing", ""), ("TaskInterrupted", "An interrupted run", ""),
        ("TaskUnavailable", "Workspace not reachable", ""),
    ]))
    model = (f'<div class="row top g16" style="border-top:1px solid var(--bd);padding-top:14px">'
             f'<div class="col g2 grow">{hd("The board is home")}<span class="s">Planned, Building, Testing, Needs you, Done. The same on every project. No list of chats to search.</span></div>'
             f'<div class="col g2 grow">{hd("A card is a place")}<span class="s">Clicking a card switches the window to that task: its worktree, its result, the people working on it. Back returns to what you left.</span></div>'
             f'<div class="col g2 grow">{hd("Three places to talk")}<span class="s">The Lead, about the whole project. The task, shared by everyone on it. One teammate, while you watch them work.</span></div>'
             f'<div class="col g2 grow">{hd("You delegate once")}<span class="s">The Lead runs the team and gives routine permission, with a record. You are asked only about what you kept.</span></div></div>')
    head = (f'<div class="row top"><div class="col g4 grow"><h1 style="font-size:15px;font-weight:600">OpenIDEA Software Factory</h1>'
            f'<p class="m" style="max-width:760px">A team of agents builds the project. You give the outcome and the limits, then come back to progress. '
            f'These screens are a design, drawn with two sample projects: Table for Two (a web app, on a Linux server) and Coin Run (a game, on this Mac).</p></div>'
            f'{tag("Design idea, not built", "w")}</div>')
    cols = (f'<div class="row top" style="gap:32px;flex:1;min-height:0">{left}'
            f'<div class="col g16 grow">{c1}</div><div class="col g16 grow">{c2}</div><div class="col g16 grow">{c3}</div></div>')
    return sheet(head + cols + model, 1440, 900)


# ---------------------------------------------------------------- empty board
def lead_first():
    body = msg("L", "09:02", "Tell me what you want next, in a sentence. I will ask if something is unclear, then put cards in Planned.")
    return panel("Lead", briefing([("Now", "Nothing is being built."), ("Next", "Nothing is planned."), ("Needs you", "Nothing.")], "Updated 09:02", earlier=False) + body,
                 foot=composer("<b>Lead</b>", "What do you want built next?", focus=True), width=360, end=False, label="Lead")


def board_empty(**kw):
    cols = [
        kcol("Planned", "", [ghost("<b>Nothing planned.</b> Ask the Lead for something. It turns your sentence into cards with checks.")]),
        kcol("Building", "0 of 3", [ghost("Cards move here when a Builder starts.")], slots=(0, 3)),
        kcol("Testing", "0 of 2", [ghost("A Tester checks every card. A Builder cannot pass their own work.")], slots=(0, 2)),
        kcol("Needs you", "0 of 3", [ghost("Only what you kept for yourself arrives here.")], slots=(0, 3)),
        kcol("Done", "", [ghost("Each finished card becomes a version you can open or restore.")]),
    ]
    main = tabs("work") + flow("<b>Ready.</b> The team is idle and nothing is waiting.") + board(cols)
    return app(main, lead_first(), right_on="lead", needs=0, factory="Factory ready · team idle",
               res="CPU 0 of 8 · Memory 2 of 16 GB · Disk 4 of 40 GB · $0 of $60", **kw)


# ---------------------------------------------------------------- long labels
_DE = [  # German-length stand-ins for the fixed labels: a length test, not a shipped language
    (">Work<", ">Arbeitsübersicht<"), (">Plan<", ">Projektplanung<"), (">Browser<", ">Browservorschau<"),
    (">Project</span>", ">Projekt</span>"), (">Commit</span>", ">Einchecken</span>"), (">Terminal</span>", ">Konsole</span>"),
    (">Problems</span>", ">Probleme</span>"), (">Lead</span>", ">Leitung</span>"), (">Task</span>", ">Aufgabe</span>"),
    (">Team</span>", ">Team</span>"), (">Comments</span>", ">Kommentare</span>"),
]


def board_long(**kw):
    cols = [
        kcol("Geplant", "von der Leitung geordnet", [
            kcard("#47", "Bestätigungs-E-Mail nach erfolgreicher Tischreservierung versenden", "Beginnt, sobald jemand frei ist.", checks=("----", "4 Prüfungen"),
                  sz="Medium", pr="High", tags=tag("Als Nächstes")),
            kcard("#52", "Tagesübersicht für das Servicepersonal", "Nach #47.", checks=("-----", "5 Prüfungen"), sz="Large"),
        ]),
        kcol("In Arbeit", "3 von 3", [
            kcard("#44", "Zahlungswiederherstellung: Formulierungen", "Meldung bei abgelehnter Karte wird überarbeitet.", who=["B2"], live="B2", since="38 Min.", sz="Medium", pr="High"),
            kcard("#43", "Tischplan per Ziehen und Ablegen", "Tisch auf den Grundriss ziehen.", who=["B3"], live="B3", since="1 Std. 12 Min.", sz="Large"),
        ], slots=(3, 3)),
        kcol("Wird geprüft", "2 von 2", [
            kcard("#42", "Mobilen Bezahlvorgang fertigstellen", "Kandidat A. Eine Prüfung fehlgeschlagen.", who=["T1"], live="T1",
                  checks=("pfpppr", "4 von 6 bisher"), since="11 Min.", sz="Medium", pr="High", href="TaskTesting.dc.html"),
        ], slots=(2, 2)),
        kcol("Entscheidung nötig", "1 von 3", [
            kcard("#50", "Karte bei Tischreservierung vorab autorisieren", "Ändert eine Zahlungsregel.", who=["L"], since="wartet 12 Min.", sz="Medium", pr="High", cls="you"),
        ], slots=(1, 3)),
        kcol("Abgeschlossen", "6 Versionen", [
            kcard("#41", "Reservierungsformular", "Version 6 · heute 08:52", who=["B2", "T1"], cost="3,20 $", sz="Medium"),
        ]),
    ]
    main = (tabs("work") + note("Length test. The fixed labels are replaced by longer stand-ins to check that nothing is cut off. The IDE ships English and Chinese.", "info")
            + flow("<b>Läuft.</b> 1 Karte heute abgeschlossen · 1 zurückgegeben · nichts hängt fest") + board(cols))
    out = app(main, "", right_on=None, **kw)
    for a, b in _DE:
        out = out.replace(a, b)
    out = re.sub(r'(<span class="sz sz\d" title="Size: \w+">)Medium<', r"\1Mittel<", out)
    out = re.sub(r'(<span class="sz sz\d" title="Size: \w+">)Large<', r"\1Groß<", out)
    return out.replace(">High</span>", ">Hoch</span>")


# ---------------------------------------------------------------- the same screens, dark and small
import s_task
import s_work

USES = ["s_task", "s_work"]  # build.py adds their extra styles when this module is built alone
use(TFT)


def board_small():
    places = place("#42", "run", href="TaskTesting.dc.html") + place("#44", "run")
    return app(s_work.board_main(), "", places=places, right_on=None, small=True,
               factory="Factory running · 3 building · 2 testing · 1 needs you")


def task_small():
    """In a small window the result keeps the main area; the failed check becomes one line with a way to its details."""
    main = (tabs("result")
            + browser_bar("atlas:5173/checkout")
            + note("<b class=\"b\">Check 2 failed on candidate A.</b> The footer covers Pay.", "err", actions=btn("Details", "gh", small=True))
            + stage(checkout("A", width=280)))
    thread = (msg("You", "10:09", f'{at("Tester-1")} Why did check 2 fail?')
              + msg("T1", "10:09", "At 375 px the footer is fixed to the bottom and covers Pay. Scrolling never uncovers it. I am still running check 6.", live=True,
                    below=s_task.info("Answered on the side. The run did not stop.")))
    right = panel(s_task.title42(), thread, facts=tag("Testing", "a") + tag("Candidate A", "q") + '<span class="nw">11 min</span>',
                  people=people_bar([("L", "idle"), ("B1", "on #46"), ("T1", "working")]),
                  foot=composer("<b>Everyone on #42</b>", "Message the task."), width=320)
    places = place("#42", "run", on=True) + place("#44", "run")
    return app(main, right, branch="factory/42-mobile-checkout", worktree=True, places=places, right_on="task", small=True,
               below=stepline("T1", 6, 8, "Check 6: no layout jump when the keyboard opens", "Opening the keyboard and measuring the shift", "live"))


def session_card():
    """The title bar as the IDE has it today: the session this window is in, then up to three recent sessions as small
    state buttons. Hover or focus shows the card; a waiting question is answered there without switching."""
    places = (place("#50 Authorise the card when the table is held", "need", href="Decision.dc.html")
              + place("#42 Finish mobile checkout", "run", href="TaskTesting.dc.html") + place("#44 Payment recovery", "run"))
    def o(k, label, about="", pick=False):
        a = f'<span class="m">{about}</span>' if about else ""
        return (f'<button class="row g8" role="radio" aria-checked="{"true" if pick else "false"}" style="padding:5px 8px;border-radius:6px;text-align:left;'
                f'box-shadow:inset 0 0 0 {"2px var(--ac)" if pick else "1px var(--ce)"};background:var(--is)">{kbd(k)}<span class="col grow"><b class="b">{label}</b>{a}</span></button>')
    card_ = ('<section class="pop" role="dialog" aria-label="Session: #50 Authorise the card when the table is held" data-session-card style="right:52px;top:38px;width:360px;background:var(--is)">'
             f'<div class="row g6">{tag("Has a question for you", "w")}<span class="grow"></span><span class="m t">waiting 12 min</span></div>'
             '<b class="b" style="font-size:13px">#50 Authorise the card when the table is held</b>'
             '<span class="m">“This changes a payment rule, so it is yours to decide. I recommend allowing it for #50 only.”</span>'
             + kv([("Where", "Main checkout. No worktree until you allow it."), ("Changed", '<span class="mono">hold.ts</span> +8 −7, proposed, not applied')]).replace('class="kv"', 'class="kv" style="margin:0"')
             + '<div class="col g6" role="radiogroup" aria-label="Allow the change to the payment rule?" style="border-top:1px solid var(--ce);padding-top:8px">'
             '<b class="b">Allow the change to the payment rule?</b>'
             + o("1", "Allow for #50 only", "It starts when a Builder is free.", True) + o("2", "Ask for changes") + o("3", "Decline", "The rule stays as it is.")
             + '<div class="fld" role="textbox" aria-label="Or type another answer"><span style="color:var(--f3)">Or type another answer</span></div>'
             + f'<div class="row g6">{btn("Answer", "p", key="↵", small=True)}<span class="grow"></span>{btn("Open Session", "gh", href="Decision.dc.html", small=True)}</div></div>'
             '<span class="m t" style="border-top:1px solid var(--ce);padding-top:6px">Click to switch · ⌥-click for the chat only</span></section>')
    html = app(s_work.board_main(), s_work.lead_panel(), places=places, right_on="lead", overlay=card_)
    return html.replace('class="slt need"', 'class="slt need" aria-expanded="true"', 1)


SCREENS = [
    S("StartHere", "Start here", start(), "start"),
    S("BoardDark", "The board in the dark theme", s_work.work(theme="dark"), "states"),
    S("TaskDark", "A task in the dark theme", s_task.testing(theme="dark"), "states"),
    S("BoardSmall", "The board in a 900 × 600 window", board_small(), "states", 900, 600),
    S("TaskSmall", "A task in a 900 × 600 window", task_small(), "states", 900, 600),
    S("SessionCard", "Title bar today: recent sessions and their card", session_card(), "states"),
    S("BoardEmpty", "Empty board: a new project before the first request", board_empty(), "states"),
    S("BoardLong", "Long labels: nothing is cut off", board_long(), "states"),
]
