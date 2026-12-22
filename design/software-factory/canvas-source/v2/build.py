"""Builds the Software Factory canvas from the screen modules (s_*.py).

  python3 build.py                  build every screen, check them, write out/project and preview
  python3 build.py shots A B ...    also render the named screens to shots/<name>.png (all, if none named)
  python3 build.py check            build and check only

A screen module defines SCREENS = [S(...), ...] using kit.py.
"""
import glob, html.parser, importlib, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit

ROWS = [  # (id, title on the canvas)
    ("start", "Start here"),
    ("task", "One task from request to done: #42 Finish mobile checkout"),
    ("work", "Work: the board, the team and the Lead"),
    ("setup", "Starting a factory: new project, existing project, one review"),
    ("auto", "An autonomous team: permissions, delegation, decisions"),
    ("host", "Runs without the IDE: server, command line, Quipu, limits"),
    ("memory", "Remember, learn and reclaim: links, your edits, search, cleanup, retro, skills"),
    ("design", "The design book: designs kept, viewed and built on in the IDE"),
    ("coin", "The same factory on a game: Coin Run"),
    ("states", "Dark theme, small window, empty, long labels, failure"),
    ("one", "One way for agents: one list, one conversation, one tab"),
]
PAGES = {"one": ("agents", "One way for agents")}  # rows on a page of their own
# Every screen name of the whole prototype, so a link to a screen another module makes still checks out.
PLANNED = set("""StartHere Board TeamView Routing Briefing PlanTalk Morning Handoffs
TaskBuilding TaskHandoff TaskTesting TaskReturn TaskScope TaskGrant TaskPassed TaskHistory TaskPlanned TaskDone TaskUnavailable Decision Decisions3
Welcome NewFactory Enable Rebuild Activation Sources FirstBoard
Delegation GrantDenied OwnerException GrantLedger LeadOffline SkillsView SkillUpdate
HostChoice Closed Reconnect Cli QuipuLinked MissingRunner
Links ManualEdits Memory Restore Retro Resources
CoinBoard CoinTask CoinReturn CoinPin CoinRound CoinRestore KindsTwo
BoardDark TaskDark BoardSmall TaskSmall BoardEmpty BoardLong TaskInterrupted TaskTyping SessionCard
DesignBook DesignStart DesignChange DesignChoose Resume
OneMap OneVoice OneHome OneWide OneAll OneOther OneLive OneResult OneNeeds OneDone OnePlanned OneOwn OneNew OneGame OneDark OneSmall""".split())
OLD = os.path.join(HERE, "..", "project")
OUT = os.path.join(HERE, "out", "project")
PRE = os.path.join(HERE, "preview")
SHOTS = os.path.join(HERE, "shots")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
VOID = {"meta", "link", "img", "input", "br", "path", "hr"}


class Chk(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.st, self.err, self.hrefs, self.h1 = [], [], [], 0

    def handle_starttag(self, t, a):
        d = dict(a)
        if t == "img" and "alt" not in d:
            self.err.append("img without alt")
        if t in ("button", "a") and any(x in ("a", "button") for x in self.st):
            self.err.append(f"<{t}> inside a link or button")
        if t == "a":
            if "href" not in d:
                self.err.append("<a> without href")
            else:
                self.hrefs.append(d["href"])
        if t == "button" and "aria-label" not in d:
            self._btn = True
        if t == "h1":
            self.h1 += 1
        if t not in VOID:
            self.st.append(t)

    def handle_endtag(self, t):
        if t in VOID:
            return
        if not self.st or self.st[-1] != t:
            self.err.append(f"mismatched </{t}> (open: {self.st[-3:]})")
        else:
            self.st.pop()


STYLED = set()
ONLY = None  # set by --module: build just that module, leave the canvas file alone


def load():
    screens = []
    for f in sorted(glob.glob(os.path.join(HERE, "s_*.py"))):
        mod = os.path.basename(f)[:-3]
        if ONLY and mod != ONLY:
            continue
        m = importlib.import_module(mod)
        for dep in [mod] + list(getattr(m, "USES", [])):
            if dep not in STYLED:
                STYLED.add(dep)
                kit.CSS += getattr(importlib.import_module(dep), "EXTRA_CSS", "")
        for s in m.SCREENS:
            s["module"] = os.path.basename(f)
            screens.append(s)
    return screens


def lint_source():
    out = []
    for f in sorted(glob.glob(os.path.join(HERE, "s_*.py"))):
        if ONLY and os.path.basename(f)[:-3] != ONLY:
            continue
        src = open(f).read()
        for m in re.finditer(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-zA-Z])", src):
            line = src.count("\n", 0, m.start()) + 1
            out.append(f"{os.path.basename(f)}:{line}: colour literal {m.group(0)} (use a token)")
        for m in re.finditer(r"font-size:\s*(\d+)px", src):
            if m.group(1) not in ("11", "12", "13", "15"):
                line = src.count("\n", 0, m.start()) + 1
                out.append(f"{os.path.basename(f)}:{line}: font-size {m.group(1)}px is off the 11/12/13/15 scale")
        for m in re.finditer(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]", src):
            line = src.count("\n", 0, m.start()) + 1
            out.append(f"{os.path.basename(f)}:{line}: emoji or symbol character {m.group(0)!r}")
    return out


