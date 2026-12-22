"""The design book: the project's designs, kept in one place, viewed in the IDE and built on by every later task.

Owner's request, 22 December: designs are viewed in the IDE, kept so the team builds on them, in a design book that is
maintained and updated whenever something is added. The book is built at the start from the assets the project has,
or it fills as designs are made. Sample content, design idea, not built.
"""
import re

from kit import *
import s_task
import s_task2
import s_work

USES = ["s_task", "s_work"]

EXTRA_CSS = """
.dz{flex:1;min-height:0;display:flex}
.dz-n{width:196px;flex:none;border-right:1px solid var(--bd);padding:10px 8px;display:flex;flex-direction:column;gap:2px;overflow:hidden}
.dz-n .gh2{font-size:11px;font-weight:600;color:var(--f2);padding:8px 8px 3px}
.dz-n .ni{display:flex;align-items:center;gap:7px;height:26px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--fg);white-space:nowrap}
.dz-n .ni.on{background:var(--sel)}.dz-n .ni span.n{margin-left:auto;color:var(--f2);font-variant-numeric:tabular-nums}
.dz-n .ni.new span.n{color:var(--lk);font-weight:600}
.dz-c{flex:1;min-width:0;padding:12px 16px;display:flex;flex-direction:column;gap:12px;overflow:hidden}
.dz-c>*,.dz-d>*{flex-shrink:0}.dz-c>.grow{flex-shrink:1}.dz-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
.dz-k{border-radius:8px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);padding:8px;display:flex;flex-direction:column;gap:6px;text-align:left;min-width:0}
.dz-k{min-height:138px}.dz-k>*{flex-shrink:0}.dz-d .anno{left:auto!important;right:8px}.dz-k.on{box-shadow:inset 0 0 0 2px var(--ac)}.dz-k.prop{box-shadow:inset 0 0 0 1px var(--tbb);background:var(--tb)}
.dz-k .nm{font-size:12px;font-weight:600;line-height:16px}.dz-k .dzm{font-size:11px;line-height:15px;color:var(--f2)}
.dz-w{height:86px;border-radius:5px;background:var(--el);box-shadow:inset 0 0 0 1px var(--bd);padding:8px 10px;display:flex;flex-direction:column;gap:5px;overflow:hidden}
.dz-k.prop .dz-w{background:var(--is)}
.dz-w i{display:block;height:5px;border-radius:2px;background:var(--ce);flex:none}.dz-w i.h{height:8px;background:var(--f3)}
.dz-w i.bx{height:22px;border-radius:4px;background:none;box-shadow:inset 0 0 0 1px var(--ce)}.dz-w i.bt{height:11px;border-radius:3px;background:var(--f2)}
.dz-w .rw2{display:flex;gap:5px}.dz-w .rw2 i{flex:1}
.dz-d{width:404px;flex:none;border-left:1px solid var(--bd);padding:12px 16px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.dz-f{display:flex;gap:16px;align-items:flex-start}
.dz-sw{display:flex;flex-direction:column;gap:4px;font-size:11px;line-height:15px;color:var(--f2);width:56px}
.dz-ty{display:flex;flex-direction:column;gap:1px;font-size:11px;color:var(--f2);min-width:0}.dz-ty+.dz-ty{margin-left:6px}.dz-ty{white-space:nowrap}.dz-ty b{color:var(--fg);font-weight:600;white-space:nowrap}
.dz-t{display:flex;gap:10px}
.dz-t .tl2{flex:1;border-radius:8px;background:var(--el);padding:8px 10px;display:flex;flex-direction:column;gap:1px;font-size:11px;line-height:15px;color:var(--f2)}
.dz-t .tl2 b{font-size:15px;line-height:20px;font-weight:600;color:var(--fg);font-variant-numeric:tabular-nums}
.dz-src{display:grid;grid-template-columns:16px minmax(0,1.1fr) minmax(0,1fr) auto;gap:4px 10px;align-items:center;font-size:12px;line-height:17px}
.dz-src .mono{font-size:12px}.dz-src span.m{font-size:12px}
.dz-st{display:flex;align-items:stretch;gap:0}
.dz-st .stp{flex:1;display:flex;flex-direction:column;gap:2px;padding:8px 10px;font-size:11px;line-height:15px;color:var(--f2);border-top:2px solid var(--ce);min-width:0}
.dz-st .stp b{font-size:12px;line-height:17px;font-weight:600;color:var(--fg)}
.dz-st .stp.dn{border-top-color:var(--ok)}.dz-st .stp.cu{border-top-color:var(--ac);background:var(--tb)}
.dz-ad{display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:5px 8px;align-items:start;font-size:12px;line-height:17px}
.dz-ad .sg2{font-family:"JetBrains Mono",ui-monospace,Menlo,monospace;font-weight:600;text-align:center}
.dz-ad .sg2.a{color:var(--ok)}.dz-ad .sg2.s{color:var(--f2)}
.cv{flex:1;min-width:0;position:relative;overflow:hidden;background:radial-gradient(circle,var(--ce) 1px,transparent 1.2px) 0 0/20px 20px,var(--el)}
.cv-f{position:absolute;display:flex;flex-direction:column;gap:6px}
.cv-l{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--f2);white-space:nowrap}.cv-l b{color:var(--fg);font-weight:600}
.cv-f .ph{border-radius:8px}.cv-f.on .ph{outline:2px solid var(--ac);outline-offset:3px}.cv-f.on .cv-l b{color:var(--lk)}
.cv-p{position:absolute;z-index:4;height:24px;min-width:24px;padding:0 7px;border-radius:12px 12px 12px 3px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;background:var(--is);color:var(--fg);box-shadow:0 0 0 1px var(--ce),0 2px 6px #00000026}
.cv-p.on{background:var(--ac);color:var(--is);box-shadow:0 0 0 2px var(--is),0 2px 8px #0000003d}.cv-p.ok{color:var(--ok)}
.cv-c{position:absolute;z-index:5;display:flex;align-items:flex-start;color:var(--ac)}.cv-c span{margin:12px 0 0 -3px;font-size:11px;line-height:18px;font-weight:600;padding:0 7px;border-radius:9px;background:var(--ac);color:var(--is);white-space:nowrap}
.cv-c.two{color:var(--ok)}.cv-c.two span{background:var(--ok)}
.cv-b{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:6;display:flex;align-items:center;gap:2px;padding:4px;border-radius:10px;background:var(--is);box-shadow:0 0 0 1px var(--ce),0 6px 18px #0000001f;font-size:12px;white-space:nowrap}
.cv-n{width:184px;flex:none;border-right:1px solid var(--bd);padding:8px;display:flex;flex-direction:column;gap:1px;overflow:hidden}
.cv-n .gh2{font-size:11px;font-weight:600;color:var(--f2);padding:8px 6px 3px}
.cv-n .ni{display:flex;align-items:center;gap:6px;height:25px;padding:0 6px;border-radius:6px;font-size:12px;white-space:nowrap;text-align:left}.cv-n .ni.on{background:var(--sel)}.cv-n .ni .av{margin-left:auto}.cv-n .ni .n{margin-left:auto;color:var(--f2);font-size:11px}
.cv-t{border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:9px 10px;display:flex;flex-direction:column;gap:7px;font-size:12px;line-height:17px;flex:none}.cv-t.on{box-shadow:inset 0 0 0 2px var(--ac)}
.cv-t .hh2{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--f2)}.cv-t .hh2 .cv-p{position:static;height:18px;min-width:18px;padding:0 5px;border-radius:9px 9px 9px 2px;box-shadow:inset 0 0 0 1px var(--ce)}.cv-t .hh2 .cv-p.on{box-shadow:none}
.cv-r{display:flex;gap:7px;align-items:flex-start}.cv-r .av{margin-top:1px}.cv-r .m{font-size:11px}
.th{display:block;position:relative;overflow:hidden;border-radius:6px;box-shadow:inset 0 0 0 1px var(--bd);background:var(--el)}.th>.ph,.pgs>.ph{transform-origin:0 0;position:absolute;left:0;top:0;border-radius:0;box-shadow:none}
.pgs{display:block;position:relative;overflow:hidden;border-radius:8px;box-shadow:0 0 0 1px var(--ce),0 4px 14px #0000001a}
.dz-k .th{height:172px}.dz-k{min-height:0}
.ds-s{position:absolute;display:flex;flex-direction:column;gap:8px}.ds-s h3{font-size:12px;line-height:16px;font-weight:600}
.ds-co{display:flex;gap:10px}.ds-co span{display:flex;flex-direction:column;gap:5px;font-size:11px;line-height:15px;color:var(--f2)}.ds-co .swt{width:75px;height:56px;border-radius:8px}
.ds-q{position:absolute;z-index:6;width:270px;border-radius:10px;background:var(--is);box-shadow:0 0 0 1px var(--ce),0 8px 24px #00000026;padding:10px 12px;display:flex;flex-direction:column;gap:8px;font-size:12px;line-height:17px}
.ab{position:absolute;display:flex;flex-direction:column;gap:10px;width:500px}.ab .ph{border-radius:8px;height:404px}.ab.on .ph{outline:2px solid var(--ac);outline-offset:4px}
.ab-h{display:flex;align-items:center;gap:8px;font-size:12px}.ab-h b{font-size:13px;font-weight:600}
.ab-l{width:24px;height:24px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce)}.ab.on .ab-l{background:var(--ac);color:var(--is);box-shadow:none}
.ab-f{display:flex;align-items:center;gap:10px;margin-top:4px;font-size:12px;line-height:17px;color:var(--f2)}
.ab-m{position:absolute;left:32px;right:32px;bottom:22px;display:flex;align-items:center;gap:8px;padding:8px 8px 8px 14px;border-radius:10px;background:var(--is);box-shadow:0 0 0 1px var(--ce),0 6px 18px #0000001a;font-size:12px}
.sdt{position:relative;width:24px;height:24px;flex:none;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:var(--f2);cursor:pointer}.sdt:hover{background:var(--hv)}.sdt input{position:absolute;inset:0;margin:0;opacity:0;cursor:pointer}.sdt:has(:focus-visible){outline:2px solid var(--ac)}
.gm:has(.sdt input:checked) :is(.dz-n,.cv-n){width:44px;padding:8px 6px;gap:2px}
.gm:has(.sdt input:checked) :is(.dz-n,.cv-n) .ni{font-size:0;gap:0;padding:0;width:32px;height:30px;justify-content:center;position:relative}
.gm:has(.sdt input:checked) :is(.dz-n,.cv-n) :is(.n,.el,.av,.gs){display:none}
.gm:has(.sdt input:checked) :is(.dz-n,.cv-n) .gh2{font-size:0;height:1px;padding:0;margin:6px 4px;background:var(--bd)}.gm:has(.sdt input:checked) :is(.dz-n,.cv-n) .gh2:first-child{display:none}
.gm:has(.sdt input:checked) .ltr .ni svg{display:none}.gm:has(.sdt input:checked) .ltr .ni::before{content:attr(data-i);width:22px;height:22px;border-radius:6px;background:var(--el);box-shadow:inset 0 0 0 1px var(--ce);font-size:11px;font-weight:600;line-height:22px;text-align:center;color:var(--fg)}
.gm:has(.sdt input:checked) .ltr .ni.on::before{background:var(--ac);color:var(--is);box-shadow:none}
.gm:has(.sdt input:checked) .ni:has(.av)::after,.gm:has(.sdt input:checked) .dz-n .ni.new::after{content:"";position:absolute;right:3px;bottom:3px;width:7px;height:7px;border-radius:50%;background:var(--ac);box-shadow:0 0 0 2px var(--is)}
"""

