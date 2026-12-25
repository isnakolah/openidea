import { ic, btn, ghost, ib, grow, av, iff, each, MONO, ELL } from './ui.mjs';
import { placeHead, barRepo } from './repos.mjs';

// The title bar of the factory's way of working: where, Build, Run. Shown only when an artboard opens with `bar: true`.
const HAMMER = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" style="flex: none"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M3.5 1C3.63261 1 3.75975 1.05272 3.85352 1.14648L4.70703 2H5.29297L6.14648 1.14648L6.22266 1.08398C6.30419 1.02963 6.40056 1 6.5 1H10.5C13.3162 1 15 3.2657 15 5.5C15 5.67329 14.9101 5.83468 14.7627 5.92578C14.6153 6.01669 14.4312 6.02471 14.2764 5.94727L12.3818 5H10.707L10 5.70703V14.5C10 14.7761 9.77614 15 9.5 15H6.5C6.22386 15 6 14.7761 6 14.5V5.70703L5.29297 5H4.70703L3.85352 5.85352C3.75975 5.94728 3.63261 6 3.5 6H1.5C1.22386 6 1 5.77614 1 5.5V1.5C1 1.22386 1.22386 1 1.5 1H3.5ZM7 14H9V6H7V14ZM2 5H3.29297L4.14648 4.14648L4.22266 4.08398C4.30419 4.02963 4.40056 4 4.5 4H5.5C5.63261 4 5.75975 4.05272 5.85352 4.14648L6.70703 5H9.29297L10.1465 4.14648L10.2227 4.08398C10.3042 4.02963 10.4006 4 10.5 4H12.5C12.5776 4 12.6542 4.01802 12.7236 4.05273L13.8936 4.6377C13.5415 3.21018 12.324 2 10.5 2H6.70703L5.85352 2.85352C5.75975 2.94728 5.63261 3 5.5 3H4.5C4.36739 3 4.24025 2.94728 4.14648 2.85352L3.29297 2H2V5Z"/></svg>`;
const NUM = 'font-variant-numeric: tabular-nums';
const POP = 'border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)';
const CSS = `<style>
.rw-n{max-width:240px}
.rw-gap{flex:none;width:40px}
.rw-g{position:relative;flex:none;display:flex;align-items:stretch;height:28px;box-sizing:border-box;border-radius:8px;background:var(--bar-group)}
.rw-g>button{border:0;padding:0;background:none;border-radius:8px;height:28px;display:flex;align-items:center;justify-content:center}
.rw-g>button:not([aria-disabled="true"]):hover,.rw-g>button[aria-expanded="true"]{background:var(--tb-hover)}
.rw-g>button[aria-pressed="true"]{background:var(--tb-sel)}
.rw-s[aria-disabled="false"]:hover{background:color-mix(in srgb,var(--bad) 16%,transparent)!important}
.rw-sub{position:absolute;right:1px;bottom:2px;display:flex}
.rw-d{flex:none;align-self:center;width:1px;height:14px;background:var(--edge)}
.rw-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rw-r:hover,.rw-r:focus-within{background:var(--row-hover)}
.rw-r .rw-a{display:none}.rw-r:hover .rw-a,.rw-r:focus-within .rw-a{display:flex}
.rw-r:hover .rw-h,.rw-r:focus-within .rw-h{display:none}
.rw-x:hover{color:var(--bad)!important;background:color-mix(in srgb,var(--bad) 16%,transparent)!important}
.rw-sweep{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none}
.rw-sweep::after{content:"";position:absolute;left:0;bottom:0;width:32%;height:2px;background:var(--accent);animation:rw-sweep 1.1s linear infinite}
@keyframes rw-sweep{from{transform:translateX(-100%)}to{transform:translateX(320%)}}
@media (prefers-reduced-motion:reduce){.rw-sweep::after{animation:none;width:100%}}
@media (max-width:860px){.rw-slot,.rw-more,.rw-gap{display:none!important}.rw-n{max-width:84px}.rw-branch{max-width:96px}.rw-places{left:auto!important;right:0}}
</style>`;

const dots = `<span aria-hidden="true" style="flex: none; display: flex; gap: 8px; width: 60px">${'<span style="width: 12px; height: 12px; border-radius: 50%; background: var(--track)"></span>'.repeat(3)}</span>`;
const flat = (id, inner, h, o = {}) => `<button type="button" id="${id}" class="gh ${o.cls || ''}" onClick="{{ ${h} }}" aria-haspopup="${o.pop || 'menu'}" aria-expanded="${o.exp || 'false'}" aria-label="${o.label}" title="${o.title || o.label}" style="${o.flex || 'flex: none'}; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px 0 8px; border: 0; border-radius: 6px; background: none; color: var(--fg); white-space: nowrap">${inner}</button>`;
const chev = `<span style="flex: none; display: flex; color: var(--muted)">${ic('down', 12)}</span>`;
const lnk = (text, h, o = {}) => `<button type="button" class="lnk" tabindex="${o.tab || '0'}" onClick="{{ ${h} }}" title="${o.title || ''}" style="flex: none; padding: 0; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--link); white-space: nowrap${o.mono ? '; ' + MONO : ''}">${text}</button>`;
const shade = (h, label) => `<button type="button" tabindex="-1" aria-label="${label}" onClick="{{ ${h} }}" style="position: fixed; inset: 0; z-index: 1; padding: 0; border: 0; background: none"></button>`;
const head = (text, tail = '') => `<div style="display: flex; align-items: center; gap: 8px; height: 24px; padding: 0 8px; font-size: 12px; color: var(--muted)"><span style="flex: 1">${text}</span>${tail}</div>`;
const rule = `<div role="separator" style="flex: none; height: 1px; margin: 4px 0; background: var(--edge-pop)"></div>`;

// Where Build and Run work: it follows the tab, or stays at one place.
const places = `
<div style="position: relative; flex: none">
  ${flat('rw-place', `<span style="flex: none; display: flex; color: var(--sec)">${iff('rw.kept', ic('pin', 14))}${iff('rw.follows', ic('folder', 14), 'true')}</span>${iff('rw.hasPlaceName', `<span style="font-family: {{ rw.placeF }}; font-size: {{ rw.placeS }}">{{ rw.place }}</span>`)}${chev}`, 'rw.openPlace', { label: '{{ rw.placeTip }}', exp: '{{ rw.placeExp }}' })}
  ${iff('rw.placeOpen', `${shade('rw.shutPlace', 'Close the places')}
  <div role="menu" data-mo="rwpop" data-mo-in="pop" data-mo-out="pop" id="rw-pop" class="rw-places" aria-label="Where Build and Run work" style="position: absolute; left: 0; top: 32px; z-index: 2; width: 372px; box-sizing: border-box; padding: 4px; ${POP}">
    <button type="button" role="menuitemradio" class="mi" data-rw="1" aria-checked="{{ rw.isFollow }}" onClick="{{ rw.follow }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left"><span style="flex: none; display: flex; width: 14px">${iff('rw.follows', ic('check', 14), 'true')}</span><span style="flex: 1">Follow the Tab</span><span style="font-size: 12px; color: var(--muted)">{{ rw.tabPlace }}</span></button>
    ${rule}
    ${head('Keep one place')}
    ${each('rw.places', 'p', `${placeHead}<button type="button" role="menuitemradio" class="mi" data-rw="1" aria-checked="{{ p.on }}" onClick="{{ p.pick }}" title="{{ p.tip }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left"><span style="flex: none; display: flex; width: 14px">${iff('p.kept', ic('pin', 14))}</span>${iff('p.hasRef', `<span style="flex: none; width: 54px; ${MONO}; font-size: 12px">{{ p.ref }}</span>`, 'true')}<span style="flex: 1; min-width: 0; ${ELL}">{{ p.title }}</span><span style="flex: none; font-size: 12px; color: {{ p.c }}; ${NUM}">{{ p.state }}</span></button>`, 8)}
  </div>`)}
