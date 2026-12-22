"""Starting a factory: a new project, an existing project, one review, the first minute.

The existing-project story (Enable, Rebuild, Activation, FirstBoard) happens on Friday 18 December, before the day of #42.
The history gives 37 delivered pieces of work, so the first planned card is #38."""
from kit import *

use(TFT)

EXTRA_CSS = r"""
/* s_setup */
.su-act{display:flex;align-items:center;gap:14px;padding:11px 12px;border-radius:8px;width:100%;color:var(--fg)}
.su-act:hover{background:var(--hv);color:var(--fg)}.su-act.on,.su-act.on:hover{background:var(--sel)}
.su-act .m{line-height:17px}.su-act.on .m,.su-act.on svg{color:var(--fg)}
.su-rp{display:flex;align-items:center;gap:10px;padding:7px 10px;margin:0 6px;border-radius:6px;color:var(--fg)}.su-rp:hover{background:var(--hv);color:var(--fg)}
.su-rp .pj{width:28px;height:28px;font-size:11px}
.su-st{display:inline-flex;align-items:center;gap:5px;font-size:11px;line-height:16px;color:var(--f2);white-space:nowrap}
.su-as{display:grid;grid-template-columns:92px 1fr;gap:8px;padding:6px 0;font-size:12px;line-height:17px;align-items:start}.su-as+.su-as{border-top:1px solid var(--bd)}
.su-as>span:first-child{color:var(--f2)}
.su-v{display:flex;align-items:flex-start;gap:6px;width:100%}.su-v>span{flex:1;min-width:0}.su-v svg{margin-top:3px;color:var(--f2)}.su-v:hover{color:var(--lk)}
.su-sr{display:grid;grid-template-columns:16px 16px minmax(0,1fr) max-content;gap:10px;padding:10px 12px;align-items:start;font-size:12px;line-height:17px}.su-sr+.su-sr{border-top:1px solid var(--bd)}
.su-sr>svg,.su-sr>input{margin-top:2px}
.su-h{display:flex;align-items:center;gap:8px;min-height:24px;border-bottom:1px solid var(--bd);padding-bottom:4px}.su-h h2{font-weight:600}
.su-row{display:flex;align-items:center;gap:8px;min-height:27px;padding:3px 12px;font-size:12px;line-height:17px;width:100%}
button.su-row:hover{background:var(--hv)}
.su-fix{display:flex;align-items:center;gap:10px;padding:7px 12px;font-size:12px;line-height:17px}.su-fix.on{background:var(--sel)}.su-fix.on .m{color:var(--fg)}
.su-kv .kv{margin:0}.su-ask{border-radius:8px;background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn);color:var(--fg);padding:12px 14px;display:flex;flex-direction:column;gap:8px;font-size:12px;line-height:17px}
.su-g{display:flex;align-items:baseline;gap:6px;padding:10px 12px 3px;font-size:12px;font-weight:600}.su-g span{font-weight:400;font-size:11px;color:var(--f2)}
"""

def facts(pairs):
    """kv() without the browser's own space above and below a <dl>."""
    return f'<div class="su-kv">{kv(pairs)}</div>'


SCRIM = '<div style="position:absolute;inset:0;background:rgba(0,0,0,.22);z-index:7"></div>'
NOTYET = "Factory not started"


# ---------------------------------------------------------------- helpers
def plain(html):
    """A project without a factory: the right stripe has no Lead, Task or Team yet."""
    for icon, label in (("chat", "Lead"), ("board", "Task"), ("users", "Team")):
        html = html.replace(sbtn(icon, label), "")
    return html


def start_window(main, left, overlay="", **kw):
    """The Welcome window: the IDE frame with no project and no stripes."""
    h = app(main, left=left, project=False, right_on=None, factory="", res="", host=None, overlay=overlay, **kw)
    h = re.sub(r'<div class="sp">.*?</div>', "", h, flags=re.S)
    return h.replace('<div class="bd">', '<div class="bd" style="padding:0 8px">', 1)


def setup_tabs(files=()):
    """The tab row of a project that has no factory yet: file tabs, then the setup page. No Work, Plan or stage."""
    f = "".join(f'<span class="tab">{ic("code", 14)}{n}{ic("x", 12)}</span>' for n in files)
    return (f'<div class="tabs" role="tablist">{f}<span class="tab on" aria-current="page">{ic("bolt", 14, "color:var(--lk)")}Factory setup{ic("x", 12)}</span></div>')


