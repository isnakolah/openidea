"""Software Factory design kit, v2.

Every screen is built from these parts so that the whole prototype reads as one product.
Rules for anyone adding a screen:
  * Use these functions. Do not write new chrome. A new part goes here, not in a screen file.
  * Tokens only: var(--fg) and friends. No hex colours in screen files (the app mock-ups in this
    file are the one exception, because they stand for the user's own software, not the IDE).
  * Sizes are 11, 12, 13 and 15 px only. Emphasis is weight 600, never a bigger size.
  * Real <button>, <a href>, <input>. Icon-only buttons go through ib(), which adds the label.
  * No emoji. Icons come from ic().
"""
import html as _html
import math
import re

# ---------------------------------------------------------------- icons
P = dict(
    play="M4.5 3 12.5 8l-8 5Z", stop="M4 4h8v8H4Z", pause="M5.5 3.5v9M10.5 3.5v9",
    restart="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3", check="M3 8.5 6.5 12 13 4.5",
    chev="M4.5 6.5 8 10l3.5-3.5", right="M6.5 4.5 10 8l-3.5 3.5", back="M9.5 4 5.5 8l4 4",
    search="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10ZM11 11l3.5 3.5",
    gear="M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
    folder="M1.5 4a1 1 0 0 1 1-1h3.2l1.5 1.700h6.300a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z",
    commit="M1 8h4M11 8h4M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    branch="M5 5v6M5 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5 14a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM11 6.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM11 6.500c0 2.500-6 1.500-6 4.500",
    term="M2 3h12v10H2ZM4.5 6l2 2-2 2M8.5 10h3", warn="M8 1.8 15 14H1ZM8 6v4M8 12h.01",
    lock="M4 7.5h8v6H4ZM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5",
    send="M8 13V3M4 7l4-4 4 4", clock="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 4.5V8l2.5 1.5",
    pad="M3.5 5h9a2.5 2.5 0 0 1 2.4 3l-.7 3.2a1.6 1.6 0 0 1-2.8.6L10.2 10H5.8l-1.2 1.800a1.600 1.600 0 0 1-2.800-.600L1.100 8a2.500 2.500 0 0 1 2.400-3ZM5 7v2M4 8h2M11 7.500h.01M12 8.800h.01",
    doc="M3.5 1.5h6l3 3v10h-9ZM5.5 7h5M5.5 9.5h5M5.5 12h3", chat="M2.5 3h11v8h-6l-3 2.5V11h-2Z",
    x="M4 4l8 8M12 4l-8 8", undo="M3 7h6.5a3.5 3.5 0 0 1 0 7H6M3 7l3-3M3 7l3 3",
    film="M2.5 3.5h11v9h-11ZM6.5 6v4l3.500-2Z", gauge="M2.5 11.5a5.5 5.5 0 1 1 11 0M8 11.5l2.5-4",
    spin="M8 2.5a5.5 5.5 0 0 1 5.5 5.5", note="M2.5 3h11v8h-6l-3 2.500V11h-2ZM5 6h6M5 8.500h4",
    globe="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM2 8h12M8 2c2.200 2 2.200 10 0 12M8 2c-2.200 2-2.200 10 0 12",
    board="M2 2.5h3.5v11H2ZM6.25 2.5h3.5v7h-3.5ZM10.5 2.5H14v9h-3.5Z",
    user="M8 8a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 8 8ZM2.5 14a5.5 5.5 0 0 1 11 0",
    users="M6 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.5 13.5a4.5 4.5 0 0 1 9 0M10.500 7.800a2.300 2.300 0 1 0 0-4.600M12 13.500h2.500a3.800 3.800 0 0 0-2.800-3.600",
    expand="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3", sides="M8 2v12M5 5.5 2.5 8 5 10.5M11 5.5 13.5 8 11 10.5",
    flag="M4 14V2.5h8l-2 3 2 3H4", eye="M1.5 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
    link="M6.700 9.300a3 3 0 0 0 4.200 0l2-2a3 3 0 0 0-4.200-4.200l-.700.700M9.300 6.700a3 3 0 0 0-4.200 0l-2 2a3 3 0 0 0 4.200 4.200l.700-.700",
    at="M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm0 0v1a1.750 1.750 0 0 0 3.500 0V8a6 6 0 1 0-2.500 4.900",
    diff="M5 2.500v5M2.500 5h5M9 11.500h4.500M3.500 13.500l9-11",
    shield="M8 1.500 13.500 3.500v4c0 3.500-2.500 6-5.500 7-3-1-5.500-3.500-5.500-7v-4Z",
    server="M2.500 3h11v4h-11ZM2.500 9h11v4h-11ZM5 5h.01M5 11h.01",
    book="M3 2.500h8.500a1.500 1.500 0 0 1 1.500 1.500v9.500H4.500A1.500 1.500 0 0 1 3 12ZM3 12a1.500 1.500 0 0 1 1.500-1.500H13",
    hi="M4 8.500l4-4 4 4M4 12.500l4-4 4 4", lo="M4 3.500l4 4 4-4M4 7.500l4 4 4-4", mid="M4 6h8M4 10h8",
    plus="M8 3v10M3 8h10", dots="M3.500 8h.01M8 8h.01M12.500 8h.01", bell="M4 11V7a4 4 0 0 1 8 0v4l1.500 1.500h-11ZM6.500 14.500h3",
    phone="M5 1.500h6v13H5ZM7.500 12.500h1", camera="M2 5h3l1-1.500h4L11 5h3v8H2ZM8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
    filter="M2 3.500h12L9.500 9v4l-3-1.500V9Z", archive="M2 3h12v3H2ZM3 6v7h10V6M6.500 9h3",
    queue="M3 4h10M3 8h10M3 12h6", bolt="M9 1.500 3.500 9H8l-1 5.500L12.500 7H8Z",
    hand="M3 8h9M9 5l3 3-3 3M3 3.500v9", arrow="M3 8h10M9 4l4 4-4 4", git="M4 4v8M4 4a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM4 15a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM12 9.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM4 8h6.500",
    code="M5.500 4.500 2 8l3.500 3.500M10.500 4.500 14 8l-3.500 3.500", cpu="M4.500 4.500h7v7h-7ZM6.500 2v2.500M9.500 2v2.500M6.500 11.500V14M9.500 11.500V14M2 6.500h2.500M2 9.500h2.500M11.500 6.500H14M11.500 9.500H14",
    target="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 10.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z",
    sparkle="M8 2l1.400 3.600L13 7l-3.600 1.400L8 12l-1.400-3.600L3 7l3.600-1.400Z", inbox="M2 9.500 4 3h8l2 6.500V13H2ZM2 9.500h3.500l1 1.500h3l1-1.500H14",
    pin="M8 14.500s4.500-4.200 4.500-7.500a4.500 4.500 0 0 0-9 0c0 3.300 4.500 7.500 4.500 7.500ZM8 8.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3Z",
    list="M5.500 4h8M5.500 8h8M5.500 12h8M2.500 4h.01M2.500 8h.01M2.500 12h.01", trash="M3 4.500h10M6 4.500V3h4v1.500M4.500 4.500l.500 9h6l.500-9",
    info="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 7.500V11M8 5.200h.01",
    alert="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 5v3.500M8 10.800h.01", hammer="M3 13.500 8.500 8M7 3.500h4l2.500 2.500-2 2L9 5.500H7Z",
    bug="M5.500 6.500a2.500 2.500 0 0 1 5 0v3a2.500 2.500 0 0 1-5 0ZM6 4.500 5 3M10 4.500 11 3M5.500 8H3M13 8h-2.500M5.500 10.500 3.500 12M10.500 10.500l2 1.500",
    rerun="M12.500 8a4.500 4.500 0 1 1-1.600-3.400M11 2v3H8M7 6.500v3.500l3-1.750Z", off="M2.500 2.500l11 11M4.300 4.400A6 6 0 0 0 12 12M6.200 2.300A6 6 0 0 1 13.700 9.800",
    # the game studio
    map="M1.500 4 6 2.500l4 1.500 4.500-1.500V12L10 13.500 6 12l-4.500 1.500ZM6 2.500V12M10 4v9.500",
    cube="M8 1.800 13.500 4.800v6.400L8 14.200 2.500 11.200V4.800ZM2.500 4.800 8 7.800l5.500-3M8 7.800v6.400",
    music="M6 12V3.800l7.500-1.500v8.200M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM13.500 10.500a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
    speaker="M2 6v4h2.500L8 13V3L4.500 6ZM10.500 6a3 3 0 0 1 0 4M12.300 4a5.700 5.700 0 0 1 0 8",
    bone="M5.500 8.700 8.700 5.500a1.800 1.800 0 1 1 3.200-1.400 1.800 1.800 0 1 1-1.400 3.200L7.300 10.500a1.800 1.800 0 1 1-3.200 1.400 1.800 1.800 0 1 1 1.400-3.200Z",
    brush="M13.500 2.500 8 8.800M5.900 8.500a2.300 2.300 0 0 1 2.300 2.200c0 2-2 2.900-5.700 2.800 1-.900.9-1.700 1.200-2.900a2.300 2.300 0 0 1 2.200-2.100Z",
    layers="M8 2 14 5.200 8 8.400 2 5.200ZM2 8l6 3.200L14 8M2 10.800 8 14l6-3.200",
    grid="M2.500 2.500h11v11h-11ZM6.200 2.500v11M9.800 2.500v11M2.500 6.200h11M2.500 9.800h11",
    sun="M8 10.800a2.800 2.800 0 1 0 0-5.600 2.800 2.800 0 0 0 0 5.600ZM8 1.500V3M8 13v1.500M1.500 8H3M13 8h1.500M3.400 3.400l1 1M11.600 11.600l1 1M3.400 12.600l1-1M11.600 4.400l1-1",
    moon="M13.500 9.500A5.700 5.700 0 1 1 6.500 2.500a4.600 4.600 0 0 0 7 7Z",
    download="M8 2.500v8M4.500 7 8 10.500 11.500 7M2.500 13.500h11",
    sliders="M2 5h5M11 5h3M2 11h2.500M8.500 11H14M11 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8.500 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
    walk="M9 3.500a1.100 1.100 0 1 0 0-2.200 1.100 1.100 0 0 0 0 2.200ZM8.500 5.500 7 9.300l2.500 2 .7 3.200M7 9.300 6.300 12 4 14.500M8.500 5.500 5.700 7 5 9.200M8.500 5.500 10 7.700l2.300.8",
    compare="M6.300 3.500H2v9h4.300M9.700 3.500H14v9H9.700M8 1.800v12.400",
    waveform="M2 7v2M4.400 5v6M6.800 2.500v11M9.200 5v6M11.600 3.800v8.400M14 7v2",
    wand="M2.500 13.500 9.500 6.500M11.500 1.800v3M10 3.300h3M13.500 7.500v2M12.500 8.500h2M6 2.500v2M5 3.500h2",
    library="M2.500 2.500H5v11H2.500ZM6.200 2.500h2.500v11H6.200ZM10 3.300l2.300-.600 2 10.200-2.300.600Z",
    key="M8.400 7.600 2.500 13.500M4.500 11.500l1.700 1.700M13.500 5.500a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    minus="M3.500 8h9", image="M2 3h12v10H2ZM2 11l3.500-3.500 3 3 2-2L14 12M10.500 6h.01",
    mic="M8 9.500a2 2 0 0 0 2-2V4a2 2 0 1 0-4 0v3.500a2 2 0 0 0 2 2ZM4 7.500a4 4 0 0 0 8 0M8 11.500V14",
    turn="M5 10.700C3.200 10.200 2 9.200 2 8c0-1.700 2.700-3 6-3s6 1.300 6 3-2.700 3-6 3M10 9l-2 2 2 2",
    # where it runs and what it is played with
    macos="M8 5C6.800 4.300 3.200 4.200 3.200 8.200c0 2.900 1.900 5.600 3.400 5.600.6 0 .8-.4 1.500-.4s.9.4 1.500.4c1.200 0 2.500-1.700 3-3.300-1.700-.7-2-3.300-.2-4.400C11.300 4.600 9.200 4.400 8 5ZM8 3.600c0-1.300.8-2.100 2-2.300",
    windows="M2.500 3.700 7.200 3v4.400H2.500ZM8.800 2.800l4.700-.700v5.300H8.800ZM2.500 9h4.700v4.400l-4.700-.700ZM8.800 9h4.700v5.300l-4.700-.700Z",
    linux="M5.500 5c0-2.200.900-3.500 2.500-3.500S10.500 2.800 10.500 5c0 1.900 2.500 3.600 2.500 6.500 0 1.500-1.100 2.500-2.500 2.500h-5C4.100 14 3 13 3 11.500 3 8.600 5.500 6.900 5.500 5ZM6.900 4.400h.01M9.100 4.400h.01M7 6.200l1 .8 1-.8M5.700 13.800c-.7-2.600.6-4.800 2.300-4.800s3 2.200 2.300 4.800",
    handheld="M3 4h10a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM4.800 4v8M11.200 4v8M2.900 7h.01M13.100 9h.01",
    tv="M2 5.500h12v8H2ZM5.300 2.200 8 5.500l2.700-3.300", monitor="M1.500 3h13v8h-13ZM8 11v2.500M5 13.500h6", laptop="M3 3.500h10v7.500H3ZM1 13h14",
    keyboard="M1.500 4.500h13v7.500h-13ZM4 7h.01M6.700 7h.01M9.300 7h.01M12 7h.01M5 9.500h6",
    mouse="M8 1.800a3.700 3.700 0 0 1 3.700 3.700v5a3.700 3.700 0 0 1-7.400 0v-5A3.700 3.700 0 0 1 8 1.800ZM8 4.200v2.300",
)


P["web"], P["controller"] = P["globe"], P["pad"]  # second names, so a list of platforms reads as one


def ic(n, s=16, c=""):
    st = f' style="flex:none;{c}"' if c else ' style="flex:none"'
    cls = ' class="spin"' if n == "spin" else ""
    sw = "2" if n == "dots" else "1.3"
    return (f'<svg{cls} width="{s}" height="{s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"{st}>'
            f'<path d="{P[n]}"></path></svg>')


