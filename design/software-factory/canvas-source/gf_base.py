"""Shared chrome for the Game factory screens: tokens, icons, the workbench shell."""
import html, re

IMG = dict(
    narrows="/_blob/6e29efde56d7f0f2e63168179ffdc6e6",
    grey="/_blob/e92a56a823c9d6884d6efc1dc5c5ebf8",
    home="/_blob/95977ba71186021f21a5f1533fc184b2",
    homen="/_blob/32a48e8d50c618fe8873bee817093b46",
    gull="/_blob/a6ab01b8a29a2275a5ce717fd5e5bd83",
    map="/_blob/36ab5b56a211c40ae3aa7f47a34d4ed7",
    lit="/_blob/599e042719b47ae6577141f80a475e06",
    out="/_blob/a8dfc133c585d5944fbe61ed7c3255fa",
)

P = dict(
    play="M4.5 3 12.5 8l-8 5Z", stop="M4 4h8v8H4Z",
    restart="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3", pause="M5.5 3.5v9M10.5 3.5v9",
    check="M3 8.500 6.500 12 13 4.500", chev="M4.5 6.5 8 10l3.5-3.5", right="M6.5 4.5 10 8l-3.5 3.5",
    search="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10ZM11 11l3.5 3.5",
    gear="M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
    folder="M1.5 4a1 1 0 0 1 1-1h3.2l1.5 1.7h6.3a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z",
    commit="M1 8h4M11 8h4M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    term="M2 3h12v10H2ZM4.5 6l2 2-2 2M8.5 10h3", warn="M8 1.8 15 14H1ZM8 6v4M8 12h.01",
    lock="M4 7.5h8v6H4ZM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5",
    point="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
    send="M8 13V3M4 7l4-4 4 4", clock="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 4.5V8l2.5 1.5",
    pad="M3.5 5h9a2.5 2.5 0 0 1 2.4 3l-.7 3.2a1.6 1.6 0 0 1-2.8.6L10.2 10H5.8l-1.2 1.8a1.6 1.6 0 0 1-2.8-.6L1.1 8a2.5 2.5 0 0 1 2.4-3ZM5 7v2M4 8h2M11 7.5h.01M12 8.8h.01",
    doc="M3.5 1.5h6l3 3v10h-9ZM5.5 7h5M5.5 9.5h5M5.5 12h3", chat="M2.5 3h11v8h-6l-3 2.5V11h-2Z",
    x="M4 4l8 8M12 4l-8 8", undo="M3 7h6.5a3.5 3.5 0 0 1 0 7H6M3 7l3-3M3 7l3 3",
    film="M2.5 3.5h11v9h-11ZM6.5 6v4l3.5-2Z", gauge="M2.5 11.5a5.5 5.5 0 1 1 11 0M8 11.5l2.5-4",
    spin="M8 2.5a5.5 5.5 0 0 1 5.5 5.5", note="M2.5 3h11v8h-6l-3 2.5V11h-2ZM5 6h6M5 8.5h4",
    globe="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM2 8h12M8 2c2.2 2 2.2 10 0 12M8 2c-2.2 2-2.2 10 0 12", back="M9.5 4 5.500 8l4 4",
    board="M2 2.5h3.5v11H2ZM6.25 2.5h3.5v7h-3.5ZM10.5 2.5H14v9h-3.5Z", user="M8 8a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 8 8ZM2.5 14a5.5 5.5 0 0 1 11 0", expand="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3",
    sides="M8 2v12M5 5.5 2.5 8 5 10.5M11 5.5 13.5 8 11 10.5", flag="M4 14V2.5h8l-2 3 2 3H4",
)


def ic(n, s=16, c=""):
    st = f' style="flex:none;{c}"' if c else ' style="flex:none"'
    cls = ' class="spin"' if n == "spin" else ""
    return (f'<svg{cls} width="{s}" height="{s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" '
            f'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"{st}>'
            f'<path d="{P[n]}"></path></svg>')