def head(title, text, right=""):
    return (f'<div class="row g16" style="flex:none;padding:14px 20px 10px"><div class="col g2 grow"><h1 class="b" style="font-size:15px;line-height:20px">{title}</h1>'
            f'<p class="m s">{text}</p></div>{right}</div>')


def foot_bar(text, buttons):
    return f'<div class="bar" style="min-height:56px;padding:12px 20px"><span class="s m grow">{text}</span><div class="btns">{buttons}</div></div>'


def sect(title, body, action="", grow=False):
    a = f'<span class="grow"></span>{action}' if action else ""
    return f'<section class="sec" style="gap:8px{";flex:1" if grow else ""}"><div class="su-h"><h2>{title}</h2>{a}</div>{body}</section>'


def change(what):
    return f'<button class="lk s" aria-label="Change {what}">Change</button>'


# ---------------------------------------------------------------- 1 Welcome
def welcome_parts():
    def proj(ini, name, path, color, state="", href="#"):
        return (f'<a class="su-rp" href="{href}"><span class="pj" style="background:{color}">{ini}</span>'
                f'<span class="col grow"><span class="el">{name}</span><span class="m t el">{path}</span></span>{state}</a>')
    run = '<span class="su-st"><span class="sm8 run"></span>Running on atlas</span>'
    paused = f'<span class="su-st">{ic("pause", 12)}Paused</span>'
    left = left_panel("Recent projects", '<div class="col g2">'
                      + proj("TT", "Table for Two", "atlas:~/table-for-two", TFT["color"], run, "Board.dc.html")
                      + proj("CR", "Coin Run", "~/dev/coin-run", COIN["color"], paused, "CoinBoard.dc.html")
                      + proj("IT", "invoice-tools", "~/dev/invoice-tools", "var(--f3)")
                      + proj("PS", "personal-site", "~/dev/personal-site", "var(--f3)") + "</div>",
                      width=340, tools=ib("search", "Search recent projects", size=24))

    def act(icon, title, text, href=None, on=False, key=""):
        inner = (f'{ic(icon, 20, "color:var(--f2)")}<span class="col grow"><span class="b">{title}</span><span class="m s">{text}</span></span>{key}')
        c = "su-act on" if on else "su-act"
        return f'<a class="{c}" href="{href}">{inner}</a>' if href else f'<button class="{c}">{inner}</button>'
    main = ('<div style="flex:1;display:flex;justify-content:center;padding:112px 40px 40px"><div class="col" style="width:560px;gap:18px">'
            '<h1 class="b" style="font-size:15px;line-height:20px;padding:0 12px">Welcome to OpenIDEA</h1><div class="col g4">'
            + act("plus", "New Project", "Start from an empty folder or a template.")
            + act("bolt", "New Factory Project", "Say what you want built. A team of agents plans, builds and tests it.", "NewFactory.dc.html", True, kbd("⏎"))
            + act("folder", "Open", "Open a folder on this Mac.")
            + act("branch", "Clone Repository", "Get a project from GitHub or another Git server.")
            + act("server", "Remote Development", "Open a project on another machine over SSH.")
            + "</div></div></div>")
    return main, left


def welcome(**kw):
    main, left = welcome_parts()
    return start_window(main, left, **kw)


