import { mark } from './motion.mjs';
import { ic, btn, pri, ghost, ib, grow, av, iff, each, rich, MONO, ELL } from './ui.mjs';

export const NUM = 'font-variant-numeric: tabular-nums';
const SMALL = 'font-size: 12px; color: var(--muted)';
export const icons = (v, map, s = 14) => Object.entries(map).map(([k, n]) => iff(`${v}.${k}`, ic(n, s))).join('');

// The head of every section: its name, one fact, and what can be done to all of it.
export const pageHead = (title, fact, acts = '') => `<header style="display: flex; align-items: center; gap: 8px; min-height: 28px"><h1 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong); white-space: nowrap">${title}</h1><span style="min-width: 0; ${SMALL}; ${ELL}">${fact}</span>${grow}${acts}</header>`;
export const partHead = (title, fact = '', acts = '') => `<div style="display: flex; align-items: center; gap: 8px; height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong); white-space: nowrap">${title}</h2>${fact ? `<span style="min-width: 0; ${SMALL}; ${ELL}">${fact}</span>` : ''}${acts ? grow + acts : ''}</div>`;
const link = (text, h) => `<button type="button" class="lnk" onClick="{{ ${h} }}" style="flex: none; padding: 0 2px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--link)">${text}</button>`;
const mono = (t, c = 'var(--fg)') => `<code style="${MONO}; font-size: 12px; color: ${c}">${t}</code>`;

// A table: one grid for its head and its rows, so the columns always line up. `cols` is [name, width, right?].
const table = (label, cols, list, as, cells, o = {}) => {
  const g = `display: grid; grid-template-columns: ${cols.map((c) => c[1]).join(' ')}; align-items: center; column-gap: ${o.gap || 12}px; padding: 0 ${o.pad ?? 6}px`;
  const align = (i) => (cols[i][2] ? 'text-align: right; ' : '');
  return `<div role="table" aria-label="${label}" style="display: flex; flex-direction: column">
    <div role="row" style="${g}; height: 24px; ${SMALL}; border-bottom: 1px solid var(--line)">${cols.map((c, i) => `<span role="columnheader" style="${align(i)}white-space: nowrap">${c[0]}</span>`).join('')}</div>
    ${each(list, as, `<div role="row" class="row" ${o.tip ? `title="{{ ${as}.tip }}"` : ''} style="${g}; min-height: ${o.h || 26}px; ${o.line === false ? '' : 'border-bottom: 1px solid var(--line); '}${o.row || ''}">${cells.map((c, i) => `<span role="cell" style="${align(i)}min-width: 0; ${cols[i][2] ? NUM + '; white-space: nowrap' : ELL}">${c}</span>`).join('')}</div>`, 5)}
  </div>`;
};
const taskLink = (v) => `<button type="button" class="lnk" onClick="{{ ${v}.open }}" title="{{ ${v}.title }}" style="max-width: 100%; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left; vertical-align: middle; ${ELL}"><span style="${MONO}; font-size: 12px; color: var(--link)">{{ ${v}.ref }}</span> {{ ${v}.title }}</button>`;
const small = (label, h, o = {}) => ghost(label, h, Object.assign({ h: 22, px: 6 }, o));

