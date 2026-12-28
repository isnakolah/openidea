# Agents, followed: the kit

Revision 3: Follow is a switch in the status bar (part 7), and the sources of an answer are named only on his click (part 9). A role's face is `.fwf`; the step line says "Step 8 of 9".

Paste these blocks; do not retype them. They are the markup of `FollowParts`, which is the picture of this file. The design is `DESIGN.md`; the page around the parts comes from `../KIT.md` (Azure pages, IDE frame), `../popups/POPKIT.md` (floats, coloured code) and `../popups/NEWSBAR.md`.
Paths: `AF/` = `src/features/agents/follow/`, `FF/` = `src/features/factory/follow/`, `AZ/` = `src/features/factory/azure/`.

## 1. The parts: the product's or new

| Part | Is | Where, or why nothing existing fits |
| --- | --- | --- |
| Role face | the product's | `src/ui/RoleFace.tsx` |
| Quiet mark | new | file decorations (`contributions/fileDecorations.ts`) mark an edit on a path; nothing marks a read, or a thing that is not a file. It is the product's face, smaller |
| Lit lines | the product's | `AF/editor.ts`, `agentRead` (14% wash, 3 px edge) and `agentFlag`; the colour becomes the role's |
| Lit row, cell, span, request, output, element | new | nothing outside the editor can be lit. Same wash, edge and flag |
| Offer | the product's | `src/workbench/StatusNews.tsx`, drawn as in `NEWSBAR.md` |
| The switch | new | Follow's icon, key and action are the product's (`FollowButton.tsx`), and so is its list of who (`FF/Who.tsx`). New is one place for it: a status item on the left |
| Step line | the product's | `AF/StepLine.tsx`; the Lead's face takes the place of the agent's disc |
| Follow line, Take a Look | the product's | `FF/FollowLine.tsx` |
| Frame | the product's | `src/workbench/toolwindows/ToolWindows.module.css`, `data-stage` |
| Trail rows, ticks | the product's | `FF/Rail.tsx`, `FF/Foot.tsx` |
| Page as it was | the product's | the Azure pages' time control (`KIT.md` 3) |
| Name the Sources; source, "no source" | new | an answer is plain text today, and stays so until he asks |
| By place, a call as the agent got it (`FollowCost`) | new | one part more in the product's Usage view, `src/features/factory/task/UsagePage.tsx` |
| Gap | new | nothing knows what was not read |
| Change that asks | the product's | `AZ/parts/Confirm.tsx`: its rows, words and buttons. New: it opens under the row, says who asks and how long it stands |
| The same question in the dock | the product's | `src/features/agents/requests/PermissionRequest.tsx` |
| Stopped command | the product's | "Not run" in `src/features/http-client/api/ui/AgentEditor.tsx`; now for every place |
| Record rows | new | `src/features/factory/task/Activity.tsx` has talk and decisions, no calls |
| Message box | the product's | Follow's own; it writes to the Lead |
| How a read was answered | new | reads are neither shared nor limited today |
| The follow icon on a worker's tab, row or card (`FollowBrowser`, `FollowTerminal`) | the product's | Follow's icon. It picks that worker and switches the mode on |
| Queue of changes over the message box (`FollowAskMany`, `FollowBusy`) | the product's | `src/features/agents/requests/RequestDock.tsx`: one shown, the waiting ones listed over it |
| Who works (`FollowBusy`) | the product's | `FF/Who.tsx`: the workers by face, here opened from the count in the status bar. New: reads a minute in each row, because the budget is |
| The followed place at the side (`FollowSplitIdea`) | the product's | a split of the editor area with `FF/FollowPane.tsx` in it. An exploration |
| Reading bar in the step line | the product's | `AF/StepLine.tsx`, `AF/pacer.ts`. In parts when one read lights several things on one page (`FollowApp`) |
| Strip of what was not read (`FollowLogs`) | new | "50 of 2,140" does not show which 50. Only for lines in the order of time |
| Band of all steps (`FollowTrail`) | new | `FF/Foot.tsx` draws 40 ticks; a trail of 400 needs the whole at a glance. Only above 40 steps; it stands beside the ticks, not in their place |
| Film of a walk (`FollowWebIdea`), two readings side by side (`FollowGapIdea`), a question pinned to a row (`FollowDataIdea`), a watch (`FollowWatchIdea`), the shaded map (`FollowMapIdea`) | new | explorations; not parts of the kit until he picks them |

## 2. Style

Order in `<style>`: KIT 1a, KIT 1b, the KIT 1c groups you use, this block, then your own. On a page of its own the news card also needs `NEWSBAR.md`'s style **without** its `.stb` lines; the bar is KIT's `.stat`.
This block replaces KIT 1b's wrapping `.code`: **code never wraps**. It also holds POPKIT 4b's colour tokens; do not paste those again.