# ---------------------------------------------------------------- 2 NewFactory
def new_factory(**kw):
    def q(n, text, options, hint, label):
        return (f'<div class="col g6"><div class="row g6" style="align-items:baseline"><span class="m s" style="width:8px">{n}</span><span class="b">{text}</span></div>'
                f'<div class="row" style="padding-left:14px">{seg(options, 0, label)}<span class="m s">{hint}</span></div></div>')

    def assume(label, value, sub=""):
        s = f'<br><span class="m t">{sub}</span>' if sub else ""
        return f'<div class="su-as"><span>{label}</span><button class="su-v" title="Change {label.lower()}"><span>{value}{s}</span>{ic("chev", 12)}</button></div>'
    left = ('<div class="col" style="flex:1;min-width:0;gap:18px"><div class="fr" style="gap:6px"><label for="su-want" class="b" style="font-size:13px;color:var(--fg)">What do you want built?</label>'
            '<textarea id="su-want" class="fld foc" rows="3" style="line-height:20px">A booking site for a small restaurant: tables, menu, and a deposit by card.</textarea></div>'
            f'<div class="row" style="padding-top:2px">{av("L")}<span class="s m"><b class="b" style="color:var(--fg)">Three questions from the Lead.</b> Each already has an answer. Change only what is wrong.</span></div>'
            + q(1, "Who is it for?", ["Guests first", "Staff first", "Both at once"], "Staff get their view later.", "Who is it for")
            + q(2, "Phone first or desktop first?", ["Phone first", "Desktop first"], "Most guests book on a phone.", "Phone or desktop")
            + q(3, "Where should it run?", ["On atlas, a server", "This Mac"], "Work goes on while this Mac sleeps.", "Where it runs")
            + "</div>")
    right = ('<section class="col" style="width:320px;flex:none;background:var(--is);border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:10px 14px 6px" aria-label="What the factory will assume">'
             '<h2 class="b" style="padding-bottom:4px">What the factory will assume</h2>'
             + assume("Kind", "Web app")
             + assume("First outcome", "A visitor can book a table")
             + assume("Team", "Lead, 3 Builders, 2 Testers", "Designer, Architect and Reviewer join when needed")
             + assume("Spend", "Up to $60")
             + assume("Memory, disk", "Up to 16 GB, 40 GB")
             + assume("Review date", "Friday 8 January", "The work stops there until you renew it")
             + assume("Folder", '<span class="mono">atlas:~/table-for-two</span>')
             + "</section>")
    dlg = dialog("New Factory Project", f'<div class="row top" style="gap:24px;padding-top:6px">{left}{right}</div>',
                 '<span class="s m grow">Next is one review of the whole plan. Nothing is created before it.</span>'
                 + btn("Cancel", "sc", href="Welcome.dc.html") + btn("Review and start", "p", href="Activation.dc.html", key="⌘⏎"), width=920)
    main, lp = welcome_parts()
    return start_window(main.replace("<h1", "<h2").replace("</h1>", "</h2>"), lp, overlay=SCRIM + dlg, **kw)


# ---------------------------------------------------------------- 3 Enable
def enable(**kw):
    tree = (tree_row("table-for-two", 0, "folder", open_=True) + tree_row("docs", 1, "folder", open_=False)
            + tree_row("src", 1, "folder", open_=True) + tree_row("booking", 2, "folder", open_=False)
            + tree_row("checkout", 2, "folder", open_=True) + tree_row("CheckoutPage.tsx", 3, "code") + tree_row("PayFooter.tsx", 3, "code")
            + tree_row("layout", 2, "folder", open_=False) + tree_row("menu", 2, "folder", open_=False) + tree_row("payments", 2, "folder", open_=False)
            + tree_row("tests", 1, "folder", open_=False) + tree_row("package.json", 1) + tree_row("README.md", 1))

    def src(icon, name, text, state, on=True, disabled=False, below=""):
        return (f'<div class="su-sr"><input type="checkbox" aria-label="Read {name}"{" checked" if on else ""}{" disabled" if disabled else ""}>'
                f'{ic(icon, 16, "color:var(--f2)")}<div class="col g4"><span><b class="b" style="font-size:13px">{name}</b><br><span class="m">{text}</span></span>{below}</div>{state}</div>')

    def st(icon, word, c="var(--f2)"):
        return f'<span class="su-st" style="font-size:12px">{ic(icon, 14, f"color:{c}")}{word}</span>'
    sources = ('<div class="lst">'
               + src("commit", "Commits", "412 commits on <span class=\"mono\">main</span> and its branches", st("check", "Done", "var(--ok)"))
               + src("branch", "Worktrees", "3 worktrees, 2 with uncommitted work", st("check", "Done", "var(--ok)"))
               + src("chat", "Past agent sessions", "5 of 9 read. Now: “Menu page, photos and prices”, 3 December", st("spin", "Running", "var(--ac)"),
                     below=meter(55, "a"))
               + src("git", "GitHub issues", "Issues and pull requests of this repository, read only", st("clock", "Next"))
               + src("list", "Jira", "Not signed in, so it is skipped. You can add it later in Settings.",
                     btn("Sign In…", "sc", small=True), on=False, disabled=True)
               + "</div>")

    def item(name, text, icon):
        return f'{ic(icon, 14, "color:var(--f2)")}<span class="grow el">{name}</span><span class="m nw">{text}</span>'
    side = ('<div class="col" style="width:350px;flex:none;gap:20px">'
            + sect("Left untouched", '<p class="s m">Two worktrees have uncommitted work. The factory does not move, commit or clean it.</p>'
                   + lst([item('<span class="mono">tft-menu-photos</span>', "4 changed files", "branch"),
                          item('<span class="mono">tft-deposit-text</span>', "2 changed files", "branch")]))
            + sect("Partial history", '<p class="s m">Two sessions have no transcript. Only their dates and commits are known, and cards made from them will say so.</p>'
                   + lst([item("Table availability", "24 November", "chat"), item("Staff sign-in", "26 November", "chat")]))
            + "</div>")
    main = (setup_tabs(["CheckoutPage.tsx"])
            + note("<b class=\"b\">Reading only.</b> Nothing is written to the project until you approve the review.", "info")
            + head("Enable Factory", "First the factory reads what has already been done here, so the team starts from your real history.",
                   '<span class="s m nw">About 2 min left</span>')
            + f'<div class="pane two" style="padding:6px 20px 16px"><div class="col grow" style="gap:20px">'
            + sect("What to read", sources)
            + f'<div class="row top s m">{ic("undo", 14, "margin-top:2px")}<span>You can cancel at any time. What was read is kept on this Mac, and Enable Factory continues from there.</span></div>'
            + sect("Found so far", lst([
                f'<span class="grow">{t}</span><span class="m">{w}</span>' for t, w in (
                    ("Finish mobile checkout", "Started, not finished"), ("Deposit rules", "Delivered, 12 tests recorded"), ("Staff sign-in", "Delivered, no check found"))])
                + '<span class="s m">You can correct all of this in the next step.</span>')
            + f'</div>{side}</div>'
            + foot_bar("OpenIDEA tells you when the review is ready.", btn("Cancel", "sc") + btn("Continue in background", "p", href="Rebuild.dc.html")))
    return plain(app(main, left=left_panel("Project", tree, width=240), left_on="project", host=None, right_on=None, needs=0,
                     factory="Reading the history · 5 of 9 sessions", res="", **kw))