BOOKTAB = [("Book", "DesignBook.dc.html"), ("Canvas", "DesignChange.dc.html"), "History"]


def page(name):
    """The sample app's pages, drawn at 248 px. Shown smaller in the book and on the canvas."""
    hh = lambda t: f'<div class="hh"><span>Table for Two</span><span class="mu" style="font-weight:400">{t}</span></div>'
    ft = '<div class="ft"><span>Questions? Call 555 0142</span></div>'
    rw = lambda a, b, c="": f'<div class="rw {c}"><span>{a}</span><span>{b}</span></div>'
    inn = lambda t: f'<div class="in">{t}</div>'
    two = lambda a, b: f'<div style="display:flex;gap:8px"><div class="in" style="flex:1">{a}</div><div class="in" style="flex:1">{b}</div></div>'
    b = {
        "Home page": hh("Menu") + '<div class="bb"><div class="im" style="height:120px">Photo</div><span class="h1 big">A quiet table by the river</span><span class="mu">Dinner, Tuesday to Sunday.</span><div class="pay">Book a table</div></div>' + ft,
        "Menu page": hh("Menu") + '<div class="bb"><span class="h1">Tonight</span><div class="im" style="height:64px">Photo</div>' + rw("Beetroot and goat cheese", "$9") + rw("River trout, dill", "$21") + rw("Mushroom risotto", "$17") + rw("Lemon tart", "$8") + '<div class="pay alt">Book a table</div></div>' + ft,
        "Opening hours": hh("Hours") + '<div class="bb"><span class="h1">Opening hours</span><div class="bx">' + rw("Tuesday to Thursday", "17 to 22") + rw("Friday, Saturday", "17 to 23") + rw("Sunday", "12 to 21") + rw("Monday", "Closed", "mu") + '</div><div class="pay">Book a table</div></div>' + ft,
        "Contact": hh("Contact") + '<div class="bb"><span class="h1">Find us</span><div class="im" style="height:96px">Map</div><span>12 Quay Street</span><span class="mu">Parking behind the house.</span><div class="pay">Call 555 0142</div></div>' + ft,
        "Booking form": hh("Step 1 of 3") + '<div class="bb"><span class="h1">Book a table</span>' + two("Sat 9 Jan", "19:30") + two("2 guests", "Window table") + inn("Your name") + inn("Email") + '<div class="pay">Hold my table</div></div>' + ft,
    }[name]
    return f'<div class="ph" style="width:248px">{b}</div>'


