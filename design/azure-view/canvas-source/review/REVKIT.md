# REVKIT: the blocks of the review window

Revision 3 (28 Dec 2026): code never wraps, one rule; the parts the designers lacked are in the table. Revision 2: events and chat are the task window's own; news is a card in the status bar.

The owner: "it should follow the same design ... lets avoid reinventing the wheel". So a part is the product's wherever the product has one. Paths are under
`src/`; `task/` and `shared/` are in `src/features/factory/`. A part you add goes the same way: look first, and give the reason in your report if nothing fits.

| Part | Is | From, or why it is new |
| --- | --- | --- |
| An event (`.ev`), a run of them folded, Activity | The product's | `task/HistoryRow.tsx`, `HistoryWords.tsx`, `Activity.tsx`, `Activity.module.css` |
| A message (`.ms`), his and the Lead's; working, with three dots; chips under it | The product's | `task/OpenExchange.tsx`, `shared/MessageText.tsx`, `shared/LeadAnswer.tsx` |
| Where he writes (`.wrb`): foot, reply, comment on a line | The product's | `shared/WriteBox.tsx` (docked), `task/ActivityBox.tsx`. The pills are its choice of where it goes |
| A thread under its line, open (`.th`) | The product's | The card of `task/ChangesThread.tsx`, with the message and the box above in it |
| A thread minimized (`.tm`) | The IDE's | `PopReading`; the owner's rule |
| Faces | The product's | `ui/RoleFace.tsx`; a teammate by initials, `PersonFace` |
| The head (`.hd`) | The product's | `task/TaskHeader.tsx`: state, key, title, then Changes with its count, the worktree, More |
| The stages (`.stg`) | The product's | `features/agents/session/StageStepper.tsx` |
| The list of files (`.lst`, `.rf`) | The product's | `task/commit/SheetList.tsx` and the Changes tree of `features/vcs/CommitView.tsx` |
| The diff: toolbar, titles, colours, both viewers | The product's | `features/vcs/DiffEditor.tsx` |
| Checks, open points, what uses it (`.ckl`, `.ck`) | The product's | `task/CheckList.tsx` |
| Proof (`.att`) | The product's | `Attachment` and `ProofChip` in `shared/Message.tsx` |
| News | The IDE's | `../popups/NEWSBAR.md`, `PopNews` |
| Menus, popovers, buttons, icon buttons, tabs, empty states | The IDE's | `../popups/POPKIT.md`; `ui/` |
| Things: the change grouped by meaning (`.tg1`) | **New** | The product groups by folder or commit only. Rows, badges and counts in it are the product's |
| The decision beside the box (`.dec`) | **New** | `task/DecisionRow.tsx` stands in the page and scrolls away; here the answer must always be in reach. Its buttons are the product's |
| The unread dot and Viewed on a file | **New** | The product keeps no record of what he has read in a change |
| The risk word (`.rk`), live values on a setting (`.envs`) | **New** | Nothing in the product says why a file needs care, or shows an environment's value beside code |
| A comment that waits while the Lead works (`.dlv`): "Queued", with the hourglass | The product's | `DELIVERY` in `shared/Message.tsx` |
| A suggested change in a message (`.dif.sg`), Apply Locally | The product's | `features/github/timeline/comments/SuggestedChange.tsx`; its lines are the diff's |
| The kind on a finding (`.tag`: Must fix, Suggestion, Question) | The product's | `.tag`; `Must fix` is the red one |
| A second teammate, a check that ran on the host (`who`: `ida`, `host`) | The product's | `ui/RoleFace.tsx`, `PersonFace` |
| Vote beside Send, and the count of what goes with it (`.vt`, `.go1`) | The product's button and menu | They stand in `.dec`: a vote alone is not sent |
| The host's mark on a teammate's message (`.hm`) | **New** | Tells a comment on the pull request from the Lead's words |
| The foot of a narrow window (`.ft[data-nar]`) | **New** | The box and the decision do not fit side by side under 960 |
| Event rows that lead somewhere (`go`, also on a part of a run) | The product's | `task/HistoryRow.tsx` |
| The queue in the head | **New** | The product has no order over what waits |

`DESIGN.md` says what and why; this file is how it is written. Paste, do not retype. Models: `PrWindow` (overview), `PrRead` (reading), `PrDesk` (two windows).
Every block below is the code of those boards. A scratch board made only of these blocks passes the checker. Dark only: the `theme` tweak defaults to Islands Dark, and nothing is judged in light.

## 1. The skeleton

The file is POPKIT 1 with three changes: root `<div class="ide win" data-theme="{{theme}}" style="min-height: 800px">`, no `.board`, and this order:

| Slot | Paste, in this order |
| --- | --- |
| `STYLES` | KIT 1a · POPKIT 2 · POPKIT 3 · the style of POPKIT 4b · the six `.mk` rules at the top of KIT 1b · block 2 here |
| `CELLS` | frame · stage line · `<div class="wb">` body `</div>` · foot · status bar · floats, last |
| `METHODS` | POPKIT 4 `list` and `keys` · POPKIT 4b `code` and `cut` · block 3 here (`files` … `core`, then `win`) |
| `VALUES` | block 4 here |

`.win` is as high as its frame (100vh), so it scrolls inside, never as a page. Several windows on one board: root `ide` and each window a
`<section class="win" style="width: 1244px; height: 992px; border-radius: 10px; box-shadow: var(--shadow-dialog)">` (see `PrDesk`).

Do not paste the rest of KIT 1b: `.ask`, `.bar`, `.kd`, `.tb` mean other things here.
The style of news comes with POPKIT 2. A number badge is `.no1` here, because `.nb` is the news bar. A thread's code block is `.cdb`.

## 2. Style