</div>`;

// Build stands on its own: the hammer builds and carries its state as a small mark; the arrow opens what there is to know and choose.
const SUB_OK = `<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M1.6 5.4L4 7.8L8.4 2.6"/></svg>`;
const SUB_BAD = `<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M2.2 2.2L7.8 7.8M7.8 2.2L2.2 7.8"/></svg>`;
const build = `
<div role="group" aria-label="Build" class="rw-g">
  <button type="button" id="rw-build" onClick="{{ rw.build }}" aria-disabled="{{ rw.buildOff }}" aria-label="{{ rw.buildTip }}" title="{{ rw.buildTip }}  \u2318F9" style="position: relative; width: 28px; color: {{ rw.buildC }}">${HAMMER}${iff('rw.bOk', `<span class="rw-sub" data-mo="rwsub:ok" data-mo-in="draw" style="color: var(--ok)">${SUB_OK}</span>`, 'true')}${iff('rw.bBad', `<span class="rw-sub" data-mo="rwsub:bad" data-mo-in="draw" style="color: var(--bad)">${SUB_BAD}</span>`)}</button>
  <button type="button" id="rw-state" onClick="{{ rw.buildMenu }}" aria-haspopup="menu" aria-label="{{ rw.buildSay }}" title="{{ rw.buildSay }}" style="width: 16px">${chev}</button>
  ${iff('rw.bNow', `<span aria-hidden="true" style="position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none"><span class="mo-bar" style="position: absolute; left: 0; bottom: 0; width: 100%; height: 2px; background: var(--accent); transform: scaleX({{ rw.bFrac }})"></span></span>`)}
</div>`;

