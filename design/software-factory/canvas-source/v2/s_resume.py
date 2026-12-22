"""Durable work: the whole host goes down in the middle of everything, and the factory resumes by itself.
Owner's request, 22 December: "this workflows should be durable, if it goes down, it can always resume". Sample, not built."""
from kit import *

USES = ["s_design"]


def resume(**kw):
    use(TFT)
    stp = lambda cls, t, a, b: f'<span class="stp {cls}"><b>{t}</b><span>{a}</span><span>{b}</span></span>'
    line = ('<section class="sec">' + hd("What happened") + '<div class="dz-st">'
            + stp("dn", "14:02 atlas went down", "Power cut. Three tasks", "were in the middle of work")
            + stp("dn", "14:04 atlas came back", "The factory started itself", "No window was open")
            + stp("dn", "14:04 Record checked", "Last saved step of each task", "compared with its files")
            + stp("dn", "14:05 Work resumed", "Same people, same worktrees", "same conversations")
            + stp("cu", "Now", "3 of 3 going again", "Nothing needs you") + "</div></section>")
    who = lambda k, n: f'<span class="row g6">{av(k, True)}<span class="nw">{n}</span></span>'
    ok = lambda t: f'<span class="row g6">{ic("check", 14, "color:var(--ok)")}<span>{t}</span></span>'
    rows = [
        ["<b class=\"b\">#47</b> Email confirmation", who("B2", "Builder 2"), "Step 5 of 9, saved 14:01", "Step 6, editing one file", ok("Step 6, from its start")],
        ["<b class=\"b\">#43</b> Table plan drag", who("T2", "Tester 2"), "Check 3 of 5, saved 14:00", "Check 4, half run", ok("Check 4, from its start")],
        ["<b class=\"b\">#44</b> Payment recovery copy", who("T1", "Tester 1"), "Check 1 of 4, saved 13:58", "Check 2, a test payment", ok("Asked the test provider first. It had gone through, so it was not sent again")],
    ]
    tb = f'<section class="sec">{hd("Each task, from its last saved step")}{table(["Task", "Who", "Saved", "Cut off in the middle", "Resumed at"], rows)}</section>'
    kept = card("Kept", checks([("p", "Every message, decision and access you gave", ""), ("p", "Files in all three worktrees, unsaved agent edits too", ""),
                                ("p", "Your unsaved edit in PayFooter.tsx", ""), ("p", "Results of checks that had finished", "")]), icon="archive")
    redone = card("Done again", '<span>Three half-finished steps, about 4 minutes of work and $0.20.</span><span class="m">A step is the most that can be lost. It is saved before it starts and again when it ends.</span>', icon="rerun")
    rules = card("If it cannot resume safely", '<span>The task stops and says why. It never guesses.</span><span class="m">A payment, a message or a release is looked up before it is repeated. '
                 'If the answer is unclear, the card moves to Needs you. After three failed restarts the task is held and the rest go on.</span>', icon="shield")
    main = (tabs("work") + note("<b>atlas restarted at 14:04 and the work resumed by itself.</b> Nothing finished was lost.", "okn", btn("Back to Work", "gh", href="Board.dc.html", key="⌘[", small=True))
            + f'<div class="dz-c" style="padding:16px 20px;gap:18px">{line}{tb}<div class="row top" style="gap:12px;align-items:stretch">'
            + "".join(c.replace('class="card', 'style="flex:1;min-width:0" class="card', 1) for c in (kept, redone, rules)) + "</div></div>")
    thread = (event("<b>atlas went down</b> · 14:02") + event("<b>Factory resumed</b> · 14:05 · 3 of 3 tasks")
              + msg("L", "14:05", "atlas lost power for two minutes. All three tasks are going again from their last saved step. One test payment was already through, so I did not let it run twice.",
                    below=attach("run", "Restart record", "14:02 to 14:05 · 3 tasks"))
              + msg("You", "14:20", "What if it happens at night?")
              + msg("L", "14:20", "The same. It does not need this window or you. You would read about it in the morning update."))
    right = panel("Lead", thread, width=360, label="Lead", tools=ib("clock", "Earlier", size=24), foot=composer("<b>Lead</b>", "Ask about anything the team is doing."))
    return app(main, right, right_on="lead", needs=0, places=place("Lead", "run", on=True) + place("#47 Email confirmation", "run") + place("#43 Table plan drag", "run"),
               factory="Factory running · 1 building · 2 testing · nothing needs you", res="CPU 4 of 8 · Memory 9 of 16 GB · Disk 18 of 40 GB · $28 of $60", **kw)


SCREENS = [S("Resume", "The server goes down in the middle of work, and everything resumes", resume(), "host")]