```css
.ide{--diff-mod:#385570;--diff-ins:#294436;--diff-del:#484a4a;--diff-mod-wash:#38557047;--diff-ins-wash:#29443680;--diff-del-wash:#484a4a80;--diff-ins-stripe:#447152;--diff-mod-stripe:#43698d;--diff-del-stripe:#656e76;--vcs-mod:#70aeff;--vcs-add:#73bd79;--vcs-del:#8c8f95;--traffic-close:#ff5f57;--traffic-min:#febc2e;--traffic-zoom:#28c840}
.ide[data-theme="light"]{--diff-mod:#c2d8f2;--diff-ins:#bee6be;--diff-del:#d6d6d6;--diff-mod-wash:#c2d8f266;--diff-ins-wash:#bee6be66;--diff-del-wash:#d6d6d666;--diff-ins-stripe:#aadeaa;--diff-mod-stripe:#b6d2f2;--diff-del-stripe:#c8c8c8;--vcs-mod:#0033b3;--vcs-add:#067d17;--vcs-del:#6c707e}
.win{position:relative;height:100vh;display:flex;flex-direction:column;background:var(--bg-frame);overflow:hidden}
.isl{position:relative;min-width:0;border-radius:10px;background:var(--bg-island)}
.gr{flex:1;min-width:0}
.lts{flex:none;display:flex;gap:8px;margin-right:12px}
.lts i{width:12px;height:12px;border-radius:50%;background:var(--traffic-close)}
.lts i:nth-child(2){background:var(--traffic-min)}
.lts i:nth-child(3){background:var(--traffic-zoom)}
.qs{flex:none;display:flex;align-items:center;font-size:12px;color:var(--fg-secondary)}
.qs>button:not(.ib){height:24px;padding:0 6px;border-radius:4px;font-variant-numeric:tabular-nums;white-space:nowrap}
.qs>button:not(.ib):hover,.qs>button[aria-expanded="true"]:not(.ib){background:var(--bg-hover);color:var(--fg-strong)}
.rd{flex:none;display:flex;align-items:center;gap:6px;height:24px;padding:0 6px 0 8px;border-radius:6px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.rd b{font-weight:600;color:var(--fg-strong)}
.rd:hover,.rd[aria-expanded="true"]{background:var(--bg-hover)}
.wb{flex:1;min-height:0;display:flex;gap:6px;padding:0 6px}
.bdg{min-width:16px;height:16px;padding:0 4px;border-radius:4px;background:var(--bg-pressed);color:var(--fg-strong);font-size:11px;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
.rk{flex:none;display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 6px;border-radius:4px;background:color-mix(in srgb,var(--warning) 14%,transparent);font-size:11px;font-weight:400;color:var(--fg-strong);white-space:nowrap}
.pm{flex:none;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--fg-secondary)}
.pm b{margin-right:4px;font-weight:400;color:var(--success)}
.pm i{font-style:normal;color:var(--danger)}
.nr{flex:none;width:6px;height:6px;border-radius:50%;background:var(--accent)}
.nr[data-n="false"]{background:none}
.tg1{display:flex;flex-direction:column}
.tg1>header{display:flex;align-items:center;gap:8px;height:28px;padding:0 4px 0 0}
.tg1>header h2{flex:0 1 auto}
.tg1>p{margin:0 0 4px 24px;font-size:12px;line-height:18px;color:var(--fg)}
.tg1>.rf{margin-left:10px}
.no1{flex:none;width:16px;height:16px;border-radius:4px;background:var(--bg-pressed);font-size:11px;line-height:16px;text-align:center;color:var(--fg-strong)}
.more1{display:flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:4px;font-size:12px;color:var(--fg-secondary)}
.more1:hover{background:var(--bg-hover);color:var(--fg-strong)}
.more1[aria-expanded="true"]>svg{transform:rotate(90deg)}
.envs{display:flex;align-items:center;gap:16px;height:24px;margin-left:24px;font-size:12px;color:var(--fg);white-space:nowrap}
.envs>span{display:flex;align-items:center;gap:6px}
.env{flex:none;display:inline-flex;align-items:center;height:16px;padding:0 4px;border-radius:4px;font-size:11px;font-weight:600;text-transform:uppercase}
.env[data-env="dev"]{background:var(--env-dev-bg);color:var(--env-dev-fg);box-shadow:inset 0 0 0 1px var(--env-dev-line)}
.env[data-env="nonprod"]{background:var(--env-nonprod-bg);color:var(--env-nonprod-fg);box-shadow:inset 0 0 0 1px var(--env-nonprod-line)}
.env[data-env="prod"]{background:var(--env-prod-bg);color:var(--env-prod-fg);box-shadow:inset 0 0 0 1px var(--env-prod-line)}
.lst{flex:none;width:320px;display:flex;flex-direction:column}
.lb{flex:1;min-height:0;overflow:auto;padding:6px}
.pg1{display:flex;align-items:center;gap:8px;height:24px;padding:0 8px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.pg1 .t{flex:1;height:4px;border-radius:2px;background:var(--bg-track)}
.pg1 .t i{display:block;height:4px;border-radius:2px;background:var(--accent)}
.df{flex:1;min-width:0;display:flex;flex-direction:column}
.db{flex:1;min-height:0;overflow:auto;padding-bottom:8px}
.fr{display:flex;align-items:center;gap:8px;width:100%;height:24px;padding-left:100px;background:var(--bg-elev);font-size:12px;color:var(--fg-secondary)}
.fr:hover{color:var(--fg-strong)}
.dl{position:relative;display:flex;height:22px;font-family:var(--mono);font-size:13px;line-height:22px;color:var(--fg-editor);white-space:pre}
.dl>i{flex:none;width:44px;padding-right:12px;text-align:right;font-style:normal;color:var(--fg-muted)}
.dl>.pl1{flex:none;display:flex;align-items:center;justify-content:center;width:12px;height:22px;color:var(--fg-muted);opacity:0}
.dl:hover>.pl1,.pl1:focus-visible{opacity:1;background:var(--accent);color:var(--on-accent)}
.dl>.tx{flex:1;min-width:0;overflow:hidden}
.dl[data-card="true"]>.tx{overflow:visible}
.dl[data-d="+"]{background:var(--diff-ins-wash)}
.dl[data-d="-"]{background:var(--diff-del-wash)}
.dl[data-d="m-"],.dl[data-d="m+"]{background:var(--diff-mod-wash)}
.dl[data-d="gap"]{background:var(--bg-elev)}
.dl[data-sel="true"]{box-shadow:inset 2px 0 0 var(--accent)}
.wm{border-radius:2px;background:var(--diff-mod)}
.tk{display:inline;border-radius:2px;color:var(--syn-property)}
.tk:hover,.tk[aria-expanded="true"]{background:var(--bg-identifier-under-caret);text-decoration:underline}
.dp{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.dp>.dl+.dl{border-left:1px solid var(--border-content)}
.tag{display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 6px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);font-size:11px;color:var(--fg-strong)}
.keys{display:flex;align-items:center;gap:4px;min-width:0;overflow:hidden}
.kv1{display:grid;grid-template-columns:88px minmax(0,1fr);gap:4px 12px;margin:0;font-size:12px;line-height:18px}
.kv1 dt{color:var(--fg-muted)}
.kv1 dd{margin:0;color:var(--fg-strong)}
/* the head: TaskHeader */
.hd{flex:none;display:flex;align-items:center;gap:8px;height:40px;padding:0 8px 0 14px;color:var(--fg);white-space:nowrap}
.hd>*{flex:none}
.hd.in{padding-left:6px;border-bottom:1px solid var(--border-content)}
.hd>h1{flex:0 1 auto;min-width:120px;font-size:13px}
.hd>.gr{flex:1 0 0;margin-left:-8px}
.sc1{display:flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:6px;background:var(--bg-elev);font-size:12px;color:var(--fg)}
.hd .key{display:flex;align-items:center;gap:4px;font-family:var(--mono);font-size:12px;color:var(--link)}
.hd .key svg{color:var(--info)}
.hd .key:hover{text-decoration:underline}
.tv{display:flex;align-items:center;gap:6px;height:26px;padding:0 8px;border-radius:6px;color:var(--fg-secondary);white-space:nowrap}
.tv:hover{background:var(--bg-hover);color:var(--fg-strong)}
.tv[aria-pressed="true"]{background:var(--bg-pressed);color:var(--fg-strong)}
.tv small{font-size:12px;color:var(--fg-muted)}
.hd .wtr{display:flex;align-items:center;gap:4px;max-width:200px;height:24px;padding:0 8px;border-left:1px solid var(--border-content);font-family:var(--mono);font-size:12px;color:var(--fg-secondary)}
.hd .wtr:hover{color:var(--fg-strong)}
/* the stages: StageStepper */
.stg{flex:none;display:flex;align-items:center;gap:8px;height:36px;padding:0 8px 0 14px}
.stg>ol{flex:1;min-width:0;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;margin:0;padding:6px 0 8px;list-style:none}
.stg li{display:grid;gap:4px;min-width:0}
.stg li::before{content:"";height:3px;border-radius:2px;background:var(--border-strong)}
.stg li[data-s="ok"]::before{background:var(--success)}
.stg li[data-s="wait"]::before,.stg li[data-s="run"]::before{background:var(--accent)}
.stg li[data-s="bad"]::before,.stg li[data-s="warn"]::before{background:repeating-linear-gradient(90deg,var(--warning) 0 4px,transparent 4px 7px)}
.stg li>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:15px;color:var(--fg-muted)}
.stg li[aria-current="step"]>span{font-weight:600;color:var(--fg-strong)}
.stg li[data-s="bad"]>span,.stg li[data-s="warn"]>span{color:var(--warning)}
/* a face: RoleFace, PersonFace */
.face{flex:none;box-sizing:border-box;width:20px;height:20px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;--r:var(--role-lead);border:1px solid color-mix(in srgb,var(--r) 40%,transparent);background:color-mix(in srgb,var(--r) 16%,transparent);color:color-mix(in srgb,var(--r) 76%,var(--fg-strong));font-size:11px;font-weight:600;line-height:1}
.face:not([data-r="mate"])::before{content:"";width:calc(100% - 3px);height:calc(100% - 3px);background:currentColor;-webkit-mask:var(--m) center / contain no-repeat;mask:var(--m) center / contain no-repeat}
.face[data-r="lead"]{--m:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M4%2014.25V2.25%22%20stroke-width%3D%221.5%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cpath%20d%3D%22M4%202.75H12.5L10.25%205.75L12.5%208.75H4Z%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')}
.face[data-r="builder"]{--m:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M3.25%2012.75L8.5%207.5%22%20stroke-width%3D%222%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cpath%20d%3D%22M7.5%202.75L13.25%208.5L10.75%2011L5%205.25Z%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')}
.face[data-r="committer"]{--m:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M1.5%208H4.5M11.5%208H14.5%22%20stroke-width%3D%221.75%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Ccircle%20cx%3D%228%22%20cy%3D%228%22%20r%3D%223%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')}
.face[data-r="tester"]{--m:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M6%202H10M6.75%202V6.25L3.5%2012.25C3%2013.25%203.5%2014%204.5%2014H11.5C12.5%2014%2013%2013.25%2012.5%2012.25L9.25%206.25V2%22%20stroke-width%3D%221.5%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cpath%20d%3D%22M5.25%2010.25H10.75L12%2012.75C12.2%2013.2%2012%2013.5%2011.5%2013.5H4.5C4%2013.5%203.8%2013.2%204%2012.75Z%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')}
.face[data-r="reviewer"]{--m:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%3E%3Cpath%20d%3D%22M1.75%208C3.25%205.25%205.4%204%208%204C10.6%204%2012.75%205.25%2014.25%208C12.75%2010.75%2010.6%2012%208%2012C5.4%2012%203.25%2010.75%201.75%208Z%22%20stroke-width%3D%221.5%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Ccircle%20cx%3D%228%22%20cy%3D%228%22%20r%3D%221.75%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')}
.face[data-r="you"]{--m:url('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%3E%3Ccircle%20cx%3D%228%22%20cy%3D%225%22%20r%3D%222.5%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cpath%20d%3D%22M3%2013.75C3.5%2011.25%205.4%2010%208%2010C10.6%2010%2012.5%2011.25%2013%2013.75Z%22%20fill%3D%22%23000%22%20stroke%3D%22%23000%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E')}
.face[data-r="reviewer"]{--r:var(--role-reviewer)}
.face[data-r="builder"]{--r:var(--role-builder)}
.face[data-r="tester"]{--r:var(--role-tester)}
.face[data-r="committer"]{--r:color-mix(in srgb,var(--danger) 55%,var(--warning))}
.face[data-r="mate"]{--r:var(--role-reviewer);letter-spacing:-.5px}
.face[data-r="you"]{border-color:transparent;background:var(--accent);color:var(--on-accent)}
.face.s16{width:16px;height:16px}
.face.s14{width:14px;height:14px}
/* an event: HistoryRow */
.evs{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.ev{position:relative;display:flex;align-items:center;gap:10px;min-height:24px;padding:0 13px 0 11px;font-size:12px;line-height:18px;color:var(--fg-secondary);white-space:nowrap}
.ev .sg{flex:none;display:flex;justify-content:center;width:20px;color:var(--fg-muted)}
.ev .wh{flex:1;min-width:0;display:block;overflow:hidden;text-overflow:ellipsis;font-size:12px;line-height:18px;color:var(--fg-secondary);text-align:left}
.ev button.wh:hover{color:var(--fg-strong)}
.ev .bo,.evp .bo{font-weight:400;color:var(--fg)}
.ev .mono,.evp .mono{padding:1px 4px;border-radius:3px;background:var(--bg-elev);font-size:11px}
.ev .by,.evp .by{flex:none;max-width:160px;overflow:hidden;text-overflow:ellipsis;font-size:11px;color:var(--fg-muted)}
.ev time,.evp time{flex:none;min-width:34px;font-size:11px;font-variant-numeric:tabular-nums;color:var(--fg-muted);text-align:right}
.ev .sg svg{transition:transform .12s}
.ev[data-open="true"] .sg svg{transform:rotate(90deg)}
.ev[data-un="true"]::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--info)}
.ev[data-on="true"]{border-radius:4px;background:var(--bg-selected)}
.ev[data-on="true"] .wh,.ev[data-on="true"] .bo,.ev[data-on="true"] .by,.ev[data-on="true"] time,.ev[data-on="true"] .sg{color:var(--fg-strong)}
.evp{margin:0;padding:0 13px 4px 41px;list-style:none}
.evp>li{display:flex;align-items:center;gap:10px;min-height:22px;font-size:12px;line-height:18px;color:var(--fg-secondary);white-space:nowrap}
.evp .wh{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.ach{display:flex;align-items:center;gap:4px;height:30px}
.ach h2{margin-right:6px}
.ach button.tb1{height:22px;padding:0 8px;border-radius:4px;font-size:12px;color:var(--fg-secondary)}
.ach button.tb1:hover{background:var(--bg-hover)}
.ach button.tb1[aria-selected="true"]{background:var(--bg-pressed);color:var(--fg-strong)}
.day1{display:flex;align-items:center;gap:8px;height:22px;margin-top:6px;font-size:11px;color:var(--fg-muted)}
.day1::after{content:"";flex:1;height:1px;background:var(--border-content)}
/* a message: OpenExchange, MessageRow */
.ms{display:flex;align-items:flex-start;gap:10px;font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:20px;color:var(--fg);white-space:normal}
.ms>.face{margin-top:1px}
.mb{flex:1;min-width:0}
.mh{display:flex;align-items:center;gap:6px;min-height:22px;white-space:nowrap}
.mh strong{flex:none;font-weight:600;color:var(--fg-strong)}
.mh time{flex:none;font-size:11px;color:var(--fg-muted)}
.mh .mto{flex:0 1 auto;font-size:12px;color:var(--fg-muted)}
.ma{display:flex;align-items:center;gap:6px;min-height:18px;margin:0;font-size:12px;line-height:18px;color:var(--fg-muted);white-space:nowrap}
.mx{margin:0;overflow-wrap:anywhere}
.mx .bo{font-weight:600;color:var(--fg-strong)}
.mx .mono{border-radius:3px;background:color-mix(in srgb,var(--fg-strong) 7%,transparent);font-size:12px}
.cdb{margin:4px 0 0;padding:6px 10px;border-radius:6px;background:color-mix(in srgb,var(--fg-strong) 7%,transparent);font-family:var(--mono);font-size:12px;line-height:18px;white-space:pre;overflow:hidden;color:var(--fg-editor)}
.mc{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.chp{display:inline-flex;align-items:center;gap:6px;max-width:100%;height:22px;padding:0 8px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);font-size:12px;line-height:16px;color:var(--fg);white-space:nowrap}
.chp svg{color:var(--fg-muted)}
.chp:hover{background:var(--bg-hover)}
.chp[data-on="true"]{background:var(--bg-selected);color:var(--fg-strong)}
.mw{display:flex;align-items:center;gap:6px;min-height:22px;margin:0;font-size:12px;color:var(--fg-secondary)}
.dts{flex:none;display:inline-flex;align-items:center;gap:3px;height:18px}
.dts i{width:3px;height:3px;border-radius:50%;background:currentColor;opacity:.3;animation:wrt 1.2s ease-in-out infinite}
.dts i:nth-child(2){animation-delay:.16s}
.dts i:nth-child(3){animation-delay:.32s}
@keyframes wrt{0%,60%,100%{opacity:.3}30%{opacity:1}}
@media (prefers-reduced-motion:reduce){.dts i{animation:none;opacity:.7}}
.exg{position:relative;display:flex;flex-direction:column;gap:8px;max-height:340px;overflow-y:auto}
.exg>.ib{position:absolute;right:0;top:0}
/* where he writes: WriteBox, docked */
.wrb{position:relative;display:flex;flex-direction:column;min-width:0;border:1px solid var(--border-strong);border-radius:8px;background:var(--bg-field)}
.wrb:focus-within{border-color:var(--accent)}
.wrb textarea{display:block;width:100%;height:32px;max-height:160px;padding:7px 10px 5px;border:0;border-radius:8px;outline:0;background:none;font:inherit;font-size:13px;line-height:18px;color:var(--fg);resize:none;field-sizing:content}
.wtl{display:flex;align-items:center;gap:2px;height:28px;padding:0 4px 4px 6px;font-size:12px;white-space:nowrap}
.wtl>.hn{flex:1;min-width:0;padding:0 6px;color:var(--fg-muted)}
.wtl .pil{flex:none;height:22px;padding:0 8px;border-radius:4px;font-size:12px;color:var(--fg-secondary)}
.wtl .pil:hover{background:var(--bg-hover)}
.wtl .pil[aria-pressed="true"]{background:var(--bg-pressed);color:var(--fg-strong)}
.wtl .pil[aria-disabled="true"]{background:none;color:var(--fg-faint)}
.snd{flex:none;display:flex;align-items:center;justify-content:center;width:24px;height:24px;margin-left:2px;border-radius:6px;background:var(--accent);color:var(--on-accent)}
.snd[aria-disabled="true"]{background:var(--bg-track);color:var(--fg-muted)}
/* a thread under its line: the card of ChangesThread, the row of PopReading */
.thw,.cc{max-width:640px;margin:0 16px 0 62px;font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:16px;white-space:normal;color:var(--fg)}
.cc{margin-top:4px;margin-bottom:6px;color:var(--fg)}
.th{position:relative;margin:4px 0 6px;border:1px solid var(--border-popup);border-radius:8px;background:var(--bg-elev)}
.th[data-on="true"]{border-color:var(--accent)}
.thh{display:flex;align-items:center;gap:4px;height:26px;padding:0 4px 0 2px;border-bottom:1px solid var(--border-content);font-size:12px;color:var(--fg-muted);white-space:nowrap}
.thh .ib{width:20px;height:20px;border-radius:4px}
.tmn{flex:1;min-width:0;display:flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:4px;font-size:12px;color:var(--fg-muted);text-align:left}
.tmn:hover{background:var(--bg-hover);color:var(--fg-strong)}
.tc{display:flex;flex-direction:column;align-items:stretch;gap:8px;padding:7px 10px 8px}
.tc>.btn{align-self:flex-start;margin-left:30px}
.rp{padding:0 10px 10px}
.tm{display:flex;align-items:center;gap:8px;width:fit-content;max-width:calc(100% - 12px);height:24px;margin:2px 0;padding:0 8px;border-radius:4px;color:var(--fg-secondary);text-align:left;white-space:nowrap}
.tm:hover{background:var(--bg-hover);color:var(--fg-strong)}
.tm .n{flex:none;font-size:12px;color:var(--fg-muted);font-variant-numeric:tabular-nums}
.tm .tag,.thh .tag{height:16px}
.tm[data-un="true"]{color:var(--fg-strong)}
.tm[data-on="true"]{background:var(--bg-selected);color:var(--fg-strong)}
.tm[data-on="true"] .n{color:var(--fg-strong)}
.un{flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent)}
/* the foot: ActivityBox at the left, the decision at the right */
.ft{flex:none;display:flex;align-items:flex-end;gap:16px;margin:6px;padding:8px}
.ftl{flex:1 1 0;min-width:0;max-width:780px;display:flex;flex-direction:column;gap:8px}
.dec{flex:0 1 560px;min-width:0;margin-left:auto;display:flex;flex-direction:column;gap:2px}
.dec>.say{display:flex;align-items:flex-start;gap:8px;min-height:32px;font-size:12px;line-height:16px;color:var(--fg-secondary)}
.dec>.say .mk{margin-top:2px}
.dec>.say>span:last-child{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.dec>.act{display:flex;align-items:center;justify-content:flex-end;gap:8px;height:28px}
/* a checked list: CheckList */
.ckl{margin:0;padding:0;border:1px solid var(--border-content);border-radius:8px;list-style:none}
.ckl>li+li{border-top:1px solid var(--border-content)}
.ck{display:flex;align-items:center;gap:8px;width:100%;min-height:30px;padding:0 10px;border-radius:7px;color:var(--fg);white-space:nowrap}
button.ck:hover{background:var(--bg-hover)}
.ck>.mk{margin:0 2px}
.ck time{flex:none;width:34px;font-size:12px;font-variant-numeric:tabular-nums;color:var(--fg-muted);text-align:right}
.ck .face,.ck .btn,.ck .pm{margin-left:auto}
.ck .btn.sm{height:22px}
.ck .s{margin-left:auto;font-size:12px;color:var(--fg-muted)}
/* proof: Attachment */
.atts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.att{display:flex;align-items:center;gap:8px;min-width:0;padding:5px 8px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--border-strong);font-size:12px;line-height:16px;color:var(--fg);text-align:left;white-space:nowrap}
.att:hover{background:var(--bg-elev)}
.att>.tn{flex:none;display:flex;align-items:center;justify-content:center;width:44px;height:30px;border-radius:3px;background:var(--bg-elev);box-shadow:inset 0 0 0 1px var(--border-content);color:var(--fg-secondary)}
.att>span:last-child{display:flex;flex-direction:column;min-width:0}
.att small{overflow:hidden;text-overflow:ellipsis;font-size:11px;color:var(--fg-secondary)}
.sh{display:flex;align-items:center;gap:8px;height:28px}
.sh .n{font-size:12px;color:var(--fg-muted)}
.sh .e{margin-left:auto;display:flex;align-items:center;gap:2px}
/* the list: SheetList, the Changes tree */
.lh{flex:none;display:flex;align-items:center;gap:2px;height:40px;padding:0 8px 0 14px;border-bottom:1px solid var(--border-content)}
.lh h2{margin-right:auto}
.lt{display:flex;align-items:center;gap:6px;height:26px;margin-top:4px;padding:0 8px;font-weight:600;color:var(--fg-strong);white-space:nowrap}
.lt .mk{margin-left:auto}
.rf{position:relative;display:flex;align-items:center;gap:6px;height:24px;padding:0 2px 0 8px;border-radius:6px;white-space:nowrap}
.rf:hover{background:var(--bg-hover)}
.rf[data-on="true"]{background:var(--bg-selected)}
.rf>svg{color:var(--fg-muted)}
.rf .hit{flex:0 1 auto;min-width:64px;color:var(--vcs-mod)}
.rf .hit[data-l="A"]{color:var(--vcs-add)}
.rf .hit[data-l="D"]{color:var(--vcs-del);text-decoration:line-through}
.rf .hit[data-l="R"]{color:var(--fg)}
.rf .hit::after{content:"";position:absolute;inset:0;border-radius:6px}
.rf .sub{flex:1 1 0;color:var(--fg-muted)}
.rf[data-on="true"] .hit,.rf[data-on="true"]>svg,.rf[data-on="true"] .pm,.rf[data-on="true"] .pm b,.rf[data-on="true"] .pm i,.rf[data-on="true"] .sub{color:var(--fg-strong)}
.rf .vw{position:relative;z-index:1;width:20px;height:20px}
.vw[aria-pressed="true"]{background:none;color:var(--success)}
.vw[aria-pressed="false"]{opacity:0}
.rf:hover .vw,.vw:focus-visible,.rf[data-on="true"] .vw{opacity:1}
/* the diff: DiffEditor, its toolbar and its titles */
.dh{flex:none;display:flex;align-items:center;gap:2px;height:40px;padding:0 6px;border-bottom:1px solid var(--border-content);white-space:nowrap}
.dh .cnt{padding:0 6px;font-size:12px;font-variant-numeric:tabular-nums;color:var(--fg-secondary)}
.dh .vms{display:inline-flex;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong)}
.dh .vms .ib{border-radius:4px}
.sp1{flex:none;width:1px;height:14px;margin:0 4px;background:var(--border-strong)}
.dtl{flex:none;display:flex;height:24px;border-bottom:1px solid var(--border-content);font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.dtl>span{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:0 12px}
.dtl>span+span{border-left:1px solid var(--border-content)}
.dtl b{flex:none;font-weight:400;font-family:var(--mono)}
/* news: PopNews, in this window */
.win>.stb.nb{position:relative;flex:none}
.ide .pp.up{bottom:calc(100% + 4px);white-space:normal;font-family:Inter,system-ui,sans-serif}
.scr{position:absolute;inset:0;z-index:4}
.ide .scr:focus-visible{outline:none}
```

### Code keeps its lines

No board writes its own rule for this. A block of code never wraps and never ends in an ellipsis.

| Where | Use |
| --- | --- |
| One block: a message, a card, a command, a log | `<pre class="cdb">` |
| Lines of a diff | `.lns` round them: all lines are as wide as the longest and scroll together; line numbers, threads and the box stay in place |
| Side by side | `.sbs` with a `.sbx` at the foot of each half: both sides move together. The script is `componentDidMount` in block 3 |

The scrollbar is the product's, from `::-webkit-scrollbar`. A scroller has `tabindex="0"`, `role="region"` and a name.
Keep `.dif span span{display:inline;padding:0;overflow:visible}`: without it each coloured word stands on a line of its own.

## 3. Script

The sample change and everything the blocks read. For another change, replace the data in `files`, `things` and `src`; keep the shape.

