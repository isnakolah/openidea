"""The kit parts added for the game studio round, each shown once with its name. A draft: designers read its picture, it is not on the canvas."""
from kit import *

EXTRA_CSS = """
.zp{display:grid;gap:16px 20px;align-items:start}
.zp-n{font:400 11px/16px "JetBrains Mono",ui-monospace,Menlo,monospace;color:var(--f2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zp-b{display:flex;flex-direction:column;gap:5px;min-width:0}
.zp-ic{display:grid;grid-template-columns:repeat(6,1fr);gap:7px 8px}.zp-ic span{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--f2)}.zp-ic svg{color:var(--fg)}
.zp-bl{flex:1;display:flex;min-height:0}
.zp-ls{width:104px;flex:none;border-left:1px solid var(--bd);background:var(--el);padding:6px 8px;display:flex;flex-direction:column;gap:4px;font-size:11px;line-height:16px;color:var(--f2)}
.zp-ls b{font-weight:600;color:var(--fg)}
"""


def b(name, inner, style=""):
    return f'<div class="zp-b" style="{style}"><span class="zp-n">{name}</span>{inner}</div>'


def grid_(cols, *cells):
    return f'<div class="zp" style="grid-template-columns:{cols}">{"".join(cells)}</div>'


def parts():
    bar = "".join(sections(t, on) for t, on in (("plan", "readiness"), ("design", "story"), ("game", "playtests"), ("world", "map"))) + \
        sections("assets", "sound", ib("filter", "Filter", size=24) + ib("search", "Find an asset", size=24))
    rows = b('tabs("work"), sections("plan", "readiness") … sections("assets", "sound", tools)',
             f'<div style="box-shadow:inset 0 0 0 1px var(--bd);border-radius:8px;overflow:hidden">{tabs("work")}{bar}</div>')
    res = '<div class="col g12">' + b("verdict(state)", f'<div class="row g6">{verdict("pass")}{verdict("fail")}{verdict("none")}{verdict("pass", "Passed, 3 of 3")}</div>') + \
        b("chain(steps): pass, run, wait, fail, none", f'<div {free("two chains with different notes")}>' + chain([("Saved", "pass", "10:12"), ("Exported", "pass"), ("Checked", "run"), ("Imported", "wait"), ("In the game", "wait")])
          + chain([("Saved", "pass", "10:12"), ("Exported", "pass"), ("Checked", "fail", "2 of 3 materials"), ("Imported", "none"), ("In the game", "none")]) + "</div>") + \
        b("av(key): the new people", '<div class="row g6">' + "".join(av(k) for k in ("GD", "LV", "AR", "SO", "AN", "WR", "CO", "RE")) + "</div>") + "</div>"
    waves = '<div class="col g12">' + b('wave(seed=1, marks=…, played=.36)', wave(300, 40, 1, marks=[(.04, "first strike"), (.67, "last")], played=.36)) + \
        b("wave(seed=2)", wave(300, 34, 2)) + b("wave(seed=3)", wave(300, 34, 3)) + "</div>"
    pics_ = grid_("repeat(10,1fr)", *[b(k, pic(k, style="height:78px;border-radius:4px")) for k in PICS]).replace("16px 20px", "8px 10px").replace('class="zp" style="', 'class="zp" style="gap:8px 10px;')
    maps = grid_("repeat(3,432px)",
                 b("lt_map(432, 256, routes=True)", lt_map(432, 256, routes=True)),
                 b("lt_map(432, 256, tide=.95)", lt_map(432, 256, tide=.95)),
                 b('lt_map(432, 256, focus="narrows", tide=.6, heat=…, pins=…)', lt_map(432, 256, focus="narrows", tide=.6, heat=[(56, 50, 7), (47, 57, 2)], pins=[(40, 65, "Second post", "left"), (80, 21, "Lighthouse")])))
    more = grid_("repeat(3,206px) 1fr",
                 b('focus="narrows", routes=True', lt_map(206, 150, focus="narrows", tide=0, routes=True, labels=False)), b('focus="home"', lt_map(206, 150, focus="home")), b('focus="gull"', lt_map(206, 150, focus="gull")),
                 b("sketch(key, n=, note=)", '<div class="row top g12">' + sketch("home", n=1, note="Home Rock at dusk", style="flex:1;object-position:50% 30%")
                   + sketch("narrows", n=2, note="The keeper sets out", style="flex:1") + sketch("gull", n=3, note="Four steps, one light", style="flex:1") + "</div>"))
    looks = grid_("1fr 1fr 1fr 440px", *[b(f'look("home", "{n}")', look("home", n, style="height:176px;border-radius:4px")) for n in LOOKS],
                  b('frame3d(pic("grey"), stats=, tools=, h=176)', frame3d(pic("grey", style="object-position:50% 60%"), stats="4,820 of 6,000 triangles · 3 materials",
                                                                         tools=ib("turn", "Turn it", size=24) + ib("grid", "Wireframe", size=24) + ib("sun", "Light", size=24), h=176)))
    side = '<div class="zp-ls"><b>Objects</b><span>Hull</span><span>Bench</span><span>Oars</span></div>'
    tools_ = grid_("450px 1fr 246px",
                   b('tool("Blender 5.3", "boat.blend", body, waits="AR", h=190)', tool("Blender 5.3", "boat.blend", f'<div class="zp-bl">{frame3d(pic("home", style="object-position:20% 100%"))}{side}</div>', waits="AR", h=190)),
                   b('tool("Godot 4.8 .NET", …, who="LV", tools=…, h=190)', tool("Godot 4.8 .NET", "narrows.tscn", f'<div class="zp-bl">{frame3d(pic("narrows"))}{side.replace("Hull", "Bar").replace("Bench", "Post 1").replace("Oars", "Post 2")}</div>', who="LV", tools=ib("dots", "More", size=24), h=190)),
                   b("ic(name): new icons", '<div class="zp-ic" style="grid-template-columns:repeat(3,1fr);gap:0 8px;height:190px;align-content:space-between">' + "".join(f"<span>{ic(i)}{i}</span>" for i in (
                       "map cube music speaker film bone brush layers eye grid sun moon bell flag link download sliders walk pin compare waveform wand library key cpu minus image mic turn".split())) + "</div>"))
    box = 'style="border-radius:8px;box-shadow:inset 0 0 0 1px var(--bd);padding:10px 12px"'
    where_ = [("macos", "macOS", "yes"), ("windows", "Windows", "yes"), ("linux", "Linux", "yes"), ("handheld", "Handheld", "not yet"), ("web", "The web", "no", "C# games cannot be built for the web")]
    new = grid_("repeat(4,1fr)",
                b("results([(state, words, chip)], w=96)", f'<div {box}>' + results([("pass", "Tests of the whole game", "Passed, 41"), ("pass", "Play tests", "Passed, 3"), ("none", "Bell rings before the flood, on this Mac, with the picture")], 96) + "</div>"),
                b("icon_lines([(icon, words, colour, right)])", f'<div {box}>' + icon_lines([("check", "Landed by the factory", "var(--ok)", "10:33"), ("undo", "If it failed: back to Builder 1", "var(--dg)"), ("clock", "Stays open on #31 until it runs")]) + "</div>"),
                b("marks([(icon, name, state, reason)])", marks(where_, reasons="below")),
                b("state(word) · state(word, words=False)", '<div class="col g6">' + "".join(f'<div class="row">{state(w_, words=False)}{state(w_)}</div>' for w_ in STATES) + "</div>"))
    devs = b("ic(name): where it runs, what it is played with", '<div class="zp-ic" style="grid-template-columns:repeat(11,1fr)">' + "".join(f"<span>{ic(i)}{i}</span>" for i in
             "macos windows linux web handheld tv monitor laptop keyboard mouse controller".split()) + "</div>")
    more2 = grid_("1fr", f'<div class="col g12">{devs}{b("marks(…, words=True)", marks(where_, words=True))}</div>')
    return sheet(f'<h1 class="b" style="font-size:15px">Kit parts of the game studio round</h1>{grid_("1fr 400px 300px", rows, res, waves)}{pics_}{maps}{more}{looks}{tools_}{new}{more2}', 1440, 1664)


SCREENS = [S("KitParts", "Kit parts of the game studio round", parts(), "states", h=1664, draft=True)]