```css
.ide{--syn-annotation:#b3ae60;--syn-type:#bcbec4;--syn-punct:#bcbec4;--syn-shell-command:#c57633;--fg-on-agent:#191a1c;--agent-claude:#d97757;--scrollbar-thumb:#ffffff33;--r:var(--role-lead)}
.ide[data-theme="light"]{--syn-annotation:#9e880d;--syn-type:#000000;--syn-punct:#080808;--syn-shell-command:#0073bf;--fg-on-agent:#ffffff;--agent-claude:#c15f3c;--scrollbar-thumb:#00000033}
.sy{color:var(--syn-type)}.sa{color:var(--syn-annotation)}.sx{color:var(--syn-shell-command)}
[data-r="lead"]{--r:var(--role-lead)}[data-r="builder"]{--r:var(--role-builder)}[data-r="tester"]{--r:var(--role-tester)}[data-r="reviewer"]{--r:var(--role-reviewer)}[data-r="committer"]{--r:color-mix(in srgb,var(--danger) 55%,var(--warning))}[data-r="you"]{--r:var(--accent)}
.fwf{--z:18px;flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--z);height:var(--z);border:1px solid color-mix(in srgb,var(--r) 40%,transparent);border-radius:4px;background:color-mix(in srgb,var(--r) 16%,var(--bg-island));color:color-mix(in srgb,var(--r) 76%,var(--fg-strong))}
.fwf>svg{width:calc(var(--z) - 5px);height:calc(var(--z) - 5px)}
.fwf.lg{--z:24px}
.qm{flex:none;display:inline-flex;align-items:center;font-size:11px;color:var(--fg-secondary);font-variant-numeric:tabular-nums}
.qm>.fwf{--z:14px;border-radius:3px}
.qm>.fwf+.fwf{margin-left:-3px}
.qm>.n{margin-left:3px}
.lit{position:relative;background:color-mix(in srgb,var(--r) 14%,transparent);box-shadow:inset 3px 0 0 var(--r)}
.lit.box{border-radius:4px;box-shadow:inset 0 0 0 1px var(--r)}
.flg{position:absolute;z-index:3;right:0;bottom:100%;padding:0 4px;border-radius:4px 4px 0 4px;background:var(--r);color:var(--fg-on-agent);font:600 11px/1.3 Inter,system-ui,sans-serif;white-space:nowrap;pointer-events:none}
.tr>.flg{overflow:visible}
.held{position:relative}
.held::after{content:"";position:absolute;inset:0;z-index:5;border:2px solid var(--r);border-radius:10px;pointer-events:none}
.sln{position:relative;flex:none;display:flex;align-items:center;gap:4px;height:32px;padding:0 12px 0 8px;border-radius:10px;background:var(--bg-island);font-size:13px;white-space:nowrap}
.sln>.rd{position:absolute;top:0;left:10px;height:2px;border-radius:1px;background:var(--r)}
.sln>.who{flex:none;display:flex;align-items:center;width:72px}
.sln .you{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-left:-5px;border-radius:50%;background:color-mix(in srgb,var(--accent) 14%,var(--bg-island));color:var(--accent)}
.sln .cnt{min-width:92px;height:24px;padding:0 6px;border-radius:4px;color:var(--fg-muted);font-variant-numeric:tabular-nums;text-align:center}
.sln>.cap{flex:1;display:flex;gap:8px;min-width:0}
.sln>.cap>b{flex:0 1 auto;font-weight:600;color:var(--fg-strong)}
.sln>.cap>span{flex:0 1000 auto;color:var(--fg-secondary)}
.sln .prog{font-size:12px;color:var(--fg-muted)}
.sln .btn{height:24px;font-size:12px}
.sln .go1{min-width:116px}
.tln{flex:none;display:flex;align-items:center;gap:8px;height:32px;padding:0 4px 0 12px;border-radius:10px;background:var(--bg-island);font-size:13px;white-space:nowrap}
.tln .op{display:flex;align-items:center;gap:6px;height:24px;padding:0 6px;border-radius:4px;color:var(--fg)}
.tln .op>i{font-style:normal;color:var(--fg-muted)}
.rl{position:relative;display:flex;align-items:center;gap:8px;width:100%;height:26px;padding:0 8px;border-radius:4px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
:where(.ide) a.rl{color:var(--fg-secondary)}
.rl:hover{background:var(--bg-hover);text-decoration:none}
.rl[aria-current="step"]{background:var(--bg-selected);color:var(--fg-strong)}
.rl .clip{flex:1}
.rl time{flex:none;font-size:11px;color:var(--fg-muted);font-variant-numeric:tabular-nums}
.rl[aria-current="step"] time{color:var(--fg-strong)}
.rl .nw{flex:none;width:6px;height:6px;border-radius:50%;background:var(--link)}
.rl .no{flex:none;font-size:11px;color:var(--fg-muted)}
.rmh{display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;font-size:12px;font-weight:600;color:var(--fg-strong)}
.fot{flex:none;display:flex;align-items:center;gap:8px;height:36px;padding:0 8px;border-radius:10px;background:var(--bg-island);font-size:12px;color:var(--fg-muted);white-space:nowrap}
.tks{display:flex;align-items:center;min-width:0;overflow:hidden}
.tk{flex:none;display:flex;align-items:center;justify-content:center;width:12px;height:24px}
.tk::after{content:"";width:10px;height:6px;border-radius:2px;background:var(--border-strong)}
.tk[data-s="ahead"]::after{background:var(--link)}.tk[data-s="stop"]::after{background:var(--warning)}.tk[data-s="fail"]::after{background:var(--danger)}
.tk[aria-current="step"]::after{height:12px;background:var(--accent)}
.stood{display:flex;align-items:center;gap:6px}
.stood::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--success)}
.cit{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;margin:0 1px;padding:0 4px;border-radius:4px;background:var(--bg-pressed);color:var(--link);font-size:11px;line-height:1;vertical-align:1px;font-variant-numeric:tabular-nums}
:where(.ide) a.cit{color:var(--link)}
.cit:hover,.cit[aria-pressed="true"]{background:var(--bg-selected);color:var(--fg-strong);text-decoration:none}
.nos{display:inline-flex;align-items:center;gap:4px;height:16px;padding:0 4px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);color:var(--fg-secondary);font-size:11px;vertical-align:1px;white-space:nowrap}
.read{margin:0;font-size:13px;line-height:20px;color:var(--fg)}
.gap{display:flex;align-items:center;gap:8px;height:26px;padding:0 4px 0 8px;border-radius:4px;font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.gap:hover{background:var(--bg-hover)}
.gap .clip{flex:1}
.chg{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:6px;background:var(--bg-elev);box-shadow:inset 0 0 0 1px var(--border-strong);font-size:12px}
.chg>header,.chg>footer{display:flex;align-items:center;gap:8px;min-height:24px;white-space:nowrap}
.chg>header b{font-size:13px;font-weight:600;color:var(--fg-strong)}
.chg .code{padding:6px 10px;background:var(--bg-island);box-shadow:inset 0 0 0 1px var(--border-content)}
.chg .kv{grid-template-columns:48px minmax(0,1fr)}
.chg .btn{height:24px;padding:0 12px;font-size:12px}
.stp{display:flex;align-items:center;gap:8px;min-height:28px;padding:0 8px;border-radius:6px;background:var(--bg-elev);font-size:12px;color:var(--fg-secondary);white-space:nowrap}
.stp>svg{color:var(--warning)}
.stp .cl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:var(--mono)}
.cl{font-family:var(--mono);font-size:12px;color:var(--fg-editor);white-space:pre}
.asr{display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 6px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--border-strong);font-size:11px;color:var(--fg-secondary);white-space:nowrap}
.sayb{flex:none;display:flex;align-items:center;gap:8px;height:40px;padding:0 8px;background:var(--bg-elev);font-size:12px;color:var(--fg-muted)}
.sayb .field{flex:1;min-width:0}
.plt{position:relative;height:56px;border-radius:4px;background:var(--bg-elev)}
.plt>svg{position:absolute;inset:0;width:100%;height:100%}
.plt>.span{position:absolute;top:0;bottom:0}
.trl{flex:none;width:320px;display:flex;flex-direction:column;border-radius:10px;background:var(--bg-island)}
.trl>header{flex:none;display:flex;align-items:center;gap:6px;height:40px;padding:0 8px 0 12px;border-bottom:1px solid var(--border-content)}
.trl>.read{padding:10px 12px 6px}
.trl>.lst{padding:0 4px}
.trl>.sayb{margin-top:auto;border-radius:0 0 10px 10px}
.cel{display:flex;align-items:center;gap:6px}
.tr>.cel{overflow:visible}
.cel.num{justify-content:flex-end}
.code,.cbk{white-space:pre;overflow-wrap:normal;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:var(--scrollbar-thumb) transparent}
.cbk{border-radius:6px;background:var(--bg-elev);font-family:var(--mono);font-size:12px;color:var(--fg-editor)}
.cbk>.cin{position:relative;width:max-content;min-width:100%;padding:6px 0}
.cdl{display:flex;align-items:center;height:20px}
.cdl>.no{flex:none;width:32px;padding-right:10px;text-align:right;color:var(--fg-muted)}
.cdl>.tx{flex:none;padding:0 10px}
.cdl>.no+.tx{padding-left:0}
.cdl>.qm{position:sticky;right:6px;margin-left:auto}
.cdl>.flg{position:sticky;right:0;bottom:auto;margin-left:auto;border-radius:4px 0 0 4px}
.stat{padding:0 8px}
.stat>.path{flex:0 1 auto;min-width:0;padding:0 8px}
.stat>.end{flex:none;margin-left:auto;display:flex;align-items:center;gap:2px}
.stat .bi{display:flex;align-items:center;height:24px;padding:0 6px}
```