def build():
    screens = load()
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PRE, exist_ok=True)
    names = [s["name"] for s in screens]
    problems = lint_source()
    dup = {n for n in names if names.count(n) > 1}
    if dup:
        problems.append(f"duplicate screen names: {sorted(dup)}")
    old = {os.path.basename(p)[:-8] for p in glob.glob(os.path.join(OLD, "*.dc.html"))}
    clash = set(names) & old
    if clash:
        problems.append(f"names already used by earlier screens: {sorted(clash)}")
    rows = {r[0] for r in ROWS}
    for s in screens:
        body = s["html"]
        if "<h1" not in body:
            body = re.sub(r">", f'><h1 class="sr">{kit.esc(s["title"])}</h1>', body, count=1)
        c = Chk()
        c.feed(body)
        errs = list(c.err)
        if c.st:
            errs.append(f"unclosed: {c.st}")
        if "{{" in body or "\x00" in body:
            errs.append("template hole or NUL")
        if c.h1 != 1:
            errs.append(f"{c.h1} h1 elements")
        for h in c.hrefs:
            if h == "#" or h.startswith("#"):
                continue
            stem = h[:-8] if h.endswith(".dc.html") else None
            if not stem or (stem not in names and stem not in old and stem not in PLANNED):
                errs.append(f"link to nothing: {h}")
        if s["row"] not in rows:
            errs.append(f"unknown row {s['row']}")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", s["name"]):
            errs.append("bad name")
        problems += [f"{s['name']} ({s['module']}): {e}" for e in errs]
        open(os.path.join(OUT, s["name"] + ".dc.html"), "w").write(kit.doc(s["title"], body, s["w"], s["h"]))
        pre = (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{kit.esc(s["title"])}</title>'
               f'<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap">'
               f'<style>{kit.CSS}</style></head><body>{body.replace(".dc.html", ".html")}</body></html>')
        open(os.path.join(PRE, s["name"] + ".html"), "w").write(pre)
    if not ONLY:
        canvas(screens)
    print(f"{len(screens)} screens built; {len(problems)} problems")
    for p in problems:
        print("  " + p)
    return screens, problems


def canvas(screens):
    c = json.load(open(os.path.join(OLD, "canvas.json")))
    c["title"] = "OpenIDEA Software Factory"
    c["pages"] = [{"id": "factory", "name": "Software factory"}, {"id": "earlier", "name": "Earlier rounds"}]
    c["pages"][0:0] = [{"id": i, "name": n} for i, n in PAGES.values()]
    c["launch"] = {"view": "canvas", "page": "agents"}
    for b in c["boards"].values():
        b["page"] = "earlier"
    for n in c["notes"].values():
        n["page"] = "earlier"
    y = 0
    new_order = []
    for rid, rtitle in ROWS:
        if rid in PAGES:
            y = 0
        row = [s for s in screens if s["row"] == rid]
        if not row:
            continue
        x, hmax = 0, 0
        for s in row:
            f = s["name"] + ".dc.html"
            c["boards"][f] = dict(x=x, y=y, w=s["w"], h=s["h"], title=s["title"], page=PAGES.get(rid, ("factory",))[0], expand="fill", is_interactive=True)
            new_order.append(f)
            x += s["w"] + 80
            hmax = max(hmax, s["h"])
        c["notes"]["f_" + rid] = dict(x=0, y=y - 260, text=rtitle, kind="title1", maxW=max(1440, x - 80), page=PAGES.get(rid, ("factory",))[0])
        y += hmax + 420
    c["order"] = [o for o in c["order"] if o not in new_order] + new_order
    json.dump(c, open(os.path.join(OUT, "canvas.json"), "w"), indent=1)


def shots(screens, names):
    os.makedirs(SHOTS, exist_ok=True)
    todo = [s for s in screens if not names or s["name"] in names]
    for s in todo:
        png = os.path.join(SHOTS, s["name"] + ".png")
        with tempfile.TemporaryDirectory() as ud:
            subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={ud}",
                            f"--window-size={s['w']},{s['h']}", "--virtual-time-budget=5000", f"--screenshot={png}",
                            "file://" + os.path.join(PRE, s["name"] + ".html")], capture_output=True, timeout=90)
        print("shot", os.path.relpath(png, HERE))


if __name__ == "__main__":
    args = sys.argv[1:]
    if "--module" in args:
        i = args.index("--module")
        ONLY = args[i + 1]
        del args[i:i + 2]
    scr, prob = build()
    if args and args[0] == "shots":
        shots(scr, set(args[1:]))