CSS = """
body{margin:0}
a{color:inherit;text-decoration:none}a:hover{color:inherit}
button{font:inherit;color:inherit;border:0;background:none;padding:0;cursor:default;text-align:left}
input,textarea{font:inherit;color:inherit}
h1,h2,h3,p{margin:0;font-size:inherit;font-weight:inherit}
:focus-visible{outline:2px solid #3871e1;outline-offset:1px}
.app{--fr:#e9eaee;--is:#fff;--el:#f7f8f9;--hv:#00000012;--sel:#d0dffe;--bd:#e9eaee;--ce:#d1d3d9;--fg:#000;--f2:#5f6269;--ac:#3871e1;--lk:#2f5eb9;--dg:#b8434d;--wn:#8f5a04;--ok:#2c784b;--tb:#e3ebfe;--tbb:#a7c5ff;--bwn:#fff6e9;--bdwn:#f4cd9a;--wash:#a8792c38;--sh:0 6px 20px rgba(0,0,0,.12);display:flex;flex-direction:column;background:radial-gradient(600px 300px at 0 0,var(--wash),transparent),var(--fr);color:var(--fg);font:400 13px/1.4 Inter,system-ui,-apple-system,sans-serif;overflow:hidden}
.app.dark{--fr:#26282c;--is:#191a1c;--el:#212326;--hv:#ffffff17;--sel:#2a4371;--bd:#2b2d31;--ce:#40434a;--fg:#dfe1e5;--f2:#9fa2a8;--lk:#71a1fe;--dg:#f57e84;--wn:#d59637;--ok:#6db083;--tb:#233558;--tbb:#2e4d89;--bwn:#44321d;--bdwn:#694820;--sh:0 6px 20px rgba(0,0,0,.45)}
.app{position:relative}
.app,.app *{box-sizing:border-box}
.mt{height:4px;border-radius:2px;background:var(--ce);overflow:hidden}.mt i{display:block;height:100%;background:var(--f2)}
.bw{flex:1;min-height:0;display:grid;grid-template-columns:repeat(5,1fr);gap:10px;padding:6px 12px 12px;overflow:hidden}
.bc{min-width:0;display:flex;flex-direction:column;gap:8px}
.bh{display:flex;align-items:baseline;gap:6px;height:24px;font-weight:600;white-space:nowrap}
.bh span{font-weight:400;font-size:11px;color:var(--f2)}
.kc{border-radius:8px;background:var(--el);overflow:hidden;display:flex;flex-direction:column;color:var(--fg)}
.kc img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block}
.kx{padding:8px 10px;display:flex;flex-direction:column;gap:3px;font-size:12px;line-height:17px}
.kx b{font-size:13px;font-weight:600}
.kw{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--f2)}
.kc.you{background:var(--is);outline:1px solid var(--ac);outline-offset:-1px}
.kc.sel{outline:2px solid var(--ac);outline-offset:-2px}
a.kc:hover{color:var(--fg);background:var(--hv)}
.av{width:18px;height:18px;border-radius:4px;background:var(--ce);color:var(--fg);font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.hl{display:flex;gap:8px;align-items:flex-start;font-size:12px;line-height:17px}.hl b{font-weight:600}
.grow{flex:1}.row{display:flex;align-items:center;gap:8px}.col{display:flex;flex-direction:column}
.m{color:var(--f2)}.s{font-size:12px}.t{font-size:11px}.b{font-weight:600}.nw{white-space:nowrap}
.lk{color:var(--lk)}.lk:hover{color:var(--lk);text-decoration:underline}
.mono{font-family:"JetBrains Mono",ui-monospace,Menlo,monospace;font-size:12px}
.tb{height:40px;flex:none;display:flex;align-items:center;gap:8px;padding:0 8px 0 14px}
.tl{display:flex;gap:8px;margin-right:8px}.tl i{width:12px;height:12px;border-radius:50%}
.w{display:flex;align-items:center;gap:6px;height:30px;padding:0 8px;border-radius:6px}
.w:hover,.ib:hover,.tab:hover,.gh:hover,.sb:hover,.chip.c:hover{background:var(--hv)}
.pj{width:20px;height:20px;border-radius:4px;background:#8a5f1c;color:#fff;font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center}
.ib{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:6px;color:var(--f2);flex:none}
.rail{display:flex;align-items:center;gap:2px}
.st{display:flex;align-items:center;gap:5px;height:26px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap}
a.st:hover{background:var(--hv);color:var(--fg)}
.st.cur{background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);color:var(--fg);font-weight:600}
.st i{width:6px;height:6px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2)}
.gate{width:1px;height:16px;background:var(--ce);margin:0 6px}
.cnt,.mini{display:none}
.sg{margin-left:auto;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap}
.sg:hover{background:var(--hv)}.sg b{color:var(--fg);font-weight:600}
.sg .ds{display:flex;align-items:center;gap:4px}
.sg .d{width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2)}
.sg .d.dn{background:var(--f2);box-shadow:none}.sg .d.cu{background:var(--ac);box-shadow:none}
.sg .gt{width:1px;height:12px;background:var(--ce);margin:0 2px}
.pp{display:flex;align-items:center;gap:3px;font-size:11px;color:var(--f2)}
.pp i{width:10px;height:4px;border-radius:2px;box-shadow:inset 0 0 0 1px var(--f2);flex:none}
.pp i.p{background:var(--ok);box-shadow:none}.pp i.w{background:var(--wn);box-shadow:none}.pp span{margin-left:3px}
.kf{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--f2);margin-top:2px}
.kt{align-self:flex-start;font-size:11px;font-weight:600;line-height:16px;padding:0 5px;border-radius:4px;background:var(--ce);color:var(--fg)}
.wl{display:flex;gap:3px;margin-left:auto;align-self:center}
.wl i{width:6px;height:6px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2)}.wl i.f{background:var(--f2);box-shadow:none}
.gs{border-radius:8px;border:1px dashed var(--ce);padding:7px 10px;font-size:12px;line-height:17px;color:var(--f2)}
.gs b{color:var(--fg);font-weight:600}
.fl{flex:none;display:flex;align-items:center;gap:8px;padding:10px 12px 2px;font-size:12px;color:var(--f2);white-space:nowrap}
.fl b{color:var(--fg);font-weight:600}.fl .dot{width:8px;height:8px;border-radius:50%;background:var(--ok)}
.kn{color:var(--f2);font-weight:400;margin-right:5px}
.ru{border-radius:8px;background:var(--el);padding:10px;display:flex;flex-direction:column;gap:5px;font-size:12px;line-height:17px}
.ru b{font-weight:600}
.sz{font-size:11px;font-weight:600;line-height:16px;padding:0 6px;border-radius:4px;flex:none}
.sz1{color:var(--ok);background:color-mix(in srgb,var(--ok) 13%,transparent)}
.sz2{color:var(--wn);background:color-mix(in srgb,var(--wn) 13%,transparent)}
.sz3{color:var(--dg);background:color-mix(in srgb,var(--dg) 12%,transparent)}
.rc{display:flex;gap:8px;font-size:12px;line-height:17px}.rc span:first-child{color:var(--f2);width:36px;flex:none}
.bd{flex:1;min-height:0;display:flex;gap:6px}
.sp{width:52px;flex:none;display:flex;flex-direction:column;align-items:center;gap:4px;padding:2px 0 4px}
.sb{width:44px;padding:5px 0 4px;border-radius:6px;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:11px;color:var(--f2)}
.sb.on,.sb.on:hover{background:var(--ac);color:#fff}
.isl{background:var(--is);border-radius:10px;display:flex;flex-direction:column;overflow:hidden;min-width:0}
.gm{flex:1}.cp{width:340px;flex:none}
.tabs{height:38px;flex:none;display:flex;align-items:center;gap:4px;padding:0 6px;border-bottom:1px solid var(--bd)}
.tab{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;color:var(--f2);white-space:nowrap}
.tab.on{background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);color:var(--fg)}
.gtb{height:36px;flex:none;display:flex;align-items:center;gap:6px;padding:0 8px;font-size:12px;white-space:nowrap}
.stage{position:relative;flex:1;min-height:0;overflow:hidden;background:#101114}
.fill{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 25%;display:block}
.pill{position:absolute;display:flex;align-items:center;gap:6px;background:#191a1ce6;color:#fff;border-radius:6px;padding:4px 10px;font-size:12px;white-space:nowrap}
a.pill:hover,button.pill:hover{background:#000;color:#fff}
.pin{position:absolute;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:6px;background:var(--ac);color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px #fff}
.mk{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:4px;background:#191a1ce6;color:#fff;display:flex;align-items:center;justify-content:center}
.bar{flex:none;display:flex;align-items:center;gap:16px;padding:12px 14px;border-top:1px solid var(--bd);min-height:104px}
.bar.stop{background:var(--bwn);border-top-color:var(--bdwn)}
.need{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--lk)}
.bar.stop .need{color:var(--wn)}.bar.none .need{color:var(--f2)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ac);flex:none}
.q{margin:2px 0 4px;font-size:15px;font-weight:600}
.rec{font-size:12px;line-height:17px;color:var(--f2);max-width:620px;text-wrap:pretty}
.rec b{color:var(--fg);font-weight:600}.bar.stop .rec{color:var(--fg)}
.acts{display:flex;flex-direction:column;align-items:flex-end;gap:10px;flex:none}
.chips{display:flex;gap:8px;justify-content:flex-end}
.chip{display:inline-flex;align-items:center;gap:5px;height:22px;border-radius:6px;font-size:12px;color:var(--f2);white-space:nowrap}
.chip.c{padding:0 6px}.bar.stop .chip{color:var(--fg)}
.btns{display:flex;gap:8px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;min-width:72px;padding:0 16px;border-radius:4px;white-space:nowrap;font-size:13px}
.p,a.p:hover{background:var(--ac);color:#fff}a.p:hover,button.p:hover{filter:brightness(.92)}
.sc{background:var(--is);color:var(--fg);box-shadow:inset 0 0 0 1px var(--ce)}a.sc:hover,button.sc:hover{background:var(--el);color:var(--fg)}
.gh{color:var(--f2);padding:0 8px;min-width:0}.sm{height:24px;padding:0 8px;font-size:12px;min-width:0}
.line{flex:none;height:104px;display:flex;gap:12px;padding:8px 12px;border-top:1px solid var(--bd)}
.lg{display:flex;flex-direction:column;gap:4px;min-width:0}.lg:first-child{flex:none;min-width:236px}
.ll{display:flex;gap:8px;font-size:11px;line-height:15px;color:var(--f2);white-space:nowrap}
.lt{display:flex;gap:8px;min-width:0}
.vt{width:92px;flex:none;display:flex;flex-direction:column;gap:2px;font-size:11px;color:var(--f2);border-radius:4px}
.vt img{width:92px;height:52px;object-fit:cover;border-radius:4px;display:block}
.vt span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:15px}
.vt.on img{outline:2px solid var(--ac);outline-offset:1px}.vt.on span{color:var(--fg);font-weight:600}
.vt.off img{opacity:.35}
.wt{flex:1 1 0;min-width:0;height:69px;border-radius:6px;background:var(--el);padding:7px 9px;display:flex;flex-direction:column;gap:3px;overflow:hidden}
.wt b{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wt span{font-size:11px;line-height:15px;color:var(--f2)}
.wt.you{background:var(--is);box-shadow:inset 0 0 0 1px var(--ac)}
.wt.stuck{background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn)}.wt.stuck span{color:var(--fg)}
a.wt:hover{color:var(--fg);box-shadow:inset 0 0 0 1px var(--ce)}a.wt.you:hover{box-shadow:inset 0 0 0 2px var(--ac)}
.lgate{width:1px;background:var(--bd);margin:2px 0}
.wr{display:flex;align-items:center;gap:6px;min-width:0}.wr b{flex:1;min-width:0;color:var(--fg)}
.trk{display:flex;gap:3px;flex:none}.trk i{width:6px;height:6px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2)}
.trk i.f{background:var(--f2);box-shadow:none}.wt.you .trk i.f{background:var(--ac)}.wt.stuck .trk i.f{background:var(--wn)}
.lg.now{flex:none}
.nt{width:216px;height:69px;border-radius:6px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ac);padding:6px 9px;display:flex;flex-direction:column;gap:2px}
.nt b{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nt>span{font-size:11px;line-height:15px;color:var(--f2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nt .rd{font-size:11px;color:var(--f2);flex:none}
.nt .tg{height:20px;align-self:flex-start;margin-top:1px;overflow:hidden}.nt .tg>*{font-size:11px;padding:0 8px}
.vn{font-style:normal;font-weight:600;color:var(--fg);margin-right:4px}
.pin.done{background:var(--ok)}
.ch{height:40px;flex:none;display:flex;align-items:center;gap:6px;padding:0 6px 0 12px}
.cb{flex:1;min-height:0;overflow:hidden;padding:4px 14px 10px;display:flex;flex-direction:column;gap:10px;line-height:1.45}
.me{align-self:flex-end;max-width:88%;background:var(--sel);border-radius:8px;padding:6px 10px}
.res{display:flex;gap:8px;align-items:center;font-size:12px;line-height:16px}
.res img{width:64px;height:36px;object-fit:cover;border-radius:4px;flex:none}
.hd{font-size:11px;font-weight:600;color:var(--f2);margin-top:2px}
.lock{display:flex;gap:6px;font-size:11px;line-height:15px;color:var(--f2);padding:0 14px 8px}
.cmp{margin:0 10px 10px;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:8px 6px 6px 10px;display:flex;flex-direction:column;gap:4px}
.cmp textarea{border:0;background:none;resize:none;height:36px;padding:0;width:100%;outline-offset:4px;display:block}
textarea::placeholder,input::placeholder{color:var(--f2);opacity:1}
.sbz{height:32px;flex:none;display:flex;align-items:center;gap:16px;padding:0 14px;font-size:12px;color:var(--f2);white-space:nowrap}
.tg{display:inline-flex;height:24px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);overflow:hidden}
.tg>*{display:flex;align-items:center;padding:0 10px;font-size:12px;color:var(--f2)}.tg>.on{background:var(--tb);color:var(--fg);box-shadow:inset 0 0 0 1px var(--tbb);border-radius:6px}
.tbl{width:100%;border-collapse:separate;border-spacing:0;overflow:clip}
.tbl th,.tbl td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--bd);font-weight:400;vertical-align:top}
.tbl thead th{color:var(--f2);font-size:12px}.tbl tbody tr:last-child>*{border-bottom:0}
.note{display:flex;align-items:center;gap:8px;padding:6px 12px;font-size:12px;background:var(--bwn);border-bottom:1px solid var(--bdwn)}
@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}
.spin{animation:spin 1.1s linear infinite}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
@media (max-width:1180px){.sg .ds,.sg .so{display:none}.cp{width:300px}}
.stage :focus-visible{outline-color:#fff}
.pane{flex:1;min-height:0;overflow:hidden;padding:20px 24px;display:flex;gap:32px}
.lab{font-size:11px;font-weight:600;color:var(--f2);margin-bottom:4px}
.sec{margin-bottom:16px}
.opt{flex:1;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);padding:10px 12px;display:flex;flex-direction:column;gap:4px;font-size:12px;line-height:17px}
.opt.pick{box-shadow:inset 0 0 0 1px var(--ac)}
.tag{font-size:11px;color:var(--lk);font-weight:600}
.pop{position:absolute;width:264px;background:var(--el);color:var(--fg);border-radius:8px;box-shadow:var(--sh),inset 0 0 0 1px var(--ce);padding:10px;display:flex;flex-direction:column;gap:8px}
.fld{border-radius:4px;box-shadow:inset 0 0 0 1px var(--ce);background:var(--is);padding:6px 8px;border:0;width:100%;display:block;resize:none}
.thr{border-radius:8px;background:var(--el);padding:10px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}
.pinb{width:18px;height:18px;border-radius:4px;background:var(--ac);color:#fff;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:none}
.on2{background:var(--tb);box-shadow:inset 0 0 0 1px var(--tbb);color:var(--fg)}
input[type=checkbox]{accent-color:#3871e1;margin:0}
.app.sheet{padding:24px;overflow:visible}.app.sheet>.isl{flex:1}
"""