const runRow = `
<div data-mo="{{ r.mk }}" data-mo-in="row" data-mo-out="row" data-mo-trace class="rw-r" style="display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 4px 0 8px; border-radius: 4px">
  <button type="button" data-rw="1" onClick="{{ r.console }}" title="{{ r.tip }}" style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left">
    ${av('r.who', 16)}<span style="flex: none; width: 54px; font-family: {{ r.f }}; font-size: 12px; color: {{ r.refC }}">{{ r.ref }}</span><span style="min-width: 0; font-weight: {{ r.w }}; ${ELL}">{{ r.name }}</span>${iff('r.debug', `<span title="With the debugger" style="flex: none; display: flex; color: var(--ok)">${ic('bug', 14)}</span>`)}
  </button>
  <span style="flex: none; min-width: 52px; display: flex; justify-content: flex-end; font-size: 12px; color: var(--sec); ${NUM}">{{ r.note }}${iff('r.waits', lnk('Start Now', 'r.now', { tab: '-1', title: 'Go past the limit this once' }))}${iff('r.hasPort', lnk('{{ r.port }}', 'r.open', { tab: '-1', mono: true, title: 'Open localhost{{ r.port }} in the Browser' }))}</span>
  <span style="flex: none; width: 44px; text-align: right; font-size: 12px; color: var(--muted); white-space: nowrap; ${NUM}">{{ r.time }}</span>
  <span style="flex: none; display: flex">${ib('stop', '{{ r.stopTip }}', 'r.stop', { s: 24, cls: 'rw-x', attrs: 'tabindex="-1"' })}${ib('more', 'More Actions', 'r.menu', { s: 24, attrs: 'tabindex="-1" aria-haspopup="menu" data-more="1"' })}</span>
</div>`;