def email(w, date="big", table="Table 7"):
    """The confirmation email as a frame on the canvas, after comment 1 made the date the largest thing on it."""
    return (f'<div class="ph" style="width:{w}px"><div class="hh"><span>Table for Two</span><span class="mu" style="font-weight:400">Email</span></div>'
            f'<div class="bb"><span>Your table is booked</span><span class="h1 big">Sat 9 Jan, 19:30</span>'
            f'<div class="bx"><div class="rw"><span>Guests</span><span>2</span></div><div class="rw"><span>Window table</span><span>{table}</span></div></div>'
            '<span class="mu">Need to change something? Call 555&nbsp;0142.</span></div></div>')


def scaled(html, w, natural=248, h=None, cls="th"):
    """A page drawn smaller: w is the width it takes. Decorative inside a card, so hidden from screen readers."""
    k_ = w / natural
    if cls == "th":
        html = html.replace(f"width:{natural}px", f"width:calc(100% / {k_:.3f})", 1)
    inner = html.replace('class="ph" style="', f'class="ph" style="transform:scale({k_:.3f});', 1)
    st = f"width:{w}px;" if cls == "pgs" else ""
    return f'<span class="{cls}" style="{st}{f"height:{h}px" if h else ""}" aria-hidden="true">{inner}</span>'