# ---------------------------------------------------------------- 4 Rebuild
def rebuild(**kw):
    ver = f'<span class="su-st" style="color:var(--ok)">{ic("shield", 12)}Verified</span>'
    dlv = f'<span class="su-st">{ic("commit", 12)}Delivered, not verified</span>'

    def group(t, n):
        return f'<div class="su-g">{t}<span>{n}</span></div>'

    def fix(title, text, action, on=False):
        return (f'<div class="su-fix {"on" if on else ""}"><div class="col grow"><span class="b">{title}</span><span class="m">{text}</span></div>{action}</div>')

    def row(name, source, state=""):
        return f'<button class="su-row"><span class="nw" style="width:164px;flex:none">{name}</span><span class="m el grow">{source}</span>{state}</button>'
    left = ('<section class="col" style="width:620px;flex:none;border-right:1px solid var(--bd);overflow:hidden;padding-bottom:8px" aria-label="Proposed cards">'
            + group("Needs your answer", "1")
            + fix("Menu page", "Is commit <span class=\"mono\">7c2e1d0</span> part of it?", f'<span class="su-st wn">{ic("info", 12)}Uncertain match</span>', True)
            + group("Suggested corrections", "3 · without an answer they stay as they are")
            + fix("Home page, Landing page", "Two cards for the same work: same files, same week.", btn("Merge", "sc", small=True))
            + fix("Booking form", "One conversation, two pieces of work: the form and the opening hours.", btn("Split in Two", "sc", small=True))
            + fix("Table availability", "Shown as your work. The commits say Claude Code wrote it.", btn("Correct Who", "sc", small=True))
            + group("Still to do", "8 · accepted")
            + row("Finish mobile checkout", "Session 9 December, 14 commits")
            + row("Table plan drag", "GitHub issue 27, 3 commits")
            + row("Payment recovery copy", "Worktree tft-deposit-text")
            + row("Menu photos load fast", "GitHub issue 30")
            + '<button class="lk s" style="padding:3px 12px;align-self:flex-start">4 more</button>'
            + group("Already delivered", "37 · accepted")
            + row("Deposit rules", "Session 2 December, 12 tests recorded", ver)
            + row("Table availability", "11 commits, no transcript", dlv)
            + row("Staff sign-in", "6 commits, no transcript", dlv)
            + row("Header and footer", "Session 20 November, 5 commits", dlv)
            + '<button class="lk s" style="padding:3px 12px;align-self:flex-start">33 more</button>'
            + "</section>")
    q = (f'<section class="su-ask" aria-label="Needs your answer"><div class="row g6 t"><span class="sm8 need"></span><b class="b" style="color:var(--wn)">Needs your answer</b></div>'
         '<p class="b" style="font-size:13px;line-height:18px">Is commit <span class="mono" style="font-size:13px">7c2e1d0</span> part of Menu page?</p>'
         + facts([("Commit", "“Load images only when they are on screen” · 5 December, by you"),
               ("Changes", '<span class="mono">src/menu/MenuPhoto.tsx</span>, <span class="mono">src/layout/Image.tsx</span>'),
               ("For", "It changes the menu folder, two days after the session."),
               ("Against", "It also changes a shared image part, and no session mentions it.")])
         + f'<div class="row g6" style="padding-top:4px">{btn("Yes", "p", key="1", small=True)}{btn("No", "sc", key="2", small=True)}{btn("Not sure", "sc", key="3", small=True)}'
         '<span class="m t">Not sure keeps the commit unlinked and marked.</span></div></section>')

    def ev(icon, title, text, link):
        return f'{ic(icon, 14, "color:var(--f2)")}<span class="col grow"><span>{title}</span><span class="m t">{text}</span></span><button class="lk">{link}</button>'
    right = ('<section class="col grow" style="padding:14px 20px;gap:18px;overflow:hidden" aria-label="Menu page: evidence">'
             f'<div class="row"><h2 class="b">Menu page</h2>{tag("Still to do", "q")}<span class="m s">Started, not finished</span></div>{q}'
             + sect("Where this card came from", lst([
                 ev("chat", "Session “Menu page, photos and prices”", "Claude Code, 3 December, 41 min", "Open Transcript"),
                 ev("commit", "6 commits, 3 to 4 December", "Made during that session", "Show Commits"),
                 ev("git", "GitHub issue 12, “Menu with prices”", "Open, created 18 November", "Open Issue")]))
             + sect("What is missing", '<p class="s">Prices show. Allergy notes from the issue do not, and no check was ever recorded.</p>')
             + sect("Correct this card", f'<div class="row g6">{btn("Merge With…", "sc", small=True)}{btn("Split…", "sc", small=True)}{btn("Change Who…", "sc", small=True)}{btn("Leave Out", "gh", small=True)}</div>')
             + "</section>")
    main = (setup_tabs()
            + head("What the factory worked out from your history",
                   "45 cards from 412 commits, 9 sessions, 3 worktrees and the GitHub issues. Everything is accepted unless you change it.")
            + f'<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0;border-top:1px solid var(--bd)">{left}{right}</div>'
            + foot_bar(f'<b class="b" style="color:var(--fg)">Verified</b> means a recorded check passed. <b class="b" style="color:var(--fg)">Delivered, not verified</b> means the change was merged, but no check was found.',
                       btn("Save and decide later", "sc") + btn("Continue to the review", "p", href="Activation.dc.html")))
    return plain(app(main, host=None, right_on=None, needs=0, factory=NOTYET + " · history read", res="", **kw))