const kind = (v) => `<span style="flex: none; display: flex; color: var(--muted)">${iff(`${v}.iApp`, ic('window', 14))}${iff(`${v}.iWeb`, ic('web', 14))}${iff(`${v}.iAll`, ic('layers', 14))}${iff(`${v}.iTest`, ic('ok', 14))}${iff(`${v}.iFlow`, ic('flow', 14))}${iff(`${v}.iFile`, ic('file', 14))}</span>`;
const confRow = `
<div class="rw-r" style="display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 4px 0 8px; border-radius: 4px">
  <button type="button" data-rw="1" aria-current="{{ c.cur }}" onClick="{{ c.pick }}" title="{{ c.tip }}" style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 26px; padding: 0; border: 0; border-radius: 4px; background: none; color: {{ c.c }}; text-align: left">${kind('c')}<span style="min-width: 0; font-weight: {{ c.w }}; ${ELL}">{{ c.name }}</span>${iff('c.on', `<span title="Chosen" style="flex: none; display: flex; color: var(--sec)">${ic('check', 14)}</span>`)}</button>
  <span class="rw-h" style="flex: none; padding-right: 4px; font-size: 12px; color: var(--muted)">{{ c.note }}</span>
  <span class="rw-a" style="flex: none">${ib('run', 'Run {{ c.name }}', 'c.run', { s: 24, color: 'var(--ok)', attrs: 'tabindex="-1"' })}${ib('bug', 'Debug {{ c.name }}', 'c.debug', { s: 24, attrs: 'tabindex="-1"' })}${ib('more', 'More Actions', 'c.menu', { s: 24, attrs: 'tabindex="-1" aria-haspopup="menu" data-more="1"' })}</span>
</div>`;

const list = `
${shade('rw.shutRun', 'Close the configurations')}
<section role="dialog" data-mo="rwpop" data-mo-in="pop" data-mo-out="pop" id="rw-pop" aria-label="Run/Debug Configurations" style="position: absolute; right: 0; top: 32px; z-index: 2; width: 456px; max-height: calc(100vh - 80px); box-sizing: border-box; display: flex; flex-direction: column; ${POP}">
  <label style="flex: none; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--edge-pop)"><span style="display: flex; color: var(--muted)">${ic('search', 14)}</span><input id="rw-q" value="{{ rw.q }}" onChange="{{ rw.typeQ }}" aria-label="Search configurations and runs" placeholder="Search configurations and runs" style="flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--fg)"></label>
  <div class="scol" style="min-height: 0; overflow-y: auto; padding: 4px">
    ${iff('rw.hasRuns', `<div role="group" aria-label="{{ rw.runHead }}">${head('{{ rw.runHead }}', iff('rw.hasMine', lnk('Stop All of Yours', 'rw.stopMine')))}
    ${iff('rw.hasWait', `<div style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; font-size: 12px; color: var(--sec)"><span style="flex: none; display: flex; color: var(--warn)">${ic('hourglass', 14)}</span><span style="flex: 1">{{ rw.waitSay }}</span>${lnk('Limits', 'rw.limits')}</div>`)}
    <div data-mo="rwruns" data-mo-size>${each('rw.runs', 'r', runRow, 4)}</div></div>${rule}`)}
    ${iff('rw.hasConfs', `<div role="group" aria-label="{{ rw.startIn }}">${head('{{ rw.startIn }}')}${each('rw.confs', 'c', confRow, 4)}</div>`, 'true')}
    ${iff('rw.hasOwn', `<div role="group" aria-label="{{ rw.ownIn }}" style="margin-top: 4px">${head('{{ rw.ownIn }}')}${each('rw.own', 'c', confRow, 2)}</div>`)}
    ${iff('rw.nothing', `<div style="padding: 12px 8px; color: var(--muted)">Nothing has this name</div>`)}
  </div>
  <div style="flex: none; padding: 4px; border-top: 1px solid var(--edge-pop)"><button type="button" class="mi" data-rw="1" onClick="{{ rw.edit }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left"><span style="display: flex; color: var(--muted)">${ic('edit', 14)}</span><span style="flex: 1">Edit Configurations\u2026</span><span style="font-family: -apple-system, system-ui, sans-serif; font-size: 12px; color: var(--muted)">\u2303\u2325\u21e7R</span></button></div>
</section>`;