def dcard(name, state, meta, w, cls="", href=None):
    inner = f'{w}<span class="row g6"><span class="nm el grow">{name}</span>{state}</span><span class="dzm el">{meta}</span>'
    c = f'class="dz-k {cls}"'
    return f'<a {c} href="{href}">{inner}</a>' if href else f'<button {c}>{inner}</button>'


def nav(on="Screens", proposed=True):
    def ni(icon, label, n, new=False):
        return (f'<button class="ni {"on" if label == on else ""} {"new" if new else ""}" {"aria-current=true" if label == on else ""}>'
                f'{ic(icon, 14, "color:var(--f2)")}{label}<span class="n">{n}</span></button>')
    return ('<nav class="dz-n" aria-label="Sections of the design book"><span class="gh2">Foundations</span>'
            + ni("target", "Colours", 9) + ni("doc", "Type", 4) + ni("mid", "Spacing", 6)
            + '<span class="gh2">Parts</span>' + ni("board", "Components", 7) + ni("phone", "Screens", "6" if not proposed else "5 + 1", proposed) + ni("camera", "Assets", 5)
            + '</nav>')


def strip(nav_, letters=False):
    """The side list narrows to its icons (owner, 22 December). Each row gets its name as a tooltip.
    letters: rows that share one icon (pages, frames) show their first letter instead."""
    def one(m):
        text = re.sub(r"<svg.*?</svg>|<span class=\"(?:n|av)[^>]*>.*?</span>", "", m.group(3), flags=re.S)
        name = re.sub("<[^>]+>", "", text).strip()
        return f'<{m.group(1)} title="{name}" data-i="{name[:1]}"{m.group(2)}>{m.group(3)}</{m.group(1)}>'
    out = re.sub(r'<(button|a)((?: href="[^"]*")? class="ni.*?)>(.*?)</\1>', one, nav_, flags=re.S)
    return out.replace('class="cv-n"', 'class="cv-n ltr"') if letters else out


def side(narrow=False):
    return ('<label class="sdt" title="Icons only"><input type="checkbox" aria-label="Show the list as icons only"' + (" checked" if narrow else "") + '><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.300" aria-hidden="true">'
            '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M6.500 3v10"/></svg></label>')


def toolbar(on, right="", narrow=False):
    return (f'<div class="gtb" role="toolbar" aria-label="Design book">{side(narrow)}{ic("book", 14, "color:var(--f2)")}<span class="b">Design book</span>'
            f'{seg(BOOKTAB, on, "View")}<span class="grow"></span>{right}</div>')