# ---------------------------------------------------------------- 5 Activation
FIRST5 = [("#38", "Home page", "Small", "From 9 commits, two cards merged"), ("#40", "Menu page", "Medium", "From a session on 3 December"),
          ("#41", "Booking form", "Medium", "From a session on 28 November"), ("#42", "Finish mobile checkout", "Medium", "From a session on 9 December"),
          ("#43", "Table plan drag", "Large", "From GitHub issue 27")]


def activation(**kw):
    m = lambda t: f'<span class="mono">{t}</span>'
    goal = sect("What you hand over", facts([
        ("Goal", '<b class="b">Usable mobile checkout</b>'),
        ("May change", f'{m("src/checkout/**")}, tests, and the pages named in the first cards'),
        ("By request", f'{m("src/layout/**")}, approved by the Lead'),
        ("Protected", f'<span class="row g4">{ic("lock", 12)}{m("src/payments/rules/**")}</span>Any change here comes to you.'),
        ("Finished work", "Goes to <span class=\"mono\">main</span> by itself after a Tester passes it"),
        ("Review date", "Friday 8 January")]), change("the goal and protected areas"))
    backlog = sect('First cards', lst([
        f'<span class="m" style="width:26px;flex:none">{n}</span><span class="col grow"><span class="el">{t}</span><span class="m t el">{w}</span></span>{prio("High") if n == "#42" else ""}{size(s)}' for n, t, s, w in FIRST5])
        + '<span class="s m">Then 3 more. The Lead keeps the order up to date.</span>',
        '<a class="lk s" href="Rebuild.dc.html">See all and sources</a>')

    def lim(label, value, sub="", edited=""):
        return (f'<div class="row" style="min-height:28px;border-bottom:1px solid var(--bd);font-size:12px"><span class="m" style="width:84px;flex:none">{label}</span>'
                f'<span class="{"b" if edited else ""}">{value}</span>{edited}<span class="grow"></span><span class="m t">{sub}</span></div>')
    limits = sect("Limits", '<div class="col">'
                  + lim("Spend", "$60", '<button class="lk">Undo</button>', f'{tag("Edited by you", "a")}<span class="m t nw">was $40</span>')
                  + lim("At once", "3 Builders, 2 Testers")
                  + lim("Memory", "16 GB") + lim("Disk", "40 GB")
                  + lim("Runs on", "atlas", '<a class="lk" href="HostChoice.dc.html">Use another machine</a>') + "</div>", change("the limits"))
    team = sect("Team and models", table(["Role", "Model", ""], [
        ["Lead", "Fable 5.2", "Always on"], ["3 Builders", "Sonnet 5.6", "When there is work"], ["2 Testers", "Haiku 5.5", "When there is work"],
        ["Designer", "Sonnet 5.6", "When asked"], ["Architect", "Opus 5.6", "When asked"], ["Reviewer", "Sonnet 5.6", "When asked"]]), change("the team and models"))

    def oq(n, text, options, label):
        return f'<div class="col g6"><span class="s"><span class="m">{n}</span>&nbsp; {text}</span><div class="row">{seg(options, 0, label)}</div></div>'
    questions = sect("Open questions", '<p class="s m">The marked answers are used if you skip these.</p>'
                     + oq(1, "Keep the table when a card is declined?", ["Yes, for 10 minutes", "No"], "Keep the table")
                     + '<div style="height:2px"></div>'
                     + oq(2, "Is English enough for the first version?", ["Yes", "Add a language"], "Language"), '<span class="s m">2</span>')

    def fl(name, text):
        return f'<span class="mono" style="width:118px;flex:none">{name}</span><span class="m el">{text}</span>'
    files = sect("Files to add", '<span class="s">New folder <span class="mono">.openidea/factory/</span></span>'
                 + lst([fl("plan.md", "Goal, first cards and order"), fl("delegation.yaml", "What the team may do"), fl("team.yaml", "Roles and models"),
                        fl("limits.yaml", "Spend, memory, disk"), fl("checks.yaml", "How work is tested")])
                 + '<span class="s m">No existing file is changed. Your two worktrees with uncommitted work stay as they are.</span>',
                 '<button class="lk s">Preview</button>')
    col = lambda a, b: f'<div class="col" style="flex:1;min-width:0;gap:26px">{a}{b}</div>'
    main = (setup_tabs()
            + head("Review and start", "Everything the factory assumed is on this page. Change what is wrong, then start. Nothing has been written yet.")
            + f'<div class="pane two" style="padding:10px 20px 16px;gap:36px">{col(goal, backlog)}{col(limits, team)}{col(questions, files)}</div>'
            + foot_bar("If starting stops half-way, nothing is left half-written. You can safely start again.",
                       btn("Save and decide later", "sc") + btn("Start the factory", "p", href="FirstBoard.dc.html", key="⌘⏎")))
    return plain(app(main, host=None, right_on=None, needs=0, factory=NOTYET + " · review saved 14:16", res="", **kw))


