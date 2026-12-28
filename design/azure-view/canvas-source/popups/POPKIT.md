# POPKIT: the blocks for popup boards

`STANDARD.md` says what and why; this file says how it is written. Paste, do not retype. Finished models: `PopSystem`, `PopMenu`, `PopHover`.
A popup board uses `../KIT.md` 1a, then blocks 2 and 3 here. It does not use KIT 1b: some names there mean other things.

## 1. The skeleton

STYLES is KIT 1a, block 2 and block 3 in this order. METHODS is block 4. Default theme is Islands Dark (the owner uses dark only; light must still parse, nothing more).
`min-height` equals the `$preview` height.

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>TITLE</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
STYLES
</style>
</helmet>
<div class="ide board" data-theme="{{theme}}" style="min-height: 900px">
CELLS
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"theme":{"editor":"enum","options":["Islands Dark","Islands Light"],"default":"Islands Dark"},"sub":{"editor":"enum","options":["","menu:Go To"],"default":""},"$preview":{"width":1440,"height":900}}'>
class Component extends DCLogic {
METHODS
  renderVals() {
    const theme = /dark/i.test(this.props.theme ?? '') ? 'dark' : 'light', s = this.state || {};
VALUES
  }
}
</script>
</body>
</html>
```

A cell: a name, one short line, a surface with the popup on it. Cells stand in `<div class="band">`, gap 16, and their widths plus gaps make 1392.
Useful splits: 1392 · 688 688 · 453 453 454 · 336 336 336 336. A popup that is wider than its cell gets a wider cell, never a smaller popup.

```html
<section class="cell" style="width: 688px"><div class="cap"><h2>NAME</h2><span class="clip">one short line</span></div><div class="srf" style="height: 420px">
SURFACE AND POPUP
</div></section>
```

## 2. Style of popups

The first two rules are product tokens KIT 1a lacks.

```css
.ide{--border-popup:#33353b;--border-tooltip:#33353b;--fg-icon:#ced0d6;--fg-bulb:#f2c55c;--bg-tree-selected-inactive:#33353b;--bg-list-match:#ba9752;--bg-search-result:#2d543f;--fg-list-match:#191a1c;--bg-current-line:#1f2024;--fg-line-number:#4b5059;--bg-editor-selection:#214283;--bg-identifier-under-caret:#373b39;--bg-inlay:#393b40;--fg-inlay:#868a91;--syn-annotation:#b3ae60;--wave-error:#fa6675;--wave-warning:#f2c55c;--shadow-tooltip:0 4px 12px rgba(0,0,0,.4);--shadow-balloon:0 8px 24px rgba(0,0,0,.45);--font-keys:-apple-system,BlinkMacSystemFont,"Segoe UI Symbol",system-ui,sans-serif}
.ide[data-theme="light"]{--border-popup:#d1d3d9;--border-tooltip:#d1d3d9;--fg-icon:#6c707e;--fg-bulb:#ffaf0f;--bg-tree-selected-inactive:#e9eaee;--bg-list-match:#fee6b1;--bg-search-result:#ccccff;--fg-list-match:#000000;--bg-current-line:#f5f8fe;--fg-line-number:#aeb3c2;--bg-editor-selection:#a6d2ff;--bg-identifier-under-caret:#edebfc;--bg-inlay:#00000012;--fg-inlay:#73767c;--syn-annotation:#9e880d;--wave-error:#f50000;--wave-warning:#f2bf57;--shadow-tooltip:0 4px 12px rgba(0,0,0,.12);--shadow-balloon:0 8px 24px rgba(0,0,0,.14)}
::-webkit-scrollbar{width:10px;height:10px;background:transparent}
::-webkit-scrollbar-thumb{min-width:32px;min-height:32px;border:2px solid transparent;border-radius:6px;background-color:var(--scrollbar-thumb);background-clip:content-box}
::-webkit-scrollbar-thumb:hover{background-color:var(--scrollbar-thumb-hover)}
::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
.pp{position:relative;display:flex;flex-direction:column;border:1px solid var(--border-popup);border-radius:10px;background:var(--bg-popup);box-shadow:var(--shadow-popup);color:var(--fg-strong);font-size:13px;line-height:16px}
.pp.at{position:absolute;z-index:5}
.ph{flex:none;display:flex;align-items:center;gap:8px;height:32px;padding:0 6px 0 14px}
.ph.hc{height:36px}
.ph h3{flex:none;margin:0;font-size:13px;font-weight:600;white-space:nowrap}
.ph .n{font-size:12px;color:var(--fg-secondary)}
.ph .n.clip{flex:1}
.ph .n:last-child:not(.clip){padding-right:8px}
.ph .e{flex:none;margin-left:auto;display:flex;align-items:center;gap:2px}
.pq{flex:none;padding:6px;border-bottom:1px solid var(--border-content)}
.ph+.pq{padding-top:0}
.fd{display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:4px;background:var(--bg-field);box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-muted)}
.fd.area{height:auto;padding:6px 8px;align-items:flex-start}
.fd:focus-within,.fd.on{box-shadow:inset 0 0 0 1px var(--accent),0 0 0 1px var(--accent)}
.fd input,.fd textarea,.ask input{flex:1;min-width:0;padding:0;border:0;outline:0;background:none;font:inherit;color:var(--fg-strong);resize:none}
.pb{flex:1;min-height:0;padding:6px 0}
.pr{display:flex;align-items:center;gap:8px;width:calc(100% - 12px);height:24px;margin:0 6px;padding:0 8px;border-radius:4px;white-space:nowrap;--d:var(--fg-secondary);--k:var(--fg-muted);--i:var(--fg-icon)}
:where(.ide) a.pr{color:var(--fg-strong);text-decoration:none}
.pr:hover,.pr[data-on="true"],.ide .pr:focus-visible{outline:none;background:var(--bg-selected);--d:var(--fg-strong);--k:var(--fg-strong);--i:var(--fg-strong)}
.pb:hover .pr[data-on="true"]:not(:hover):not([aria-expanded="true"]){background:none;--d:var(--fg-secondary);--k:var(--fg-muted);--i:var(--fg-icon)}
.pr[data-red="true"]{color:var(--danger)}
.pr[data-red="true"]:hover,.pr[data-red="true"][data-on="true"]{color:var(--fg-strong)}
.pr[aria-disabled="true"]{color:var(--fg-faint);--d:var(--fg-muted)}
.pr[aria-disabled="true"]:hover,.pr[aria-disabled="true"][data-on="true"]{background:var(--bg-hover)}
.pi{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--i)}
.pl{flex:none;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.pr>.pl{flex:0 1 auto;min-width:48px}
.pd{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:var(--d)}
.pv{flex:none;margin-left:auto;font-size:12px;color:var(--d);font-variant-numeric:tabular-nums}
.pk{flex:none;margin-left:auto;font-family:var(--font-keys);font-size:12px;color:var(--k)}
.pa{flex:none;margin-left:auto;margin-right:-4px;color:var(--k)}
.hl{border-radius:2px;background:var(--bg-list-match);color:var(--fg-list-match);font-weight:400}
.srm{border-radius:2px;background:var(--bg-search-result)}
.kd{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);font-family:var(--mono);font-size:11px;font-weight:500;line-height:16px;color:var(--fg-secondary)}
.pr .kd{color:var(--d)}
.px{height:1px;margin:4px 14px;background:var(--border-content)}
.pg{display:flex;align-items:center;gap:8px;height:24px;padding:0 14px;font-size:12px;color:var(--fg-muted)}
.psub{position:relative}
.fly{left:calc(100% - 6px);top:-7px}
.fly.lf{left:auto;right:calc(100% - 6px)}
.pt{flex:none;display:flex;align-items:center;gap:2px;height:36px;padding:0 6px;border-top:1px solid var(--border-content);font-size:12px;color:var(--fg-secondary)}
.pt .e{flex:none;margin-left:auto;display:flex;align-items:center;gap:2px}
.kh{display:flex;align-items:center;gap:4px;padding:0 8px;white-space:nowrap}
.kh kbd{font-family:var(--font-keys);font-size:12px;color:var(--fg-strong)}
.ask{flex:1;min-width:0;display:flex;align-items:center;gap:8px;height:24px;padding:0 8px;border-radius:4px;font-size:12px;color:var(--fg-muted)}
.ask:hover{background:var(--bg-hover)}
.ask:focus-within,.ask.on{background:var(--bg-field);box-shadow:inset 0 0 0 1px var(--accent),0 0 0 1px var(--accent)}
.ask .pk{color:var(--fg-muted)}
.cs{padding:6px 14px}
.cn{font-family:var(--mono);font-size:13px;white-space:nowrap}
.sig{margin:0;font-family:var(--mono);font-size:12px;line-height:18px;white-space:pre;overflow-x:auto;color:var(--fg-editor)}
.bad{display:grid;grid-template-columns:16px minmax(0,1fr);gap:2px 8px;align-items:center}
.bad>svg{color:var(--danger)}
.bad .s{grid-column:2;font-size:12px;color:var(--fg-secondary)}
.doc{margin:0;line-height:18px;color:var(--fg)}
.kvp{display:grid;grid-template-columns:72px minmax(0,1fr);gap:4px 12px;margin:0;font-size:12px}
.kvp dt{color:var(--fg-muted)}
.kvp dd{margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fg-strong)}
.dif{display:grid;grid-template-columns:minmax(100%,max-content);margin:0;padding:4px 0;overflow-x:auto;font-family:var(--mono);font-size:12px;line-height:20px;color:var(--fg-editor)}
.dif>span{display:block;padding:0 14px;white-space:pre}
.dif span span{display:inline;padding:0;overflow:visible}
.dif [data-d="-"]{background:color-mix(in srgb,var(--danger) 16%,transparent)}
.dif [data-d="+"]{background:color-mix(in srgb,var(--success) 16%,transparent)}
.hr{height:1px;background:var(--border-content)}
.lk{color:var(--link);white-space:nowrap}
.lk:hover,.lk.on{text-decoration:underline}
.tip{display:inline-flex;align-items:center;gap:8px;max-width:480px;padding:6px 10px;border:1px solid var(--border-tooltip);border-radius:6px;background:var(--bg-tooltip);box-shadow:var(--shadow-tooltip);font-size:13px;line-height:16px;color:var(--fg);white-space:nowrap}
.tip.at{position:absolute;z-index:6}
.tip kbd{font-family:var(--font-keys);font-size:12px;color:var(--fg-secondary)}
.po{display:flex;flex-direction:column;gap:8px;padding:6px 14px 12px}
.po label,.fl{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;min-height:28px;color:var(--fg-strong)}
.stb.nb{position:absolute;left:0;right:0;bottom:0;border-radius:0 0 10px 10px;background:var(--bg-frame);overflow:hidden}
.stb.nb>.path{flex:0 1 auto;min-width:0;padding:0 8px}
.stb.nb>.end{flex:none;margin-left:auto;display:flex;align-items:center;gap:2px}
.pgs{flex:0 1 auto;display:flex;align-items:center;min-width:0;height:32px;margin:0 -8px 0 8px}
.pgs .eg{flex:none;position:relative;width:14px;height:24px;margin-right:-6px;border:1px solid var(--border-strong);border-right:0;border-radius:6px 0 0 6px;background:var(--bg-island)}
.pgs .eg i{position:absolute;left:3px;top:6px;width:2px;height:10px;border-radius:1px}
.pgs .eg:hover{background:var(--bg-hover)}
.pge{position:relative;flex:0 1 auto;width:480px;min-width:0;display:flex;align-items:center;height:24px;padding:0 4px 0 0;border:1px solid var(--border-strong);border-right:0;border-radius:6px 0 0 6px;background:var(--bg-island);color:var(--fg);font-size:12px;white-space:nowrap;overflow:hidden}
.pge>*{flex:none}
.pge>.nm{flex:1 1 0;display:flex;align-items:center;gap:6px;min-width:51px;height:22px;padding:0 8px 0 7px;overflow:hidden;color:var(--fg);text-align:left}
.pge .nm>*{flex:none}
.pge .nm b{flex:0 1 auto;min-width:40px;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--fg-strong)}
.pge .nm .w{flex:0 1000 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--fg-secondary)}
.pge>.at{padding:0 6px 0 0;font-family:var(--mono);color:var(--link)}
.pge>.go,.pge>.st{height:18px;padding:0 6px;border-radius:4px;font-size:12px;font-variant-numeric:tabular-nums}
.pge>.go{color:var(--link)}
.pge>.st{color:var(--fg-muted)}
.pge>.go:hover,.pge>.st:hover{background:var(--bg-hover)}
.pge>.at:hover{text-decoration:underline}
.pge>.ib{width:18px;height:18px;border-radius:4px;color:var(--fg-muted)}
.cf{display:flex;flex-direction:column;gap:8px;padding:16px}
.cf h3{margin:0;font-size:13px;font-weight:600}
.cf p{margin:0;line-height:18px;color:var(--fg)}
.cf .code{margin:0;padding:8px 10px;border-radius:4px;background:var(--bg-elev);font-family:var(--mono);font-size:12px;line-height:18px;white-space:pre;overflow-x:auto;color:var(--fg-editor)}
.cf footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:8px}
.strip{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--border-popup);border-radius:6px;background:var(--bg-popup);box-shadow:var(--shadow-tooltip);color:var(--fg-strong);font-size:12px}
.strip.at,.drag.at{position:absolute;z-index:4}
.strip .ib{border-radius:4px}
.drag{display:inline-flex;align-items:center;gap:8px;height:24px;padding:0 8px;border:1px solid var(--border-popup);border-radius:4px;background:var(--bg-popup);box-shadow:var(--shadow-tooltip);color:var(--fg-strong);opacity:.85}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;height:28px;min-width:72px;padding:0 16px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-strong);white-space:nowrap}
.btn:hover{background:var(--bg-hover)}
.btn.primary{background:var(--accent);box-shadow:none;color:var(--on-accent)}
.btn.primary:hover{background:color-mix(in srgb,var(--accent) 86%,var(--fg-strong))}
.btn.sm{height:24px;min-width:0;padding:0 10px;font-size:12px}
.ib{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;color:var(--fg-muted)}
.ib:hover{background:var(--bg-hover);color:var(--fg-strong)}
.ib[aria-pressed="true"]{background:var(--bg-selected);color:var(--fg-strong)}
.ib[aria-haspopup][aria-expanded="true"]{background:var(--bg-pressed);color:var(--fg-strong)}
.ib[aria-disabled="true"]{background:none;color:var(--fg-faint)}
.skel{display:block;height:8px;border-radius:4px;background:var(--bg-pressed);animation:skel 1.6s ease-in-out infinite}
.busy{flex:none;width:12px;height:12px;border-radius:50%;border:2px solid var(--bg-pressed);border-top-color:var(--accent);animation:turn .8s linear infinite}
@keyframes skel{50%{opacity:.4}}
@keyframes turn{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.skel,.busy{animation:none}}
.compact .pr,.compact .pg{height:22px}
.compact .ph{height:28px}
.compact .pt{height:32px}
.compact .fd{height:24px}
```

## 3. Style of boards and surfaces

```css
.board{padding:16px 24px 24px;background:var(--bg-frame);display:flex;flex-direction:column;gap:24px}
.top{display:flex;align-items:baseline;gap:12px;height:24px}
.top h1{white-space:nowrap}
.band{display:flex;gap:16px;align-items:flex-start}
.cell{flex:none;display:flex;flex-direction:column;gap:6px;min-width:0}
.cap{display:flex;align-items:center;gap:8px;height:24px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.cap h2{color:var(--fg-strong)}
.srf{position:relative;border-radius:10px;background:var(--bg-island)}
.ed{padding:8px 0;font-family:var(--mono);font-size:13px;line-height:22px;color:var(--fg-editor)}
.srf>.ed{max-height:100%;overflow:hidden;border-radius:10px}
.el{display:flex;height:22px;overflow:hidden;white-space:pre}
.el>i{flex:none;width:44px;padding-right:12px;text-align:right;font-style:normal;color:var(--fg-line-number)}
.ec{flex:none;white-space:pre}
.el.cur{background:var(--bg-current-line)}
.wd{border-radius:2px;background:var(--bg-identifier-under-caret)}
.er{text-decoration:underline wavy var(--wave-error);text-decoration-skip-ink:none;text-underline-offset:3px}
.se{background:var(--bg-editor-selection)}
.sk{color:var(--syn-keyword)}.ss{color:var(--syn-string)}.sn{color:var(--syn-number)}.sf{color:var(--syn-function)}.sp{color:var(--syn-property)}.sc{color:var(--syn-comment)}
.tbs{display:flex;align-items:center;gap:4px;height:38px;padding:0 8px;border-bottom:1px solid var(--border-content)}
.tb{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;color:var(--fg-secondary);white-space:nowrap}
.tb.on{background:var(--bg-tab-selected);box-shadow:inset 0 0 0 1px var(--border-tab-selected);color:var(--fg-strong)}
.twh{display:flex;align-items:center;gap:2px;height:40px;padding:0 8px 0 14px;border-bottom:1px solid var(--border-content)}
.twh h3{margin:0 auto 0 0;font-size:13px;font-weight:600;color:var(--fg-strong);white-space:nowrap}
.tree{padding:4px 0}
.nt{display:flex;overflow:hidden;align-items:center;gap:6px;height:24px;margin:0 6px;padding:0 8px;border-radius:4px;color:var(--fg-strong);white-space:nowrap}
.nt.on{background:var(--bg-tree-selected-inactive)}
.nt svg{color:var(--fg-icon)}
.nt .pd{color:var(--fg-secondary)}
.bar{display:flex;align-items:center;gap:4px;height:40px;padding:0 8px;color:var(--fg-strong)}
.bi{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;white-space:nowrap}
.bi.on{background:var(--bg-hover)}
.stb{display:flex;align-items:center;gap:2px;height:32px;padding:0 8px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.stb .bi{height:24px}
```

## 4. Script

`this.list(id, rows)` turns short rows into what the row markup needs, with keys, selection and submenus. The `sub` tweak or
`--state '{"sub":"menu:Go To"}'` opens a submenu: `id:Label`.

```js
  // One row: [label, keys, options]. '-' is a separator, ['#', 'Text'] a section heading.
  // options: d detail after the label · v value at the right · i icon path · m letter mark · sub rows of a submenu
  //          off reason it is greyed · red it loses something · chk true/false · on selected at the start · hl letters that match
  list(id, rows, role) {
    const s = this.state || {}, first = rows.findIndex((r) => r[2] && r[2].on), cur = s.cur && s.cur[id] !== undefined ? s.cur[id] : first;
    const lead = rows.some((r) => r[2] && (r[2].i || r[2].m || r[2].chk !== undefined));
    let seen = false;
    return rows.map((r, n) => {
      const sep = r === '-', head = r[0] === '#', o = (!sep && !head && r[2]) || {}, sub = !!o.sub, open = sub && (s.sub === undefined ? this.props.sub : s.sub) === id + ':' + r[0];
      const plain = !sep && !head, stop = plain && (cur >= 0 ? cur === n : !seen);
      if (plain) seen = true;
      const at = o.hl && plain ? r[0].toLowerCase().indexOf(o.hl.toLowerCase()) : -1;
      return {
        sep, head, item: plain && !sub, sub, open, label: sep ? '' : head ? r[1] : r[0], pre: at < 0 ? (plain ? r[0] : '') : r[0].slice(0, at), hit: at < 0 ? '' : r[0].slice(at, at + o.hl.length), post: at < 0 ? '' : r[0].slice(at + o.hl.length), hot: at >= 0,
        keys: plain && r[1] ? r[1] : '', hasKeys: !!(plain && r[1]) && !o.off, d: o.off || o.d || '', hasD: !!(o.off || o.d), v: o.v || '', hasV: !!o.v,
        lead: lead && plain, i: o.i || (o.chk ? 'm3.5 8.5 3 3 6-7' : ''), hasI: !!(o.i || o.chk), m: o.m || '', hasM: !!o.m,
        on: cur === n || open ? 'true' : 'false', off: o.off ? 'true' : 'false', red: o.red ? 'true' : 'false', tab: stop ? '0' : '-1', exp: open ? 'true' : 'false',
        role: role || (o.chk !== undefined ? 'menuitemcheckbox' : 'menuitem'), chk: o.chk ? 'true' : 'false',
        items: open ? this.list(id + '>' + r[0], o.sub) : [],
        over: () => { if (cur !== n) this.setState({ cur: { ...(s.cur || {}), [id]: n } }); },
        go: sub ? () => this.setState({ sub: open ? '' : id + ':' + r[0] }) : o.go || (() => {}),
        down: (ev) => this.keys(ev, sub ? id + ':' + r[0] : '', id.includes('>'))
      };
    });
  }
  // ↑ ↓ Home End move, → opens a submenu, ← and Esc close it. Focus is the selection.
  keys(ev, sub, inside) {
    const box = ev.currentTarget.closest('[data-list]'), xs = box ? [...box.querySelectorAll('[data-row]')].filter((x) => x.closest('[data-list]') === box) : [];
    const i = xs.indexOf(ev.currentTarget), to = { ArrowDown: (i + 1) % xs.length, ArrowUp: (i + xs.length - 1) % xs.length, Home: 0, End: xs.length - 1 }[ev.key];
    if (to !== undefined) { ev.preventDefault(); xs[to].focus(); return; }
    if (ev.key === 'ArrowRight' && sub) { 
      ev.preventDefault();
      const host = ev.currentTarget.parentElement;
      this.setState({ sub });
      setTimeout(() => { const f = host.querySelector('[data-list] [data-row]'); if (f) f.focus(); }, 0);
      return;
    }
    if ((ev.key === 'ArrowLeft' || ev.key === 'Escape') && (inside || (this.state || {}).sub)) {
      ev.preventDefault();
      const up = inside ? box.closest('.psub').querySelector('[data-row]') : null;
      this.setState({ sub: '' });
      if (up) up.focus();
    }
  }
```

Example values:

```js
    const M = {
      menu: [['Show Context Actions', '⌥↩', { on: true }], '-', ['Find Usages', '⌥F7'], ['Go To', '', { sub: [['Type Declaration', '⇧⌘B'], ['Test', '⇧⌘T']] }], '-', ['Copy', '⌘C'], ['Paste', '⌘V', { off: 'Clipboard is empty' }], '-', ['Safe Delete…', '⌘⌦', { red: true }]],
      pick: [['#', 'Recent'], ['main', '', { i: 'M4.5 5.5v5', d: '2 behind', v: 'now', on: true }], ['certificate-expiry', '', { i: 'M4.5 5.5v5', v: 'yesterday' }]],
      fixes: [['Change the Type of ‘issued’', '⌥⇧↩', { on: true }], ['Show Context Actions', '⌥↩']]
    };
    const out = {};
    for (const id of Object.keys(M)) out[id] = this.list(id, M[id]);
    return { theme, ...out };
```

## 4b. Code

Code is coloured wherever it shows (STANDARD 3.4). Paste the style after block 3 and the two methods beside `list`, then call `this.code(text, lang)`.
Languages: `cs` (also `java`, `ts`, `js`, `rs`), `sql`, `json`, `yaml`, `sh`, `kql`. Any other gives one plain piece.
The colours are the product's. In Islands Dark a type and punctuation have the text's own colour, so they look plain on purpose.

| Class | Is | Class | Is |
| --- | --- | --- | --- |
| `sk` | keyword | `sc` | comment |
| `sy` | type | `sa` | annotation |
| `sf` | function | `sp` | property, JSON and YAML key |
| `ss` | string | `sx` | shell command |
| `sn` | number, date | none | punctuation, variables, shell arguments |

```css
.ide{--syn-type:#bcbec4;--syn-punct:#bcbec4;--syn-shell-command:#c57633}
.ide[data-theme="light"]{--syn-type:#000000;--syn-punct:#080808;--syn-shell-command:#0073bf}
.sy{color:var(--syn-type)}.sa{color:var(--syn-annotation)}.sx{color:var(--syn-shell-command)}
```

```js
  // Colours a line of code: this.code('int DaysLeft(IClock clock)', 'cs') gives [{ c: class, t: text }].
  // cs (also java, ts, rs) · sql · json · yaml · sh · kql. Any other language: one plain piece, never a guess.
  code(text, lang) {
    const src = String(text === undefined || text === null ? '' : text), C = {
      cs: 'abstract as async await base bool break byte case catch char class const continue decimal default delegate do double else enum event explicit export extends false finally fixed float for foreach from function get goto if implements implicit import in init int interface internal is let lock long namespace new null object operator out override package params private protected public readonly record ref return sbyte sealed set short sizeof static string struct super switch this throw true try typeof uint ulong undefined unsafe using var virtual void volatile when where while with yield',
      sql: 'add all alter and as asc between by case create cross delete desc distinct drop else end exists false from full group having in index inner insert interval into is join left like limit not null offset on or order outer primary right select set table then true union update using values view when where with bigint boolean char date integer jsonb numeric text timestamp timestamptz uuid varchar',
      json: 'true false null', yaml: 'true false null yes no', sh: 'if then else fi for in do done while case esac export',
      kql: 'and ago asc between bin by contains count datatable desc distinct extend has in join kind let limit make-series mv-expand not on or order parse project project-away render sort startswith summarize take top union where with'
    }, L = { java: 'cs', ts: 'cs', js: 'cs', rs: 'cs' }[lang] || lang;
    if (!C[L]) return [{ c: '', t: src }];
    const words = new Set(C[L].split(' ')), out = [], put = (c, t) => { const p = out[out.length - 1]; if (p && p.c === c) p.t += t; else out.push({ c, t }); };
    const note = { sql: '--[^\\n]*', sh: '#[^\\n]*', yaml: '#[^\\n]*', json: '\\/\\/[^\\n]*' }[L] || '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)';
    const re = new RegExp('(' + note + ')|([$@]*"(?:[^"\\\\\\n]|\\\\.)*"?|\'(?:[^\'\\\\\\n]|\\\\.)*\'?)|(\\d{4}-\\d\\d-\\d\\d(?: \\d\\d:\\d\\d(?::\\d\\d)?)?|[\\u2212]?\\d[\\d_]*(?:\\.\\d+)?(?:[a-zA-Z%]{1,2}\\b)?)|(@[A-Za-z]\\w*|\\[[A-Z]\\w*\\])|([A-Za-z_][\\w-]*[\\w]|[A-Za-z_])|([\\s\\S])', 'g');
    const path = /^\s*(?:using|namespace|package|import)\s/.test(src);
    let first = L === 'sh', m;
    while ((m = re.exec(src))) {
      const t = m[0], after = src.slice(re.lastIndex), before = src.slice(0, m.index);
      if (m[1]) put('sc', t);
      else if (m[2]) put((L === 'json' || L === 'yaml') && /^\s*:/.test(after) ? 'sp' : 'ss', t);
      else if (m[3]) put('sn', t);
      else if (m[4]) put(L === 'cs' && !/[\w\])]$/.test(before) ? 'sa' : '', t);
      else if (m[5]) {
        // A hyphen joins words only where the language has such names.
        if (L !== 'sh' && L !== 'yaml' && L !== 'kql' && t.includes('-')) { const k = t.indexOf('-'); re.lastIndex = m.index + k; out.push(...this.code(t.slice(0, k), L).map((x) => ({ ...x, c: x.c || (/\.$/.test(before) && L === 'cs' ? 'sp' : '') }))); continue; }
        if (first && !/-$/.test(before)) { put('sx', t); first = false; }
        else if (words.has(L === 'sql' ? t.toLowerCase() : t) && !/\.$/.test(before)) put('sk', t);
        else if (L === 'yaml') put(/^\s*:/.test(after) ? 'sp' : '', t);
        else if (L === 'sh') put(/\$\{?$/.test(before) ? 'sp' : '', t);
        else if (/^\s?(?:<[^<>()]*>)?\(/.test(after) && !/^\s\(/.test(L === 'cs' ? '' : after)) put('sf', t);
        else if (L === 'cs' && path) put('', t);
        else if (L === 'cs' && /[^.]\.$|^\.$/.test(before) && (!/^\.[A-Z]/.test(after) || /(?:^|[^\w.])[a-z_]\w*(?:\.\w+)*\.$|\)\.$/.test(before))) put('sp', t);
        else put(L === 'cs' && /^[A-Z]/.test(t) ? 'sy' : '', t);
      } else { put('', t); if (L === 'sh' && /[|;&]/.test(t)) first = true; if (L === 'sh' && t === '$' && /^\s/.test(after)) { const p = out.map((x) => x.t).join(''); out.length = 0; put('', p); first = true; } }
    }
    return out;
  }
  // The part of coloured pieces between two letters, for a label with a match in it.
  cut(ps, a, z) {
    let i = 0;
    return ps.map((p) => { const n = i; i += p.t.length; return { c: p.c, t: p.t.slice(Math.max(0, a - n), Math.max(0, z - n)) }; }).filter((p) => p.t);
  }
```

In `renderVals`: `sig: this.code('int DaysLeft(IClock clock)', 'cs')`. On the board, on one line because code keeps its spaces:

```html
<pre class="cs sig"><sc-for list="{{sig}}" as="t" hint-placeholder-count="4"><span class="{{t.c}}">{{t.t}}</span></sc-for></pre>
```

**Code in a list's rows.** Say which part of which list is code (`l` label, `d` detail, `v` value), add the line to `list` after `hasV: !!o.v,`,
and in that list's markup draw `r.lt` for `{{r.pre}}`, `r.pt` for `{{r.post}}`, `r.dt` for `{{r.d}}`, `r.vt` for `{{r.v}}`, each with the `<sc-for>` above. Leave the `title`s as they are.

```js
  CODE = { usages: { d: 'cs' }, history: { l: 'sql' } };
```

```js
        ...((K) => { const L = this.code(plain ? r[0] : '', typeof K.l === 'function' ? K.l(r[0]) : K.l), end = at < 0 ? 0 : at + o.hl.length; return { lt: this.cut(L, 0, at < 0 ? 1e9 : at), pt: at < 0 ? [] : this.cut(L, end, 1e9), dt: this.code(o.off || o.d, o.off ? '' : K.d), vt: this.code(o.v, K.v) }; })((this.CODE || {})[id] || {}),
```

Text that never changes may be written with the classes by hand. An `<input>` or `<textarea>` cannot hold colours: draw the field as a `.fd` with a `.tcar`.

## 5. Surfaces

Draw only what shows where the popup opens. `.srf` is the island; the title bar and the status bar go straight on the frame.
Icons: the paths in 7. Code: `.sk` keyword, `.ss` string, `.sn` number, `.sf` function, `.sp` property.

**Editor.** Lines 22, gutter 44, code 13. `.wd` the word, `.er` an error, `.se` selected, `.cur` the caret line.

```html
<div class="ed" aria-label="Editor"><div class="el cur"><i>16</i><span class="ec"><span class="sk">var</span> days = <span class="wd"><span class="sf">DaysLeft</span></span>(certificate.NotAfter);</span></div><div class="el"><i>17</i><span class="ec"><span class="sk">return</span> <span class="sk">new</span> <span class="sf">ExpiryRow</span>(certificate.Name, days);</span></div></div>
```

**Title bar.** 40 high, on the frame; `.bi.on` is the widget whose popup is open.

```html
<div class="bar"><span class="bi">orders <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></span><span class="bi on"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 5.5c0 2.5-3 3-7 3"></path></svg>main <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></span></div>
```

**Tab bar.** 38 high, tabs 28.

```html
<div class="tbs"><span class="tb on"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg>Orders.cs</span><span class="tb"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg>OrderTests.cs</span></div>
```

**Tool window and tree.** Head 40, rows 24, inset 6; a child row has `padding-left: 26px`. The row a menu is on is `.on`.

```html
<div class="twh"><h3>Project</h3><button class="ib" aria-label="New" title="New (⌘N)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Options" title="Options"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div><div class="tree"><div class="nt"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.5h4l1.5 1.5H14v7H2Z"></path></svg>Certificates</div><div class="nt on" style="padding-left: 26px"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg>ExpiryRow.cs</div></div>
```

**Status bar.** 32 high, on the frame; the popup opens upward: `bottom: 36px` instead of `top`.

```html
<div class="stb"><span class="bi">UTF-8</span><span class="bi">LF</span><span class="bi">4 spaces</span></div>
```

## 6. The kinds

Each is the last child of its `.srf`. `at` places it; without `at` it stands in the flow.

**Menu.** Rows from `list()`. A menu that opens near the right edge takes `fly lf` on its submenu. Without a thing to ask about, leave the foot out.
Every row has the icon slot of 16 with the product's icon at 14; no icon, an empty slot. The shapes and the table of which row has which are in the board's `art()`, made by script from `src/ui/icons.tsx`: copy the method, the lines of `list()` that use it, `.art` and the `.gf…` and `.gs…` classes from `PopMenu`. Brand marks of databases are drawn as the plain database; the product shows its own.
Numbers (`PopStash`, VCS Operations) stand before the slot: `<span class="pn">`, 10 wide.

```html
<div class="pp at" role="menu" aria-label="ExpiryRow" style="left: 40px; top: 77px; width: 288px">
<div class="pb" data-list="1">
<sc-for list="{{menu}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasG}}" hint-placeholder-val="{{ false }}"><svg class="art" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path class="{{r.c0}}" d="{{r.p0}}"></path><path class="{{r.c1}}" d="{{r.p1}}"></path><path class="{{r.c2}}" d="{{r.p2}}"></path></svg></sc-if><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
<sc-if value="{{r.sub}}" hint-placeholder-val="{{ false }}"><div class="psub"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-haspopup="menu" aria-expanded="{{r.exp}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasG}}" hint-placeholder-val="{{ false }}"><svg class="art" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path class="{{r.c0}}" d="{{r.p0}}"></path><path class="{{r.c1}}" d="{{r.p1}}"></path><path class="{{r.c2}}" d="{{r.p2}}"></path></svg></sc-if><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if><svg class="pa" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button><sc-if value="{{r.open}}" hint-placeholder-val="{{ false }}"><div class="pp at fly" role="menu" aria-label="{{r.label}}" style="width: 260px"><div class="pb" data-list="1">
<sc-for list="{{r.items}}" as="j" hint-placeholder-count="6">
<sc-if value="{{j.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{j.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{j.label}}</div></sc-if>
<sc-if value="{{j.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{j.role}}" tabindex="{{j.tab}}" data-on="{{j.on}}" data-red="{{j.red}}" aria-disabled="{{j.off}}" onClick="{{j.go}}" onMouseEnter="{{j.over}}" onFocus="{{j.over}}" onKeyDown="{{j.down}}" aria-checked="{{j.chk}}"><sc-if value="{{j.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{j.hasG}}" hint-placeholder-val="{{ false }}"><svg class="art" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path class="{{j.c0}}" d="{{j.p0}}"></path><path class="{{j.c1}}" d="{{j.p1}}"></path><path class="{{j.c2}}" d="{{j.p2}}"></path></svg></sc-if><sc-if value="{{j.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{j.i}}"></path></svg></sc-if><sc-if value="{{j.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{j.m}}</span></sc-if></span></sc-if><span class="pl" title="{{j.label}}">{{j.pre}}<sc-if value="{{j.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{j.hit}}</b>{{j.post}}</sc-if></span><sc-if value="{{j.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{j.d}}">{{j.d}}</span></sc-if><sc-if value="{{j.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{j.v}}</span></sc-if><sc-if value="{{j.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{j.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div></div></sc-if></div></sc-if>
</sc-for>
</div>
<div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask Claude about ExpiryRow" placeholder="Ask Claude about ExpiryRow"><kbd class="pk">⌥⌘I</kbd></label></div>
</div>
```

**Picker.** `deep=no`: rows without the submenu part. The same markup is the search window (width 720, tabs in a head of 40) and the completion list (no field).

```html
<div class="pp at" role="dialog" aria-label="Branches" style="left: 40px; top: 40px; width: 320px">
<div class="ph"><h3>Branches</h3><span class="n">6</span><span class="e"><button class="ib" aria-label="Options" title="Options"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"></path></svg></button></span></div>
<div class="pq"><div class="fd"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.5 10.5l3 3"></path></svg><input type="text" aria-label="Search branches" placeholder="Search branches"></div></div>
<div class="pb" role="listbox" aria-label="Branches" data-list="1">
<sc-for list="{{pick}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div>
<div class="pt"><span class="kh"><kbd>↩</kbd>Check Out</span><span class="kh"><kbd>⇧↩</kbd>New Branch</span><span class="e"><button class="ib" aria-label="New Branch…" title="New Branch… (⌥⌘N)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button></span></div>
</div>
```

**Card.** Head 36 (`hc`). Slots in the order of STANDARD 3.7, a `.hr` between them. Leave out what is not known.

```html
<section class="pp at" role="dialog" aria-label="NotBefore, one problem" style="left: 40px; top: 34px; width: 480px">
<div class="ph hc"><span class="kd" aria-hidden="true">p</span><span class="cn"><span class="sp">NotBefore</span></span><span class="clip n" title="Certificate">Certificate</span></div>
<div class="cs bad" role="group" aria-label="Problem" style="padding-top: 0"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5M8 4.75v4M8 11.2v.01"></path></svg><span>Cannot convert <span class="mono">DateTimeOffset</span> to <span class="mono">string</span></span><span class="s">C# compiler, <button class="lk">CS0029</button></span></div>
<div class="hr"></div>
<pre class="cs sig" style="padding-top: 8px"><span class="sk">public</span> DateTimeOffset <span class="sp">NotBefore</span></pre>
<div class="hr"></div>
<p class="cs doc">The first moment it is valid.</p>
<dl class="cs kvp"><dt>Usages</dt><dd><button class="lk">5 in 3 files</button></dd></dl>
<div class="hr"></div>
<div class="pb" role="menu" aria-label="Fixes" data-list="1">
<sc-for list="{{fixes}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div>
<pre class="dif" aria-label="Preview of the fix"><span data-d="-">string issued = certificate.NotBefore;</span><span data-d="+">DateTimeOffset issued = certificate.NotBefore;</span></pre>
<div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask Claude about this error" placeholder="Ask Claude about this error"><kbd class="pk">⌥⌘I</kbd></label><span class="e"><button class="ib" aria-label="Jump to Source" title="Jump to Source (F4)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"></path></svg></button><button class="ib" aria-label="Show in Documentation" title="Show in Documentation"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v9h-11ZM2.5 10h11"></path></svg></button><button class="ib" aria-label="Pin" title="Pin (⌘↓)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2 14 6.5l-2 .7-2.5 2.5.3 3-1.3 1.3L2 7.5l1.3-1.3 3 .3 2.5-2.5ZM5.5 10.5 2 14"></path></svg></button></span></div>
</section>
```

**Tooltip.** Drawn only where a board is about one. Everywhere else `title` on the control stands for it.

```html
<div class="tip at" role="tooltip" style="left: 40px; top: 40px">Optimize Imports<kbd>⌃⌥O</kbd></div>
```

**Popover.** One control a line, label 88. OK, Cancel and × where the product has them (STANDARD, rule 28): buttons `btn sm` at the foot's right, the verb `primary`; × an `ib` at the head's right.

```html
<div class="pp at" role="dialog" aria-label="Filter" style="left: 40px; top: 40px; width: 320px">
<div class="ph"><h3>Filter</h3></div>
<div class="po"><label>Files<span class="fd"><input type="text" value="*.cs"></span></label><label>Generated<span><input type="checkbox"></span></label></div>
<div class="pt"><span class="kh"><kbd>Esc</kbd>Close</span><span class="e"><button class="btn sm">Reset</button></span></div>
</div>
```

**News.** A card in the status bar, others behind it as pages (STANDARD 3.10). From `NEWSBAR.md`, which also says what each value is.

The bar goes last in a `.srf` or a window that is `position: relative`. The path and the status items stay at its left.

```html
<div class="stb nb"><span class="path clip">Orders <span aria-hidden="true">›</span> Certificates <span aria-hidden="true">›</span> <span style="color: var(--fg-strong)">ExpiryRow.cs</span></span><span class="end"><span class="bi">17:24</span><span class="bi">UTF-8</span></span><div class="pgs"><div class="pge" role="status"><button class="nm" title="ExpiryRow.cs moved: to Certificates, 3 files updated"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: var(--success)"><path d="m3.5 8.5 3 3 6-7"></path></svg><b>ExpiryRow.cs moved</b><span class="w">to Certificates, 3 files updated</span></button><button class="go">Undo</button><button class="ib" aria-label="Dismiss" title="Dismiss"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></div>
```

The same bar with this in place of `.pgs`. Put one `.eg` before the card for each that waits, the next one nearest to the card.

```html
<div class="pgs"><button class="eg" aria-label="Show main was updated" title="main was updated"><i style="background: var(--info)"></i></button><button class="eg" aria-label="Show Build has 2 warnings" title="Build has 2 warnings"><i style="background: var(--warning)"></i></button><div class="pge" role="alert"><button class="nm" title="CS0029: cannot convert DateTimeOffset to string"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: var(--danger)"><path d="M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5M8 4.75v4M8 11.2v.01"></path></svg><b>CS0029</b><span class="w">cannot convert DateTimeOffset to string</span></button><button class="at" title="Open ExpiryRow.cs:16">ExpiryRow.cs:16</button><button class="go">Fix with Claude</button><button class="st" aria-label="1 of 3. Show the next" title="Show the next one. All of them are in Notifications">1 of 3</button><button class="ib" aria-label="Dismiss" title="Dismiss"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div>
```

A still board needs no script. For pages that turn, paste this method beside `list`, call `N: this.pages('N', items)` in `renderVals`, and copy the markup of one bar from `PopNews`.

```js
  // Pages of news. key: where they are · all: [{ id, t, b, c, i, a, p }] worst first · front: the page at first.
  pages(key, all, front = 0) {
    const s = this.state || {}, me = s[key] || {}, left = all.filter((n) => !(me.off || []).includes(n.id)), n = left.length;
    if (!n) return { on: false, edges: [] };
    const had = left.findIndex((x) => x.id === me.id), at = had >= 0 ? had : Math.min(me.at === undefined ? front : me.at, n - 1), cur = left[at];
    const put = (o) => this.setState({ [key]: { ...me, ...o } }), show = (k) => () => put({ id: left[k % n].id, at: k % n });
    const leave = () => put({ off: [...(me.off || []), cur.id], id: undefined, at });
    const behind = Array.from({ length: Math.min(n - 1, 5) }, (_, k) => (at + k + 1) % n).reverse();
    return { ...cur, on: true, busy: !!cur.busy, still: !cur.busy, p: cur.p || '', a: cur.a || '', pt: 'Open ' + cur.p, tip: cur.t + ': ' + cur.b, role: cur.c === 'var(--danger)' ? 'alert' : 'status', many: n > 1, at: (at + 1) + ' of ' + n, sl: (at + 1) + ' of ' + n + '. Show the next',
      edges: behind.map((k) => ({ c: left[k].c, t: left[k].t, l: 'Show ' + left[k].t, go: show(k) })), next: show(at + 1), off: leave, act: leave };
  }
```

**Confirm.** The question is the title. The button is the verb. A command goes in `<pre class="code">` and the width is 560.

```html
<div class="pp at" role="alertdialog" aria-modal="true" aria-label="Delete origin/certificate-expiry?" style="left: 40px; top: 40px; width: 420px; box-shadow: var(--shadow-dialog)"><div class="cf"><h3>Delete origin/certificate-expiry?</h3><p>4 commits are in no other branch.</p><footer><button class="btn">Cancel</button><button class="btn primary">Delete</button></footer></div></div>
```

**Tool strip and drag mark.** Marks, not popups.

```html
<div class="strip at" role="toolbar" aria-label="Tools" style="left: 40px; top: 40px"><button class="ib" aria-label="Run to Cursor" title="Run to Cursor"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5v9L12.5 8Z"></path></svg></button><button class="ib" aria-label="More" title="More"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div>
<div class="drag at" style="left: 160px; top: 40px"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg>3 files</div>
```

**Loading, empty, failed.** Each replaces the body.

```html
<div class="pb" role="status" aria-label="Loading" style="display: grid; gap: 16px; padding: 14px"><span class="skel" style="width: 70%"></span><span class="skel" style="width: 52%"></span><span class="skel" style="width: 61%"></span></div>
<div class="cs" style="color: var(--fg-secondary)">No branch ‘relase’</div><div class="cs" style="padding-top: 0"><button class="lk">New Branch ‘relase’…</button></div>
<div class="cs bad"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5M8 4.75v4M8 11.2v.01"></path></svg><span>Cannot reach origin</span><span class="s"><button class="lk">Try Again</button></span></div>
```

**Where it goes.** All from the top left of `.srf`:

| | Place |
| --- | --- |
| Under a word on line n | top = 8 + 22 n + 4; left = 44 + 7.8 × (characters before it) − 15. Too wide: left = width − popup − 6 |
| Completion | the same top; left = that word − 39, so that names stand under the text |
| Under a button | its bottom + 4; left or right edge in line with it |
| From a right-click | the pointer; in a tree the pointer is inside the row |
| Height | 2 + 12 + 24 per row + 9 per separator + 36 foot + 32 head (36 card) + 35 or 41 field |

A cell whose submenu can open over a later one gives its popup `z-index: 7`.

## 6b. More parts

Three designers built row actions, badges, states and meters. These are the ones to use; `PopTitle` and `PopStatus` are the models.

```css
.pb:hover .pr[data-on="true"]:not(:hover):not([aria-expanded="true"]){background:none;--d:var(--fg-secondary);--k:var(--fg-muted);--i:var(--fg-icon)}
.bdg{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;font-size:11px;font-weight:600;line-height:16px;color:var(--on-accent)}
.acts{flex:none;display:none;align-items:center;gap:2px}
.pr[data-on="true"]>.acts{display:flex}
.pb:hover .pr[data-on="true"]:not(:hover)>.acts{display:none}
.ia{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:4px;color:var(--fg-strong)}
.ia:hover{background:var(--bg-pressed)}
.lr{display:flex;align-items:center;gap:8px;height:28px;margin:0 6px;padding:0 8px;white-space:nowrap;--i:var(--fg-icon);--d:var(--fg-secondary)}
.lr .e{flex:none;margin-left:auto;margin-right:-4px;display:flex;align-items:center;gap:2px}
.lr .pv{margin-left:0}
.lr .grow{flex:1;min-width:0}
.dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--fg-muted)}
.mt{flex:1;min-width:0;height:4px;border-radius:2px;background:var(--bg-track);overflow:hidden}
.mt i{display:block;height:4px;border-radius:2px;background:var(--accent)}
.vb{flex:none;display:inline-flex;align-items:center;width:44px;font-family:var(--mono);font-size:12px;font-weight:500;color:var(--d)}
.lose{margin:0;padding:0;list-style:none}
.lose li{display:flex;align-items:center;gap:8px;height:24px;font-size:12px;white-space:nowrap}
.lose .v{margin-left:auto;color:var(--fg-secondary)}
```

**A row with actions, a badge or a dot.** It takes the place of the `r.item` part of a row. `rows()` below gives it its values: options `ac` (at most two:
name, icon, key), `bt` and `bc` (letter and colour of a badge), `dot` (a colour token), `rad` (one of several).

```html
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><div class="pr ra" role="presentation" data-on="{{r.on}}" data-red="{{r.red}}"><button class="rb" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if><sc-if value="{{r.hasB}}" hint-placeholder-val="{{ false }}"><span class="bdg" aria-hidden="true" style="{{r.bs}}">{{r.bt}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if></button><span class="acts"><sc-for list="{{r.acts}}" as="a" hint-placeholder-count="2"><button class="ia" tabindex="-1" aria-label="{{a.name}}" title="{{a.tip}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{a.i}}"></path></svg></button></sc-for></span><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></div></sc-if>
```

```js
  // list() plus: a letter badge or a dot in the leading column, row actions, checks that toggle, one choice of several, filtering by the field.
  rows(id, raw, role) {
    const s = this.state || {}, q = String((s.q || {})[id] || '').trim().toLowerCase(), ck = s.ck || {}, ch = s.ch || {};
    const live = (k, rs) => rs.map((r) => {
      if (r === '-' || r[0] === '#' || !r[2]) return r;
      const o = { ...r[2] }, key = k + ':' + r[0];
      if (o.sub) o.sub = live(k + '>' + r[0], o.sub);
      if (o.rad) { o.chk = ch[k] === undefined ? !!o.chk : ch[k] === r[0]; o.go = () => this.setState({ ch: { ...ch, [k]: r[0] } }); }
      else if (o.chk !== undefined) { o.chk = ck[key] === undefined ? !!o.chk : ck[key]; const now = o.chk; o.go = () => this.setState({ ck: { ...ck, [key]: !now } }); }
      return [r[0], r[1], o];
    });
    let rs = live(id, raw);
    if (q) rs = rs.filter((r) => r !== '-' && r[0] !== '#' && r[0].toLowerCase().includes(q)).map((r, n) => [r[0], r[1], { ...(r[2] || {}), hl: q, on: n === 0 }]);
    return this.list(id, rs, role).map((v, n) => {
      const o = (rs[n] !== '-' && rs[n][2]) || {}, has = !!(o.bt || o.dot) && !v.hasI;
      return { ...v, role: role === 'option' ? 'option' : o.rad ? 'menuitemradio' : v.role, hasB: has, bt: o.bt || '', bs: o.dot ? 'width: 8px; height: 8px; border-radius: 50%; background: var(' + o.dot + ')' : 'background: var(' + (o.bc || '--accent') + ')',
        lead: v.lead || (!v.sep && !v.head && rs.some((r) => r[2] && (r[2].bt || r[2].dot))), acts: (o.ac || []).map(([name, i, k]) => ({ name, i, tip: k ? name + ' (' + k + ')' : name })), fs: 'width: ' + (o.fw || 240) + 'px; top: ' + (o.ft === undefined ? -7 : o.ft) + 'px', ask: o.ask || '', hasAsk: !!o.ask };
    });
  }
  field(id, raw) {
    const s = this.state || {}, q = String((s.q || {})[id] || ''), t = q.trim().toLowerCase();
    return { q, typ: (ev) => this.setState({ q: { ...(s.q || {}), [id]: ev.target.value }, cur: { ...(s.cur || {}), [id]: 0 } }), none: !!t && !raw.some((r) => r !== '-' && r[0] !== '#' && r[0].toLowerCase().includes(t)) };
  }
```

**A state row with its next step, and a meter.** 28 high; the meter is 12 high with its margin.

```html
<div class="lr"><span class="pi"><span class="dot" style="background: var(--warning)"></span></span><span class="pl">YAML</span><span class="pd" title="5.1 is out">5.1 is out</span><span class="pv">64 MB</span><span class="e"><button class="ia" aria-label="Restart YAML" title="Restart YAML"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3"></path></svg></button></span></div>
<div style="height: 12px; margin: 0 14px 0 38px"><div class="mt" role="progressbar" aria-label="Installing" aria-valuemin="0" aria-valuemax="100" aria-valuenow="62"><i style="width: 62%"></i></div></div>
```

**A Confirm that needs proof** (rule 1). What is lost, the command, then the field.

```html
<div class="pp at" role="alertdialog" aria-modal="true" aria-label="Drop database orders_dev?" style="left: 40px; top: 40px; width: 560px; box-shadow: var(--shadow-dialog)"><div class="cf"><h3>Drop database orders_dev?</h3><p>There is no backup.</p><ul class="lose"><li>Tables<span class="v">9</span></li><li>Rows<span class="v">1,204</span></li></ul><pre class="code">DROP DATABASE orders_dev;</pre><label style="display: grid; gap: 4px; font-size: 12px">Type orders_dev to go on<span class="fd"><input type="text"></span></label><footer><button class="btn">Cancel</button><button class="btn primary" aria-disabled="true">Drop</button></footer></div></div>
```

**The switch in place of a menu with one check** (rule 6).

```html
<button class="ib" aria-label="Changed Only" title="Changed Only" aria-pressed="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3"></path></svg></button>
```

**The comment thread** (STANDARD 3.12). One holder with both states; open or minimized, nothing else. Style:

```css
.ide{--agent-claude:#d97757}
.thw{font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:16px;white-space:normal;color:var(--fg-strong)}
.xdoc .thw{margin-left:-38px}
.ed .thw{margin:0 14px 0 6px}
.tm{display:flex;align-items:center;gap:8px;width:fit-content;max-width:calc(100% - 12px);height:24px;margin:2px 6px;padding:0 8px;border-radius:4px;color:var(--fg-secondary);text-align:left;white-space:nowrap}
.tm:hover{background:var(--bg-hover);color:var(--fg-strong)}
.tm .n{flex:none;font-size:12px;color:var(--fg-muted);font-variant-numeric:tabular-nums}
.tm.new{color:var(--fg-strong)}
.ag{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--agent-claude)}
.yo{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--fg-muted)}
.un{flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent)}
.th{margin:4px 0 8px;padding:4px 0 10px;border-radius:10px;background:var(--bg-elev)}
.pp>.thw>.th{margin:0;background:none}
.thh{display:flex;align-items:center;gap:2px;height:24px;margin:0 6px;font-size:12px;color:var(--fg-muted);white-space:nowrap}
.tmn{flex:1;min-width:0;display:flex;align-items:center;gap:8px;height:24px;padding:0 8px;border-radius:4px;color:var(--fg-muted);text-align:left}
.tmn:hover{background:var(--bg-hover);color:var(--fg-strong)}
.tmn svg{width:16px}
.tc{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-top:4px;padding:0 14px 0 38px;line-height:18px}
.tc p{margin:0}
.tc .who{margin-right:6px;font-size:12px;font-weight:600;color:var(--fg-secondary)}
.cl{position:relative;width:100%;display:flex;flex-direction:column;align-items:flex-start;gap:6px;color:var(--fg)}
.cl::before{content:"";position:absolute;left:-17px;top:2px;bottom:2px;width:2px;border-radius:1px;background:var(--agent-claude)}
.six{overflow:hidden}
.six p+p{margin-top:18px}
.cd{width:100%;margin:0;padding:6px 8px;border-radius:4px;background:var(--bg-island);font-family:var(--mono);font-size:12px;line-height:18px;white-space:pre;overflow-x:auto;color:var(--fg-editor)}
.cg{display:flex;align-items:center;gap:12px;max-width:100%;height:20px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.rp{display:flex;align-items:flex-end;gap:2px;min-height:28px;margin:10px 14px 0 30px;padding:2px 2px 2px 8px;border-radius:4px;background:var(--bg-field)}
.th.new{padding-top:10px}
.th.new .rp{margin-top:0}
.pp .rp{background:var(--bg-elev)}
.rp:focus-within,.rp.on{box-shadow:inset 0 0 0 1px var(--accent),0 0 0 1px var(--accent)}
.rp textarea{flex:1;min-width:0;height:20px;margin:2px 0;padding:0;border:0;outline:0;background:none;font:inherit;line-height:20px;color:var(--fg-strong);resize:none;field-sizing:content;max-height:120px}
.rp .ib[aria-pressed="true"]{background:none;color:var(--agent-claude)}
```

```html
<div class="thw" data-thread="1"><sc-if value="{{t.one.open}}" hint-placeholder-val="{{ false }}"><div class="th" role="group" aria-label="Comment on ‘failed’"><div class="thh"><button class="tmn" aria-expanded="true" aria-label="Minimize" title="Minimize (Esc)" onClick="{{t.one.hide}}" onKeyDown="{{t.one.esc}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg><span>yesterday</span></button><span style="padding: 0 6px">3 of 5</span><button class="ib" aria-label="Previous Comment" title="Previous Comment (⌥⌘↑)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10 8 5.5 12.5 10"></path></svg></button><button class="ib" aria-label="Next Comment" title="Next Comment (⌥⌘↓)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button><button class="ib" aria-label="More" title="More" aria-haspopup="menu"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div><div class="tc"><p>Where does the reason come from?</p><div class="cl" role="group" aria-label="Claude"><p>From the issuer’s answer. It is kept for 30 days.</p></div><p>Good. Link the runbook here later.</p><sc-if value="{{t.one.said}}" hint-placeholder-val="{{ false }}"><p>{{t.one.say}}</p><sc-if value="{{t.one.b}}" hint-placeholder-val="{{ false }}"><div class="cl" role="status"><span class="sub">Reading the section…</span></div></sc-if></sc-if></div><div class="rp"><textarea rows="1" aria-label="Reply" placeholder="{{t.one.ph}}" value="{{t.one.txt}}" onInput="{{t.one.typ}}" onKeyDown="{{t.one.keys}}"></textarea><sc-if value="{{t.one.has}}" hint-placeholder-val="{{ false }}"><button class="ib" aria-label="Send" title="Send (↩)" onClick="{{t.one.send}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3 14 8 2.5 13l1.5-5ZM4 8h5"></path></svg></button></sc-if><button class="ib" aria-label="{{c.tip}}" title="{{c.tip}}" aria-pressed="{{c.on}}" onClick="{{c.go}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v12M2.8 5l10.4 6M13.2 5 2.8 11"></path></svg></button></div></div></sc-if><sc-if value="{{t.one.min}}" hint-placeholder-val="{{ true }}"><button class="tm" data-min="1" aria-expanded="false" aria-label="{{t.one.name}}, on ‘failed’" title="Open (↩), or just type" style="{{t.one.tone}}" onClick="{{t.one.show}}" onKeyDown="{{t.one.hot}}"><sc-if value="{{t.one.c}}" hint-placeholder-val="{{ false }}"><span class="ag"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v12M2.8 5l10.4 6M13.2 5 2.8 11"></path></svg></span></sc-if><sc-if value="{{t.one.y}}" hint-placeholder-val="{{ true }}"><span class="yo"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5ZM8 5.25v4M6 7.25h4"></path></svg></span></sc-if><sc-if value="{{t.one.b}}" hint-placeholder-val="{{ false }}"><span class="yo"><span class="busy" role="status" aria-label="Claude is working"></span></span></sc-if><span class="clip">{{t.one.last}}</span><span class="n">{{t.one.n}}</span><sc-if value="{{t.one.unread}}" hint-placeholder-val="{{ false }}"><span class="un" aria-hidden="true"></span></sc-if></button></sc-if></div>
```

The values `t.‹id›` and `c` come from the script of `PopThread`, from "Claude answers here" to the end of the loop over `TH`: paste it whole and keep your own `TH`.
Code in an answer is a `.cd` with 4b's colours. A long answer (`.six`), a new comment (`.th.new`), a pin and the Comments window (`.trw`) are on `PopThread`.

**Larger parts, to copy from their board:** a list with a side pane (`.duo`, `.so`) from `PopSearch`;
the Select (`.sel`) from `PopFields`; the diff in a card (`.dif`) from `PopHover`.

**The Ask line's words** (rule 10). Room for the text is the popup's width less 98, less 30 for each icon button in the foot. At 12 px a letter is about 6.
Take the longest that fits: "Ask Claude about ‹thing›", "Ask Claude about this", "Ask Claude". `aria-label` keeps the full text.

## 7. Icons

16, `currentColor`, stroke 1.5. A row takes the path (`i`), a button the whole svg:

```html
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="PATH"></path></svg>
```

| Name | Path |
| --- | --- |
| search | `M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.5 10.5l3 3` |
| right | `m6 3.5 4.5 4.5L6 12.5` |
| left | `M10 3.5 5.5 8l4.5 4.5` |
| down | `M3.5 6 8 10.5 12.5 6` |
| close | `m4 4 8 8M12 4l-8 8` |
| more | `M8 3.5v.01M8 8v.01M8 12.5v.01` |
| ask | `M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z` |
| source | `M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5` |
| pin | `M9.5 2 14 6.5l-2 .7-2.5 2.5.3 3-1.3 1.3L2 7.5l1.3-1.3 3 .3 2.5-2.5ZM5.5 10.5 2 14` |
| bulb | `M5.5 10.5C4.5 9.6 4 8.5 4 7a4 4 0 0 1 8 0c0 1.5-.5 2.6-1.5 3.5v1h-5ZM6.5 14h3` |
| docs | `M2.5 3.5h11v9h-11ZM2.5 10h11` |
| file | `M4 2h5l3 3v9H4ZM9 2v3h3` |
| folder | `M2 4.5h4l1.5 1.5H14v7H2Z` |
| play | `M5 3.5v9L12.5 8Z` |
| bug | `M5 6.5h6v4a3 3 0 0 1-6 0ZM6 6V4.5h4V6M2.5 5.5 5 7.5M13.5 5.5 11 7.5M2.5 12.5 5 11M13.5 12.5 11 11M2.5 9H5M11 9h2.5` |
| stop | `M4.5 4.5h7v7h-7Z` |
| gear | `M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4` |
| filter | `M2.5 3.5h11L9.5 8.5v4.5l-3-1.5v-3Z` |
| undo | `M5 3 2 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6` |
| branch | `M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 5.5c0 2.5-3 3-7 3` |
| check | `m3.5 8.5 3 3 6-7` |
| eye | `M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3` |
| window | `M2 3h12v10H2ZM10 3v10` |
| error | `M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5M8 4.75v4M8 11.2v.01` |
| warn | `M8 2.5 14.25 13.25H1.75ZM8 6.5v3M8 11.4v.01` |
| clock | `M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11M8 5v3l2 1.5` |
| copy | `M5.5 5.5h8v8h-8ZM10.5 3.5V2.5h-8v8h1` |
| diff | `M5 2.5v7M1.5 6h7M7.5 13h7` |
| run | `M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3` |
| plus | `M8 3v10M3 8h10` |
| fold | `M3.5 10 8 5.5 12.5 10` |
| imports | `M8 2.5v7M5 6.5l3 3 3-3M3 13h10` |

Things in code have a letter mark (`m` in a row, `.kd` in a card): C class, I interface, R record, S struct, E enum, m method, p property, f field, v variable.

## 8. Checklist

1. `check.mjs <Board>` clean, with `--strict`, in dark, with each submenu and each state flag.
2. Only the new design. No "before", no "today" and no notes about what changed on a board.
3. The kind is one of the nine, its width one of its sizes, its place right to the pixel (table above).
4. Head only when the name is not in the anchor. One foot, one line. × only where the product has one, and on News. The Ask line fits (6b).
5. Menu: groups in the order of 3.1, at most 20 rows, 5 a group, 2 or more in a submenu. Names and keys of part 4.
6. The leading column: in a menu always there, with the product's icon or empty; a tick wins. One selected row. Every greyed row has its reason. Red is last.
7. Text starts 14 from the frame in head, field icon, rows, slots and foot.
8. Every icon button has `aria-label` and `title`, the same words. Every input has a label. Roles as in part 2.
9. Loading, empty and failed are drawn once for each kind of list on your boards.
10. Long names: the detail clips first, then the label; both carry their full text in `title`.
11. Widths of a band add up to 1392, heights to `min-height`. Nothing overlaps but popups over surfaces.
12. Sample names only: the orders service, certificates, `ORD-812`.
13. No code without its colours, in rows, cards, messages and fields (4b).
14. A block of code never wraps and has no ellipsis: `white-space: pre`, `overflow-x: auto`. The lines of `.dif` and `.cv` are grid rows, so a tint runs the whole width.
15. A style for a line or a row names its direct child (`>`) or a class, never a bare descendant `span`, `svg` or `*`. `tokcheck.py` finds the rest.
16. The token block has `--scrollbar-thumb` and `--scrollbar-thumb-hover` (dark `#ffffff33`, `#ffffff59`).