# ---------------------------------------------------------------- style
CSS = r"""
body{margin:0}
a{color:inherit;text-decoration:none}a:hover{color:inherit}
button{font:inherit;color:inherit;border:0;background:none;padding:0;cursor:default;text-align:left}
input,textarea{font:inherit;color:inherit}
h1,h2,h3,p,ul,ol{margin:0;padding:0;font-size:inherit;font-weight:inherit}li{list-style:none}
:focus-visible{outline:2px solid #3871e1;outline-offset:1px}
.app{--fr:#e9eaee;--is:#fff;--el:#f7f8f9;--hv:#00000012;--sel:#d0dffe;--bd:#e9eaee;--ce:#d1d3d9;--fg:#000;--f2:#5f6269;--f3:#6c707e;--ac:#3871e1;--lk:#2f5eb9;--dg:#b8434d;--wn:#8f5a04;--ok:#2c784b;--tb:#e3ebfe;--tbb:#a7c5ff;--bwn:#fff6e9;--bdwn:#f4cd9a;--bdg:#fdf0f0;--bddg:#f2c4c7;--bok:#eef7f1;--bdok:#b9dcc6;--add:#e3f3e7;--del:#fbe7e8;--wash:#2c6e7838;--syk:#0033b3;--sys:#067d17;--syc:#8c8c8c;--syn:#1750eb;--sh:0 6px 20px rgba(0,0,0,.12);--shd:0 0 0 1px rgba(0,0,0,.08),0 12px 40px rgba(0,0,0,.18);
position:relative;display:flex;flex-direction:column;background:radial-gradient(600px 300px at 0 0,var(--wash),transparent),var(--fr);color:var(--fg);font:400 13px/1.4 Inter,system-ui,-apple-system,sans-serif;overflow:hidden}
.app.dark{--fr:#26282c;--is:#191a1c;--el:#212326;--hv:#ffffff17;--sel:#2a4371;--bd:#2b2d31;--ce:#40434a;--fg:#dfe1e5;--f2:#9fa2a8;--f3:#8c8f95;--lk:#71a1fe;--dg:#f57e84;--wn:#d59637;--ok:#6db083;--tb:#233558;--tbb:#2e4d89;--bwn:#3a2c1b;--bdwn:#694820;--bdg:#3a2224;--bddg:#6b3438;--bok:#1f3327;--bdok:#2f5a40;--add:#1f3327;--del:#3a2224;--syk:#cf8e6d;--sys:#6aab73;--syc:#7a7e85;--syn:#2aacb8;--sh:0 6px 20px rgba(0,0,0,.45);--shd:0 0 0 1px rgba(255,255,255,.08),0 12px 40px rgba(0,0,0,.6)}
.app,.app *{box-sizing:border-box}
.grow{flex:1;min-width:0}.row{display:flex;align-items:center;gap:8px}.col{display:flex;flex-direction:column}.wrap{flex-wrap:wrap}
.g2{gap:2px}.g4{gap:4px}.g6{gap:6px}.g12{gap:12px}.g16{gap:16px}.top{align-items:flex-start}
.m{color:var(--f2)}.s{font-size:12px}.t{font-size:11px}.b{font-weight:600}.nw{white-space:nowrap}.el{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ok{color:var(--ok)}.wn{color:var(--wn)}.dg{color:var(--dg)}
.lk{color:var(--lk)}.lk:hover{color:var(--lk);text-decoration:underline}a.lk,button.lk{cursor:pointer}
.mono{font-family:"JetBrains Mono",ui-monospace,Menlo,monospace;font-size:12px}
.at{font-weight:600;color:var(--lk);background:var(--tb);border-radius:4px;padding:0 4px;white-space:nowrap}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
/* title bar */
.tb{height:40px;flex:none;display:flex;align-items:center;gap:4px;padding:0 8px 0 14px}
.tl{display:flex;gap:8px;margin-right:10px}.tl i{width:12px;height:12px;border-radius:50%}
.w{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;white-space:nowrap}
.w:hover,.ib:hover,.tab:hover,.gh:hover,.sb:hover,.pl:hover,.chip.c:hover,.rowb:hover{background:var(--hv)}
.pj{width:20px;height:20px;border-radius:4px;color:#fff;font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center;position:relative;flex:none}
.pj i{position:absolute;right:-3px;bottom:-3px;width:9px;height:9px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 2px var(--fr)}
.pj i.lost{background:var(--wn)}
.wtag{font-size:11px;color:var(--f2);padding:0 5px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--ce);line-height:16px}
.pls{display:flex;align-items:center;gap:2px;margin-left:10px;min-width:0}
.w.pcur{gap:6px;padding:0 6px 0 8px;font-size:13px;min-width:0}.tdv{width:1px;height:16px;background:var(--ce);margin:0 4px;flex:none}
.slt{position:relative;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:6px;flex:none;color:var(--f2)}
.slt:hover{background:var(--hv)}.slt.need{background:var(--bwn);color:var(--wn)}.slt[aria-expanded="true"]{background:var(--hv)}.slt.need[aria-expanded="true"]{background:var(--bwn)}
.spn{width:12px;height:12px;border-radius:50%;box-sizing:border-box;border:2px solid var(--ce);border-top-color:var(--ac);border-right-color:var(--ac);flex:none;display:inline-block}
.slt.done::after{content:"";position:absolute;top:5px;right:5px;width:5px;height:5px;border-radius:50%;background:var(--ac)}
.ax{border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);overflow:hidden;display:flex;flex-direction:column;font-size:12px;line-height:17px;background:var(--is)}
.ax .axh{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px 0 10px;border-bottom:1px solid var(--ce);background:var(--el);white-space:nowrap}
.ax .axh b{font-weight:600}.ax .axh .who{color:var(--f2);overflow:hidden;text-overflow:ellipsis}
.ax.asked{box-shadow:inset 0 0 0 1px var(--bdwn)}.ax.asked .axh{background:var(--bwn);border-bottom-color:var(--bdwn)}.ax.asked .axh svg{color:var(--wn)}
.ax.open{box-shadow:inset 0 0 0 1px var(--bdok)}.ax.open .axh{background:var(--bok);border-bottom-color:var(--bdok)}.ax.open .axh svg{color:var(--ok)}
.ax.no{box-shadow:inset 0 0 0 1px var(--bddg)}.ax.no .axh{background:var(--bdg);border-bottom-color:var(--bddg)}.ax.no .axh svg{color:var(--dg)}
.ax .axs{display:flex;align-items:center;gap:6px;margin:8px 10px 0;padding:0 8px;min-height:26px;border-radius:6px;background:var(--el);min-width:0;color:var(--f2)}
.ax .axs .mono{color:var(--fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}.ax .axs s{color:var(--f3);font-family:"JetBrains Mono",ui-monospace,monospace}
.ax .axn{margin:4px 10px 0;color:var(--f2);font-size:11px;line-height:16px}
.ax .axt{display:flex;flex-direction:column;padding:10px 10px 4px}
.ax .axr{display:flex;align-items:flex-start;gap:8px;position:relative;padding-bottom:8px}
.ax .axr:not(:last-child)::before{content:"";position:absolute;left:4px;top:14px;bottom:-3px;width:1px;background:var(--ce)}
.ax .axd{width:9px;height:9px;border-radius:50%;margin-top:4px;flex:none;background:var(--f3)}
.ax .axd.wn{background:var(--wn)}.ax .axd.ok{background:var(--ok)}.ax .axd.dg{background:var(--dg)}.ax .axd.q{background:none;box-shadow:inset 0 0 0 1.5px var(--f3)}
.ax .axw{width:60px;flex:none;font-weight:600}.ax .axw.wn{color:var(--wn)}.ax .axw.ok{color:var(--ok)}.ax .axw.dg{color:var(--dg)}.ax .axw.q{color:var(--f2);font-weight:400}
.ax .axtm{width:34px;flex:none;color:var(--f2);font-variant-numeric:tabular-nums}.ax .axx{flex:1;min-width:0}
.ax .axc{display:flex;align-items:center;gap:5px;padding:8px 10px;white-space:nowrap;font-size:11px;line-height:16px}.ax .axc .axd{margin-top:0}.ax .axc .axw{width:auto}.ax .axc .axtm{width:auto}
.ax .axc .ln{flex:1;min-width:4px;height:1px;background:var(--ce)}
.ax .axf{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border-top:1px solid var(--ce);color:var(--f2)}
.axl{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;margin-top:4px;padding:2px 8px 2px 6px;border-radius:6px;font-size:11px;line-height:16px;color:var(--f2);background:var(--el)}
.axl b{font-weight:600;color:var(--fg);white-space:nowrap}.axl svg{flex:none}.axl.open{background:var(--bok)}.axl.open b,.axl.open svg{color:var(--ok)}.axl.asked{background:var(--bwn)}.axl.asked b,.axl.asked svg{color:var(--wn)}
.axl.no{background:var(--bdg)}.axl.no b,.axl.no svg{color:var(--dg)}
.pl{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap;min-width:0}
.pl.on{background:var(--is);color:var(--fg);box-shadow:inset 0 0 0 1px var(--ce)}.pl b{font-weight:600}
.sm8{width:8px;height:8px;border-radius:50%;flex:none;box-shadow:inset 0 0 0 1px var(--f2)}
.sm8.run{background:var(--ac);box-shadow:none}.sm8.need{background:var(--wn);box-shadow:none}.sm8.done{background:var(--ok);box-shadow:none}.sm8.fail{background:var(--dg);box-shadow:none}
.ib{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:6px;color:var(--f2);flex:none}
.ib.s24{width:24px;height:24px}.ib.on{background:var(--sel);color:var(--fg)}
/* body, stripes, islands */
.bd{flex:1;min-height:0;display:flex;gap:6px}
.sp{width:58px;flex:none;display:flex;flex-direction:column;align-items:center;gap:4px;padding:2px 0 4px}
.sb{width:56px;padding:5px 0 4px;border-radius:6px;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:11px;line-height:14px;color:var(--f2);position:relative}
.sb .lb{max-width:58px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sb.on,.sb.on:hover{background:var(--ac);color:#fff}
.sb .ct{position:absolute;top:2px;right:6px;min-width:14px;height:14px;border-radius:7px;background:var(--wn);color:#fff;font-size:10px;line-height:14px;text-align:center;padding:0 3px}
.isl{background:var(--is);border-radius:10px;display:flex;flex-direction:column;overflow:hidden;min-width:0}
.gm{flex:1;min-width:0}.rp{flex:none}
.tabs{height:38px;flex:none;display:flex;align-items:center;gap:4px;padding:0 6px;border-bottom:1px solid var(--bd)}
.tab{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;color:var(--f2);white-space:nowrap}
.tab.on{background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);color:var(--fg)}
.tab.cur{background:var(--el);box-shadow:inset 0 0 0 1px var(--ce);color:var(--fg)}
.tab .dotm{width:6px;height:6px;border-radius:50%;background:var(--f2)}
.tsep{width:1px;height:16px;background:var(--ce);margin:0 4px;flex:none}
.sg{margin-left:auto;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap}
.sg:hover{background:var(--hv)}.sg b{color:var(--fg);font-weight:600}
.sg .ds{display:flex;align-items:center;gap:4px}.sg .d{width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2)}
.sg .d.dn{background:var(--f2);box-shadow:none}.sg .d.cu{background:var(--ac);box-shadow:none}.sg .gt{width:1px;height:12px;background:var(--ce);margin:0 2px}
.sbz{height:32px;flex:none;display:flex;align-items:center;gap:16px;padding:0 14px;font-size:12px;color:var(--f2);white-space:nowrap}
.sbz .si{display:flex;align-items:center;gap:6px}
/* controls */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;min-width:72px;padding:0 16px;border-radius:4px;white-space:nowrap;font-size:13px;flex:none}
.p,a.p:hover{background:var(--ac);color:#fff}a.p:hover,button.p:hover{filter:brightness(.92)}
.sc{background:var(--is);color:var(--fg);box-shadow:inset 0 0 0 1px var(--ce)}a.sc:hover,button.sc:hover{background:var(--el);color:var(--fg)}
.gh{color:var(--f2);padding:0 8px;min-width:0}.sm{height:24px;padding:0 10px;font-size:12px;min-width:0}
.btn kbd{font:400 11px system-ui;opacity:.75;margin-left:2px}
.btn[disabled]{background:none;color:var(--f3);box-shadow:inset 0 0 0 1px var(--bd)}
.chip{display:inline-flex;align-items:center;gap:5px;height:22px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap}
.chip.c{padding:0 6px}.chip.f{padding:0 6px;box-shadow:inset 0 0 0 1px var(--ce)}
.tg{display:inline-flex;height:24px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);overflow:hidden;flex:none}
.tg>*{display:flex;align-items:center;gap:5px;padding:0 10px;font-size:12px;color:var(--f2);white-space:nowrap}
.tg>.on{background:var(--tb);color:var(--fg);box-shadow:inset 0 0 0 1px var(--tbb);border-radius:6px}
.fld{border-radius:4px;box-shadow:inset 0 0 0 1px var(--ce);background:var(--is);padding:0 8px;height:28px;border:0;width:100%;display:flex;align-items:center;gap:6px}
textarea.fld{height:auto;padding:6px 8px;resize:none;display:block}
.fld.foc{box-shadow:inset 0 0 0 1px var(--ac),0 0 0 1px var(--ac)}
textarea::placeholder,input::placeholder{color:var(--f3);opacity:1}
input[type=checkbox],input[type=radio]{accent-color:#3871e1;margin:0;flex:none}
.kbd{font:400 11px system-ui;color:var(--f2);padding:0 4px;border-radius:3px;box-shadow:inset 0 0 0 1px var(--ce);line-height:16px;white-space:nowrap}
/* tags */
.sz{font-size:11px;font-weight:600;line-height:16px;padding:0 6px;border-radius:4px;flex:none;white-space:nowrap}
.sz1{color:var(--ok);background:color-mix(in srgb,var(--ok) 13%,transparent)}
.sz2{color:var(--wn);background:color-mix(in srgb,var(--wn) 13%,transparent)}
.sz3{color:var(--dg);background:color-mix(in srgb,var(--dg) 12%,transparent)}
.kt{font-size:11px;font-weight:600;line-height:16px;padding:0 5px;border-radius:4px;background:var(--ce);color:var(--fg);white-space:nowrap;flex:none}
.kt.kq{background:none;box-shadow:inset 0 0 0 1px var(--ce);color:var(--f2);font-weight:400}
.kt.ka{background:var(--tb);color:var(--lk)}.kt.kw{background:var(--bwn);color:var(--wn)}.kt.kg{background:var(--bok);color:var(--ok)}.kt.kr{background:var(--bdg);color:var(--dg)}
.pr{display:inline-flex;align-items:center;gap:3px;font-size:11px;color:var(--f2);white-space:nowrap}.pr.hi{color:var(--fg);font-weight:600}
.av{width:20px;height:20px;border-radius:4px;background:var(--ce);color:var(--fg);font-size:10px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;flex:none;position:relative}
.av.rl{background:var(--tb);color:var(--lk);box-shadow:inset 0 0 0 1px var(--tbb)}.av.rt{background:var(--bok);color:var(--ok);box-shadow:inset 0 0 0 1px var(--bdok)}
.av.rs{background:none;color:var(--f2);box-shadow:inset 0 0 0 1px var(--ce)}
.av.s{width:18px;height:18px;font-size:10px}.av.you{background:var(--ac);color:#fff}.av.sys{background:none;box-shadow:inset 0 0 0 1px var(--ce);color:var(--f2)}
.av.live::after{content:"";position:absolute;right:-2px;bottom:-2px;width:7px;height:7px;border-radius:50%;background:var(--ac);box-shadow:0 0 0 2px var(--is)}
.avs{display:inline-flex}.avs .av{margin-left:-4px;box-shadow:0 0 0 2px var(--is)}.avs .av:first-child{margin-left:0}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ac);flex:none}.dot.w{background:var(--wn);display:block;height:8px;padding:0;border-radius:50%}.dot.g{background:var(--ok)}.dot.n{background:var(--f3)}
.pp{display:inline-flex;align-items:center;gap:3px;font-size:11px;color:var(--f2);white-space:nowrap}
.pp i{width:10px;height:4px;border-radius:2px;box-shadow:inset 0 0 0 1px var(--f2);flex:none}
.pp i.p{background:var(--ok);box-shadow:none}.pp i.f{background:var(--dg);box-shadow:none}.pp i.r{background:var(--ac);box-shadow:none}.pp span{margin-left:3px}
.mt{height:4px;border-radius:2px;background:var(--ce);overflow:hidden}.mt i{display:block;height:100%;background:var(--f2)}.mt i.a{background:var(--ac)}.mt i.wn{background:var(--wn)}.mt i.gd{background:var(--ok)}
/* board */
.fl{flex:none;display:flex;align-items:center;gap:8px;padding:8px 10px 2px;font-size:12px;color:var(--f2);white-space:nowrap;min-height:34px}
.fl b{color:var(--fg);font-weight:600}
.bw{flex:1;min-height:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;padding:4px 10px 10px;overflow:hidden}
.bc{min-width:0;display:flex;flex-direction:column;gap:6px;background:var(--el);border-radius:10px;padding:4px 6px 6px}
.bh{display:flex;align-items:baseline;gap:6px;height:26px;padding:0 4px;font-weight:600;white-space:nowrap}
.bh span{font-weight:400;font-size:11px;color:var(--f2)}
.wl{display:flex;gap:3px;margin-left:auto;align-self:center}.wl i{width:6px;height:6px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2)}.wl i.f{background:var(--f2);box-shadow:none}
.kc{border-radius:8px;background:var(--is);box-shadow:inset 0 0 0 1px var(--bd);display:flex;flex-direction:column;gap:2px;padding:8px 10px 6px;color:var(--fg);font-size:12px;line-height:17px;min-width:0;position:relative}
a.kc:hover{color:var(--fg);box-shadow:inset 0 0 0 1px var(--ce)}
.kc.you{box-shadow:inset 0 0 0 1px var(--ac),inset 3px 0 0 var(--ac)}.kc.sel{box-shadow:inset 0 0 0 2px var(--ac)}
.kc.blk{background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn),inset 3px 0 0 var(--wn)}
.kc.fail{box-shadow:inset 0 0 0 1px var(--bd),inset 3px 0 0 var(--dg)}.kc.back{box-shadow:inset 0 0 0 1px var(--bd),inset 3px 0 0 var(--wn)}
.kc .kh{display:flex;gap:6px;align-items:center;min-height:16px;margin-bottom:2px}.kc .ktl{font-size:13px;font-weight:600;line-height:18px}
.kc .kn{color:var(--f2);font-size:11px;flex:none;font-variant-numeric:tabular-nums}
.kc .kl{color:var(--f2);font-size:11px;line-height:15px}.kc.blk .kl{color:var(--fg)}
.kc .pp{display:flex;gap:2px;margin-top:5px;height:15px}.kc .pp i{flex:1;width:auto;height:3px;border-radius:2px;box-shadow:none;background:var(--ce)}
.kc .pp i.p{background:var(--ok)}.kc .pp i.f{background:var(--dg)}.kc .pp i.r{background:var(--ac)}.kc .pp span{flex:none;margin-left:6px}
.kf{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--f2);min-height:24px;white-space:nowrap}
.kc .kf{margin-top:5px;padding-top:3px;border-top:1px solid var(--bd)}.kc.blk .kf{border-top-color:var(--bdwn)}.kc .kf .kcost{color:var(--fg);font-variant-numeric:tabular-nums}
.gs{border-radius:8px;border:1px dashed var(--ce);padding:7px 10px;font-size:12px;line-height:17px;color:var(--f2)}.gs b{color:var(--fg);font-weight:600}
/* right panel: conversation */
.ch{height:41px;flex:none;display:flex;align-items:center;gap:6px;padding:0 7px 0 12px}
.ch h2{font-weight:600}
.facts{flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 12px 8px;font-size:12px;color:var(--f2)}
.ppl{flex:none;display:flex;align-items:center;gap:2px;padding:6px 8px;border-top:1px solid var(--bd);border-bottom:1px solid var(--bd);position:relative}
.pb{display:flex;align-items:center;gap:6px;height:26px;padding:0 7px 0 5px;border-radius:6px;font-size:12px;color:var(--fg);white-space:nowrap;flex:none}
.pb:hover{background:var(--hv)}.pb.on{background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);color:var(--fg)}
.pb.all{color:var(--f2);padding:0 8px 0 6px}.pb.all.on{color:var(--fg)}.pb.aw{color:var(--f2)}.pb.aw .av{opacity:.55}
.pb .st{font-size:11px;color:var(--f2)}.pb.wk .st{color:var(--lk);font-weight:600}
.ppl .pdv{width:1px;height:16px;background:var(--ce);margin:0 4px;flex:none}
.app.small .pb .st,.app.small .pb:not(.wk):not(.on) .nm{display:none}
.cb{flex:1;min-height:0;overflow:hidden;padding:12px;display:flex;flex-direction:column;gap:14px;line-height:1.45}
.cb.end{justify-content:flex-end}
.msg{display:flex;gap:8px;align-items:flex-start}
.msg .mb{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.msg .mh{display:flex;align-items:baseline;gap:6px;font-size:12px;line-height:18px}.msg .mh b{font-weight:600;font-size:13px}.msg .mh span{color:var(--f2);font-size:11px}
.msg p{text-wrap:pretty}
.msg.you>.av{display:none}.msg.you .mb{align-items:flex-end}.msg.you .mh{flex-direction:row-reverse}
.msg.you .mb>p{background:var(--sel);border-radius:10px 10px 3px 10px;padding:6px 10px;max-width:88%}.msg.you .dl{justify-content:flex-end}
.dl{display:flex;align-items:flex-start;gap:5px;font-size:11px;line-height:16px;color:var(--f2);flex-wrap:wrap}.dl svg{margin-top:2px}.dl .av{margin-top:-1px}
.dl b{font-weight:600;color:var(--fg)}.dl.q b,.dl.q>svg:nth-of-type(2){color:var(--wn)}.dl.x b,.dl.x>svg:nth-of-type(2){color:var(--dg)}
.dl.dok b,.dl.dok>svg:nth-of-type(2){color:var(--ok)}.dl.dgo b,.dl.dgo>svg:nth-of-type(2){color:var(--lk)}
.act{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--f2);margin-left:28px;padding:4px 8px 4px 6px;min-height:24px;border-radius:6px;background:var(--el)}
.act span{flex:1;min-width:0}.act button{color:var(--lk);white-space:nowrap;flex:none}
.ev{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--f2)}
.ev::before,.ev::after{content:"";height:1px;background:var(--bd);flex:1}.ev span{flex:none;max-width:86%;text-align:center}
.ev b{font-weight:600;color:var(--fg)}
.att{display:flex;align-items:center;gap:8px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);padding:5px 8px;font-size:12px;line-height:16px;align-self:flex-start;max-width:100%;color:var(--fg)}
a.att:hover{background:var(--el);color:var(--fg)}
.att .th{width:44px;height:30px;border-radius:3px;background:var(--el);box-shadow:inset 0 0 0 1px var(--bd);flex:none;display:flex;align-items:center;justify-content:center;color:var(--f2);overflow:hidden}
.att span{color:var(--f2);font-size:11px}
.card{border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:8px 10px;display:flex;flex-direction:column;gap:5px;font-size:12px;line-height:17px}
.card.wn{background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn);color:var(--fg)}.card.okc{background:var(--bok);box-shadow:inset 0 0 0 1px var(--bdok)}
.card.dgc{background:var(--bdg);box-shadow:inset 0 0 0 1px var(--bddg)}.card.el{background:var(--el);box-shadow:none;white-space:normal;overflow:visible;text-overflow:clip}
.card .ct1{display:flex;align-items:center;gap:6px;font-weight:600}
.kv{display:grid;grid-template-columns:max-content 1fr;gap:2px 10px;font-size:12px;line-height:17px;margin:0}.kv dt{color:var(--f2)}.kv dd{margin:0;min-width:0}
.hd{font-size:11px;font-weight:600;color:var(--f2);letter-spacing:0}
.ck{display:flex;align-items:flex-start;gap:6px;font-size:12px;line-height:17px}.ck .r{margin-left:auto;color:var(--f2);white-space:nowrap;padding-left:8px}
.ck svg{margin-top:1px}
.cmp{flex:none;margin:0 8px 8px;border-radius:8px;background:var(--el);box-shadow:inset 0 0 0 1px var(--ce);padding:6px 6px 6px 10px;display:flex;flex-direction:column;gap:4px}
.cmp.foc{background:var(--is);box-shadow:inset 0 0 0 1px var(--ac),0 0 0 1px var(--ac)}
.cmp .to{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--f2);height:22px}.cmp .to b{color:var(--fg);font-weight:600}
.cmp .toc{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 4px 0 6px;border-radius:5px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);color:var(--f2)}
.cmp.foc .toc{background:var(--el)}.cmp .hint{font-size:11px;color:var(--f3);white-space:nowrap}
.cmp .snd{display:inline-flex;border-radius:6px;background:var(--ce);color:var(--f2)}.cmp .snd .ib,.cmp .snd button{color:inherit}.cmp.foc .snd{background:var(--ac);color:white}
.cmp .tx{min-height:36px;font-size:13px;line-height:18px;color:var(--f3)}.cmp .tx.d{color:var(--fg)}
.cmp .tx .cr{display:inline-block;width:1px;height:14px;background:var(--fg);vertical-align:-2px;margin-left:1px}
.dock{flex:none;margin:0 8px 6px;border-radius:8px;background:var(--el);box-shadow:inset 0 0 0 1px var(--ce);padding:8px 10px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}
.dock.wn{background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn);color:var(--fg)}
.dock .dh{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--f2)}.dock .dq{font-size:13px;font-weight:600;line-height:18px}
.ru{border-radius:8px;background:var(--el);padding:10px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}
.ru .rr{display:grid;grid-template-columns:64px 1fr;gap:8px}.ru .rr>b{font-weight:600}.ru .rr.nd>b{color:var(--wn)}
/* follow step line */
.stepl{flex:none;height:60px;margin-top:6px;border-radius:10px;background:var(--is);display:flex;align-items:center;gap:8px;padding:0 10px;box-shadow:inset 0 0 0 2px var(--ce)}
.stepl.me{box-shadow:inset 0 0 0 2px var(--ac)}
.stepl .st1{font-weight:600}.stepl .st2{font-size:12px;color:var(--f2)}
/* surfaces */
.gtb{height:36px;flex:none;display:flex;align-items:center;gap:6px;padding:0 8px;font-size:12px;white-space:nowrap;border-bottom:1px solid var(--bd)}
.whr{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:6px;background:var(--tb);white-space:nowrap;flex:none;font-size:12px}
.whr svg{color:var(--lk);flex:none}.whr.okw{background:var(--bok)}.whr.okw svg{color:var(--ok)}
.url{flex:1;min-width:0;height:24px;border-radius:6px;background:var(--el);display:flex;align-items:center;gap:6px;padding:0 8px;font-size:12px;color:var(--f2)}
.stage{position:relative;flex:1;min-height:0;overflow:hidden;background:var(--el);display:flex;align-items:flex-start;justify-content:center;gap:24px;padding:16px}
.stage.dk{background:#101114;padding:0}
.pill{position:absolute;display:flex;align-items:center;gap:6px;background:#191a1ce6;color:#fff;border-radius:6px;padding:4px 10px;font-size:12px;white-space:nowrap}
.pin{position:absolute;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:6px;background:var(--ac);color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px #fff;z-index:3}
.pin.done{background:var(--ok)}.pin.bad{background:var(--dg)}
.ed{flex:1;min-height:0;overflow:hidden;font:400 13px/22px "JetBrains Mono",ui-monospace,Menlo,monospace;padding:6px 0}
.ed .ln{display:flex;white-space:pre}.ed .no{width:44px;text-align:right;color:var(--f3);padding-right:12px;flex:none;user-select:none}
.ed .gu{width:4px;flex:none;margin-right:10px}.ed .ln.add .gu{background:var(--ok)}.ed .ln.mod .gu{background:var(--ac)}
.ed .ln.add{background:var(--add)}.ed .ln.del{background:var(--del)}.ed .ln.cur{background:var(--el)}
.ed .k{color:var(--syk)}.ed .st{color:var(--sys)}.ed .cm{color:var(--syc);font-style:italic}.ed .nu{color:var(--syn)}
.ed .crt{display:inline-block;width:2px;height:16px;background:var(--fg);vertical-align:-3px}
.ed .ag{display:inline-block;width:2px;height:16px;background:var(--f2);vertical-align:-3px;position:relative}
.ed .ag::after{content:attr(data-n);position:absolute;left:0;top:-15px;font:600 10px/14px Inter,system-ui;background:var(--f2);color:var(--is);padding:0 4px;border-radius:3px;white-space:nowrap}
.pane{flex:1;min-height:0;overflow:hidden;padding:16px 20px;display:flex;flex-direction:column;gap:14px}
.pane.two{flex-direction:row;gap:28px}
.sec{display:flex;flex-direction:column;gap:6px;min-width:0}
.tbl{width:100%;border-collapse:separate;border-spacing:0;font-size:12px;line-height:17px}
.tbl th,.tbl td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--bd);font-weight:400;vertical-align:top}
.tbl thead th{color:var(--f2);font-size:11px;font-weight:600}.tbl tbody tr:last-child>*{border-bottom:0}.tbl td.n,.tbl th.n{text-align:right;white-space:nowrap}
.tbl tr.selr>*{background:var(--sel)}
.rowb{display:flex;align-items:center;gap:8px;min-height:24px;padding:2px 8px;border-radius:4px;font-size:13px}
.rowb.on{background:var(--sel)}
.note{flex:none;display:flex;align-items:center;gap:8px;padding:6px 12px;font-size:12px;line-height:17px;background:var(--bwn);border-bottom:1px solid var(--bdwn)}
.note.info{background:var(--tb);border-bottom-color:var(--tbb)}.note.okn{background:var(--bok);border-bottom-color:var(--bdok)}.note.err{background:var(--bdg);border-bottom-color:var(--bddg)}
.bar{flex:none;display:flex;align-items:center;gap:16px;padding:10px 14px;border-top:1px solid var(--bd);min-height:84px}
.bar.stop{background:var(--bwn);border-top-color:var(--bdwn)}
.need{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--wn)}.bar.none .need{color:var(--f2)}
.bq{margin:2px 0 3px;font-size:15px;font-weight:600;line-height:20px}
.rec{font-size:12px;line-height:17px;color:var(--f2);max-width:640px;text-wrap:pretty}.rec b{color:var(--fg);font-weight:600}
.acts{display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex:none}.btns{display:flex;gap:8px}
.pop{position:absolute;background:var(--el);color:var(--fg);border-radius:8px;box-shadow:var(--sh),inset 0 0 0 1px var(--ce);padding:10px;display:flex;flex-direction:column;gap:8px;z-index:5;font-size:12px;line-height:17px}
.menu{position:absolute;background:var(--is);border-radius:8px;box-shadow:var(--sh),inset 0 0 0 1px var(--ce);padding:4px;display:flex;flex-direction:column;z-index:6;min-width:200px}
.mi{display:flex;align-items:center;gap:8px;height:24px;padding:0 8px;border-radius:4px;font-size:13px;white-space:nowrap}.mi.on{background:var(--sel)}.mi .kbd{margin-left:auto;box-shadow:none}
.mh2{font-size:11px;color:var(--f2);padding:4px 8px 2px}
.dlg{position:absolute;left:50%;top:84px;transform:translateX(-50%);background:var(--el);border-radius:10px;box-shadow:var(--shd);display:flex;flex-direction:column;z-index:8;overflow:hidden}
.dlg .dt{height:40px;display:flex;align-items:center;justify-content:center;font-weight:600;flex:none;position:relative}
.dlg .db{padding:4px 20px 12px;display:flex;flex-direction:column;gap:12px;min-height:0;overflow:hidden}
.dlg .df{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px 16px;flex:none;align-items:center}
.toast{position:absolute;right:68px;bottom:44px;width:320px;background:var(--is);border-radius:8px;box-shadow:var(--sh),inset 0 0 0 1px var(--ce);padding:10px 12px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px;z-index:7}
.term{flex:1;min-height:0;overflow:hidden;background:var(--is);font:400 12px/18px "JetBrains Mono",ui-monospace,Menlo,monospace;padding:10px 14px;white-space:pre;color:var(--fg)}
.term .pm{color:var(--f2)}.term .o{color:var(--ok)}.term .w2{color:var(--wn)}.term .e{color:var(--dg)}.term .h{font-weight:600}
.anno{position:absolute;font:600 11px/15px Inter,system-ui;background:var(--ac);color:#fff;border-radius:4px;padding:1px 6px;white-space:nowrap;z-index:3}
"""
CSS += r"""
/* extra parts */
.lp{flex:none;display:flex;flex-direction:column}
.tr{display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;margin:0 6px;border-radius:4px;font-size:13px;white-space:nowrap;min-width:0}
.tr.on{background:var(--sel)}.tr .st2{margin-left:auto;font-size:11px;color:var(--f2);padding-left:8px}
.tw{flex:none;margin-top:6px;border-radius:10px;background:var(--is);display:flex;flex-direction:column;overflow:hidden}
.hs{display:flex;flex-direction:column}
.hr{display:grid;grid-template-columns:48px 20px 1fr;gap:8px;padding:5px 0;font-size:12px;line-height:17px;align-items:start;position:relative}
.hr .tm{color:var(--f2);font-size:11px;line-height:17px;text-align:right}
.hr+.hr{border-top:1px solid var(--bd)}
.fr{display:flex;flex-direction:column;gap:4px;min-width:0}.fr>label,.fr>.lb2{font-size:12px;color:var(--f2)}
.fr .hint{font-size:11px;color:var(--f2);line-height:15px}
.op{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:18px}.op input{margin-top:3px}.op .hint{display:block;font-size:12px;color:var(--f2);line-height:17px}
.optc{flex:1;min-width:0;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:10px 12px;display:flex;flex-direction:column;gap:4px;font-size:12px;line-height:17px}
.optc.pick{box-shadow:inset 0 0 0 2px var(--ac)}
.emp{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;color:var(--f2);padding:24px}
.emp b{color:var(--fg);font-weight:600;font-size:13px}.emp p{max-width:420px;font-size:12px;line-height:17px}
.sk{height:10px;border-radius:5px;background:var(--bd)}
.mr{display:grid;grid-template-columns:110px 1fr 150px;gap:10px;align-items:center;font-size:12px;line-height:17px}
.mr .mv{text-align:right;white-space:nowrap}.mr .mn{grid-column:2 / 4;color:var(--f2);font-size:11px;line-height:15px;margin-top:-4px}
.set{display:flex;min-height:0;flex:1}
.set .nav{width:200px;flex:none;border-right:1px solid var(--bd);padding:8px 6px;display:flex;flex-direction:column;gap:1px;overflow:hidden}
.set .cnt{flex:1;min-width:0;padding:14px 20px;display:flex;flex-direction:column;gap:12px;overflow:hidden}
.lst{border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);display:flex;flex-direction:column;overflow:hidden}
.lst .li{display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:12px;line-height:17px;min-width:0}.lst .li+.li{border-top:1px solid var(--bd)}
.lst .li.on{background:var(--sel)}
.cmpv{display:grid;grid-template-columns:1fr 1fr;gap:12px;flex:1;min-height:0}
@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}
.spin{animation:spin 1.1s linear infinite}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
.app.small .sp{width:40px}.app.small .sb{width:32px;padding:7px 0}.app.small .sb span.lb{display:none}
.app.small .sg .ds,.app.small .sg .so,.app.small .xl,.app.small .sbz .xs{display:none}
.app.small .bw{gap:4px;padding:2px 6px 6px}.app.small .bc{padding:2px 4px 4px}.app.small .tb{gap:2px}
.app.small .bh>span:not(.wl){display:none}.app.small .rp{max-width:320px}.app.small .pls{margin-left:2px}.app.small .stepl .xl{display:none}
/* the bar standard: a capsule at the top, an item at the bottom (from the owner's "OpenIDEA top and bottom bars" canvas) */
.app{--cap:#ffffff80}.app.dark{--cap:#ffffff12}
.tb{gap:8px}
.cap{flex:none;height:28px;display:flex;align-items:center;border-radius:8px;background:var(--cap);min-width:0}
.cap .w{height:28px;padding:0 10px;gap:7px;border-radius:8px;font-size:13px;font-weight:500;min-width:0}
.cap .cn{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
.cap .pj{width:16px;height:16px;font-size:9px;letter-spacing:-.2px}.cap .pj i{right:-3px;bottom:-3px;width:6px;height:6px}
.cap .vd{flex:none;width:1px;height:14px;background:var(--ce)}
.cap .ca,.cap .slt{flex:none;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;color:var(--f2)}
.cap .ca:hover{background:var(--hv)}.cap .ca.off{opacity:.38}.cap .ca.go{color:var(--ok)}.cap .ca.halt{color:var(--dg)}
.cap .slot{flex:none;width:48px;height:28px;border-radius:8px;font:400 12px/28px "JetBrains Mono",ui-monospace,Menlo,monospace;color:var(--lk);text-align:center}
.cap.run{width:284px}.cap.run .w{flex:1 1 0}.cap.run .cn{flex:1}
.cap.ses{max-width:330px}.cap.ses .w.pcur{flex:0 1 auto;padding:0 10px}
.mk{flex:none;display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px}
.mk i{display:block;box-sizing:border-box;border-radius:50%}
.mk.rdy i{width:8px;height:8px;border:1.3px solid var(--f2)}
.mk.up i{width:7px;height:7px;background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 22%,transparent)}
.mk.gone i{width:10px;height:10px;border:1.3px dashed var(--f2)}
.mk.unr{position:relative}.mk.unr::after{content:"";position:absolute;top:-1px;right:-2px;width:6px;height:6px;border-radius:50%;background:var(--ac);box-shadow:0 0 0 1.5px var(--fr)}
.slt.done::after{display:none}
.sbz{height:32px;gap:2px;padding:0 8px}
.it{flex:none;display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 7px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap}
button.it:hover,a.it:hover{background:var(--hv);color:var(--fg)}
.it .n{color:var(--f3);font-variant-numeric:tabular-nums}.it b{font-weight:600}
.it.nw{background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn);color:var(--fg)}.it.nw b,.it.nw>svg{color:var(--wn)}
.it.nw.bad{background:var(--bdg);box-shadow:inset 0 0 0 1px var(--bddg)}.it.nw.bad b,.it.nw.bad>svg{color:var(--dg)}
.it.hot{color:var(--wn)}.it.num{font-variant-numeric:tabular-nums;min-width:38px;justify-content:center}
.crm{display:flex;align-items:center;gap:2px;min-width:0;overflow:hidden;font-size:12px;color:var(--f2)}
.crm .it{padding:0 5px;gap:5px}.crm .it:last-child{color:var(--fg)}.crm>svg{color:var(--f3);flex:none}
.tabs{container-type:inline-size}@container (max-width:660px){.sg .ds,.sg .so{display:none}}
.sbz .lm{flex:none;display:inline-flex;align-items:flex-end;gap:1.5px;width:14px;height:12px}
.sbz .lm i{display:block;flex:none;width:2px;height:12px;border-radius:1px;background:linear-gradient(to top,var(--c,var(--f2)) var(--p),var(--ce) var(--p))}
.discs{flex:none;display:inline-flex;align-items:center;width:44px;justify-content:center;font-size:11px;color:var(--f2);font-weight:600}
.discs .av{border-radius:50%;box-shadow:0 0 0 2px var(--is)}.discs .av+.av,.discs .gap+.av{margin-left:-4px}.discs .gap{margin:0 7px 0 1px;position:relative;z-index:2}
.discs .av.fr{z-index:1}.discs .av.bk{opacity:.55}.discs .av.live::after{display:none}
.discs .dotw{position:relative}.discs .dotw::after{content:"";position:absolute;top:-2px;right:-2px;width:7px;height:7px;border-radius:50%;background:var(--wn);box-shadow:0 0 0 1.5px var(--is);z-index:3}
.stepl .sn{flex:none;font-size:12px;color:var(--f2);font-variant-numeric:tabular-nums;white-space:nowrap;margin-right:6px}
.app.small .tb{height:32px;gap:4px}.app.small .cap,.app.small .cap .w,.app.small .cap .ca,.app.small .cap .slt,.app.small .cap .slot{height:24px;border-radius:6px}
.app.small .cap .w{font-size:12px;padding:0 7px}.app.small .cap .ca,.app.small .cap .slt{width:24px}.app.small .cap.run{width:150px}.app.small .cap.run .ca.x2,.app.small .cap .w>svg:last-child{display:none}
.app.small .cap.run{width:auto}.app.small .cap.run .w .cn,.app.small .cap.run .w>svg{display:none}.app.small .cap.run .w{flex:none;padding:0 5px}
.app.small .cap.ses{max-width:150px}.app.small .tab[href="DesignBook.dc.html"],.app.small .tab[href="PlanTalk.dc.html"]{font-size:0;gap:0}
.swt{display:block;width:40px;height:28px;border-radius:6px;box-shadow:inset 0 0 0 1px #0000001f}
.swt.c1{background:#1f4e55}.swt.c2{background:#f3f1ec}.swt.c3{background:#fdecec}.swt.c4{background:#8d2323}.swt.c5{background:#1c1c1c}.swt.c6{background:#fff}.swt.c7{background:#2f7f86}.swt.c8{background:#e6f0f1}.swt.c9{background:#666}
.ph .im{background:linear-gradient(160deg,#d9d2c2,#a9b9b4);border-radius:8px;flex:none;color:#3c4a48;font-size:11px;display:flex;align-items:flex-end;padding:6px 8px}.ph .pay.alt{background:#2f7f86}.ph .lg{font-weight:600;color:#1f4e55}
.ph .bk{display:grid;grid-template-columns:48px 1fr auto 64px;gap:10px;align-items:center;height:34px;border-top:1px solid #ececec}.ph .bk:first-child{border-top:0}.ph .bk b{font-variant-numeric:tabular-nums}.ph .bk.nx{background:#e6f0f1;margin:0 -8px;padding:0 8px;border-radius:6px;border-top-color:transparent}
.ph .tg2{display:grid;grid-template-columns:58px repeat(10,1fr);grid-auto-rows:34px;align-items:center;position:relative}.ph .tg2 .ho{grid-column:span 2;font-size:11px;color:#666}.ph .tg2 .bl{height:26px;border-radius:5px;background:#e6f0f1;color:#1f4e55;font-size:11px;font-weight:600;padding:0 7px;display:flex;align-items:center;white-space:nowrap;overflow:hidden}.ph .tg2 .bl.nw{background:#1f4e55;color:#fff}.ph .tg2 .fr{height:26px;border-radius:5px;border:1px dashed #cfcfcf}
.pb.opn{background:var(--hv);color:var(--fg)}.pb.opn .av{opacity:1}
.pop.rm{top:35px;width:290px;gap:1px;padding:8px;background:var(--is);z-index:9}.rm .ph2{padding:0 6px 2px}.rm .rmh{border-top:1px solid var(--bd);margin-top:5px;padding-top:7px}
.rmi{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:6px;text-align:left;font-size:12px;line-height:16px;width:100%}.rmi:hover{background:var(--hv)}.rmi.cur{background:var(--sel)}.rmi .m{font-size:11px}
.rm .pa{margin-top:5px;padding-top:5px}.rm .pa button{margin:0}
.dc{flex:none;border-radius:10px;box-shadow:inset 0 0 0 1px var(--bdok);background:var(--is);overflow:hidden;font-size:12px;line-height:17px}
.dch{display:flex;align-items:center;gap:7px;padding:9px 12px;background:var(--bok)}.dch .b{font-size:13px}.dck{width:20px;height:20px;border-radius:50%;background:var(--ok);color:var(--is);display:inline-flex;align-items:center;justify-content:center;flex:none}
.dcr{display:flex;padding:10px 12px 8px}.dcs{flex:1;display:flex;flex-direction:column;color:var(--f2);font-size:11px;line-height:15px}.dcs+.dcs{border-left:1px solid var(--bd);padding-left:12px}.dcs b{font-size:15px;line-height:21px;font-weight:600;color:var(--fg);font-variant-numeric:tabular-nums}
.dcb{display:flex;gap:2px;height:6px;margin:0 12px}.dcb i{border-radius:2px}.dcl{display:flex;gap:12px;padding:5px 12px 0;font-size:11px;line-height:15px;color:var(--f2)}.dcl span{display:inline-flex;align-items:center;gap:5px}.dcl i{width:7px;height:7px;border-radius:2px}
.dcf{display:flex;gap:4px;padding:8px 8px}
.pm{display:grid;grid-template-columns:14px 64px minmax(0,1fr) auto;gap:7px 8px;align-items:center;font-size:12px;line-height:17px}
.pm .trk{height:4px;border-radius:2px;background:linear-gradient(to right,var(--c,var(--f2)) var(--p),var(--ce) var(--p))}
.pm .v{color:var(--f2);font-variant-numeric:tabular-nums;white-space:nowrap}.pm .hot{color:var(--wn)}
.pop .ph2{font-size:11px;color:var(--f2)}.pop .pr{display:flex;align-items:center;gap:8px;min-height:22px}.pop .pr .v{margin-left:auto;color:var(--f2);white-space:nowrap}
.pop .pa{display:flex;flex-direction:column;border-top:1px solid var(--ce);padding-top:6px;gap:1px}.pop .pa button,.pop .pa a{text-align:left;height:24px;padding:0 6px;margin:0 -6px;border-radius:5px;color:var(--fg)}
.pop .pa button:hover,.pop .pa a:hover{background:var(--hv)}.app.small .sbz{height:24px}.app.small .it{height:20px;border-radius:4px;font-size:11px}.app.small .crm .it:not(:last-child),.app.small .crm>svg,.app.small .it.xs{display:none}
"""

