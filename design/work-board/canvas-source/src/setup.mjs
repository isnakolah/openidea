import { ic, btn, pri, ghost, ib, grow, iff, each, MONO, ELL } from './ui.mjs';
import { viewbar, board } from './board.mjs';

// Making an existing project a factory, on the Work tab itself: one button, then the board fills while the project is
// read, with what was found above it. The same page goes on as the running board. Shown only when an artboard sets `suAt`.
const NUM = 'font-variant-numeric: tabular-nums';
const CSS = `<style>
.su-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(max(256px,30%),1fr));column-gap:8px}
.su-c .su-v{opacity:0}.su-c:hover .su-v,.su-c:focus-visible .su-v,.su-c[aria-expanded="true"] .su-v{opacity:1}
.su-c[aria-expanded="true"]{background:var(--tb-hover)}
@keyframes su-in{from{opacity:0}}
.su-in{animation:su-in 140ms cubic-bezier(.2,0,0,1)}
@media (max-width:620px){.su-setnav{display:none!important}}
@media (prefers-reduced-motion:reduce){.su-in{animation:none}}
</style>`;
const ICONS = { iOk: ['check', 'var(--ok)'], iWarn: ['warn', 'var(--warn)'], iFail: ['fail', 'var(--bad)'], iTicket: ['ticket', 'var(--info)'], iBranch: ['branch', 'var(--muted)'], iPr: ['pr', 'var(--pr)'], iTalk: ['spark', 'var(--muted)'], iChat: ['chat', 'var(--muted)'], iFile: ['file', 'var(--muted)'], iFolder: ['folder', 'var(--muted)'], iLock: ['lock', 'var(--muted)'], iRun: ['run', 'var(--muted)'], iCommit: ['commit', 'var(--muted)'], iHost: ['window', 'var(--muted)'] };
const icon = (v) => `<span aria-hidden="true" style="flex: none; display: flex; width: 14px">${Object.entries(ICONS).map(([k, [n, c]]) => iff(`${v}.${k}`, `<span style="display: flex; color: ${c}">${ic(n, 14)}</span>`)).join('')}</span>`;
const spin = `<span aria-hidden="true" class="live" style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--info)"></span>`;
const keys = (k) => `<span aria-hidden="true" style="font-family: -apple-system, system-ui, sans-serif; font-size: 12px; opacity: .75">${k}</span>`;
const idd = (html, id) => html.replace('<button type="button"', `<button type="button" id="${id}"`);

/* ---------- before it starts ---------- */
const start = `
<section aria-label="Make orders a factory" style="flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: center; padding: 0 24px">
  <div style="flex: 0 1 200px"></div>
  <div style="flex: none; width: 440px; max-width: 100%; display: flex; flex-direction: column">
    <h1 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Make orders a factory</h1>
    <p style="margin: 2px 0 12px; color: var(--sec); text-wrap: pretty">A team of agents reads the project and shows you a plan. Reading changes nothing, and nobody starts before you say so.</p>
    <div style="display: flex; align-items: center; gap: 8px">${idd(pri(`{{ su.begin }}${keys('\u2318\u21b5')}`, 'su.go', { h: 28, px: 16 }), 'su-begin')}${iff('su.hasAlt', ghost('{{ su.alt }}', 'su.altGo', { h: 28 }))}</div>
    <ul aria-label="What is here" style="margin: 16px 0 0; padding: 8px 0 0; list-style: none; border-top: 1px solid var(--line)">
      ${each('su.here', 'h', `<li style="display: flex; align-items: flex-start; gap: 8px; padding: 4px 0">${icon('h').replace('display: flex; width', 'display: flex; padding-top: 2px; width')}<span style="flex: 1; min-width: 0; color: {{ h.c }}; text-wrap: pretty">{{ h.text }}${iff('h.hasMore', `<span style="display: block; font-size: 12px; line-height: 17px; color: var(--sec)">{{ h.more }}</span>`)}</span>${iff('h.hasAct', `<button type="button" class="lnk" onClick="{{ h.run }}" style="flex: none; padding: 0; border: 0; border-radius: 4px; background: none; font-size: 12px; line-height: 18px; color: var(--link)">{{ h.act }}</button>`)}</li>`, 4)}
    </ul>
  </div>
</section>`;

