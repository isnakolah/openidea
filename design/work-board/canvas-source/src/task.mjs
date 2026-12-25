import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL, kbd, sglyph } from './ui.mjs';

export const stateIcon = (v) => `${iff(`${v}.isOk`, `<span style="display: flex; color: var(--ok)">${ic('check')}</span>`)}${iff(`${v}.isBad`, `<span style="display: flex; color: var(--bad)">${ic('fail')}</span>`)}${iff(`${v}.isNone`, `<span style="display: flex; color: var(--faint)">${ic('ring')}</span>`, 'true')}`;

import { taskStream, taskComposer } from './shell.mjs';
import { needsBlock } from './comments.mjs';

// One row: status, name, the tools that hold its work, and the worktree this tab works in.
export const taskHead = `
<header style="flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line)">
  ${ib('left', 'Back to the Board', 'toWork', { s: 28, title: 'Back to the Board  \u2318[' })}
  <span title="{{ th.stageTip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 6px; background: var(--elev); font-size: 12px; color: var(--fg)">${sglyph('th.g')}{{ th.stage }}</span>
  <span style="flex: none; ${MONO}; font-size: 12px; color: var(--muted)">{{ th.ref }}</span>
  <h1 style="margin: 0; min-width: 0; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ th.title }}</h1>
  ${grow}
  ${each('th.views', 'v', `<button type="button" class="gh" onClick="{{ v.go }}" aria-pressed="{{ v.on }}" title="{{ v.tip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border: 0; border-radius: 6px; background: {{ v.bg }}; color: {{ v.fg }}">{{ v.label }}<span style="font-size: 12px; color: {{ v.countC }}">{{ v.count }}</span></button>`, 3)}
  ${iff('th.hasTree', `<span title="{{ th.treeTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; margin-left: 4px; padding: 0 8px; border-left: 1px solid var(--line); ${MONO}; font-size: 12px; color: var(--sec)">${ic('branch', 14)}{{ th.tree }}</span>`)}
  <button type="button" class="ib" aria-label="More about this task" aria-haspopup="menu" title="More About This Task" onClick="{{ th.menu }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('more')}</button>
</header>`;

// The task as an issue: what it is, its checks, then everything that happened, oldest first.
const about = `
<p style="margin: 0; max-width: 72ch; color: var(--fg); text-wrap: pretty">{{ ov.goal }}</p>
${iff('ov.hasJira', `<section aria-label="Jira ticket" style="display: flex; flex-direction: column; margin-top: 10px; border: 1px solid var(--line); border-radius: 8px">
  <div style="display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 6px 0 10px">
    <span style="flex: none; display: flex; color: var(--info)">${ic('ticket', 14)}</span>
    <button type="button" class="lnk" onClick="{{ ov.jira.open }}" title="Linked automatically. Opens the ticket" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ ov.jira.key }}</button>
    <span style="min-width: 0; color: var(--fg); ${ELL}">{{ ov.jira.title }}</span>
    <span style="flex: none; font-size: 12px; color: var(--muted)">{{ ov.jira.meta }}</span>
    ${grow}
    <button type="button" class="gh" onClick="{{ ov.jira.toggle }}" aria-expanded="{{ ov.jira.isOpen }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">{{ ov.jira.toggleLabel }}${ic('right', 12, 'transform: rotate({{ ov.jira.rot }})')}</button>
  </div>
  ${iff('ov.jira.isOpen', `<div style="display: flex; flex-direction: column; gap: 6px; padding: 8px 12px 10px 32px; border-top: 1px solid var(--line)">
    ${each('ov.jira.body', 'p', `<p style="margin: 0; max-width: 72ch; color: var(--sec); text-wrap: pretty">{{ p.t }}</p>`, 2)}
    <div style="margin-top: 2px; font-size: 12px; color: var(--muted)">Acceptance criteria</div>
    <ul style="margin: 0; padding-left: 18px; color: var(--sec)">${each('ov.jira.criteria', 'c', `<li>{{ c.t }}</li>`, 2)}</ul>
    <div style="margin-top: 2px; font-size: 12px; color: var(--muted)">{{ ov.jira.people }}</div>
  </div>`)}
  ${iff('ov.jira.hasUpd', `<div style="display: flex; align-items: center; gap: 6px; min-height: 26px; padding: 0 10px; border-top: 1px solid var(--line); font-size: 12px; color: var(--link)"><span style="flex: none; width: 6px; height: 6px; margin: 0 4px; border-radius: 50%; background: var(--info)"></span><span style="min-width: 0; ${ELL}">{{ ov.jira.upd }}</span></div>`)}