# ---------------------------------------------------------------- 1. the book
def book(**kw):
    use(TFT)
    sw = lambda c, name: f'<span class="dz-sw"><span class="swt {c}"></span>{name}</span>'
    found = (f'<section class="sec">{hd("Foundations in use")}<div class="dz-f">'
             + sw("c1", "Teal 700") + sw("c2", "Sand 100") + sw("c5", "Ink") + sw("c6", "Paper") + sw("c3", "Rose 50") + sw("c4", "Rose 800")
             + '<span class="dz-ty" style="margin-left:8px"><b style="font-size:15px">Heading</b>15 semibold</span>'
               '<span class="dz-ty"><b style="font-size:12px">Body text</b>12 regular</span>'
               '<span class="dz-ty"><b>4 · 8 · 12 · 16</b>Spacing</span></div></section>')
    inuse = lambda v: tag(f"Version {v}", "g")
    t = lambda name, nat=248: scaled(name if name.startswith("<") else page(name), 204, nat)
    grid = (f'<section class="sec">{hd("Screens")}<div class="dz-g">'
            + dcard("Checkout", inuse(7), "375 px · 2 comments", t(checkout("B", 300), 300), "on")
            + dcard("Booking form", inuse(6), "375 px", t("Booking form"))
            + dcard("Menu page", inuse(5), "375 px", t("Menu page"))
            + dcard("Home page", inuse(4), "375 px", t("Home page"))
            + dcard("Email", tag("Proposed", "a"), "3 frames · 2 comments", t(email(248)), "prop", "DesignChange.dc.html")
            + dcard("Opening hours", inuse(1), "375 px", t("Opening hours"))
            + "</div></section>")
    center = f'<div class="dz-c">{found}{grid}</div>'
    detail = (f'<aside class="dz-d" aria-label="Checkout"><div class="row g6"><b class="b" style="font-size:13px">Checkout</b>{inuse(7)}'
              f'<span class="grow"></span>{ib("dots", "More", size=24)}</div>'
              f'{checkout("annot", 340)}'
              + kv([("Parts", "Order summary, Card fields, Pay button, Footer"), ("Colours", "Teal 700, Sand 100, Ink, Paper"), ("Type", "Heading, Body text")]).replace('class="kv"', 'class="kv" style="margin:0"')
              + f'<section class="sec">{hd("Earlier versions")}<div class="row g12">'
              + "".join(f'<span class="col g4">{scaled(checkout(v, 300), 84, 300, 96, "pgs")}<span class="m t">{w}</span></span>' for v, w in (("A", "22 Dec 09:58"), ("declined", "21 Dec 16:20")))
              + "</div></section>"
              + f'<div class="row g6">{btn("Open on the canvas", "sc", icon="board", href="DesignChange.dc.html", small=True)}{btn("Comment", "gh", icon="chat", small=True)}</div></aside>')
    main = (tabs("design", stage_marker=False) + toolbar(0, ib("search", "Find in the book", size=24) + chip("37 entries", framed=True), narrow=True)
            + f'<div class="dz">{strip(nav())}{center}{detail}</div>')
    return app(main, "", right_on=None, needs=0, res="CPU 4 of 8 · Memory 10 of 16 GB · Disk 18 of 40 GB · $24 of $60", places=place("Lead", "run", on=True) + place("#42 Finish mobile checkout", "done", href="TaskPassed.dc.html")
               + place("#43 Table plan drag", "run"), factory="Factory running · 3 building · 1 testing · nothing needs you", **kw)


# ---------------------------------------------------------------- 2. day one
def start(**kw):
    """Only designs (owner, 22 December): what the project already had, laid out on the canvas. A question sits on the design it is about."""
    use(TFT)
    sw = lambda c, n: f'<span><span class="swt {c}"></span>{n}</span>'
    colours = ('<div class="ds-co">' + sw("c1", "Teal 700") + sw("c7", "Teal 500") + sw("c8", "Teal 50") + sw("c2", "Sand 100") + sw("c5", "Ink")
               + sw("c9", "Grey 600") + sw("c6", "Paper") + sw("c3", "Rose 50") + sw("c4", "Rose 800") + "</div>")
    ph = lambda inner: f'<div class="ph" style="width:248px;border-radius:8px"><div class="bb">{inner}</div></div>'
    sec = lambda x, y, name, inner: f'<section class="ds-s" style="left:{x}px;top:{y}px"><h3>{name}</h3>{inner}</section>'
    screens = '<div class="row top" style="gap:18px">' + "".join(
        f'<span class="col g6">{scaled(page(n), 180, 248, 262, "pgs")}<span class="s">{n}</span></span>' for n in ("Home page", "Menu page", "Opening hours", "Contact")) + "</div>"
    typ = ph('<span class="h1 big">Large heading</span><span class="h1">Heading</span><span>Body text</span><span class="mu" style="font-size:11px">Small text</span>')
    parts = ph('<div class="pay">Book a table</div><div class="in">Your name</div><div class="bx"><div class="rw"><b>Card</b><span>2 guests</span></div><div class="rw mu"><span>Window table</span><span>Table 7</span></div></div>')
    im = lambda t, w: f'<div class="im" style="width:{w}px;height:56px">{t}</div>'
    assets = ph(f'<span class="lg" style="font-size:15px">Table for Two</span><div style="display:flex;gap:8px">{im("Room", 69)}{im("River", 69)}{im("Trout", 69)}</div>')
    pin = lambda n, x, y, c="": f'<button class="cv-p {c}" style="left:{x}px;top:{y}px" aria-label="Question {n}">{n}</button>'
    ask = (f'<div class="ds-q" role="dialog" aria-label="Question 1, on Teal 500" style="left:150px;top:124px"><div class="cv-r">{av("D", True)}<div class="grow"><b class="b">Designer</b><br>'
           'The Menu page uses this teal for its button. Every other page uses Teal 700. I made Teal 700 the button colour.</div></div>'
           f'<div class="row g4">{btn("Good", "sc", small=True)}{btn("Use this one", "gh", small=True)}{btn("Reply", "gh", small=True)}</div></div>')
    cv = ('<div class="cv" role="region" aria-label="Design canvas: everything found in the project">'
          + sec(32, 26, "Colours", colours) + sec(32, 276, "Screens", screens)
          + sec(848, 26, "Type", typ) + sec(848, 214, "Components", parts) + sec(848, 428, "Assets", assets)
          + pin(1, 178, 92, "on") + pin(2, 394, 288) + pin(3, 1082, 440) + ask
          + '</div>')
    ni = lambda icon, label, n, on=False: f'<button class="ni {"on" if on else ""}">{ic(icon, 14, "color:var(--f2)")}<span class="el">{label}</span><span class="n">{n}</span></button>'
    layers = ('<nav class="cv-n" aria-label="What is in the book"><span class="gh2">First version</span>'
              + ni("board", "Everything", 24, True) + ni("target", "Colours", 9) + ni("doc", "Type", 4) + ni("board", "Components", 3) + ni("phone", "Screens", 4) + ni("camera", "Assets", 4) + "</nav>")
    main = (tabs("design", stage_marker=False) + toolbar(1, f'<span class="row g4">{av("D", True, live=True)}{av("You", True)}</span>' + chip("3 questions", "chat", framed=True) + btn("Add designs", "gh", icon="plus", small=True))
            + f'<div class="dz">{strip(layers)}{cv}</div>')
    return app(main, "", right_on=None, needs=0, places=place("Lead", "run", on=True),
               factory="Factory running · 0 building · 0 testing · nothing needs you", res="CPU 1 of 8 · Memory 3 of 16 GB · Disk 6 of 40 GB · $0 of $60", **kw)