# ---------------------------------------------------------------- the sample projects (LANTERN is this round's)
LANTERN = dict(name="Lantern Tide", ini="LT", color="#33637f", wash="#33637f38", surface=("pad", "Game"), run=("Game", None), slug="lantern-tide",
               host=None, game=True, needs="ArtTask.dc.html",
               factory="Factory running · 4 making · 1 testing · 1 needs you",
               res="CPU 6 of 12 · Memory 14 of 24 GB · Disk 96 of 378 GB · $38 of $120")
TFT = dict(name="Table for Two", ini="TT", color="#2c6e78", wash="#2c6e7838", surface=("globe", "Browser"), run=("Web app", ":5173"), slug="table-for-two",
           stage=(4, "Build", 9), host="atlas")
COIN = dict(name="Coin Run", ini="CR", color="#8a5f1c", wash="#a8792c38", surface=("pad", "Game"), run=("Game", None), slug="coin-run",
            stage=(2, "Prototype", 9), host=None)

PEOPLE = {
    "L": ("Lead", "L"), "B1": ("Builder 1", "B1"), "B2": ("Builder 2", "B2"), "B3": ("Builder 3", "B3"),
    "T1": ("Tester 1", "T1"), "T2": ("Tester 2", "T2"), "D": ("Designer", "D"), "D2": ("Designer 2", "D2"), "A": ("Architect", "A"),
    "GD": ("Game designer", "GD"), "LV": ("Level designer", "LV"), "AR": ("3D artist", "AR"), "SO": ("Sound designer", "SO"),
    "AN": ("Animator", "AN"), "WR": ("Writer", "WR"), "CO": ("Composer", "CO"), "RE": ("Release engineer", "RE"),
    "R": ("Reviewer", "R"), "You": ("You", "You"), "F": ("Factory", ""),
}