</section>`, 'true')}`;

// Each check is a row; opening one shows what every agent did for it.
const checks = `
<section aria-label="Checks" style="display: flex; flex-direction: column; margin-top: 10px">
  <div style="display: flex; align-items: center; gap: 8px; height: 28px">
    <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ ov.checksTitle }}</h2>
    <span style="font-size: 12px; color: {{ ov.checksC }}">{{ ov.checksCount }}</span>
  </div>
  <ul style="margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px">
    ${each('ov.checks', 'k', `<li style="display: flex; flex-direction: column; border-top: {{ k.top }}">
      <button type="button" class="row" onClick="{{ k.toggle }}" aria-expanded="{{ k.open }}" title="{{ k.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 10px; border: 0; border-radius: 7px; background: none; text-align: left">
        <span style="flex: none; display: flex">${stateIcon('k')}</span>
        <span style="flex: 0 1 auto; min-width: 0; color: var(--fg); ${ELL}">{{ k.text }}</span>
        <span style="flex: 1 1 0; min-width: 0; font-size: 12px; color: {{ k.lastC }}; text-align: right; ${ELL}">{{ k.last }}</span>
        <span style="flex: none; display: flex; gap: 2px">${each('k.faces', 'f', av('f', 16), 2)}</span>
        <span style="flex: none; width: 34px; font-size: 12px; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums">{{ k.time }}</span>
      </button>
      ${iff('k.isOpen', `<div style="display: flex; flex-direction: column; padding: 0 10px 6px 32px">
        ${each('k.did', 'd', `<button type="button" class="lnk" onClick="{{ d.go }}" title="{{ d.tip }}" style="display: flex; align-items: center; gap: 6px; min-height: 22px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--sec); text-align: left">${av('d.who', 16)}<span style="min-width: 0; ${ELL}">{{ d.text }}</span><span style="flex: none; color: var(--muted)">{{ d.time }}</span></button>`, 2)}
      </div>`)}
    </li>`, 3)}
  </ul>
</section>`;

const activity = `
<section aria-label="Activity" style="display: flex; flex-direction: column; margin-top: 10px">
  <div style="display: flex; align-items: center; gap: 8px; height: 28px">
    <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Activity</h2>
    ${iff('tt.filtered', `<span style="font-size: 12px; color: var(--link)">{{ tt.filterNote }}</span>`)}
    ${iff('tt.hasFold', `<button type="button" class="gh" onClick="{{ tt.toggleFold }}" aria-expanded="{{ tt.foldOpen }}" style="display: flex; align-items: center; gap: 4px; height: 22px; padding: 0 6px 0 4px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">${ic('down', 12, 'transform: rotate({{ tt.foldRot }})')}{{ tt.foldLabel }}</button>`)}
    ${grow}
    ${ib('filter', 'Show in the Activity', 'tt.cycleFilter', { s: 24, attrs: 'aria-haspopup="menu"' })}
  </div>
  <div style="display: flex; flex-direction: column; gap: 12px; padding-top: 4px">${taskStream}</div>
</section>`;

