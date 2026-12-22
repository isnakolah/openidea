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
)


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
.fl{flex:none;display:flex;align-items:center;gap:8px;padding:8px 12px 2px;font-size:12px;color:var(--f2);white-space:nowrap;min-height:34px}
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
.ch{height:41px;flex:none;display:flex;align-items:center;gap:6px;padding:0 6px 0 12px}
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
.dl{display:flex;align-items:flex-start;gap:5px;font-size:11px;line-height:16px;color:var(--f2);flex-wrap:wrap}.dl svg,.dl .av{margin-top:1px}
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

# ---------------------------------------------------------------- the two sample projects
TFT = dict(name="Table for Two", ini="TT", color="#2c6e78", wash="#2c6e7838", surface=("globe", "Browser"), run=("Web app", ":5173"), slug="table-for-two",
           stage=(4, "Build", 9), host="atlas")
COIN = dict(name="Coin Run", ini="CR", color="#8a5f1c", wash="#a8792c38", surface=("pad", "Game"), run=("Game", None), slug="coin-run",
            stage=(2, "Prototype", 9), host=None)

PEOPLE = {
    "L": ("Lead", "L"), "B1": ("Builder 1", "B1"), "B2": ("Builder 2", "B2"), "B3": ("Builder 3", "B3"),
    "T1": ("Tester 1", "T1"), "T2": ("Tester 2", "T2"), "D": ("Designer", "D"), "D2": ("Designer 2", "D2"), "A": ("Architect", "A"),
    "R": ("Reviewer", "R"), "You": ("You", "You"), "F": ("Factory", ""),
}


def esc(t):
    return _html.escape(t, quote=True)


def av(k, small=False, live=False):
    name, ini = PEOPLE[k]
    # the role is the colour: Lead blue, Testers green, specialists outlined, Builders plain
    role = " rl" if k == "L" else " rt" if k.startswith("T") else " rs" if k in ("D", "D2", "A", "R") else ""
    c = "av" + role + (" s" if small else "") + (" you" if k == "You" else "") + (" sys" if k == "F" else "") + (" live" if live else "")
    inner = ic("bolt", 11) if k == "F" else (ini if k != "You" else "Y")
    return f'<span class="{c}" role="img" aria-label="{name}" title="{name}">{inner}</span>'


def avs(keys):
    return '<span class="avs">' + "".join(av(k, True) for k in keys) + "</span>"


def at(name):
    """A mention. name as written in the message: Builder-1, Tester, Lead."""
    return f'<span class="at">@{name}</span>'


def ib(icon, label, on=False, size=28, extra=""):
    c = "ib" + (" s24" if size == 24 else "") + (" on" if on else "")
    p = ' aria-pressed="true"' if on else ""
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
def tabs(on, files=(), stage_marker=True, project=None):
    """The tab row of the main area. on: work | plan | result | a file name. files: (name, modified) pairs.
    Work, Plan and the result tab are always first; the stage marker is always last."""
    pj = project or CUR["p"]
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


CUR = {"p": TFT}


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
          "hold.ts": ["src", "payments", "rules"], "TablePlan.tsx": ["src", "staff"], "planMath.ts": ["src", "staff"], "Coin.cs": ["scripts"], "ScoreKeeper.cs": ["scripts"]}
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
    n = sum(int(x) for x in re.findall(r'(\d+) (?:building|testing)', factory))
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
        news = f'<a class="it nw" href="Decision.dc.html">{ic("warn", 14)}<b>Needs you</b><span>{needs} decision{"s" if needs > 1 else ""}</span></a>'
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
        parts = [f'<button class="it">{(ic(icon, 14) if icon and i == len(crumbs) - 1 else "")}{c}</button>' for i, c in enumerate(crumbs)]
        where_ = f'<nav class="crm" aria-label="Where">{sep.join(parts)}</nav>'
        if leaf and "." in leaf and ":" not in leaf:
            lang = _LANG.get(leaf.rsplit(".", 1)[-1])
            ct = f'<button class="it num" aria-label="Line and column">{caret}</button>' if caret else ""
            file_ = ct + (f'<button class="it" aria-haspopup="dialog" title="This file">{lang}</button>' if lang else "")
    return hs, fs, rs, news, where_, file_


def app(main, right="", *, left="", branch="main", worktree=False, places="", theme="light", small=False, right_on="lead",
        left_on=None, host="default", lost=False, factory="Factory running · 3 building · 2 testing · 1 needs you",
        res="CPU 5 of 8 · Memory 11 of 16 GB · Disk 18 of 40 GB · $21 of $60", below="", overlay="", project=True, needs=1,
        sample="Sample project · design idea, not built", run=None, port="default", crumbs=None, caret=None):
    """One IDE window. main: tabs() + content. right: a panel(). below: stepline() under the work area.
    places: place() markup for the title bar. right_on: lead | task | team | comments | None.
    host 'default' uses the project's host; None means this Mac; lost=True shows a lost connection."""
    pj = CUR["p"]
    h = pj.get("host") if host == "default" else host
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


def S(name, title, html, row, w=1440, h=900):
    """Declare one screen. name: the file stem, unique, letters and digits. row: a row id from build.py."""
    return dict(name=name, title=title, html=html, row=row, w=w, h=h)
