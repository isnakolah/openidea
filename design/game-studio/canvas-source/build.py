"""Builds the OpenIDEA Game Studio canvas from the screen modules (s_*.py).

  python3 build.py                  build every screen, check them, write out/project and preview
  python3 build.py shots A B ...    also render the named screens to shots/<name>.png (all, if none named)
  python3 build.py check            build and check only
  python3 build.py align A B ...    build, then measure how well the named screens line up (all, if none named); see align.py
  python3 build.py words A B ...    build, then count the words a person reads on them (all, if none named); see words.py

A screen module defines SCREENS = [S(...), ...] using kit.py.
"""
import datetime, glob, html.parser, importlib, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit

PAGES = [("detail", "Game Studio")]  # (id, name) of the canvas's pages, in the order of its page list
LAUNCH = "detail"  # the page the canvas opens on
ROWS = [  # (id, page, title on the canvas). Every page is laid out from 0,0 in the order of its rows here.
    ("loop", "detail", "Game: play, pause, point, say, watch, keep"),
    ("direct", "detail", "Game: more ways to direct"),
    ("game", "detail", "Game: playtests and evidence"),
    ("work", "detail", "Work: the board, one request, one task, the team, a landing"),
    ("plan", "detail", "Plan: the map of your game, a place, the brief, what finished means, release"),
    ("design", "detail", "Design: the look and its rules, boards, your own brush, story, storyboards, interface"),
    ("world", "detail", "World: the map, a level being made, your own hands in Godot, ways of seeing a place"),
    ("assets", "detail", "Assets: the wall, a thing, a stage, the Keeper, your own hands in the tools, finding and making"),
    ("sound", "detail", "Sound, a section of Assets: the wall, three bells, pointing at a sound, one knob, music, your own hands"),
    ("setup", "detail", "Setting up: a new game, what your team works with, what it is built on, libraries"),
    ("states", "detail", "Dark theme, a small window, and when something is missing, stopped, too big or stuck"),
]
# Every screen name of this round (BRIEF-GAME.md), so a link to a screen another module makes still checks out.
PLANNED = set("""GamePaused GamePointed GamePack GameSaid GameWatch GameKeep GameKept GameHands
GameNotes GameLike GameTry GameRuns GameXray GameCatchUp GameGoal
Main Request ArtTask Team Landing
PlanReadiness PlanPlace PlanBrief PlanSlice PlanRelease
DesignBible DesignLooks DesignBoard DesignPaint DesignStory DesignStoryboard DesignHud
Game GameCompare GameTimeline GameFeel GamePlaytests GamePeople GameDecision GameExperiments
World WorldEditor WorldAgent WorldGreybox WorldLight WorldRoutes
Assets AssetBoat AssetLamp AssetBlender AssetKeeper Asset2D Sound SoundBell SoundPoint SoundMusic SoundMix SoundClip SoundNotes AssetLibrary AssetGenerate
SetEngine SetTools SetLibraries NewGame
GameDark MainDark AssetBoatDark GameSmall AgentAsks ToolMissing ToolCrashed TooBig ImportFailed EmptyGame OtherPlatform""".split())
OUT = os.path.join(HERE, "out", "project")
PRE = os.path.join(HERE, "preview")
SHOTS = os.path.join(HERE, "shots")
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")  # set CHROME on another machine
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
        kit.use(kit.LANTERN)  # every module starts from this round's project, whatever the one before it chose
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
            if not stem or (stem not in names and stem not in PLANNED):
                errs.append(f"link to nothing: {h}")
        if s["row"] not in rows:
            errs.append(f"unknown row {s['row']}")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", s["name"]):
            errs.append("bad name")
        problems += [f"{s['name']} ({s['module']}): {e}" for e in errs]
        for b in re.findall(r"/_blob/([0-9a-f]+)", body):
            if not os.path.exists(os.path.join(HERE, "pics", b + ".jpg")):
                problems.append(f"{s['name']} ({s['module']}): no local copy of picture {b}")
        dest = os.path.join(OUT, s["name"] + ".dc.html")
        if not s["draft"]:
            open(dest, "w").write(kit.doc(s["title"], body, s["w"], s["h"]))
        elif os.path.exists(dest):
            os.remove(dest)  # it was not a draft before
        shown = re.sub(r"/_blob/([0-9a-f]+)", r"../pics/\1.jpg", body.replace(".dc.html", ".html"))
        pre = (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{kit.esc(s["title"])}</title>'
               f'<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap">'
               f'<style>{kit.CSS}</style></head><body>{shown}</body></html>')
        open(os.path.join(PRE, s["name"] + ".html"), "w").write(pre)
    if not ONLY:
        canvas(screens)
    print(f"{len(screens)} screens built; {len(problems)} problems")
    for p in problems:
        print("  " + p)
    return screens, problems


def canvas(screens):
    """A fresh index of every screen that is not a draft. A row names its page. Main is always first in the order."""
    path = os.path.join(OUT, "canvas.json")
    at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if os.path.exists(path):
        at = json.load(open(path)).get("createdOnFiles", {}).get("at", at)
    boards, order, notes, y = {}, [], {}, {}
    for rid, page, rtitle in ROWS:
        row = [s for s in screens if s["row"] == rid and not s["draft"]]
        if not row:
            continue
        row.sort(key=lambda s: s["name"] != "Main")
        x, hmax, top = 0, 0, y.get(page, 0)
        for s in row:
            f = s["name"] + ".dc.html"
            boards[f] = dict(x=x, y=top, w=s["w"], h=s["h"], title=s["title"], page=page, expand="fill", is_interactive=True)
            order.append(f)
            x += s["w"] + 80
            hmax = max(hmax, s["h"])
        notes["f_" + rid] = dict(x=0, y=top - 260, text=rtitle, kind="title1", maxW=max(1440, x - 80), page=page)
        y[page] = top + hmax + 420
    order.sort(key=lambda f: f != "Main.dc.html")
    launch = LAUNCH if LAUNCH in y else PAGES[0][0]  # a page without a screen yet is not where to start
    c = dict(v=3, createdOnFiles=dict(v=1, at=at), title="OpenIDEA Game Studio", launch=dict(view="canvas", page=launch),
             pages=[dict(id=i, name=n) for i, n in PAGES], boards=boards, order=order, notes=notes, designSystems=[])
    json.dump(c, open(path, "w"), indent=1)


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
    if args and args[0] == "align":
        import align
        align.report(scr, {a for a in args[1:] if a != "-v"}, "-v" in args)
    if args and args[0] == "words":
        import words
        words.report(scr, {a for a in args[1:] if a != "-v"}, "-v" in args)