/* ---------- limits and use ---------- */
const bar = `<span aria-hidden="true" style="position: relative; display: flex; gap: 2px; height: 6px; border-radius: 2px; background: {{ r.track }}">${iff('r.hasBar', `${iff('r.hasSplit', `<span style="flex: none; width: {{ r.wIde }}; border-radius: 2px; background: var(--counter)"></span>`)}<span style="flex: none; width: {{ r.wApp }}; border-radius: 2px; background: {{ r.c }}"></span><span style="flex: none; width: {{ r.wHeld }}; border-radius: 2px; background: repeating-linear-gradient(135deg, {{ r.c }} 0 2px, transparent 2px 4px)"></span>`, 'true')}${iff('r.hasPeak', `<span style="position: absolute; left: {{ r.peakAt }}; top: -3px; width: 1.5px; height: 12px; background: var(--strong)"></span>`)}</span>`;
const legend = `<span style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 14px; font-size: 11px; color: var(--muted)"><span title="The IDE itself: editor, language servers and agents" style="flex: none; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap"><span aria-hidden="true" style="width: 8px; height: 6px; border-radius: 2px; background: var(--counter)"></span>IDE</span><span title="The project being built: its builds, tests and what runs" style="flex: none; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap"><span aria-hidden="true" style="width: 8px; height: 6px; border-radius: 2px; background: var(--info)"></span>orders</span><span title="Held for work that has started" style="flex: none; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap"><span aria-hidden="true" style="width: 10px; height: 6px; border-radius: 2px; background: repeating-linear-gradient(135deg, var(--info) 0 2px, transparent 2px 4px)"></span>reserved</span><span title="The peak today, or the even pace of a plan" style="flex: none; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap"><span aria-hidden="true" style="width: 1.5px; height: 10px; background: var(--strong)"></span>peak</span></span>`;
const drop = (text, h, label, w = '100%') => `<button type="button" class="drop" onClick="{{ ${h} }}" aria-haspopup="menu" aria-label="{{ ${label} }}" title="{{ ${label} }}" style="display: flex; align-items: center; justify-content: space-between; gap: 4px; width: ${w}; max-width: 100%; height: 22px; box-sizing: border-box; padding: 0 3px 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; text-align: left"><span style="min-width: 0; ${ELL}">{{ ${text} }}</span><span style="flex: none; display: flex; color: var(--muted)">${ic('down', 12)}</span></button>`;
const limits = `
<div id="flim" onKeyDown="{{ fac.limKey }}" style="display: contents">
${pageHead('Limits and use', 'New starts wait at a limit. Nothing that runs is stopped.', `${iff('fac.lshow', `<button type="button" id="flim-edit" class="btn" onClick="{{ fac.change }}" title="Change the limits, here" style="flex: none; height: 24px; padding: 0 10px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap">Edit</button>`, 'true')}${iff('fac.ledit', `${btn('Cancel', 'fac.cancelLimits', { title: 'Cancel  Esc' })}<button type="button" class="pri" onClick="{{ fac.saveLimits }}" aria-disabled="{{ fac.limOff }}" title="Save  \u21b5" style="flex: none; height: 24px; padding: 0 12px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent); opacity: {{ fac.limOp }}; white-space: nowrap">Save</button>`)}`)}
<div class="fwide" style="display: flex; flex-direction: column; gap: 4px">
  ${table('What is in use', [['In use now', '168px'], ['', 'minmax(72px, 1fr)'], ['In use', '68px', 1], ['IDE', '32px', 1], ['orders', '44px', 1], ['Reserved', '60px', 1], ['Peak today', '72px', 1], ['Limit', '112px', 1]], 'fac.res', 'r', [
    `{{ r.name }}${iff('r.hasNote', `<span style="margin-left: 8px; font-size: 12px; color: var(--warn)">{{ r.note }}</span>`)}${iff('r.hasSub', `<span style="margin-left: 8px; ${SMALL}">{{ r.sub }}</span>`)}`,
    bar, `<span style="color: var(--strong)">{{ r.used }}</span>`, `<span style="color: var(--sec)">{{ r.ide }}</span>`, `<span style="color: var(--sec)">{{ r.app }}</span>`, `<span style="color: var(--sec)">{{ r.held }}</span>`, `<span style="color: var(--sec)">{{ r.peak }}</span>`, `${iff('r.lshow', `<span style="color: {{ r.limitC }}">{{ r.limit }}</span>`, 'true')}${iff('r.num', `<span style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; vertical-align: middle"><input aria-label="{{ r.inLabel }}" aria-invalid="{{ r.invalid }}" title="{{ r.inTip }}" value="{{ r.val }}" onChange="{{ r.type }}" placeholder="None" inputmode="decimal" style="width: 52px; height: 22px; box-sizing: border-box; padding: 0 6px; border: 1px solid {{ r.edge }}; border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; text-align: right; outline-offset: -1px"><span style="min-width: 36px; text-align: left; ${SMALL}">{{ r.unit }}</span></span>`)}${iff('r.pick', `<span style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; vertical-align: middle">${drop('r.val', 'r.pickLimit', 'r.pickLabel', '52px')}<span style="min-width: 36px"></span></span>`)}`,
  ], { h: 25, tip: true, line: false, row: 'box-shadow: inset 0 1px 0 {{ r.top }}' })}
  <div class="fleg" style="padding: 2px 6px 0">${legend}</div>
</div>
<div class="fcols">
  <div style="display: flex; flex-direction: column; gap: 8px"><section>
    ${partHead('What uses it', '', iff('fac.canClean', btn('Clean Up\u2026', 'fac.clean', { title: 'Give back the disk of build caches and finished work' }), 'true'))}
    ${table('What uses it', [['Where', 'minmax(0, 1fr)'], ['Cores', '36px', 1], ['Memory', '50px', 1], ['Disk', '50px', 1]], 'fac.trees', 'w', [
      `<span style="display: flex; align-items: center; gap: 6px; padding-left: {{ w.indent }}">${iff('w.isTree', av('w.who', 16), 'true')}${iff('w.isIde', `<span style="flex: none; display: flex; justify-content: center; width: 16px; color: var(--sec)">${ic('window', 14)}</span>`)}${iff('w.isApp', `<span style="flex: none; display: flex; justify-content: center; width: 16px; color: var(--sec)">${ic('folder', 14)}</span>`)}<span style="flex: none; font-family: {{ w.font }}; font-size: 12px; font-weight: {{ w.w }}">{{ w.name }}</span><span style="min-width: 0; ${SMALL}; ${ELL}">{{ w.what }}</span></span>`,
      `<span style="color: {{ w.nc }}">{{ w.cpu }}</span>`, `<span style="color: {{ w.nc }}">{{ w.mem }}</span>`, `<span style="color: {{ w.nc }}">{{ w.disk }}</span>`,
    ], { h: 25, line: false })}
  </section>
  <section>
    ${partHead('Finished tasks')}
    ${table('Cost of finished tasks', [['Task', 'minmax(0, 1fr)'], ['Version', '46px', 1], ['Cost', '60px', 1]], 'fac.costs', 't', [taskLink('t'), `<span style="color: var(--sec)">{{ t.v }}</span>`, `<span title="{{ t.tip }}" style="color: {{ t.c }}">{{ t.usd }}</span>`], { h: 25, line: false })}
  </section>
  </div>
  <div style="display: flex; flex-direction: column; gap: 8px">
  <section>
    ${partHead('By day')}
    ${table('Use by day', [['Day', '40px'], ['', 'minmax(40px, 1fr)'], ['Spend', '52px', 1], ['Cores', '40px', 1], ['Memory', '50px', 1]], 'fac.days', 'd', [
      '{{ d.day }}', `<span aria-hidden="true" style="display: block; height: 6px"><span style="display: block; width: {{ d.w }}; height: 6px; border-radius: 2px; background: {{ d.c }}"></span></span>`, '{{ d.usd }}', `<span style="color: var(--sec)">{{ d.cpu }}</span>`, `<span style="color: var(--sec)">{{ d.mem }}</span>`,
    ], { h: 25, line: false })}
  </section>
  <section>
    ${partHead('Record')}
    <ul style="margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line)">${each('fac.record', 'r', `<li>
      ${iff('r.one', `<div class="row" style="display: flex; align-items: center; gap: 8px; min-height: 25px; padding: 0 6px"><span style="flex: none; width: 34px; ${SMALL}; ${NUM}">{{ r.at }}</span><span style="flex: none; display: flex; color: {{ r.c }}">${icons('r', { iRun: 'run', iWarn: 'warn', iTrash: 'trash', iEdit: 'edit', iUp: 'gauge' }, 14)}</span><span title="{{ r.text }}" style="flex: 1; min-width: 0; ${ELL}">${rich('r.parts')}</span><span style="flex: none; ${SMALL}">{{ r.end }}</span></div>`, 'true')}
      ${iff('r.many', `<button type="button" class="row" onClick="{{ r.flip }}" aria-expanded="{{ r.exp }}" style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 25px; padding: 0 6px; border: 0; border-radius: 4px; background: none; text-align: left"><span style="flex: none; width: 34px; ${SMALL}; ${NUM}">{{ r.at }}</span><span style="flex: none; display: flex; color: {{ r.c }}">${icons('r', { iRun: 'run', iWarn: 'warn', iTrash: 'trash', iEdit: 'edit', iUp: 'gauge' }, 14)}</span><span style="flex: 1; min-width: 0; ${ELL}">{{ r.text }}</span><span style="flex: none; ${SMALL}">{{ r.end }}</span><span style="flex: none; display: flex; color: var(--muted)">${iff('r.isOpen', ic('down', 12))}${iff('r.isShut', ic('right', 12), 'true')}</span></button>
        ${each('r.rows', 'q', `<div style="display: flex; align-items: center; gap: 8px; min-height: 22px; padding: 0 6px 0 48px; font-size: 12px"><span style="flex: none; width: 34px; color: var(--muted); ${NUM}">{{ q.at }}</span><span style="min-width: 0; color: var(--sec); ${ELL}">${rich('q.parts')}</span></div>`, 0)}`)}
    </li>`, 7)}</ul>
  </section>
  </div>
</div>
</div>`;