SPECIALISTS = ("D", "D2", "A", "R", "GD", "LV", "AR", "SO", "AN", "WR", "CO", "RE")


def esc(t):
    return _html.escape(t, quote=True)


def av(k, small=False, live=False):
    name, ini = PEOPLE[k]
    # the role is the colour: Lead blue, Testers green, specialists outlined, Builders plain
    role = " rl" if k == "L" else " rt" if k.startswith("T") else " rs" if k in SPECIALISTS else ""
    c = "av" + role + (" s" if small else "") + (" you" if k == "You" else "") + (" sys" if k == "F" else "") + (" live" if live else "")
    inner = ic("bolt", 11) if k == "F" else (ini if k != "You" else "Y")
    return f'<span class="{c}" role="img" aria-label="{name}" title="{name}">{inner}</span>'


def avs(keys):
    return '<span class="avs">' + "".join(av(k, True) for k in keys) + "</span>"


def at(name):
    """A mention. name as written in the message: Builder-1, Tester, Lead."""
    return f'<span class="at">@{name}</span>'


def ib(icon, label, on=False, size=28, extra="", href=None):
    """An icon button. Its label is also its tooltip. href makes it a link that looks the same."""
    c = "ib" + (" s24" if size == 24 else "") + (" on" if on else "")
    p = ' aria-pressed="true"' if on else ""
    if href:
        return f'<a class="{c}" href="{href}" aria-label="{label}" title="{label}"{extra}>{ic(icon, 14 if size == 24 else 16)}</a>'
    return f'<button class="{c}" aria-label="{label}" title="{label}"{p}{extra}>{ic(icon, 14 if size == 24 else 16)}</button>'


def btn(text, kind="sc", href=None, icon=None, key=None, small=False, disabled=False):
    """kind: p (primary) | sc (secondary) | gh (ghost). key shows a shortcut hint such as the return key."""
    c = f"btn {kind}" + (" sm" if small else "")
    i = ic(icon, 14) if icon else ""
    k = f"<kbd>{key}</kbd>" if key else ""
    if href:
        return f'<a class="{c}" href="{href}">{i}{text}{k}</a>'
    return f'<button class="{c}"{" disabled" if disabled else ""}>{i}{text}{k}</button>'


def chip(text, icon=None, href=None, framed=False):
    i = ic(icon, 14) if icon else ""
    c = "chip " + ("f" if framed else "c")
    return f'<a class="{c}" href="{href}">{i}{text}</a>' if href else f'<span class="{c}">{i}{text}</span>'


def tag(text, kind=""):
    """kind: '' neutral filled | q quiet outline | a accent | w warning | g good | r bad."""
    return f'<span class="kt {"k" + kind if kind else ""}">{text}</span>'


def size(s):
    """Small, Medium or Large. Colour plus the word."""
    k = {"Small": 1, "Medium": 2, "Large": 3}[s]
    return f'<span class="sz sz{k}" title="Size: {s}">{s}</span>'


def prio(p):
    """High, Normal or Low. An arrow plus the word, no colour: priority is not size."""
    i = {"High": "hi", "Normal": "mid", "Low": "lo"}[p]
    return f'<span class="pr {"hi" if p == "High" else ""}" title="Priority: {p}">{ic(i, 12)}{p}</span>'


def pips(marks, label=""):
    """marks: a string of p (passed) f (failed) r (running) - (not run)."""
    cls = {"p": "p", "f": "f", "r": "r", "-": ""}
    n = sum(1 for m in marks if m == "p")
    aria = label or f"{n} of {len(marks)} checks passed"
    return (f'<span class="pp" role="img" aria-label="{aria}">' + "".join(f'<i class="{cls[m]}"></i>' for m in marks)
            + (f"<span>{label}</span>" if label else "") + "</span>")


def meter(pct, kind=""):
    return f'<div class="mt" role="img" aria-label="{pct} percent"><i class="{kind}" style="width:{pct}%"></i></div>'


def seg(items, on=0, label=""):
    """A segmented control. items: list of text (or (text, href))."""
    out = []
    for i, it in enumerate(items):
        text, href = (it, None) if isinstance(it, str) else it
        if i == on:
            out.append(f'<button class="on" aria-pressed="true">{text}</button>')
        elif href:
            out.append(f'<a href="{href}">{text}</a>')
        else:
            out.append(f'<button aria-pressed="false">{text}</button>')
    return f'<span class="tg" role="group" aria-label="{label}">{"".join(out)}</span>'


def kbd(k):
    return f'<span class="kbd">{k}</span>'


def hd(t):
    return f'<h3 class="hd">{t}</h3>'


def kv(pairs):
    return '<dl class="kv">' + "".join(f"<dt>{a}</dt><dd>{b}</dd>" for a, b in pairs) + "</dl>"


def table(head, rows, right=(), sel=None):
    th = "".join(f'<th class="{"n" if i in right else ""}">{h}</th>' for i, h in enumerate(head))
    tr = ""
    for ri, r in enumerate(rows):
        tr += f'<tr class="{"selr" if ri == sel else ""}">' + "".join(f'<td class="{"n" if i in right else ""}">{c}</td>' for i, c in enumerate(r)) + "</tr>"
    return f'<table class="tbl"><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table>'


def note(text, kind="", actions=""):
    """A banner under the tab row. kind: '' warning | info | okn | err."""
    i = {"": "warn", "info": "info", "okn": "check", "err": "warn"}[kind]
    return f'<div class="note {kind}" role="status">{ic(i, 14)}<span class="grow">{text}</span>{actions}</div>'


def card(title, body, kind="", icon=None, foot=""):
    """A bordered record inside a conversation or a pane. kind: '' | wn | okc | dgc | el."""
    i = ic(icon, 14) if icon else ""
    f = f'<div class="row g6 wrap">{foot}</div>' if foot else ""
    t = f'<div class="ct1">{i}<span class="grow">{title}</span></div>' if title else ""
    return f'<div class="card {kind}">{t}{body}{f}</div>'


# ---------------------------------------------------------------- extra access
_AX = {"asked": ("asked", "w", "Waiting for the Lead", "clock"), "open": ("open", "g", "Open now", "shield"),
       "ended": ("", "q", "Ended", "lock"), "declined": ("no", "r", "Declined", "x"), "revoked": ("no", "r", "Revoked", "undo")}


def access_tag(state):
    """The state of a request for extra access, as one coloured word."""
    return tag({"asked": "Asked", "open": "Open", "ended": "Ended", "declined": "Declined", "revoked": "Revoked"}[state], _AX[state][1])


def access(state, who, what, steps, note="", foot="", verb="Edit", compact=False):
    """Extra access a worker asked the Lead for. One record for its whole life, under the message that asked.
    state: asked | open | ended | declined | revoked. what: the scope, ready-made (a mono path; <s> for a wider scope that was asked).
    steps: (word, kind, time, text) rows, oldest first. kind: wn | ok | dg | '' (neutral) | q (has not happened yet).
    The header takes the colour of the state; every step keeps the colour of what happened.
    compact: an older record whose reasons are told elsewhere: the steps on one line, word and time only."""
    cls, kind, word, _ = _AX[state]
    line = '<span class="ln"></span>'.join(f'<span class="axd {k}"></span><span class="axw {k}">{w}</span><span class="axtm">{t}</span>' for w, k, t, _x in steps)
    rows = "".join(f'<div class="axr"><span class="axd {k}"></span><span class="axw {k}">{w}</span><span class="axtm">{t}</span><span class="axx">{x}</span></div>'
                   for w, k, t, x in steps)
    n = f'<div class="axn">{note}</div>' if note else ""
    f = f'<div class="axf">{foot}</div>' if foot else ""
    return (f'<section class="ax {cls}" aria-label="Extra access: {word}"><div class="axh">{ic("shield", 14)}<b>Extra access</b><span class="who">{who}</span>'
            f'<span class="grow"></span>{tag(word, kind)}</div>'
            f'<div class="axs">{ic("lock" if state in ("ended", "declined", "revoked") else "code", 12)}<span>{verb}</span>{what}</div>{n}'
            + (f'<div class="axc">{line}</div>' if compact else f'<div class="axt">{rows}</div>') + f"{f}</section>")


def access_line(state, word, text=""):
    """One line under a later message that changed the access: granted, ended, revoked."""
    cls, _, _, icon = _AX[state]
    return f'<div class="axl {cls}">{ic(icon, 12)}<b>{word}</b><span>{text}</span></div>'


# ---------------------------------------------------------------- board
def kcard(n, title, line="", *, who=(), checks=None, since="", sz="", pr="", cost="", tags="", cls="", href=None,
          extra="", live=None):
    """One card. n '#42'. who: people keys. checks: (marks, label). cls: '' | you | sel | blk.
    cost is shown only on cards that are built and tested. tags: ready-made tag() markup for the top line (Next, Sent back).
    Top line: number, size, tags, priority (only High or Low is shown; Normal is the quiet default)."""
    top = f'<div class="kh"><span class="kn">{n}</span>{size(sz) if sz else ""}{tags}<span class="grow"></span>{prio(pr) if pr in ("High", "Low") else ""}</div>'
    head = f'<b class="ktl">{title}</b>'
    ln = f'<span class="kl">{line}</span>' if line else ""
    ck = pips(*checks) if checks else ""
    people = "".join(av(k, True, live=(k == live)) for k in who)
    bits = [people]
    if since:
        bits.append(f"<span>{since}</span>")
    bits.append('<span class="grow"></span>')
    if cost:
        bits.append(f'<span class="kcost" title="What it cost to build and test">{cost}</span>')
    foot = f'<div class="kf">{"".join(bits)}</div>' if (people or since or cost) else ""
    inner = top + head + ln + ck + extra + foot
    # the left edge says where a card needs attention: a failed check is red, a card that was sent back is amber
    edge = ""
    if not cls:
        edge = "fail" if (checks and "f" in checks[0]) else ("back" if "Sent back" in tags else "")
    c = f"kc {cls} {edge}".strip()
    return f'<a class="{c}" href="{href}">{inner}</a>' if href else f'<div class="{c}">{inner}</div>'


def kcol(name, note_="", cards=(), slots=None, foot=""):
    """slots: (used, total) draws the places of a limited column."""
    s = ""
    if slots:
        u, t = slots
        s = (f'<span class="wl" role="img" aria-label="{u} of {t} places used">'
             + "".join(f'<i class="{"f" if i < u else ""}"></i>' for i in range(t)) + "</span>")
    return (f'<section class="bc" aria-label="{name}"><div class="bh"><h2>{name}</h2><span>{note_}</span>{s}</div>'
            + "".join(cards) + foot + "</section>")


def ghost(text):
    return f'<div class="gs">{text}</div>'


def flow(text, right=""):
    """The one summary line above the columns."""
    return f'<div class="fl"><span class="dot g"></span><span class="el">{text}</span><span class="grow"></span>{right}</div>'


def board(cols):
    return f'<div class="bw">{"".join(cols)}</div>'


# ---------------------------------------------------------------- conversation
_DL = {
    "queued": ("clock", "q", "Queued"), "picked": ("spin", "dgo", "Picked up"), "answered": ("check", "dok", "Answered"),
    "blocked": ("warn", "x", "Blocked"), "moved": ("hand", "", "Passed on"), "seen": ("eye", "", "For information"),
    "failed": ("warn", "x", "Not delivered"),
}


def delivery(to, state, detail=""):
    """What happened to a request, shown under the message that made it.
    state: queued | picked | answered | blocked | moved | seen | failed. to: a person key."""
    icon, c, word = _DL[state]
    name = PEOPLE[to][0] if to in PEOPLE else to
    d = f" · {detail}" if detail else ""
    return f'<div class="dl {c}">{ic("arrow", 12)}{av(to, True) if to in PEOPLE else ""}<span>{name}</span>{ic(icon, 12)}<b>{word}</b><span>{d.lstrip(" ·")}</span></div>'


def attach(kind, label, meta="", href=None):
    """Proof or a file on a message. kind: clip | shot | diff | doc | run | design."""
    i = {"clip": "film", "shot": "camera", "diff": "diff", "doc": "doc", "run": "check", "design": "target"}[kind]
    inner = f'<span class="th">{ic(i, 14)}</span><span class="col"><b class="b" style="font-weight:400;color:var(--fg)">{label}</b><span>{meta}</span></span>'
    return f'<a class="att" href="{href}">{inner}</a>' if href else f'<button class="att">{inner}</button>'


def msg(who, time, text, *, below="", you=False, live=False):
    """One message in a shared conversation. who: a people key. below: delivery(), attach(), card() markup."""
    name = PEOPLE[who][0]
    c = "msg" + (" you" if who == "You" else "")
    return (f'<div class="{c}">{av(who, live=live)}<div class="mb"><div class="mh"><b>{name}</b><span>{time}</span></div>'
            f'<p>{text}</p>{below}</div></div>')


def activity(text, link="Show Trail"):
    """Folded tool activity between messages: 'Worked 12 min · Edited 3 files · Ran 5 commands'."""
    return f'<div class="act">{ic("right", 12)}<span>{text}</span><button>{link}</button></div>'


def event(text):
    """A line the factory itself adds: a move between columns, a candidate, a version."""
    return f'<div class="ev"><span>{text}</span></div>'


def checks(rows):
    """rows: (state, text, result). state: p passed | f failed | r running | - not run | u not checked."""
    out = ""
    for st, text, res in rows:
        i = {"p": ic("check", 14, "color:var(--ok)"), "f": ic("x", 14, "color:var(--dg)"), "r": ic("spin", 14, "color:var(--ac)"),
             "-": ic("mid", 14, "color:var(--f3)"), "u": ic("off", 14, "color:var(--wn)")}[st]
        out += f'<div class="ck">{i}<span>{text}</span><span class="r">{res}</span></div>'
    return out


def composer(to, placeholder, draft="", focus=False, tools=""):
    """The message box. to: who receives it, as markup ('<b>Everyone on #42</b>'). draft: text already typed."""
    tx = f'<div class="tx d">{draft}<span class="cr"></span></div>' if draft else f'<div class="tx">{placeholder}</div>'
    return (f'<div class="cmp {"foc" if focus or draft else ""}" role="group" aria-label="Message">'
            f'<div class="to">To<button class="toc" aria-label="Who receives this message">{to}{ic("chev", 12)}</button></div>{tx}'
            f'<div class="row g4">{ib("at", "Mention a teammate", size=24)}{ib("plus", "Add a file or a picture", size=24)}{tools}'
            f'<span class="grow"></span><span class="hint">{kbd("↵")} to send</span><span class="snd">{ib("send", "Send", size=24)}</span></div></div>')


def dock(count, question, body, buttons, kind=""):
    """A request that only the owner can answer. Sits just above the message box, one at a time."""
    return (f'<section class="dock {kind}" aria-label="Needs you"><div class="dh"><span class="dot w"></span><b class="b" style="color:var(--wn)">Needs you</b>'
            f'<span>{count}</span></div><p class="dq">{question}</p>{body}<div class="row g6 wrap">{buttons}</div></section>')


def role_menu(role, here, others, foot, left=70):
    """The list under a role in the people row. here / others: (key, line, right) rows."""
    def r(k, line, right_, cur=False):
        return (f'<button class="rmi {"cur" if cur else ""}" role="menuitem">{av(k, True, live=not cur)}<span class="col grow"><b class="b">{PEOPLE[k][0]}</b>'
                f'<span class="m el">{line}</span></span><span class="m nw">{right_}</span></button>')
    return (f'<div class="pop rm" role="menu" aria-label="{role}" style="left:{left}px"><span class="ph2">On this task</span>' + "".join(r(*x, cur=True) for x in here)
            + '<span class="ph2 rmh">On other tasks</span>' + "".join(r(*x) for x in others) + f'<div class="pa">{foot}</div></div>')


def done_card(version, when, stats, segs=(), foot=""):
    """How a finished task closes its conversation. stats: (figure, label). segs: (minutes, label, colour)."""
    st = "".join(f'<span class="dcs"><b>{a}</b><span>{b}</span></span>' for a, b in stats)
    bar = ""
    if segs:
        bar = ('<div class="dcb" aria-hidden="true">' + "".join(f'<i style="flex:{m} 1 0;background:{c}"></i>' for m, _, c in segs) + "</div>"
               '<div class="dcl">' + "".join(f'<span><i style="background:{c}"></i>{t}</span>' for t, c in dict((l, c) for _, l, c in segs if l).items()) + "</div>")
    return (f'<section class="dc" aria-label="Done, Version {version}"><div class="dch"><span class="dck">{ic("check", 14)}</span><b class="b">Done</b>'
            f'<span class="m">{when}</span><span class="grow"></span>{tag(f"Version {version}", "g")}</div><div class="dcr">{st}</div>{bar}<div class="dcf">{foot}</div></section>')


def people_bar(items, on="all", menu=""):
    """Who is on the task. items: (key, state_word) pairs. on: 'all' or a people key (that person is being followed)."""
    n = len(items)
    out = [f'<button class="pb all {"on" if on == "all" else ""}" aria-pressed="{"true" if on == "all" else "false"}" title="Show everyone\'s messages">'
           f'{ic("users", 14)}All</button><span class="pdv" aria-hidden="true"></span>']
    for k, state in items:
        o = k == on
        many = k[0] in "BT"  # Builders and Testers come in numbers: the arrow lists the others and their tasks
        opened = bool(menu) and k[0] == "B"
        pop = ' aria-haspopup="menu"' if many else ""
        wk = state in ("working", "playing")
        away = not wk and state != "idle"
        name = PEOPLE[k][0] if (n <= 3 or wk or o) else ""
        word = ""  # the blue dot says working, the dimmed name says away; the word is in the tooltip (owner, 22 December)
        cls = "pb" + (" opn" if opened else "") + (" on" if o else "") + (" wk" if wk else "") + (" aw" if away else "")
        out.append(f'<button class="{cls}" aria-pressed="{"true" if o else "false"}" title="{PEOPLE[k][0]}: {state}"{pop}>'
                   f'{av(k, True, live=wk)}{f"<span class=nm>{name}</span>" if name else ""}{word}{ic("chev", 10, "color:var(--f2)") if many else ""}</button>')
    return f'<div class="ppl" role="toolbar" aria-label="People on this task">{"".join(out)}{menu}</div>'


def panel(title, body, *, facts="", people="", foot="", tools="", width=400, end=True, label=None):
    """The right tool window. foot: dock() + composer()."""
    f = f'<div class="facts">{facts}</div>' if facts else ""
    return (f'<aside class="isl rp" style="width:{width}px" aria-label="{label or re.sub("<[^>]+>", "", title)}"><div class="ch"><h2 class="grow el">{title}</h2>{tools}</div>'
            f'{f}{people}<div class="cb {"end" if end else ""}">{body}</div>{foot}</aside>')