```js
  // The sample change. [id, letter, name, folder, added, removed, thing, risk, why]
  files() {
    return [
      ['np', 'M', 'nonprod.json', 'appconfig', 1, 2, 1, 'Live setting', 'Decides nonprod on the next config run'],
      ['ce', 'M', 'CertificateExpiry.cs', 'src/Orders.Contracts', 2, 1, 2, 'Public', 'Issuer can be empty; 5 callers in 3 projects'],
      ['mt', 'M', 'CertificateExpiryMapperTests.cs', 'tests/Orders.Tests', 31, 14, 2, 'Test removed', 'Map_trims_the_issuer went; 4 came'],
      ['map', 'M', 'CertificateExpiryMapper.cs', 'src/Orders.Api/Certificates', 8, 2, 2],
      ['opt', 'M', 'CertificatesOptions.cs', 'src/Orders.Api/Certificates', 5, 1, 2],
      ['hc', 'A', 'IssuerHealthCheck.cs', 'src/Orders.Api/Certificates', 24, 0, 2],
      ['prg', 'M', 'Program.cs', 'src/Orders.Api', 3, 1, 2],
      ['web', 'M', 'ExpiryList.tsx', 'src/Orders.Web/certificates', 7, 2, 2],
      ['ot', 'A', 'CertificatesOptionsTests.cs', 'tests/Orders.Tests', 28, 0, 2],
      ['yml', 'M', 'deploy-configuration.yml', 'pipelines', 7, 0, 3, 'Pipeline', 'Runs for prod too'],
      ['chk', 'A', 'check-appconfig.mjs', 'scripts', 41, 0, 3],
      ['ren', 'R', 'CertificateBuilder.cs', 'tests/Orders.Tests/Fakes', 1, 1, 4, '', 'Was CertificateFactory.cs'],
      ['oas', 'M', 'orders.v1.json', 'openapi', 4, 2, 4, '', 'Generated'],
      ['gen', 'M', 'certificates.gen.ts', 'src/Orders.Web/api', 2, 1, 4, '', 'Generated']
    ];
  }
  things() {
    return [
      [1, 'Keep the Issuer in nonprod', 'The file gets the value you restored by hand at 11:02. The stray key goes.', 'Live setting', 'b7c1e04'],
      [2, 'Answer without an issuer', 'The list answers and says the issuer is not set, where it failed with 500.', 'Public', '5fd20a9'],
      [3, 'Refuse an empty key before it deploys', 'A config run stops when a required key is empty.', 'Pipeline', 'e3186bc'],
      [4, '3 trivial files', '1 renamed, 2 generated', '', '']
    ];
  }
  // A line: [kind, text]. Kinds: ' ' same · '-' '+' removed, added · 'm-' 'm+' changed · '…' a fold [kind, lines, label].
  // (The sample is coloured by hand; `code` colours text that comes in.) In the text §k…§ colours a piece: k keyword s string n number f function p property c comment, w the changed words, u a word with a card.
  src(id) {
    const C = {
      np: [[' ', '{'], [' ', '  §p"Certificates:RotationDays"§: §s"14"§,'], ['m-', '  §p"Certificates:Issuer"§: §w""§,'], ['m-', '  §p"Certificates:IssuerName"§: §s"orders-ca-01"§,'], ['m+', '  §p"Certificates:Issuer"§: §w"orders-ca-01"§,'], [' ', '  §p"FeatureManagement:CertificateRotation"§: §s"true"§'], [' ', '}']],
      ce: [[' ', '§knamespace§ Orders.Contracts;'], [' ', ''], [' ', '§kpublic record§ §fCertificateExpiry§('], [' ', '    Guid §pId§,'], ['m-', '    §kstring§ §pIssuer§,'], ['m+', '    §c/// Empty when the environment has no issuer.§'], ['m+', '    §kstring§§w?§ §pIssuer§,'], [' ', '    DateTimeOffset §pRotateOn§);']],
      map: [['…', 31], ['m-', '§kpublic sealed class§ §fCertificateExpiryMapper§(IOptions<CertificatesOptions> options)'], ['m+', '§kpublic sealed class§ §fCertificateExpiryMapper§('], ['m+', '    IOptions<CertificatesOptions> options,'], ['m+', '    §wILogger<CertificateExpiryMapper> log§)'], [' ', '{'], [' ', '    §kprivate readonly§ CertificatesOptions §p_options§ = options.§pValue§;'], [' ', ''], [' ', '    §kpublic int§ §pRotationDays§ => §p_options§.§pRotationDays§;'], [' ', ''], [' ', '    §kpublic§ CertificateExpiry §fMap§(Certificate c)'], [' ', '    {'], [' ', '        §kvar§ days = §p_options§.§pRotationDays§;'], ['m-', '        §kvar§ issuer = §p_options§.§wIssuer.Trim()§;'], ['m+', '        §kvar§ issuer = §p_options§.§uIssuerOrNull§;'], ['+', '        §kif§ (§kstring§.§fIsNullOrEmpty§(issuer))'], ['+', '        {'], ['+', '            log.§fIssuerMissing§(c.§pId§);'], ['+', '        }'], [' ', '        §kreturn new§ §fCertificateExpiry§(c.§pId§, issuer, c.§pExpiresAt§.§fAddDays§(-days));'], [' ', '    }'], [' ', '}']],
      opt: [['…', 7], [' ', '§kpublic sealed class§ §fCertificatesOptions§'], [' ', '{'], ['m-', '    §kpublic string§ §pIssuer§ { §kget§; §kset§; }§w = "";§'], ['m+', '    §kpublic string§§w?§ §pIssuer§ { §kget§; §kset§; }'], [' ', '    §kpublic int§ §pRotationDays§ { §kget§; §kset§; } = §n14§;'], ['+', ''], ['+', '    §c/// The issuer without spaces, or nothing when the key is empty.§'], ['+', '    §kpublic string§? §pIssuerOrNull§ =>'], ['+', '        §kstring§.§fIsNullOrWhiteSpace§(§pIssuer§) ? §kdefault§ : §pIssuer§.§fTrim§();'], [' ', '}']],
      mt: [['…', 18], ['-', '    [Fact]'], ['-', '    §kpublic void§ §fMap_trims_the_issuer§()'], ['-', '    {'], ['-', '        §kvar§ row = §fMapper§(issuer: §s" orders-ca-01 "§).§fMap§(§fACertificate§());'], ['-', '        Assert.§fEqual§(§s"orders-ca-01"§, row.§pIssuer§);'], ['-', '    }'], ['+', '    [Theory]'], ['+', '    [§fInlineData§(§s""§)]'], ['+', '    [§fInlineData§(§s"  "§)]'], ['+', '    §kpublic void§ §fMap_answers_without_an_issuer§(§kstring§ issuer)'], ['+', '    {'], ['+', '        §kvar§ row = §fMapper§(issuer).§fMap§(§fACertificate§());'], ['+', '        Assert.§fNull§(row.§pIssuer§);'], ['+', '    }'], ['…', 0, '31 more changed lines']],
      web: [['…', 21], [' ', '        <td>{row.name}</td>'], ['m-', '        <td>{row.§wissuer§}</td>'], ['m+', '        <td>{row.§wissuer ?? <NotSet />§}</td>'], [' ', '      </tr>'], ['…', 0, '7 more changed lines']],
      yml: [['…', 13], [' ', '§pstages§:'], ['+', '  - §pstage§: §sCheck§'], ['+', '    §pjobs§:'], ['+', '      - §pjob§: §srequired_keys§'], ['+', '        §psteps§:'], ['+', '          - §pscript§: §snode scripts/check-appconfig.mjs appconfig/*.json§'], ['+', '            §pdisplayName§: §sRefuse an empty required key§'], ['+', ''], [' ', '  - §pstage§: §sdev§'], ['…', 46]]
    };
    const f = this.files().find((x) => x[0] === id);
    return C[id] || [['…', 0, f[1] === 'A' ? f[4] + ' new lines' : f[4] + f[5] + ' changed lines']];
  }
  // The rows of a diff, unified; `pairs` lays the same rows side by side.
  lines(id, on) {
    const cls = { k: 'sk', s: 'ss', n: 'sn', f: 'sf', p: 'sp', c: 'sc', w: 'wm', u: 'tk' };
    let o = 1, n = 1;
    return this.src(id).map((x, i) => {
      if (x[0] === '…') { o += x[1]; n += x[1]; return { fold: true, line: false, t: x[2] || x[1] + ' unchanged lines', d: '', ...on(null) }; }
      const del = x[0].endsWith('-'), add = x[0].endsWith('+'), no = del ? o : n;
      const row = { fold: false, line: true, d: x[0], o: add ? '' : String(o), n: del ? '' : String(n), no, tip: 'Comment on line ' + no + ' (⌃⌘M, or C)', segs: x[1].split('§').map((t, k) => (k % 2 ? { t: t.slice(1), c: cls[t[0]], word: t[0] === 'u', plain: t[0] !== 'u' } : { t, c: '', word: false, plain: true })).filter((g) => g.t) };
      if (!add) o++;
      if (!del) n++;
      return { ...row, ...on(row) };
    });
  }
  pairs(rows) {
    const out = [], gap = { d: 'gap', o: '', n: '', segs: [], has: false, card: false }, a = [], b = [];
    const flush = () => { while (a.length || b.length) { const l = a.shift(), r = b.shift(); out.push({ ...(r || l), fold: false, l: l ? { ...l, has: true } : gap, r: r ? { ...r, has: true } : gap }); } };
    for (const x of rows) {
      if (!x.fold && x.d.endsWith('-')) a.push(x);
      else if (!x.fold && x.d.endsWith('+')) b.push(x);
      else { flush(); out.push(x.fold ? { ...x, l: gap, r: gap } : { ...x, l: { ...x, has: true, card: false, segs: x.segs }, r: { ...x, has: true } }); }
    }
    flush();
    return out;
  }
  // Side by side, the two halves scroll together: `--sx` moves the code, the scrollbars of `.sbx` and a sideways wheel set it.
  componentDidMount() {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    this.pan = (ev) => { const a = ev.target, m = a && a.parentNode, box = m && m.classList && m.classList.contains('sbx') ? m.parentNode : null; if (!box) return; box.style.setProperty('--sx', a.scrollLeft + 'px'); for (const b of m.children) if (b !== a && b.scrollLeft !== a.scrollLeft) b.scrollLeft = a.scrollLeft; };
    this.roll = (ev) => { const m = !ev.rolled && Math.abs(ev.deltaX) > Math.abs(ev.deltaY) && ev.target.closest && ev.target.closest('.sbs') && !ev.target.closest('.sbx'), bar = m && ev.target.closest('.sbs').querySelector('.sbx'); if (bar) { ev.rolled = true; bar.children[0].scrollLeft += ev.deltaX; } };
    document.addEventListener('scroll', this.pan, true); document.addEventListener('wheel', this.roll, { passive: true });
  }
  componentWillUnmount() { if (this.pan) { document.removeEventListener('scroll', this.pan, true); document.removeEventListener('wheel', this.roll); } }
  // Words with code and names in them: `code` is coloured, `=name` is only mono, **name** stands out. Gives pieces { c, t }.
  words(text) {
    return String(text).split('`').flatMap((t, i) => (!t ? [] : i % 2 === 0 ? t.split('**').map((x, k) => ({ c: k % 2 ? 'bo' : '', t: x })).filter((x) => x.t) : t[0] === '=' ? [{ c: 'mono', t: t.slice(1) }] : this.code(t, 'cs').map((p) => ({ c: 'mono ' + p.c, t: p.t }))));
  }
  plain(text) { return String(text).replace(/`=?|\*\*/g, ''); }
  who(by, mate) { return { lead: 'Lead', builder: 'Builder', tester: 'Tester', reviewer: 'Reviewer', committer: 'Committer', you: 'You', mate: mate || 'Noor Bakr', ida: 'Ida Holm', host: 'Azure DevOps' }[by]; }
  // One message, as the task window shows it. m: { by, t, at, to, about, code, chips, work, wait, mate, host, sug, can }. chips: { t, go, i, tip, on, a, d }.
  msg(m) {
    const who = this.who(m.by, m.mate), chips = (m.cg ? [{ t: m.cg, a: m.a, d: m.d, go: m.go, tip: 'Show Diff' }] : []).concat(m.chips || []);
    return {
      who, r: m.by, ini: m.by === 'mate' ? who.split(' ').map((x) => x[0]).join('') : '', at: m.at || '', to: m.to || '', about: this.plain(m.about || ''), abs: this.words(m.about || ''), wait: m.wait || '', hst: m.by === 'mate' && m.host ? m.host : '', sug: !!m.sug, sugT: m.sugT || 'Suggested change', sugs: (m.sug || []).map(([k, t]) => ({ d: k, ps: this.code(t, 'cs') })), can: !!m.can, canT: ((this.state || {}).took || {})[m.t] ? 'Applied' : 'Apply Locally', take: () => this.setState({ took: { ...((this.state || {}).took || {}), [m.t]: true } }), label: who + (m.at ? ', ' + m.at : ''), t: m.t || '', ps: this.words(m.t || ''), code: m.code || '', cs: m.code ? this.code(m.code, m.lang || 'cs') : [], work: m.work || '',
      has: chips.length > 0, chips: chips.map((c) => ({ t: c.t, i: c.i || 'M4.5 2.5v6M1.5 5.5h6M8.5 11.5h6', tip: c.tip || c.t, on: c.on ? 'true' : 'false', go: c.go || (() => {}), pm: c.a !== undefined, a: c.a || 0, d: c.d || 0 }))
    };
  }
  // One event of the task's history. e: [time, who did it, words, { kind, go, parts, on, un, id, mate }]. kind: status, code, check, pr, jira, me (his own decision).
  event(e) {
    const o = e[3] || {}, I = { status: 'M2.5 8h10.75M9.25 4l4 4-4 4', code: 'M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 5.5c0 2.5-3 2.5-7 3.5', check: 'm3.5 8.5 3 3 6-7', pr: 'M3.75 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4M3.75 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4M3.75 6v4M12.25 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4M12.25 10V5.6A1.6 1.6 0 0 0 10.65 4H8M9.75 6l-2-2 2-2', jira: 'M2.5 3.5h11v2.7c-.9.2-1.5.9-1.5 1.8s.6 1.6 1.5 1.8v2.7h-11V9.8C3.4 9.6 4 8.9 4 8s-.6-1.6-1.5-1.8Z', run: 'M6 4.5 9.5 8 6 11.5' };
    const s = this.state || {}, id = 'ev' + (o.id || e[0] + e[2]), many = !!o.parts, open = many && !!(s.evo || {})[id], me = o.kind === 'me' && !many;
    return { at: e[0], who: many && Array.isArray(e[1]) ? e[1].map((w) => this.who(w, o.mate)).join(', ') : this.who(e[1], o.mate), ps: this.words(e[2]), said: this.plain(e[2]), i: I[many ? 'run' : o.kind || 'status'] || I.status, me, sign: !me, can: many || !!o.go, plain: !many && !o.go, on: o.on ? 'true' : 'false', un: o.un ? 'true' : 'false', open: open ? 'true' : 'false', isOpen: open,
      go: many ? () => this.setState({ evo: { ...(s.evo || {}), [id]: !open } }) : o.go || (() => {}), parts: (o.parts || []).map((p) => ({ at: p[0], who: this.who(p[1], (p[3] || {}).mate || o.mate), ps: this.words(p[2]), said: this.plain(p[2]), can: !!(p[3] || {}).go, plain: !(p[3] || {}).go, go: (p[3] || {}).go || (() => {}) })) };
  }
  // What happened to the change so far, the newest first.
  history(st) {
    const now = { held: [['12:04', 'you', '**Approved**', { kind: 'me' }]], open: [['12:05', 'lead', 'Pull request 8852 **Active** into `=main`', { kind: 'pr' }], ['12:04', 'you', '**Approved**', { kind: 'me' }]], back: [['11:49', 'you', '**Changes** asked for', { kind: 'me' }]] }[st === 'proof' ? 'held' : st] || [];
    return [...now, ['11:42', 'lead', 'Needs you → **approval**'], ['11:41', 'tester', '**6 of 6** checks passed', { kind: 'check' }], ['11:36', 'builder', '**Try B**, 3 commits, 14 files', { kind: 'code' }], ['11:21', ['tester', 'you'], '**3 changes**', { parts: [['11:21', 'tester', 'Sent back **try A**: the list stayed blank'], ['11:02', 'you', 'Restored the **Issuer** in nonprod by hand'], ['10:58', 'you', 'Opened **ORD-812** again']] }]];
  }
  // The Lead's words and the box he answers in. o: { at, over: true where his words already stand in the page, about, chips, now, ph, hint }; two windows on one board: st and put, each one's own state.
  lead(text, o = {}) {
    const s = o.st || this.state || {}, set = o.put || ((x) => this.setState(x)), v = s.write || '', asked = s.asked || [], key = text + asked.length, send = () => v.trim() && set({ write: '', asked: [...asked, v.trim()] });
    const first = { by: 'lead', at: o.at || '11:44', t: text, about: o.about, chips: o.chips }, msgs = (o.over ? [] : [first]).concat(asked.map((t) => ({ by: 'you', at: o.now || '11:45', to: 'to the Lead', t })), asked.length ? [{ by: 'lead', work: 'is reading' }] : []);
    return {
      leadSays: this.plain(text), leadPs: this.words(text), lm: this.msg(first), ex: { on: msgs.length > 0 && s.exOff !== key, msgs: msgs.map((m) => this.msg(m)), shut: () => set({ exOff: key }) },
      wr: { v, ph: o.ph || 'Write to the Lead about ORD-812', hint: o.hint || 'To the Lead', off: v.trim() ? 'false' : 'true', typ: (ev) => set({ write: ev.target.value }), send, keys: (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); } } }
    };
  }
  // A thread is open or minimized, and nothing else. `d`: { id, by, when, msgs, open, unread, busy, host, note, act, actGo, fix, edit, mate }. On the pull request and in a note the Lead is never at work. A message's `wait` says when a queued one goes. Typed words and the state are kept.
  thread(s, d) {
    if (!d) return { has: false };
    const set = (x) => this.setState(x), id = d.id, thr = s.thr || {}, say = s.say || {}, draft = s.draft || {}, open = !d.edit && (thr[id] !== undefined ? thr[id] : !!d.open), txt = draft[id] || '', yes = (x) => (x ? 'true' : 'false');
    const msgs = d.msgs.concat(say[id] ? [{ by: 'you', t: say[id] }] : []), end = msgs[msgs.length - 1], quiet = !!(d.host || d.note), last = d.note ? end.t : d.edit ? 'Not sent: ' + end.t : txt ? 'Not sent: ' + txt : d.last || end.t || end.work, busy = (!!d.busy || !!say[id]) && !quiet, unread = !!d.unread && thr[id] === undefined && !open, plain = this.plain(last);
    const host = d.note ? 'Note' : d.host ? (s.st || {})[id] || d.host : '', shown = msgs.map((m) => this.msg({ mate: d.mate, ...m })), top = shown[shown.length - 1];
    const all = busy && end.by === 'you' && !end.wait ? shown.concat([this.msg({ by: 'lead', work: d.work || 'is on it' })]) : shown, hid = (s.early || {})[id] || all.length <= 4 ? 0 : all.length - 2;
    const turn = (ev, v, more) => {
      const box = ev.currentTarget && ev.currentTarget.closest && ev.currentTarget.closest('[data-thread]');
      set({ thr: { ...thr, [id]: v }, float: '', ...(more || {}) });
      setTimeout(() => { const f = box && box.querySelector(v ? 'textarea' : '[data-min]'); if (f) f.focus(); }, 30);
    };
    const send = () => txt.trim() && set({ say: { ...say, [id]: txt.trim() }, draft: { ...draft, [id]: '' } });
    return {
      has: true, id, open, min: !open, on: yes(s.sel === id), name: 'Comment, ' + d.when, when: d.when, host, fix: !!d.fix, n: String(msgs.length), unread, un: yes(unread), said: (unread ? 'Unread. ' : '') + plain + ', ' + msgs.length + (msgs.length === 1 ? ' message' : ' messages'),
      last: this.words(last), busy, still: !busy, r: end.by, ini: top.ini,
      msgs: all.slice(hid), hid: hid > 0, hidT: hid + ' earlier', early: () => set({ early: { ...(s.early || {}), [id]: true } }), hostTip: d.note ? 'Only you see it' : 'Status on the pull request',
      act: say[id] ? '' : d.act || (d.fix ? 'Let the Lead Fix It' : ''), actGo: d.actGo || (() => set({ find: 'lead', thr: { ...thr, [id]: false }, float: '' })),
      show: d.edit || ((ev) => turn(ev, true)), hide: (ev) => turn(ev, false),
      wr: { v: txt, ph: d.note ? 'Add to the note' : 'Reply', hint: d.note ? 'Only you see it' : d.host ? 'On the pull request, as you' : 'To the Lead', off: yes(!txt.trim()), typ: (ev) => set({ draft: { ...draft, [id]: ev.target.value } }), send, keys: (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); turn(ev, false); } else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); } } },
      hot: (ev) => { if (!d.edit && ev.key.length === 1 && ev.key !== ' ' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { ev.preventDefault(); turn(ev, true, { draft: { ...draft, [id]: txt + ev.key } }); } },
      esc: (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); turn(ev, false); } },
      menuOpen: s.float === 'thm:' + id, menuOn: yes(s.float === 'thm:' + id), more: () => set({ float: s.float === 'thm:' + id ? '' : 'thm:' + id })
    };
  }
  // The menu of the thread whose More is open. The host's rows only where there is a host.
  threadMenu(s) {
    const id = String(s.float || '').startsWith('thm:') ? s.float.slice(4) : '', set = (x) => this.setState(x), all = (v) => () => set({ thr: Object.fromEntries((this.ids || []).map((k) => [k, v])), float: '' }), host = (this.hosts || {})[id], now = (s.st || {})[id] || host;
    if (!id) return [];
    const st = (w) => [w, '', { chk: now === w, go: () => set({ st: { ...(s.st || {}), [id]: w }, float: '', sub: '' }) }];
    return this.list('thm', [['Minimize', 'Esc', { on: true, go: () => set({ thr: { ...(s.thr || {}), [id]: false }, float: '' }) }], ...(host ? [['Open in Browser', '']] : []), '-', ['Copy Text', '⌘C'], ...(host ? [['Copy Link', '']] : []), '-', ...(host ? [['Status', '', { v: now, sub: [st('Active'), st('Resolved'), st('Won’t Fix')] }]] : []), ['Mark as Unread', ''], '-', ['Minimize All', '', { go: all(false) }], ['Expand All', '', { go: all(true) }], '-', ['Delete Thread…', '⌫', { red: true }]]);
  }
  // Everything the shared blocks read. `s` is the board's defaults with its state over them.
  core(s) {
    const set = (x) => this.setState(x), F = this.files(), yes = (x) => (x ? 'true' : 'false'), seen = s.seen || {}, cur = s.file || '';
    const float = (id) => set({ float: s.float === id ? '' : id });
    const row = (f) => ({
      id: f[0], l: f[1], kind: { M: 'Changed', A: 'New', D: 'Deleted', R: 'Renamed' }[f[1]], name: f[2], path: f[3] + '/' + f[2], a: f[4], r: f[5], risk: f[7] || '', risky: !!f[7], sub: f[8] || f[3],
      on: yes(cur === f[0]), nw: yes(!seen[f[0]] && f[6] !== 4), dot: seen[f[0]] ? 'Viewed' : 'Not viewed yet', vw: yes(seen[f[0]]), vt: (seen[f[0]] ? 'Mark as Not Viewed' : 'Mark as Viewed') + ' (V)',
      open: () => set({ file: f[0], at: '', hover: false, float: '' }), view: () => set({ seen: { ...seen, [f[0]]: !seen[f[0]] } }), menu: (ev) => { ev.preventDefault(); set({ float: 'file', about: f[0] }); }
    });
    const sum = (xs, i) => xs.reduce((n, f) => n + f[i], 0), real = F.filter((f) => f[6] !== 4), done = real.filter((f) => seen[f[0]]).length;
    const things = this.things().map((t) => {
      const xs = F.filter((f) => f[6] === t[0]), trivial = t[0] === 4, all = !!(s.all && s.all[t[0]]), top = trivial ? [] : xs.filter((f) => f[7]);
      const few = top.concat(xs.filter((f) => !f[7])).slice(0, t[0] === 3 ? 2 : Math.max(top.length, 1));
      return {
        n: trivial ? '' : String(t[0]), t: t[1], text: t[2], risk: t[3], risky: !!t[3], real: !trivial, trivial, a: sum(xs, 4), r: sum(xs, 5), live: t[0] === 1,
        few: trivial ? [] : (all ? xs : few).map(row), files: (trivial && !all ? [] : xs).map(row), rest: !trivial && xs.length > few.length, restT: all ? 'Fewer files' : xs.length - few.length + ' more files', all: yes(all),
        fold: () => set({ all: { ...(s.all || {}), [t[0]]: !all } }), go: () => xs[0] && set({ file: xs[0][0], at: '', hover: false })
      };
    });
    const by = s.by || 'mean', dirs = [...new Set(F.map((f) => f[3]))].sort(), commits = this.things().slice(0, 3);
    const groups = by === 'mean' ? things : (by === 'file' ? dirs.map((d) => [d, F.filter((f) => f[3] === d)]) : commits.map((c, i) => [c[1], F.filter((f) => f[6] === c[0] || (i === 1 && f[6] === 4)), c[4]])).map(([t, xs, h]) => ({ n: '', t, risk: '', risky: false, real: true, trivial: false, text: h || '', files: xs.map(row), fold: () => {}, all: 'true' }));
    const f = F.find((x) => x[0] === cur) || F[0], notes = s.notes || [], TO = [['Lead', 'Goes with Ask for Changes', 'To the Lead'], ['Pull Request', 'Posted as you', 'On the pull request, as you'], ['Note', 'Stays on this machine', 'Only you see it']], to = s.to || 0;
    const lead = notes.filter((x) => !x.to && !x.now).length + (s.find === 'lead' ? 1 : 0);
    const keep = (now) => { const old = notes.filter((x) => x.at !== s.at), v = (s.text || '').trim(); set({ notes: v ? [...old, { at: s.at, text: v, to, now }] : old, at: '', text: '', float: '' }); };
    const FIND = 'The report sorts by this field. Rows without an issuer now come first.', found = { id: 'find', when: 'Suggestion, 11:40, `=ExpiryReport.cs:14`'.replace(/`=?/g, ''), unread: true, busy: s.find === 'sent', fix: (s.find || 'open') === 'open', last: { lead: 'Goes to the Lead with Ask for Changes', sent: 'The Lead has it' }[s.find] || '', msgs: [{ by: 'reviewer', at: '11:40', t: FIND, code: 'rows.OrderBy(r => r.Issuer)' }] };
    const what = (l) => {
      const here = l ? cur + ':' + l.no + (l.d.endsWith('-') ? '-' : '') : '', mine = l ? notes.find((x) => x.at === here) : null, th = l && s.threads ? s.threads[here] : null;
      const d = !l || s.at === here ? null : th ? th : mine && mine.now ? { id: 'n' + here, when: 'To the Lead, 11:49', busy: true, msgs: [{ by: 'you', t: mine.text }] } : mine && mine.to === 1 ? { id: 'n' + here, when: 'On the pull request, just now', host: 'Active', msgs: [{ by: 'you', t: mine.text }] } : mine ? { id: 'n' + here, when: 'Not sent', note: mine.to === 2, edit: () => set({ at: here, text: mine.text, to: mine.to, hover: false, float: '' }), msgs: [{ by: 'you', t: mine.text }] } : here === 'map:48' && s.find !== 'gone' ? found : null;
      return { here, mine, d };
    };
    this.ids = []; this.hosts = {};
    const on = (l) => {
      const { here, mine, d } = what(l);
      if (d) { this.ids.push(d.id); if (d.host) this.hosts[d.id] = d.host; }
      return { box: !!l && s.at === here, th: this.thread(s, d), sel: yes(l && (s.at === here || !!mine)), card: !!l && !!s.hover && l.segs.some((g) => g.word), say: () => set({ at: here, text: mine ? mine.text : '', hover: false, float: '' }) };
    };
    const rows = this.lines(f[0], on), split = s.view === 'split', order = real.filter((x) => !seen[x[0]] && x[0] !== f[0]);
    const step = (d) => () => { const i = F.indexOf(f); set({ file: F[(i + d + F.length) % F.length][0], at: '', hover: false }); };
    const mode = (id, t, i) => ({ t, i, on: yes(by === id), go: () => set({ by: id }) });
    return {
      things: things.filter((t) => t.real), trivial: things[things.length - 1], groups, all: { n: F.length, a: sum(F, 4), r: sum(F, 5) },
      prog: { w: Math.round((done / real.length) * 100) + '%', t: done + ' of ' + real.length + ' viewed' },
      ways: [mode('mean', 'By Meaning', 'M2.5 4h2M7 4h6.5M2.5 8h2M7 8h6.5M2.5 12h2M7 12h6.5'), mode('file', 'By File', 'M2 4.5h4l1.5 1.5H14v7H2Z'), mode('commit', 'By Commit', 'M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M8 1.5v4M8 10.5v4')],
      over: !cur, reading: !!cur, rdOn: yes(cur), toChanges: () => set({ file: cur ? '' : F[0][0], at: '', hover: false, float: '' }), sides: { a: 'main', b: 'try B' }, diffs: ((n) => n + (n === 1 ? ' difference' : ' differences'))(rows.filter((r, i) => !r.fold && r.d !== ' ' && (!i || rows[i - 1].fold || rows[i - 1].d === ' ')).length), evs: this.history(s.stage).map((e) => this.event(e)), toOver: () => set({ file: '', at: '', hover: false, float: '' }),
      f: row(f), rows, pairs: split ? this.pairs(rows) : [], uni: !split, split, uniOn: yes(!split), splitOn: yes(split), asUni: () => set({ view: 'uni' }), asSplit: () => set({ view: 'split' }),
      sideW: 'calc(' + Math.max(0, ...rows.map((r) => (r.segs || []).reduce((n, g) => n + g.t.length, 0))) + 'ch + 68px)',
      prev: step(-1), next: step(1), unread: () => order[0] && set({ file: order[0][0], at: '', hover: false }), viewT: seen[f[0]] ? 'Viewed' : 'Mark as Viewed',
      look: () => set({ hover: !s.hover, at: '' }), hovOn: yes(s.hover), toDecl: () => set({ file: 'opt', hover: false, at: '' }),
      box: { v: s.text || '', ph: 'Comment on this line', hint: TO[to][1], off: yes(!(s.text || '').trim()), pills: TO.map((t, i) => ({ t: t[0], on: yes(to === i), off: yes(i === 1 && !s.pr), tip: i === 1 && !s.pr ? 'Not opened yet' : t[2], go: () => (i === 1 && !s.pr ? undefined : set({ to: i })) })), typ: (ev) => set({ text: ev.target.value }), has: !!s.text, send: () => keep(false), ask: () => keep(true), drop: () => set({ notes: notes.filter((x) => x.at !== s.at), at: '', text: '' }), keys: (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); keep(ev.metaKey || ev.ctrlKey); } if (ev.key === 'Escape') { ev.preventDefault(); keep(false); } }, now: to === 0 },
      fix: () => set({ find: 'lead', thr: { ...(s.thr || {}), find: false } }), toFind: () => set({ file: 'map', at: '', hover: false, thr: { ...(s.thr || {}), find: true } }), thmRows: this.threadMenu(s), findOpen: (s.find || 'open') === 'open', findLead: s.find === 'lead',
      lead, notes, float, isOpen: !!s.float, shut: () => set({ float: '' })
    };
  }
  // Pages of news. key: where they are · all: [{ id, t, b, c, i, a, p }] worst first · front: the page at first.
  pages(key, all, front = 0) {
    const s = this.state || {}, me = s[key] || {}, left = all.filter((n) => !(me.off || []).includes(n.id)), n = left.length;
    if (!n) return { on: false, edges: [] };
    const had = left.findIndex((x) => x.id === me.id), at = had >= 0 ? had : Math.min(me.at === undefined ? front : me.at, n - 1), was = left[at], fix = was.p && me.fix === was.id, cur = fix ? { ...was, t: 'Claude is fixing', a: '', busy: true } : was;
    const put = (o) => this.setState({ [key]: { ...me, ...o } }), show = (k) => () => put({ id: left[k % n].id, at: k % n });
    const leave = () => put({ off: [...(me.off || []), cur.id], id: undefined, at });
    const behind = Array.from({ length: Math.min(n - 1, 5) }, (_, k) => (at + k + 1) % n).reverse();
    return { ...cur, on: true, busy: !!cur.busy, still: !cur.busy, p: cur.p || '', a: cur.a || '', pt: 'Open ' + cur.p, tip: cur.t + ': ' + cur.b, role: cur.c === 'var(--danger)' ? 'alert' : 'status', many: n > 1, at: (at + 1) + ' of ' + n, sl: (at + 1) + ' of ' + n + '. Show the next',
      edges: behind.map((k) => ({ c: left[k].c, t: left[k].t, l: 'Show ' + left[k].t, go: show(k) })), next: show(at + 1), off: leave, act: cur.run ? () => { leave(); cur.run(); } : cur.p ? () => put({ fix: cur.id }) : leave,
      open: () => { if (!cur.p) this.setState({ past: true, [key]: { ...me, off: [...(me.off || []), cur.id], id: undefined, at } }); } };
  }