/* ---------- team and delegation ---------- */
const lines = (list, icon, c) => `<ul style="margin: 0; padding: 0 6px; list-style: none">${each(list, 'l', `<li style="display: flex; align-items: center; gap: 8px; min-height: 24px"><span style="flex: none; display: flex; color: ${c}">${ic(icon, 14)}</span><span style="min-width: 0; ${ELL}">{{ l.t }}</span></li>`, 5)}</ul>`;
const field = (label, v, h, css = '') => `<input aria-label="${label}" value="{{ ${v} }}" onChange="{{ ${h} }}" spellcheck="false" style="width: 100%; max-width: 460px; height: 22px; box-sizing: border-box; padding: 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; outline-offset: -1px; ${css}">`;
const either = (shown, edited) => `${iff('fac.show', shown, 'true')}${iff('fac.edit', edited)}`;
const team = `
<div id="fteam" onKeyDown="{{ fac.editKey }}" style="display: contents">
${pageHead('Team and delegation', '', either(
  `<button type="button" id="fteam-edit" class="btn" onClick="{{ fac.startEdit }}" title="Change the team and what the Lead may decide, here" style="flex: none; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap">Edit</button>`,
  `<span style="min-width: 0; ${SMALL}; ${ELL}">Work that runs finishes on the model it started with</span>${btn('Cancel', 'fac.cancelEdit', { title: 'Cancel  Esc' })}<button type="button" class="pri" onClick="{{ fac.saveEdit }}" aria-disabled="{{ fac.saveOff }}" title="Save  \u2318\u21b5" style="flex: none; height: 24px; padding: 0 12px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent); opacity: {{ fac.saveOp }}; white-space: nowrap">Save</button>`))}
${table('Team', [['Role', '110px'], ['At once', '52px'], ['Model', '116px'], ['Effort', '92px'], ['If it is not available', '140px'], ['Works on', 'minmax(0, 1fr)']], 'fac.team', 'm', [
  `<span style="display: flex; align-items: center; gap: 8px">${av('m.who', 18)}<span style="font-weight: 600; color: var(--strong)">{{ m.name }}</span></span>`,
  `${iff('m.fixCount', `<span style="padding-left: 8px; ${NUM}">{{ m.count }}</span>`, 'true')}${iff('m.canCount', drop('m.count', 'm.pickCount', 'm.countLabel'))}`,
  `${iff('m.show', `<span style="padding-left: 8px">{{ m.model }}</span>`, 'true')}${iff('m.edit', drop('m.model', 'm.pickModel', 'm.modelLabel'))}`,
  `${iff('m.show', `<span style="padding-left: 8px; color: var(--sec)">{{ m.effort }}</span>`, 'true')}${iff('m.edit', drop('m.effort', 'm.pickEffort', 'm.effortLabel'))}`,
  `${iff('m.show', `<span style="padding-left: 8px; color: var(--sec)">{{ m.alt }}</span>`, 'true')}${iff('m.edit', drop('m.alt', 'm.pickAlt', 'm.altLabel'))}`,
  `<span style="color: {{ m.onC }}">${rich('m.on')}</span>`,
], { h: 28 })}
<section>
  ${partHead('What you delegated to the Lead')}
  <dl style="display: grid; grid-template-columns: 90px minmax(0, 1fr); align-items: center; gap: 4px 12px; margin: 2px 0 0; padding: 0 6px">
    <dt style="color: var(--muted)">Goal</dt><dd style="margin: 0; min-width: 0; min-height: 22px; display: flex; align-items: center">${either(`<span style="min-width: 0; ${ELL}">{{ fac.terms.goal }}</span>`, field('Goal', 'fac.terms.goal', 'fac.typeGoal', 'border-color: {{ fac.goalEdge }}'))}</dd>
    <dt style="color: var(--muted)">May change</dt><dd style="margin: 0; min-width: 0; min-height: 22px; display: flex; align-items: center">${either(`<span style="min-width: 0; ${ELL}">${mono('{{ fac.terms.areas }}')}</span>`, field('May change', 'fac.terms.areas', 'fac.typeAreas', `${MONO}; font-size: 12px`))}</dd>
    <dt style="color: var(--muted)">Protected</dt><dd style="margin: 0; min-width: 0; min-height: 22px; display: flex; align-items: center">${either(`<span style="min-width: 0; ${ELL}">${mono('{{ fac.terms.closed }}')}</span>`, field('Protected', 'fac.terms.closed', 'fac.typeClosed', `${MONO}; font-size: 12px`))}</dd>
    <dt style="color: var(--muted)">Review date</dt><dd style="margin: 0; min-width: 0; min-height: 22px; display: flex; align-items: center; gap: 8px">${either(`<span style="flex: none; white-space: nowrap">{{ fac.terms.review }}</span>`, drop('fac.terms.review', 'fac.pickReview', 'fac.reviewLabel', '140px'))}${iff('fac.terms.hasReview', `<span style="min-width: 0; color: var(--muted); ${ELL}">then nothing new starts until you renew it</span>`, 'true')}</dd>
  </dl>
</section>
<div class="fcols">
  <section>${partHead('The Lead decides alone')}${lines('fac.alone', 'check', 'var(--ok)')}</section>
  <section>${partHead('Comes to you')}${lines('fac.yours', 'lock', 'var(--muted)')}</section>
</div>
<section>
  ${partHead('What it decided lately', '', link('Access Given', 'fac.toAccess'))}
  ${table('What the Lead decided', [['When', '40px'], ['What', 'minmax(0, 1fr)'], ['Why', 'minmax(0, 1fr)'], ['', '60px', 1]], 'fac.uses', 'u', [`<span style="${SMALL}; ${NUM}">{{ u.when }}</span>`, rich('u.what'), `<span style="color: var(--sec)">${rich('u.why')}</span>`, `<span style="display: flex; justify-content: flex-end">${iff('u.can', small('Undo', 'u.undo'), 'true')}${iff('u.not', `<span style="${SMALL}">Undone</span>`)}</span>`], { h: 28 })}
</section>
</div>`;

