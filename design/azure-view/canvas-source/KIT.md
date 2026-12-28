# KIT: the shared parts of the Azure view

Copy the blocks as they are. Direction is in `BRIEF.md`, labels of actions in `INTEGRATION.md`, the parts
in both themes on `Signals.dc.html`, all of them at work in `Azure.dc.html`.

**Using it.** Paste block 1a and 1b (all of both) into your `<style>`, then your screen's own few rules.
Paste 2 into the script. Then replace round-1 markup: `.gbtn` → `.btn sm`, `.pbtn` → `.btn primary`,
`.ibtn`/`.tb` → `.ib`, inline `mask:` marks → `.mk data-s`, `.panel` → `.sec`, `table.t` → `.tbl`,
`.kql`/`.cmd` → `.code`, `.envchip` → `.env`, `aside` → `.lead`, hand-drawn menus and dialogs → 5.
A missing colour: tell the lead designer, do not add a hex.

## 1. Style

### 1a. Tokens and base (identical in every screen)

```css
body{margin:0}
.ide{color-scheme:dark;
--bg-frame:#26282c;--bg-island:#191a1c;--bg-elev:#212326;--bg-popup:#26282c;--bg-tooltip:#33353b;--bg-field:#191a1c;--bg-hover:#ffffff17;--bg-pressed:#ffffff29;--bg-selected:#2a4371;--bg-tab-selected:#233558;--bg-track:#40434a;--border-content:#33353b;--border-strong:#40434a;--border-popup:#40434a;--border-tab-selected:#2e4d89;--fg-strong:#dfe1e5;--fg:#d1d3d9;--fg-secondary:#9fa2a8;--fg-muted:#8c8f95;--fg-faint:#5f6269;
--accent:#3871e1;--on-accent:#ffffff;--link:#71a1fe;--danger:#f57e84;--warning:#d59637;--success:#6db083;--info:#548af7;--bg-feedback-error:#56272b;--border-feedback-error:#80383e;--bg-feedback-warning:#44321d;--border-feedback-warning:#694820;--bg-feedback-success:#203b2a;--border-feedback-success:#29583c;--bg-feedback-info:#233558;--border-feedback-info:#2e4d89;
--fg-editor:#bcbec4;--syn-keyword:#cf8e6d;--syn-string:#6aab73;--syn-number:#2aacb8;--syn-function:#56a8f5;--syn-property:#c77dbb;--syn-tag:#d5b778;--syn-comment:#7a7e85;--chart-1:#3871e1;--chart-2:#42c3d4;--chart-before:#8c8f95;--map-line:#4b5059;
--env-dev-bg:#191a1c;--env-dev-fg:#dfe1e5;--env-dev-line:#5f6269;--env-nonprod-bg:#40434a;--env-nonprod-fg:#dfe1e5;--env-nonprod-line:#5f6269;--env-prod-bg:#dfe1e5;--env-prod-fg:#191a1c;--env-prod-line:#dfe1e5;--kind-deploy:#3871e1;--kind-config:#c77dbb;--kind-database:#2aa395;--kind-events:#b78cf2;--kind-infra:#9fa2a8;--role-lead:#b3ae60;--role-builder:#2aa395;--role-tester:#6db083;--role-reviewer:#c77dbb;--status-testing:#3bb0ba;--status-review:#b78cf2;
--shadow-popup:0 6px 20px rgba(0,0,0,.45);--shadow-dialog:0 0 0 .5px rgba(0,0,0,.6),0 10px 24px rgba(0,0,0,.35),0 24px 72px rgba(0,0,0,.45);
--mono:"JetBrains Mono",ui-monospace,Menlo,monospace;font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:1.4;color:var(--fg)}
.ide[data-theme="light"]{color-scheme:light;
--bg-frame:#e9eaee;--bg-island:#ffffff;--bg-elev:#f7f8f9;--bg-popup:#ffffff;--bg-tooltip:#ffffff;--bg-field:#ffffff;--bg-hover:#00000012;--bg-pressed:#00000020;--bg-selected:#d0dffe;--bg-tab-selected:#e3ebfe;--bg-track:#dddfe4;--border-content:#dddfe4;--border-strong:#d1d3d9;--border-popup:#d1d3d9;--border-tab-selected:#a7c5ff;--fg-strong:#000000;--fg:#000000;--fg-secondary:#5f6269;--fg-muted:#6c707e;--fg-faint:#9fa2a8;
--accent:#3871e1;--on-accent:#ffffff;--link:#2f5eb9;--danger:#c54e58;--warning:#a56906;--success:#338555;--info:#3871e1;--bg-feedback-error:#fff6f5;--border-feedback-error:#ffc4c5;--bg-feedback-warning:#fff6e9;--border-feedback-warning:#f4cd9a;--bg-feedback-success:#f5faf3;--border-feedback-success:#bbdbc2;--bg-feedback-info:#f7f8ff;--border-feedback-info:#bdd3ff;
--fg-editor:#080808;--syn-keyword:#0033b3;--syn-string:#067d17;--syn-number:#1750eb;--syn-function:#00627a;--syn-property:#871132;--syn-tag:#0033b3;--syn-comment:#8c8c8c;--chart-1:#2f5eb9;--chart-2:#1f9483;--chart-before:#8b8e94;--map-line:#aeb3c2;
--env-dev-bg:#ffffff;--env-dev-fg:#000000;--env-dev-line:#a8adbd;--env-nonprod-bg:#dddfe4;--env-nonprod-fg:#000000;--env-nonprod-line:#c3c5cb;--env-prod-bg:#27282e;--env-prod-fg:#ffffff;--env-prod-line:#27282e;--kind-deploy:#3871e1;--kind-config:#871132;--kind-database:#1f9483;--kind-events:#8250c4;--kind-infra:#6c707e;--role-lead:#9e880d;--role-builder:#1f9483;--role-tester:#338555;--role-reviewer:#871132;--status-testing:#0b7c88;--status-review:#8250c4;
--shadow-popup:0 6px 20px rgba(0,0,0,.12);--shadow-dialog:0 0 0 .5px rgba(0,0,0,.1),0 10px 24px rgba(0,0,0,.1),0 24px 72px rgba(0,0,0,.2);}
:where(.ide) *{box-sizing:border-box}
:where(.ide) button{font:inherit;color:inherit;cursor:default;border:0;background:none;padding:0;text-align:left}
:where(.ide) a{color:var(--link);text-decoration:none}
:where(.ide) a:hover{text-decoration:underline}
:where(.ide) h1,:where(.ide) h2{margin:0;font-size:13px;font-weight:600;color:var(--fg-strong)}
:where(.ide) h1{font-size:15px}
.ide button:focus-visible,.ide a:focus-visible,.ide summary:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.ide svg{display:block;flex:none}
.ide ::placeholder{color:var(--fg-muted)}
.mono{font-family:var(--mono);font-size:12px}
.num{text-align:right;font-variant-numeric:tabular-nums}
.sub{font-size:12px;color:var(--fg-secondary)}
.clip{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
```

Text rules that keep 4.5:1 in both themes: status-coloured text only on `--bg-island` (on a tint or on
`--bg-elev` the mark carries the colour and the words are `--fg-strong`); `--fg-muted` not on `--bg-frame` or
`--bg-selected`; `--fg-faint` only for disabled; a syntax comment never holds a fact. Tints are
`color-mix(in srgb, var(--token) N%, transparent)`. Charts: `--chart-1`, `--chart-2`; the earlier period is
`--chart-before`, dashed; failures are always `--danger`.

### 1b. Shared classes (identical in every screen)