/* ---------- what was found: one line of buttons per fact, each corrected where it stands ---------- */
const cell = `
<button type="button" class="row su-c" id="{{ f.dom }}" data-su-cell="{{ f.i }}" onClick="{{ f.open }}" aria-haspopup="{{ f.pop }}" aria-expanded="{{ f.exp }}" aria-label="{{ f.say }}" title="{{ f.say }}" style="position: relative; min-width: 0; display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 4px 0 6px; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left">
  <span style="flex: none; width: 82px; font-size: 12px; color: var(--muted)">{{ f.name }}</span>
  ${iff('f.waits', `<span class="shim" aria-hidden="true" style="width: {{ f.w }}; height: 8px; border-radius: 3px"></span>`)}
  ${iff('f.known', `<span class="su-in" style="min-width: 0; font-family: {{ f.font }}; font-size: {{ f.size }}; ${ELL}">{{ f.value }}</span>${iff('f.hasMeta', `<span class="su-in" style="flex: 0 100 auto; min-width: 0; display: flex; align-items: center; gap: 3px; font-size: 12px; color: {{ f.metaC }}; ${NUM}">${iff('f.ok', `<span aria-hidden="true" style="display: flex; color: var(--ok)">${ic('check', 12)}</span>`)}${iff('f.busy', spin)}<span style="min-width: 0; ${ELL}">{{ f.meta }}</span></span>`)}`, 'true')}
  <span aria-hidden="true" class="su-v" style="position: absolute; right: 4px; top: 5px; padding: 2px; border-radius: 3px; display: flex; background: var(--island); color: var(--muted)">${ic('down', 12)}</span>
</button>`;
const facts = `<div role="group" aria-label="What was found" class="su-grid" style="padding: 0 8px 8px 6px">${each('su.groups', 'g', `<div style="min-width: 0; display: grid; align-content: start">${each('g.facts', 'f', cell, 3)}</div>`, 3)}</div>`;

const band = `
<section aria-label="{{ su.title }}" style="position: relative; flex: none; border-bottom: 1px solid var(--line)">
  <header style="display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 12px">
    ${iff('su.reading', spin)}
    <h1 style="flex: none; margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ su.title }}</h1>
    <span role="status" title="{{ su.sub }}" style="min-width: 0; font-size: 12px; color: var(--sec); ${NUM}; ${ELL}">{{ su.sub }}</span>
    ${grow}
    ${iff('su.noLead', ghost('Ask the Lead', 'su.showLead', { h: 28, icon: 'spark' }))}
    ${iff('su.canMore', ib('more', 'More Actions', 'su.more', { s: 28, attrs: 'aria-haspopup="menu"' }))}
    ${iff('su.reading', idd(btn('Stop', 'su.stop', { h: 28, px: 16, title: 'What was read is kept' }), 'su-stop'))}
    ${iff('su.stopped', idd(pri('Go On', 'su.resume', { h: 28, px: 16 }), 'su-resume'))}
    ${iff('su.ready', idd(pri(`{{ su.start }}${keys('\u2318\u21b5')}`, 'su.go', { h: 28, px: 16, title: '{{ su.startTip }}' }), 'su-go'))}
  </header>
  ${facts}
  ${iff('su.reading', `<span role="progressbar" aria-label="Reading orders" aria-valuenow="{{ su.pctN }}" style="position: absolute; left: 0; right: 0; bottom: -1px; height: 2px"><span style="display: block; width: {{ su.pct }}; height: 2px; background: var(--accent); transition: width .2s"></span></span>`)}
</section>`;

// For the first day the board says what was done, and offers the way back.
const strip = `
<section aria-label="The start" style="flex: none; border-bottom: 1px solid var(--line)">
  <div style="display: flex; align-items: center; gap: 4px; height: 34px; padding: 0 8px 0 12px">
    <span role="status" style="min-width: 0; margin-right: 4px; font-size: 12px; color: var(--sec); ${ELL}">{{ su.sub }}</span>
    ${grow}
    ${idd(ghost('What Was Found', 'su.found', { attrs: 'aria-expanded="{{ su.foundExp }}"', tail: 'down' }), 'su-found')}
    ${ghost('Undo the Start\u2026', 'su.undoAsk', { attrs: 'id="su-undo" aria-haspopup="dialog"' })}
    ${ib('close', 'Dismiss', 'su.hideStrip')}
  </div>
  ${iff('su.foundOpen', facts)}
</section>`;