# ---------------------------------------------------------------- 3. the canvas
def change(**kw):
    use(TFT)
    def fr(x, y, name, state, inner, on=False):
        return (f'<div class="cv-f {"on" if on else ""}" style="left:{x}px;top:{y}px"><span class="cv-l"><b>{name}</b>{state}</span>{inner}</div>')
    pin = lambda n, x, y, c="": f'<button class="cv-p {c}" style="left:{x}px;top:{y}px" aria-label="Comment {n}">{n if c != "ok" else ic("check", 12)}</button>'
    cur = lambda name, x, y, c="": (f'<span class="cv-c {c}" style="left:{x}px;top:{y}px"><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">'
                                    f'<path d="M1 1l12 6-5.500 1.500L5 14z" fill="currentColor"/></svg><span>{name}</span></span>')
    header = '<div class="ph" style="width:300px"><div class="hh" style="border:0"><span>Table for Two</span><span class="mu" style="font-weight:400">Email</span></div></div>'
    summ = ('<div class="ph" style="width:300px"><div class="bb"><div class="bx"><div class="rw"><span>Guests</span><span>2</span></div>'
            '<div class="rw"><span>Window table</span><span>Table 7</span></div></div></div></div>')
    cv = ('<div class="cv" role="region" aria-label="Design canvas, page Email confirmation">'
          + fr(32, 30, "Narrow, 375", "Being built by #47", email(248))
          + fr(340, 30, "Wide, 600", "Being built by #47", email(330))
          + fr(32, 306, "No table number yet", "Drawing now", email(248, table="To be confirmed"), on=True)
          + fr(340, 306, "Email header", "New part", header)
          + fr(340, 398, "Booking summary", "From the book, used as it is", summ)
          + pin(1, 214, 98) + pin(2, 264, 448, "on") + pin(3, 656, 200, "ok")
          + cur("Designer 2", 196, 470) + cur("Designer", 520, 344, "two")
          + '<div class="cv-b" role="toolbar" aria-label="Canvas tools">' + '<button class="ib" style="width:28px;height:28px" title="Select and move" aria-label="Select and move"><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M1 1l12 6-5.500 1.500L5 14z" fill="none" stroke="currentColor" stroke-width="1.300" stroke-linejoin="round"/></svg></button>' + ib("chat", "Comment", on=True, size=28)
          + ib("plus", "Add a frame, a picture or a file", size=28) + '<span class="pdv" aria-hidden="true"></span>' + btn("100 %", "gh", small=True) + "</div></div>")
    def ni(icon, label, right_="", on=False):
        return f'<button class="ni {"on" if on else ""}">{ic(icon, 14, "color:var(--f2)")}<span class="el">{label}</span>{right_}</button>'
    n = lambda t: f'<span class="n">{t}</span>'
    layers = ('<nav class="cv-n" aria-label="Pages and frames"><span class="gh2">Pages</span>'
              + ni("doc", "Email confirmation", n("#47"), True) + '<a class="ni" href="DesignChoose.dc.html">' + ic("doc", 14, "color:var(--f2)") + '<span class="el">Staff view</span><span class="n" style="color:var(--lk);font-weight:600">A or B</span></a>' + ni("doc", "Table plan", n("#43")) + ni("doc", "Checkout", n("In use")) + ni("doc", "Booking form", n("In use"))
              + '<span class="gh2">On this page</span>'
              + ni("phone", "Narrow, 375") + ni("phone", "Wide, 600") + ni("phone", "No table number yet", av("D2", True, live=True)) + ni("board", "Email header", av("D", True, live=True))
              + ni("board", "Booking summary", n("Book"))
              + '<span class="grow"></span><div class="gs" style="font-size:11px;line-height:15px"><b>One hand per frame.</b> Whoever draws a frame holds it. Everyone else comments on it.</div></nav>')
    here_ = f'<span class="row g4" title="On the canvas now: Designer, Designer 2, you. Builder 2 reads it.">{av("D", True, live=True)}{av("D2", True, live=True)}{av("B2", True)}{av("You", True)}</span>'
    main = (tabs("design", stage_marker=False) + toolbar(1, here_ + chip("Saved 13:57", "check", framed=True) + s_task.BACK) + f'<div class="dz">{strip(layers, True)}{cv}</div>')
    def rep(who, when, text):
        return f'<div class="cv-r">{av(who, True)}<div class="grow"><b class="b">{PEOPLE[who][0]}</b> <span class="m">{when}</span><br>{text}</div></div>'
    def th(num, place_, state, body, acts="", c=""):
        p = f'<span class="cv-p {c}">{num if c != "ok" else ic("check", 10)}</span>'
        return (f'<article class="cv-t {"on" if c == "on" else ""}" aria-label="Comment {num}"><div class="hh2">{p}<span class="el grow">{place_}</span>{state}</div>{body}'
                + (f'<div class="row g4">{acts}</div>' if acts else "") + "</article>")
    b = lambda t, kind="gh": btn(t, kind, small=True)
    body = (th(2, "No table number yet", tag("Drawing", "a"),
               rep("B2", "13:52", "What does the email show when the booking has no table number?")
               + rep("D", "13:55", f'“To be confirmed”. {at("Designer-2")} please draw it as its own frame.')
               + rep("D2", "13:57", "On it. The Tester will get this frame as a check too."), b("Reply"), "on")
            + th(1, "Narrow, 375", tag("Changed", "g"),
                 rep("You", "13:46", "Make the date bigger. It is what people look for.")
                 + rep("D", "13:49", "The date is now the largest text. Wide changed with it. Builder 2 has the new version."),
                 b("Looks right", "sc") + b("Show before") + b("Reply"))
            + th(3, "Wide, 600", tag("Resolved", "q"), rep("T2", "13:44", "The grey text was too pale to read. Fixed by Designer, 13:47."), "", "ok"))
    right = panel("Design comments", body, facts=seg(["Open · 2", "Resolved · 1", "All pages · 5"], 0, "Which comments to show"), width=340, label="Design comments",
                  tools=ib("filter", "Filter comments", size=24) + ib("dots", "More", size=24), end=False,
                  foot=composer("<b>Designer 2</b> · No table number yet", "Comment on this frame, or click anywhere on the canvas."))
    return app(main, right, branch="factory/47-email-confirmation", worktree=True, right_on="comments", needs=0,
               places=place("#47 Email confirmation", "run", on=True) + place("#43 Table plan drag", "run"),
               factory="Factory running · 3 building · 1 testing · nothing needs you", res="CPU 4 of 8 · Memory 9 of 16 GB · Disk 18 of 40 GB · $27 of $60", **kw)