/* ---------- access given ---------- */
const access = `
${pageHead('Access given', '{{ fac.nActive }}, on top of what each role always has', link('What the Lead May Decide', 'fac.toTeam'))}
${table('Access the Lead has given', [['Task', '34px'], ['What', 'minmax(0, 1.1fr)'], ['Given', '158px'], ['Used for', 'minmax(0, 1fr)'], ['', '112px', 1]], 'fac.grants', 'g', [
  `${iff('g.isTask', `<button type="button" class="lnk" onClick="{{ g.open }}" style="padding: 0; border: 0; border-radius: 4px; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ g.ref }}</button>`, 'true')}${iff('g.isAll', '{{ g.ref }}')}`,
  `<span title="{{ g.act }} {{ g.target }}">{{ g.act }} ${mono('{{ g.target }}')}</span>`, `<span style="color: var(--sec); ${NUM}">{{ g.when }}</span>`, `<span title="{{ g.use }}" style="color: var(--sec)">{{ g.use }}</span>`,
  `<span style="display: flex; align-items: center; justify-content: flex-end; gap: 6px"><span style="font-size: 12px; color: {{ g.stateC }}">{{ g.state }}</span>${iff('g.on', btn('Revoke', 'g.revoke', { h: 22, px: 8 }))}</span>`,
], { h: 30 })}`;