def briefing(rows, when="Updated 10:20", earlier=True):
    """The Lead's rolling update. rows: (label, text) pairs with label Now | Since | Next | Watch | Needs you."""
    r = "".join(f'<div class="rr {"nd" if lab == "Needs you" else ""}"><b>{lab}</b><span>{txt}</span></div>' for lab, txt in rows)
    e = '<button class="lk">Earlier</button>' if earlier else ""
    return (f'<section class="ru" aria-label="Rolling update"><div class="row"><span class="b">Update</span><span class="m t">{when}</span>'
            f'<span class="grow"></span>{e}</div>{r}</section>')


def stepline(who, n, total, title, reason, state="reading", extra=""):
    """The existing Follow control: an island under the work area."""
    main = {"reading": btn("Hold", "sc", small=True), "live": btn("Hold", "sc", small=True), "away": btn("Go Back", "p", small=True),
            "yours": btn("Give It Back", "p", small=True), "done": btn("Review Changes", "p", small=True)}[state]
    prog = {"reading": "1 step ahead", "live": "Working on this step", "away": "Your place is kept", "yours": "", "done": "Finished"}[state]
    # who leads sits at the left end of the line: the one in front leads, a gap counts the steps between you
    name = PEOPLE[who][0]
    a, y = av(who), av("You")
    front = lambda x: x.replace('class="av', 'class="av fr', 1)
    back = lambda x: x.replace('class="av', 'class="av bk', 1)
    discs = {"live": front(a) + back(y), "reading": front(a) + '<span class="gap">+1</span>' + back(y), "away": front(a) + '<span class="gap">+1</span>' + back(y),
             "yours": back(a).replace('class="av', 'class="av dotw', 1) + front(y), "done": back(a) + back(y)}[state]
    who_ = {"live": f"{name} leads, and you are with it", "reading": f"{name} is one step ahead of you", "away": f"{name} leads. Your place is kept",
            "yours": f"You have the lead. {name} waits for you", "done": "Finished. Nobody leads"}[state]
    return (f'<div class="stepl {"me" if state == "yours" else ""}" role="toolbar" aria-label="Following {name}">'
            f'<span class="discs" role="img" aria-label="{who_}" title="{who_}">{discs}</span><span class="sn">{n} of {total}</span>'
            f'<div class="col grow"><span class="st1 el">{title}</span><span class="st2 el">{reason}</span></div>'
            f'<span class="s m nw xl">{prog}</span>{extra}{main}{ib("chev", "Steps, and how they turn")}</div>')


# ---------------------------------------------------------------- surfaces
def editor(lines):
    """lines: (number, code_html, mark). mark: '' | add | mod | del | cur. code_html may use spans k st cm nu,
    <span class="crt"></span> for the user's caret and <span class="ag" data-n="Builder 1"></span> for an agent's."""
    out = ""
    for no, code, mark in lines:
        out += f'<div class="ln {mark}"><span class="no">{no}</span><span class="gu"></span><span>{code}</span></div>'
    return f'<div class="ed" role="group" aria-label="Editor">{out}</div>'


def where(text, full="", kind="info"):
    """Where a click took you, as a short label at the end of the address bar row instead of a banner under it.
    text: a few words. full: the whole sentence, kept as the tooltip and for screen readers. kind: info | ok."""
    return (f'<span class="whr {"okw" if kind == "ok" else ""}" role="status" title="{_html.escape(full or text, quote=True)}">'
            f'{ic("check" if kind == "ok" else "info", 14)}<span>{text}</span></span>')


def browser_bar(url, viewport="375 × 812", chips="", busy=False, tail=""):
    """tail: where() and Back, at the right end of the same row. A screen with an address bar has no banner under it."""
    sp = ic("spin", 14, "color:var(--f2)") if busy else ""
    return (f'<div class="gtb" role="toolbar" aria-label="Browser">{ib("back", "Back", size=24)}{ib("restart", "Reload", size=24)}'
            f'<div class="url">{ic("lock", 12)}<span class="el">{url}</span></div>{sp}'
            f'<button class="chip c">{ic("phone", 14)}{viewport}{ic("chev", 12)}</button>{chips}{tail}</div>')


def game_bar(state, chips="", mode="running", tail=""):
    a = ib("play", "Run the game", size=24) if mode == "stopped" else ib("restart", "Restart the game", size=24) + ib("stop", "Stop the game", size=24)
    return f'<div class="gtb" role="toolbar" aria-label="Game">{a}<span class="b" role="status">{state}</span><span class="grow"></span>{chips}{tail}</div>'


def stage(inner, dark=False):
    return f'<div class="stage {"dk" if dark else ""}">{inner}</div>'


_CK = """
.ph{width:300px;flex:none;background:#fff;color:#1c1c1c;border-radius:14px;box-shadow:0 0 0 1px #0000001f,0 4px 14px #0000001a;font:400 12px/1.4 Inter,system-ui,sans-serif;position:relative;overflow:hidden;display:flex;flex-direction:column}
.ph *{box-sizing:border-box}.ph .hh{height:38px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid #ececec;font-weight:600;color:#1f4e55}
.ph .bb{padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.ph .h1{font-size:15px;font-weight:600}.ph .h1.big{font-size:19px;line-height:24px}.ph .mu{color:#666}
.ph .bx{border:1px solid #e3e3e3;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:4px}
.ph .rw{display:flex;justify-content:space-between;gap:8px}.ph .tt{font-weight:600;border-top:1px solid #ececec;padding-top:4px;margin-top:2px}
.ph .in{height:30px;border:1px solid #cfcfcf;border-radius:6px;display:flex;align-items:center;padding:0 8px;color:#666}
.ph .pay{height:36px;border-radius:8px;background:#1f4e55;color:#fff;font-weight:600;display:flex;align-items:center;justify-content:center}
.ph .ft{background:#f3f1ec;border-top:1px solid #e3ded2;padding:8px 12px;display:flex;justify-content:space-between;align-items:center;color:#555;font-size:11px}
.ph .ft.over{position:absolute;left:0;right:0;bottom:0;height:54px;box-shadow:0 -6px 14px #0000001f}
.ph .er{background:#fdecec;border:1px solid #f1b9b9;color:#8d2323;border-radius:6px;padding:6px 8px}
.ph .kb{height:120px;background:#d5d8de;display:grid;grid-template-columns:repeat(10,1fr);gap:3px;padding:6px;align-content:start}.ph .kb i{height:22px;border-radius:4px;background:#fff}
.wd{flex:1;min-width:0;align-self:stretch;background:#fff;color:#1c1c1c;border-radius:8px;box-shadow:0 0 0 1px #0000001f;font:400 12px/1.4 Inter,system-ui,sans-serif;overflow:hidden;display:flex;flex-direction:column}
.gv{position:relative;width:100%;height:100%;background:linear-gradient(#8fd0f0,#cfeefa 70%);overflow:hidden;font:600 13px/1.2 "JetBrains Mono",ui-monospace,monospace;color:#fff}
.gv .gr{position:absolute;left:0;right:0;bottom:0;height:22%;background:repeating-linear-gradient(90deg,#5b8c3a 0 36px,#55843a 36px 72px);border-top:6px solid #7fbf4d}
.gv .pf{position:absolute;height:14px;background:#7a5230;border-top:5px solid #7fbf4d;border-radius:2px}
.gv .co{position:absolute;width:16px;height:16px;border-radius:50%;background:#f6c945;box-shadow:inset 0 0 0 3px #d9a514}
.gv .pl2{position:absolute;width:22px;height:28px;background:#d6453d;border-radius:4px;box-shadow:inset 0 -8px 0 #a6322c}
.gv .hud{position:absolute;left:14px;top:12px;background:#0009;border-radius:6px;padding:5px 10px}
.gv .hud2{position:absolute;right:14px;top:12px;background:#0009;border-radius:6px;padding:5px 10px}
"""
CSS += _CK


def checkout(variant="B", width=300):
    """The sample web app's checkout page at phone width. The one page every Table for Two screen shows.
    variant: A (the footer covers Pay: the failure) | B (fixed) | annot (the Designer's marked-up layout)
             | declined (card declined, booking kept) | keyboard (A with the keyboard open)."""
    summary = ('<div class="bx"><div class="rw"><span>Sat 9 Jan, 19:30</span><span>2 guests</span></div>'
               '<div class="rw mu"><span>Window table</span><span>Table 7</span></div>'
               '<div class="rw"><span>Deposit</span><span>$20.00</span></div><div class="rw tt"><span>To pay now</span><span>$20.00</span></div></div>')
    cardf = '<div class="in">Card number</div><div style="display:flex;gap:8px"><div class="in" style="flex:1">MM / YY</div><div class="in" style="flex:1">CVC</div></div>'
    pay = '<div class="pay">Pay $20.00</div>'
    foot = '<span>Questions? Call 555 0142</span><span>Terms</span>'
    head = '<div class="hh"><span>Table for Two</span><span style="font-weight:400;color:#666">Step 3 of 3</span></div>'
    err = '<div class="er"><b>Your card was declined.</b> Your table is held for 10 minutes. Try another card.</div>' if variant == "declined" else ""
    if variant in ("A", "keyboard"):
        kbd_ = '<div class="kb">' + "<i></i>" * 30 + "</div>" if variant == "keyboard" else ""
        body = (f'<div class="bb" style="padding-bottom:20px"><span class="h1">Confirm and pay</span>{summary}{cardf}{pay}</div>'
                f'{kbd_}<div class="ft over" style="{"bottom:120px" if variant == "keyboard" else ""}">{foot}</div>')
        h = 344 if variant == "A" else 430
        mark = f'<span class="pin bad" style="left:{width - 26}px;top:{h - (54 if variant == "A" else 174)}px" aria-label="Failed here">!</span>'
        return f'<div class="ph" style="width:{width}px;height:{h}px" role="img" aria-label="Checkout at 375 px, candidate A: the footer covers the Pay button">{head}{body}{mark}</div>'
    if variant == "annot":
        body = (f'<div class="bb"><span class="h1">Confirm and pay</span>{summary}{cardf}{pay}</div><div class="ft">{foot}</div>'
                f'<span class="anno" style="left:{width - 150}px;top:226px">Pay sits under the summary</span>'
                f'<span class="anno" style="left:{width - 138}px;top:356px">Footer scrolls, never fixed</span>')
        return f'<div class="ph" style="width:{width}px" role="img" aria-label="The Designer\'s marked-up narrow layout">{head}{body}</div>'
    body = f'<div class="bb"><span class="h1">Confirm and pay</span>{summary}{err}{cardf}{pay}</div><div class="ft">{foot}</div>'
    return f'<div class="ph" style="width:{width}px" role="img" aria-label="Checkout at 375 px, candidate B: Pay is visible under the summary">{head}{body}</div>'


def coinrun(score="Score 30", coins=3, per="10 per coin", paused=False, extra=""):
    """The sample game, drawn. coins: how many are still on screen."""
    co = "".join(f'<i class="co" style="left:{28 + i * 11}%;top:{46 - (i % 2) * 14}%"></i>' for i in range(coins))
    pz = '<span class="pill" style="left:50%;top:50%;transform:translate(-50%,-50%)">Paused</span>' if paused else ""
    return (f'<div class="gv" role="img" aria-label="Coin Run. {score}, {per}"><div class="gr"></div>'
            f'<i class="pf" style="left:24%;top:58%;width:20%"></i><i class="pf" style="left:54%;top:44%;width:18%"></i>{co}'
            f'<i class="pl2" style="left:14%;bottom:22%"></i><span class="hud">{score}</span><span class="hud2">{per}</span>{pz}{extra}</div>')


# ---------------------------------------------------------------- the window
GAME_TABS = [("game", "pad", "Game", "Game"), ("work", "board", "Work", "Main"), ("plan", "doc", "Plan", "PlanReadiness"),
             ("design", "book", "Design", "DesignBible"), ("world", "map", "World", "World"), ("assets", "cube", "Assets", "Assets")]
SECTIONS = dict(
    plan=[("Overview", "PlanReadiness"), ("Brief", "PlanBrief"), ("Finished", "PlanSlice"), ("Release", "PlanRelease")],
    design=[("Direction", "DesignBible"), ("Boards", "DesignBoard"), ("Story", "DesignStory"), ("Storyboards", "DesignStoryboard"), ("Interface", "DesignHud")],
    game=[("Play", "Game"), ("Feel", "GameFeel"), ("Playtests", "GamePlaytests"), ("Experiments", "GameExperiments")],
    world=[("Map", "World"), ("Levels", "WorldAgent"), ("Routes", "WorldRoutes")],
    assets=[("All", "Assets"), ("Models", "AssetBoat"), ("Characters", "AssetKeeper"), ("2D", "Asset2D"), ("Sound", "Sound"),
            ("Library", "AssetLibrary"), ("Generate", "AssetGenerate")])


def _game_tabs(on, files=()):
    """The six places of a game project.
    The current one is a link too: from a page deeper in, it goes back to the tab's first page."""
    out = ""
    for key, icon, label, name in GAME_TABS:
        cur = on == key
        out += (f'<a href="{name}.dc.html" class="tab{" on" if cur else ""}"{" aria-current=" + chr(34) + "page" + chr(34) if cur else ""}>'
                f'{ic(icon, 14, "color:var(--lk)" if cur else "")}{label}</a>')
    if files:
        out += '<span class="tsep"></span>'
        for name, mod in files:
            d = '<span class="dotm" title="Unsaved changes"></span>' if mod else ic("x", 12)
            out += f'<span class="tab {"cur" if on == name else ""}">{ic("code", 14)}{name}{d}</span>'
    return f'<nav class="tabs" aria-label="Places of this game">{out}</nav>'


def sections(tab, on, tools=""):
    """The views of one place, directly under tabs(). tab: plan | design | game | world | assets. on: the section's lower-case word
    ("readiness", "2d"). tools: icon buttons or a short status, right-aligned. Work has no sections."""
    items = SECTIONS[tab]
    on = {"readiness": "overview", "slice": "finished"}.get(on, on)  # the two Plan sections were renamed to plain words
    if on not in [n.lower() for n, _ in items]:
        raise ValueError(f"sections({tab!r}): no section {on!r}")
    label = dict((k, l) for k, _, l, _ in GAME_TABS)[tab]
    out = "".join(f'<a href="{f}.dc.html" class="sct{" on" if n.lower() == on else ""}" role="tab" aria-selected="{"true" if n.lower() == on else "false"}">{n}</a>' for n, f in items)
    t = f'<div class="row g6 sctt">{tools}</div>' if tools else ""
    return f'<div class="scts"><div class="sctl" role="tablist" aria-label="Sections of {label}">{out}</div><span class="grow"></span>{t}</div>'


def tabs(on, files=(), stage_marker=True, project=None):
    """The tab row of the main area. on: work | plan | result | a file name. files: (name, modified) pairs.
    Work, Plan and the result tab are always first; the stage marker is always last."""
    pj = project or CUR["p"]
    if pj.get("game"):
        return _game_tabs(on, files)
    si, sl = pj["surface"]

    def one(key, icon, label, href):
        if on == key:
            return f'<span class="tab on" aria-current="page">{ic(icon, 14, "color:var(--lk)")}{label}</span>'
        return f'<a class="tab" href="{href}">{ic(icon, 14)}{label}</a>'
    wk = "CoinBoard.dc.html" if pj is COIN else "Board.dc.html"
    out = (one("work", "board", "Work", wk) + one("plan", "doc", "Plan", "PlanTalk.dc.html") + one("design", "book", "Design", "DesignBook.dc.html")
           + one("result", si, sl, "#"))
    if files:
        out += '<span class="tsep"></span>'
        for name, mod in files:
            d = '<span class="dotm" title="Unsaved changes"></span>' if mod else ic("x", 12)
            out += f'<span class="tab {"cur" if on == name else ""}">{ic("code", 14)}{name}{d}</span>'
    sg = ""
    if stage_marker and pj.get("stage"):
        cur, name, total = pj["stage"]
        ds = "".join(('<span class="gt"></span>' if i == 4 else "") + f'<span class="d {"dn" if i < cur else "cu" if i == cur else ""}"></span>' for i in range(total))
        sg = (f'<button class="sg" aria-label="Stage {cur + 1} of {total}: {name}. Show all stages" title="Show all stages">'
              f'<span class="ds" aria-hidden="true">{ds}</span><span><b>{name}</b><span class="so"> · stage {cur + 1} of {total}</span></span>{ic("chev", 14)}</button>')
    return f'<div class="tabs" role="tablist">{out}{sg}</div>'


CUR = {"p": LANTERN}


def use(project):
    CUR["p"] = project


_PLM = {"run": ("spin", "color:var(--ac)", "Working"), "need": ("warn", "color:var(--wn)", "Needs you"), "done": ("check", "color:var(--f2)", "Finished, not read"),
        "fail": ("alert", "color:var(--dg)", "Failed"), "": ("check", "color:var(--f2)", "Finished"), "unk": (None, "", "State not known")}


def mark(state):
    """One of the eight marks of the bar standard: ready | work | up | need | fail | unread | done | gone."""
    if state == "work":
        return '<span class="mk"><span class="spn"></span></span>'
    if state in ("rdy", "ready", "up", "gone"):
        return f'<span class="mk {"rdy" if state == "ready" else state}"><i></i></span>'
    icon, style = {"need": ("warn", "color:var(--wn)"), "fail": ("alert", "color:var(--dg)"), "unread": ("check", "color:var(--f2)"),
                   "done": ("check", "color:var(--f2)")}[state]
    return f'<span class="mk {"unr" if state == "unread" else ""}">{ic(icon, 14, style)}</span>'


def place(label, state="", on=False, href=None):
    """A session in the title bar, drawn as the IDE draws it today (SessionWidget and SessionButtons).
    on=True: the session this window is in, as the name control. Otherwise one of up to three small recent-session
    buttons: icon only, the state is the icon, the name is in the tooltip and the hover card. state: run | need | done | fail | ''."""
    icon, style, word = _PLM[state]
    mk = mark({"run": "work", "need": "need", "done": "unread", "fail": "fail", "": "done", "unk": "gone"}[state])
    if on:
        return (f'<button class="w pcur" aria-label="Switch Session. {label}. {word}" aria-haspopup="dialog">{mk}'
                f'<span class="cn" style="max-width:220px">{label}</span>{ic("chev", 12, "color:var(--f2)")}</button>')
    a = f'class="slt {state}" aria-label="{label}. {word}" title="{label} · {word}" aria-haspopup="dialog"'
    return f'<a {a} href="{href}">{mk}</a>' if href else f'<button {a}>{mk}</button>'


def sbtn(icon, label, on=False, count=None):
    c = "sb on" if on else "sb"
    p = ' aria-pressed="true"' if on else ""
    ct = f'<span class="ct">{count}</span>' if count else ""
    return f'<button class="{c}" aria-label="{label}" title="{label}"{p}>{ic(icon)}<span class="lb">{label}</span>{ct}</button>'


_PATHS = {"CheckoutPage.tsx": ["src", "checkout"], "PayFooter.tsx": ["src", "checkout"], "PayFooter.css": ["src", "checkout"], "keyboardInset.ts": ["src", "layout"],
          "hold.ts": ["src", "payments", "rules"], "TablePlan.tsx": ["src", "staff"], "planMath.ts": ["src", "staff"], "Coin.cs": ["scripts"], "TideBell.cs": ["scripts"], "Tide.cs": ["scripts"], "Lantern.cs": ["scripts"], "Keeper.cs": ["scripts"], "ScoreKeeper.cs": ["scripts"]}
_LANG = {"tsx": "TSX", "ts": "TypeScript", "cs": "C#", "css": "CSS", "md": "Markdown", "json": "JSON"}


def _slug(pj):
    return pj.get("slug") or re.sub(r"[^a-z0-9]+", "-", pj["name"].lower()).strip("-")