```

```js
  // The window around it: stages, decision, menus. `s.stage`: wait, held (approved, not pushed yet), proof (checks run again before the push), open (pull request), back (with the Lead). `s.next`: the round that comes, 3 if not said.
  win(s, c) {
    const set = (x) => this.setState(x), st = s.stage || 'wait', at = { wait: 1, back: 1, held: 2, proof: 2, open: 3 }[st], rnd = s.next || 3, yes = (x) => (x ? 'true' : 'false');
    const NAMES = [['Built', s.built || 'Try B, 11:36. 6 of 6 checks passed'], ['Your approval', 'Waits for you since 11:42'], ['Pull request', 'Opens into main'], ['Checks', '3 checks on the pull request'], ['Review', 'Noor Bakr, and 1 more must approve'], ['Merged', 'You press Merge'], ['Delivered', 'dev, nonprod, prod']];
    const steps = NAMES.map(([t, tip], i) => ({ t, tip, s: i < at ? 'ok' : i > at ? 'none' : st === 'wait' ? 'wait' : 'run', word: i < at ? 'Done' : i > at ? 'Not yet' : st === 'wait' ? 'Waits for you' : 'Under way', on: i === at ? 'step' : undefined }));
    const n = c.lead, BAR = {
      wait: { s: 'wait', word: 'Waits for you', say: n ? n + (n > 1 ? ' comments are' : ' comment is') + ' not sent. Sending starts round ' + rnd + '; nothing is pushed.' : 'Pushes ' + (s.commits || 3) + ' commits and opens a pull request into main. ORD-812 moves to review in Jira. Later fixes ' + (s.each ? 'ask you first.' : 'go out without asking.'), ask: true, go: 'Approve and Open Pull Request' },
      held: { s: 'run', word: 'Under way', say: 'Approved. Nothing waits for you.', ask: false, go: '' },
      proof: { s: 'run', word: 'Under way', say: s.proof || 'The checks run again before the push, about 4 minutes. Nothing waits for you.', ask: false, go: '' },
      open: { s: 'run', word: 'Under way', say: 'PR 8852 is open. 3 checks run, then Noor Bakr reviews. Nothing waits for you.', ask: true, go: '' },
      back: { s: 'run', word: 'Under way', say: 'The Lead has it. A Builder starts round ' + rnd + '; it shows here when it lands.', ask: false, go: '' }
    }[st];
    const first = st === 'wait' && n > 0;
    const FILE = (this.files().find((f) => f[0] === s.about) || this.files()[0])[2], dot = (k) => ({ i: k === 'pr' ? 'M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 10.5V6L8.5 3' : 'm3.5 8.5 3 3 6-7' });
    return {
      steps, chip: { wait: { s: 'wait', word: 'Needs you', tip: 'Waits for your approval' }, held: { s: 'run', word: 'In review', tip: 'Approved' }, proof: { s: 'run', word: 'In review', tip: 'Approved. The checks run again' }, open: { s: 'run', word: 'In review', tip: 'PR 8852' }, back: { s: 'run', word: 'Building', tip: 'Round ' + rnd } }[st], bar: { two: '', twoGo: () => {}, ...BAR, n: st === 'wait' && n ? String(n) : '', askCls: first ? 'btn primary' : 'btn', goCls: first ? 'btn' : 'btn primary' },
      news: this.pages('page', st === 'held' && !s.quiet ? [{ id: 'push', t: 'Approved', b: 'the push starts in 10 seconds', c: 'var(--info)', i: 'M8 2.5v11', busy: true, a: 'Undo', run: () => set({ stage: 'wait' }) }] : []),
      approve: () => { set({ stage: 'held', page: {}, float: '' }); setTimeout(() => (this.state || {}).stage === 'held' && this.setState({ stage: 'open' }), 10000); },
      sendAsk: () => (s.onAsk ? s.onAsk() : set({ stage: 'back', float: '' })), askSum: n ? n + (n > 1 ? ' comments go' : ' comment goes') + ' with it.' : 'No comments yet. Words for the whole change are enough.',
      queueT: st === 'wait' ? '1 of 4' : '3 waiting',
      openMore: () => c.float('more'), openQueue: () => c.float('queue'), openRounds: () => c.float('rounds'), openAsk: () => c.float('ask'),
      moreOpen: s.float === 'more', queueOpen: s.float === 'queue', roundsOpen: s.float === 'rounds', askOpen: s.float === 'ask', fileOpen: s.float === 'file', about: FILE,
      moreOn: yes(s.float === 'more'), queueOn: yes(s.float === 'queue'), roundsOn: yes(s.float === 'rounds'), askOn: yes(s.float === 'ask'),
      moreRows: this.list('more', [['Show the Task', '', { on: true }], ['Show Notifications', ''], '-', ['Show in Git Log', ''], ['Open in Browser', '', st === 'open' ? {} : { off: 'Not pushed yet' }], '-', ['Copy Link', ''], '-', ['Edit the Pull Request…', ''], ['Sort Commits…', '', st === 'open' ? { off: 'Pushed' } : {}], '-', ['Run It', '⌃R'], '-', ['Ask Before Each Push', '', { chk: !!s.each, go: () => set({ each: !s.each, float: '' }) }], '-', ['Stop…', '', { red: true }]]),
      queueRows: this.list('queue', [...(st === 'wait' ? [['ORD-812', '', { ...dot(), d: 'Answer when the Issuer is empty', v: '2 min', on: true }]] : []), ['ORD-821', '', { ...dot(), on: st !== 'wait', d: 'Show the expiry in days', v: '25 min' }], ['PR 8849', '', { ...dot('pr'), d: 'Cache the certificate list, Noor Bakr', v: '1 h' }], ['orders-tools #214', '', { ...dot('pr'), d: 'Send dead letters again in batches, Ida Holm', v: 'yesterday' }]], 'option'),
      roundRows: this.list('rounds', s.rounds || [['Where It Started', '', { d: 'main at 10:31', v: 'all of it', on: true }], ['Round 1', '', { d: 'try A, the list stayed blank', v: '11:21' }], ['What You Last Saw', '', { off: 'Not looked yet' }]], 'option'),
      fileRows: this.list('file', [['Open', '↩', { on: true, go: () => set({ file: s.about || 'np', float: '' }) }], '-', ['Jump to Source', 'F4'], ['Find Usages', '⌥F7'], ['Show Diff in New Window', ''], '-', ['Copy Path/Reference…', '⇧⌘C'], '-', ['Comment…', '⌃⌘M'], ['Mark as Viewed', 'V', { go: () => set({ seen: { ...(s.seen || {}), [s.about || 'np']: true }, float: '' }) }], '-', ['Run Its Tests', '⌃⇧R'], '-', ['Show History', '']])
    };
  }