```css
.mk{flex:none;display:inline-block;width:12px;height:12px}
.mk[data-s="ok"]{background:var(--success);-webkit-mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20fill-rule%3D%22evenodd%22%20d%3D%22M6%201A5%205%200%201%201%206%2011A5%205%200%200%201%206%201ZM3.041%206.745L5.314%209.018L9.057%204.859L7.943%203.855L5.257%206.839L4.102%205.684Z%22%20fill%3D%22%23000%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat;mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20fill-rule%3D%22evenodd%22%20d%3D%22M6%201A5%205%200%201%201%206%2011A5%205%200%200%201%206%201ZM3.041%206.745L5.314%209.018L9.057%204.859L7.943%203.855L5.257%206.839L4.102%205.684Z%22%20fill%3D%22%23000%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat}
.mk[data-s="bad"]{background:var(--danger);-webkit-mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M3.25%203.25L8.75%208.75M8.75%203.25L3.25%208.75%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat;mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M3.25%203.25L8.75%208.75M8.75%203.25L3.25%208.75%22%20stroke%3D%22%23000%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat}
.mk[data-s="wait"]{background:var(--warning);-webkit-mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M2%208.25L3.25%206.5V4.5A2.75%202.75%200%200%201%208.75%204.5V6.5L10%208.25Z%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cpath%20d%3D%22M4.5%2010H7.5A1.5%201.5%200%200%201%204.5%2010Z%22%20fill%3D%22%23000%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat;mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M2%208.25L3.25%206.5V4.5A2.75%202.75%200%200%201%208.75%204.5V6.5L10%208.25Z%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cpath%20d%3D%22M4.5%2010H7.5A1.5%201.5%200%200%201%204.5%2010Z%22%20fill%3D%22%23000%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat}
.mk[data-s="warn"]{background:var(--warning);-webkit-mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20fill-rule%3D%22evenodd%22%20d%3D%22M6%202L10.25%2010.25L1.75%2010.25ZM5.25%205h1.5v2h-1.5zM5.25%208h1.5v1.5h-1.5z%22%20fill%3D%22%23000%22%2F%3E%3Cpath%20d%3D%22M6%202L10.25%2010.25L1.75%2010.25Z%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat;mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Cpath%20fill-rule%3D%22evenodd%22%20d%3D%22M6%202L10.25%2010.25L1.75%2010.25ZM5.25%205h1.5v2h-1.5zM5.25%208h1.5v1.5h-1.5z%22%20fill%3D%22%23000%22%2F%3E%3Cpath%20d%3D%22M6%202L10.25%2010.25L1.75%2010.25Z%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat}
.mk[data-s="run"]{background:var(--info);-webkit-mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Ccircle%20cx%3D%226%22%20cy%3D%226%22%20r%3D%224.25%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%2F%3E%3Cpath%20d%3D%22M6%201.75A4.25%204.25%200%200%201%206%2010.25Z%22%20fill%3D%22%23000%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat;mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Ccircle%20cx%3D%226%22%20cy%3D%226%22%20r%3D%224.25%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%2F%3E%3Cpath%20d%3D%22M6%201.75A4.25%204.25%200%200%201%206%2010.25Z%22%20fill%3D%22%23000%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat}
.mk[data-s="none"]{background:var(--fg-muted);-webkit-mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Ccircle%20cx%3D%226%22%20cy%3D%226%22%20r%3D%224.25%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat;mask:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2012%2012%22%20fill%3D%22none%22%3E%3Ccircle%20cx%3D%226%22%20cy%3D%226%22%20r%3D%224.25%22%20stroke%3D%22%23000%22%20stroke-width%3D%221.5%22%2F%3E%3C%2Fsvg%3E') center / contain no-repeat}
.shell{position:relative;display:flex;gap:6px;padding:6px 6px 38px;background:var(--bg-frame)}
.page{flex:1;min-width:0;display:flex;flex-direction:column;border-radius:10px;background:var(--bg-island);container:page / inline-size}
.bar{flex:none;display:flex;align-items:center;gap:2px;height:40px;padding:0 8px;border-bottom:1px solid var(--border-content)}
.bar nav,.tabs nav{display:flex;gap:2px}
.view,.tab{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:6px;color:var(--fg-secondary);white-space:nowrap}
:where(.ide) a.view,:where(.ide) a.tab{color:var(--fg-secondary)}
.view:hover,.tab:hover{background:var(--bg-hover);text-decoration:none}
.ide .view[aria-current="page"]{background:var(--bg-pressed);color:var(--fg-strong)}
.dot{width:6px;height:6px;border-radius:50%;background:var(--warning)}
.tabs{flex:none;display:flex;align-items:center;gap:4px;height:38px;padding:0 8px;border-bottom:1px solid var(--border-content)}
.ide .tab[aria-current="page"]{background:var(--bg-tab-selected);box-shadow:inset 0 0 0 1px var(--border-tab-selected);color:var(--fg-strong)}
.tab.more{display:none}
@container page (max-width:1000px){.tab.late:not([aria-current]){display:none}.tab.more{display:flex}}
.badge{min-width:16px;height:16px;padding:0 4px;border-radius:4px;background:var(--bg-pressed);color:var(--fg-strong);font-size:11px;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
.time{display:flex;align-items:center;gap:4px;height:28px;padding:0 8px 0 2px;border-radius:6px;font-size:12px;color:var(--fg-secondary)}
.time[data-past="true"]{padding-right:2px;background:var(--bg-feedback-info);box-shadow:inset 0 0 0 1px var(--border-feedback-info)}
.time .mono{color:var(--fg-strong)}
.vpn{display:flex;align-items:center;gap:4px;height:28px;padding:0 8px;border-radius:6px;font-size:12px}
:where(.ide) a.vpn{color:var(--fg-secondary)}
.vpn:hover{background:var(--bg-hover);text-decoration:none}
.crumbs{display:flex;align-items:center;gap:4px;height:24px;font-size:12px;color:var(--fg-muted)}
.crumbs [aria-current]{color:var(--fg-strong)}
.body{flex:1;display:flex;flex-direction:column;gap:16px;padding:12px 16px 16px}
.head{display:flex;flex-direction:column;gap:6px}
.state{display:flex;align-items:center;gap:8px;min-height:28px}
.state h1{flex:none;white-space:nowrap}
.facts{flex:1}
@container page (max-width:1250px){.state{flex-wrap:wrap}.state h1{margin-right:auto}.facts{order:9;flex:1 0 100%;padding-left:20px}}
.lead1{display:flex;align-items:center;gap:8px;height:32px;padding:0 4px 0 8px;border-radius:6px;background:var(--bg-elev);font-size:12px}
.lead1 .clip{flex:1;color:var(--fg)}
.tell{flex:none;width:200px;height:24px}
.lead1>.ib{margin-left:auto}
.face{flex:none;width:20px;height:20px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;color:var(--role-lead);background:color-mix(in srgb,var(--role-lead) 16%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--role-lead) 40%,transparent)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;height:28px;padding:0 16px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-strong);white-space:nowrap}
:where(.ide) a.btn{color:var(--fg-strong)}
.btn:hover{background:var(--bg-hover);text-decoration:none}
.btn.primary{background:var(--accent);box-shadow:none;color:var(--on-accent)}
.btn.primary:hover{background:color-mix(in srgb,var(--accent) 86%,var(--fg-strong))}
.btn.ghost{padding:0 8px;box-shadow:none;color:var(--fg-secondary)}
.btn.ghost:hover{color:var(--fg-strong)}
.btn.sm{height:24px;padding:0 10px;font-size:12px}
.btn.ghost.sm{padding:0 6px}
.btn:disabled{background:none;box-shadow:inset 0 0 0 1px var(--border-content);color:var(--fg-faint)}
.ib{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;color:var(--fg-muted)}
:where(.ide) a.ib{color:var(--fg-muted)}
.ib:hover{background:var(--bg-hover);color:var(--fg-strong)}
.ib[aria-pressed="true"],.ib[aria-expanded="true"]{background:var(--bg-selected);color:var(--fg-strong)}
.chip,.env,.kind{flex:none;display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 6px;border-radius:4px;font-size:11px;white-space:nowrap}
.chip{box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-secondary)}
.env{font-weight:600;text-transform:uppercase}
.env[data-env="local"]{box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-secondary)}
.env[data-env="dev"]{background:var(--env-dev-bg);color:var(--env-dev-fg);box-shadow:inset 0 0 0 1px var(--env-dev-line)}
.env[data-env="nonprod"]{background:var(--env-nonprod-bg);color:var(--env-nonprod-fg);box-shadow:inset 0 0 0 1px var(--env-nonprod-line)}
.env[data-env="prod"]{background:var(--env-prod-bg);color:var(--env-prod-fg);box-shadow:inset 0 0 0 1px var(--env-prod-line)}
.kind{color:var(--fg-strong);background:color-mix(in srgb,var(--k,var(--kind-infra)) 24%,transparent)}
.kd{flex:none;display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--k,var(--kind-infra))}
[data-k="deploy"]{--k:var(--kind-deploy)}[data-k="config"]{--k:var(--kind-config)}[data-k="database"]{--k:var(--kind-database)}[data-k="events"]{--k:var(--kind-events)}[data-k="infra"]{--k:var(--kind-infra)}
.kd[data-k="config"]{border-radius:2px}
.pick{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.pick:hover{background:var(--bg-hover)}
.pick[aria-pressed="true"]{background:var(--bg-selected);color:var(--fg-strong)}
.sec{display:flex;flex-direction:column;gap:4px;min-width:0}
.sh{display:flex;align-items:center;gap:8px;height:24px}
.sh .end{margin-left:auto;display:flex;align-items:center;gap:4px;font-size:12px}
.sh .n{color:var(--fg-muted);font-size:12px;font-variant-numeric:tabular-nums}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}
@container page (max-width:1250px){.two{grid-template-columns:minmax(0,1fr)}}
.tbl{font-size:12px;border-top:1px solid var(--border-content)}
.tr{position:relative;display:grid;grid-template-columns:var(--cols);column-gap:8px;align-items:center;height:24px;padding:0 4px;border-radius:4px;color:var(--fg-secondary)}
.tr>*{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tr>.mk{overflow:visible}
.tr.th{font-size:11px;color:var(--fg-muted)}
.tr:not(.th):hover,.tr:focus-within{background:var(--bg-hover)}
.tr .c{display:flex;justify-content:center}
.ide .hit{color:var(--fg-strong)}
.hit::after{content:"";position:absolute;inset:0;border-radius:4px}
.hit:hover{text-decoration:none}
.tr>.acts{position:relative;z-index:1;display:flex;justify-content:flex-end;gap:2px;overflow:visible;opacity:0}
.tr>.acts:hover,.tr>.acts:focus-within{z-index:2}
.tr:hover>.acts,.tr:focus-within>.acts,.tr>.acts.on{opacity:1}
.fold{display:flex;align-items:center;gap:6px;height:24px;padding:0 4px;border-radius:4px;font-size:12px;color:var(--fg-secondary)}
.fold:hover{background:var(--bg-hover);color:var(--fg-strong)}
.fold[aria-expanded="true"]>svg{transform:rotate(90deg)}
.field{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:4px;background:var(--bg-field);box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-muted)}
.field:focus-within{box-shadow:inset 0 0 0 1px var(--accent),0 0 0 1px var(--accent)}
.field input,.field textarea{flex:1;min-width:0;padding:0;border:0;outline:0;background:none;font:inherit;color:var(--fg-strong);resize:none}
.kv{display:grid;grid-template-columns:120px minmax(0,1fr);gap:4px 12px;margin:0;font-size:12px}
.kv dt{color:var(--fg-muted)}
.kv dd{margin:0;color:var(--fg-strong)}
.kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.kpi{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px 8px;padding:6px 10px;border-radius:6px;background:var(--bg-elev);font-size:11px;color:var(--fg-secondary)}
:where(.ide) a.kpi{color:var(--fg-secondary)}
.kpi:hover{background:color-mix(in srgb,var(--fg-strong) 8%,var(--bg-elev));text-decoration:none}
.kpi b{display:flex;align-items:center;gap:6px;font-size:15px;font-weight:600;color:var(--fg-strong);font-variant-numeric:tabular-nums;white-space:nowrap}
.beat{width:96px;height:12px}
.out{display:none;margin-left:4px;vertical-align:-1px;color:var(--fg-muted)}
.out svg{display:inline-block;vertical-align:-1px}
a:hover>.out,a:focus-visible>.out{display:inline-block}
.code{margin:0;padding:8px 10px;border-radius:6px;background:var(--bg-elev);font-family:var(--mono);font-size:12px;line-height:1.5;white-space:pre;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:var(--scrollbar-thumb) transparent;color:var(--fg-editor)}
.lns{display:grid;grid-template-columns:minmax(100%,max-content);padding:8px 0}
.lns>*{display:block;min-height:18px;margin:0;padding:0 10px}
.ide{--syn-type:#bcbec4;--syn-annotation:#b3ae60;--syn-shell-command:#c57633;--scrollbar-thumb:#ffffff33;--fg-icon:#ced0d6}
.ide[data-theme="light"]{--syn-type:#000000;--syn-annotation:#9e880d;--syn-shell-command:#0073bf;--scrollbar-thumb:#00000033;--fg-icon:#6c707e}
.sy{color:var(--syn-type)}.sa{color:var(--syn-annotation)}.sx{color:var(--syn-shell-command)}
.sk{color:var(--syn-keyword)}.ss{color:var(--syn-string)}.sn{color:var(--syn-number)}.sf{color:var(--syn-function)}.sp{color:var(--syn-property)}.st{color:var(--syn-tag)}.sc{color:var(--syn-comment)}
.scrim{position:fixed;inset:0;z-index:20}
.ide .scrim:focus-visible{outline:none}
.float{position:absolute;z-index:21;border:1px solid var(--border-popup);border-radius:10px;background:var(--bg-popup);box-shadow:var(--shadow-popup);color:var(--fg-strong)}
.menu{width:288px;padding:6px}
.mi{display:flex;align-items:center;gap:8px;width:100%;height:24px;padding:0 8px;border-radius:4px;white-space:nowrap}
:where(.ide) a.mi{color:var(--fg-strong)}
.mi:hover,.ide .mi:focus-visible{outline:none;background:var(--bg-selected);text-decoration:none}
.mi[aria-disabled="true"]{background:none;color:var(--fg-faint)}
.mi .ic{flex:none;display:flex;width:16px;height:16px;color:var(--fg-icon)}
.mi:hover .ic,.mi:focus-visible .ic{color:var(--fg-strong)}
.mi[aria-disabled="true"] .ic{color:var(--fg-faint)}
.mi .ml{flex:0 1 auto;min-width:48px;overflow:hidden;text-overflow:ellipsis}
.mi .md{flex:0 1000 auto;min-width:0;margin-left:auto;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:var(--fg-muted)}
.mi[data-red="true"]:not([aria-disabled="true"]):not(:hover):not(:focus-visible){color:var(--danger)}
.mf{margin:6px -6px -6px;padding:6px;border-top:1px solid var(--border-content)}
.mf .mi{font-size:12px;color:var(--fg-muted)}
.mi kbd{margin-left:auto;font-family:system-ui,sans-serif;font-size:12px;color:var(--fg-muted)}
.mi:hover kbd,.mi:focus-visible kbd{color:var(--fg-strong)}
.mi svg:last-child:not(:first-child){margin-left:auto;color:var(--fg-muted)}
.msep{height:1px;margin:4px 8px;background:var(--border-content)}
.fly{left:calc(100% - 6px);top:-7px}
.fly.left{left:auto;right:calc(100% - 6px)}
.jl{position:relative;color:var(--link);border-bottom:1px dotted currentColor}
.jl:hover{text-decoration:none;border-bottom-style:solid}
.pop{display:none;position:absolute;z-index:22;left:0;top:calc(100% + 6px);width:240px;padding:6px 10px;border:1px solid var(--border-popup);border-radius:6px;background:var(--bg-tooltip);box-shadow:var(--shadow-popup);font:400 12px/1.4 Inter,system-ui,sans-serif;color:var(--fg);white-space:normal;pointer-events:none}
.pop b{display:block;font-weight:600;color:var(--fg-strong)}
.pop.r{left:auto;right:0}
.jl:hover>.pop,.jl:focus-visible>.pop,.note:hover>.pop,.note:focus-visible>.pop{display:block}
.note{position:relative}
.say{width:320px;padding:8px;display:flex;flex-direction:column;gap:8px}
.quote{display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:4px;background:var(--bg-hover);font-size:12px;color:var(--fg-secondary)}
.quote b{flex:none;max-width:60%;font-weight:600;color:var(--fg-strong)}
.dlgs{position:absolute;inset:0;z-index:30;display:flex;justify-content:center;align-items:flex-start;padding-top:160px}
.dlg{position:relative;z-index:21;width:560px;max-width:calc(100% - 48px);padding:16px;display:flex;flex-direction:column;gap:12px;border-radius:10px;background:var(--bg-popup);box-shadow:inset 0 0 0 1px var(--border-popup),var(--shadow-dialog)}
.dlg .code{background:var(--bg-elev);box-shadow:inset 0 0 0 1px var(--border-content)}
.dlg .kv{grid-template-columns:72px minmax(0,1fr)}
.dlg footer{display:flex;justify-content:flex-end;gap:8px}
.dlg footer .btn{min-width:72px}
.stat{flex:none;display:flex;align-items:center;gap:2px;height:32px;padding:0 8px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.stat>.path{display:block;flex:0 1 auto;min-width:0;padding:0 8px}
.stat>.end{flex:none;margin-left:auto;display:flex;align-items:center;gap:2px}
.stat .bi{display:flex;align-items:center;height:24px;padding:0 6px}
.shell>.stat{position:absolute;left:0;right:0;bottom:0}
.pgs{flex:0 1 auto;display:flex;align-items:center;min-width:0;height:32px;margin:0 -8px 0 8px}
.pge{position:relative;flex:0 1 auto;width:480px;min-width:0;display:flex;align-items:center;height:24px;padding:0 4px 0 0;border:1px solid var(--border-strong);border-right:0;border-radius:6px 0 0 6px;background:var(--bg-island);color:var(--fg);font-size:12px;white-space:nowrap;overflow:hidden}
.pge>*{flex:none}
.pge>.nm{flex:1 1 0;display:flex;align-items:center;gap:6px;min-width:51px;height:22px;padding:0 8px 0 7px;overflow:hidden;color:var(--fg);text-align:left}
.pge .nm>*{flex:none}
.pge .nm b{flex:0 1 auto;min-width:40px;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--fg-strong)}
.pge .nm .w{flex:0 1000 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--fg-secondary)}
.pge>.go{color:var(--link)}
.pge>.ib{width:18px;height:18px;border-radius:4px;color:var(--fg-muted)}
.pge>.go{height:18px;padding:0 6px;border-radius:4px;font-size:12px;line-height:18px}
.pge>.go:hover{background:var(--bg-hover)}
.pge .mk{width:14px;height:14px}
.problem{display:flex;align-items:flex-start;gap:8px;padding:8px 8px 8px 12px;border-radius:6px;background:var(--bg-feedback-warning);box-shadow:inset 0 0 0 1px var(--border-feedback-warning);font-size:12px;color:var(--fg-strong)}
.problem>.mk{margin-top:6px}
.problem>div{flex:1;min-width:0;padding-top:3px}
.problem b{font-weight:600}
.problem summary{width:max-content;margin-top:2px;border-radius:4px;color:var(--fg-secondary);cursor:default}
.problem .code{margin-top:4px}
.empty{display:flex;align-items:center;gap:8px;height:48px;padding:0 4px;font-size:12px;color:var(--fg-secondary)}
.skel{display:block;height:8px;border-radius:4px;background:var(--bg-pressed);animation:skel 1.6s ease-in-out infinite}
@keyframes skel{50%{opacity:.4}}
@media (prefers-reduced-motion:reduce){.skel{animation:none}}
.lead{flex:none;width:320px;display:flex;flex-direction:column;border-radius:10px;background:var(--bg-island)}
@media (max-width:1240px){.lead{position:absolute;z-index:18;top:6px;right:6px;bottom:38px;border:1px solid var(--border-popup);box-shadow:var(--shadow-popup)}}
.lead>header{flex:none;display:flex;align-items:center;gap:6px;height:40px;padding:0 8px 0 12px;border-bottom:1px solid var(--border-content)}
.log{flex:1;display:flex;flex-direction:column;gap:12px;padding:12px}
.log article{display:flex;flex-direction:column;gap:6px;color:var(--fg-strong)}
.log article>header{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--fg-muted)}
.log article>header b{font-size:13px;font-weight:600;color:var(--fg-strong)}
.log ul{margin:0;padding:0 0 0 16px;font-size:12px;color:var(--fg)}
.ask{flex:none;padding:8px;border-top:1px solid var(--border-content);display:flex;flex-direction:column;gap:6px}
.ask .field{height:auto;padding:6px 8px;align-items:flex-end}
.here{display:flex;align-items:center;gap:4px;font-size:12px}
.here>a,.here>b{display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:6px;font-weight:400;box-shadow:inset 0 0 0 1px var(--border-content)}
:where(.ide) .here>a{color:var(--fg)}
.here>a:hover{background:var(--bg-hover);text-decoration:none}
.here>b{font-weight:600;color:var(--fg-strong);background:var(--bg-tab-selected);box-shadow:inset 0 0 0 1px var(--accent)}
.here i{width:12px;height:1px;background:var(--map-line)}
@container page (max-width:1000px){.time .wd,.vpn .wd,.sum,.tr .lo{display:none}.tell{width:140px}.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.tr{grid-template-columns:var(--cols-m,var(--cols))}}
@container page (max-width:880px){.tab.late2:not([aria-current]),.tabs>.gear,.tr .lo2{display:none}.tell{width:120px}.tr{grid-template-columns:var(--cols-s,var(--cols-m,var(--cols)))}}
```