def limits_item(res):
    """The project's limits as one status item: a four-bar mark, two words, and the rest in its popup.
    Grey while there is room, amber from 80 % of a limit, red at the limit."""
    parts = re.findall(r'(CPU|Memory|Disk|\$)\s*([\d.]+) of \$?([\d.]+)( GB)?', res)
    if not parts:
        return f'<button class="it" aria-haspopup="dialog" title="{res}">{mark("gone")}Limits unknown</button>'
    bars, worst, money = "", None, None
    for nm, a, b, unit in parts:
        r = float(a) / float(b) if float(b) else 0
        c = "var(--dg)" if r >= 1 else "var(--wn)" if r >= .8 else "var(--f2)"
        bars += f'<i style="--p:{max(12, round(r * 100))}%;--c:{c}"></i>'
        label = f"${a} of ${b}" if nm == "$" else f"{nm} {a} of {b}{unit}"
        if nm == "$":
            money = label
        if r >= .8 and (worst is None or r > worst[0]):
            worst = (r, label)
    text = worst[1] if worst else (money or f"{parts[0][0]} {parts[0][1]} of {parts[0][2]}{parts[0][3]}")
    return (f'<button class="it {"hot" if worst else ""}" aria-haspopup="dialog" aria-label="Limits for this project. {res}" title="{res}">'
            f'<span class="lm" aria-hidden="true">{bars}</span><span style="font-variant-numeric:tabular-nums">{text}</span></button>')


def factory_item(factory):
    """The factory as a plugin's item in the bottom bar: a mark and two words. The sentence it used to be is its tooltip.
    Returns (item, needs) where needs is how many decisions wait for the owner."""
    n = sum(int(x) for x in re.findall(r'(\d+) (?:building|making|testing)', factory))
    m = re.search(r'(\d+) needs? you', factory)
    needs = int(m.group(1)) if m else 0
    stale = re.match(r'(?:At|Last known at) (\d\d:\d\d)', factory)
    if stale:
        mk, text = mark("gone"), f'{n} working <span class="n">at {stale.group(1)}</span>'
    elif "not answering" in factory:
        mk, text = mark("need"), f"{n} working"
    elif n:
        mk, text = mark("work"), f"{n} working"
    elif re.search(r'running|ready|idle', factory):
        mk, text = mark("ready"), "Factory idle"
    else:
        mk, text = mark("work" if "Reading" in factory else "ready"), " ".join(factory.split(" · ")[0].split()[:3])
    return f'<button class="it" aria-haspopup="dialog" aria-label="Factory. {factory}" title="Factory · {factory}">{mk}<span>{text}</span></button>', needs


def _status(pj, h, lost, factory, res, main, project, crumbs, caret):
    """The bottom bar on the standard: where you are on the left, then news, the project's items, and the file's corner."""
    sep = ic("right", 10)
    hs = news = where_ = file_ = fs = rs = ""
    if h:
        hs = (f'<button class="it" title="{h} over SSH. Connection lost">{mark("gone")}{h}</button>' if lost
              else f'<button class="it" aria-haspopup="dialog" title="{h} over SSH. Connected">{ic("server", 14)}{h}</button>')
    needs = 0
    if factory:
        fs, needs = factory_item(factory)
    if lost and h:
        news = f'<button class="it nw bad">{ic("alert", 14)}<b>Lost {h}</b><span>Click to reconnect</span></button>'
    elif "not answering" in (factory or ""):
        news = f'<button class="it nw">{ic("warn", 14)}<b>Lead not answering</b><span>work in progress continues</span></button>'
    elif needs:
        news = f'<a class="it nw" href="{pj.get("needs", "Decision.dc.html")}">{ic("warn", 14)}<b>Needs you</b><span>{needs} decision{"s" if needs > 1 else ""}</span></a>'
    if res:
        rs = limits_item(res)
    if project:
        leaf, icon = None, None
        if crumbs is None:
            m = re.search(r'class="tab cur">(?:<svg.*?</svg>)?([^<]+)<', main, flags=re.S)
            if m:
                leaf = m.group(1).strip()
                crumbs = [_slug(pj)] + _PATHS.get(leaf, []) + [leaf]
                icon = "code" if "." in leaf and ":" not in leaf else None
            else:
                m = re.search(r'class="tab on" aria-current="page">(?:<svg.*?</svg>)?([^<]+)<', main, flags=re.S)
                crumbs = [_slug(pj), m.group(1).strip()] if m else [_slug(pj)]
                m = re.search(r'class="sct on"[^>]*>([^<]+)<', main)
                if m:
                    crumbs.append(m.group(1))
        parts = [f'<button class="it">{(ic(icon, 14) if icon and i == len(crumbs) - 1 else "")}{c}</button>' for i, c in enumerate(crumbs)]
        where_ = f'<nav class="crm" aria-label="Where">{sep.join(parts)}</nav>'
        if leaf and "." in leaf and ":" not in leaf:
            lang = _LANG.get(leaf.rsplit(".", 1)[-1])
            ct = f'<button class="it num" aria-label="Line and column">{caret}</button>' if caret else ""
            file_ = ct + (f'<button class="it" aria-haspopup="dialog" title="This file">{lang}</button>' if lang else "")
    return hs, fs, rs, news, where_, file_


def app(main, right="", *, left="", branch="main", worktree=False, places="", theme="light", small=False, right_on="lead",
        left_on=None, host="default", lost=False, factory="default",
        res="default", below="", overlay="", project=True, needs=1,
        sample="Sample project · design idea, not built", run=None, port="default", crumbs=None, caret=None):
    """One IDE window. main: tabs() + content. right: a panel(). below: stepline() under the work area.
    places: place() markup for the title bar. right_on: lead | task | team | comments | None.
    No right and right_on=None: every panel is closed, the main island takes the whole width and the Lead's rail button carries needs.
    factory and res 'default' are the project's own line for today; None draws nothing.
    host 'default' uses the project's host; None means this Mac; lost=True shows a lost connection."""
    pj = CUR["p"]
    h = pj.get("host") if host == "default" else host
    if factory == "default":
        factory = pj.get("factory", "Factory running · 3 building · 2 testing · 1 needs you")
    if res == "default":
        res = pj.get("res", "CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $21 of $60")
    badge = f'<i class="{"lost" if lost else ""}" title="{"Connection lost" if lost else "Running on " + h}"></i>' if h else ""
    wt = '<span class="wtag" title="This window shows a worktree of the project">worktree</span>' if worktree else ""
    vd = '<span class="vd" aria-hidden="true"></span>'
    ch = ic("chev", 12, "color:var(--f2)")
    if project:
        pw = (f'<div class="cap" role="group" aria-label="Checkout"><button class="w" aria-label="Project: {pj["name"]}" title="Project: {pj["name"]}">'
              f'<span class="pj" style="background:{pj["color"]}">{pj["ini"]}{badge}</span><span class="cn">{pj["name"]}</span>{wt}{ch}</button>{vd}'
              f'<button class="w" aria-label="Branch: {branch}" title="Branch: {branch}">{ic("branch", 14, "color:var(--f2)")}'
              f'<span class="cn" style="max-width:200px">{branch}</span>{ch}</button></div>')
    else:
        pw = '<div class="cap"><span class="w">OpenIDEA</span></div>'
    pls = ""
    if places:
        parts = re.findall(r'<(?:a|button) class="(?:w pcur|slt)[^>]*>.*?</(?:a|button)>', places, flags=re.S)
        cur = "".join(p for p in parts if "w pcur" in p) or place("Lead", "run", on=True)
        rest = "".join([p for p in parts if "w pcur" not in p][:3])
        new = f'<button class="ca" aria-label="New Session" title="New Session">{ic("plus", 14)}</button>'
        pls = f'<nav class="cap ses" aria-label="Session">{cur}{vd if rest else ""}{rest}{vd}{new}</nav>'
    # the Run capsule: what starts, what is running, and Stop. In a worktree window the app of that checkout is up.
    runc = ""
    if project:
        st = run or ("gone" if lost else "up" if worktree else "ready")
        rname, rport = pj.get("run", ("App", None))
        rport = rport if port == "default" else port
        slot = f'<button class="slot" aria-label="Open {rport.lstrip(":")}" title="Open the running app">{rport}</button>' if (st == "up" and rport) else ""
        word = {"up": "running", "ready": "not started", "work": "starting", "gone": "state not known", "fail": "failed"}[st]
        acts = (f'<button class="ca go" aria-label="Run Again" title="Run Again">{ic("rerun", 16)}</button>' if st == "up"
                else f'<button class="ca x2" aria-label="Build" title="Build">{ic("hammer", 16)}</button><button class="ca go {"off" if st == "gone" else ""}" aria-label="Run" title="Run">{ic("play", 16)}</button>')
        acts += (f'<button class="ca x2 {"off" if st == "gone" else ""}" aria-label="Debug" title="Debug">{ic("bug", 16)}</button>'
                 f'<button class="ca halt {"" if st in ("up", "work") else "off"}" aria-label="Stop" title="Stop">{ic("stop", 16)}</button>')
        runc = (f'<div class="cap run" role="group" aria-label="Run"><button class="w" aria-label="Run configuration: {rname}, {word}" title="Run configuration: {rname}, {word}">'
                f'{mark(st)}<span class="cn">{rname}</span>{ch}</button>{slot}{vd}{acts}</div>')
    cls = "app" + (" dark" if theme == "dark" else "") + (" small" if small else "")
    hs, fs, rs, news, where_, file_ = _status(pj, h, lost, factory, res, main, project, crumbs, caret)
    rstripe = (sbtn("chat", "Lead", right_on == "lead", count=needs if (needs and right_on != "lead") else None) + sbtn("board", "Task", right_on == "task")
               + sbtn("users", "Team", right_on == "team") + sbtn("note", "Comments", right_on == "comments")) if project else ""
    body = f'<div class="col grow" style="min-height:0"><main class="isl gm" style="flex:1;min-height:0">{main}</main>{below}</div>'
    return f"""<div class="{cls}" style="height:100vh;min-height:560px;--wash:{pj["wash"] if project else "transparent"}">
<header class="tb"><span class="tl" aria-hidden="true"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></span>{pw}<span class="grow"></span>{runc}{pls}<span class="row" style="gap:2px">{ib("search", "Search Everywhere")}{ib("gear", "Settings")}</span></header>
<div class="bd">
<div class="sp">{sbtn("folder", "Project", left_on == "project")}{sbtn("commit", "Commit", left_on == "commit")}<span class="grow"></span>{sbtn("term", "Terminal", left_on == "terminal")}{sbtn("warn", "Problems")}</div>
{left}{body}
{right}
<div class="sp">{rstripe}</div>
</div>
<footer class="sbz" aria-label="Status bar">{hs}{where_}<span class="it xs" style="color:var(--f3)" title="{sample}">{sample}</span><span class="grow"></span>{news}{fs}{rs}{file_}</footer>
{overlay}</div>"""


def dialog(title, body, footer, width=640):
    return (f'<div class="dlg" role="dialog" aria-label="{title}" style="width:{width}px"><div class="dt">{title}</div>'
            f'<div class="db">{body}</div><div class="df">{footer}</div></div>')


def sheet(inner, w, h, theme="light"):
    """A page that is not an IDE window: the start page, a diagram, a table of requirements."""
    cls = "app" + (" dark" if theme == "dark" else "")
    return f'<div class="{cls}" style="width:{w}px;height:{h}px;padding:24px;--wash:transparent"><div class="isl" style="flex:1;padding:24px 28px;gap:16px;overflow:hidden">{inner}</div></div>'