# ---------------------------------------------------------------- 6 Sources
def lead_panel(rows, when, body="", earlier=True, width=360):
    return panel("Lead", briefing(rows, when, earlier) + body,
                 tools=btn("Pause the factory", "gh", icon="pause", small=True) + ib("clock", "Earlier conversations", size=24),
                 foot=composer("<b>Lead</b>", "Ask about anything the team is doing. Asking never pauses the work."), width=width, end=False, label="Lead")


def board_1010():
    """The board at 10:10, as s_work.py draws it. Only its edges show behind the Settings dialog."""
    c = [kcol("Planned", "ordered by the Lead", [
            kcard("#47", "Email confirmation", "Starts when a Builder is free.", checks=("----", "4 checks"), sz="Medium", tags=tag("Next")),
            kcard("#52", "Staff view of the day", "After #47. Needs the booking list from #41.", checks=("-----", "5 checks"), sz="Large"),
            kcard("#53", "Opening hours editor", "Later, before polish.", checks=("---", "3 checks"), sz="Small", pr="Low")],
            foot=f'<button class="chip c">{ic("plus", 14)}Ask the Lead</button>'),
         kcol("Building", "3 of 3", [
            kcard("#44", "Payment recovery copy", "Rewording the declined-card message.", who=["B2"], live="B2", since="38 min", sz="Medium", pr="High"),
            kcard("#43", "Table plan drag", "Dragging a table onto the floor plan.", who=["B3"], live="B3", since="1 h 12 min", sz="Large"),
            kcard("#46", "Phone layout polish", "Small fixes while #42 is being tested.", who=["B1"], live="B1", since="9 min", sz="Small", pr="Low"),
            ghost("<b>Held.</b> A fourth Builder waits for memory: 11 of 16 GB is in use.")], slots=(3, 3)),
         kcol("Testing", "2 of 2", [
            kcard("#42", "Finish mobile checkout", "Candidate A. One check failed, one still running.", who=["T1"], live="T1", checks=("pfpppr", "4 of 6 so far"), since="11 min", sz="Medium", pr="High"),
            kcard("#45", "Menu photos load fast", "Measuring the menu page on a slow connection.", who=["T2"], live="T2", checks=("pr-", "1 of 3 so far"), since="6 min", sz="Small")], slots=(2, 2)),
         kcol("Needs you", "1 of 3", [
            kcard("#50", "Authorise the card when the table is held", "Changes a payment rule. The Lead cannot approve that.", who=["L"], since="waiting 12 min", sz="Medium", pr="High", cls="you")], slots=(1, 3)),
         kcol("Done", "6 versions", [
            kcard("#41", "Booking form", "Version 6 · today 08:52", who=["B2", "T1"], cost="$3.20", sz="Medium"),
            kcard("#40", "Menu page", "Version 5 · yesterday", who=["B1", "T2"], cost="$4.05", sz="Medium"),
            kcard("#38", "Home page", "Version 4 · 20 Dec", who=["B1", "T1"], cost="$2.10", sz="Small")])]
    return (tabs("work") + flow("<b>Flowing.</b> 1 card done today · 1 sent back · a card takes about 1 h 30 min · nothing is stuck") + board(c))