/* ---------- one fact or one card, where it stands: where it comes from, and what to do about it ---------- */
const pop = iff('su.pop.open', `
<button type="button" tabindex="-1" aria-label="Close" onClick="{{ su.pop.close }}" style="position: fixed; inset: 0; z-index: 18; padding: 0; border: 0; background: none"></button>
<section role="dialog" id="su-pop" aria-label="{{ su.pop.title }}" style="position: fixed; left: {{ su.pop.x }}; top: {{ su.pop.y }}; z-index: 19; width: 392px; max-width: calc(100vw - 16px); box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; padding: 8px 12px 12px; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
  <div style="display: flex; align-items: center; gap: 8px; height: 24px; margin-right: -4px"><strong style="min-width: 0; font-weight: 600; color: var(--strong); ${ELL}">{{ su.pop.title }}</strong>${grow}${ib('close', 'Close', 'su.pop.close')}</div>
  ${iff('su.pop.hasSay', `<p style="margin: 0; font-size: 12px; line-height: 17px; color: var(--sec); text-wrap: pretty">{{ su.pop.say }}</p>`)}
  ${iff('su.pop.hasInput', `<input id="su-in" value="{{ su.pop.draft }}" onChange="{{ su.pop.type }}" onKeyDown="{{ su.pop.enter }}" aria-label="{{ su.pop.label }}" placeholder="{{ su.pop.label }}" autocomplete="off" spellcheck="false" style="width: 100%; height: 28px; box-sizing: border-box; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); ${MONO}; font-size: 12px">`)}
  <ul style="margin: 0; padding: 0; list-style: none">${each('su.pop.rows', 'r', `<li style="display: flex; align-items: center; gap: 8px; min-height: 26px">${icon('r')}<span title="{{ r.text }}" style="flex: 1; min-width: 0; font-family: {{ r.font }}; font-size: {{ r.size }}; ${ELL}">{{ r.text }}</span><span style="flex: none; font-size: 12px; color: {{ r.metaC }}; ${NUM}">{{ r.meta }}</span>${iff('r.hasX', `<button type="button" class="ib" onClick="{{ r.x }}" aria-label="{{ r.xTip }}" title="{{ r.xTip }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button>`)}</li>`, 3)}</ul>
  ${iff('su.pop.hasActs', `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px">${each('su.pop.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'))}`, 2)}</div>`)}
</section>`);

const undo = iff('su.asking', `
<div style="position: fixed; inset: 0; z-index: 30; display: flex; align-items: flex-start; justify-content: center; padding-top: 22vh">
  <section role="dialog" aria-modal="true" id="su-ask" aria-label="Undo the start?" style="width: 440px; box-sizing: border-box; display: flex; flex-direction: column; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
    <h2 style="margin: 0; padding: 14px 16px 8px; font-size: 13px; font-weight: 600; color: var(--strong)">Undo the start?</h2>
    <dl style="margin: 0; padding: 0 16px 12px; display: grid; grid-template-columns: 64px 1fr; gap: 8px 8px; line-height: 18px"><dt style="color: var(--muted)">Removed</dt><dd style="margin: 0">The folder <code style="${MONO}; font-size: 12px">.openidea/factory</code>, the team\u2019s copy of the project, and what it wrote there for {{ su.first }}</dd><dt style="color: var(--muted)">Stays</dt><dd style="margin: 0">Your files, branches and tickets, and what was found</dd></dl>
    <footer style="display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px 14px">${idd(btn('Cancel', 'su.undoNo', { h: 28, px: 16 }), 'su-no')}${pri('Undo the Start', 'su.undoYes', { h: 28, px: 16 })}</footer>
  </section>
</div>`);

/* ---------- how one gets here: a command in Search Everywhere, or the button in Settings ---------- */
const find = iff('su.finding', `
<div role="presentation" onClick="{{ su.findShut }}" style="position: fixed; inset: 0; z-index: 30; display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh">
  <section role="dialog" aria-modal="true" id="su-find" aria-label="Search Everywhere" onClick="{{ su.hold }}" style="width: min(640px, calc(100vw - 48px)); box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
    <div role="tablist" aria-label="What to search" style="display: flex; align-items: center; gap: 2px; height: 36px; padding: 0 8px">
      ${each('su.findTabs', 't', `<span role="tab" aria-selected="{{ t.on }}" style="display: flex; align-items: center; height: 24px; padding: 0 8px; border-radius: 4px; background: {{ t.bg }}; font-size: 12px; color: {{ t.fg }}">{{ t.label }}</span>`, 6)}
    </div>
    <label style="display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line)"><span aria-hidden="true" style="display: flex; color: var(--muted)">${ic('search')}</span><input id="su-q" aria-label="Search Everywhere" value="{{ su.q }}" onChange="{{ su.typeQ }}" placeholder="Type a name or a command" autocomplete="off" style="flex: 1; min-width: 0; height: 28px; padding: 0; border: 0; outline: none; background: none; color: var(--strong)"></label>
    <ul role="listbox" aria-label="Results" style="margin: 0; padding: 4px; list-style: none; display: flex; flex-direction: column">
      ${each('su.hits', 'h', `${iff('h.head', `<li role="presentation" style="padding: 6px 8px 2px; font-size: 11px; color: var(--muted)">{{ h.group }}</li>`)}
      <li role="option" id="{{ h.dom }}" aria-selected="{{ h.on }}" onClick="{{ h.run }}" onMouseDown="{{ h.aim }}" style="display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border-radius: 4px; background: {{ h.bg }}; cursor: default"><span aria-hidden="true" style="flex: none; display: flex; color: {{ h.ic }}">${iff('h.iBoard', ic('board'))}${iff('h.iPlus', ic('plus'))}${iff('h.iGear', ic('gear'))}${iff('h.iFile', ic('file'))}</span><span style="min-width: 0; color: var(--strong); ${ELL}">{{ h.label }}</span><span style="min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ h.note }}</span>${grow}<span style="flex: none; font-size: 12px; color: var(--muted)">{{ h.where }}</span></li>`, 4)}
      ${iff('su.noHits', `<li role="presentation" style="padding: 10px 8px; color: var(--muted)">Nothing found</li>`)}
    </ul>
  </section>
</div>`);

const settings = iff('su.setting', `
<div role="presentation" onClick="{{ su.setShut }}" style="position: fixed; inset: 0; z-index: 30; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, .32)">
  <section role="dialog" aria-modal="true" id="su-set" aria-label="Settings" onClick="{{ su.hold }}" style="width: min(720px, calc(100vw - 48px)); height: min(420px, calc(100vh - 96px)); box-sizing: border-box; display: flex; overflow: hidden; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
    <nav aria-label="Settings pages" class="su-setnav" style="flex: none; width: 184px; box-sizing: border-box; display: flex; flex-direction: column; gap: 1px; padding: 12px 8px; border-right: 1px solid var(--line)">
      <span style="padding: 0 8px 8px; font-weight: 600; color: var(--strong)">Settings</span>
      ${each('su.setPages', 'p', `<span aria-current="{{ p.cur }}" style="display: flex; align-items: center; height: 26px; padding: 0 8px; border-radius: 4px; background: {{ p.bg }}; color: {{ p.fg }}; ${ELL}">{{ p.label }}</span>`, 7)}
    </nav>
    <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 12px 16px 16px">
      <header style="display: flex; align-items: center; gap: 8px; min-height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Software Factory</h2>${grow}${ib('close', 'Close', 'su.setShut', { s: 24, title: 'Close  Esc' })}</header>
      <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px">
        <span style="display: flex; color: var(--muted)">${ic('folder')}</span><span style="font-weight: 600; color: var(--strong)">orders</span><span style="color: var(--muted)">Not a factory</span>${grow}${idd(pri('Make It a Factory', 'su.make', { h: 28, px: 16 }), 'su-make')}
      </div>
      <p style="margin: 8px 0 0; font-size: 12px; color: var(--muted); text-wrap: pretty">A team of agents reads the project and shows you a plan on the Work tab. Nothing changes before you start.</p>
      <p style="margin: auto 0 0; font-size: 12px; color: var(--muted); text-wrap: pretty">Also in Search Everywhere: press Shift twice and type factory.</p>
    </div>
  </section>
</div>`);

export const setup = iff('su.on', `${CSS}
${iff('su.isStart', start)}
${iff('su.isPlan', `${band}${board}`)}
${iff('su.isOn', `${viewbar}${iff('su.hasStrip', strip)}${board}`)}
${pop}${undo}${find}${settings}`);