/* ---------- your edits ---------- */
const edits = `
${pageHead('Your edits', 'Files you change in a task\u2019s worktree belong to that task')}
${iff('fac.draftOn', `<section style="display: flex; flex-direction: column; gap: 6px; padding: 8px 10px 10px 12px; border: 1px solid var(--line); border-radius: 8px">
  <div style="display: flex; align-items: center; gap: 8px"><strong style="font-weight: 600; color: var(--strong)">Where does this edit belong?</strong><span style="${SMALL}">2 files, +6 \u22122, today at 14:20 in main</span></div>
  <div style="display: flex; gap: 12px">${mono('OrderService.cs')}${mono('Shop.cs')}<span style="color: var(--sec)">the same files as CRT-733 Refuse orders after closing</span></div>
  <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px">${pri('Attach to CRT-733', 'fac.attach')}${btn('Another Task\u2026', 'fac.other', { title: 'Attach it to another task' })}${btn('Make It a Task', 'fac.makeTask')}${ghost('Leave It', 'fac.leave')}</div>
</section>`, 'true')}
${iff('fac.draftOff', `<p style="margin: 0; padding: 0 6px; color: var(--sec)">{{ fac.draftDone }}</p>`)}
<section>${partHead('On a task')}
${table('Your edits on a task', [['Task', 'minmax(0, 1fr)'], ['Files', '46px'], ['Lines', '56px'], ['When', '40px'], ['', 'minmax(0, 1.2fr)']], 'fac.own', 'o', [taskLink('o'), '{{ o.files }}', `<span style="${NUM}">{{ o.count }}</span>`, `<span style="${SMALL}">{{ o.when }}</span>`, `<span style="color: var(--sec)">{{ o.note }}</span>`], { h: 28 })}</section>`;