`data-r="lead"` (`builder`, `tester`, `reviewer`, `committer`, `you`) sets the colour for the element and all in it.

## 3. Script

`code(text, lang)` from POPKIT 4b gives the coloured pieces. In `renderVals`: `const c = { res: this.code('az appconfig …', 'sh') };` and return `c`. On the board, on one line:

```html
<pre class="code"><sc-for list="{{c.res}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></pre>
```

When what the agent looked at lies out of view to the right, mark it `data-see=""` and paste this beside `code`. The block opens scrolled only as far as the lit part needs, so the start of the line, the command, stays in view while there is room.

```js
  // A block of code whose lit part is out of view to the right opens scrolled to it. Mark the part with data-see.
  componentDidMount() { this.see(); }
  componentDidUpdate() { this.see(); }
  see() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    for (const el of document.querySelectorAll('[data-see]')) {
      const box = el.closest('.cbk, .code'), to = box ? Math.max(0, Math.min(el.offsetLeft - 12, el.offsetLeft + el.offsetWidth + 56 - box.clientWidth)) : 0;
      if (box && box.dataset.seen !== String(to) && el.offsetLeft + el.offsetWidth > box.clientWidth) { box.scrollLeft = to; box.dataset.seen = String(to); }
    }
  }
```

If your board already has a `componentDidMount` (KIT 2 has), call `this.see()` in it instead of a second one.

## 4. The quiet mark

Faces, one per role. In a mark they shrink to 14 by themselves; put them in `<span class="qm">`.

```html
<span class="fwf" data-r="lead" role="img" aria-label="Lead" title="Lead"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span>
<span class="fwf" data-r="builder" role="img" aria-label="Builder" title="Builder"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span>
<span class="fwf" data-r="tester" role="img" aria-label="Tester" title="Tester"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2H10M6.75 2V6.25L3.5 12.25C3 13.25 3.5 14 4.5 14H11.5C12.5 14 13 13.25 12.5 12.25L9.25 6.25V2"></path><path d="M5.25 10.25H10.75L12 12.75C12.2 13.2 12 13.5 11.5 13.5H4.5C4 13.5 3.8 13.2 4 12.75Z" fill="currentColor" stroke="none"></path></svg></span>
<span class="fwf" data-r="reviewer" role="img" aria-label="Reviewer" title="Reviewer"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.75 8C3.25 5.25 5.4 4 8 4C10.6 4 12.75 5.25 14.25 8C12.75 10.75 10.6 12 8 12C5.4 12 3.25 10.75 1.75 8Z"></path><circle cx="8" cy="8" r="1.75"></circle></svg></span>
<span class="fwf" data-r="committer" role="img" aria-label="Committer" title="Committer"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8H4.5M11.5 8H14.5"></path><circle cx="8" cy="8" r="3"></circle></svg></span>
```

A tab; a row; a chart; several agents:

```html
<div style="display: flex; gap: 2px"><button class="tab">Alerts</button><button class="tab" aria-current="page">Logs <span class="qm"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads this" title="The Lead reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span></span></button></div>
<div class="tbl" role="table" aria-label="A row with the mark" style="--cols: 12px minmax(0,1fr) 72px"><div class="tr" data-r="lead" role="row"><span class="mk" data-s="bad" role="img" aria-label="Failing"></span><span class="cel mono" role="cell"><span class="clip">Certificates:Issuer</span><span class="qm"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads this" title="The Lead reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span></span></span><span class="cel mono" role="cell"><span class="clip">empty</span></span></div></div>
<div class="plt"><svg viewBox="0 0 1000 56" preserveAspectRatio="none" aria-hidden="true"><path d="M0 50 L540 50 L620 12 L1000 13" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" style="stroke: var(--danger)"></path></svg><span class="qm" title="The Lead reads 10:41 to 10:45" style="position: absolute; top: 4px; left: 62%"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads 10:41 to 10:45" title="The Lead reads 10:41 to 10:45"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span></span></div>
<div style="display: flex; align-items: center; gap: 16px"><span style="display: flex; align-items: center; gap: 6px">api <span class="qm"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads this" title="The Lead reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span class="fwf" data-r="builder" role="img" aria-label="The Builder reads this" title="The Builder reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span></span></span><span style="display: flex; align-items: center; gap: 6px">ordersdb <span class="qm"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads this" title="The Lead reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span class="fwf" data-r="builder" role="img" aria-label="The Builder reads this" title="The Builder reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span><span class="fwf" data-r="tester" role="img" aria-label="The Tester reads this" title="The Tester reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2H10M6.75 2V6.25L3.5 12.25C3 13.25 3.5 14 4.5 14H11.5C12.5 14 13 13.25 12.5 12.25L9.25 6.25V2"></path><path d="M5.25 10.25H10.75L12 12.75C12.2 13.2 12 13.5 11.5 13.5H4.5C4 13.5 3.8 13.2 4 12.75Z" fill="currentColor" stroke="none"></path></svg></span><span class="n">+1</span></span></span></div>
```

- In a table cell use `class="cel"` with the text in `<span class="clip">` and the mark after it, so the name clips and the mark stays.
- Many lines read at once: one mark on the heading, with "50 of 2,140", not fifty marks.
- On a tool window button (`.sb`): `<span class="qm">` at `position: absolute; top: 2px; right: 6px`, where the badge would be. With a badge there, the badge wins and the face goes in the tooltip.
- Follow starts at the switch in the status bar (part 7). The tab of an agent's own browser or terminal keeps the follow icon, tooltip "Follow the Tester": it picks that worker and switches the mode on.
- He may follow any agent. Writing still goes only to the Lead.

## 5. The lit thing

`.lit` for lines and rows (edge at the start), `.lit.box` for a cell, a span, an element (ring all round). It adds a background and an inset shadow, so nothing moves. One flag per target, on its first row or line.