# ---------------------------------------------------------------- 4. choosing between A and B
def choose(**kw):
    """Owner, 22 December: "when we are choosing between A and B, we have a way to actually choose". The choice is made on the designs."""
    use(TFT)
    top = '<div class="hh"><span>Table for Two</span><span class="mu" style="font-weight:400">Sat 9 Jan · 8 bookings</span></div>'
    def bk(t, name, g, table, c=""):
        return f'<div class="bk {c}"><b>{t}</b><span>{name}</span><span class="mu">{g} guests</span><span>{table}</span></div>'
    a = (f'<div class="ph" style="width:500px">{top}<div class="bb"><span class="h1">Next to arrive</span><div>'
         + bk("18:30", "Okafor", 4, "Table 4", "nx") + bk("18:30", "Lind", 2, "Table 1", "nx") + bk("19:00", "Silva", 2, "Table 3") + bk("19:00", "Chen", 6, "Table 5")
         + bk("19:30", "Novak", 2, "Table 7") + bk("20:00", "Haddad", 3, "Table 2") + bk("20:30", "Moreau", 2, "Table 1") + bk("20:30", "Ito", 4, "Table 4") + "</div></div></div>")
    def rowt(n, blocks):
        return f"<b>Table {n}</b>" + "".join(f'<span class="{c}" style="grid-column:span {w}">{t}</span>' for w, c, t in blocks)
    B, F, N = "bl", "fr", "bl nw"
    b = (f'<div class="ph" style="width:500px">{top}<div class="bb"><span class="h1">Tables tonight</span><div class="tg2"><span></span>'
         + "".join(f'<span class="ho">{h}</span>' for h in ("18", "19", "20", "21", "22"))
         + rowt(1, [(1, F, ""), (4, N, "Lind · 2"), (4, B, "Moreau · 2"), (1, F, "")]) + rowt(2, [(4, F, ""), (4, B, "Haddad · 3"), (2, F, "")])
         + rowt(3, [(2, F, ""), (4, B, "Silva · 2"), (4, F, "")]) + rowt(4, [(1, F, ""), (4, N, "Okafor · 4"), (4, B, "Ito · 4"), (1, F, "")])
         + rowt(5, [(2, F, ""), (5, B, "Chen · 6"), (3, F, "")]) + rowt(6, [(10, F, "")]) + rowt(7, [(3, F, ""), (4, B, "Novak · 2"), (3, F, "")]) + rowt(8, [(10, F, "")])
         + "</div></div></div>")
    def opt_(x, let, name, body, good, on, pick=""):
        return (f'<section class="ab {"on" if on else ""}" style="left:{x}px;top:64px" aria-label="Option {let}"><div class="ab-h"><span class="ab-l">{let}</span><b>{name}</b>{pick}</div>{body}'
                f'<div class="ab-f"><span class="grow">{good}</span>{btn(f"Choose {let}", "p" if on else "sc")}</div></section>')
    cv = ('<div class="cv" role="region" aria-label="Choose between A and B">'
          '<div class="row g8" style="position:absolute;left:32px;top:20px"><b class="b" style="font-size:15px">How should staff see the evening?</b></div>'
          + opt_(32, "A", "By time", a, "Shows who arrives next. Free tables are not shown.", False)
          + opt_(588, "B", "By table", b, "Shows free tables at once. Harder to read on a phone.", True, tag("Designer’s pick", "a"))
          + '<button class="cv-p" style="left:1062px;top:300px" aria-label="Comment 1">1</button>'
          + f'<div class="ab-m" role="group" aria-label="Other answers">{ic("chat", 14, "color:var(--f2)")}<span class="grow m">Or mix them: “B, with the next arrival from A on top”</span>'
            f'{btn("Draw another", "gh", icon="plus", small=True)}<span class="snd">{ib("send", "Send", size=24)}</span></div></div>')
    def ni(icon, label, right_="", on=False, href=None):
        t, h = ("a", f' href="{href}"') if href else ("button", "")
        return f'<{t}{h} class="ni {"on" if on else ""}">{ic(icon, 14, "color:var(--f2)")}<span class="el">{label}</span><span class="n">{right_}</span></{t}>'
    layers = ('<nav class="cv-n" aria-label="Pages"><span class="gh2">To choose</span>' + ni("doc", "Staff view", "A or B", True)
              + '<span class="gh2">Pages</span>' + ni("doc", "Email confirmation", "#47", href="DesignChange.dc.html") + ni("doc", "Table plan", "#43") + ni("doc", "Checkout", "In use") + ni("doc", "Booking form", "In use")
              + '<span class="gh2">Chosen before</span>' + ni("doc", "Menu page", "A") + ni("doc", "Checkout", "B") + "</nav>")
    main = (tabs("design", stage_marker=False) + toolbar(1, seg(["Side by side", "One at a time", "Try them"], 0, "How to compare") + f'<span class="row g4">{av("D", True, live=True)}{av("You", True)}</span>')
            + f'<div class="dz">{strip(layers, True)}{cv}</div>')
    return app(main, "", right_on=None, needs=0, places=place("Lead", "run", on=True) + place("#47 Email confirmation", "run") + place("#43 Table plan drag", "run"),
               factory="Factory running · 3 building · 1 testing · nothing needs you", res="CPU 4 of 8 · Memory 9 of 16 GB · Disk 18 of 40 GB · $27 of $60", **kw)


SCREENS = [
    S("DesignBook", "The design book: every design the project has, kept in one place", book(), "design"),
    S("DesignStart", "Day one: every design the project already has, on one canvas", start(), "design"),
    S("DesignChange", "The design canvas: frames, comments and every design agent in one place", change(), "design"),
    S("DesignChoose", "Choosing between A and B, on the designs themselves", choose(), "design"),
]