/* ---------- versions, skills, sources ---------- */
const versions = `
${pageHead('Versions', 'Each finished task makes one you can go back to')}
${table('Versions', [['Version', '76px'], ['Task', 'minmax(0, 1fr)'], ['Pull request', '86px'], ['When', '80px'], ['', '84px', 1]], 'fac.versions', 'v', [`<span style="font-weight: 600; color: var(--strong)">{{ v.v }}</span>`, taskLink('v'), mono('{{ v.pr }}', 'var(--sec)'), `<span style="${SMALL}">{{ v.when }}</span>`,
  `<span style="display: flex; justify-content: flex-end">${iff('v.cur', `<span style="font-size: 12px; color: var(--ok)">Current</span>`)}${iff('v.old', `<button type="button" class="btn" onClick="{{ v.restore }}" aria-label="{{ v.label }}" style="height: 22px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg)">Restore\u2026</button>`, 'true')}</span>`], { h: 30 })}`;
const skills = `
${pageHead('Skills', 'What the team knows how to do, the same in every worktree')}
${table('Skills', [['Skill', '110px'], ['What for', 'minmax(0, 1fr)'], ['Used by', '56px'], ['Last 7 days', '76px'], ['', '78px', 1]], 'fac.skills', 'k', [`<span style="opacity: {{ k.dim }}">${mono('{{ k.name }}')}</span>`, `<span style="color: var(--sec); opacity: {{ k.dim }}">{{ k.what }}</span>`, `<span style="display: flex; gap: 4px; opacity: {{ k.dim }}">${each('k.by', 'b', av('b', 18), 1)}</span>`, `<span style="color: {{ k.c }}">{{ k.used }}</span>`,
  `<span style="display: flex; justify-content: flex-end"><button type="button" class="gh" onClick="{{ k.flip }}" aria-label="{{ k.label }}" style="height: 22px; padding: 0 6px; border: 0; border-radius: 4px; background: none; color: var(--sec)">{{ k.state }}</button></span>`], { h: 30 })}`;