const run = `
<div role="group" aria-label="Run" class="rw-g rw-w">
  <button type="button" id="rw-conf" onClick="{{ rw.openRun }}" aria-haspopup="dialog" aria-expanded="{{ rw.runExp }}" aria-label="{{ rw.confTip }}" title="{{ rw.confTip }}  \u2303\u2325R" style="flex: 1; min-width: 0; justify-content: flex-start; gap: 6px; padding: 0 8px; color: var(--fg)">
    <span data-mo="rwwho" data-mo-on="swap" data-mo-v="{{ rw.mMark }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px">${iff('rw.mAgent', av('rw.mWho', 16))}${iff('rw.mYou', `<span style="width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 20%, transparent)"></span>`)}${iff('rw.mWait', `<span style="display: flex; color: var(--warn)">${ic('hourglass', 14)}</span>`)}${iff('rw.mIdle', `<span style="box-sizing: border-box; width: 8px; height: 8px; border: 1px solid var(--muted); border-radius: 50%"></span>`, 'true')}</span>
    <span class="rw-t rw-n" style="flex: 1; min-width: 0; text-align: left">{{ rw.conf }}</span>${iff('rw.noSlot', '<span class="rw-gap"></span>', 'true')}${chev}
  </button>
  ${iff('rw.hasSlot', `<button data-mo="rwslot" data-mo-in="fade" type="button" class="rw-slot" onClick="{{ rw.slotGo }}" aria-label="{{ rw.slotTip }}" title="{{ rw.slotTip }}" style="flex: none; width: 46px; font-size: 12px; color: {{ rw.slotC }}; font-family: {{ rw.slotF }}">{{ rw.slot }}</button>`)}
  <span aria-hidden="true" class="rw-d"></span>
  ${iff('rw.again', `<button type="button" id="rw-run" onClick="{{ rw.run }}" aria-disabled="false" aria-label="Rerun" title="Rerun {{ rw.conf }} in {{ rw.where }}  \u2303R" style="flex: none; width: 28px; color: var(--ok)">${ic('rerun')}</button>`)}${iff('rw.first', `<button type="button" id="rw-run" onClick="{{ rw.run }}" aria-disabled="{{ rw.locked }}" aria-label="Run" title="Run {{ rw.conf }} in {{ rw.where }}  \u2303R" style="flex: none; width: 28px; color: {{ rw.runC }}">${ic('run')}</button>`, 'true')}
  <button type="button" id="rw-debug" onClick="{{ rw.debug }}" aria-disabled="{{ rw.locked }}" aria-pressed="{{ rw.debugOn }}" aria-label="Debug" title="Debug {{ rw.conf }} in {{ rw.where }}  \u2303D" style="flex: none; width: 28px; color: {{ rw.debugC }}">${ic('bug')}</button>
  <button type="button" id="rw-stop" class="rw-s" onClick="{{ rw.stop }}" aria-disabled="{{ rw.stopOff }}" aria-label="Stop" title="{{ rw.stopTip }}  \u2318F2" style="flex: none; width: 28px; color: {{ rw.stopC }}">${ic('stop')}</button>
  ${iff('rw.starting', `<span aria-hidden="true" class="rw-sweep"></span>`)}
  ${iff('rw.runOpen', list)}
</div>`;