def sources(**kw):
    nav = ["Appearance", "Editor", "Agents", "  Providers", "  Coding Agents", "  Swarm", "  Permissions", "  Rules &amp; Memory", "  Skills", "  MCP",
           "  Agent Plugins", "  Automations", "  Observability", "Factory", "  Delegation", "  Limits", "  Sources"]

    def link(icon, name, text, when, state):
        return (f'{ic(icon, 16, "color:var(--f2)")}<span class="col grow"><span class="b">{name}</span><span class="m">{text}</span></span>'
                f'<span class="col" style="align-items:flex-end"><span class="nw">Refreshed {when}</span>{state}</span>{ib("restart", f"Refresh {name} now", size=24)}')
    up = f'<span class="su-st">{ic("check", 12, "color:var(--ok)")}Up to date</span>'
    rec = f'<span class="su-st">{ic("check", 12, "color:var(--ok)")}Caught up on 3 changes</span>'
    listing = lst([link("git", "GitHub", "Issues and pull requests of table-for-two", "10:06", up),
                   link("list", "Jira", "Project TFT, open tickets", "10:05", up),
                   link("sides", "Azure DevOps", "Connection lost at 09:21, back at 10:02. No card was added twice.", "10:02", rec)])
    rec_rows = hist([("10:06", "F", "<span>Refresh found the issue closed. Its task was still in Planned.</span>"),
                     ("10:07", "L", "<span>Searched <span class=\"mono\">main</span>: nothing sends an email yet.</span>"),
                     ("10:07", "L", "<span>Kept #47 in Planned and wrote the reason on the task.</span>")])
    diff = card("GitHub issue 29 was closed, but #47 Email confirmation is still planned here",
                facts([("On GitHub", "Closed at 09:48 with the comment “Tidying up old issues”"),
                      ("Here", "#47 is next in Planned, not started"),
                      ("The Lead", '<b class="b">Kept #47 in Planned.</b> The issue was closed in a tidy-up, and the work is not done.'),
                      ("Allowed by", "Your delegation: the Lead decides the order and scope of planned work")])
                + f'<div class="col g2" style="padding-top:4px">{hd("Record")}{rec_rows}</div>',
                icon="diff", foot=btn("Open #47", "sc", href="TaskPlanned.dc.html", small=True) + btn("Drop #47 Instead", "gh", small=True)
                + '<span class="grow"></span><span class="m t">Nothing is needed from you.</span>')
    content = (f'<div class="row top"><div class="col g2 grow"><h2 class="b" style="font-size:15px;line-height:20px">Sources</h2>'
               f'<p class="s m">Where work comes from. These links are read only: the factory never writes to them.</p></div>{btn("Add Source…", "sc", icon="plus", small=True)}</div>'
               + listing + '<p class="s m">Refreshed every 15 minutes, and after a lost connection.</p>'
               + sect("Settled by the Lead", diff, '<span class="s m">1 difference</span>'))
    dlg = settings("Settings", nav, "Sources", content, width=1000, height=720)
    right = lead_panel([
        ("Now", "3 building, 2 in testing. #42 failed one check on candidate A."),
        ("Since", "Since you left at 08:40: #41 Booking form is done. 2 requests between teammates, both answered."),
        ("Next", "#47 Email confirmation starts when a Builder is free, in about 20 minutes."),
        ("Watch", "Memory is at 11 of 16 GB, so a fourth Builder is held."),
        ("Needs you", "#50 would change a payment rule. That is yours to decide.")], "Updated 10:10")
    return app(board_1010(), right, places=place("#42 Finish mobile checkout", "run") + place("#44 Payment recovery", "run"),
               overlay=SCRIM + dlg, **kw)