```

| State | Values |
| --- | --- |
| `file` | id of the open file; empty is the overview |
| `view` | `uni`, `split` |
| `by` | `mean`, `file`, `commit` |
| `at` | the line the comment box is on: `file:line`, with `-` after it for a removed line |
| `notes` | his comments not sent: `{ at, text, to, now }`; `to` is 0 the Lead, 1 the pull request, 2 himself (`to` alone is the pill picked in the box); `now` asked at once |
| `threads` | sent comments, by line: `{ 'map:46-': { id, when, open, unread, busy, host, msgs } }`; a message is what `msg` takes (section 6); `sel` is the picked one |
| `thr`, `draft`, `say`, `st` | by thread id: open (true) or minimized (false); words typed and not sent; his last reply; the host's status |
| `find` | the finding: `open`, `lead` (goes with Ask for Changes), `sent`, `gone` |
| `write`, `asked`, `exOff` | what he types to the Lead; what he sent, under the Lead's words with "is reading"; the exchange was closed |
| `evo` | unfolded runs of events |
| `page` | the pages of news: `{ id, at, off }` |
| `seen`, `all` | viewed files; unfolded things |
| `float` | what is open: `more`, `queue`, `rounds`, `ask`, `file`, `thm:<id>` (a thread's menu; ids are `find`, `n` + line, or your own; `sub: 'thm:Status'` opens Status) |
| `next` | the round that comes, 3 if not said: the bar, its button and the tooltip |
| `proof` | words of the bar in the stage `proof` |
| `stage` | `wait`, `held`, `proof` (checks run again before the push), `open`, `back`. Another stage: add its row to `BAR` and its place to `at`; words from `DESIGN.md` 2 |
| `pr` | true once there is a pull request: "On the pull request" becomes possible |

## 4. Values

```js
  renderVals() {
    const theme = /light/i.test(this.props.theme ?? '') ? 'light' : 'dark';
    const s = { file: 'map', hover: false, find: 'open', ...(this.state || {}) };
    const c = this.core(s), w = this.win(s, c);
    return {
      theme, ...c, ...w, round: { t: 'Round 2', at: '11:42', tip: 'Compare with another round' }, ...this.lead('One sentence from the Lead, with `row.Issuer` in it.'),
      walking: false, walkT: '', walkOn: () => {}, walkOff: () => {}, noPic: !s.pic, picAsked: !!s.pic, getPic: () => this.setState({ pic: true })
    };
  }