Lines of code:

```html
<div class="cbk"><div class="cin"><div class="cdl" data-r="lead"><span class="no">40</span><span class="tx"><sc-for list="{{c.l40}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span></div><div class="cdl lit" data-r="lead"><span class="no">41</span><span class="tx"><sc-for list="{{c.l41}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span><span class="flg">Lead</span></div></div></div>
```

A row; a cell; a span on a chart; a request:

```html
<div class="tbl" role="table" aria-label="A lit row" style="--cols: 12px minmax(0,1fr) 72px"><div class="tr lit" data-r="builder" role="row"><span class="mk" data-s="bad" role="img" aria-label="Failing"></span><span class="cel mono" role="cell"><span class="clip">r-0f3a2</span></span><span class="cel num" role="cell"><span class="clip">3.1%</span></span><span class="flg">Builder</span></div><div class="tr" data-r="lead" role="row"><span class="mk" data-s="ok" role="img" aria-label="Healthy"></span><span class="cel mono" role="cell"><span class="clip">r-8c1d4</span></span><span class="cel num" role="cell"><span class="clip">0.1%</span></span></div></div>
<div class="tbl" role="table" aria-label="A lit cell" style="--cols: 12px minmax(0,1fr) 104px 104px"><div class="tr" role="row"><span></span><span class="cel mono" role="cell"><span class="clip">Certificates:Issuer</span></span><span class="cel mono lit box" data-r="lead" role="cell"><span class="clip">empty</span><span class="flg">Lead</span></span><span class="cel mono" role="cell"><span class="clip">orders-ca-01</span></span></div></div>
<div class="plt"><svg viewBox="0 0 1000 56" preserveAspectRatio="none" aria-hidden="true"><path d="M0 50 L540 50 L620 12 L1000 13" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" style="stroke: var(--danger)"></path></svg><span class="span lit box" data-r="lead" style="left: 54%; width: 11%"><span class="flg">Lead</span></span></div>
<div class="tbl" role="table" aria-label="A lit request" style="--cols: 56px minmax(0,1fr) 40px 72px"><div class="tr lit" data-r="tester" role="row"><span class="mono">GET</span><span class="cel mono" role="cell"><span class="clip">/api/v1/certificates?expiringWithin=30</span></span><span class="cel num" role="cell"><span class="clip">500</span></span><span class="cel num" role="cell"><span class="clip">1,876 ms</span></span><span class="flg">Tester</span></div></div>
```

A command's output; a part far to the right; an element of a web page:

```html
<div class="cbk"><div class="cin"><div class="cdl"><span class="tx"><sc-for list="{{c.o1}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span></div><div class="cdl lit" data-r="tester"><span class="tx">Failed MapsExpiry_WhenIssuerIsEmpty [12 ms]</span><span class="flg">Tester</span></div></div></div>
<div class="cbk"><div class="cin"><div class="cdl"><span class="tx"><sc-for list="{{c.j1}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for><span class="lit box" data-r="lead" data-see=""><sc-for list="{{c.j2}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span><sc-for list="{{c.j3}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span><span class="flg">Lead</span></div></div></div>
<div class="web"><span class="lit box" data-r="tester" style="display: inline-flex; padding: 0 8px">Certificates that expire soon<span class="flg">Tester</span></span></div>
```

- A block with lit lines is `.cbk > .cin > .cdl`. `.cin` is as wide as the longest line, so the light runs the whole scrolling width; the flag sticks to the right edge.
- A config key is a cell: light the value in its environment, not the row. Light the row only when all environments were read.
- `.flg` needs a parent with `position: relative`; `.lit` has it.

## 6. The offer

```html
<footer class="stat"><span class="path clip">Azure <span aria-hidden="true">›</span> <span style="color: var(--fg-strong)">Alerts</span></span><span class="end"><span class="bi">main</span></span><div class="pgs"><div class="pge" role="status"><button class="nm" title="Certificates:Issuer is empty in nonprod, since 10:37"><span class="qm"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads this" title="The Lead reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span></span><b>Certificates:Issuer is empty</b><span class="w">in nonprod, since 10:37</span></button><button class="go">Show Me</button><button class="ib" aria-label="Dismiss" title="Dismiss. It stays in Notifications"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></footer><footer class="stat"><span class="path clip">Azure <span aria-hidden="true">›</span> <span style="color: var(--fg-strong)">Alerts</span></span><span class="end"><span class="bi">main</span></span><div class="pgs"><button class="eg" aria-label="Show Build has 2 warnings" title="Build has 2 warnings"><i style="background: var(--warning)"></i></button><div class="pge" role="status"><button class="nm" title="3 findings from the Lead, since 10:20"><span class="qm"><span class="fwf" data-r="lead" role="img" aria-label="The Lead reads this" title="The Lead reads this"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span></span><b>3 findings</b><span class="w">from the Lead, since 10:20</span></button><button class="go">Show</button><button class="st" title="Show the next card">1 of 2</button><button class="ib" aria-label="Dismiss" title="Dismiss. It stays in Notifications"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></footer>
```

Title: the finding, in the thing's own name. Then where and since when. One button, Show Me. Never "The Lead has found something".

- Behind another card only its edge shows (`.eg`). The edge of an offer is `var(--role-lead)`; news keeps its own colours. Its tooltip is the finding.
- Several joined: "3 findings", and **Show** opens the Notifications window, where each has its Show Me.

## 7. The switch, the step line, the Follow line, the frame

The switch is the first thing in every `<footer class="stat">`, before `.path`: off; on, the Lead; on, a Builder. On goes with the frame and the step line, always. `data-r` is who is followed.

```css
.fsw{flex:none;display:inline-flex;align-items:center;height:24px;margin-right:2px;border-radius:6px}
.fsw .ib{margin:0}
.fsw .whm{width:16px;border-radius:4px}
.fsw>.fwf{margin:0 1px 0 2px}
.fsw[data-on="true"]{background:color-mix(in srgb,var(--r) 18%,transparent);box-shadow:inset 0 0 0 1px var(--r)}
.fsw[data-on="true"]>.ib{background:none;color:var(--fg-strong)}
.srcs{display:flex;align-items:center;gap:8px;min-height:24px;margin:0 -8px;font-size:12px;color:var(--fg-secondary)}
.srcs .btn{gap:8px}.srcs .btn span{color:var(--fg-secondary)}
```