The two rules at the end, `1000px` and `880px`, are new in round 3 (see Narrow, 3).

### 1c. Parts to add when you use one

Each was built by two or more designers; this is the best version of it. Paste only the group you use, after 1b.
Markup in 7. A screen that has its own version keeps it.

**Picked row, list and detail**

```css
.tr[data-on="true"]{background:var(--bg-selected)}
.tr[data-on="true"]>*,.tr[data-on="true"] a,.tr[data-on="true"] .ib{color:var(--fg-strong)}
.split{display:grid;grid-template-columns:minmax(0,1fr) var(--side,400px);gap:16px;align-items:start}
@container page (max-width:1250px){.split{grid-template-columns:minmax(0,1fr)}}
```

**Charts that set the time**

```css
.meas{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:16px}
@container page (max-width:1000px){.meas{grid-template-columns:repeat(3,minmax(0,1fr))}}
.mea{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;font-size:12px;color:var(--fg-secondary)}
.mea b{display:flex;align-items:center;gap:6px;font-weight:600;color:var(--fg-strong);font-variant-numeric:tabular-nums}
.plot{position:relative;grid-column:1 / -1;height:36px;border-radius:4px;background:var(--bg-elev)}
.plot>svg{position:absolute;inset:0;width:100%;height:100%}
.scrub{-webkit-appearance:none;appearance:none;position:absolute;left:0;bottom:0;width:100%;height:100%;margin:0;background:transparent;cursor:ew-resize}
.scrub::-webkit-slider-runnable-track{height:100%;background:transparent}
.scrub::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:3px;height:100%;border-radius:1px;background:var(--fg-strong)}
.scrub::-moz-range-track{height:100%;background:transparent}
.scrub::-moz-range-thumb{width:3px;height:100%;border:0;border-radius:1px;background:var(--fg-strong)}
.scrub:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}
```

**A number, closer**

```css
.peek{width:320px;padding:10px 12px 8px;display:flex;flex-direction:column;gap:8px;font-size:12px}
.peek>header{display:flex;align-items:center;gap:6px;height:24px;color:var(--fg-secondary)}
.peek>header h2,.peek>header b{font-size:13px;font-weight:600;color:var(--fg-strong)}
.peek>svg{width:100%;height:64px}
.peek .kv{grid-template-columns:minmax(0,1fr) auto;gap:4px 12px}
.peek .kv dt{color:var(--fg-secondary)}
.peek .kv dd{text-align:right;font-variant-numeric:tabular-nums}
.peek>footer{display:flex;align-items:center;gap:2px;margin-top:2px;padding-top:8px;border-top:1px solid var(--border-popup)}
.row2{display:flex;justify-content:space-between;gap:12px;font-size:11px;color:var(--fg-secondary);font-variant-numeric:tabular-nums}
.row2>span{display:flex;align-items:center;gap:4px}
button.kpi{width:100%}
.kpi[aria-expanded="true"]{box-shadow:inset 0 0 0 1px var(--accent)}
```

**Diff lines**

```css
.dl{display:block;margin:0 -10px;padding:0 10px}
.dl[data-d="-"]{background:color-mix(in srgb,var(--danger) 16%,transparent)}
.dl[data-d="+"]{background:color-mix(in srgb,var(--success) 16%,transparent)}
```

**Stages of a release**

```css
.stages{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
.stage{position:relative;display:grid;gap:2px;padding:6px 10px;border-radius:6px;background:var(--bg-elev);font-size:12px;color:var(--fg-secondary)}
:where(.ide) a.stage{color:var(--fg-secondary)}
.stage>span{display:flex;align-items:center;gap:6px;min-width:0}
.stage b{font-weight:600;color:var(--fg-strong)}
.stage:hover{background:color-mix(in srgb,var(--fg-strong) 8%,var(--bg-elev));text-decoration:none}
.stage[aria-pressed="true"]{background:var(--bg-tab-selected);box-shadow:inset 0 0 0 1px var(--border-tab-selected)}
.stage+.stage::before{content:"";position:absolute;left:-16px;top:50%;width:16px;border-top:1px solid var(--map-line)}
.stage[data-s="none"]::before,.stage[data-s="wait"]::before{border-top-style:dashed}
```

**What just happened, on the page**

```css
.after{display:flex;align-items:center;gap:8px;min-height:32px;padding:4px 4px 4px 8px;border-radius:6px;background:var(--bg-elev);font-size:12px;color:var(--fg-strong)}
.after .clip{flex:1}
```

**Switch**

```css
.sw{flex:none;display:inline-flex;width:28px;height:16px;padding:2px;border-radius:8px;background:var(--bg-track)}
.sw::after{content:"";width:12px;height:12px;border-radius:50%;background:var(--on-accent)}
.sw[data-on="true"]{justify-content:flex-end;background:var(--accent)}
```

**Action as a link**

```css
.lk{color:var(--link);white-space:nowrap}
.lk:hover{text-decoration:underline}
```

**The IDE around it**

```css
.tbar{flex:none;display:flex;align-items:center;gap:10px;height:40px;padding:0 8px 0 14px;color:var(--fg-strong)}
.lights{display:flex;gap:8px;width:64px}
.lights i{width:12px;height:12px;border-radius:50%;background:var(--border-strong)}
.grp{display:flex;align-items:center;height:28px;border-radius:8px;background:color-mix(in srgb,var(--fg-strong) 6%,transparent)}
.gb{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:8px;font-weight:500;white-space:nowrap}
:where(.ide) a.gb{color:var(--fg-strong)}
.gb.sq{padding:0 6px;color:var(--fg-secondary)}
.gb:hover{background:var(--bg-hover);text-decoration:none}
.stripe{flex:none;display:flex;flex-direction:column;gap:4px;width:58px;padding:0 2px 6px}
.sb{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:44px;border-radius:6px;font-size:11px;line-height:1.2;color:var(--fg-secondary);text-align:center}
:where(.ide) a.sb{color:var(--fg-secondary)}
.sb:hover{background:var(--bg-hover);text-decoration:none}
.ide .sb[aria-pressed="true"]{background:var(--bg-selected);color:var(--fg-strong)}
.sb .badge{position:absolute;top:2px;right:6px}
.isl{position:relative;display:flex;flex-direction:column;min-width:0;border-radius:10px;background:var(--bg-island)}
.twh{flex:none;display:flex;align-items:center;gap:6px;height:40px;padding:0 8px 0 12px;border-bottom:1px solid var(--border-content)}
.twh h3{margin:0 6px 0 0;font-size:13px;font-weight:600;color:var(--fg-strong);white-space:nowrap}
.stat{flex:none;display:flex;align-items:center;gap:2px;height:32px;padding:0 8px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.si{flex:none;display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:6px;font-variant-numeric:tabular-nums}
:where(.ide) a.si{color:var(--fg-secondary)}
.si:hover{background:var(--bg-hover);text-decoration:none}
.si[aria-expanded="true"]{background:var(--bg-pressed);color:var(--fg-strong)}
```

## 2. Script

`data-props` (single quotes outside; `show` opens one floating part so it can be seen on a board):

```text
data-props='{"theme":{"editor":"enum","options":["Islands Dark","Islands Light"],"default":"Islands Dark"},"show":{"editor":"enum","options":["nothing","menu","point","confirm","lead"],"default":"nothing"},"$preview":{"width":1440,"height":1132}}'
```

First line of `renderVals()`; return `theme`. It takes `Islands Light` and a bare `light`:

```js
const theme = /light/i.test(this.props.theme ?? '') ? 'light' : 'dark';
```

Root element: `<div class="ide shell" data-theme="{{theme}}" style="min-height: 1132px">`, the height equal to `$preview`.