def doc(title, body, w, h, extra_css=""):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{esc(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap">
<style>{CSS}{extra_css}</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
"""


# ---------------------------------------------------------------- more parts
def left_panel(title, body, width=264, tools=""):
    """A left tool window (Project, Commit, Worktrees). Pass it to app(left=...)."""
    return (f'<aside class="isl lp" style="width:{width}px" aria-label="{title}"><div class="ch"><h2 class="grow el">{title}</h2>{tools}</div>'
            f'<div class="col g2" style="flex:1;min-height:0;overflow:hidden;padding-bottom:6px">{body}</div></aside>')


def tree_row(name, depth=0, icon="doc", on=False, status="", open_=None):
    """One row of a tree. open_: True/False draws a disclosure arrow; None draws none."""
    arrow = ic("chev" if open_ else "right", 12, "color:var(--f2)") if open_ is not None else '<span style="width:12px;flex:none"></span>'
    st = f'<span class="st2">{status}</span>' if status else ""
    return f'<div class="tr {"on" if on else ""}" style="padding-left:{8 + depth * 16}px">{arrow}{ic(icon, 14, "color:var(--f2)")}<span class="el">{name}</span>{st}</div>'


def toolwin(title, body, height=240, tools=""):
    """A bottom tool window (Terminal, a run, a diff). Pass it to app(below=...)."""
    return (f'<section class="tw" style="height:{height}px" aria-label="{title}"><div class="ch" style="height:36px"><h2 class="grow el">{title}</h2>{tools}</div>'
            f'<div class="col grow" style="min-height:0;overflow:hidden">{body}</div></section>')


def term(text):
    """Terminal text. Use spans: pm (prompt, muted) o (good) w2 (warning) e (error) h (bold)."""
    return f'<div class="term" role="group" aria-label="Terminal">{text}</div>'


def hist(rows):
    """A dated list: (time, person_key, html)."""
    return '<div class="hs">' + "".join(f'<div class="hr"><span class="tm">{t}</span>{av(k, True)}<div class="col g2">{h}</div></div>' for t, k, h in rows) + "</div>"


def field(label, value="", hint="", placeholder="", focus=False, mono=False):
    v = f'<span class="{"mono" if mono else ""}">{value}</span>' if value else f'<span style="color:var(--f3)">{placeholder}</span>'
    h = f'<span class="hint">{hint}</span>' if hint else ""
    return f'<div class="fr"><span class="lb2">{label}</span><div class="fld {"foc" if focus else ""}" role="textbox" aria-label="{label}">{v}</div>{h}</div>'


def opt(label, on=False, hint="", kind="radio", name="o", disabled=False):
    h = f'<span class="hint">{hint}</span>' if hint else ""
    return (f'<label class="op"><input type="{kind}" name="{name}"{" checked" if on else ""}{" disabled" if disabled else ""}>'
            f'<span>{label}{h}</span></label>')


def optcard(title, body, pick=False, foot=""):
    """One of a few choices shown side by side. pick marks the recommended or chosen one."""
    return f'<div class="optc {"pick" if pick else ""}"><b class="b" style="font-size:13px">{title}</b>{body}{foot}</div>'


def empty(title, text, actions=""):
    return f'<div class="emp"><b>{title}</b><p>{text}</p><div class="row">{actions}</div></div>'


def skel(widths=(70, 90, 50)):
    """Loading rows. Say what is loading in words next to it; never a spinner alone."""
    return '<div class="col g6" aria-hidden="true">' + "".join(f'<div class="sk" style="width:{w}%"></div>' for w in widths) + "</div>"


def meter_row(label, value, pct, kind="", note_=""):
    """A limit: label, a bar, 'used of allowed'. kind: '' | a | wn | gd. note_: one line under it."""
    n = f'<span class="mn">{note_}</span>' if note_ else ""
    return f'<div class="mr"><span class="b">{label}</span>{meter(pct, kind)}<span class="mv">{value}</span>{n}</div>'


def lst(items):
    """A framed list. items: ready-made inner markup per row, or (markup, selected)."""
    out = ""
    for it in items:
        m, on = (it, False) if isinstance(it, str) else it
        out += f'<div class="li {"on" if on else ""}">{m}</div>'
    return f'<div class="lst">{out}</div>'


def settings(title, nav, on, content, footer="", width=980, height=660):
    """The Settings dialog. nav: page names (a name starting with '  ' is indented). on: the selected page."""
    rows = "".join(f'<div class="tr {"on" if n.strip() == on else ""}" style="margin:0;padding-left:{8 + (16 if n.startswith("  ") else 0)}px"><span class="el">{n.strip()}</span></div>' for n in nav)
    f = footer or (btn("Cancel", "sc") + btn("OK", "p"))
    return (f'<div class="dlg" role="dialog" aria-label="{title}" style="width:{width}px;height:{height}px;top:60px"><div class="dt">{title}</div>'
            f'<div class="set"><nav class="nav" aria-label="Settings pages">{rows}</nav><div class="cnt">{content}</div></div>'
            f'<div class="df" style="border-top:1px solid var(--bd)">{f}</div></div>')

# ---------------------------------------------------------------- the game studio: tokens and styles
_TK = {"lts": re.search(r"\.app\{(--fr.*?);\nposition", CSS, flags=re.S).group(1), "dks": re.search(r"\.app\.dark\{(--fr[^}]*)\}", CSS).group(1)}
_GL = ("--g-sea:#6b95ab;--g-deep:#47758f;--g-sand:#ecd6a6;--g-wet:#bda57d;--g-grass:#a4b964;--g-rock:#a58a73;--g-light:#ffe7a6;--g-flame:#dd6f2c;"
       "--g-fog:#dfd3c8;--g-route:#6e3413;--g-heat:#c5362c")
_GD = ("--g-sea:#3b6177;--g-deep:#25465a;--g-sand:#c4aa79;--g-wet:#8a7758;--g-grass:#71853f;--g-rock:#75614f;--g-light:#ffdf95;--g-flame:#ef8a43;"
       "--g-fog:#5c6068;--g-route:#4a200a;--g-heat:#e2584c")
CSS += ("\n/* the game studio */\n.app,.lts{" + _GL + "}.app.dark,.dks{" + _GD + "}\n"
        ".lts{" + _TK["lts"] + ";--cap:#ffffff80}.dks{" + _TK["dks"] + ";--cap:#ffffff12}\n.lts,.dks{color:var(--fg);background:var(--is)}\n") + r"""
.scts{height:36px;flex:none;display:flex;align-items:stretch;padding:0 20px;border-bottom:1px solid var(--bd);white-space:nowrap}
.sctl{display:flex;gap:20px}.sct{position:relative;display:flex;align-items:center;font-size:12px;color:var(--f2)}.sct:hover{color:var(--fg)}
.sct.on{color:var(--fg);font-weight:600}.sct.on::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:1px;background:var(--fg)}
.sctt{font-size:12px;color:var(--f2)}.sctt>.ib:last-child{margin-right:-6px}.sctt>.ib.s24:last-child{margin-right:-5px}
.pcx{display:block;width:100%;object-fit:cover}
.mpx{display:block;max-width:100%}.mpx text{font-family:Inter,system-ui,sans-serif}
.wvx{display:block;max-width:100%}.wvx text{font:400 11px Inter,system-ui,sans-serif;fill:var(--f2)}
.f3d{position:relative;overflow:hidden;background:linear-gradient(#2a2d33,#17191c);min-height:0;width:100%}
.f3d .in{position:absolute;inset:0;display:flex}.f3d .in>img,.f3d .in>.lkx{width:100%;height:100%}
.f3d .gd{position:absolute;left:0;right:0;bottom:0;width:100%;height:46%;pointer-events:none;-webkit-mask-image:linear-gradient(transparent,#000);mask-image:linear-gradient(transparent,#000)}
.f3d .gz{position:absolute;top:10px;right:10px}
.f3d .stx{position:absolute;left:8px;bottom:8px;max-width:calc(100% - 16px);background:#17191ce0;border-radius:4px;padding:3px 8px;font-size:11px;line-height:16px;color:var(--fg)}
.f3d .tls{position:absolute;left:8px;top:8px;display:flex;flex-direction:column;gap:2px;background:#17191ce0;border-radius:6px;padding:2px}
.skt{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0}
.skt .pp0{position:relative;isolation:isolate;overflow:hidden;aspect-ratio:16/9;background:#fff;box-shadow:0 0 0 1px var(--f3);border-radius:2px}
.skt .pp0 img{position:absolute;left:-8px;top:-8px;width:calc(100% + 16px);height:calc(100% + 16px);max-width:none;object-fit:cover;object-position:inherit}
.skt .a{filter:grayscale(1)}.skt .b{filter:grayscale(1) invert(1) blur(1.6px);mix-blend-mode:color-dodge}
.skt .c{filter:grayscale(1) contrast(1.7) brightness(1.3);mix-blend-mode:multiply;opacity:.42}
.skt .pp0::after{content:"";position:absolute;inset:0;background:#f6f1e6;mix-blend-mode:multiply}
.skt figcaption{display:flex;gap:6px;font-size:12px;line-height:17px;color:var(--fg)}.skt figcaption b{font-weight:600;font-variant-numeric:tabular-nums;flex:none}
.lkx{position:relative;display:block;overflow:hidden;isolation:isolate}.lkx img{display:block;width:100%;height:100%;object-fit:cover}
.lkx::after{content:"";position:absolute;inset:0;pointer-events:none}
.lkx.last img{filter:saturate(1.12) sepia(.1) contrast(1.03)}
.lkx.blue img{filter:brightness(.98) saturate(.7) contrast(1.12)}.lkx.blue::after{background:#6f93d6;mix-blend-mode:multiply}
.lkx.fog img{filter:contrast(.68) brightness(1.18) saturate(.6)}.lkx.fog::after{background:linear-gradient(#eef1f2b8,#e9eef066 60%,#e9eef040)}
.tool{display:flex;flex-direction:column;min-width:0;min-height:0;box-shadow:inset 0 0 0 1px var(--ce);background:var(--el);overflow:hidden;padding:1px}
.tool .tsr{height:32px;flex:none;display:flex;align-items:center;gap:8px;padding:0 6px 0 10px;font-size:12px;color:var(--f2);white-space:nowrap;background:var(--el)}
.tool .tsr b{color:var(--fg);font-weight:600}.tool .tsr .tvd{width:1px;height:14px;background:var(--ce);flex:none;margin:0 2px}
.tool .tsr .who{display:inline-flex;align-items:center;gap:6px;color:var(--fg);min-width:0}.tool .tsr>.mono{flex:0 1 auto;min-width:72px}.tool .tsr>.av,.tool .tsr .who .av{flex:none}.tool .tsr .who>span:last-child{overflow:hidden;text-overflow:ellipsis}.tool .tsr>.el{flex:0 4 auto}.tool .tsr>.mono.el{flex-shrink:.2}.tool .tsr .who i{flex:none;width:7px;height:7px;border-radius:50%;background:var(--ac)}
.tool .tsr .who span span{color:var(--f2)}.tool .tbd{flex:1;min-height:0;position:relative;display:flex;flex-direction:column;overflow:hidden}
.chn{display:flex;flex-wrap:wrap;align-items:center;gap:6px 0;font-size:12px;line-height:18px}
.chn li{position:relative;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.chn li>.ar{display:inline-flex;margin:0 6px 0 4px;color:var(--f3)}
.chn .nt{color:var(--f2);font-size:11px}.chn .no{color:var(--f2)}.chn .ft{color:var(--dg);font-weight:600}
.lns{display:grid;column-gap:8px;align-items:start;font-size:12px;line-height:18px;min-width:0}.lns>.l1{display:flex;align-items:center;min-height:18px}.lns>.l2{min-width:0}.lns>.l3{text-align:right;white-space:nowrap;color:var(--f2);font-variant-numeric:tabular-nums}
.mks{display:flex;align-items:center;gap:6px 12px;min-width:0;font-size:12px;line-height:17px}.mks.bl{flex-direction:column;align-items:flex-start}.mks ul{display:flex;flex-wrap:wrap;gap:4px;flex:none;max-width:100%}
.mks li{display:inline-flex;align-items:center;gap:6px}.mks li:has(.nm){margin-right:8px}.mks .bx{position:relative;width:28px;height:28px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:var(--el);box-shadow:inset 0 0 0 1px var(--ce);color:var(--fg)}
.mks .no .bx{background:none;box-shadow:inset 0 0 0 1px var(--bd);color:var(--f3)}.mks .x{position:absolute;inset:0;fill:none;stroke:var(--f2);stroke-width:1.4;stroke-linecap:round}.mks .x .h{stroke:var(--is);stroke-width:3.6}
.mks .yet .bx{background:none;box-shadow:none;border:1px dashed var(--f3);color:var(--f3)}.mks .no .nm,.mks .yet .nm,.mks .rs{color:var(--f2)}.mks .rs{display:flex;flex-direction:column;min-width:0}
.stm{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.stm .q{display:inline-flex;gap:2px;flex:none}.stm .q i{width:5px;height:9px;border-radius:1px;box-shadow:inset 0 0 0 1px var(--f3)}
.stm .q i.f{background:var(--f2);box-shadow:none}.stm.ac .q i{background:var(--ok);box-shadow:none}
.vdt{display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 6px 0 4px;border-radius:4px;font-size:11px;font-weight:600;line-height:18px;white-space:nowrap;flex:none}
.vdt.pass{color:var(--ok);background:var(--bok)}.vdt.fail{color:var(--dg);background:var(--bdg)}
.vdt.none{color:var(--f2);background:none;box-shadow:inset 0 0 0 1px var(--ce);font-weight:400}
"""


# ---------------------------------------------------------------- pictures of the game
PICS = {
    "narrows": ("f1b61456067602036f5fcc24c8a7df5e", "The keeper in a yellow coat crosses a sandbar between two islands at dusk"),
    "home": ("3169cc94782c51d6bb7241b2a66abd5a", "Home Rock at sunset: green hill, red and white lighthouse, orange rowing boat"),
    "night": ("af99f47496d2115bfd4333abd99f4689", "Home Rock at night: blue island, glowing lighthouse, bright lantern"),
    "gull": ("fd4a8fba5e51b122c23fff7030aeb8c0", "Gull Steps: four islands rise like stairs to a lighthouse"),
    "gullfar": ("2e3e67b0dbc648d312c6f554a2d890a4", "Gull Steps again, with no shadows on the far islands"),
    "grey": ("f014c188bf42c72912e1c7df10a4068e", "Grey-box prototype: a blue capsule crosses a narrow bar between two grey blocks, water below"),
    "greyhigh": ("e4c6fe598c3161b6730df47da207f85f", "The same grey box with the water almost level with the bar"),
    "deeplit": ("e689a474ef7006bbda69511348fcc8af", "The keeper stands in deep water and the lantern still glows"),
    "deepout": ("2cd54fdb31db682bdef78dbf88d38f25", "The keeper stands in the same water and the lantern is out"),
    "playtest": ("72239b1ef3aa23075caeb11bd4c6be8e", "A playtest view of The Narrows"),
}


def pic(key, alt=None, style="", cls=""):
    """One of the ten pictures of the game. It fills the width it gets; give the height (or an aspect-ratio) in style.
    alt: None uses the picture's own description; "" when words beside it already say it."""
    b, d = PICS[key]
    st = f' style="{style}"' if style else ""
    return f'<img src="/_blob/{b}" alt="{esc(d if alt is None else alt)}" class="{("pcx " + cls).strip()}"{st}>'


def sketch(key, alt=None, n=None, note="", style=""):
    """A picture drawn as a storyboard pencil frame, 16:9. n: the frame number. note: a few words under it. style goes on the whole figure
    (a width; object-position moves the picture inside its frame)."""
    a = esc("Pencil frame: " + (PICS[key][1] if alt is None else alt))
    src = f"/_blob/{PICS[key][0]}"
    cap = f'<figcaption>{f"<b>{n}</b>" if n is not None else ""}<span>{note}</span></figcaption>' if (n is not None or note) else ""
    return (f'<figure class="skt" style="{style}"><div class="pp0" style="object-position:inherit"><img class="a" src="{src}" alt="{a}"><img class="b" src="{src}" alt="">'
            f'<img class="c" src="{src}" alt=""></div>{cap}</figure>')


LOOKS = {"last": "Last light", "blue": "Blue hour", "fog": "Morning fog"}


def look(key, name, alt=None, style=""):
    """A picture graded as one of the three looks. name: last | blue | fog. style goes on the frame (give a height or an aspect-ratio)."""
    a = f"{PICS[key][1]}, in the look {LOOKS[name]}" if alt is None else alt
    return f'<span class="lkx {name}" style="{style}"><img src="/_blob/{PICS[key][0]}" alt="{esc(a)}"></span>'


# ---------------------------------------------------------------- the world from above
_uid = [0]


def _spline(pts, closed=True):
    """A smooth path through points."""
    n = len(pts)
    g = (lambda i: pts[i % n]) if closed else (lambda i: pts[max(0, min(n - 1, i))])
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"
    for i in range(n if closed else n - 1):
        a, b, c, e = g(i - 1), g(i), g(i + 1), g(i + 2)
        d += (f"C{b[0] + (c[0] - a[0]) / 6:.1f} {b[1] + (c[1] - a[1]) / 6:.1f} {c[0] - (e[0] - b[0]) / 6:.1f} {c[1] - (e[1] - b[1]) / 6:.1f} "
              f"{c[0]:.1f} {c[1]:.1f}")
    return d + ("Z" if closed else "")


def _blob(cx, cy, rx, ry, seed, j=.10, n=14):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1 + j * (.5 * math.sin(2 * a + seed) + .4 * math.sin(3 * a + 1.7 * seed) + .35 * math.sin(5 * a + 2.3 * seed))
        pts.append((cx + rx * r * math.cos(a), cy + ry * r * math.sin(a)))
    return _spline(pts)


# id, centre, radii, seed, height of the cliff
_ISLES = [("home", 112, 296, 80, 56, 1.3, 13), ("near", 256, 252, 31, 23, 4.0, 6), ("light", 424, 170, 53, 38, 2.2, 11),
          ("g1", 506, 126, 21, 15, 3.1, 5), ("g2", 540, 100, 21, 15, 5.2, 10), ("g3", 573, 74, 21, 15, 0.7, 16), ("g4", 608, 50, 24, 17, 2.6, 23)]
# from, to, bend, half width, seed, how high each half lies (the tide that covers it)
_BARS = [((180, 280), (238, 260), 5, 8, 1, (.90, .86)), ((275, 247), (385, 186), 7, 12.5, 2, (.97, .60)), ((466, 150), (494, 134), -2, 6, 3, (.88, .84)),
         ((520, 120), (530, 112), 0, 5, 4, (.88, .88)), ((553, 95), (563, 87), 0, 5, 5, (.92, .92)), ((587, 70), (597, 65), 0, 5, 6, (.95, .95))]
_VIEW = {None: (8, -2, 644, 386), "narrows": (222, 116, 484, 288), "home": (6, 214, 262, 384), "gull": (462, -6, 648, 158)}
_POSTS = (.13, .35, .57, .79)


def _barpt(b, t):
    (x0, y0), (x1, y1), bend = b[0], b[1], b[2]
    dx, dy = x1 - x0, y1 - y0
    ln = math.hypot(dx, dy)
    nx, ny = -dy / ln, dx / ln
    k = bend * math.sin(math.pi * t)
    return x0 + dx * t + nx * k, y0 + dy * t + ny * k, nx, ny


def _strip(b, ts, width):
    """The outline of a part of a bar. width(t) gives the half width there."""
    up, dn = [], []
    for t in ts:
        x, y, nx, ny = _barpt(b, t)
        w = width(t)
        up.append((x + nx * w, y + ny * w))
        dn.append((x - nx * w, y - ny * w))
    return _spline(up + dn[::-1])


def _bar(b, tide):
    hw, seed, (lo, hi) = b[3], b[4], b[5]
    full = lambda t: hw * (1 + .13 * math.sin(11 * t + seed) + .5 * (2 * abs(t - .5)) ** 4)
    level = lambda t: lo + (hi - lo) * max(0, min(1, (t - .38) / .24))
    dry = lambda t: max(0, min(1, (level(t) - tide) / .36))
    ts = [i / 20 for i in range(21)]
    out = f'<path d="{_strip(b, ts, full)}" fill="var(--g-wet)"></path>'
    runs, cur = [], []
    for t in ts:  # the parts still above the water
        if dry(t) > .02:
            cur.append(t)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    under = [t for t in ts if dry(t) <= .02]
    if len(under) > 1:
        out += f'<path d="{_strip(b, under, lambda t: full(t) * 1.25)}" fill="var(--g-sea)" opacity="{.5 + .3 * tide:.2f}"></path>'
    for r in runs:
        if len(r) > 1:
            out += f'<path d="{_strip(b, r, lambda t: full(t) * (.18 + .74 * dry(t) ** .8))}" fill="var(--g-sand)"></path>'
    return out


def _tree(x, y, k=1.0):
    return (f'<ellipse cx="{x + 3 * k:.1f}" cy="{y + .6 * k:.1f}" rx="{5.4 * k:.1f}" ry="{1.9 * k:.1f}" fill="var(--g-deep)" opacity=".28"></ellipse>'
            f'<path d="M{x} {y - 13 * k:.1f}l{4.6 * k:.1f} {13 * k:.1f}q{-4.6 * k:.1f} {2 * k:.1f} {-9.2 * k:.1f} 0Z" fill="color-mix(in srgb,var(--g-grass) 52%,var(--g-deep))"></path>'
            f'<path d="M{x} {y - 13 * k:.1f}l{4.6 * k:.1f} {13 * k:.1f}q{-2.3 * k:.1f} {1.2 * k:.1f} {-4.6 * k:.1f} {1.1 * k:.1f}Z" fill="var(--g-deep)" opacity=".18"></path>')


def _tower(x, y, k=1.0, unit=1.0):
    p = lambda a, b: f"{x + a * k:.1f} {y + b * k:.1f}"
    return (f'<ellipse cx="{x + 7 * k:.1f}" cy="{y + .5 * k:.1f}" rx="{10 * k:.1f}" ry="{2.6 * k:.1f}" fill="var(--g-deep)" opacity=".28"></ellipse>'
            f'<circle cx="{x}" cy="{y - 28 * k:.1f}" r="{13 * k:.1f}" fill="var(--g-light)" opacity=".42"></circle><circle cx="{x}" cy="{y - 28 * k:.1f}" r="{7.5 * k:.1f}" fill="var(--g-light)" opacity=".6"></circle>'
            f'<path d="M{p(-5, 0)}L{p(-3.4, -24)}H{x + 3.4 * k:.1f}L{p(5, 0)}Q{p(0, 2)} {p(-5, 0)}Z" fill="#faf3e8"></path>'
            f'<path d="M{p(-4.6, -6)}L{p(-4.2, -12)}H{x + 4.2 * k:.1f}L{p(4.6, -6)}ZM{p(-3.8, -18)}L{p(-3.4, -24)}H{x + 3.4 * k:.1f}L{p(3.8, -18)}Z" fill="#cb5a3c"></path>'
            f'<path d="M{p(1, 1)}L{p(1, -24)}H{x + 3.4 * k:.1f}L{p(5, 0)}Z" fill="var(--g-deep)" opacity=".14"></path>'
            f'<path d="M{p(-4.8, -24)}h{9.6 * k:.1f}v{-1.6 * k:.1f}h{-9.6 * k:.1f}Z" fill="#4c4a4c"></path><path d="M{p(-2.6, -25.6)}h{5.2 * k:.1f}v{-5 * k:.1f}h{-5.2 * k:.1f}Z" fill="var(--g-light)"></path>'
            f'<path d="M{p(-3.8, -30.6)}L{p(0, -35.6)}L{p(3.8, -30.6)}Z" fill="#cb5a3c"></path>')


def _isle(i):
    _, cx, cy, rx, ry, sd, h = i
    out = f'<path d="{_blob(cx, cy + h, rx + 5, ry + 5, sd)}" fill="var(--g-sand)"></path>'
    for k in range(6, 0, -1):
        out += f'<path d="{_blob(cx, cy + h * k / 6, rx * (.93 + .05 * k / 6), ry * (.93 + .05 * k / 6), sd)}" fill="color-mix(in srgb,var(--g-rock) {100 - k * 4}%,var(--g-deep))"></path>'
    return (out + f'<path d="{_blob(cx, cy, rx * .93, ry * .93, sd)}" fill="var(--g-grass)"></path>'
            f'<path d="{_blob(cx - rx * .12, cy - ry * .12, rx * .62, ry * .58, sd + 1)}" fill="var(--g-light)" opacity=".22"></path>')


def lt_map(w=640, h=400, *, tide=.3, focus=None, routes=False, heat=(), pins=(), labels=True, extra=""):
    """The world of Lantern Tide seen from above. focus: narrows | home | gull draws that island and its bar large.
    tide 0..1: how much sand is under water; the second half of The Narrows goes first (0.3 all dry, 0.6 half gone, 1 all gone).
    routes: True, or your own time marks as a list of texts, start to end. heat: (x%, y%, count). pins: (x%, y%, label), or
    (x%, y%, label, "left") to put the label on the left of the pin.
    Per cent is of the drawn picture. extra: SVG drawn on top, in pixels of w by h."""
    _uid[0] += 1
    u = f"lt{_uid[0]}"
    x0, y0, x1, y1 = _VIEW[focus]
    s = min(w / (x1 - x0), h / (y1 - y0))
    ox, oy = (w - s * (x0 + x1)) / 2, (h - s * (y0 + y1)) / 2
    px = lambda x, y: (ox + s * x, oy + s * y)
    spine = _spline([(112, 306), (190, 282), (256, 258), (330, 220), (424, 180), (506, 132), (560, 95), (606, 66)], closed=False)
    g = f'<path d="{spine}" fill="none" stroke="var(--g-sea)" stroke-width="150" stroke-linecap="round" filter="url(#{u}b)" opacity=".95"></path>'
    shoal = "color-mix(in srgb,var(--g-sea) 62%,var(--g-light))"
    for i in _ISLES:
        g += f'<path d="{_blob(i[1], i[2] + i[6], i[3] + 17, i[4] + 15, i[5] + .4)}" fill="{shoal}" opacity=".34"></path>'
    for b in _BARS:
        g += f'<path d="{_strip(b, [k / 10 for k in range(11)], lambda t, b=b: b[3] + 11)}" fill="{shoal}" opacity=".34"></path>'
    for i in _ISLES:
        g += f'<path d="{_blob(i[1], i[2] + i[6], i[3] + 10, i[4] + 9.500, i[5] + .2)}" fill="{shoal}" opacity=".5"></path>'
    for b in _BARS:
        g += _bar(b, tide)
    # rocks in the shallows
    for x, y, r in ((190, 322, 5), (199, 318, 3), (291, 268, 3.500), (360, 180, 3.500), (366, 176, 2.300), (486, 182, 4), (528, 137, 2.500)):
        g += f'<path d="{_blob(x, y, r * 1.2, r * .85, x)}" fill="color-mix(in srgb,var(--g-rock) 70%,var(--g-fog))"></path>'
    for i in _ISLES:
        g += _isle(i)
    # what stands on the islands
    g += _tree(66, 285) + _tree(80, 277, .9) + _tree(150, 312, 1.1) + _tree(163, 301, .95) + _tower(128, 284, 1.15)
    g += ('<path d="M84 300h22v11H84Z" fill="#f1e7d8"></path><path d="M81 300.500l5-8.500h18l5 8.500Z" fill="#77777e"></path><path d="M88 304h4v4h-4ZM97 304h4v7h-4Z" fill="var(--g-light)"></path>')
    g += '<path d="M44 365q14 7 30 0q-2 9-6 10.500H50q-4.500-2-6-10.500Z" fill="var(--g-flame)"></path><path d="M44 365q15-6 30 0q-15 6-30 0Z" fill="color-mix(in srgb,var(--g-flame) 58%,var(--g-route))"></path>'
    g += _tree(243, 252, .8) + _tree(396, 165, .9) + _tree(451, 184, .95) + _tree(462, 175, .8) + _tower(428, 170, 1.05)
    g += _tree(500, 126, .7) + _tree(547, 100, .7) + _tree(566, 73, .7) + _tower(611, 50, .85)
    bar = _BARS[1]
    for t in _POSTS:
        x, y, nx, ny = _barpt(bar, t)
        x, y = x + nx * 7.5, y + ny * 7.5
        g += (f'<path d="M{x:.1f} {y:.1f}v-7" stroke="#6d4a32" stroke-width="1.800" stroke-linecap="round"></path><circle cx="{x:.1f}" cy="{y - 8:.1f}" r="1.900" fill="#fffaf0"></circle>')
    way = [(126, 290), (150, 288), (178, 283), _barpt(_BARS[0], .5)[:2], (244, 256), (262, 251)] + [_barpt(bar, t)[:2] for t in (.05, .25, .5, .75, .95)] + \
          [(404, 180), (425, 174), (448, 160), (480, 142), (504, 128), (525, 116), (539, 102), (558, 90), (572, 77), (592, 67), (606, 54)]
    over = ""
    if routes:
        d = _spline(way, closed=False)
        g += (f'<path d="{d}" fill="none" stroke="var(--g-light)" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity=".6"></path>'
              f'<path d="{d}" fill="none" stroke="var(--g-route)" stroke-width="2" stroke-linecap="round" stroke-dasharray="1 5.500" vector-effect="non-scaling-stroke"></path>')
        spots = {None: [(126, 290), (240, 258), _barpt(bar, .5)[:2], (504, 128), (606, 54)], "narrows": [_barpt(bar, .02)[:2]] + [_barpt(bar, t)[:2] for t in _POSTS] + [(398, 181)],
                 "home": [(126, 290), (244, 256)], "gull": [(504, 128), (606, 54)]}[focus]
        words = {None: ["0 min", "9 min", "31 s", "17 min", "25 min"], "narrows": ["0 s", "4 s", "11 s", "18 s", "24 s", "31 s"], "home": ["0 min", "9 min"], "gull": ["17 min", "25 min"]}[focus]
        if routes is not True:
            words = list(routes)
        put = []  # chips already placed; a chip that finds no room under or over its dot is left out, the ends come first
        order = sorted(enumerate(zip(spots, words)), key=lambda e: (e[0] not in (0, len(spots) - 1), e[0]))
        for _, ((x, y), t) in order:
            a, b = px(x, y)
            tw = len(t) * 6.1 + 10
            over += f'<circle cx="{a:.1f}" cy="{b:.1f}" r="3.500" fill="var(--g-route)" stroke="var(--g-light)" stroke-width="1.500"></circle>'
            for dy in (8, -24):
                box = (max(4, min(w - tw - 4, a - tw / 2)), b + dy)
                if 2 < box[1] < h - 18 and all(box[0] > q[0] + q[2] + 2 or q[0] > box[0] + tw + 2 or abs(box[1] - q[1]) > 17 for q in put):
                    put.append((*box, tw))
                    over += (f'<rect x="{box[0]:.1f}" y="{box[1]:.1f}" width="{tw:.1f}" height="16" rx="4" fill="var(--g-route)"></rect>'
                             f'<text x="{box[0] + tw / 2:.1f}" y="{box[1] + 12:.1f}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff">{t}</text>')
                    break
    # small waves on open water, always the same size
    sea = ""
    for k in range(int(w * h / 9000)):
        a, b = (k * 137.5 + 31) % (w - 40) + 14, (k * 71.3 + 23) % (h - 20) + 10
        bx, by = (a - ox) / s, (b - oy) / s
        if all(((bx - i[1]) / (i[3] + 26 + 14 / s)) ** 2 + ((by - i[2] - i[6]) / (i[4] + 22 + 8 / s)) ** 2 > 1 for i in _ISLES) and \
           all(math.hypot(bx - _barpt(c, t)[0], by - _barpt(c, t)[1]) > c[3] + 16 + 12 / s for c in _BARS for t in (0, .25, .5, .75, 1)):
            sea += f'M{a:.0f} {b:.0f}q4-4 8 0t8 0'
    sea = f'<path d="{sea}" fill="none" stroke="var(--g-fog)" stroke-width="1.200" stroke-linecap="round" opacity=".34"></path>' if sea else ""
    spots = ""
    for a, b, n in heat:
        r = 16 + 7 * math.sqrt(n)
        a, b = a * w / 100, b * h / 100
        spots += (f'<circle cx="{a:.1f}" cy="{b:.1f}" r="{r:.1f}" fill="url(#{u}h)"></circle><text x="{a:.1f}" y="{b + 4:.1f}" text-anchor="middle" font-size="12" font-weight="600" fill="#fff" '
                  f'stroke="var(--g-heat)" stroke-width="3" paint-order="stroke" stroke-linejoin="round">{n}</text>')
    names = ""
    if labels:
        at_ = {None: [("Home Rock", 88, 384, "s"), ("The Narrows", 378, 266, "s"), ("Gull Steps", 506, 64, "e")], "narrows": [("The Narrows", 345, 268, "s")],
               "home": [("Home Rock", 134, 383, "m")], "gull": [("Gull Steps", 524, 34, "m")]}[focus]
        for t, x, y, an in at_:
            a, b = px(x, y)
            names += (f'<text x="{a:.1f}" y="{min(b, h - 9):.1f}" text-anchor="{dict(m="middle", s="start", e="end")[an]}" font-size="{13 if w >= 560 else 12}" font-weight="600" fill="#fff" '
                      f'stroke="var(--g-deep)" stroke-width="3" paint-order="stroke" stroke-linejoin="round">{t}</text>')
    marks = ""
    for n, (a, b, t, *side) in enumerate(pins, 1):
        a, b = a * w / 100, b * h / 100
        tw = len(t) * 6.3 + 16
        left = side == ["left"] or a + 16 + tw > w - 6
        lx = a - 9 - tw if left else a + 9
        marks += (f'<rect x="{lx:.1f}" y="{b - 11:.1f}" width="{tw:.1f}" height="22" rx="6" fill="var(--is)" stroke="var(--ce)"></rect>'
                  f'<text x="{lx + (6 if left else 12):.1f}" y="{b + 4:.1f}" font-size="12" fill="var(--fg)">{t}</text>'
                  f'<rect x="{a - 11:.1f}" y="{b - 11:.1f}" width="22" height="22" rx="6" fill="var(--ac)" stroke="#fff" stroke-width="2"></rect>'
                  f'<text x="{a:.1f}" y="{b + 4.2:.1f}" text-anchor="middle" font-size="12" font-weight="600" fill="#fff">{n}</text>')
    what = {None: "Map of Lantern Tide: Home Rock lower left, The Narrows in the middle, Gull Steps upper right, joined by sandbars", "narrows": "Map of The Narrows: a sandbar with four posts leads to the lighthouse",
            "home": "Map of Home Rock: the lighthouse, the cottage and the rowing boat", "gull": "Map of Gull Steps: four small islands rise like stairs to the lighthouse"}[focus]
    water = "Low tide, every bar is dry" if tide < .35 else "The second half of The Narrows bar is flooding" if tide < .6 else \
        "The second half of The Narrows bar is under water" if tide < .85 else "High tide, the bars are under water"
    aria = ". ".join([what, water] + (["The walking route is drawn"] if routes else []) + ([f"{sum(n for _, _, n in heat)} marks where runs ended"] if heat else [])
                     + ([f"Pins: " + ", ".join(p[2] for p in pins)] if pins else []))
    return (f'<svg class="mpx" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="{esc(re.sub("<[^>]+>", "", aria))}">'
            f'<defs><filter id="{u}b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="26"></feGaussianBlur></filter>'
            f'<radialGradient id="{u}h"><stop offset="0" stop-color="var(--g-heat)" stop-opacity=".88"></stop><stop offset=".45" stop-color="var(--g-heat)" stop-opacity=".5"></stop>'
            f'<stop offset="1" stop-color="var(--g-heat)" stop-opacity="0"></stop></radialGradient></defs>'
            f'<rect width="{w}" height="{h}" fill="var(--g-deep)"></rect><g transform="translate({ox:.2f} {oy:.2f}) scale({s:.4f})">{g}</g>{sea}{spots}{names}{over}{marks}{extra}</svg>')


# ---------------------------------------------------------------- sound
def wave(w=320, h=48, seed=1, marks=(), played=None):
    """A sound as bars, always the same for the same seed. seed % 3 picks its shape: 1 a struck bell that rings out, 2 a swell that comes closer
    (the tide), 0 a short effect with a tail. marks: (0..1, label) under the bars, which adds 16 px of height. played: 0..1 is tinted."""
    n = max(12, int(w // 3))
    kind = seed % 3
    ph = seed * 1.37
    def env(t):
        if kind == 1:  # three strikes, each with a hard start and a long ring
            v = .02
            for t0, a in ((.04, 1), (.36, .86), (.67, .72)):
                if t >= t0:
                    v = max(v, a * math.exp(-(t - t0) * (8.5 if t0 < .6 else 6.5)) * min(1, (t - t0) * 90 + .35))
            return v
        if kind == 2:
            return (.12 + .82 * t ** 1.4) * (.62 + .38 * math.sin(t * 17 + ph) ** 2) * min(1, (1 - t) * 14 + .06)
        return min(1, t * 16 + .05) * (.95 if t < .16 else .62 + .16 * math.sin(t * 9 + ph) if t < .5 else .7 * math.exp(-(t - .5) * 6.5))
    mid, bars, done = h / 2, "", ""
    for i in range(n):
        t = i / (n - 1)
        grain = .70 + .18 * math.sin(i * 2.17 + ph) + .12 * math.sin(i * 5.3 + ph * 2)
        a = max(1.2, env(t) * grain * (h / 2 - 1))
        x = (i + .5) * w / n
        seg_ = f"M{x:.1f} {mid - a:.1f}V{mid + a:.1f}"
        if played is not None and t <= played:
            done += seg_
        else:
            bars += seg_
    st = 'fill="none" stroke-width="1.600" stroke-linecap="round"'
    out = f'<path d="{bars}" {st} stroke="var(--f3)"{" opacity=" + chr(34) + ".6" + chr(34) if played is not None else ""}></path>'
    if played is not None:
        out += f'<path d="{done}" {st} stroke="var(--ac)"></path><path d="M{played * w:.1f} 0V{h}" stroke="var(--ac)" stroke-width="1.500"></path>'
    for p, t in marks:
        x, tw = p * w, len(t) * 5.8
        an, tx = ("start", 0) if x < tw / 2 else ("end", w) if x > w - tw / 2 else ("middle", x)
        out += f'<path d="M{x:.1f} 0V{h + 3}" stroke="var(--fg)" stroke-width="1" stroke-dasharray="2 2"></path><text x="{tx:.1f}" y="{h + 14}" text-anchor="{an}">{t}</text>'
    hh = h + (16 if marks else 0)
    aria = "Sound wave" + (f", {round(played * 100)} percent played" if played is not None else "") + (". Marks: " + ", ".join(t for _, t in marks) if marks else "")
    return f'<svg class="wvx" width="{w}" height="{hh}" viewBox="0 0 {w} {hh}" role="img" aria-label="{esc(aria)}">{out}</svg>'


# ---------------------------------------------------------------- adopted tools and what follows a save
def frame3d(inner, *, stats="", tools="", grid=True, gizmo=True, h=None):
    """A 3D view on a dark surround. inner (a pic) fills it. stats: text bottom left. tools: ib() buttons, stacked top left.
    h: pixels; None fills the height of its parent (which must be a flex column or have a height)."""
    gd = ""
    if grid:
        ln = "".join(f"M{500 + i * 34} 0L{500 + i * 210} 200" for i in range(-14, 15)) + "".join(f"M0 {y}H1000" for y in (4, 12, 23, 38, 58, 86, 126, 182))
        gd = f'<svg class="gd" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true"><path d="{ln}" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="1" vector-effect="non-scaling-stroke"></path></svg>'
    gz = ""
    if gizmo:
        t = 'font-family="Inter,system-ui" font-size="9" font-weight="600" text-anchor="middle" fill="#17191c"'
        gz = ('<svg class="gz" width="56" height="56" viewBox="0 0 56 56" role="img" aria-label="Axes: X, Y, Z"><circle cx="28" cy="28" r="27" fill="#17191c" fill-opacity=".45"></circle>'
              '<g stroke-width="2" stroke-linecap="round"><path d="M28 30L46 36" stroke="#ee6a70"></path><path d="M28 30L12 38" stroke="#8fc65a"></path><path d="M28 30V11" stroke="#6aa5f8"></path></g>'
              f'<circle cx="46" cy="36" r="6" fill="#ee6a70"></circle><circle cx="12" cy="38" r="6" fill="#8fc65a"></circle><circle cx="28" cy="11" r="6" fill="#6aa5f8"></circle>'
              f'<text x="46" y="39.300" {t}>X</text><text x="12" y="41.300" {t}>Y</text><text x="28" y="14.300" {t}>Z</text></svg>')
    st = f'<div class="stx">{stats}</div>' if stats else ""
    tl = f'<div class="tls" role="toolbar" aria-label="View" aria-orientation="vertical">{tools}</div>' if tools else ""
    return f'<div class="f3d dks" style="{f"height:{h}px" if h else "flex:1;height:100%"}"><div class="in">{inner}</div>{gd}{gz}{st}{tl}</div>'


_TOOLIC = {"Blender": "cube", "Blockbench": "cube", "Godot": "map", "Krita": "brush", "Material": "layers", "Pixelorama": "grid", "SVG-Edit": "image", "Excalidraw": "image",
           "Storyboard": "film", "Dialogue": "chat", "Signal": "music", "AudioMass": "waveform", "jsfxr": "waveform"}


def tool(name, file, body, *, who="you", waits="", state="", tools="", dark=True, h=None):
    """An adopted program shown in place: one strip that says which program, which file and who is editing, then the program itself.
    name: with its version, "Blender 5.3". who: "you", or the people key of the one agent that is editing.
    waits (only with "you"): who waits for the file, a people key or words. state: short text. tools: ib() buttons. dark: the program's own theme.
    h: pixels; None fills the height of its parent (a flex column)."""
    m = re.match(r"(.*?)\s+(\d.*)$", name)
    nm, ver = (m.group(1), m.group(2)) if m else (name, "")
    if who == "you":
        w_ = waits
        if waits in PEOPLE:
            r = PEOPLE[waits][0]
            w_ = "the " + r[0].lower() + r[1:]
        editing = f'<span class="who" role="status"><i></i><span>You are editing{f"<span> · {w_} waits</span>" if w_ else ""}</span></span>'
    else:
        editing = f'<span class="who" role="status">{av(who, True, live=True)}<span>{PEOPLE[who][0]} is editing</span></span>{btn("Take Over", "sc", small=True)}'
    st = f'<span class="el">{state}</span>' if state else ""
    ver_ = f"<span>{ver}</span>" if ver else ""
    return (f'<section class="tool" style="{f"height:{h}px;flex:none" if h else "flex:1"}" aria-label="{esc(name)}, {esc(file)}"><div class="tsr">{ic(_TOOLIC.get(nm.split()[0], "layers"), 14)}<b>{nm}</b>{ver_}'
            f'<span class="tvd"></span><span class="mono el">{file}</span><span class="tvd"></span>{editing}<span class="grow"></span>{st}{f"<span class={chr(34)}row{chr(34)} style={chr(34)}gap:2px{chr(34)}>{tools}</span>" if tools else ""}</div>'
            f'<div class="tbd {"dks" if dark else "lts"}">{body}</div></section>')


_CHN = {"pass": ("check", "color:var(--ok)", "Passed", ""), "fail": ("x", "color:var(--dg)", "Failed", "ft"), "none": ("minus", "color:var(--f3)", "Did not run", "no"),
        "run": ("spin", "color:var(--ac)", "Running", ""), "wait": ("clock", "color:var(--f3)", "Waiting", "no")}


def chain(steps):
    """What happened after a save. steps: (label, state, note) with state pass | fail | none | run | wait; the note may be left out.
    The usual labels: Saved, Exported, Checked, Imported, In the game."""
    out = ""
    for i, stp in enumerate(steps):
        lab, state = stp[0], stp[1]
        note_ = stp[2] if len(stp) > 2 else ""
        icon, col, word, c = _CHN[state]
        said = f'<span class="nt">{note_}</span>' if note_ else ('<span class="nt">Did not run</span>' if state == "none" else "")
        arrow = f'<span class="ar">{ic("right", 12)}</span>' if i < len(steps) - 1 else ""
        out += f'<li title="{esc(lab)}: {word}">{ic(icon, 14, col)}<span class="{c}">{lab}</span><span class="sr">{word}</span>{said}{arrow}</li>'
    return f'<ul class="chn" aria-label="After the save">{out}</ul>'


def free(why):
    """Marks a container whose uneven lines are meant, for the alignment checker: f'<div {free("a chart")}>'."""
    return f'data-al="free: {esc(why)}"'


def lines(rows, w=None, *, gap=5, style=""):
    """Lines that begin with a mark or a chip. The words start at the same x on every line.
    rows: (mark, words) or (mark, words, right), all ready-made markup. The first column is as wide as its widest mark;
    w (pixels) fixes it, so that lists standing side by side in different cards agree."""
    three = any(len(r) > 2 for r in rows)
    out = "".join(f'<span class="l1">{r[0]}</span><span class="l2">{r[1]}</span>' + (f'<span class="l3">{r[2] if len(r) > 2 else ""}</span>' if three else "") for r in rows)
    col = f"{w}px" if w else "max-content"
    return f'<div class="lns" style="grid-template-columns:{col} minmax(0,1fr){" max-content" if three else ""};row-gap:{gap}px;{style}">{out}</div>'


def results(rows, w=None, *, gap=5, style=""):
    """Results in words. rows: (state, words), (state, words, chip) or (state, words, chip, right): state pass | fail | none,
    chip the text of the chip when it says more ("Passed, 41"). w=84 fits every plain chip, w=96 also "Passed, 41"."""
    return lines([(verdict(r[0], r[2] if len(r) > 2 else None), r[1], *r[3:4]) for r in rows], w, gap=gap, style=style)


def icon_lines(rows, w=None, *, gap=5, style=""):
    """Lines that begin with an icon. rows: (icon, words), (icon, words, colour) or (icon, words, colour, right). colour: a token, "var(--ok)"."""
    return lines([(ic(r[0], 14, f"color:{(r[2] if len(r) > 2 else '') or 'var(--f2)'}"), r[1], *r[3:4]) for r in rows], w, gap=gap, style=style)


_MKS = {"yes": "yes", "no": "no", "not yet": "not yet"}


def marks(items, *, words=False, reasons="beside", label="Where it runs"):
    """A row of small icons that answer yes, no or not yet, each with a tooltip and an accessible name.
    items: (icon, name, state) or (icon, name, state, reason), state yes | no | "not yet".
    no is muted and struck through, not yet is muted in a dashed outline. words=True writes the name beside each icon.
    reasons: the given reasons as text, "beside" the icons, "below" them, or "" for the tooltip only."""
    out, why = "", []
    for it in items:
        icon, name, st = it[:3]
        r = it[3] if len(it) > 3 else ""
        full = esc(f"{name}: {_MKS[st]}" + (f". {r}" if r else ""))
        if r:
            why.append(f"<span>{name}: {r}</span>")
        strike = '<svg class="x" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path class="h" d="M7.500 20.500l13-13"></path><path d="M7.500 20.500l13-13"></path></svg>' if st == "no" else ""
        nm = f'<span class="nm" aria-hidden="true">{name}</span>' if words else ""
        out += f'<li class="{st.replace("not yet", "yet")}"><span class="bx" role="img" aria-label="{full}" title="{full}">{ic(icon, 16)}{strike}</span>{nm}</li>'
    rs = f'<span class="rs">{"".join(why)}</span>' if (why and reasons) else ""
    return f'<div class="mks{" bl" if reasons == "below" else ""}"><ul aria-label="{esc(label)}">{out}</ul>{rs}</div>'


STATES = ("Stand-in", "Rough", "Finished", "Accepted")


def state(word, words=True):
    """How far a thing is: Stand-in, Rough, Finished or Accepted, as four small steps and the word.
    words=False draws the steps alone; the word is then the tooltip and the accessible name."""
    n = STATES.index(word) + 1
    q = '<span class="q" aria-hidden="true">' + "".join(f'<i class="{"f" if i < n else ""}"></i>' for i in range(4)) + "</span>"
    c = "stm ac" if word == "Accepted" else "stm"
    if words:
        return f'<span class="{c}" title="Step {n} of 4: {word}">{q}{word}</span>'
    return f'<span class="{c}" role="img" aria-label="{word}, step {n} of 4" title="{word}, step {n} of 4">{q}</span>'


def verdict(state, text=None):
    """The only three result words: pass Passed, fail Failed, none Did not run. text replaces the word only to add to it ("Passed, 3 of 3")."""
    icon, _, word, _ = _CHN[state]
    if state not in ("pass", "fail", "none"):
        raise ValueError(f"verdict: {state!r} is not a result")
    return f'<span class="vdt {state}">{ic(icon, 12)}{text or word}</span>'


def S(name, title, html, row, w=1440, h=900, draft=False):
    """Declare one screen. name: the file stem, unique, letters and digits. row: a row id from build.py.
    draft: built, checked and shot, but not on the canvas and not in out/project."""
    return dict(name=name, title=title, html=html, row=row, w=w, h=h, draft=draft)