```html
<span class="fsw" role="group" aria-label="Follow" data-on="false" data-r="lead"><a class="ib" href="FollowMode.dc.html" aria-label="Follow" title="Follow (⌃⌥F)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 5.5V3.5A1 1 0 0 1 3.5 2.5H5.5M10.5 2.5H12.5A1 1 0 0 1 13.5 3.5V5.5M13.5 10.5V12.5A1 1 0 0 1 12.5 13.5H10.5M5.5 13.5H3.5A1 1 0 0 1 2.5 12.5V10.5"></path><circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none"></circle></svg></a><a class="ib whm" href="FollowMode.dc.html" aria-label="Who to Follow" title="Who to Follow"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></a></span>
<span class="fsw" role="group" aria-label="Follow" data-on="true" data-r="lead"><button class="ib" aria-pressed="true" aria-label="Follow" title="Follow (⌃⌥F)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 5.5V3.5A1 1 0 0 1 3.5 2.5H5.5M10.5 2.5H12.5A1 1 0 0 1 13.5 3.5V5.5M13.5 10.5V12.5A1 1 0 0 1 12.5 13.5H10.5M5.5 13.5H3.5A1 1 0 0 1 2.5 12.5V10.5"></path><circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none"></circle></svg></button><span class="fwf" data-r="lead" role="img" aria-label="The Lead is followed" title="The Lead is followed"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><a class="ib whm" href="FollowMode.dc.html" aria-label="Who to Follow" title="Who to Follow"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></a></span>
<span class="fsw" role="group" aria-label="Follow" data-on="true" data-r="builder"><button class="ib" aria-pressed="true" aria-label="Follow" title="Follow (⌃⌥F)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 5.5V3.5A1 1 0 0 1 3.5 2.5H5.5M10.5 2.5H12.5A1 1 0 0 1 13.5 3.5V5.5M13.5 10.5V12.5A1 1 0 0 1 12.5 13.5H10.5M5.5 13.5H3.5A1 1 0 0 1 2.5 12.5V10.5"></path><circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none"></circle></svg></button><span class="fwf" data-r="builder" role="img" aria-label="The Builder is followed" title="The Builder is followed"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span><a class="ib whm" href="FollowMode.dc.html" aria-label="Who to Follow" title="Who to Follow"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></a></span>
```

- It is the only labelled place to start Follow. No "Follow" button with words anywhere else.
- Stop Following in the step line is the same action. He stays on the page he is on.

The step line in three states: he follows, he holds, he looks around. It is the last row above the status bar, 6 px under the islands.

- The count says what it counts: "Step 8 of 9". It opens the look back, and only it does: on the board itself where it is drawn, else on `FollowAzure`.
- Of the two parts of the caption the second is cut first. Both carry their whole text in `title`.
- **His view never narrows for a light.** The range an agent read is marked on the chart as he has it; "Show 10:25 to 10:45" is a button of the chart, his to press (`FollowApp`).

```html
<div class="sln" data-r="lead"><span class="rd" style="width: 40%"></span><span class="who"><span class="fwf lg" data-r="lead" role="img" aria-label="The Lead works" title="The Lead works"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span class="you" title="You" role="img" aria-label="You"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="5" r="2.5"></circle><path d="M3 13.75C3.5 11.25 5.4 10 8 10C10.6 10 12.5 11.25 13 13.75Z"></path></svg></span></span><button class="ib" aria-label="Previous Step" title="Previous Step (⌃⌥[)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg></button><button class="ib" aria-label="Next Step" title="Next Step (⌃⌥])"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button><button class="cnt" title="List the steps">Step 8 of 9</button><span class="cap"><b class="clip">Certificates:Issuer</b><span class="clip" title="empty in nonprod">empty in nonprod</span></span><span class="prog">1 step ahead</span><button class="btn go1">Hold</button><button class="ib" aria-label="How Steps Turn" title="How Steps Turn"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button></div><div class="sln" data-r="lead"><span class="rd" style="width: 40%"></span><span class="who"><span class="fwf lg" data-r="lead" role="img" aria-label="The Lead works" title="The Lead works"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span class="you" title="You" role="img" aria-label="You"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="5" r="2.5"></circle><path d="M3 13.75C3.5 11.25 5.4 10 8 10C10.6 10 12.5 11.25 13 13.75Z"></path></svg></span></span><button class="ib" aria-label="Previous Step" title="Previous Step (⌃⌥[)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg></button><button class="ib" aria-label="Next Step" title="Next Step (⌃⌥])"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button><button class="cnt" title="List the steps">Step 8 of 12</button><span class="cap"><b class="clip">Certificates:Issuer</b><span class="clip" title="held">held</span></span><span class="prog">4 steps ahead</span><button class="btn go1 primary">Continue</button><button class="ib" aria-label="How Steps Turn" title="How Steps Turn"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button></div><div class="sln" data-r="lead"><span class="rd" style="width: 0%"></span><span class="who"><span class="fwf lg" data-r="lead" role="img" aria-label="The Lead works" title="The Lead works"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span class="you" title="You" role="img" aria-label="You" style="margin-left: 6px"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="5" r="2.5"></circle><path d="M3 13.75C3.5 11.25 5.4 10 8 10C10.6 10 12.5 11.25 13 13.75Z"></path></svg></span></span><button class="ib" aria-label="Previous Step" title="Previous Step (⌃⌥[)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg></button><button class="ib" aria-label="Next Step" title="Next Step (⌃⌥])"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button><button class="cnt" title="List the steps">Step 8 of 12</button><span class="cap"><b class="clip">You are looking around</b><span class="clip" title="Your place is kept: Certificates:Issuer">Your place is kept: Certificates:Issuer</span></span><span class="prog">4 steps ahead</span><button class="btn go1 primary">Go Back</button><button class="ib" aria-label="How Steps Turn" title="How Steps Turn"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"></path></svg></button></div>
```

The Follow line, for when he works somewhere else (its second part is cut the same way):

```html
<div class="tln"><span style="color: var(--success)" title="Live"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 5.5V3.5A1 1 0 0 1 3.5 2.5H5.5M10.5 2.5H12.5A1 1 0 0 1 13.5 3.5V5.5M13.5 10.5V12.5A1 1 0 0 1 12.5 13.5H10.5M5.5 13.5H3.5A1 1 0 0 1 2.5 12.5V10.5"></path><circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none"></circle></svg></span><button class="op" title="Open Follow"><span class="fwf" data-r="lead" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><i>Lead</i><span class="clip">Reads 50 of 2,140 log lines</span></button><span class="mono" style="color: var(--fg-muted)">r-0f3a2</span><span style="font-size: 12px; color: var(--fg-muted)">6 s</span><span style="flex: 1"></span><button class="btn ghost sm">3 new</button><button class="ib" aria-label="Take a Look" title="Take a Look"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10 8 5.5l4.5 4.5"></path></svg></button><button class="ib" aria-label="Stop Following" title="Stop Following"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div>
```

The frame: `class="… held" data-r="lead"` on the island or `.page` the agent works in.

```html
<div class="isl held" data-r="lead" style="height: 64px"><div class="twh" style="border: 0"><h3>Azure</h3><span class="sub">The Lead’s place, while you follow</span></div></div>
```

## 8. The trail