_C = [(".sp", "width:40px"), (".sb", "width:32px;padding:7px 0"), (".sb span", "display:none"), (".cp", "display:none"),
      (".line", "height:auto;padding:7px 12px"), (".line .lg", "display:none"), (".line .lgate", "display:none"),
      (".line .mini", "display:flex;align-items:center;gap:12px;font-size:12px;width:100%"),
      (".bar", "min-height:0;padding:10px 12px"), (".rec", "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%"),
      (".chips", "display:none"), (".xl", "display:none"), (".sbz .xs", "display:none"),
      (".sg .ds", "display:none"), (".sg .so", "display:none"),
      (".sg", "padding:0 4px")]
CSS += ("@media (max-width:1000px){" + "".join(".app %s{%s}" % c for c in _C) + "}\n"
        + "".join(".app.sm %s{%s}" % c for c in _C) + "\n")

STAGES = [("Idea", "Idea"), ("Plan", "Plan"), ("Prototype", "Prototype"), ("First level", "FirstLevel"),
          ("Production", "Production"), ("Playtest", "Playtest"), ("Polish", "Polish"),
          ("Release", "Release"), ("Live", "Live")]
GAME = dict(name="Lantern Tide", ini="LT", color="#8a5f1c", surface=("pad", "Game", "Main.dc.html"), work="Work.dc.html", plan="Plan.dc.html",
            stages=STAGES, shipped="In the game", comment="Comment on the game", people="players")