```

## 5. The window

### Frame, own window

The task window's head, 40 high, in its order: state, key, title; then Changes (pressed while reading), the worktree, the queue, More. The state reads `chip`.
In a teammate's change the key is the pull request's number and the worktree its branch. On Windows and Linux `.lts` goes and the window's three buttons stand at the right end.

```html
<header class="hd"><span class="lts" aria-hidden="true"><i></i><i></i><i></i></span><span class="sc1" title="{{chip.tip}}"><span class="mk" data-s="{{chip.s}}" aria-hidden="true"></span>{{chip.word}}</span><button class="key" title="Show the Task"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v2.7c-.9.2-1.5.9-1.5 1.8s.6 1.6 1.5 1.8v2.7h-11V9.8C3.4 9.6 4 8.9 4 8s-.6-1.6-1.5-1.8Z"></path></svg>ORD-812</button><h1 class="clip" title="Answer when the Issuer is empty">Answer when the Issuer is empty</h1><span class="gr"></span><button class="tv" aria-pressed="{{rdOn}}" title="Every file of the change" onClick="{{toChanges}}">Changes<small>{{all.n}}</small></button><button class="wtr" title="ORD-812-empty-issuer, into main"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 5.5c0 2.5-3 3-7 3"></path></svg><span class="clip">ORD-812-empty-issuer</span></button><div class="qs" role="group" aria-label="Waiting for you"><button class="ib" aria-label="Previous Waiting" title="Previous Waiting ([)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg></button><button aria-haspopup="dialog" aria-expanded="{{queueOn}}" title="Waiting for You" onClick="{{openQueue}}">1 of 4</button><button class="ib" aria-label="Next Waiting" title="Next Waiting (])"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button></div><button class="ib" aria-label="Move to Main Window" title="Move to Main Window"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h12v10H2ZM2 6h12"></path></svg></button><button class="ib" aria-label="More" title="More" aria-haspopup="menu" aria-expanded="{{moreOn}}" onClick="{{openMore}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></header>
```

### Frame, docked as an editor tab

The tab, then the same head inside the island. Under it: stage line, body, foot, unchanged.

```html
<div class="isl" style="display: flex; flex-direction: column"><div class="tbs"><span class="tb"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg>ORD-812</span><span class="tb on"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5v7M1.5 6h7M7.5 13h7"></path></svg>ORD-812 Review</span></div><header class="hd in"><span class="sc1" title="{{chip.tip}}"><span class="mk" data-s="{{chip.s}}" aria-hidden="true"></span>{{chip.word}}</span><button class="key" title="Show the Task"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v2.7c-.9.2-1.5.9-1.5 1.8s.6 1.6 1.5 1.8v2.7h-11V9.8C3.4 9.6 4 8.9 4 8s-.6-1.6-1.5-1.8Z"></path></svg>ORD-812</button><h1 class="clip" title="Answer when the Issuer is empty">Answer when the Issuer is empty</h1><span class="gr"></span><button class="tv" aria-pressed="{{rdOn}}" title="Every file of the change" onClick="{{toChanges}}">Changes<small>{{all.n}}</small></button><button class="wtr" title="ORD-812-empty-issuer, into main"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M11.5 5.5c0 2.5-3 3-7 3"></path></svg><span class="clip">ORD-812-empty-issuer</span></button><div class="qs" role="group" aria-label="Waiting for you"><button class="ib" aria-label="Previous Waiting" title="Previous Waiting ([)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg></button><button aria-haspopup="dialog" aria-expanded="{{queueOn}}" title="Waiting for You" onClick="{{openQueue}}">1 of 4</button><button class="ib" aria-label="Next Waiting" title="Next Waiting (])"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button></div><button class="ib" aria-label="Open in New Window" title="Open in New Window (⇧F4)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.5h4.5V7M13.5 2.5 8 8M11.5 9.5v4h-9v-9h4"></path></svg></button><button class="ib" aria-label="More" title="More" aria-haspopup="menu" aria-expanded="{{moreOn}}" onClick="{{openMore}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></header></div>
```

### Stage line, with the round marker

36 high. `steps[].s` is `ok`, `wait`, `run`, `bad` (hatched) or `none`; the words are in the tooltip.

```html
<nav class="stg" aria-label="Where the change is"><ol><sc-for list="{{steps}}" as="p" hint-placeholder-count="7"><li data-s="{{p.s}}" aria-current="{{p.on}}" title="{{p.tip}}"><span>{{p.t}}</span></li></sc-for></ol><button class="rd" aria-haspopup="dialog" aria-expanded="{{roundsOn}}" title="{{round.tip}}" onClick="{{openRounds}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11M8 5v3l2 1.5"></path></svg><b>{{round.t}}</b>{{round.at}}<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button></nav>
```

### Foot: the box and the decision

78 high in margins of 6, so 90; 140 while the Lead's words stand over the box. At the left the talk with the Lead, at most 780 wide: his words, then the box. At the right the decision, 560.

```html
<footer class="isl ft">
<div class="ftl"><sc-if value="{{ex.on}}" hint-placeholder-val="{{ true }}"><div class="exg" role="log" aria-label="You and the Lead"><sc-for list="{{ex.msgs}}" as="m" hint-placeholder-count="1"><article class="ms" aria-label="{{m.label}}"><span class="face" data-r="{{m.r}}" aria-hidden="true">{{m.ini}}</span><div class="mb"><header class="mh"><strong>{{m.who}}</strong><sc-if value="{{m.at}}" hint-placeholder-val="{{ true }}"><time>{{m.at}}</time></sc-if><sc-if value="{{m.to}}" hint-placeholder-val="{{ false }}"><span class="mto clip">{{m.to}}</span></sc-if></header><sc-if value="{{m.about}}" hint-placeholder-val="{{ false }}"><p class="ma"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 2.5 7.5l4 4M2.5 7.5H9c2.5 0 4.5 2 4.5 4.5v1"></path></svg><span class="clip" title="{{m.about}}">{{m.about}}</span></p></sc-if><sc-if value="{{m.t}}" hint-placeholder-val="{{ true }}"><p class="mx"><sc-for list="{{m.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></p></sc-if><sc-if value="{{m.code}}" hint-placeholder-val="{{ false }}"><pre class="cdb"><sc-for list="{{m.cs}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></pre></sc-if><sc-if value="{{m.has}}" hint-placeholder-val="{{ false }}"><div class="mc"><sc-for list="{{m.chips}}" as="h" hint-placeholder-count="2"><button class="chp" data-on="{{h.on}}" title="{{h.tip}}" onClick="{{h.go}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{h.i}}"></path></svg><span class="clip">{{h.t}}</span><sc-if value="{{h.pm}}" hint-placeholder-val="{{ false }}"><span class="pm"><b>+{{h.a}}</b><i>−{{h.d}}</i></span></sc-if></button></sc-for></div></sc-if><sc-if value="{{m.work}}" hint-placeholder-val="{{ false }}"><p class="mw" role="status"><span>{{m.work}}</span><span class="dts" aria-hidden="true"><i></i><i></i><i></i></span></p></sc-if></div></article></sc-for><sc-if value="{{walking}}" hint-placeholder-val="{{ false }}"><div class="mc" style="margin: -4px 0 0 30px"><button class="chp" onClick="{{walkOn}}">{{walkT}}</button><button class="chp" onClick="{{walkOff}}">Stop</button></div></sc-if><button class="ib" aria-label="Close" title="Close" onClick="{{ex.shut}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></sc-if><div class="wrb"><textarea rows="1" aria-label="Write to the Lead" placeholder="{{wr.ph}}" value="{{wr.v}}" onInput="{{wr.typ}}" onKeyDown="{{wr.keys}}"></textarea><div class="wtl"><span class="hn clip" title="{{wr.hint}}">{{wr.hint}}</span><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Send" title="Send (↩)" aria-disabled="{{wr.off}}" onClick="{{wr.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div>
<div class="dec" role="group" aria-label="Decision"><p class="say" style="margin: 0" title="{{bar.say}}"><span class="mk" data-s="{{bar.s}}" role="img" aria-label="{{bar.word}}"></span><span>{{bar.say}}</span></p><div class="act">
<sc-if value="{{bar.two}}" hint-placeholder-val="{{ false }}"><button class="btn" onClick="{{bar.twoGo}}">{{bar.two}}</button></sc-if><sc-if value="{{bar.ask}}" hint-placeholder-val="{{ true }}"><button class="{{bar.askCls}}" aria-haspopup="dialog" aria-expanded="{{askOn}}" title="⌃⌘R" onClick="{{openAsk}}">Ask for Changes<sc-if value="{{bar.n}}" hint-placeholder-val="{{ false }}"><span class="bdg">{{bar.n}}</span></sc-if></button></sc-if><sc-if value="{{bar.go}}" hint-placeholder-val="{{ true }}"><button class="{{bar.goCls}}" title="⌃⌘↩" onClick="{{approve}}">{{bar.go}}</button></sc-if></div></div>
</footer>
```

The bar for each stage is a row of `BAR`: `s`, `word`, `say` (two lines at most), `ask`, `go`, and `two` with `twoGo` for a second plain button. An empty `go` means no filled button.
When he has comments for the Lead, Ask for Changes is the filled one; the buttons do not move. The sheet of Ask for Changes stands above the button and never covers it: `bottom` is 78 in a window of its own, 40 docked, where the status bar is the project's.

**Narrow, under 960:** `<footer class="ft" data-nar="true">`. The decision goes under the box: 130 high, about 180 with the Lead's words.

**Two windows on one board** each need words and a box of their own: `this.lead(text, { st, put })`, where `st` is that window's state and `put` changes it; `now`, `ph` and `hint` change the time, the field's words and who gets it.

**A second plain button, and a link**, first in `.act`; `alt`, `altGo` and `link` are your bar's. With a menu add `altPop: 'dialog'` and `altOn`:

```html
<sc-if value="{{bar.link}}" hint-placeholder-val="{{ false }}"><a class="btn" href="Delivery.dc.html">Show Delivery</a></sc-if>
<sc-if value="{{bar.alt}}" hint-placeholder-val="{{ false }}"><button class="btn" aria-haspopup="{{bar.altPop}}" aria-expanded="{{bar.altOn}}" onClick="{{bar.altGo}}">{{bar.alt}}</button></sc-if>
```

**A teammate's:** Vote and Send, with what goes out: copy the foot of `PrAzure`.

### Status bar, with the news

32 high, last in the window. News is a card **in** the bar, 24 high and 480 wide, at the right end; more of them lie behind it as pages and show an edge of 8 each. Nothing leaves the bar: no deck, no column, no bell.
The rule, the sizes and the items are in `../popups/NEWSBAR.md`; `pages` is its method. An item may have `run`, which its action calls.

```html
<div class="stb nb" aria-label="Status bar"><sc-if value="{{over}}" hint-placeholder-val="{{ true }}"><span class="path clip">ORD-812 <span aria-hidden="true">›</span> Overview</span></sc-if><sc-if value="{{reading}}" hint-placeholder-val="{{ false }}"><div class="keys" aria-label="Keys"><span class="kh"><kbd>F7</kbd>Next change</span><span class="kh"><kbd>N</kbd>Next unread</span><span class="kh"><kbd>V</kbd>Viewed</span><span class="kh"><kbd>C</kbd>Comment</span><span class="kh"><kbd>⌘B</kbd>Declaration</span><span class="kh"><kbd>]</kbd>Next waiting</span><span class="kh"><kbd>Esc</kbd>Overview</span></div></sc-if><span class="end"></span><sc-if value="{{news.on}}" hint-placeholder-val="{{ false }}"><div class="pgs"><sc-for list="{{news.edges}}" as="e" hint-placeholder-count="1"><button class="eg" aria-label="{{e.l}}" title="{{e.t}}" onClick="{{e.go}}"><i style="background: {{e.c}}"></i></button></sc-for><div class="pge" role="{{news.role}}"><button class="nm" title="{{news.tip}}" onClick="{{news.open}}"><sc-if value="{{news.busy}}" hint-placeholder-val="{{ false }}"><span class="busy" aria-hidden="true"></span></sc-if><sc-if value="{{news.still}}" hint-placeholder-val="{{ true }}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: {{news.c}}"><path d="{{news.i}}"></path></svg></sc-if><b>{{news.t}}</b><span class="w">{{news.b}}</span></button><sc-if value="{{news.p}}" hint-placeholder-val="{{ false }}"><button class="at" title="{{news.pt}}">{{news.p}}</button></sc-if><sc-if value="{{news.a}}" hint-placeholder-val="{{ true }}"><button class="go" onClick="{{news.act}}">{{news.a}}</button></sc-if><sc-if value="{{news.many}}" hint-placeholder-val="{{ false }}"><button class="st" aria-label="{{news.sl}}" title="Show the next one. All of them are in Notifications" onClick="{{news.next}}">{{news.at}}</button></sc-if><button class="ib" aria-label="Dismiss" title="Dismiss" onClick="{{news.off}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></sc-if></div>
```

In another window's status bar the news alone reads `news` too:

```html
<sc-if value="{{news.on}}" hint-placeholder-val="{{ false }}"><div class="pgs"><sc-for list="{{news.edges}}" as="e" hint-placeholder-count="1"><button class="eg" aria-label="{{e.l}}" title="{{e.t}}" onClick="{{e.go}}"><i style="background: {{e.c}}"></i></button></sc-for><div class="pge" role="{{news.role}}"><button class="nm" title="{{news.tip}}" onClick="{{news.open}}"><sc-if value="{{news.busy}}" hint-placeholder-val="{{ false }}"><span class="busy" aria-hidden="true"></span></sc-if><sc-if value="{{news.still}}" hint-placeholder-val="{{ true }}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: {{news.c}}"><path d="{{news.i}}"></path></svg></sc-if><b>{{news.t}}</b><span class="w">{{news.b}}</span></button><sc-if value="{{news.p}}" hint-placeholder-val="{{ false }}"><button class="at" title="{{news.pt}}">{{news.p}}</button></sc-if><sc-if value="{{news.a}}" hint-placeholder-val="{{ true }}"><button class="go" onClick="{{news.act}}">{{news.a}}</button></sc-if><sc-if value="{{news.many}}" hint-placeholder-val="{{ false }}"><button class="st" aria-label="{{news.sl}}" title="Show the next one. All of them are in Notifications" onClick="{{news.next}}">{{news.at}}</button></sc-if><button class="ib" aria-label="Dismiss" title="Dismiss" onClick="{{news.off}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></sc-if>
```

The keys of a reading view are in the bar. Alone:

```html
<div class="keys" aria-label="Keys"><span class="kh"><kbd>F7</kbd>Next change</span><span class="kh"><kbd>N</kbd>Next unread</span><span class="kh"><kbd>V</kbd>Viewed</span><span class="kh"><kbd>C</kbd>Comment</span><span class="kh"><kbd>⌘B</kbd>Declaration</span><span class="kh"><kbd>]</kbd>Next waiting</span><span class="kh"><kbd>Esc</kbd>Overview</span></div>
```

### Floats

```html
<sc-if value="{{isOpen}}" hint-placeholder-val="{{ false }}"><button class="scr" tabindex="-1" aria-label="Close" onClick="{{shut}}"></button></sc-if>
<sc-if value="{{moreOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="menu" aria-label="More" style="right: 8px; top: 36px; width: 288px"><div class="pb" data-list="1">
<sc-for list="{{moreRows}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div><div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask the Lead about this change" placeholder="Ask the Lead"><kbd class="pk">⌥⌘I</kbd></label></div></div></sc-if>
<sc-if value="{{queueOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="dialog" aria-label="Waiting for you" style="right: 72px; top: 36px; width: 480px"><div class="ph"><h3>Waiting for You</h3><span class="n">4</span></div><div class="pb" role="listbox" aria-label="Waiting for you" data-list="1">
<sc-for list="{{queueRows}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div><div class="pt"><span class="kh"><kbd>↩</kbd>Show here</span><span class="kh"><kbd>⇧↩</kbd>New window</span></div></div></sc-if>
<sc-if value="{{roundsOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="dialog" aria-label="Rounds" style="right: 8px; top: 74px; width: 480px"><div class="ph"><h3>Compare With</h3></div><div class="pb" role="listbox" aria-label="Rounds" data-list="1">
<sc-for list="{{roundRows}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div></div></sc-if>
<sc-if value="{{askOpen}}" hint-placeholder-val="{{ false }}"><section class="pp at" role="dialog" aria-label="Ask for Changes" style="right: 14px; bottom: 78px; width: 400px"><div class="ph"><h3>Ask for Changes</h3><span class="n">to the Lead</span></div><div class="po"><div class="fd area"><textarea rows="3" aria-label="What should change" placeholder="What should change"></textarea></div><span class="sub">{{askSum}}</span></div><div class="pt"><span class="kh"><kbd>Esc</kbd>Keep for later</span><span class="e"><button class="btn sm" title="⌘↩" onClick="{{sendAsk}}">Send to the Lead</button></span></div></section></sc-if>
<sc-if value="{{fileOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="menu" aria-label="{{about}}" style="left: 180px; top: 200px; width: 320px"><div class="pb" data-list="1">
<sc-for list="{{fileRows}}" as="r" hint-placeholder-count="6">
<sc-if value="{{r.sep}}" hint-placeholder-val="{{ false }}"><div class="px" role="separator"></div></sc-if>
<sc-if value="{{r.head}}" hint-placeholder-val="{{ false }}"><div class="pg" role="presentation">{{r.label}}</div></sc-if>
<sc-if value="{{r.item}}" hint-placeholder-val="{{ true }}"><button class="pr" data-row="1" role="{{r.role}}" tabindex="{{r.tab}}" data-on="{{r.on}}" data-red="{{r.red}}" aria-disabled="{{r.off}}" onClick="{{r.go}}" onMouseEnter="{{r.over}}" onFocus="{{r.over}}" onKeyDown="{{r.down}}" aria-checked="{{r.chk}}"><sc-if value="{{r.lead}}" hint-placeholder-val="{{ false }}"><span class="pi"><sc-if value="{{r.hasI}}" hint-placeholder-val="{{ false }}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{r.i}}"></path></svg></sc-if><sc-if value="{{r.hasM}}" hint-placeholder-val="{{ false }}"><span class="kd" aria-hidden="true">{{r.m}}</span></sc-if></span></sc-if><span class="pl" title="{{r.label}}">{{r.pre}}<sc-if value="{{r.hot}}" hint-placeholder-val="{{ false }}"><b class="hl">{{r.hit}}</b>{{r.post}}</sc-if></span><sc-if value="{{r.hasD}}" hint-placeholder-val="{{ false }}"><span class="pd" title="{{r.d}}">{{r.d}}</span></sc-if><sc-if value="{{r.hasV}}" hint-placeholder-val="{{ false }}"><span class="pv">{{r.v}}</span></sc-if><sc-if value="{{r.hasKeys}}" hint-placeholder-val="{{ true }}"><kbd class="pk">{{r.keys}}</kbd></sc-if></button></sc-if>
</sc-for>
</div><div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask the Lead about this file" placeholder="Ask the Lead"><kbd class="pk">⌥⌘I</kbd></label></div></div></sc-if>
```

## 6. Events and talk

### An event

24 high: sign 20 wide with an icon of 14, what happened in one line, who, `HH:MM`. A name in it is `**bold**`, a branch or a file `` `=mono` ``. The newest first.
`evs: this.history(stage).map((e) => this.event(e))`; an event is `[time, who, words, { kind, go, parts, on, un }]`. `kind`: `status` `code` `check` `pr` `jira`, or `me` for his own decision, which has his face.
Small ones in a run are one row, "**3 changes**", with the others in `parts`. A click unfolds it. What is new since he looked has `un`, a line of 2 at the left.

| It is | Say it so |
| --- | --- |
| A round, a try | **Try B**, 3 commits, 14 files |
| A push | **1 commit** pushed to PR 8852 |
| A check | **6 of 6** checks passed · **Tests** failed, 1 of 64 |
| A stage | In review → **Building**, round 3 |
| His approval | **Approved** |
| The pull request | Pull request 8852 **Active** into `main` |
| The merge | Merged into `main` |
| Delivery | Delivered to **nonprod** |

```html
<div class="ach"><h2>Activity</h2></div><ul class="evs"><sc-for list="{{evs}}" as="e" hint-placeholder-count="4"><li><div class="ev" data-on="{{e.on}}" data-un="{{e.un}}" data-open="{{e.open}}"><span class="sg" aria-hidden="true"><sc-if value="{{e.me}}" hint-placeholder-val="{{ false }}"><span class="face s14" data-r="you"></span></sc-if><sc-if value="{{e.sign}}" hint-placeholder-val="{{ true }}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{e.i}}"></path></svg></sc-if></span><sc-if value="{{e.can}}" hint-placeholder-val="{{ false }}"><button class="wh" title="{{e.said}}" onClick="{{e.go}}"><sc-for list="{{e.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></button></sc-if><sc-if value="{{e.plain}}" hint-placeholder-val="{{ true }}"><span class="wh" title="{{e.said}}"><sc-for list="{{e.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></span></sc-if><span class="by" title="{{e.who}}">{{e.who}}</span><time>{{e.at}}</time></div><sc-if value="{{e.isOpen}}" hint-placeholder-val="{{ false }}"><ul class="evp"><sc-for list="{{e.parts}}" as="z" hint-placeholder-count="3"><li><span class="wh" title="{{z.said}}"><sc-for list="{{z.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></span><span class="by">{{z.who}}</span><time>{{z.at}}</time></li></sc-for></ul></sc-if></li></sc-for></ul>
```

One list of events under another name: replace `evs`.

### A message

Face 20, then name, time and "to the Lead" in a line of 22, the words at 13/20, chips of 22 under them. `m: this.msg({ by, at, t, to, about, code, chips, work })`.
`by`: `lead` `you` `reviewer` `builder` `tester` `committer` `mate` (with `mate: 'Noor Bakr'`). `about` is the line it answers. `work: 'is reading'` with no `t` is an answer on its way. `cg`, `a`, `d`, `go` make a chip Show Diff.
`wait: 'Queued'` is the delivery line. `host` puts the host's mark on a teammate's message; `sug: [['-', '…'], ['+', '…']]` is a suggested change, `can: true` adds Apply Locally. An event by `host` is a check that ran on the code host.

```html
<article class="ms" aria-label="{{lm.label}}"><span class="face" data-r="{{lm.r}}" aria-hidden="true">{{lm.ini}}</span><div class="mb"><header class="mh"><strong>{{lm.who}}</strong><sc-if value="{{lm.at}}" hint-placeholder-val="{{ true }}"><time>{{lm.at}}</time></sc-if><sc-if value="{{lm.to}}" hint-placeholder-val="{{ false }}"><span class="mto clip">{{lm.to}}</span></sc-if></header><sc-if value="{{lm.about}}" hint-placeholder-val="{{ false }}"><p class="ma"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 2.5 7.5l4 4M2.5 7.5H9c2.5 0 4.5 2 4.5 4.5v1"></path></svg><span class="clip" title="{{lm.about}}">{{lm.about}}</span></p></sc-if><sc-if value="{{lm.t}}" hint-placeholder-val="{{ true }}"><p class="mx"><sc-for list="{{lm.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></p></sc-if><sc-if value="{{lm.code}}" hint-placeholder-val="{{ false }}"><pre class="cdb"><sc-for list="{{lm.cs}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></pre></sc-if><sc-if value="{{lm.has}}" hint-placeholder-val="{{ false }}"><div class="mc"><sc-for list="{{lm.chips}}" as="h" hint-placeholder-count="2"><button class="chp" data-on="{{h.on}}" title="{{h.tip}}" onClick="{{h.go}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{h.i}}"></path></svg><span class="clip">{{h.t}}</span><sc-if value="{{h.pm}}" hint-placeholder-val="{{ false }}"><span class="pm"><b>+{{h.a}}</b><i>−{{h.d}}</i></span></sc-if></button></sc-for></div></sc-if><sc-if value="{{lm.work}}" hint-placeholder-val="{{ false }}"><p class="mw" role="status"><span>{{lm.work}}</span><span class="dts" aria-hidden="true"><i></i><i></i><i></i></span></p></sc-if></div></article>
```

### The talk over the box

The Lead's words come from `...this.lead(text, { at, over, about, chips })`. `over: true` where the page shows them already (`lm`, above). What he sends comes under them. Close puts it into Activity.

```html
<sc-if value="{{ex.on}}" hint-placeholder-val="{{ true }}"><div class="exg" role="log" aria-label="You and the Lead"><sc-for list="{{ex.msgs}}" as="m" hint-placeholder-count="1"><article class="ms" aria-label="{{m.label}}"><span class="face" data-r="{{m.r}}" aria-hidden="true">{{m.ini}}</span><div class="mb"><header class="mh"><strong>{{m.who}}</strong><sc-if value="{{m.at}}" hint-placeholder-val="{{ true }}"><time>{{m.at}}</time></sc-if><sc-if value="{{m.to}}" hint-placeholder-val="{{ false }}"><span class="mto clip">{{m.to}}</span></sc-if></header><sc-if value="{{m.about}}" hint-placeholder-val="{{ false }}"><p class="ma"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 2.5 7.5l4 4M2.5 7.5H9c2.5 0 4.5 2 4.5 4.5v1"></path></svg><span class="clip" title="{{m.about}}">{{m.about}}</span></p></sc-if><sc-if value="{{m.t}}" hint-placeholder-val="{{ true }}"><p class="mx"><sc-for list="{{m.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></p></sc-if><sc-if value="{{m.code}}" hint-placeholder-val="{{ false }}"><pre class="cdb"><sc-for list="{{m.cs}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></pre></sc-if><sc-if value="{{m.has}}" hint-placeholder-val="{{ false }}"><div class="mc"><sc-for list="{{m.chips}}" as="h" hint-placeholder-count="2"><button class="chp" data-on="{{h.on}}" title="{{h.tip}}" onClick="{{h.go}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{h.i}}"></path></svg><span class="clip">{{h.t}}</span><sc-if value="{{h.pm}}" hint-placeholder-val="{{ false }}"><span class="pm"><b>+{{h.a}}</b><i>−{{h.d}}</i></span></sc-if></button></sc-for></div></sc-if><sc-if value="{{m.work}}" hint-placeholder-val="{{ false }}"><p class="mw" role="status"><span>{{m.work}}</span><span class="dts" aria-hidden="true"><i></i><i></i><i></i></span></p></sc-if></div></article></sc-for><sc-if value="{{walking}}" hint-placeholder-val="{{ false }}"><div class="mc" style="margin: -4px 0 0 30px"><button class="chp" onClick="{{walkOn}}">{{walkT}}</button><button class="chp" onClick="{{walkOff}}">Stop</button></div></sc-if><button class="ib" aria-label="Close" title="Close" onClick="{{ex.shut}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></sc-if>
```

### Where he writes

Box of 8 radius, words 32 high and growing, tools 28: where it goes, a hint, Add Files, Improve With Claude, Send. ↩ sends, ⇧↩ is a new line. It reads `wr`; for another box replace `wr`.

```html
<div class="wrb"><textarea rows="1" aria-label="Write to the Lead" placeholder="{{wr.ph}}" value="{{wr.v}}" onInput="{{wr.typ}}" onKeyDown="{{wr.keys}}"></textarea><div class="wtl"><span class="hn clip" title="{{wr.hint}}">{{wr.hint}}</span><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Send" title="Send (↩)" aria-disabled="{{wr.off}}" onClick="{{wr.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div>
```

## 7. The list of changes

360 wide. By meaning, by file, by commit; risk first; trivial folded.

```html
<nav class="isl lst" aria-label="Changes" style="width: 360px"><div class="lh"><h2>Changes</h2><sc-for list="{{ways}}" as="w" hint-placeholder-count="3"><button class="ib" aria-label="{{w.t}}" title="{{w.t}}" aria-pressed="{{w.on}}" onClick="{{w.go}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{w.i}}"></path></svg></button></sc-for></div>
<div class="lb"><button class="more1" style="width: 100%" title="Overview (Esc)" onClick="{{toOver}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg>Overview</button><div class="pg1"><span class="t" aria-hidden="true"><i style="width: {{prog.w}}"></i></span><span>{{prog.t}}</span></div>
<sc-for list="{{groups}}" as="g" hint-placeholder-count="4">
<sc-if value="{{g.real}}" hint-placeholder-val="{{ true }}"><div class="lt"><sc-if value="{{g.n}}" hint-placeholder-val="{{ true }}"><span class="no1">{{g.n}}</span></sc-if><span class="clip" title="{{g.t}}">{{g.t}}</span><sc-if value="{{g.risky}}" hint-placeholder-val="{{ false }}"><span class="mk" data-s="warn" role="img" aria-label="{{g.risk}}" title="{{g.risk}}"></span></sc-if></div></sc-if><sc-if value="{{g.trivial}}" hint-placeholder-val="{{ false }}"><button class="more1" style="width: 100%; margin-top: 4px" aria-expanded="{{g.all}}" onClick="{{g.fold}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg>{{g.t}}<span class="sub clip" title="{{g.text}}">{{g.text}}</span></button></sc-if><sc-for list="{{g.files}}" as="f" hint-placeholder-count="4"><div class="rf" data-on="{{f.on}}"><span class="nr" data-n="{{f.nw}}" role="img" aria-label="{{f.dot}}" title="{{f.dot}}"></span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg><button class="hit clip" data-l="{{f.l}}" title="{{f.path}}, {{f.kind}}" onClick="{{f.open}}" onContextMenu="{{f.menu}}">{{f.name}}</button><span class="gr"></span><sc-if value="{{f.risky}}" hint-placeholder-val="{{ false }}"><span class="mk" data-s="warn" role="img" aria-label="{{f.risk}}" title="{{f.risk}}"></span></sc-if><span class="pm"><b>+{{f.a}}</b><i>−{{f.r}}</i></span><button class="ib vw" aria-label="Viewed" title="{{f.vt}}" aria-pressed="{{f.vw}}" onClick="{{f.view}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"></path></svg></button></div></sc-for>
</sc-for></div></nav>
```

### A file row with its reason, for the overview

Inside a loop over files as `f`.

```html
<div class="rf" data-on="{{f.on}}"><span class="nr" data-n="{{f.nw}}" role="img" aria-label="{{f.dot}}" title="{{f.dot}}"></span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg><button class="hit clip" data-l="{{f.l}}" title="{{f.path}}, {{f.kind}}" onClick="{{f.open}}" onContextMenu="{{f.menu}}">{{f.name}}</button><span class="sub clip" title="{{f.sub}}">{{f.sub}}</span><sc-if value="{{f.risky}}" hint-placeholder-val="{{ false }}"><span class="rk"><span class="mk" data-s="warn" aria-hidden="true"></span>{{f.risk}}</span></sc-if><span class="pm"><b>+{{f.a}}</b><i>−{{f.r}}</i></span><button class="ib vw" aria-label="Viewed" title="{{f.vt}}" aria-pressed="{{f.vw}}" onClick="{{f.view}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"></path></svg></button></div>
```

### The things, for the overview

```html
<sc-for list="{{things}}" as="t" hint-placeholder-count="3">
<section class="tg1" aria-label="{{t.t}}"><header><span class="no1">{{t.n}}</span><h2 class="clip"><button onClick="{{t.go}}" title="Read It">{{t.t}}</button></h2><span class="gr"></span><span class="pm"><b>+{{t.a}}</b><i>−{{t.r}}</i></span></header><p>{{t.text}}</p>
<sc-if value="{{t.live}}" hint-placeholder-val="{{ false }}"><div class="envs" role="group" aria-label="Certificates:Issuer, live now"><span><span class="env" data-env="dev">dev</span><span class="mono ss">"orders-ca-01"</span></span><span><span class="env" data-env="nonprod">nonprod</span><span class="mono ss">"orders-ca-01"</span> by hand, 11:02</span><span><span class="env" data-env="prod">prod</span><span class="mono ss">"orders-ca-01"</span></span></div></sc-if><sc-for list="{{t.few}}" as="f" hint-placeholder-count="2"><div class="rf" data-on="{{f.on}}"><span class="nr" data-n="{{f.nw}}" role="img" aria-label="{{f.dot}}" title="{{f.dot}}"></span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2h5l3 3v9H4ZM9 2v3h3"></path></svg><button class="hit clip" data-l="{{f.l}}" title="{{f.path}}, {{f.kind}}" onClick="{{f.open}}" onContextMenu="{{f.menu}}">{{f.name}}</button><span class="sub clip" title="{{f.sub}}">{{f.sub}}</span><sc-if value="{{f.risky}}" hint-placeholder-val="{{ false }}"><span class="rk"><span class="mk" data-s="warn" aria-hidden="true"></span>{{f.risk}}</span></sc-if><span class="pm"><b>+{{f.a}}</b><i>−{{f.r}}</i></span><button class="ib vw" aria-label="Viewed" title="{{f.vt}}" aria-pressed="{{f.vw}}" onClick="{{f.view}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"></path></svg></button></div></sc-for><sc-if value="{{t.rest}}" hint-placeholder-val="{{ true }}"><button class="more1" style="margin-left: 10px" aria-expanded="{{t.all}}" onClick="{{t.fold}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg>{{t.restT}}</button></sc-if></section>
</sc-for>
```

## 8. The diff

Toolbar 40, titles 24, lines 22, folds 24. Give `sides` (`a`, `b`): what is compared. Unified and side by side, the box, the finding and the cards are inside. Removed grey, added green, changed blue, the changed words full strength.

```html
<section class="isl df" aria-label="{{f.name}}"><div class="dh" role="toolbar" aria-label="Diff"><button class="ib" aria-label="Previous Difference" title="Previous Difference (⇧F7)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button><button class="ib" aria-label="Next Difference" title="Next Difference (F7)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v10.75M4 9.25l4 4 4-4"></path></svg></button><button class="ib" aria-label="Jump to Source" title="Jump to Source (F4)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"></path></svg></button><span class="sp1"></span><button class="ib" aria-label="Compare Previous File" title="Compare Previous File" onClick="{{prev}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8H2.75M6.75 4l-4 4 4 4"></path></svg></button><button class="ib" aria-label="Compare Next File" title="Compare Next File" onClick="{{next}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8h10.75M9.25 4l4 4-4 4"></path></svg></button><span class="sp1"></span><button class="ib" aria-label="Collapse Unchanged Fragments" title="Collapse Unchanged Fragments" aria-pressed="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10 8 5.5 12.5 10"></path></svg></button><span class="sp1"></span><button class="ib" aria-label="Viewed" title="{{f.vt}}" aria-pressed="{{f.vw}}" onClick="{{f.view}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"></path></svg></button><span class="gr"></span><sc-if value="{{f.risky}}" hint-placeholder-val="{{ false }}"><span class="rk"><span class="mk" data-s="warn" aria-hidden="true"></span>{{f.risk}}</span></sc-if><span class="cnt">{{diffs}}</span><span class="vms" role="group" aria-label="Viewer"><button class="ib" aria-label="Side-by-side Viewer" title="Side-by-side Viewer" onClick="{{asSplit}}" aria-pressed="{{splitOn}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h12v10H2ZM8 3v10"></path></svg></button><button class="ib" aria-label="Unified Viewer" title="Unified Viewer" onClick="{{asUni}}" aria-pressed="{{uniOn}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3h11v10h-11ZM5 6.5h6M5 9.5h6"></path></svg></button></span><button class="ib" aria-label="Diff Options" title="Diff Options (⇧⌘D)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div>
<sc-if value="{{uni}}" hint-placeholder-val="{{ true }}"><div class="dtl"><span title="{{f.path}}"><span class="clip">{{f.path}}</span></span><span style="flex: none"><b>{{sides.a}}</b>→<b>{{sides.b}}</b></span></div></sc-if><sc-if value="{{split}}" hint-placeholder-val="{{ false }}"><div class="dtl"><span title="{{f.path}}"><b>{{sides.a}}</b><span class="clip">{{f.path}}</span></span><span title="{{f.path}}"><b>{{sides.b}}</b><span class="clip">{{f.name}}</span></span></div></sc-if>
<div class="db" role="region" aria-label="Diff"><sc-if value="{{uni}}" hint-placeholder-val="{{ true }}"><sc-for list="{{rows}}" as="l" hint-placeholder-count="18">
<sc-if value="{{l.fold}}" hint-placeholder-val="{{ false }}"><button class="fr" title="Expand"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg>{{l.t}}</button></sc-if><sc-if value="{{l.line}}" hint-placeholder-val="{{ true }}"><div class="dl" data-d="{{l.d}}" data-card="{{l.card}}" data-sel="{{l.sel}}"><i>{{l.o}}</i><i>{{l.n}}</i><button class="pl1" aria-label="{{l.tip}}" title="{{l.tip}}" onClick="{{l.say}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><span class="tx"><sc-for list="{{l.segs}}" as="g" hint-placeholder-count="4"><sc-if value="{{g.word}}" hint-placeholder-val="{{ false }}"><button class="tk" title="Quick Documentation (F1)" aria-expanded="{{hovOn}}" onClick="{{look}}">{{g.t}}</button></sc-if><sc-if value="{{g.plain}}" hint-placeholder-val="{{ true }}"><span class="{{g.c}}">{{g.t}}</span></sc-if></sc-for></span><sc-if value="{{l.card}}" hint-placeholder-val="{{ false }}"><section class="pp at up" role="dialog" aria-label="IssuerOrNull, property" style="left: 319px; width: 480px"><div class="ph hc"><span class="kd" aria-hidden="true">p</span><span class="cn"><span class="sp">IssuerOrNull</span></span><span class="clip n" title="CertificatesOptions">CertificatesOptions</span></div><pre class="cs sig" style="padding-top: 0"><span class="sk">public string</span>? <span class="sp">IssuerOrNull</span> { <span class="sk">get</span>; }</pre><div class="hr"></div><p class="cs doc">The issuer without spaces, or nothing when the key is empty.</p><dl class="cs kvp"><dt>Declared</dt><dd><button class="lk" onClick="{{toDecl}}">CertificatesOptions.cs:14</button>, new here</dd><dt>Usages</dt><dd><button class="lk">3 in 2 files</button></dd><dt>Live</dt><dd><span class="mono ss">"orders-ca-01"</span> in nonprod, by hand at 11:02</dd></dl><div style="height: 6px"></div><div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask the Lead about IssuerOrNull" placeholder="Ask the Lead"><kbd class="pk">⌥⌘I</kbd></label><span class="e"><button class="ib" aria-label="Jump to Source" title="Jump to Source (F4)" onClick="{{toDecl}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"></path></svg></button><button class="ib" aria-label="Pin" title="Pin (F1)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2 14 6.5l-2 .7-2.5 2.5.3 3-1.3 1.3L2 7.5l1.3-1.3 3 .3 2.5-2.5ZM5.5 10.5 2 14"></path></svg></button></span></div></section></sc-if></div></sc-if><sc-if value="{{l.box}}" hint-placeholder-val="{{ false }}"><div class="cc" role="group" aria-label="Your comment" data-thread="1"><div class="wrb"><textarea rows="1" aria-label="Comment" placeholder="{{box.ph}}" value="{{box.v}}" onInput="{{box.typ}}" onKeyDown="{{box.keys}}"></textarea><div class="wtl"><sc-for list="{{box.pills}}" as="o" hint-placeholder-count="3"><button class="pil" aria-pressed="{{o.on}}" aria-disabled="{{o.off}}" title="{{o.tip}}" onClick="{{o.go}}">{{o.t}}</button></sc-for><span class="hn clip" title="{{box.hint}}">{{box.hint}}</span><sc-if value="{{box.now}}" hint-placeholder-val="{{ true }}"><button class="btn sm" style="height: 22px" title="The Lead answers here, without a new round (⌘↩)" onClick="{{box.ask}}">Ask Now</button></sc-if><sc-if value="{{box.has}}" hint-placeholder-val="{{ false }}"><button class="ib" aria-label="Delete Comment" title="Delete Comment" onClick="{{box.drop}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9"></path></svg></button></sc-if><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Add Comment" title="Add Comment (↩)" aria-disabled="{{box.off}}" onClick="{{box.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div></sc-if><sc-if value="{{l.th.has}}" hint-placeholder-val="{{ false }}"><div class="thw" data-thread="1"><sc-if value="{{l.th.open}}" hint-placeholder-val="{{ false }}"><div class="th" role="group" aria-label="{{l.th.name}}" data-on="{{l.th.on}}"><div class="thh"><button class="tmn" aria-expanded="true" aria-label="Minimize" title="Minimize (Esc)" onClick="{{l.th.hide}}" onKeyDown="{{l.th.esc}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg><span class="clip">{{l.th.when}}</span></button><sc-if value="{{l.th.host}}" hint-placeholder-val="{{ false }}"><span class="tag" title="Status on the pull request">{{l.th.host}}</span></sc-if><button class="ib" aria-label="More" title="More" aria-haspopup="menu" aria-expanded="{{l.th.menuOn}}" onClick="{{l.th.more}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div><div class="tc"><sc-for list="{{l.th.msgs}}" as="m" hint-placeholder-count="2"><article class="ms" aria-label="{{m.label}}"><span class="face" data-r="{{m.r}}" aria-hidden="true">{{m.ini}}</span><div class="mb"><header class="mh"><strong>{{m.who}}</strong><sc-if value="{{m.at}}" hint-placeholder-val="{{ true }}"><time>{{m.at}}</time></sc-if><sc-if value="{{m.to}}" hint-placeholder-val="{{ false }}"><span class="mto clip">{{m.to}}</span></sc-if></header><sc-if value="{{m.about}}" hint-placeholder-val="{{ false }}"><p class="ma"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 2.5 7.5l4 4M2.5 7.5H9c2.5 0 4.5 2 4.5 4.5v1"></path></svg><span class="clip" title="{{m.about}}">{{m.about}}</span></p></sc-if><sc-if value="{{m.t}}" hint-placeholder-val="{{ true }}"><p class="mx"><sc-for list="{{m.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></p></sc-if><sc-if value="{{m.code}}" hint-placeholder-val="{{ false }}"><pre class="cdb"><sc-for list="{{m.cs}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></pre></sc-if><sc-if value="{{m.has}}" hint-placeholder-val="{{ false }}"><div class="mc"><sc-for list="{{m.chips}}" as="h" hint-placeholder-count="2"><button class="chp" data-on="{{h.on}}" title="{{h.tip}}" onClick="{{h.go}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{h.i}}"></path></svg><span class="clip">{{h.t}}</span><sc-if value="{{h.pm}}" hint-placeholder-val="{{ false }}"><span class="pm"><b>+{{h.a}}</b><i>−{{h.d}}</i></span></sc-if></button></sc-for></div></sc-if><sc-if value="{{m.work}}" hint-placeholder-val="{{ false }}"><p class="mw" role="status"><span>{{m.work}}</span><span class="dts" aria-hidden="true"><i></i><i></i><i></i></span></p></sc-if></div></article></sc-for><sc-if value="{{l.th.fix}}" hint-placeholder-val="{{ false }}"><button class="btn sm" title="Goes with Ask for Changes" onClick="{{fix}}">Let the Lead Fix It</button></sc-if></div><div class="rp"><div class="wrb"><textarea rows="1" aria-label="Reply" placeholder="{{l.th.wr.ph}}" value="{{l.th.wr.v}}" onInput="{{l.th.wr.typ}}" onKeyDown="{{l.th.wr.keys}}"></textarea><div class="wtl"><span class="hn clip" title="{{l.th.wr.hint}}">{{l.th.wr.hint}}</span><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Send" title="Send (↩)" aria-disabled="{{l.th.wr.off}}" onClick="{{l.th.wr.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div><sc-if value="{{l.th.menuOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="menu" aria-label="Comment" style="right: 6px; top: 28px; width: 288px"><div class="pb" data-list="1">
<sc-for list="{{thmRows}}" as="r" hint-placeholder-count="6">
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
</div></div></sc-if></div></sc-if><sc-if value="{{l.th.min}}" hint-placeholder-val="{{ true }}"><button class="tm" data-min="1" data-un="{{l.th.un}}" data-on="{{l.th.on}}" aria-expanded="false" aria-label="{{l.th.said}}" title="Open (↩), or just type" onClick="{{l.th.show}}" onKeyDown="{{l.th.hot}}"><sc-if value="{{l.th.busy}}" hint-placeholder-val="{{ false }}"><span class="busy" role="status" aria-label="Under way"></span></sc-if><sc-if value="{{l.th.still}}" hint-placeholder-val="{{ true }}"><span class="face s16" data-r="{{l.th.r}}" aria-hidden="true">{{l.th.ini}}</span></sc-if><span class="clip"><sc-for list="{{l.th.last}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></span><sc-if value="{{l.th.host}}" hint-placeholder-val="{{ false }}"><span class="tag">{{l.th.host}}</span></sc-if><span class="n">{{l.th.n}}</span><sc-if value="{{l.th.unread}}" hint-placeholder-val="{{ false }}"><span class="un" aria-hidden="true"></span></sc-if></button></sc-if></div></sc-if>
</sc-for></sc-if><sc-if value="{{split}}" hint-placeholder-val="{{ false }}"><sc-for list="{{pairs}}" as="l" hint-placeholder-count="14">
<sc-if value="{{l.fold}}" hint-placeholder-val="{{ false }}"><button class="fr" title="Expand"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg>{{l.t}}</button></sc-if><sc-if value="{{l.line}}" hint-placeholder-val="{{ true }}"><div class="dp"><div class="dl" data-d="{{l.l.d}}"><i>{{l.l.o}}</i><sc-if value="{{l.l.has}}" hint-placeholder-val="{{ true }}"><button class="pl1" aria-label="{{l.l.tip}}" title="{{l.l.tip}}" onClick="{{l.l.say}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><span class="tx"><sc-for list="{{l.l.segs}}" as="g" hint-placeholder-count="4"><sc-if value="{{g.word}}" hint-placeholder-val="{{ false }}"><button class="tk" title="Quick Documentation (F1)" aria-expanded="{{hovOn}}" onClick="{{look}}">{{g.t}}</button></sc-if><sc-if value="{{g.plain}}" hint-placeholder-val="{{ true }}"><span class="{{g.c}}">{{g.t}}</span></sc-if></sc-for></span></sc-if><sc-if value="{{l.l.card}}" hint-placeholder-val="{{ false }}"><section class="pp at up" role="dialog" aria-label="IssuerOrNull, property" style="right: 8px; width: 480px"><div class="ph hc"><span class="kd" aria-hidden="true">p</span><span class="cn"><span class="sp">IssuerOrNull</span></span><span class="clip n" title="CertificatesOptions">CertificatesOptions</span></div><pre class="cs sig" style="padding-top: 0"><span class="sk">public string</span>? <span class="sp">IssuerOrNull</span> { <span class="sk">get</span>; }</pre><div class="hr"></div><p class="cs doc">The issuer without spaces, or nothing when the key is empty.</p><dl class="cs kvp"><dt>Declared</dt><dd><button class="lk" onClick="{{toDecl}}">CertificatesOptions.cs:14</button>, new here</dd><dt>Usages</dt><dd><button class="lk">3 in 2 files</button></dd><dt>Live</dt><dd><span class="mono ss">"orders-ca-01"</span> in nonprod, by hand at 11:02</dd></dl><div style="height: 6px"></div><div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask the Lead about IssuerOrNull" placeholder="Ask the Lead"><kbd class="pk">⌥⌘I</kbd></label><span class="e"><button class="ib" aria-label="Jump to Source" title="Jump to Source (F4)" onClick="{{toDecl}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"></path></svg></button><button class="ib" aria-label="Pin" title="Pin (F1)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2 14 6.5l-2 .7-2.5 2.5.3 3-1.3 1.3L2 7.5l1.3-1.3 3 .3 2.5-2.5ZM5.5 10.5 2 14"></path></svg></button></span></div></section></sc-if></div><div class="dl" data-d="{{l.r.d}}"><i>{{l.r.n}}</i><sc-if value="{{l.r.has}}" hint-placeholder-val="{{ true }}"><button class="pl1" aria-label="{{l.r.tip}}" title="{{l.r.tip}}" onClick="{{l.r.say}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><span class="tx"><sc-for list="{{l.r.segs}}" as="g" hint-placeholder-count="4"><sc-if value="{{g.word}}" hint-placeholder-val="{{ false }}"><button class="tk" title="Quick Documentation (F1)" aria-expanded="{{hovOn}}" onClick="{{look}}">{{g.t}}</button></sc-if><sc-if value="{{g.plain}}" hint-placeholder-val="{{ true }}"><span class="{{g.c}}">{{g.t}}</span></sc-if></sc-for></span></sc-if><sc-if value="{{l.r.card}}" hint-placeholder-val="{{ false }}"><section class="pp at up" role="dialog" aria-label="IssuerOrNull, property" style="right: 8px; width: 480px"><div class="ph hc"><span class="kd" aria-hidden="true">p</span><span class="cn"><span class="sp">IssuerOrNull</span></span><span class="clip n" title="CertificatesOptions">CertificatesOptions</span></div><pre class="cs sig" style="padding-top: 0"><span class="sk">public string</span>? <span class="sp">IssuerOrNull</span> { <span class="sk">get</span>; }</pre><div class="hr"></div><p class="cs doc">The issuer without spaces, or nothing when the key is empty.</p><dl class="cs kvp"><dt>Declared</dt><dd><button class="lk" onClick="{{toDecl}}">CertificatesOptions.cs:14</button>, new here</dd><dt>Usages</dt><dd><button class="lk">3 in 2 files</button></dd><dt>Live</dt><dd><span class="mono ss">"orders-ca-01"</span> in nonprod, by hand at 11:02</dd></dl><div style="height: 6px"></div><div class="pt"><label class="ask"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h11v7.5H8L5 13.5V11H2.5Z"></path></svg><input type="text" aria-label="Ask the Lead about IssuerOrNull" placeholder="Ask the Lead"><kbd class="pk">⌥⌘I</kbd></label><span class="e"><button class="ib" aria-label="Jump to Source" title="Jump to Source (F4)" onClick="{{toDecl}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"></path></svg></button><button class="ib" aria-label="Pin" title="Pin (F1)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2 14 6.5l-2 .7-2.5 2.5.3 3-1.3 1.3L2 7.5l1.3-1.3 3 .3 2.5-2.5ZM5.5 10.5 2 14"></path></svg></button></span></div></section></sc-if></div></div></sc-if><sc-if value="{{l.box}}" hint-placeholder-val="{{ false }}"><div class="cc" role="group" aria-label="Your comment" data-thread="1"><div class="wrb"><textarea rows="1" aria-label="Comment" placeholder="{{box.ph}}" value="{{box.v}}" onInput="{{box.typ}}" onKeyDown="{{box.keys}}"></textarea><div class="wtl"><sc-for list="{{box.pills}}" as="o" hint-placeholder-count="3"><button class="pil" aria-pressed="{{o.on}}" aria-disabled="{{o.off}}" title="{{o.tip}}" onClick="{{o.go}}">{{o.t}}</button></sc-for><span class="hn clip" title="{{box.hint}}">{{box.hint}}</span><sc-if value="{{box.now}}" hint-placeholder-val="{{ true }}"><button class="btn sm" style="height: 22px" title="The Lead answers here, without a new round (⌘↩)" onClick="{{box.ask}}">Ask Now</button></sc-if><sc-if value="{{box.has}}" hint-placeholder-val="{{ false }}"><button class="ib" aria-label="Delete Comment" title="Delete Comment" onClick="{{box.drop}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9"></path></svg></button></sc-if><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Add Comment" title="Add Comment (↩)" aria-disabled="{{box.off}}" onClick="{{box.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div></sc-if><sc-if value="{{l.th.has}}" hint-placeholder-val="{{ false }}"><div class="thw" data-thread="1"><sc-if value="{{l.th.open}}" hint-placeholder-val="{{ false }}"><div class="th" role="group" aria-label="{{l.th.name}}" data-on="{{l.th.on}}"><div class="thh"><button class="tmn" aria-expanded="true" aria-label="Minimize" title="Minimize (Esc)" onClick="{{l.th.hide}}" onKeyDown="{{l.th.esc}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg><span class="clip">{{l.th.when}}</span></button><sc-if value="{{l.th.host}}" hint-placeholder-val="{{ false }}"><span class="tag" title="Status on the pull request">{{l.th.host}}</span></sc-if><button class="ib" aria-label="More" title="More" aria-haspopup="menu" aria-expanded="{{l.th.menuOn}}" onClick="{{l.th.more}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div><div class="tc"><sc-for list="{{l.th.msgs}}" as="m" hint-placeholder-count="2"><article class="ms" aria-label="{{m.label}}"><span class="face" data-r="{{m.r}}" aria-hidden="true">{{m.ini}}</span><div class="mb"><header class="mh"><strong>{{m.who}}</strong><sc-if value="{{m.at}}" hint-placeholder-val="{{ true }}"><time>{{m.at}}</time></sc-if><sc-if value="{{m.to}}" hint-placeholder-val="{{ false }}"><span class="mto clip">{{m.to}}</span></sc-if></header><sc-if value="{{m.about}}" hint-placeholder-val="{{ false }}"><p class="ma"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 2.5 7.5l4 4M2.5 7.5H9c2.5 0 4.5 2 4.5 4.5v1"></path></svg><span class="clip" title="{{m.about}}">{{m.about}}</span></p></sc-if><sc-if value="{{m.t}}" hint-placeholder-val="{{ true }}"><p class="mx"><sc-for list="{{m.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></p></sc-if><sc-if value="{{m.code}}" hint-placeholder-val="{{ false }}"><pre class="cdb"><sc-for list="{{m.cs}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></pre></sc-if><sc-if value="{{m.has}}" hint-placeholder-val="{{ false }}"><div class="mc"><sc-for list="{{m.chips}}" as="h" hint-placeholder-count="2"><button class="chp" data-on="{{h.on}}" title="{{h.tip}}" onClick="{{h.go}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{h.i}}"></path></svg><span class="clip">{{h.t}}</span><sc-if value="{{h.pm}}" hint-placeholder-val="{{ false }}"><span class="pm"><b>+{{h.a}}</b><i>−{{h.d}}</i></span></sc-if></button></sc-for></div></sc-if><sc-if value="{{m.work}}" hint-placeholder-val="{{ false }}"><p class="mw" role="status"><span>{{m.work}}</span><span class="dts" aria-hidden="true"><i></i><i></i><i></i></span></p></sc-if></div></article></sc-for><sc-if value="{{l.th.fix}}" hint-placeholder-val="{{ false }}"><button class="btn sm" title="Goes with Ask for Changes" onClick="{{fix}}">Let the Lead Fix It</button></sc-if></div><div class="rp"><div class="wrb"><textarea rows="1" aria-label="Reply" placeholder="{{l.th.wr.ph}}" value="{{l.th.wr.v}}" onInput="{{l.th.wr.typ}}" onKeyDown="{{l.th.wr.keys}}"></textarea><div class="wtl"><span class="hn clip" title="{{l.th.wr.hint}}">{{l.th.wr.hint}}</span><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Send" title="Send (↩)" aria-disabled="{{l.th.wr.off}}" onClick="{{l.th.wr.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div><sc-if value="{{l.th.menuOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="menu" aria-label="Comment" style="right: 6px; top: 28px; width: 288px"><div class="pb" data-list="1">
<sc-for list="{{thmRows}}" as="r" hint-placeholder-count="6">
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
</div></div></sc-if></div></sc-if><sc-if value="{{l.th.min}}" hint-placeholder-val="{{ true }}"><button class="tm" data-min="1" data-un="{{l.th.un}}" data-on="{{l.th.on}}" aria-expanded="false" aria-label="{{l.th.said}}" title="Open (↩), or just type" onClick="{{l.th.show}}" onKeyDown="{{l.th.hot}}"><sc-if value="{{l.th.busy}}" hint-placeholder-val="{{ false }}"><span class="busy" role="status" aria-label="Under way"></span></sc-if><sc-if value="{{l.th.still}}" hint-placeholder-val="{{ true }}"><span class="face s16" data-r="{{l.th.r}}" aria-hidden="true">{{l.th.ini}}</span></sc-if><span class="clip"><sc-for list="{{l.th.last}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></span><sc-if value="{{l.th.host}}" hint-placeholder-val="{{ false }}"><span class="tag">{{l.th.host}}</span></sc-if><span class="n">{{l.th.n}}</span><sc-if value="{{l.th.unread}}" hint-placeholder-val="{{ false }}"><span class="un" aria-hidden="true"></span></sc-if></button></sc-if></div></sc-if>
</sc-for></sc-if></div></section>
```

### Parts of a line

**A thread is open or minimized, and nothing else. There is no Resolve and no Reopen.** Minimized it is the line of `PopReading`.
Open it is the task window's: the card of 640, with messages and the box of section 6. That differs from `PopReading` on purpose: names stand over the words, not before them,
the coloured bar at the left is a face, and the reply is the whole box. In this window the task window's form is right.

| | |
| --- | --- |
| Minimized | One line of 24: who spoke last, the first words, the count, a dot when unread. A click, ↩ or a letter opens it with the caret in the reply |
| Open | Head of 26, messages, the box. A click on the head or Esc minimizes it; what was typed stays and shows as "Not sent: …" |
| Not sent yet | Always minimized; opening it is the box again, with its words. Emptied, it is gone |
| A finding | The same thread, from the Reviewer, with Let the Lead Fix It |
| On a code host | Its status (Active, Resolved, Won't Fix) as a small tag; changed in the thread's menu. It changes nothing else |

These two are in the diff already; here to draw one alone. They read `l`, the line. The box:

```html
<div class="cc" role="group" aria-label="Your comment" data-thread="1"><div class="wrb"><textarea rows="1" aria-label="Comment" placeholder="{{box.ph}}" value="{{box.v}}" onInput="{{box.typ}}" onKeyDown="{{box.keys}}"></textarea><div class="wtl"><sc-for list="{{box.pills}}" as="o" hint-placeholder-count="3"><button class="pil" aria-pressed="{{o.on}}" aria-disabled="{{o.off}}" title="{{o.tip}}" onClick="{{o.go}}">{{o.t}}</button></sc-for><span class="hn clip" title="{{box.hint}}">{{box.hint}}</span><sc-if value="{{box.now}}" hint-placeholder-val="{{ true }}"><button class="btn sm" style="height: 22px" title="The Lead answers here, without a new round (⌘↩)" onClick="{{box.ask}}">Ask Now</button></sc-if><sc-if value="{{box.has}}" hint-placeholder-val="{{ false }}"><button class="ib" aria-label="Delete Comment" title="Delete Comment" onClick="{{box.drop}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.5 9h6l.5-9"></path></svg></button></sc-if><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Add Comment" title="Add Comment (↩)" aria-disabled="{{box.off}}" onClick="{{box.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div>
```

A thread, both states and its menu:

```html
<sc-if value="{{l.th.has}}" hint-placeholder-val="{{ false }}"><div class="thw" data-thread="1"><sc-if value="{{l.th.open}}" hint-placeholder-val="{{ false }}"><div class="th" role="group" aria-label="{{l.th.name}}" data-on="{{l.th.on}}"><div class="thh"><button class="tmn" aria-expanded="true" aria-label="Minimize" title="Minimize (Esc)" onClick="{{l.th.hide}}" onKeyDown="{{l.th.esc}}"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg><span class="clip">{{l.th.when}}</span></button><sc-if value="{{l.th.host}}" hint-placeholder-val="{{ false }}"><span class="tag" title="Status on the pull request">{{l.th.host}}</span></sc-if><button class="ib" aria-label="More" title="More" aria-haspopup="menu" aria-expanded="{{l.th.menuOn}}" onClick="{{l.th.more}}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5v.01M8 8v.01M8 12.5v.01"></path></svg></button></div><div class="tc"><sc-for list="{{l.th.msgs}}" as="m" hint-placeholder-count="2"><article class="ms" aria-label="{{m.label}}"><span class="face" data-r="{{m.r}}" aria-hidden="true">{{m.ini}}</span><div class="mb"><header class="mh"><strong>{{m.who}}</strong><sc-if value="{{m.at}}" hint-placeholder-val="{{ true }}"><time>{{m.at}}</time></sc-if><sc-if value="{{m.to}}" hint-placeholder-val="{{ false }}"><span class="mto clip">{{m.to}}</span></sc-if></header><sc-if value="{{m.about}}" hint-placeholder-val="{{ false }}"><p class="ma"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5 2.5 7.5l4 4M2.5 7.5H9c2.5 0 4.5 2 4.5 4.5v1"></path></svg><span class="clip" title="{{m.about}}">{{m.about}}</span></p></sc-if><sc-if value="{{m.t}}" hint-placeholder-val="{{ true }}"><p class="mx"><sc-for list="{{m.ps}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></p></sc-if><sc-if value="{{m.code}}" hint-placeholder-val="{{ false }}"><pre class="cdb"><sc-for list="{{m.cs}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></pre></sc-if><sc-if value="{{m.has}}" hint-placeholder-val="{{ false }}"><div class="mc"><sc-for list="{{m.chips}}" as="h" hint-placeholder-count="2"><button class="chp" data-on="{{h.on}}" title="{{h.tip}}" onClick="{{h.go}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{{h.i}}"></path></svg><span class="clip">{{h.t}}</span><sc-if value="{{h.pm}}" hint-placeholder-val="{{ false }}"><span class="pm"><b>+{{h.a}}</b><i>−{{h.d}}</i></span></sc-if></button></sc-for></div></sc-if><sc-if value="{{m.work}}" hint-placeholder-val="{{ false }}"><p class="mw" role="status"><span>{{m.work}}</span><span class="dts" aria-hidden="true"><i></i><i></i><i></i></span></p></sc-if></div></article></sc-for><sc-if value="{{l.th.fix}}" hint-placeholder-val="{{ false }}"><button class="btn sm" title="Goes with Ask for Changes" onClick="{{fix}}">Let the Lead Fix It</button></sc-if></div><div class="rp"><div class="wrb"><textarea rows="1" aria-label="Reply" placeholder="{{l.th.wr.ph}}" value="{{l.th.wr.v}}" onInput="{{l.th.wr.typ}}" onKeyDown="{{l.th.wr.keys}}"></textarea><div class="wtl"><span class="hn clip" title="{{l.th.wr.hint}}">{{l.th.wr.hint}}</span><button class="ib" aria-label="Add Files" title="Add Files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M3 8h10"></path></svg></button><button class="ib" aria-label="Improve With Claude" title="Improve With Claude"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5 7.4 5.1 10 6 7.4 6.9 6.5 9.5 5.6 6.9 3 6 5.6 5.1ZM11.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z"></path></svg></button><button class="snd" aria-label="Send" title="Send (↩)" aria-disabled="{{l.th.wr.off}}" onClick="{{l.th.wr.send}}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5V2.75M4 6.75l4-4 4 4"></path></svg></button></div></div></div><sc-if value="{{l.th.menuOpen}}" hint-placeholder-val="{{ false }}"><div class="pp at" role="menu" aria-label="Comment" style="right: 6px; top: 28px; width: 288px"><div class="pb" data-list="1">
<sc-for list="{{thmRows}}" as="r" hint-placeholder-count="6">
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
</div></div></sc-if></div></sc-if><sc-if value="{{l.th.min}}" hint-placeholder-val="{{ true }}"><button class="tm" data-min="1" data-un="{{l.th.un}}" data-on="{{l.th.on}}" aria-expanded="false" aria-label="{{l.th.said}}" title="Open (↩), or just type" onClick="{{l.th.show}}" onKeyDown="{{l.th.hot}}"><sc-if value="{{l.th.busy}}" hint-placeholder-val="{{ false }}"><span class="busy" role="status" aria-label="Under way"></span></sc-if><sc-if value="{{l.th.still}}" hint-placeholder-val="{{ true }}"><span class="face s16" data-r="{{l.th.r}}" aria-hidden="true">{{l.th.ini}}</span></sc-if><span class="clip"><sc-for list="{{l.th.last}}" as="q" hint-placeholder-count="2"><span class="{{q.c}}">{{q.t}}</span></sc-for></span><sc-if value="{{l.th.host}}" hint-placeholder-val="{{ false }}"><span class="tag">{{l.th.host}}</span></sc-if><span class="n">{{l.th.n}}</span><sc-if value="{{l.th.unread}}" hint-placeholder-val="{{ false }}"><span class="un" aria-hidden="true"></span></sc-if></button></sc-if></div></sc-if>
```

### Code in words

`this.words(text)` gives pieces: a part between backticks is coloured, `` `=name` `` is only mono. The Lead's sentence is `...this.lead(text)`; a message's `t` takes the same marks, `code` is a block.
Code in a confirm or a log: `this.code(text, 'sh')` of POPKIT 4b, or the classes by hand.

A teammate's face is `<span class="face" data-r="mate" aria-hidden="true">NB</span>`; any other takes `data-r` alone and draws its own icon. `s16` and `s14` are the small ones.

## 9. Proof

The product's attachment, 40 high, two across. A click opens it large. Its picture place holds the picture itself where there is one.

```html
<div class="atts"><button class="att" title="Request, try B"><span class="tn"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8h11M10 4.5 13.5 8 10 11.5"></path></svg></span><span><span class="clip">GET /certificates</span><small>200, 210 ms</small></span></button>
<button class="att" title="Screenshots, before and after, try B"><span class="tn"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3h11v10h-11ZM2.5 11l3-3 2.5 2.5L10.5 8l3 3"></path></svg></span><span><span class="clip">The list says so</span><small>Before and after</small></span></button>
<button class="att" title="Log, try B"><span class="tn"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h6"></path></svg></span><span><span class="clip">An empty key stops it</span><small>Stopped, as it should</small></span></button>
<button class="att" title="Test run, try B: 64 passed, 4 new, 1 removed"><span class="tn"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h4M6.75 2v4.25L3.5 12.25C3 13.25 3.5 14 4.5 14h7c1 0 1.5-.75 1-1.75L9.25 6.25V2"></path></svg></span><span><span class="clip">Certificate tests</span><small>64 passed, 4 new</small></span></button>
<button class="att" title="Recording, 0:42, try B"><span class="tn"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5v9L12.5 8Z"></path></svg></span><span><span class="clip">The list, start to end</span><small>0:42</small></span></button>
<button class="att" title="Measurement, 500 requests, try B"><span class="tn"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 13.5h11M4.5 11V7.5M8 11V3.5M11.5 11V6"></path></svg></span><span><span class="clip">No slower, p95</span><small>238 ms, was 241</small></span></button></div>
```

A list of checks, rows of 30:

```html
<ul class="ckl"><li><button class="ck" title="Show what each agent did"><span class="mk" data-s="ok" role="img" aria-label="Passed" title="Passed"></span><span class="clip">The list answers with the Issuer empty</span><span class="face s16" data-r="tester" aria-hidden="true"></span><time>11:39</time></button></li></ul>
```

Proof that is missing, a row of such a list:

```html
<li><div class="ck"><span class="mk" data-s="none" role="img" aria-label="Missing" title="Missing"></span><span class="clip" title="No picture in the dark theme">No picture in the dark theme</span><sc-if value="{{noPic}}" hint-placeholder-val="{{ true }}"><button class="btn sm" onClick="{{getPic}}">Ask the Lead for It</button></sc-if><sc-if value="{{picAsked}}" hint-placeholder-val="{{ false }}"><span class="s">The Lead has it made</span></sc-if></div></li>
```

## 10. Checklist

1. `check.mjs --strict` clean in dark, in the default state and with every flag of 3 your board uses.
2. The stage, the decision and the way to the code show without scrolling. One filled button, or none.
3. The line beside the button says what the press does, in his terms: what is pushed, where to, who hears of it.
4. Every message goes to the Lead, to the pull request or to himself, and says which before it is sent.
5. Risk first, trivial folded, counts agree: list, header, overview, facts of `DESIGN.md` 12.
6. A file row has: unread mark, letter, name, risk, counts, viewed. Its right-click menu follows `../popups/STANDARD.md` 3.1.
7. Line numbers run on through folds; comments stand under their line; a card covers no line it talks about. No Resolve, no Reopen.
8. Code uses `.cdb`, `.lns` or `.sbs`, with no rule of your own. Keys shown are those of `DESIGN.md` 9. Icon buttons have the same `aria-label` and `title`. Code is coloured wherever it shows.
9. Widths: 6 + list + 6 + diff + 6 = the window. Heights: 40 + 36 + body + 90 (140 with the Lead's words; 130 and 180 under 960) + 32.
10. Every event is an `.ev`, every piece of talk an `.ms`, every box a `.wrb`. Any part of yours that is not in the table at the top has its reason in your report.
11. News is a card in the status bar; nothing leaves the bar. No "before", no "today", no Builder addressed, no secret, sample names only.