Rows and ticks. Beside a real place the rows stand in a column of 320 (`.trl` in `FollowAzure`), and the ticks run under the page.

```html
<div style="width: 296px"><div class="rmh"><span class="fwf" data-r="lead" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span>Lead</div><button class="rl" title="Errors of the api"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5h7a3 3 0 0 0 .4-5.97A4 4 0 0 0 4.2 7.1 2.75 2.75 0 0 0 4.5 12.5Z"></path></svg><span class="clip">Errors of the api</span><time>10:46</time></button><button class="rl" title="az containerapp logs show"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.75"></circle><path d="m4 4 8 8"></path></svg><span class="clip">az containerapp logs show</span><time>10:46</time></button><button class="rl" title="Read 2 files"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.75h5l3.5 3.5v9H4ZM9 1.75v3.5h3.5"></path></svg><span class="clip">Read 2 files</span><time>10:47</time></button><button class="rl" aria-current="step" title="Certificates:Issuer"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5h7a3 3 0 0 0 .4-5.97A4 4 0 0 0 4.2 7.1 2.75 2.75 0 0 0 4.5 12.5Z"></path></svg><span class="clip">Certificates:Issuer</span><time>10:48</time></button><button class="rl" title="ordersdb, 1 query"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="8" cy="3.75" rx="5" ry="1.9"></ellipse><path d="M3 3.75v8.5c0 1 2.2 1.9 5 1.9s5-.9 5-1.9v-8.5M3 8c0 1 2.2 1.9 5 1.9S13 9 13 8"></path></svg><span class="clip">ordersdb, 1 query</span><i class="nw" role="img" aria-label="New"></i><time>10:49</time></button></div><div class="fot" style="background: var(--bg-elev)"><button class="ib" aria-label="Previous Step" title="Previous Step (←)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"></path></svg></button><button class="ib" aria-label="Next Step" title="Next Step (→)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"></path></svg></button><button class="ib" aria-label="Replay" title="Replay (Space)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5v9L12.5 8Z"></path></svg></button><span class="tks"><button class="tk" data-s="seen" aria-label="Step 1" title="Step 1"></button><button class="tk" data-s="seen" aria-label="Step 2" title="Step 2"></button><button class="tk" data-s="seen" aria-label="Step 3" title="Step 3"></button><button class="tk" data-s="stop" aria-label="Step 4" title="Step 4"></button><button class="tk" data-s="seen" aria-label="Step 5" title="Step 5"></button><button class="tk" data-s="seen" aria-label="Step 6" title="Step 6"></button><button class="tk" data-s="seen" aria-label="Step 7" title="Step 7"></button><button class="tk" data-s="seen" aria-label="Step 8" title="Step 8" aria-current="step"></button><button class="tk" data-s="seen" aria-label="Step 9" title="Step 9"></button><button class="tk" data-s="seen" aria-label="Step 10" title="Step 10"></button><button class="tk" data-s="ahead" aria-label="Step 11" title="Step 11"></button><button class="tk" data-s="ahead" aria-label="Step 12" title="Step 12"></button></span><span>Step 8 of 12</span><span style="flex: 1"></span><span class="asr"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"></circle><path d="M8 5v3l2 1.5"></path></svg>as at 10:48</span></div>
```

**Steps or reads.** A trail counts steps, and joined reads are one step; the record counts reads, each one. Every number says which it is, and where both show, both have their word: "15 steps, 13 reads".

The Follow tab's rail is 264 wide and cuts a command after about 24 characters: the row's `title` has the whole command.

Joined steps are one row ("Read 2 files"). A stopped command has the stop icon and its tick is `data-s="stop"`. Links go to the place; the page then shows the step's minute with `data-past="true"` on `.time` and Back to Now.

## 9. An answer and its sources; the gap

An answer comes plain, with its steps listed under it or beside it, and this button. The numbers of the second block are drawn only after it was pressed (flag `named`).

```html
<div class="srcs"><button class="btn ghost sm" title="One turn of the Lead">Name the Sources <span>about 340 tokens</span></button></div>
```

```html
<p class="read">That key is empty <button class="cit" aria-pressed="true" aria-label="Step 8" title="Step 8">8</button>: run #51941 emptied it at 10:37 <button class="cit" aria-pressed="false" aria-label="Step 9" title="Step 9">9</button><button class="cit" aria-pressed="false" aria-label="Step 10" title="Step 10">10</button>. The bff only passes the errors on <span class="nos" title="The Lead looked at nothing that shows this">no source</span></p>
<div><div class="rmh">Nobody looked at</div><div class="gap"><span class="clip">Logs of the bff</span><button class="ib" aria-label="Let the Lead Look" title="Let the Lead Look"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></button></div><div class="gap"><span class="clip">Redis</span><span>The Lead looks</span></div></div>
```

A source stands at the end of the words it proves, not at the end of the paragraph. No number for what the Lead only thinks: "no source". Have It Read Twice is offered there and on a gap, not on every answer. A gap never holds back Approve: it stands as an open point above the button.

## 10. A change that asks, on the thing

Under the row it changes, the row marked Waits for you. Then the two short forms: prod without a role, and out of date.

```html
<div><div class="tbl" role="table" aria-label="The key it changes" style="--cols: 12px minmax(0,1fr) 104px 56px"><div class="tr" data-r="lead" role="row"><span class="mk" data-s="wait" role="img" aria-label="Waits for you"></span><span class="cel mono" role="cell"><span class="clip">Certificates:Issuer</span></span><span class="cel mono" role="cell"><span class="clip">empty</span></span><span class="cel num" role="cell"><span class="clip">10:37</span></span></div></div></div><div class="chg" role="group" aria-label="Restore Certificates:Issuer?"><header><span class="fwf" data-r="lead" role="img" aria-label="Lead" title="Lead"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><b class="clip" style="flex: 1">Restore Certificates:Issuer?</b><button class="btn ghost" title="Show the next change">1 of 3</button><span class="env" data-env="nonprod">nonprod</span></header><pre class="code"><sc-for list="{{c.res}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></pre><dl class="kv"><dt>Does</dt><dd>Puts back the value from 10:36. The api reads it on its next refresh</dd><dt>As</dt><dd>you, Contributor until 12:40</dd><dt>Stands</dt><dd>until the key changes. Asked 11:01</dd><dt>Undo</dt><dd>The same command with 10:38</dd></dl><footer><button class="btn ghost" title="Ask the Lead about this (⌥⌘I)">Ask the Lead</button><span style="flex: 1"></span><button class="btn">Not Now</button><button class="btn primary">Restore</button></footer></div><div class="chg" role="group" aria-label="In prod"><header><span class="fwf" data-r="lead" role="img" aria-label="Lead" title="Lead"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><b class="clip" style="flex: 1">Move all traffic to r-77ad1?</b><span class="env" data-env="prod">prod</span></header><footer><span class="clip" style="flex: 1">Your prod role is not active</span><button class="btn">Not Now</button><button class="btn primary">Activate in PIM…</button></footer></div><div class="chg" role="group" aria-label="Out of date"><header><span class="fwf" data-r="lead" role="img" aria-label="Lead" title="Lead"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><b class="clip" style="flex: 1">Restore Certificates:Issuer?</b><span>The key changed at 11:02</span><button class="btn">Dismiss</button></header></div>
```