# ---------------------------------------------------------------- 7 FirstBoard
def first_board(**kw):
    c = [kcol("Planned", "ordered by the Lead", [
            kcard("#38", "Home page", "Being assigned now.", checks=("---", "3 checks"), sz="Small", tags=tag("Next")),
            kcard("#40", "Menu page", "Started before. Allergy notes are missing.", checks=("----", "4 checks"), sz="Medium"),
            kcard("#41", "Booking form", "Checkout needs this first.", checks=("-----", "5 checks"), sz="Medium"),
            kcard("#42", "Finish mobile checkout", "After #41.", checks=("------", "6 checks"), sz="Medium", pr="High"),
            kcard("#43", "Table plan drag", "Can run beside the others.", checks=("----", "4 checks"), sz="Large")],
            foot='<button class="lk s" style="align-self:flex-start">3 more planned</button>'),
         kcol("Building", "0 of 3", [ghost(f'<span class="row g6 top">{ic("spin", 14, "color:var(--ac);margin-top:2px")}<span><b>Assigning.</b> The Lead is giving #38 Home page to Builder 1.</span></span>')], slots=(0, 3)),
         kcol("Testing", "0 of 2", [ghost("When a Builder finishes a card, a Tester checks it here.")], slots=(0, 2)),
         kcol("Needs you", "0 of 3", [ghost("Decisions only you can make will wait here.")], slots=(0, 3)),
         kcol("Done", "", [ghost("Tested work lands here. Each one is a version you can go back to.")],
              foot='<a class="lk s" href="Rebuild.dc.html" style="align-self:flex-start">37 delivered before the factory</a>')]
    main = (tabs("work")
            + note("<b class=\"b\">The factory is running.</b> 5 files were added in <span class=\"mono\">.openidea/factory/</span>. Nothing else in the project changed.", "okn",
                   btn("Show Files", "gh", small=True) + ib("x", "Dismiss", size=24))
            + flow("<b>Just started.</b> 8 cards planned from your history", ib("filter", "Filter the board", size=24) + ib("search", "Find a task", size=24))
            + board(c))
    right = lead_panel([("Now", "I am giving #38 Home page to Builder 1."),
                        ("Next", "#40 Menu page and #43 Table plan drag start beside it, in a few minutes."),
                        ("Needs you", "Nothing.")], "Updated 14:20", earlier=False,
                       body=msg("L", "14:20", "The pages come first, because checkout needs the booking form. The first result to look at will be the home page. "
                                "You can close the IDE. The team works on atlas and keeps going."))
    return app(main, right, needs=0, factory="Factory running · 0 building · 0 testing · nothing needs you",
               res="CPU 1 of 8 · Memory 3 of 16 GB · Disk 6 of 40 GB · $0 of $60", **kw)


SCREENS = [
    S("Welcome", "1. Welcome: one new entry", welcome(), "setup"),
    S("NewFactory", "2. A new project: one sentence, three questions", new_factory(), "setup"),
    S("Enable", "3. An existing project: reading its history", enable(), "setup"),
    S("Rebuild", "4. What the factory worked out, and how to correct it", rebuild(), "setup"),
    S("Activation", "5. One review before the factory starts", activation(), "setup"),
    S("Sources", "Sources: GitHub, Jira and Azure DevOps kept fresh", sources(), "setup"),
    S("FirstBoard", "6. The first minute after starting", first_board(), "setup"),
]
