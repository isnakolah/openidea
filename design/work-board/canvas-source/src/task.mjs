import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL, kbd, sglyph } from './ui.mjs';

export const stateIcon = (v) => `${iff(`${v}.isOk`, `<span style="display: flex; color: var(--ok)">${ic('check')}</span>`)}${iff(`${v}.isBad`, `<span style="display: flex; color: var(--bad)">${ic('fail')}</span>`)}${iff(`${v}.isNone`, `<span style="display: flex; color: var(--faint)">${ic('ring')}</span>`, 'true')}`;

import { mark } from './motion.mjs';
import { taskStream, taskComposer } from './shell.mjs';
import { needsBlock } from './comments.mjs';

// One row: status, name, the tools that hold its work, and the worktree this tab works in.
export const taskHead = `
<header class="thead" style="flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line)">
  ${ib('left', 'Back to the Board', 'toWork', { s: 28, title: 'Back to the Board  \u2318[' })}
  <span title="{{ th.stageTip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 6px; background: var(--elev); font-size: 12px; color: var(--fg)"><span data-mo="th:stage" data-mo-on="swap" data-mo-v="{{ th.stage }}" style="display: flex; align-items: center; gap: 6px">${sglyph('th.g')}{{ th.stage }}</span></span>
  ${iff('th.refPlain', `<span style="flex: none; ${MONO}; font-size: 12px; color: var(--muted)">{{ th.ref }}</span>`, 'true')}
  ${iff('th.refIsKey', `<button type="button" class="lnk" onClick="{{ th.openKey }}" title="{{ th.keyTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)"><span style="display: flex; color: var(--info)">${ic('ticket', 14)}</span>{{ th.ref }}</button>`)}
  <h1 style="margin: 0; min-width: 0; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ th.title }}</h1>
  ${iff('th.hasKey', `<button type="button" class="lnk" onClick="{{ th.openKey }}" title="{{ th.keyTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)"><span style="display: flex; color: var(--info)">${ic('ticket', 14)}</span>{{ th.key }}</button>`)}
  ${grow}
  <span class="th-vs" style="flex: none; display: flex; align-items: center; gap: 8px">${each('th.views', 'v', `<button type="button" class="gh" onClick="{{ v.go }}" aria-pressed="{{ v.on }}" title="{{ v.tip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border: 0; border-radius: 6px; position: relative; isolation: isolate; background: none; color: {{ v.fg }}">${mark('v.sel', 'tool')}{{ v.label }}<span data-mo="tv:{{ v.label }}" data-mo-on="num" data-mo-v="{{ v.count }}" style="font-size: 12px; color: {{ v.countC }}">{{ v.count }}</span></button>`, 3)}</span>
  ${iff('th.hasTree', `<span class="th-tree" title="{{ th.treeTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; margin-left: 4px; padding: 0 8px; border-left: 1px solid var(--line); ${MONO}; font-size: 12px; color: var(--sec)">${ic('branch', 14)}{{ th.tree }}</span>`)}
  ${iff('th.canSide', `<button type="button" id="th-side" class="ib th-side" onClick="{{ th.side }}" aria-pressed="{{ th.sideOn }}" aria-label="Details" title="Details: status, where the work is, Jira, history" style="flex: none; display: none; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('info')}</button>`)}
  ${iff('fl.canStart', ib('follow', 'Follow', 'fl.start', { s: 28, cls: 'fl-head', title: 'Follow  \u2303\u2325F' }))}
  <button type="button" class="ib" aria-label="More about this task" aria-haspopup="menu" title="More About This Task" onClick="{{ th.menu }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('more')}</button>
</header>`;