Outside his machine every change asks. In his local container or local API it runs without asking, and is a row of the record.
Rows in this order, only those that apply: Does, Now, Costs, As, Stands, Watch, Undo. The primary button is the verb. No second filled button on the page while it is open.

## 11. The stopped side path

```html
<div class="stp"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.75"></circle><path d="m4 4 8 8"></path></svg><span class="cl" title="az containerapp logs show -n ca-orders-np-eus-api --tail 200"><sc-for list="{{c.s1}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span><span>Not run</span><button class="btn sm">Show Logs</button></div><div class="stp"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.75"></circle><path d="m4 4 8 8"></path></svg><span class="cl" title="./scripts/smoke.sh --env nonprod"><sc-for list="{{c.s2}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span><span>Stopped, 1 request seen</span><button class="btn sm">Show the Request</button></div>
```

What the agent is told goes in the record's detail, not here.

## 12. The record's rows

```html
<div><div style="display: grid; grid-template-columns: 44px 18px minmax(0,1fr) 24px; column-gap: 8px; align-items: center; min-height: 30px; padding: 0 4px 0 8px; font-size: 12px; color: var(--fg-secondary)"><span>11:52</span><span class="fwf" data-r="builder" role="img" aria-label="Builder" title="Builder"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span><span style="display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 4px 0"><span style="display: flex; align-items: center; gap: 8px"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"></circle><path d="m10.5 10.5 3 3"></path></svg><b style="font-weight: 400; color: var(--fg-strong); white-space: nowrap">Read 31 times</b><span class="clip">Files 24, API requests 5, ordersdb 2</span></span></span><button class="ib" aria-label="Open There" title="Open There"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"></path></svg></button></div><div style="display: grid; grid-template-columns: 44px 18px minmax(0,1fr) 24px; column-gap: 8px; align-items: center; min-height: 30px; padding: 0 4px 0 8px; font-size: 12px; color: var(--fg-secondary)"><span>11:01</span><span class="fwf" data-r="lead" role="img" aria-label="Lead" title="Lead"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path></svg></span><span style="display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 4px 0"><span style="display: flex; align-items: center; gap: 8px"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: var(--success)"><path d="m3.5 8.5 3 3 6-7"></path></svg><b style="font-weight: 400; color: var(--fg-strong); white-space: nowrap">Restored Certificates:Issuer</b><span class="clip">you ran it at 11:02</span></span><span class="cl" style="overflow: hidden; text-overflow: ellipsis" title="az appconfig kv restore --name appcs-orders-np-eus-001 --key &quot;Certificates:Issuer&quot; --datetime &quot;2026-12-26T10:36:00Z&quot; --yes"><sc-for list="{{c.r1}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span></span><button class="ib" aria-label="Open There" title="Open There"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"></path></svg></button></div><div style="display: grid; grid-template-columns: 44px 18px minmax(0,1fr) 24px; column-gap: 8px; align-items: center; min-height: 30px; padding: 0 4px 0 8px; font-size: 12px; color: var(--fg-secondary)"><span>11:12</span><span class="fwf" data-r="builder" role="img" aria-label="Builder" title="Builder"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span><span style="display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 4px 0"><span style="display: flex; align-items: center; gap: 8px"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: var(--warning)"><circle cx="8" cy="8" r="5.75"></circle><path d="m4 4 8 8"></path></svg><b style="font-weight: 400; color: var(--fg-strong); white-space: nowrap">Not run</b><span class="clip">asked ordersdb in the Database window instead</span></span><span class="cl" style="overflow: hidden; text-overflow: ellipsis" title="psql -h psql-orders-np-eus -d ordersdb"><sc-for list="{{c.r2}}" as="t" hint-placeholder-count="6"><span class="{{t.c}}">{{t.t}}</span></sc-for></span></span><button class="ib" aria-label="Open There" title="Open There"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"></path></svg></button></div></div>
```

`FollowRecord` has the whole page: scopes, filters, the detail at the right.

## 13. The message box, and how a read was answered

```html
<div class="sayb" style="border-radius: 6px"><span class="fwf" data-r="builder" role="img" aria-label="Builder" title="Builder"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path></svg></span><div class="field"><input type="text" aria-label="Write to the Lead about the Builder’s step" placeholder="Write to the Lead about this step"></div><button class="ib" aria-label="Send to the Lead" title="Send (⌘↩)"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4"></path></svg></button></div>
<div style="display: flex; align-items: center; gap: 8px; font-size: 12px"><span class="asr"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"></circle><path d="M8 5v3l2 1.5"></path></svg>as at 10:47</span><span class="asr">Shared with the Builder</span><span class="asr">50 of 2,140</span></div><div class="gap"><span class="clip">600 reads this hour. The Lead waits until 11:20</span><button class="btn sm" title="For this task only">Allow 600 More</button></div>
```

The face in the message box is whose step he looks at. The words, the send button and the reader are always the Lead's.

## 14. State flags

Use these names, so that every board is checked the same way.

| Flag | Values | Shows |
| --- | --- | --- |
| `pos` | `quiet`, `offer`, `follow`, `after` | his position |
| `sel` | a step's number, 0 for now | the step lit, or the page as of now |
| `named` | true | the sources of the answer are named |
| `held` | true | the line holds |
| `away` | true | he looks around |
| `off` | true | the offer dismissed |
| `asked` | `{ "0": true }` | which gaps the Lead looks at |
| `chg` | `ask`, `why`, `prod`, `old`, `done`, `no`, `mine` | the change's state; `why` asks for the reason (`reason` on `FollowSchema`), `mine` ran on his machine without asking |
| `by`, `show`, `open`, `sel` | see `FollowRecord` | the record's scope, filter, open fold, picked row |

A tweak gives the positions words: "Not following", "An offer", "Following", "Afterwards".

## 15. Icons

The inside of `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">…</svg>`.