WEB = dict(name="Table for Two", ini="TT", color="#2c6e78", surface=("globe", "Browser", "WebApp.dc.html"), work="WebWork.dc.html", plan=None,
           stages=[("Idea", None), ("Plan", None), ("Prototype", None), ("First page", None), ("Build", "WebWork"), ("User test", None),
                   ("Polish", None), ("Release", None), ("Live", None)],
           shipped="In the app", comment="Comment on the page", people="customers")
K = dict(GAME)


def use(kind):
    K.clear()
    K.update(kind)


def rail(cur):
    out = []
    for i, (name, f) in enumerate(K["stages"]):
        if i == 4:
            out.append('<span class="gate" title="From here the product is being built, not searched for"></span>')
        if i < cur:
            out.append(f'<a class="st" href="{f}.dc.html">{ic("check", 12)}{name}</a>' if f else f'<span class="st">{ic("check", 12)}{name}</span>')
        elif i == cur:
            out.append(f'<a class="st cur" aria-current="step" href="{f}.dc.html">{name}</a>' if f else f'<span class="st cur" aria-current="step">{name}</span>')
        else:
            out.append(f'<span class="st"><i></i>{name}</span>')
    if cur >= 0:
        out.append(f'<span class="cnt">Stage {cur + 1} of 9</span>')
    return f'<nav class="rail" aria-label="Stages">{"".join(out)}</nav>'