const sources = `
${pageHead('Sources', 'Read every minute or so. Nothing is written there unless you allow it for a task.', btn('Read All Now', 'fac.readAll', { icon: 'refresh' }))}
${table('Where the factory reads', [['Source', '150px'], ['What it reads', 'minmax(0, 1fr)'], ['Brought', '100px'], ['Read', '44px', 1], ['', '24px', 1]], 'fac.sources', 's', [`<span style="display: flex; align-items: center; gap: 8px"><span style="flex: none; display: flex; color: var(--sec)">${icons('s', { iTicket: 'ticket', iPr: 'pr', iBranch: 'branch', iFile: 'file' }, 16)}</span>{{ s.name }}</span>`, `<span style="color: var(--sec)">{{ s.what }}</span>`, '{{ s.got }}', `<span style="${SMALL}">{{ s.when }}</span>`,
  `<button type="button" class="ib" onClick="{{ s.read }}" aria-label="{{ s.label }}" title="{{ s.label }}" style="display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('refresh', 14)}</button>`], { h: 30 })}`;

/* ---------- the list: every section one row; what waits is a count, the words are in the tooltip ---------- */
const secIcons = icons('s', { iPulse: 'pulse', iGauge: 'gauge', iPeople: 'people', iLock: 'lock', iEdit: 'edit', iVersions: 'commit', iSkills: 'bulb', iSources: 'layers' }, 16);
const nav = `
<nav class="fnav" aria-label="Factory sections" onKeyDown="{{ fac.move }}" style="flex: none; width: 212px; box-sizing: border-box; display: flex; flex-direction: column; padding: 8px 6px; border-right: 1px solid var(--line); overflow-y: auto">
  ${each('fac.secs', 's', `<button type="button" class="fsec" data-sec="{{ s.id }}" tabindex="{{ s.tab }}" aria-current="{{ s.cur }}" onClick="{{ s.open }}" title="{{ s.tip }}" style="flex: none; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border: 0; border-radius: 5px; position: relative; isolation: isolate; background: none; color: var(--fg); text-align: left">${mark('s.sel', 'fsec', 'var(--sel)')}<span style="flex: none; display: flex; color: var(--sec)">${secIcons}</span><span class="fname" style="flex: 1; min-width: 0; ${ELL}">{{ s.name }}</span>${iff('s.hasCount', `<span class="fcount" style="font-size: 12px; color: {{ s.countC }}; ${NUM}">{{ s.count }}</span>`)}</button>`, 8)}
</nav>`;