Importing: `<dc-import name="Map" theme="{{theme}}" …>`. A light board is a wrapper whose template is one
`<dc-import name="Azure" theme="light" hint-size="1440px,1132px"></dc-import>`.
`Map` also takes `at="10:37"` (state follows that time), `fit="true"` (shrinks below 1066 px), `open="api"`
(that node's menu open), and two functions, which a child declares in
`data-props` as `"ask":{"editor":null}` (keep a link for when one is absent): `ask="{{askMap}}"` (event, thing) and `plan="{{planMap}}"` (id of a change).

Words of the marks (once per screen):

```js
const WORD = { ok: 'Healthy', bad: 'Failing', wait: 'Waits for you', warn: 'To watch', run: 'Deploying', none: 'Not yet' };
```

Methods, pasted into `class Component`. Time (needed by the chrome):

```js
  // Time is one control for the whole view. state.t is a minute of the day, or null for now.
  componentDidMount() {
    if (typeof window === 'undefined') return;
    if (this.watchOutside) this.watchOutside();
    this.iv = setInterval(() => {
      const s = this.state || {};
      if (s.t == null) { if (!s.paused) this.setState({ tick: (s.tick || 0) + 1 }); return; }
      if (!s.playing) return;
      const t = s.t + (s.rate || 300) / 60;
      this.setState(t >= 658 ? { t: null, playing: false, paused: false } : { t });
    }, 1000);
  }
  componentWillUnmount() { if (this.iv) clearInterval(this.iv); if (this.onPress) document.removeEventListener('pointerdown', this.onPress, true); }
  hm(m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.floor(m) % 60).padStart(2, '0'); }
  clockOf() {
    const s = this.state || {}, live = s.t == null, min = live ? 658 : s.t, sec = 39480 + (s.tick || 0);
    const moving = live ? !s.paused : !!s.playing;
    return {
      min, live, past: !live, moving, still: !moving, hm: this.hm(min), word: s.paused ? 'paused' : 'live',
      clock: live ? this.hm(sec / 60) + ':' + String(sec % 60).padStart(2, '0') : this.hm(min),
      tip: moving ? 'Pause' : live ? 'Resume' : 'Play from ' + this.hm(min), rate: (s.rate || 300) + '×',
      toggle: () => this.setState(live ? { paused: !s.paused } : { playing: !s.playing }),
      speed: () => this.setState({ rate: { 300: 600, 600: 60, 60: 300 }[s.rate || 300] }),
      now: () => this.setState({ t: null, playing: false, paused: false })
    };
  }
```

Menus, composer, confirm (needed by 5):

```js
  // Menus, the composer and the confirm: one is open at a time, in state.float.
  // A press outside closes a menu, a peek or the composer and still does what it was meant for. A confirm stays.
  // openKind: renderVals sets it to the kind of what is open, or ''.
  watchOutside() {
    this.onPress = (ev) => {
      const el = (ev.composedPath && ev.composedPath()[0]) || ev.target;
      if (!this.openKind || this.openKind === 'ask' || !el || !el.closest || el.closest('.float')) return;
      if (this.opener && this.opener.contains(el)) return;
      this.back = null;
      this.setState({ float: null, fly: '' });
    };
    document.addEventListener('pointerdown', this.onPress, true);
  }
  // Says in the news what an item did, when the page itself does not change.
  done(text) { this.hide({ ran: { s: 'ok', word: 'Done', text } }); }
  at(ev, w, h) {
    this.opener = (ev && ev.currentTarget) || null;
    const el = ev && ev.currentTarget, root = el && el.closest && el.closest('.shell');
    if (ev && ev.preventDefault) ev.preventDefault();
    if (!root) return { x: '480px', y: '240px', left: false };
    const R = root.getBoundingClientRect(), b = el.getBoundingClientRect(), z = R.width / root.offsetWidth || 1;
    const mouse = ev.type === 'contextmenu' && ev.clientX > 0;
    const x = ((mouse ? ev.clientX : b.left) - R.left) / z, y = ((mouse ? ev.clientY : b.bottom + 2) - R.top) / z;
    return { x: Math.max(8, Math.min(x, root.offsetWidth - w - 8)) + 'px', y: Math.max(8, Math.min(y, root.offsetHeight - h - 8)) + 'px', left: x + w * 2 > root.offsetWidth };
  }
  show(float) {
    if (typeof document !== 'undefined') {
      if (!(this.state || {}).float) this.back = document.activeElement;
      setTimeout(() => { const el = document.getElementById('float'); if (el) el.focus(); }, 0);
    }
    this.setState({ float, fly: '' });
  }
  hide(more) {
    const b = this.back;
    this.back = null;
    this.setState({ float: null, ...more });
    if (b && b.focus) setTimeout(() => b.focus(), 0);
  }
  keys(ev) {
    if (ev.key === 'Escape') { ev.preventDefault(); this.hide(); return; }
    const menu = ev.currentTarget.closest('[role="menu"]');
    if (!menu || (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp')) return;
    ev.preventDefault();
    const xs = [...menu.querySelectorAll('[role="menuitem"]')], i = xs.indexOf(ev.currentTarget);
    xs[(i + (ev.key === 'ArrowDown' ? 1 : xs.length - 1)) % xs.length].focus();
  }
  // The one menu shape (INTEGRATION.md, 3.1). openIn and goTo are lists of [name, href]; changes are rows.
  // copies: what else can be copied, as texts. watch: 'P' it can be pinned, 'W' it can alert; '' neither.
  // In the past every thing gets Compare with Now; one with a history also gets restore, a row of its own.
  shape({ href, openIn = [], goTo = [], secret, copies = [], watch = 'PW', changes = [], incident, ask, past, restore }) {
    const one = (t, xs) => (xs.length === 0 ? [] : xs.length === 1 ? [[t + ' ' + xs[0][0], xs[0][1] || (() => this.done('Opens the ' + xs[0][0] + ' in the IDE'))]] : [[t, xs]]);
    const copy = (t) => () => this.done('Copied: ' + t.replace('Copy ', ''));
    const eye = [...(watch.includes('P') ? [['Pin to Band', () => this.done('Pinned to the band')]] : []), ...(watch.includes('W') ? [['Alert Me When…', ask]] : []), ...(incident ? [['Add to Incident', () => this.done('Added to what the Lead has gathered')]] : [])];
    return [
      ['Open', href, '↩'], ...one('Open In', openIn), ...(goTo.length ? ['-', ...one('Go To', goTo)] : []),
      '-', ['Copy Name', copy('Copy Name'), '⌘C'], ...copies.map((t) => [t, copy(t), t === 'Copy Resource ID' ? '⌥⇧⌘C' : '']), ...(secret ? [] : [['Copy az Command', copy('Copy az Command')]]), ['Copy Link', copy('Copy Link')],
      ...(past ? ['-', ['Compare with Now', 'Compare.dc.html'], ...(restore ? [restore] : [])] : []),
      ...(changes.length ? ['-', ...changes] : []),
      ...(eye.length ? ['-', ...eye] : []),
      '-', ['Ask the Lead', ask, '⌘L']
    ];
  }
  // The tabs that do not fit at this width. The one he is on always stays in the bar.
  moreTabs(ev) {
    const el = ev && ev.currentTarget, page = el && el.closest && el.closest('.page'), on = page && page.querySelector('.tabs [aria-current]');
    const w = page ? page.offsetWidth : 1000, cur = on ? on.textContent.trim() : '';
    return [...(w > 880 ? [] : ['Environments', 'Resources']), 'Logs', 'Access', 'Cost', ...(w > 880 ? [] : ['Azure Settings'])].filter((t) => !cur.startsWith(t))
      .map((t, n) => ({ t, href: t.replace('Azure ', '') + '.dc.html', id: n ? 'more' + n : 'float' }));
  }
  // rows: '-' a separator · [text, href, key] a link · [text, fn, key] an action · [text, null, reason] disabled · [text, [['a', href], ['b']]] a submenu
  items(rows) {
    const s = this.state || {};
    return rows.map((r, n) => {
      const [t, to, key] = r === '-' ? [] : r;
      const sub = Array.isArray(to), link = typeof to === 'string';
      return {
        t, sep: r === '-', link, sub, act: r !== '-' && !link && !sub, id: n === 0 ? 'float' : 'mi' + n,
        href: link ? to : '', key: to === null ? '' : key || '', why: to === null ? key : '', off: to === null ? 'true' : 'false',
        items: sub ? to.map(([x, href]) => ({ t: x, href: href || '', link: !!href, act: !href, go: () => this.done('Opens the ' + x + ' in the IDE') })) : [], open: sub && s.fly === t, go: sub ? () => this.setState({ fly: s.fly === t ? '' : t }) : to || (() => {})
      };
    });
  }
```

Heartbeat (only where a row has one):

```js
  // 48 half hours, oldest first: '.' healthy, '!' to watch, 'x' failing, ' ' no data. Height says it too.
  beat(s) {
    const d = (c, h) => [...s].map((x, i) => (x === c ? 'M' + (i * 2 + 1) + ' 12v-' + h : '')).join('') || 'M0 0';
    return { ok: d('.', 4), warn: d('!', 8), bad: d('x', 12) };
  }
```

Code, menu, confirm and news to the popup standard (`popups/POPKIT.md`, `popups/STANDARD.md`, `popups/NEWSBAR.md`). Copy it whole; name the
page's own method `vals()` and end with `renderVals() { return this.std(this.vals()); }`. A second menu, or a peek with a command, is added in `std`:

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
  // Which group of the menu a row belongs to, and its icon: one order and one icon for an action, on every page.
  ROWS = [
    [1, /^(Open$|Open the |Show Its|Filter by|Show It$|Read )/, 'M2.5 3.5h11v9h-11ZM2.5 6.5h11'], [7, /^(Set Exception|Show Bodies|Hide)/, 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3'], [2, /^(Trace a Request)/, 'M3 8h9.5M8.5 4l4 4-4 4'], [2, /^(Go To|Go to|Find Usages)/, 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5'], [2, /^(Open In|Open in|Open .* in |Open Delivery|Open Pull|Show in Azure)/, 'M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3'],
    [3, /^Copy|^Export/, 'M5.5 5.5h8v8h-8ZM10.5 3.5V2.5h-8v8h1'], [4, /^(Restore|Undo|Put Back|End )/, 'M5 3 2 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6'], [4, /^(Move Traffic|Move |Shift)/, 'M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13'],
    [4, /^(Restart|Replay|Renew|Set Up Again|Sign In)/, 'M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3'], [4, /^(Activate|Extend|Deactivate|Grant)/, 'M4 7.5h8v6H4ZM5.5 7.5V5a2.5 2.5 0 0 1 5 0'], [4, /^(Silence|Acknowledge|Unsilence|Remove Silence)/, 'M4 11V7a4 4 0 0 1 8 0v4l1 1H3ZM6.75 13.75h2.5M3 3l10 10'], [4, /^(Let the Lead|New Factory|New Ticket|New Task|Start an Incident|Approve)/, 'M4 14.25V2.25M4 2.75h8.5L10.25 5.75l2.25 3H4'],
    [4, /^(Set|Edit|Change|Update|Turn|Fix|Replace|Raise|Make Like|Swap|Check Out|Disable|Hold|Release|Reject|Scale|Resolve|Close|Add as|Rename|Clean)/, 'm3 13 .75-3L11 2.75 13.25 5 6 12.25ZM9.5 4.25l2.25 2.25'], [5, /^(Run|Retry|Deploy|Start|Debug|Test|Send|Explain|Follow )/, 'M5 3.5v9L12.5 8Z'], [5, /^(Open a Console|Console)/, 'M2 3.5h12v9H2ZM4.5 6l2 2-2 2M8.5 10h3'], [5, /^(Cancel|Stop|Disconnect)/, 'M4.5 4.5h7v7h-7Z'],
    [6, /^(Compare)/, 'M5 2.5v7M1.5 6h7M7.5 13h7'], [6, /^(What |Same Request|Who |Show Around|Show History|See What|Analyze)/, 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11M8 5v3l2 1.5'], [7, /^(Pin|Unpin)/, 'M5.5 2h5M6.5 2v4L4.5 9h7l-2-3V2M8 9v5'], [7, /^(Alert|Make an Alert)/, 'M4 11V7a4 4 0 0 1 8 0v4l1 1H3ZM6.75 13.75h2.5'], [7, /^(Add to|Watch)/, 'M8 3v10M3 8h10'],
    [8, /^(Delete|Discard|Remove|Purge|Drop)/, 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 9h6l.5-9M6.75 7v4M9.25 7v4'], [9, /^(Ask the Lead|Tell the Lead)/, 'M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z']
  ];
  // What a submenu leads to has the icon of its kind.
  KINDS = [[/File|Source|YAML|Commit/, 'M4 2h5l3 3v9H4ZM9 2v3h3'], [/Pull|Branch/, 'M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 10.5V6L8.5 3'], [/Log|Output/, 'M2.5 4h11M2.5 8h11M2.5 12h7'], [/Terminal|Console/, 'M2 3.5h12v9H2ZM4.5 6l2 2-2 2M8.5 10h3'], [/Database|Postgres|Redis|Query|Storage/, 'M3 4c0-2 10-2 10 0s-10 2-10 0v8c0 2 10 2 10 0V4M3 8c0 2 10 2 10 0'], [/Run|Pipeline/, 'M5 3.5v9L12.5 8Z'], [/HTTP|Request|Endpoint|Portal|Browser/, 'M8 2.25a5.75 5.75 0 1 0 0 11.5 5.75 5.75 0 0 0 0-11.5M2.25 8h11.5M8 2.25c2.2 1.8 2.2 9.7 0 11.5M8 2.25c-2.2 1.8-2.2 9.7 0 11.5'], [/Ticket|Alert|Incident/, 'M2.5 4.5h11v7h-11ZM6 4.5v7'], [/./, 'M8 1.75 13.5 5v6L8 14.25 2.5 11V5ZM2.5 5 8 8.25 13.5 5M8 8.25v6']];
  // The menu standard on ready rows: groups in order, an icon each, red last, the Lead in the foot.
  menuStd(m) {
    if (!m || !m.items) return m;
    let g = 1;
    const kind = (t) => this.KINDS.find((k) => k[0].test(t))[1], ask = m.items.find((r) => /^(Ask|Tell) the Lead/.test(r.t));
    const rows = m.items.filter((r) => !r.sep && r !== ask).map((r, n) => { const k = this.ROWS.find((x) => x[1].test(r.t)); if (k) g = k[0]; return { ...r, key: r.off !== 'true' && /[a-z]{3}/.test(r.key || '') ? '' : r.key, g, n, known: !!k, d: k ? k[2] : kind(r.t), red: g === 8 && k ? 'true' : 'false', items: (r.items || []).map((j) => ({ ...j, d: kind(j.t) })) }; });
    const icons = rows.some((r) => r.known);
    rows.sort((a, b) => a.g - b.g || a.n - b.n);
    const items = rows.flatMap((r, n) => [...(n && rows[n - 1].g !== r.g ? [{ sep: true, icon: false, link: false, act: false, sub: false, t: '', items: [], id: 'gap' + n }] : []), { ...r, icon: icons, id: n ? 'mi' + n : 'float' }]);
    return { ...m, items, ask: ask ? ask.go : null, askT: 'Ask the Lead about ' + (m.name && m.name.length < 13 ? m.name : 'this') };
  }
  // The confirm standard: rows in one order, the command in colour, Cancel in focus only when something is lost.
  askStd(a) {
    if (!a) return a;
    const ORDER = ['Does', 'Now', 'Costs', 'As', 'Stands', 'Watch', 'Undo'], typed = !!(a.field || a.note || a.reason), at = (k) => (ORDER.indexOf(k) < 0 ? 1.5 : ORDER.indexOf(k)), lose = /^(Delete|Discard|Remove|Clean|Purge|Reject|Cancel|Stop|Disable)/.test(a.title);
    const words = (v) => { const m = /^((?:az|docker|brew|devtunnel) .*?)((?:, | with | again|$).*)$/.exec(String(v)); return m ? [...this.code(m[1], 'sh').map((x) => ({ c: x.c + ' mono', t: x.t })), { c: '', t: m[2] }] : [{ c: '', t: String(v) }]; };
    // Each command starts a line of its own; the digits an id starts with are no number.
    const sh = (t) => t.split(/\n(?=(?:az|docker) )/).flatMap((l, i) => [...(i ? [{ c: '', t: '\n' }] : []), ...this.code(l, 'sh')]).map((x, i, xs) => (x.c === 'sn' && xs[i + 1] && /^[A-Za-z]/.test(xs[i + 1].t) ? { ...x, c: '' } : x));
    const cmd = String(a.cmd || ''), http = /^(POST|PUT|PATCH) (\S+)\n([\s\S]*)$/.exec(cmd);
    return { ...a, ps: http ? [{ c: 'sk', t: http[1] }, { c: '', t: ' ' + http[2] + '\n' }, ...this.code(http[3], 'json')] : sh(cmd), rows: (a.rows || []).map((r) => ({ ...r, ps: words(r.v) })).sort((x, y) => at(x.k) - at(y.k)), no: lose && !typed ? 'float' : 'no', ok: lose || typed ? 'ok' : 'float' };
  }
  // News is a card in the status bar (NEWSBAR.md): what was done or runs by itself.
  newsStd(r) {
    if (!r) return null;
    const text = String(r.text || r), run = / runs in Terminal$/.test(text), t = text.replace(/ runs in Terminal$/, '');
    return { t, w: run ? 'runs in Terminal' : '', run, s: r.s || (run ? 'run' : 'ok'), word: r.word || (run ? 'Running' : 'Done'), tip: text, role: r.s === 'bad' ? 'alert' : 'status' };
  }
  std(v) { return { ...v, newsCard: this.newsStd(v.ran), ask: this.askStd(v.ask), menu: this.menuStd(v.menu) }; }
  renderVals() { return this.std(this.vals()); }
```

What `vals()` returns for them (`live` makes any row answer to a right-click, the kebab and Ask):

```js
const s = this.state || {}, set = (o) => this.setState(o), time = this.clockOf(), past = time.past;
const live = (thing, opens, changes = []) => {           // thing: { s, name, sub }
  const t = { sub: '', word: WORD[thing.s], ...thing };
  const ask = (ev) => this.show({ kind: 'say', ...this.at(ev, 320, 140), thing: t });
  const rows = this.shape({ ...opens, changes, ask, past, incident: t.s === 'bad' });
  return { ...t, rows, more: 'Actions for ' + t.name, tell: ask, menu: (ev) => this.show({ kind: 'menu', thing: t, rows, ...this.at(ev, 288, rows.length * 24 + 38) }) };
};
const plan = (id) => { if (PLAN[id]) this.show({ kind: 'ask', id }); };      // PLAN[id] = [title, env, command, [[k, v]], yes, ran, more]. more: only for a choice or a field (5)
const change = (t, id) => (past ? [t, null, 'Back to Now first'] : [t, () => plan(id)]);
// row = live({ s: 'bad', name: 'api', sub: '3.1% 5xx' }, { href: 'App.dc.html', openIn: [['Logs', 'Logs.dc.html'], ['Terminal']], goTo: [['Infra File'], ['Ticket', 'Main.dc.html']] }, [change('Move Traffic…', 'rollback')])

// show tweak: which floating part starts open
const spot = { x: '300px', y: '480px', left: false };
const demo = { menu: { kind: 'menu', ...spot, thing: row, rows: row.rows }, point: { kind: 'say', ...spot, thing: row }, confirm: { kind: 'ask', id: 'rollback' } }[this.props.show ?? ''];
const fl = s.float === undefined ? demo : s.float, is = (kind) => !!fl && fl.kind === kind;
this.openKind = fl ? fl.kind : '';                       // tells watchOutside() (block above) what is open
const p = is('ask') ? PLAN[fl.id] : null;
const lead = s.lead === undefined ? this.props.show === 'lead' : s.lead;
const send = (text) => this.hide({ lead: true, said: { ...fl.thing, text } });
return {
  theme, time,
  tellTip: 'Quotes this page: PAGE, ' + time.hm + '. ↩ sends',
  tellPage: (ev) => { const t = ev.key === 'Enter' ? ev.target.value.trim() : ''; if (!t) return; ev.target.value = ''; set({ told: t, said: { s: h.s, word: h.word, name: 'PAGE', sub: time.hm, text: t } }); },
  // and: line: { text: s.told ? 'You: “' + s.told + '” I’m reading it.' : '…the read…', fix: true }
  more: is('more') ? fl : null, openMore: (ev) => this.show({ kind: 'more', items: this.moreTabs(ev), ...this.at(ev, 288, 180) }),
  menu: is('menu') ? { ...fl, ...fl.thing, items: this.items(fl.rows), fly: 'float menu fly' + (fl.left ? ' left' : '') } : null,
  say: is('say') ? { ...fl, ...fl.thing, quick: ['Why?', 'Fix it', 'Watch it'].map((t) => ({ t, go: () => send(t) })) } : null,
  typed: (ev) => { this.text = ev.target.value; }, send: () => { const t = (this.text || '').trim(); this.text = ''; if (t) send(t); },
  ask: p ? { title: p[0], env: p[1], cmd: p[2], rows: p[3].map(([k, v]) => ({ k, v })), yes: p[4], run: () => this.hide({ ran: { s: 'run', word: 'Running', text: p[5] + ' runs in Terminal' } }) } : null,
  ran: s.ran || null, dismiss: () => set({ ran: null }), close: () => this.hide(), keys: (ev) => this.keys(ev),
  lead, leadOn: lead ? 'true' : 'false', openLead: () => set({ lead: !lead }), closeLead: () => set({ lead: false }), said: s.said || null
};
```

## 3. Chrome

First child of `.page`. A screen changes one thing: which tab has `aria-current="page"` (a resource page marks
Resources; Activity, Trace a Request and Incident mark System). The board, ticket and Delivery mark `Board`
in the first bar and have no Azure tabs. Badges: runs that fail or wait (2), alerts firing (4).

```html
<div class="bar">
<nav aria-label="Views">
<a class="view" href="Main.dc.html">Board</a>
<button class="view">Standup</button>
<button class="view">Design</button>
<button class="view">Browser</button>
<button class="view">Factory</button>
<a class="view" aria-current="page" href="Azure.dc.html">Azure<i class="dot" role="img" aria-label="Nonprod is failing"></i></a>
</nav>
</div>
<div class="tabs">
<nav aria-label="Azure">
<a class="tab" aria-current="page" href="Azure.dc.html">System</a>
<a class="tab late2" href="Environments.dc.html">Environments</a>
<a class="tab late2" href="Resources.dc.html">Resources</a>
<a class="tab" href="Pipeline.dc.html">Pipelines <span class="badge" title="Runs that wait for you or failed">2</span></a>
<a class="tab" href="Alerts.dc.html">Alerts <span class="badge" title="Alerts firing">4</span></a>
<a class="tab late" href="Logs.dc.html">Logs</a>
<a class="tab late" href="Access.dc.html">Access</a>
<a class="tab late" href="Cost.dc.html">Cost</a>
<button class="tab more" aria-haspopup="menu" title="More tabs" onClick="{{openMore}}">More <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button>
</nav>
<span style="flex: 1"></span>
<button class="ib" aria-label="Search Azure" title="Search Everywhere, Azure tab (⇧⇧)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"></circle><path d="m10.5 10.5 3 3"></path></svg></button>
<a class="vpn" href="Settings.dc.html" title="Connected. Private resources can be read"><span class="mk" data-s="ok" role="img" aria-label="Connected"></span><span class="wd">VPN</span></a>
<div class="time" role="group" aria-label="Time" data-past="{{time.past}}">
<button class="ib" onClick="{{time.toggle}}" aria-label="{{time.tip}}" title="{{time.tip}}"><sc-if value="{{time.moving}}" hint-placeholder-val="{{ true }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9"></path></svg></sc-if><sc-if value="{{time.still}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5v9L12.5 8Z"></path></svg></sc-if></button>
<span class="mono">{{time.clock}}</span>
<sc-if value="{{time.live}}" hint-placeholder-val="{{ true }}"><span class="wd">{{time.word}}</span></sc-if>
<sc-if value="{{time.past}}" hint-placeholder-val="{{ false }}"><button class="btn ghost sm wd" onClick="{{time.speed}}" title="Playing speed">{{time.rate}}</button><button class="btn sm" onClick="{{time.now}}">Back to Now</button></sc-if>
</div>
<a class="ib gear" href="Settings.dc.html" aria-label="Azure settings" title="Azure settings"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2"></circle><path d="M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"></path></svg></a>
</div>
```

**Narrow.** `Narrow.dc.html` shows it at 1100, 900 and 720. The page decides (it is a size container), so a docked Lead
counts too. The current tab always stays in the bar; `moreTabs()` (block 2) lists what the bar left out.

| | Page over 1000 px | 1000 and under | 880 and under |
| --- | --- | --- | --- |
| Tabs under More | none | Logs, Access, Cost | and Environments, Resources, Azure Settings |
| Time | all | drops the word "live" and the speed; Pause, the clock and Back to Now stay | the same |
| VPN, environment switch | mark and words | the mark; the words in the tooltip | the same |
| The Lead's line | one row, the sentence clips first | field 140 px | field 120 px. Put the cause in the first 40 characters |
| Numbers | six across | three across | the same |
| Table | `--cols` | `--cols-m`, cells `.lo` go | `--cols-s`, cells `.lo2` go |
| Map, `fit="true"` | whole | shrinks; from 900 px each line keeps its telling part | the same |

A table names its narrow columns itself: `style="--cols: …; --cols-m: …; --cols-s: …"`, with `lo` or `lo2` on the head cell
and the row's cell. First to go: the heartbeat, then a second date or size, then the speech icon (the menu has Ask). Never the
mark, the name or the number that is wrong. The Lead's window docks from a 1240 px **window** and floats below. Put More next to
the other floating parts (5):

```html
<sc-if value="{{more}}" hint-placeholder-val="{{ false }}">
<div class="float menu" role="menu" aria-label="More" style="left: {{more.x}}; top: {{more.y}}">
<sc-for list="{{more.items}}" as="i" hint-placeholder-count="3"><a class="mi" id="{{i.id}}" role="menuitem" href="{{i.href}}" onKeyDown="{{keys}}">{{i.t}}</a></sc-for>
</div>
</sc-if>
```

**Time is one control on every page** (`.time`, above). Now: Pause and Resume. In the past the group turns blue,
shows the time, a speed and Back to Now. A page follows it by comparing: each fact has a minute, show it when
`time.min >= hh * 60 + mm`; the title says "at 10:37". In the past changes grey out with "Back to Now first" and the primary button goes, with two exceptions,
which act on now: **Compare with Now**, on every thing (`shape()` adds it), and **Restore to This Time…**, on a thing with a history (a
config key, a flag, a traffic split, a scale rule). It asks first; its command carries the time shown and its confirm says
"back now". When the thing was then as it is now, it stays greyed and says so. Pass it as `restore` in `opens`:
`restore: min < 637 ? ['Restore to This Time…', () => plan('restoreAt')] : ['Restore to This Time…', null, 'It was the same at ' + time.hm + ' as it is now']`. A page with no history shows its facts of now under
`<div class="empty">No history for this. Shown as of now</div>`. To enter the past on your page, any time that
names a change may be a button: `set({ t: 637, playing: false })`.

**Breadcrumb**, first in `.body`, only on a page that is not a tab:

```html
<nav class="crumbs" aria-label="Breadcrumb"><a href="Resources.dc.html">Resources</a><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg><span aria-current="page">Container App <span class="mono">api</span></span></nav>
```

New screens' files: `Resources`, `Logs`, `Activity`, `Redis`, `Storage`, `Network` (`.dc.html`).

## 4. Page head

The state in words, its facts, at most one primary; under it the Lead's line. Nothing wrong: no primary.
The line is on every page, one row, in this order: the Lead's read (one sentence, clips first), at most one button (what the
Lead proposes, never the same as the primary), the field "Tell the Lead…", the button that opens the window. With no read,
`line.text` is `''` and the face, the field and the button stay. Enter sends with the page quoted and leaves the window
closed; the line answers. In `tellTip` and `tellPage` (block 2) put your page's name for `PAGE`.

```html
<header class="head">
<div class="state"><span class="mk" data-s="{{h.s}}" role="img" aria-label="{{h.word}}"></span><h1>{{h.title}}</h1><span class="sub clip facts" title="{{h.facts}}">{{h.facts}}</span>
<sc-if value="{{h.act}}" hint-placeholder-val="{{ true }}"><button class="btn primary" onClick="{{h.go}}">{{h.act}}</button></sc-if></div>
<div class="lead1" aria-label="The Lead says"><span class="face" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><sc-if value="{{line.text}}" hint-placeholder-val="{{ true }}"><span class="clip" aria-live="polite" title="{{line.text}}">{{line.text}}</span></sc-if>
<sc-if value="{{line.fix}}" hint-placeholder-val="{{ true }}"><button class="btn sm" onClick="{{fix}}">Let the Lead Fix It</button></sc-if>
<div class="field tell" title="{{tellTip}}"><input type="text" aria-label="Tell the Lead" placeholder="Tell the Lead…" onKeyDown="{{tellPage}}"></div>
<button class="ib" aria-label="Open the Lead’s window" title="Open the Lead’s window" aria-pressed="{{leadOn}}" onClick="{{openLead}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5"></rect><path d="M10 3v10"></path></svg></button></div>
</header>
```

Environment switch, when the page has one, sits in `.state` before the primary:

```html
<div role="group" aria-label="Environment" style="display: flex; gap: 4px"><sc-for list="{{envs}}" as="e" hint-placeholder-count="3"><button class="pick" onClick="{{e.pick}}" aria-pressed="{{e.on}}" title="{{e.tip}}"><span class="env" data-env="{{e.id}}">{{e.id}}</span><span class="mk" data-s="{{e.s}}" role="img" aria-label="{{e.word}}"></span>{{e.sum}}</button></sc-for></div>
```

## 5. What floats (last children of `.shell`, in this order)

One is open at a time (`state.float`). **A press outside closes a menu, a peek or the composer and still reaches what was pressed**, as
the IDE's own `Popup` does on the desktop, so a click is never spent on closing. There is no backdrop; `watchOutside()` does it, and needs
`this.openKind`. Only the confirm keeps a backdrop. Escape and Cancel close too; focus goes back. Keys are handled
on the items themselves, never globally.

**Context menu.** Right-click on the name (its `.hit` covers the row) and the kebab open the same one. `shape()` gives the
order of `popups/STANDARD.md` 1 (`menuStd()` sorts the rows, gives each its icon, and puts the Lead in the foot, ⌥⌘I). `copies: ['Copy Value', 'Copy Resource ID']` adds what else can be copied; `watch: ''`, `'P'` or
`'W'` when a thing cannot be pinned or cannot alert. A blocked item stays, greyed, its reason where the shortcut would be.

```html
<sc-if value="{{menu}}" hint-placeholder-val="{{ false }}">
<div class="float menu" role="menu" aria-label="{{menu.name}}" style="left: {{menu.x}}; top: {{menu.y}}">
<sc-for list="{{menu.items}}" as="i" hint-placeholder-count="8">
<sc-if value="{{i.sep}}" hint-placeholder-val="{{ false }}"><div class="msep" role="separator"></div></sc-if>
<sc-if value="{{i.link}}" hint-placeholder-val="{{ true }}"><a class="mi" id="{{i.id}}" role="menuitem" href="{{i.href}}" onKeyDown="{{keys}}"><sc-if value="{{i.icon}}" hint-placeholder-val="{{ true }}"><span class="ic"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{i.d}}"></path></svg></span></sc-if><span class="ml">{{i.t}}</span><kbd>{{i.key}}</kbd></a></sc-if>
<sc-if value="{{i.act}}" hint-placeholder-val="{{ false }}"><button class="mi" id="{{i.id}}" role="menuitem" data-red="{{i.red}}" aria-disabled="{{i.off}}" title="{{i.why}}" onClick="{{i.go}}" onKeyDown="{{keys}}"><sc-if value="{{i.icon}}" hint-placeholder-val="{{ true }}"><span class="ic"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{i.d}}"></path></svg></span></sc-if><span class="ml">{{i.t}}</span><sc-if value="{{i.why}}" hint-placeholder-val="{{ false }}"><span class="md">{{i.why}}</span></sc-if><kbd>{{i.key}}</kbd></button></sc-if>
<sc-if value="{{i.sub}}" hint-placeholder-val="{{ false }}"><div style="position: relative"><button class="mi" role="menuitem" aria-haspopup="menu" aria-expanded="{{i.open}}" onClick="{{i.go}}" onKeyDown="{{keys}}"><sc-if value="{{i.icon}}" hint-placeholder-val="{{ true }}"><span class="ic"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{i.d}}"></path></svg></span></sc-if><span class="ml">{{i.t}}</span><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button><sc-if value="{{i.open}}" hint-placeholder-val="{{ false }}"><div class="{{menu.fly}}" role="menu" aria-label="{{i.t}}"><sc-for list="{{i.items}}" as="j" hint-placeholder-count="3"><sc-if value="{{j.link}}" hint-placeholder-val="{{ true }}"><a class="mi" role="menuitem" href="{{j.href}}" onKeyDown="{{keys}}"><span class="ic"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{j.d}}"></path></svg></span><span class="ml">{{j.t}}</span></a></sc-if><sc-if value="{{j.act}}" hint-placeholder-val="{{ false }}"><button class="mi" role="menuitem" onClick="{{j.go}}" onKeyDown="{{keys}}"><span class="ic"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{j.d}}"></path></svg></span><span class="ml">{{j.t}}</span></button></sc-if></sc-for></div></sc-if></div></sc-if>
</sc-for>
<sc-if value="{{menu.ask}}" hint-placeholder-val="{{ true }}"><div class="mf"><button class="mi" role="menuitem" onClick="{{menu.ask}}" onKeyDown="{{keys}}"><span class="ic"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg></span><span class="ml">{{menu.askT}}</span><kbd>⌥⌘I</kbd></button></div></sc-if>
</div>
</sc-if>
```

**Point and say.** The composer opens where he points, with the thing quoted. From "Ask the Lead" in any menu and from
the speech icon on a row. Sending opens the Lead's window with the quote.

```html
<sc-if value="{{say}}" hint-placeholder-val="{{ false }}">
<div class="float say" role="group" aria-label="Tell the Lead" style="left: {{say.x}}; top: {{say.y}}">
<div class="quote"><span class="mk" data-s="{{say.s}}" role="img" aria-label="{{say.word}}"></span><b class="clip" title="{{say.name}}">{{say.name}}</b><span class="clip" title="{{say.sub}}">{{say.sub}}</span></div>
<div class="field" style="height: auto; padding: 6px 4px 6px 8px; align-items: flex-end"><textarea id="float" rows="2" aria-label="Say what you want" placeholder="Say what you want" onInput="{{typed}}" onKeyDown="{{keys}}"></textarea><button class="ib" aria-label="Send to the Lead" title="Send (⌘↩)" onClick="{{send}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"></path></svg></button></div>
<div style="display: flex; gap: 6px"><sc-for list="{{say.quick}}" as="q" hint-placeholder-count="3"><button class="btn sm" onClick="{{q.go}}" onKeyDown="{{keys}}">{{q.t}}</button></sc-for></div>
</div>
</sc-if>
```

**Confirm.** Every change. Rows in this order, only those that apply: Does, Now (who is on it), Costs, As, Stands, Watch, Undo (`askStd()` sorts them).
**As** says which role it runs with: `['As', 'you, Contributor until 12:40']`. Restore Issuer… and Move Traffic… have it; so has every
change that runs with a role that ends. The
layer never dims. Prod adds the row `Watch: This changes prod.` The yes button is the verb, and has the focus; Cancel has it when something is lost, a field when there is one.
It closes on an answer only.

```html
<sc-if value="{{ask}}" hint-placeholder-val="{{ false }}">
<div class="dlgs">
<div class="scrim"></div>
<section class="dlg" role="alertdialog" aria-modal="true" aria-label="{{ask.title}}">
<div style="display: flex; align-items: center; gap: 8px"><h2 style="flex: 1">{{ask.title}}</h2><span class="env" data-env="{{ask.env}}">{{ask.env}}</span></div>
<pre class="code"><sc-for list="{{ask.ps}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></pre>
<dl class="kv"><sc-for list="{{ask.rows}}" as="r" hint-placeholder-count="3"><dt>{{r.k}}</dt><dd><sc-for list="{{r.ps}}" as="t" hint-placeholder-count="2"><span class="{{t.c}}">{{t.t}}</span></sc-for></dd></sc-for></dl>
<footer><button class="btn" id="{{ask.no}}" onClick="{{close}}" onKeyDown="{{keys}}">Cancel</button><button class="btn primary" id="{{ask.ok}}" onClick="{{ask.run}}" onKeyDown="{{keys}}">{{ask.yes}}</button></footer>
</section>
</div>
</sc-if>
```

*With a choice or a field* (a branch, how long, a new value, a reason): these go between the title and the command, because the
command follows them. Let `PLAN[id]` be a function of the choice when the command changes with it.

```html
<sc-if value="{{ask.hasOpts}}" hint-placeholder-val="{{ false }}"><div role="group" aria-label="{{ask.label}}" style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px"><span class="sub" style="width: 80px">{{ask.label}}</span><sc-for list="{{ask.opts}}" as="o" hint-placeholder-count="3"><button class="pick" aria-pressed="{{o.on}}" onClick="{{o.pick}}" onKeyDown="{{keys}}">{{o.t}}</button></sc-for></div></sc-if>
<sc-if value="{{ask.field}}" hint-placeholder-val="{{ false }}"><div style="display: flex; align-items: center; gap: 4px"><span class="sub" style="width: 80px">{{ask.field}}</span><div class="field" style="flex: 1"><input type="text" id="float" aria-label="{{ask.field}}" value="{{ask.value}}" onInput="{{ask.type}}" onKeyDown="{{keys}}"></div></div></sc-if>
```
```js
// PLAN[id][6] = { label: 'Branch', opts: ['main', 'Another…'] } or { field: 'Value', value: 'orders-ca-01' }
const extra = (p && p[6]) || {}, opt = (fl && fl.opt) || 0;
// in ask: hasOpts: !!extra.opts, label: extra.label || '', field: extra.field || '', value: s.typed === undefined ? extra.value || '' : s.typed,
//   opts: (extra.opts || []).map((t, i) => ({ t, on: i === opt ? 'true' : 'false', pick: () => set({ float: { ...fl, opt: i } }) })),
//   type: (ev) => set({ typed: ev.target.value })
// and clear typed in run and close: this.hide({ typed: undefined })
```

**News**, after yes: a card inside the status bar, the last child of the bar. Nothing floats above the page and nothing takes the focus. `ran` stays
`{ s, word, text }` or a sentence; `newsStd()` makes `newsCard` of it. Something that failed is `role="alert"`. Several are pages: one card, the others its edges (`Everywhere`).
The bar is 32 high and stands at the bottom of `.shell`, whose bottom padding is 38: the root's `min-height` and `$preview` count it.

```html
<footer class="stat" aria-label="Status bar"><span class="path clip">Azure <span aria-hidden="true">›</span> <span style="color: var(--fg-strong)">System</span></span><span class="end"><span class="bi">main</span></span><sc-if value="{{newsCard}}" hint-placeholder-val="{{ false }}"><div class="pgs"><div class="pge" role="{{newsCard.role}}"><button class="nm" title="{{newsCard.tip}}" onClick="{{dismiss}}"><span class="mk" data-s="{{newsCard.s}}" role="img" aria-label="{{newsCard.word}}"></span><b>{{newsCard.t}}</b><span class="w">{{newsCard.w}}</span></button><sc-if value="{{newsCard.run}}" hint-placeholder-val="{{ true }}"><a class="go" href="Tools.dc.html" title="Show it in Terminal">Show</a></sc-if><button class="ib" aria-label="Dismiss" title="Dismiss. It stays in Notifications" onClick="{{dismiss}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></sc-if></footer>
```

**Tooltip.** `title` on the control: the action's name, then its shortcut in brackets. A clipped text has its full text in
`title`. **Link into the IDE**: what it opens shows on hover.

```html
<button class="jl" type="button">CertificateExpiryMapper.cs:41<span class="pop"><b>Opens in the editor</b>The line that trims the Issuer</span></button>
```

**Code.** Every command, query, KQL, JSON, YAML and C# goes through `this.code(text, lang)`: a list of `{ c, t }`, drawn in one `sc-for` of spans. A block (`.code`)
keeps its lines, is cut at its edge and scrolls sideways; no ellipsis in it. A block made of lines with a mark of their own is `class="code lns"`, each line a
direct child, its coloured words inside it. A style for a line names `.lns>*`, never `span`: it would hit the words. `tokcheck.py` finds the slip.

## 6. The Lead's window

**Rule: closed by default. It opens when he asks** (the line's button, a sent composer, Send Fix), and the app remembers how
he left it. On the canvas it starts open only on `Ask` and `Incident`. He can tell the Lead something without it (4). From 1240 px it docks and the page
narrows; below, it floats over the page. The page's facts never live only in it. Sibling of `.page`:

```html
<sc-if value="{{lead}}" hint-placeholder-val="{{ false }}">
<aside class="lead" aria-label="Lead">
<header><span class="face" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><h2 style="flex: 1">Lead</h2><button class="ib" aria-label="Close the Lead’s window" title="Close" onClick="{{closeLead}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></header>
<div class="log" role="log" aria-label="Messages">
<article aria-label="Lead, 10:52"><header><span class="face" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><b>Lead</b><time>10:52</time><span>ORD-812 in nonprod</span></header><span>One or two sentences.</span><ul><li>Evidence, each a link</li></ul><div style="display: flex; flex-wrap: wrap; gap: 6px"><button class="btn sm">Move Traffic…</button></div></article>
<sc-if value="{{said}}" hint-placeholder-val="{{ false }}"><article aria-label="You"><header><b>You</b><time>10:58</time></header><div class="quote"><span class="mk" data-s="{{said.s}}" role="img" aria-label="{{said.word}}"></span><b class="clip">{{said.name}}</b><span class="clip">{{said.sub}}</span></div><span>{{said.text}}</span></article><span class="sub" role="status">The Lead reads it…</span></sc-if>
</div>
<div class="ask"><div class="field"><textarea rows="2" aria-label="Message the Lead" placeholder="Message the Lead"></textarea><button class="ib" aria-label="Send" title="Send (⌘↩)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"></path></svg></button></div></div>
</aside>
</sc-if>
```

## 7. Parts of a page

**Buttons.** 28 px in the head and in dialogs, `sm` (24) in rows and lines. "…" when it asks first. Title Case.

```html
<button class="btn primary">Restore Issuer…</button> <button class="btn">Cancel</button> <button class="btn sm">Let the Lead Fix It</button> <button class="btn ghost sm">Later</button> <button class="btn" disabled>Off</button>
<button class="ib" aria-label="Show Diff" title="Show Diff (⌘D)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5v7M1.5 6h7M7.5 13h7"></path></svg></button>
```

**Mark, chips.** The six states: `ok bad wait warn run none`. A mark beside its word is `aria-hidden`, alone it has `role="img"`,
`aria-label` and `title`. Environments: `local dev nonprod prod`. Kinds of change: `deploy config database events infra`.

```html
<span class="mk" data-s="bad" role="img" aria-label="Failing" title="Failing"></span>
<span class="env" data-env="nonprod">nonprod</span> <span class="chip">v7</span> <span class="kind" data-k="config">Config</span> <span class="kd" data-k="deploy" role="img" aria-label="Release"></span>
```

**Section, table, fold.** Wrong things in full, worst first; the rest behind one line. `--cols` has exactly one
`minmax(0,1fr)`; numbers are `.num`, marks `.c`. Two tables side by side use `.two` and share `--cols`. Row
actions: Ask, then the kebab, before them at most two from the ★ column of `INTEGRATION.md`; 28 px each.

```html
<section class="sec" aria-label="Apps">
<div class="sh"><h2>Apps</h2><span class="n">{{count}}</span><span class="end"><a href="Resources.dc.html">All</a></span></div>
<div class="tbl" role="table" aria-label="Apps" style="--cols: 12px minmax(0,1fr) 96px 64px 52px">
<div class="tr th" role="row"><span></span><span role="columnheader">Name</span><span role="columnheader">24 h</span><span class="num" role="columnheader">5xx</span><span></span></div>
<sc-for list="{{rows}}" as="r" hint-placeholder-count="3"><div class="tr" role="row"><span class="mk" data-s="{{r.s}}" role="img" aria-label="{{r.word}}" title="{{r.word}}"></span><a class="hit mono" href="{{r.href}}" title="{{r.name}}" onContextMenu="{{r.menu}}">{{r.name}}</a><svg class="beat" viewBox="0 0 96 12" fill="none" stroke-width="1.5" role="img" aria-label="{{r.beatText}}"><title>{{r.beatText}}</title><path d="{{r.beat.ok}}" style="stroke: var(--map-line)"></path><path d="{{r.beat.warn}}" style="stroke: var(--warning)"></path><path d="{{r.beat.bad}}" style="stroke: var(--danger)"></path></svg><span class="num">{{r.v}}</span><span class="acts"><button class="ib" aria-label="Ask the Lead about {{r.name}}" title="Ask the Lead (⌘L)" onClick="{{r.tell}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg></button><button class="ib" aria-label="{{r.more}}" title="{{r.more}}" aria-haspopup="menu" onClick="{{r.menu}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01" stroke-width="2"></path></svg></button></span></div></sc-for>
</div>
<button class="fold" aria-expanded="{{open}}" onClick="{{toggle}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg>{{rest}} healthy</button>
</section>
```
```js
const RANK = { bad: 0, wait: 1, warn: 2, run: 3, none: 4, ok: 5 };
const loud = all.filter((r) => RANK[r.s] < 4).sort((a, b) => RANK[a.s] - RANK[b.s]), quiet = all.filter((r) => RANK[r.s] >= 4);
// returned: rows: s.open ? [...loud, ...quiet] : loud, rest: String(quiet.length), open: s.open ? 'true' : 'false', toggle: () => set({ open: !s.open })
```

**Paging and filter.** A long list shows 12, then a fold-shaped button. From 12 rows the filter sits in `.sh .end`.

```html
<button class="fold" onClick="{{more12}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg>Show 12 more</button>
<div class="field" style="width: 200px; height: 24px"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"></circle><path d="m10.5 10.5 3 3"></path></svg><input type="search" aria-label="Filter apps" placeholder="Filter" value="{{q}}" onInput="{{filter}}"></div>
```
```js
const q = s.q || '', found = all.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())), n = s.n || 12;
// returned: q, filter: (ev) => set({ q: ev.target.value, n: 12 }), rows: found.slice(0, n), hasMore: found.length > n, more12: () => set({ n: n + 12 })
```

**Facts.** `<dl class="kv"><dt>Image</dt><dd class="clip" title="…">2026.12.26.4</dd></dl>`

**Number.** Six across at most. The mark shows only when it is not healthy; the right-hand word only when it changed.

```html
<section class="kpis" aria-label="Signals"><a class="kpi" href="Journey.dc.html" title="api 5xx: 3.1%, Failing, was 0.1%"><span class="clip">api 5xx</span><span class="clip">was 0.1%</span><b><span class="mk" data-s="bad" role="img" aria-label="Failing"></span>3.1%</b><svg width="56" height="18" viewBox="0 0 56 18" fill="none" aria-hidden="true"><polyline points="0,16 40,16 44,4 50,3 56,4" stroke-width="1.5" style="stroke: var(--danger)"></polyline></svg></a></section>
```

**Code.** `<pre class="code">` with `.sk` keyword, `.ss` string, `.sn` number, `.sf` function or command, `.sp` property or
flag, `.st` YAML key, `.sc` comment.

**Problem**, for a read that failed: his words, one fix, Azure's words under Details. In place of the section it could not fill.

| What happened | Button |
| --- | --- |
| Key Vault is behind a network rule | Connect VPN |
| You need Key Vault Reader here | Activate in PIM… |
| Your Azure sign-in has ended | Sign In to Azure… |
| Shared with another team: not readable with this sign-in | none |

```html
<div class="problem" role="status"><span class="mk" data-s="warn" role="img" aria-label="To watch"></span><div><b>Key Vault is behind a network rule</b><details><summary>Details</summary><pre class="code">Public network access is disabled and request is not from a trusted service nor via an approved private link.</pre></details></div><button class="btn sm">Connect VPN</button></div>
```

**Empty and loading.** Empty says so in one line. Loading keeps the table head and shows three rows of bars.

```html
<div class="empty"><span class="mk" data-s="ok" role="img" aria-label="Healthy"></span>Nothing is failing</div>
<div class="tr" aria-hidden="true"><span></span><span class="skel" style="width: 60%"></span><span class="skel"></span><span class="skel"></span><span></span></div>
```

### Parts of 1c

**List and detail.** A picked row, its detail beside it, below it when narrow. `--side` is the detail's width.

```html
<div class="split" style="--side: 400px"><div class="tbl" role="table" aria-label="Keys" style="--cols: 12px minmax(0,1fr)"><sc-for list="{{rows}}" as="r" hint-placeholder-count="3"><div class="tr" role="row" data-on="{{r.on}}"><span class="mk" data-s="{{r.s}}" role="img" aria-label="{{r.word}}"></span><button class="hit mono" aria-pressed="{{r.on}}" title="{{r.name}}" onClick="{{r.pick}}" onContextMenu="{{r.menu}}">{{r.name}}</button></div></sc-for></div><section class="sec" aria-label="Detail"><h2>{{d.name}}</h2></section></div>
```

**Charts that set the time.** Dragging any of them moves the whole view. The plot's height sets the handle's.

```html
<div class="meas" style="--n: 5"><sc-for list="{{meas}}" as="m" hint-placeholder-count="5"><div class="mea" title="{{m.tip}}"><span class="clip">{{m.label}}</span><b>{{m.v}}</b><div class="plot"><svg viewBox="0 0 118 36" preserveAspectRatio="none" fill="none" aria-hidden="true"><polyline points="{{m.pts}}" stroke-width="1.5" vector-effect="non-scaling-stroke" style="stroke: var(--chart-1)"></polyline></svg><input class="scrub" type="range" min="540" max="658" value="{{scrubAt}}" onInput="{{scrub}}" onChange="{{scrub}}" aria-label="Time, from 09:00 to now" aria-valuetext="{{time.hm}}"></div></div></sc-for></div>
```
```js
// returned: scrubAt: Math.round(time.min), scrub: (ev) => { const m = Number(ev.target.value); set({ t: m >= 658 ? null : m, playing: false }); }
```

**Diff.** The sign stays in the text, so colour is not the only sign.

```html
<pre class="code"><sc-for list="{{diff}}" as="l" hint-placeholder-count="3"><span class="dl" data-d="{{l.d}}">{{l.d}} {{l.t}}</span></sc-for></pre>
```

**Stages**: Build, Dev, Nonprod, Prod, on a board, a ticket and Delivery. The line into a stage that waits is dashed.
`Pipeline` keeps its own, with the jobs inside each stage.

```html
<div class="stages"><sc-for list="{{stages}}" as="st" hint-placeholder-count="4"><button class="stage" data-s="{{st.s}}" aria-pressed="{{st.on}}" onClick="{{st.pick}}" onContextMenu="{{st.menu}}" title="{{st.name}}: {{st.word}}, {{st.sub}}"><span><span class="mk" data-s="{{st.s}}" role="img" aria-label="{{st.word}}"></span><b>{{st.name}}</b><span class="mono" style="margin-left: auto">{{st.at}}</span></span><span class="clip" style="display: block">{{st.sub}}</span></button></sc-for></div>
```

**As read at.** When a read fails or he is offline, what was read before stays, and the section says when, in place of its count.
Its marks turn `none`, with `Healthy at 08:14` as their word: an old state is never shown as today's.

```html
<div class="sh"><h2>Apps</h2><span class="n">as read at 08:14</span></div>
```

**After.** What a change did, on the page, until he dismisses it. The news is for what runs elsewhere.

```html
<div class="after" role="status"><span class="mk" data-s="{{note.s}}" role="img" aria-label="{{note.word}}"></span><span class="clip" title="{{note.text}}">{{note.text}}</span><button class="ib" aria-label="Dismiss" title="Dismiss" onClick="{{note.close}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div>
```

**Every click answers.** A thing under the pointer does something he can see, at once, and its tooltip says what before he clicks:

- a **number** opens its page, and says so: "Opens Trace a Request". Its peek (below) comes after a rest of 600 ms, or with F1;
- a **row or box that leaves the page** says "Opens …" and shows an arrow under the pointer:
  `<a class="hit" …>{{r.name}}<span class="out" aria-hidden="true">@open12@</span></a>`;
- a **change in a list of causes** moves the time: "Shows the minute before";
- an **item whose work is not on the page** (Copy, Pin, Open In) says so in the news: `this.done('Copied: Name')`.

**A number, closer** (System). A click opens it, a second click or Escape closes it, Enter in it or a double-click on the number opens the
page. The number over the morning with the changes marked, what it is made of (two or three rows, only what is known), then Open, Compare
with Now (in the past), Pin, Alert, Ask. The tile is a `<button class="kpi">` with `aria-haspopup="dialog"` and `aria-expanded`.
Build its data as `closer()` and `peekOf()` in `Azure.dc.html` do.

```html
<sc-if value="{{peek}}" hint-placeholder-val="{{ false }}">
<div class="float peek" role="dialog" aria-label="{{peek.name}}, closer" style="left: {{peek.x}}; top: {{peek.y}}">
<header><sc-if value="{{peek.loud}}" hint-placeholder-val="{{ false }}"><span class="mk" data-s="{{peek.s}}" role="img" aria-label="{{peek.word}}"></span></sc-if><h2>{{peek.name}}</h2><b>{{peek.v}}</b><span class="clip" style="margin-left: auto">{{peek.d}}</span></header>
<svg viewBox="0 0 296 64" preserveAspectRatio="none" fill="none" role="img" aria-label="{{peek.says}}"><path d="M0 63.5H296" vector-effect="non-scaling-stroke" style="stroke: var(--border-content)"></path><path d="{{peek.marks}}" stroke-dasharray="2 3" vector-effect="non-scaling-stroke" style="stroke: var(--fg-muted)"></path><polyline points="{{peek.later}}" stroke-width="1.5" vector-effect="non-scaling-stroke" style="stroke: var(--map-line)"></polyline><polyline points="{{peek.pts}}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="stroke: {{peek.line}}"></polyline></svg>
<div class="row2"><span>{{peek.from}}</span><span>{{peek.to}}</span></div>
<sc-if value="{{peek.hasNews}}" hint-placeholder-val="{{ true }}"><div class="row2"><sc-for list="{{peek.news}}" as="n" hint-placeholder-count="2"><span><span class="kd" data-k="{{n.k}}" aria-hidden="true"></span>{{n.t}}</span></sc-for></div></sc-if>
<dl class="kv"><sc-for list="{{peek.rows}}" as="r" hint-placeholder-count="3"><dt class="clip" title="{{r.k}}">{{r.k}}</dt><dd>{{r.v}}</dd></sc-for></dl>
<footer><a class="btn sm" id="float" href="{{peek.href}}" title="Opens the page (↩)" onKeyDown="{{keys}}">Open {{peek.page}}<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h9.5M8.5 4l4 4-4 4"></path></svg></a><span style="flex: 1"></span><sc-if value="{{peek.past}}" hint-placeholder-val="{{ false }}"><a class="ib" href="Compare.dc.html" aria-label="Compare with Now" title="Compare with Now" onKeyDown="{{keys}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5v7M1.5 6h7M7.5 13h7"></path></svg></a></sc-if><button class="ib" aria-label="{{peek.pinText}}" title="{{peek.pinText}}" onClick="{{peek.pin}}" onKeyDown="{{keys}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2h5M6.5 2v4L4.5 9h7l-2-3V2M8 9v5"></path></svg></button><button class="ib" aria-label="Alert Me When…" title="Alert Me When…" onClick="{{peek.alert}}" onKeyDown="{{keys}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11V7a4 4 0 0 1 8 0v4l1 1H3ZM6.75 13.75h2.5"></path></svg></button><button class="ib" aria-label="Ask the Lead" title="Ask the Lead (⌘L)" onClick="{{peek.tell}}" onKeyDown="{{keys}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg></button></footer>
</div>
</sc-if>
```

**Switch**, inside the button or menu row that flips it: `<span class="sw" data-on="{{on}}" role="img" aria-label="{{onText}}"></span>`

**News with an action** stands in the status bar too, one action as a word: `.pge>.go`. Several: `pages()` in `popups/NEWSBAR.md`; see `Everywhere`.

**The IDE around it**, only on a board about the IDE (`Editor`, `Everywhere`, `Tools`): title bar 40 px, stripes 58 px,
islands with 6 px between, status bar 32 px. No time control and no "Tell the Lead…" there. Copy the stripes from `Editor.dc.html`.

```html
<header class="tbar" aria-label="Title bar"><span class="lights" aria-hidden="true"><i></i><i></i><i></i></span><div class="grp"><button class="gb" title="Project">orders<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button><button class="gb" title="Branch">main<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button></div><a class="gb" href="Main.dc.html" title="Work (⌘1)">Work<i class="dot" role="img" aria-label="Azure needs you"></i></a><span style="flex: 1"></span><a class="gb sq" href="Everywhere.dc.html" aria-label="Search Everywhere" title="Search Everywhere (⇧⇧)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"></circle><path d="m10.5 10.5 3 3"></path></svg></a><button class="gb sq" aria-label="Settings" title="Settings (⌘,)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2"></circle><path d="M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"></path></svg></button></header>
<footer class="stat" aria-label="Status bar"><span class="clip" style="flex: 1; padding-left: 6px">orders › source › Api</span><a class="si" href="Everywhere.dc.html" title="Azure"><span class="mk" data-s="bad" role="img" aria-label="Failing"></span>nonprod failing · 4 wait</a><button class="si">41:37</button></footer>
```

## 8. Patterns to reuse

**Suspects** (System, Incident, Delivery, Alerts): what landed before the first failure, each tested three ways: it landed
*before*, the failing *stack* goes through it, dev does *not* have it. More ticks, higher. Each row has its diff and its
undo. Order, facts and ticks are the same everywhere: `Certificates:Issuer emptied` 3, `api r-0f3a2` 2,
`20261226_AddRotation` 1. Copy the section `Suspects` from `Azure.dc.html`.

**Heartbeat**: `beat()` and the `24 h` column above. 48 half hours; height says the state too. Never invent a blip.

**Margin note**: the Lead's word on one thing, on the thing. At most one per list.

```html
<button class="ib note" aria-label="The Lead’s note: {{r.note}}"><span class="face" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span class="pop r"><b>Lead</b>{{r.note}}</span></button>
```

**You are here**: on every resource page, at the right end of the breadcrumb row. Callers left, what it calls right.

```html
<nav class="here" aria-label="Neighbours"><a href="App.dc.html"><span class="mk" data-s="warn" role="img" aria-label="To watch"></span>bff</a><i></i><b><span class="mk" data-s="bad" role="img" aria-label="Failing"></span>api</b><i></i><a href="Postgres.dc.html"><span class="mk" data-s="warn" role="img" aria-label="To watch"></span>Postgres</a></nav>
```

**The map** takes three functions, so its menus act on your page: `ask(ev, thing)`, `plan(id)`, `pin(ev, thing)`. Without one, Ask opens
`Ask`, a change opens its page and Pin to Band does nothing.

**Catch Me Up** (System, the band, Activity): plays from when he last looked; the Lead's line tells each change as it lands.

## 9. Icons

16 px, `currentColor`; use 12 or 14 by changing `width` and `height`. An action has the same icon everywhere.

| Name | SVG |
| --- | --- |
| `more` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01" stroke-width="2"></path></svg>` |
| `search` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"></circle><path d="m10.5 10.5 3 3"></path></svg>` |
| `right` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg>` |
| `left` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg>` |
| `down` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg>` |
| `play` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5v9L12.5 8Z"></path></svg>` |
| `pause` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9"></path></svg>` |
| `copy` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"></rect><path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5"></path></svg>` |
| `editor` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"></path></svg>` |
| `diff` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5v7M1.5 6h7M7.5 13h7"></path></svg>` |
| `undo` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3 2 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6"></path></svg>` |
| `ask` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg>` |
| `logs` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h7"></path></svg>` |
| `send` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"></path></svg>` |
| `close` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg>` |
| `vpn` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.75 13 3.5V8c0 3-2.2 5.2-5 6.25C5.2 13.2 3 11 3 8V3.5Z"></path></svg>` |
| `check` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"></path></svg>` |
| `run` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3"></path></svg>` |
| `clock` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"></circle><path d="M8 5v3l2 1.5"></path></svg>` |
| `open` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h9.5M8.5 4l4 4-4 4"></path></svg>` |
| `window` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5"></rect><path d="M10 3v10"></path></svg>` |
| `gear` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2"></circle><path d="M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"></path></svg>` |
| `flag` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg>` |
| `pin` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2h5M6.5 2v4L4.5 9h7l-2-3V2M8 9v5"></path></svg>` |
| `bell` | `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11V7a4 4 0 0 1 8 0v4l1 1H3ZM6.75 13.75h2.5"></path></svg>` |

## 10. Budgets and the last look

Words in the default state, as `check.mjs` counts them, imports included:

| Screen | Words |
| --- | --- |
| A tab (System, Resources, Alerts…) | 400 |
| One resource | 350 |
| A request, an incident, a ticket (a story) | 450 |
| A board of parts or states | 350 |
| A component (the map) | 120 |
| The parts (`Signals`), the kit at three sizes (`Narrow`) | no budget |

Before you report:

1. `check.mjs` finds nothing, except a link to a screen that is still being drawn. 0 hex, 0 off-scale.
2. Also run it with `--props '{"show":"menu"}'`, `point`, `confirm`, `lead`, and with `--state '{"t":638}'`.
3. The first line says the state; one filled button at most; wrong first, healthy folded.
4. Every row opens something, has a menu, and its clipped text has a `title`.
5. Column widths and gaps add up at 1428 and at 1088 (page width), and at 1102 with the Lead docked.
6. No status-coloured text on a tint; every fill has its ink in both themes.
7. Labels are those of `INTEGRATION.md`; commands and facts match the other screens.
8. In the past only Compare with Now and Restore to This Time… work; both act on now, the second asks first.
9. The Lead's line has "Tell the Lead…", names your page, and stays one row at 1440 and 1100.
10. `min-height` equals `$preview` height.