export const titlebar = iff('rw.bar', `${CSS}
<header aria-label="Title bar" style="position: relative; z-index: 19; flex: none; display: flex; align-items: center; gap: 6px; height: 40px; margin-bottom: -6px; padding: 2px 6px 0 14px; box-sizing: border-box; min-width: 0">
  ${dots}
  ${flat('rw-project', `<span aria-hidden="true" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 4px; background: var(--accent); color: var(--on-accent); font-size: 12px; font-weight: 600">O</span><span style="color: var(--strong)">orders</span>${chev}`, 'rw.project', { label: 'Project orders' })}${barRepo}
  ${flat('rw-branch', `<span style="flex: none; display: flex; color: var(--sec)">${ic('branch', 14)}</span><span class="rw-t" style="min-width: 0">{{ rw.branch }}</span>${chev}`, 'rw.branchMenu', { cls: 'rw-branch', flex: 'flex: 0 1 auto; min-width: 60px', label: 'Branch {{ rw.branch }}' })}
  ${grow}
  <div role="toolbar" aria-label="Build and run" style="flex: none; display: flex; align-items: center; gap: 6px">
    ${iff('rw.hasMore', `<button type="button" id="rw-more" class="gh rw-more" onClick="{{ rw.openMore }}" aria-haspopup="dialog" aria-expanded="{{ rw.runExp }}" aria-label="{{ rw.moreTip }}" title="{{ rw.moreTip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: none; font-size: 12px; color: var(--sec); ${NUM}"><span aria-hidden="true" style="width: 6px; height: 6px; border-radius: 50%; background: var(--ok)"></span>{{ rw.more }}</button>`)}
    ${places}
    ${build}
    ${run}
  </div>
  ${ib('search', 'Search Everywhere', 'rw.search', { s: 28, title: 'Search Everywhere  \u21e7\u21e7', color: 'var(--sec)' })}
</header>`);

// The Run and Build tool windows, as far as the title bar opens them.
export const runWindow = iff('rw.win', `
<section aria-label="{{ rw.w.title }}" data-mo="rwwin" data-mo-in="panel" data-mo-out="panel" data-mo-at="bottom" id="rw-win" style="flex: none; height: 212px; display: flex; flex-direction: column; background: var(--island); border-radius: 10px; overflow: hidden">
  <header style="flex: none; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 6px 0 12px; border-bottom: 1px solid var(--line)">
    <h2 style="flex: none; margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ rw.w.title }}</h2>
    <span style="flex: none; font-family: {{ rw.w.f }}; font-size: 12px; color: var(--sec)">{{ rw.w.ref }}</span><span style="flex: none; color: var(--fg)">{{ rw.w.name }}</span>
    <span style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted)">${av('rw.w.who', 16)}<span style="min-width: 0; ${ELL}">{{ rw.w.say }}</span></span>
    ${iff('rw.w.hasAct', btn('{{ rw.w.act }}', 'rw.w.go', { title: '{{ rw.w.actTip }}' }))}
    ${iff('rw.w.canStop', ib('stop', 'Stop', 'rw.w.stop', { color: 'var(--bad)' }))}
    ${ib('minus', 'Hide', 'rw.w.hide')}
  </header>
  <div class="scol" style="flex: 1; min-height: 0; overflow: auto; padding: 6px 0; display: flex; flex-direction: column">
    ${iff('rw.w.hasErrors', `<div style="flex: none; display: flex; flex-direction: column; margin-bottom: 6px; padding-bottom: 6px; border-bottom: 1px solid var(--line)">${each('rw.w.errors', 'e', `<button type="button" class="row" onClick="{{ e.go }}" style="display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 12px; border: 0; background: none; color: var(--fg); text-align: left"><span style="flex: none; display: flex; color: var(--bad)">${ic('fail', 14)}</span><span style="min-width: 0; ${ELL}">{{ e.text }}</span><span style="flex: none; ${MONO}; font-size: 12px; color: var(--link)">{{ e.at }}</span></button>`, 2)}</div>`)}
    ${each('rw.w.lines', 'l', `<div style="padding: 0 12px; ${MONO}; font-size: 12px; line-height: 20px; white-space: pre; color: {{ l.c }}">{{ l.t }}</div>`, 5)}
  </div>
</section>`);