const dialog = iff('fac.dlg.open', `
<div style="position: fixed; inset: 0; z-index: 18"></div>
<section id="fdlg" data-mo="fdlg" data-mo-in="dialog" data-mo-out="dialog" role="dialog" aria-modal="true" aria-label="{{ fac.dlg.title }}" onKeyDown="{{ fac.dlg.key }}" style="position: fixed; left: 50%; top: 14vh; transform: translateX(-50%); z-index: 19; width: {{ fac.dlg.w }}; box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 14px; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
  <h2 style="margin: 0; font-size: 13px; font-weight: 600; line-height: 20px; color: var(--strong)">{{ fac.dlg.title }}</h2>
  ${iff('fac.dlg.hasLines', `<ul style="margin: 0; padding: 0; list-style: none">${each('fac.dlg.lines', 'l', `<li style="display: flex; align-items: center; gap: 8px; min-height: 24px"><span style="flex: none; display: flex; color: var(--muted)">${icons('l', { iTrash: 'trash', iCheck: 'check' }, 14)}</span><span>{{ l.text }}</span>${grow}<span style="${SMALL}">{{ l.end }}</span></li>`, 2)}</ul>`)}
  <p style="margin: 0; ${SMALL}; line-height: 17px; text-wrap: pretty">{{ fac.dlg.note }}</p>
  <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px">${btn('Cancel', 'fac.dlg.cancel')}<button type="button" class="pri" onClick="{{ fac.dlg.save }}" aria-disabled="{{ fac.dlg.okOff }}" style="height: 24px; padding: 0 14px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent); opacity: {{ fac.dlg.okOp }}">{{ fac.dlg.ok }}</button></div>
</section>`);

const style = `<style>
.fsec:hover{background:var(--row-hover)}

.fcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 24px}
.frow{position:relative}.fold::after{content:"";position:absolute;inset:0}.fold:focus-visible{outline:none}.frow:has(.fold:focus-visible){outline:2px solid var(--accent);outline-offset:-2px;border-radius:8px}
.fpage{container-type:inline-size}
@container (max-width:640px){.fchips{display:none!important}.ftile{border-left:0!important}.fcols{grid-template-columns:minmax(0,1fr)}.ftiles{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
/* The limits table gives up columns as the page narrows: first Reserved and Peak, then IDE and the project, then the bar. Nothing is cut. */
@container (max-width:700px){.fwide [role=row]{grid-template-columns:minmax(96px,1.2fr) minmax(48px,1fr) 68px 32px 44px 112px!important}.fwide [role=row]>:nth-child(6),.fwide [role=row]>:nth-child(7){display:none}}
@container (max-width:520px){.fwide [role=row]{grid-template-columns:minmax(96px,1.3fr) minmax(40px,1fr) 68px 112px!important}.fwide [role=row]>:nth-child(4),.fwide [role=row]>:nth-child(5){display:none}}
@container (max-width:400px){.fwide [role=row]{grid-template-columns:minmax(0,1fr) 68px 112px!important}.fwide [role=row]>:nth-child(2){display:none}.fleg{display:none!important}}
/* The section list becomes a rail of icons when the Factory tab is narrow; names stay for screen readers and as tooltips. */
.fview{container:fview/inline-size}
@container fview (max-width:700px){.fnav{width:44px!important;padding:8px 6px!important}.fnav .fsec{justify-content:center;padding:0!important}.fnav .fname{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.fnav .fcount{position:absolute;top:3px;right:3px;width:6px;height:6px;border-radius:50%;background:currentColor;font-size:0!important}}
</style>`;

export const factoryView = (health, foot = '') => `${style}
<div class="fview" style="flex: 1; min-height: 0; display: flex">
  ${nav}
  <div style="flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column">
  <div class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
    <div class="fpage" data-mo="fpage" data-mo-page="{{ moSec }}" style="box-sizing: border-box; max-width: 1040px; padding: 8px 16px 16px; display: flex; flex-direction: column; gap: 8px">
      ${iff('fac.is.health', health, 'true')}${iff('fac.is.limits', limits)}${iff('fac.is.team', team)}${iff('fac.is.access', access)}${iff('fac.is.edits', edits)}${iff('fac.is.versions', versions)}${iff('fac.is.skills', skills)}${iff('fac.is.sources', sources)}
    </div>
  </div>
  ${iff('fac.is.health', foot, 'true')}
  </div>
</div>
${dialog}`;