const prop = (label, body) => `<div style="display: flex; align-items: center; gap: 8px; min-height: 28px"><span style="flex: none; width: 84px; font-size: 12px; color: var(--muted)">${label}</span>${body}</div>`;
const plink = (v) => `<button type="button" class="lnk" onClick="{{ ${v}.go }}" title="{{ ${v}.tip }}" style="min-width: 0; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link); ${ELL}">{{ ${v}.text }}</button>`;
const props = `
<aside aria-label="Properties" class="scol props" style="flex: none; width: 248px; overflow-y: auto; display: flex; flex-direction: column; padding: 14px 12px 12px 16px; border-left: 1px solid var(--line)">
  ${needsBlock('pp')}
  ${prop('Status', `<span style="flex: none; display: flex; width: 14px; justify-content: center">${sglyph('pp.g')}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ pp.status }}</span>`)}
  ${prop('Now with', `${iff('pp.hasWho', av('pp.who', 16))}${iff('pp.noWho', `<span style="flex: none; display: flex; color: var(--faint)">${ic('person', 14)}</span>`)}<span style="min-width: 0; color: {{ pp.whoC }}; ${ELL}">{{ pp.whoName }}</span>`)}
  ${iff('pp.hasJira', prop('Jira', `<span style="flex: none; display: flex; color: var(--info)">${ic('ticket', 14)}</span>${plink('pp.jira')}<span style="flex: none; font-size: 12px; color: var(--muted)">{{ pp.jiraState }}</span>`))}
  ${iff('pp.hasJiraNext', prop('', `<button type="button" class="lnk" onClick="{{ pp.moveJira }}" title="{{ pp.jiraNextTip }}" style="display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">${ic('arrowRight', 12)}{{ pp.jiraNext }}</button>`))}
  ${iff('pp.hasPr', prop('Pull request', `<span style="flex: none; display: flex; color: var(--pr)">${ic('pr', 14)}</span>${plink('pp.pr')}<span style="min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ pp.prState }}</span>`))}
  ${iff('pp.hasBuild', prop('Build', `<span style="flex: none; display: flex; color: var(--ok)">${ic('check', 14)}</span><span title="{{ pp.buildTip }}" style="min-width: 0; color: var(--sec); ${ELL}">{{ pp.build }}</span>`))}
  ${iff('pp.hasBranch', prop('Branch', `<span style="flex: none; display: flex; color: var(--muted)">${ic('branch', 14)}</span><span title="{{ pp.branch }}" style="min-width: 0; ${MONO}; font-size: 12px; color: var(--sec); ${ELL}">{{ pp.branch }}</span>`))}
  ${iff('pp.hasTree', prop('Worktree', `<span style="flex: none; display: flex; color: var(--muted)">${ic('folder', 14)}</span><span title="{{ th.treeTip }}" style="min-width: 0; ${MONO}; font-size: 12px; color: var(--sec); ${ELL}">{{ th.tree }}</span>`))}
  ${iff('pp.hasWork', `<div style="height: 1px; margin: 8px 0; background: var(--line)"></div>
  ${each('pp.work', 'w', prop('{{ w.label }}', `<button type="button" class="lnk" onClick="{{ w.go }}" style="min-width: 0; padding: 0; border: 0; background: none; color: {{ w.c }}; ${ELL}">{{ w.text }}</button>`), 3)}`)}
  <div style="height: 1px; margin: 8px 0; background: var(--line)"></div>
  ${each('pp.facts', 'f', prop('{{ f.label }}', `${iff('f.isClock', `<span style="flex: none; display: flex; color: var(--muted)">${ic('clock', 14)}</span>`)}${iff('f.isCost', `<span style="flex: none; display: flex; color: var(--muted)">${ic('ring', 14)}</span>`)}<span style="min-width: 0; color: var(--sec); ${ELL}">{{ f.text }}</span>`), 2)}
</aside>`;

export const ticketView = `
<div class="issue" style="flex: 1; min-height: 0; display: flex; overflow: hidden">
  <div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
    <div id="issue" class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
      <div style="box-sizing: border-box; max-width: 760px; margin: 0 auto; padding: 14px 24px 12px">${about}${checks}${activity}</div>
    </div>
    <div style="flex: none; box-sizing: border-box; width: 100%; max-width: 760px; margin: 0 auto; padding: 0 16px">${taskComposer}</div>
  </div>
  ${props}
</div>`;