def stagechip(cur):
    if cur < 0:
        return ""
    ds = []
    for i in range(len(K["stages"])):
        if i == 4:
            ds.append('<span class="gt"></span>')
        ds.append('<span class="d %s"></span>' % ("dn" if i < cur else "cu" if i == cur else ""))
    name = K["stages"][cur][0]
    return (f'<button class="sg" aria-label="Stage {cur + 1} of 9: {name}. Show all stages" title="Show all stages">'
            f'<span class="ds" aria-hidden="true">{"".join(ds)}</span><span><b>{name}</b><span class="so"> · stage {cur + 1} of 9</span></span>'
            + ic("chev", 14) + '</button>')


def sbtn(icon, label, on=False):
    c = "sb on" if on else "sb"
    p = ' aria-pressed="true"' if on else ""
    return f'<button class="{c}" aria-label="{label}"{p}>{ic(icon)}<span>{label}</span></button>'


WARN = []


def _tw(t, px):
    return len(re.sub(r"<[^>]+>", "", t)) * px


def _fit(q, rec, chips, btns):
    bw = sum(max(72, _tw(b[0], 6.9) + 32 + (20 if len(b) > 3 else 0)) if b[1] != "gh" else _tw(b[0], 6.9) + 16 for b in btns) + 8 * max(0, len(btns) - 1)
    cw = sum(_tw(c[1], 6.3) + 19 + (0 if len(c) < 3 else 0) for c in chips) + 10 * max(0, len(chips) - 1)
    left = 978 - 28 - 16 - max(bw, cw)
    lines = -(-_tw(rec, 6.15) // min(left, 620))
    if _tw(q, 8.3) > left or lines > 2:
        WARN.append(f"bar: left {left:.0f}px, q {_tw(q, 8.3):.0f}px, rec {lines:.0f} lines :: {q}")
    small = 808 - 24 - 16 - bw
    if _tw(q, 8.3) > small:
        WARN.append(f"small window: q {_tw(q, 8.3):.0f}px > {small:.0f}px :: {q}")


def bar(q, rec, chips=(), btns=(), kind="you", count=""):
    _fit(q, rec, chips, btns)
    """The one place the next step lives. kind: you | stop | none."""
    lab = {"you": '<span class="dot"></span>Needs you', "stop": ic("warn", 12) + "Stopped, needs you",
           "none": ic("check", 12) + "Nothing needs you"}[kind]
    if count:
        lab += f'<span style="font-weight:400;color:var(--f2)">{count}</span>'
    ch = "".join(
        ((f'<button class="chip c">{ic(c[0], 14)}{c[1]}</button>' if c[2] == "#" else f'<a class="chip c" href="{c[2]}">{ic(c[0], 14)}{c[1]}</a>') if len(c) > 2 else f'<span class="chip">{ic(c[0], 14)}{c[1]}</span>')
        for c in chips)
    bs = ""
    for b in btns:
        text, style, href = b[0], b[1], (b[2] if len(b) > 2 else None)
        icon = ic(b[3], 14) if len(b) > 3 else ""
        bs += (f'<a class="btn {style}" href="{href}">{icon}{text}</a>' if href
               else f'<button class="btn {style}">{icon}{text}</button>')
    acts = ""
    if ch or bs:
        chd = '<div class="chips">' + ch + "</div>" if ch else ""
        bsd = '<div class="btns">' + bs + "</div>" if bs else ""
        acts = '<div class="acts">' + chd + bsd + "</div>"
    cls = {"you": "bar", "stop": "bar stop", "none": "bar none"}[kind]
    return (f'<section class="{cls}" aria-label="What is needed from you"><div class="col grow" style="min-width:0">'
            f'<div class="need">{lab}</div><h1 class="q">{q}</h1><p class="rec">{rec}</p></div>{acts}</section>')


def vt(img, cap, cls="", href=None, alt=""):
    m = re.match(r"Version (\d+)\b(?!\.)", alt)
    num = f'<i class="vn">{m.group(1)}</i>' if m else ""
    inner = f'<img src="{IMG[img]}" alt="{alt}"><span>{num}{cap}</span>'
    c = f"vt {cls}".strip()
    return f'<a class="{c}" href="{href}">{inner}</a>' if href else f'<button class="{c}">{inner}</button>'


class T(str):
    """A tile's markup that also remembers what it was made from, so the line can draw the one being decided differently."""
    meta = None


STEPS = ["Not started", "Being built", "Being checked", "Waiting for you"]


def _step(state, cls, icon):
    s = state.lower()
    if cls == "you" or "waiting for you" in s:
        return 3
    if icon == "clock" or s.startswith("starts"):
        return 0
    if any(k in s for k in ("being played", "being checked", "played", "checked", "measured", "booked")):
        return 2
    return 1


def trk(n):
    return (f'<span class="trk" role="img" aria-label="Step {n} of 4: {STEPS[n]}" title="{STEPS[n]}">'
            + "".join(f'<i class="{"f" if k < n else ""}"></i>' for k in range(4)) + '</span>')


def wt(name, state, cls="", href=None, icon="spin", rnd=1):
    i = {"you": '<span class="dot" style="width:7px;height:7px"></span>', "stuck": ic("warn", 12)}.get(cls, ic(icon, 12) if icon else "")
    inner = (f'<div class="wr"><b>{name}</b>{trk(_step(state, cls, icon))}</div>'
             f'<span><span style="display:inline-flex;vertical-align:-1px;margin-right:4px">{i}</span>{state}</span>')
    c = f"wt {cls}".strip()
    out = T(f'<a class="{c}" href="{href}">{inner}</a>' if href else f'<div class="{c}">{inner}</div>')
    out.meta = dict(name=name, state=state, cls=cls, href=href, rnd=rnd)
    return out


def line(versions, works, made_note="", mini="", empty=""):
    if empty:
        return (f'<div class="line" aria-label="The line: versions and work being made"><div class="lg grow" style="justify-content:center">'
                f'<span class="s m">{empty}</span></div><div class="mini"><span class="m">{empty}</span></div></div>')
    now = next((x for x in works if getattr(x, "meta", None) and x.meta["cls"] == "you"), None)
    rest = [x for x in works if x is not now]
    nowh = ""
    if now:
        m = now.meta
        nm = f'<a href="{m["href"]}">{m["name"]}</a>' if m["href"] else m["name"]
        nowh = (f'<div class="lg now"><div class="ll">You are deciding</div><div class="nt"><div class="wr"><b>{nm}</b>'
                f'<span class="rd">Round {m["rnd"]}</span></div><span>{m["state"]}</span>'
                '<span class="tg" role="group" aria-label="Compare with the version before"><button aria-pressed="false">Before</button>'
                '<button class="on" aria-pressed="true">After</button></span></div></div><div class="lgate"></div>')
    if rest:
        w = "".join(rest)
    else:
        w = ('<div class="wt" style="justify-content:center"><span>'
             + ("Nothing else is being made right now." if now else "Nothing is being made right now.") + '</span></div>')
    return (f'<div class="line" aria-label="The line: versions and work being made">'
            f'<div class="lg"><div class="ll">{K["shipped"]} <span>click a version to play it</span></div><div class="lt">{"".join(versions)}</div></div>'
            f'<div class="lgate"></div>{nowh}'
            f'<div class="lg grow"><div class="ll">Being made<span class="grow"></span><span>{made_note}</span></div><div class="lt">{w}</div></div>'
            f'<div class="mini">{mini}<span class="grow"></span><a class="btn gh sm" href="Work.dc.html">Open the board</a></div></div>')


def claude(body, placeholder="Say what to change", pause=True, title="Claude"):
    pz = f'<button class="btn gh sm">{ic("pause", 14)}Pause work</button>' if pause else ""
    return (f'<aside class="isl cp" aria-label="{title}"><div class="ch"><h2 class="b grow">{title}</h2>{pz}'
            f'<button class="ib" aria-label="Earlier conversations">{ic("clock")}</button></div>'
            f'<div class="cb">{body}</div>'
            f'<div class="lock">{ic("lock", 12, "margin-top:1px")}<span>Always asks you first: spending money, publishing, signing, deleting, messaging {K["people"]}.</span></div>'
            f'<div class="cmp"><label class="t m" for="msg" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Message Claude</label>'
            f'<textarea id="msg" placeholder="{placeholder}"></textarea>'
            f'<div class="row"><button class="btn gh sm" style="margin-left:-6px">{ic("note", 14)}{K["comment"]}</button><span class="grow"></span>'
            f'<button class="ib" aria-label="Send">{ic("send")}</button></div></div></aside>')


def toolbar(state, label="", right="", mode="running"):
    if mode == "stopped":
        a = f'<button class="ib" aria-label="Run the game">{ic("play")}</button>'
    else:
        a = (f'<button class="ib" aria-label="Restart the game">{ic("restart")}</button>'
             f'<button class="ib" aria-label="Stop the game">{ic("stop")}</button>')
    sp = ic("spin", 14, "color:var(--f2)") if mode == "busy" else ""
    lb = f'<span class="m xl">{label}</span>' if label else ""
    return (f'<div class="gtb" role="toolbar" aria-label="Game">{a}{sp}<span class="b" role="status">{state}</span>{lb}'
            f'<span class="grow"></span>{right}<button class="ib xl" aria-label="Fill the window with the game">{ic("expand")}</button></div>')


def tabs(tab):
    def one(key, icon, label, href):
        if tab == key:
            return f'<span class="tab on">{ic(icon, 14, "color:var(--lk)")}{label}</span>'
        if not href:
            return f'<span class="tab">{ic(icon, 14)}{label}</span>'
        return f'<a class="tab" href="{href}">{ic(icon, 14)}{label}</a>'
    si, sl, sh = K["surface"]
    r = f'<span class="tab on">{ic("flag", 14, "color:var(--lk)")}Release</span>' if tab == "release" else ""
    return ('<div class="tabs">' + one("work", "board", "Work", K["work"]) + one("plan", "doc", "Plan", K["plan"])
            + one("game", si, sl, sh) + r + "\x00STAGE\x00</div>")


def gmain(tab, tb, stage, barh, lineh, banner=""):
    return f'{tabs(tab)}{tb}{banner}{stage}{barh}{lineh}'


def app(cur, main_inner, cl, theme="light", project=True, status="Sample project", spent="Spent $38 of $120",
        idea="Design idea, not built yet", sm=False, right="claude", space="CPU 5 of 8 · Memory 13 of 16 GB · Storage 18 of 40 GB", overlay=""):
    pj = (f'<button class="w"><span class="pj" style="background:{K["color"]}">{K["ini"]}</span>{K["name"]}' + ic("chev", 14, "color:var(--f2)") + "</button>"
          if project else '<span class="w b">OpenIDEA</span>')
    sp = (f'<span class="xs">{space}</span>' if space else "") + (f'<span class="xs">{spent}</span>' if spent else "")
    cls = "app" + (" dark" if theme == "dark" else "") + (" sm" if sm else "")
    main_inner = main_inner.replace("\x00STAGE\x00", stagechip(cur if project else -1))
    return f"""<div class="{cls}" style="height:100vh;min-height:560px">
<header class="tb"><span class="tl" aria-hidden="true"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></span>{pj}<span class="grow"></span><button class="ib" aria-label="Search everywhere">{ic("search")}</button><button class="ib" aria-label="Settings">{ic("gear")}</button></header>
<div class="bd">
<div class="sp">{sbtn("folder", "Project")}{sbtn("commit", "Commit")}<span class="grow"></span>{sbtn("term", "Terminal")}{sbtn("warn", "Problems")}</div>
<main class="isl gm">{main_inner}</main>
{cl}
<div class="sp">{sbtn("chat", "Claude", right == "claude")}{sbtn("user", "Team", right == "team")}{sbtn("note", "Comments", right == "comments")}</div>
</div>
<footer class="sbz"><span>{status}</span><span class="xs">{idea}</span><span class="grow"></span>{sp}</footer>
{overlay}</div>"""


def doc(title, body, w, h, extra_css=""):
    body = re.sub(r'(class="ib[^"]*" aria-label=")([^"]+)"', r'\1\2" title="\2"', body)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{html.escape(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=JetBrains+Mono:wght@400&amp;display=swap">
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
