#!/usr/bin/env python3
"""Lay the screens out on the canvas: writes ../project/canvas.json from the rows below.

Each board's size comes from its own `$preview`, its title from its `<title>`. A screen that is
not in a row lands in the last row, so nothing is left off the canvas. Run from anywhere:

    python3 design/azure-view/canvas-source/layout.py
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.join(HERE, "..", "project")
GAP, ROW_GAP, TITLE_UP = 80, 420, 300

ROWS = [
    ("system", "The system, live", ["Main", "MainVolume", "Azure", "AzurePast", "Environments", "Journey", "Activity"]),
    ("run", "Run and react", ["Pipeline", "Alerts", "Incident", "Logs", "Delivery"]),
    ("resources", "Each resource, one page",
     ["Resources", "App", "Postgres", "ServiceBus", "Config", "Registry", "Redis", "Storage", "Network"]),
    ("access", "Access, cost, settings", ["Access", "Cost", "Settings", "Local", "Upcoming"]),
    ("ide", "Part of the IDE", ["Ask", "Compare", "Editor", "Everywhere", "Tools"]),
    ("states", "Every state", ["States", "StatesEmpty", "Narrow"]),
    ("ideas", "Explorations", []),       # every *Idea board
    ("light", "Islands Light", []),      # every *Light board
    ("parts", "The parts: one map, one kit", ["Map", "Signals"]),
]
POP_ROWS = [  # the "Popups" page. The owner: "the first line should be all that relate to code ... including hover and all"
    ("pop_code", "Code: everything that shows code", ["PopHover", "PopHoverMore", "PopComplete", "PopFixes", "PopTargets", "PopGutter",
                                                      "PopEditorTools", "PopDebug", "PopDiff", "PopFind",
                                                      "PopHoverIdea", "PopFixesIdea", "PopDebugIdea"]),
    ("pop_system", "The popup system", ["PopSystem", "PopMenu"]),
    ("pop_base", "Fields, news, questions, and the Factory", ["PopFields", "PopNews", "PopAsk", "PopBoard", "PopTask", "PopTeam", "PopSetup"]),
    ("pop_nav", "Navigation and search", ["PopSearch", "PopSearchKinds", "PopRecent", "PopChoose"]),
    ("pop_chrome", "The window's chrome", ["PopTitle", "PopTargetsRun", "PopStatus", "PopTabs", "PopStripe"]),
    ("pop_vcs", "Project, version control, reviews", ["PopProject", "PopCommit", "PopCommitMessage", "PopLog", "PopLogFilter", "PopStash", "PopReview", "PopReviewMore"]),
    ("pop_run", "Agents, run, build", ["PopComposer", "PopSession", "PopSessionCards", "PopRun", "PopBuild"]),
    ("pop_data", "Data and the other tool windows", ["PopData", "PopGrid", "PopTerminal", "PopLists"]),
    ("pop_feat", "Features", ["PopSettings", "PopHttp", "PopThread", "PopReading", "PopPlugins", "PopWelcome"]),
    ("pop_ideas", "Explorations", []),   # every other Pop*Idea board
]
PR_ROWS = [  # the "Review" page: every Pr* board, in the groups of review/PLAN.md
    ("pr_window", "The review window", ["PrWindow", "PrRead", "PrDesk"]),
    ("pr_flow", "From approved to delivered", ["PrApproved", "PrChecks", "PrMerge", "PrMergeHosts", "PrMerged", "PrFailed", "PrConflict", "PrEachPush"]),
    ("pr_read", "Reading the change", ["PrMeaning", "PrNative", "PrLarge", "PrRounds"]),
    ("pr_talk", "Comments and proof", ["PrComment", "PrThread", "PrSend", "PrUnderWay", "PrBack", "PrProof"]),
    ("pr_mate", "A teammate's pull request", ["PrAzure", "PrGitHub", "PrVote", "PrFollow"]),
    ("pr_ide", "In the rest of the IDE", ["PrEntry", "PrTask", "PrNotice", "PrLists", "PrQueue"]),
    ("pr_states", "States and forms", ["PrDocked", "PrDockedSplit", "PrDockedOut", "PrNarrow", "PrNarrowSmall", "PrKeys", "PrSession", "PrSessionTicket", "PrStates", "PrStatesChanged", "PrStatesStuck"]),
    ("pr_ideas", "Explorations", []),    # every Pr*Idea board
]
FOLLOW_ROWS = [  # the "Agents, followed" page: every Follow* board; the list is agents/PLAN.md
    ("fw_parts", "Agents, followed: the parts", ["FollowParts"]),
    ("fw_day", "A day followed, from start to end", ["FollowMode", "FollowCard", "FollowOffer", "FollowAzure", "FollowAcross"]),
    ("fw_azure", "Each place: Azure", ["FollowMap", "FollowApp", "FollowLogs", "FollowConfig", "FollowRuns", "FollowBus"]),
    ("fw_data", "Each place: database and API requests", ["FollowDatabase", "FollowRequest", "FollowRequests"]),
    ("fw_web", "Each place: browser and terminal", ["FollowBrowser", "FollowBrowserTake", "FollowTerminal", "FollowTerminalWork"]),
    ("fw_ask", "Asking and stopping", ["FollowAsk", "FollowSchema", "FollowAskMany", "FollowSidePath", "FollowBusy"]),
    ("fw_record", "Looking back, and the record", ["FollowGap", "FollowThen", "FollowTrail", "FollowRecord", "FollowCost", "FollowDay"]),
    ("fw_ide", "The rest of the IDE", ["FollowLead", "FollowTask", "FollowReview", "FollowSettings"]),
    ("fw_states", "States", ["FollowStates"]),
    ("fw_ideas", "Explorations", []),    # every Follow*Idea board
]
STATIC = {"Map", "Signals"}  # components and reference boards: not pages, not interactive
OFF_CANVAS = {"Needs", "Review",
              # the owner uses dark only: the light copies stay in the repository, off the canvas
              "AzureLight", "ResourcesLight", "AppLight", "ConfigLight", "PipelineLight", "IncidentLight", "EditorLight", "EverywhereLight"}  # round 1's text boards: now NEEDS.md and REVIEW.md, never on the canvas
SAMPLE_NOTE = ("Sample data\n\nResource, pipeline, topic and alert names are sample names. Numbers, "
               "revisions, times, tickets and hosts are made up for the design.")


def read(name):
    text = open(os.path.join(PROJECT, name + ".dc.html"), encoding="utf-8").read()
    props = re.search(r"data-props='([^']*)'", text)
    preview = json.loads(props.group(1).replace("&#39;", "'").replace("&amp;", "&")).get("$preview") if props else None
    if not preview:
        sys.exit(f"{name}: no $preview in data-props")
    title = re.search(r"<title>(.*?)</title>", text, re.S)
    return int(preview["width"]), int(preview["height"]), (title.group(1).strip() if title else name)


def main():
    path = os.path.join(PROJECT, "canvas.json")
    old = json.load(open(path, encoding="utf-8"))
    # LAYOUT_HOLD: boards still being drawn (comma separated names, a trailing * matches a prefix); left off the canvas
    hold = [h.strip() for h in os.environ.get("LAYOUT_HOLD", "").split(",") if h.strip()]
    held = lambda n: any(n == h or (h.endswith("*") and n.startswith(h[:-1])) for h in hold)
    every = sorted(f[:-8] for f in os.listdir(PROJECT)
                   if f.endswith(".dc.html") and f[:-8] not in OFF_CANVAS and not held(f[:-8]))
    pops = [n for n in every if n.startswith("Pop")]
    prs = [n for n in every if n.startswith("Pr") and n[2:3].isupper()]
    fws = [n for n in every if n.startswith("Follow")]
    names = [n for n in every if n not in pops and n not in prs and n not in fws]
    placed = {n for _, _, ns in ROWS for n in ns}
    rows = []
    for rid, title, wanted in ROWS:
        row = [n for n in wanted if n in names]
        if rid == "ideas":
            row = [n for n in names if n.endswith("Idea")]
        if rid == "light":
            row = [n for n in names if n.endswith("Light")]
        rows.append((rid, title, row))
    extra = [n for n in names if n not in placed and not n.endswith(("Idea", "Light"))]
    if extra:
        rows.append(("more", "More", extra))

    pop_placed = {n for _, _, ns in POP_ROWS for n in ns}
    pop_rows = []
    for rid, title, wanted in POP_ROWS:
        row = [n for n in wanted if n in pops]
        if rid == "pop_ideas":
            row = [n for n in pops if n.endswith("Idea") and n not in pop_placed]
        pop_rows.append((rid, title, row))
    pop_extra = [n for n in pops if n not in pop_placed and not n.endswith("Idea")]
    if pop_extra:
        pop_rows.append(("pop_more", "More popups", pop_extra))

    pr_placed = {n for _, _, ns in PR_ROWS for n in ns}
    pr_rows = []
    for rid, title, wanted in PR_ROWS:
        row = [n for n in wanted if n in prs]
        if rid == "pr_ideas":
            row = [n for n in prs if n.endswith("Idea")]
        pr_rows.append((rid, title, row))
    pr_extra = [n for n in prs if n not in pr_placed and not n.endswith("Idea")]
    if pr_extra:
        pr_rows.append(("pr_more", "More of the review window", pr_extra))

    fw_placed = {n for _, _, ns in FOLLOW_ROWS for n in ns}
    fw_rows = []
    for rid, title, wanted in FOLLOW_ROWS:
        row = [n for n in wanted if n in fws]
        if rid == "fw_ideas":
            row = [n for n in fws if n.endswith("Idea") and n not in fw_placed]
        fw_rows.append((rid, title, row))
    fw_extra = [n for n in fws if n not in fw_placed and not n.endswith("Idea")]
    if fw_extra:
        fw_rows.append(("fw_more", "More of agents, followed", fw_extra))

    boards, order, notes = {}, [], {}

    def lay(page, page_rows):
        y = 0
        for rid, title, row in page_rows:
            if not row:
                continue
            x, tallest = 0, 0
            for n in row:
                w, h, t = read(n)
                f = n + ".dc.html"
                b = dict(x=x, y=y, w=w, h=h, title=t, page=page)
                if n not in STATIC:
                    b.update(expand="fill", is_interactive=True)
                boards[f] = b
                order.append(f)
                x += w + GAP
                tallest = max(tallest, h)
            notes["t_" + rid] = dict(x=0, y=y - TITLE_UP, text=title, kind="title1", maxW=max(1440, x - GAP), page=page)
            if rid == "parts":
                notes["sample"] = dict(x=x, y=y, w=600, size="m", fill="gray", page=page, text=SAMPLE_NOTE)
            y += tallest + ROW_GAP

    lay("live", rows)
    lay("popups", pop_rows)
    lay("review", pr_rows)
    lay("follow", fw_rows)
    order.sort(key=lambda f: f != "Main.dc.html")

    canvas = dict(v=3, createdOnFiles=old.get("createdOnFiles"), title=old.get("title", "Azure view in the factory board"),
                  launch=dict(view="canvas", page="live"),
                  pages=[dict(id="live", name="Live in the board")] + ([dict(id="popups", name="Popups")] if pops else [])
                  + ([dict(id="review", name="Review")] if prs else [])
                  + ([dict(id="follow", name="Agents, followed")] if fws else []),
                  boards=boards, order=order, notes=notes, designSystems=old.get("designSystems", []))
    json.dump(canvas, open(path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"{len(boards)} boards: {sum(1 for r in rows if r[2])} rows on Live, {sum(1 for r in pop_rows if r[2])} on Popups, {sum(1 for r in pr_rows if r[2])} on Review")


if __name__ == "__main__":
    main()