```text
follow: <path d="M2.5 5.5V3.5A1 1 0 0 1 3.5 2.5H5.5M10.5 2.5H12.5A1 1 0 0 1 13.5 3.5V5.5M13.5 10.5V12.5A1 1 0 0 1 12.5 13.5H10.5M5.5 13.5H3.5A1 1 0 0 1 2.5 12.5V10.5"></path><circle cx="8" cy="8" r="2.25" fill="currentColor" stroke="none"></circle>
lead: <path d="M4 14.25V2.25"></path><path d="M4 2.75H12.5L10.25 5.75L12.5 8.75H4Z" fill="currentColor"></path>
builder: <path d="M3.25 12.75L8.5 7.5" stroke-width="2"></path><path d="M7.5 2.75L13.25 8.5L10.75 11L5 5.25Z" fill="currentColor"></path>
tester: <path d="M6 2H10M6.75 2V6.25L3.5 12.25C3 13.25 3.5 14 4.5 14H11.5C12.5 14 13 13.25 12.5 12.25L9.25 6.25V2"></path><path d="M5.25 10.25H10.75L12 12.75C12.2 13.2 12 13.5 11.5 13.5H4.5C4 13.5 3.8 13.2 4 12.75Z" fill="currentColor" stroke="none"></path>
reviewer: <path d="M1.75 8C3.25 5.25 5.4 4 8 4C10.6 4 12.75 5.25 14.25 8C12.75 10.75 10.6 12 8 12C5.4 12 3.25 10.75 1.75 8Z"></path><circle cx="8" cy="8" r="1.75"></circle>
committer: <path d="M1.5 8H4.5M11.5 8H14.5"></path><circle cx="8" cy="8" r="3"></circle>
you: <circle cx="8" cy="5" r="2.5"></circle><path d="M3 13.75C3.5 11.25 5.4 10 8 10C10.6 10 12.5 11.25 13 13.75Z"></path>
hand: <path d="M5.5 8.5V3.75A1 1 0 0 1 7.5 3.75V7.5M7.5 7V2.75A1 1 0 0 1 9.5 2.75V7.5M9.5 7V3.75A1 1 0 0 1 11.5 3.75V8M11.5 7.5V5.75A1 1 0 0 1 13.5 5.75V9.5A4.5 4.5 0 0 1 9 14H8.6A4.5 4.5 0 0 1 5 12.2L2.7 9.1A1 1 0 0 1 4.3 7.9L5.5 9.3"></path>
prev: <path d="M10 3.5 5.5 8l4.5 4.5"></path>
next: <path d="m6 3.5 4.5 4.5L6 12.5"></path>
down: <path d="M3.5 6 8 10.5 12.5 6"></path>
up: <path d="M3.5 10 8 5.5l4.5 4.5"></path>
x: <path d="m4 4 8 8M12 4l-8 8"></path>
file: <path d="M4 1.75h5l3.5 3.5v9H4ZM9 1.75v3.5h3.5"></path>
azure: <path d="M4.5 12.5h7a3 3 0 0 0 .4-5.97A4 4 0 0 0 4.2 7.1 2.75 2.75 0 0 0 4.5 12.5Z"></path>
db: <ellipse cx="8" cy="3.75" rx="5" ry="1.9"></ellipse><path d="M3 3.75v8.5c0 1 2.2 1.9 5 1.9s5-.9 5-1.9v-8.5M3 8c0 1 2.2 1.9 5 1.9S13 9 13 8"></path>
globe: <circle cx="8" cy="8" r="5.75"></circle><path d="M2.25 8h11.5M8 2.25c2.2 1.8 2.2 9.7 0 11.5M8 2.25c-2.2 1.8-2.2 9.7 0 11.5"></path>
api: <path d="M2.5 5.5h9M9 3l2.5 2.5L9 8M13.5 10.5h-9M7 8 4.5 10.5 7 13"></path>
term: <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"></rect><path d="m4.5 6 2 2-2 2M8.5 10h3"></path>
stop: <circle cx="8" cy="8" r="5.75"></circle><path d="m4 4 8 8"></path>
pen: <path d="m3 13 .75-3L11 2.75 13.25 5 6 12.25ZM9.5 4.25l2.25 2.25"></path>
say: <path d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7L4 14v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z"></path>
clock: <circle cx="8" cy="8" r="5.5"></circle><path d="M8 5v3l2 1.5"></path>
send: <path d="M8 13V3.5M4 7.5l4-4 4 4"></path>
undo: <path d="M5 3 2 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6"></path>
ext: <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"></path>
play: <path d="M5 3.5v9L12.5 8Z"></path>
pause: <path d="M5.5 3.5v9M10.5 3.5v9"></path>
check: <path d="m3.5 8.5 3 3 6-7"></path>
look: <circle cx="7" cy="7" r="4.5"></circle><path d="m10.5 10.5 3 3"></path>
dots: <path d="M8 3.5v.01M8 8v.01M8 12.5v.01" stroke-width="2"></path>
copy: <rect x="5.5" y="5.5" width="8" height="8" rx="1"></rect><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"></path>
bell: <path d="M4 11V7a4 4 0 0 1 8 0v4l1 1H3ZM6.75 13.75h2.5"></path>
people: <circle cx="6" cy="5.5" r="2.25"></circle><path d="M1.75 13c.4-2.4 2-3.75 4.25-3.75S9.85 10.6 10.25 13M10.5 3.5a2.1 2.1 0 0 1 0 4M12 9.75c1.3.5 2 1.6 2.25 3.25"></path>
```

## 16. Checklist

- [ ] Every part on the board is in part 1's table, or my report says why not.
- [ ] Lit is exactly the target: this row, these lines, this value. One flag.
- [ ] Every count has its word, steps or reads.
- [ ] The switch is first in the status bar, and on exactly when the step line is there.
- [ ] Nothing on the board needs an agent to write, call or carry something for his view. A cost for his reading stands on its button.
- [ ] His view did not move by itself, and no chart changed its range. Nothing but the card in the bar asks for his eye.
- [ ] Nothing addresses a Builder, Tester or Reviewer.
- [ ] No secret's value, no body of a dead letter, also not in a tooltip or a step's words.
- [ ] A change shows who asks, as whom, how long it stands, the whole command in colour, what follows, how to undo.
- [ ] **Coloured words stay in their line.** A style for a line, a row or a highlight names a direct child (`>`) or a class, never a bare descendant `span` or `*`. A highlight changes no size, padding or display. Coloured words never sit straight in a grid, or in a flex box with a gap: put them in one `<span>` first.
- [ ] `python3 design/azure-view/canvas-source/tokcheck.py <Board>` finds nothing; no `HIT` or `BOX` line when landing. POPKIT's `.dif` block, if used, is the one on disk now.
- [ ] **Code never wraps.** A block (command, output, query, JSON, log, diff, snippet) is `white-space: pre` with `overflow-x: auto`, no `pre-wrap`, no `overflow-wrap`, no ellipsis. Its light runs the whole width, and the lit part is in view (`data-see`).
- [ ] A one-line row that only names code is cut with an ellipsis and has all of it in its `title`.
- [ ] Widths added up: step line 490 plus its caption; news card 480 at most; column 320.
- [ ] Times, counts and step numbers are those of `FACTS.md`.
- [ ] `check.mjs --strict` gives 0 and 0 with every flag.
