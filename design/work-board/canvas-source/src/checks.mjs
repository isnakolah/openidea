import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL } from './ui.mjs';
import { stateIcon } from './task.mjs';

const seg = (v) => `<button type="button" class="gh" onClick="{{ ${v}.go }}" aria-pressed="{{ ${v}.on }}" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px; border: 0; border-radius: 4px; background: {{ ${v}.bg }}; color: {{ ${v}.fg }}">{{ ${v}.label }}<span style="font-size: 12px; color: {{ ${v}.countC }}">{{ ${v}.count }}</span></button>`;
export const expAct = (v) => `<div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px">
  <div style="display: flex; flex-direction: column; gap: 2px; padding: 6px 10px; border-radius: 4px; background: var(--ok-bg); border: 1px solid var(--ok-edge)"><span style="font-size: 12px; color: var(--sec)">Expected</span><span style="${MONO}; color: var(--strong); overflow-wrap: anywhere">{{ ${v}.expected }}</span></div>
  <div style="display: flex; flex-direction: column; gap: 2px; padding: 6px 10px; border-radius: 4px; background: var(--bad-bg); border: 1px solid var(--bad-edge)"><span style="font-size: 12px; color: var(--sec)">Actual</span><span style="${MONO}; color: var(--strong); overflow-wrap: anywhere">{{ ${v}.actual }}</span></div>
</div>`;
export const codeBox = (list, o = {}) => `<div style="padding: 6px 0; border: 1px solid var(--line); border-radius: 6px; ${MONO}; font-size: 13px; line-height: 22px; overflow-x: auto">
  ${each(list, 'l', `<div style="display: flex; background: {{ l.bg }}">${o.cov ? `<span aria-hidden="true" style="flex: none; width: 3px; background: {{ l.cov }}"></span>` : ''}<span style="flex: none; width: ${o.cov ? 37 : 40}px; padding-right: 12px; text-align: right; color: var(--ln); user-select: none">{{ l.n }}</span><span style="white-space: pre">${code('l.toks')}</span></div>`, 5)}
</div>`;
export const H3 = (t, extra = '') => `<div style="display: flex; align-items: baseline; gap: 8px; height: 24px"><h3 style="margin: 0; font-size: 12px; font-weight: 600; color: var(--sec)">${t}</h3>${extra}</div>`;

// Tests: the Run tool window's tree on the left, the picked test on the right.
const tests = `
<div style="flex: 1; min-height: 0; display: flex">
  <div style="flex: none; width: 40%; min-width: 280px; overflow-y: auto; padding: 4px 6px 12px; border-right: 1px solid var(--line)">
    <ul role="tree" aria-label="Tests" style="margin: 0; padding: 0; list-style: none">
      ${each('ck.tree', 'n', `<li role="treeitem" aria-selected="{{ n.sel }}"><button type="button" class="row" onClick="{{ n.pick }}" style="display: flex; align-items: center; gap: 6px; width: 100%; height: 24px; padding: 0 8px 0 {{ n.pad }}; border: 0; border-radius: 4px; background: {{ n.bg }}; text-align: left">
        <span style="flex: none; display: flex; width: 12px; color: var(--muted); transform: rotate({{ n.rot }})">${iff('n.isGroup', ic('right', 12))}</span>
        ${stateIcon('n')}
        <span style="min-width: 0; ${MONO}; font-size: 12px; color: {{ n.c }}; ${ELL}">{{ n.name }}</span>
        ${iff('n.isNew', `<span style="flex: none; padding: 0 5px; border-radius: 3px; background: var(--accent-soft); color: var(--link); font-size: 11px; line-height: 16px">new</span>`)}
        ${grow}<span style="flex: none; font-size: 12px; color: var(--muted)">{{ n.time }}</span>
      </button></li>`, 8)}
    </ul>
  </div>
  <div class="scol" style="flex: 1; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px 16px 16px">
    <div style="display: flex; align-items: center; gap: 8px; min-height: 28px">
      ${stateIcon('ck.t')}
      <h2 style="margin: 0; min-width: 0; ${MONO}; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ ck.t.name }}</h2>
      <span style="flex: none; font-size: 12px; color: var(--muted)">{{ ck.t.time }}</span>
      ${grow}
      ${btn('Debug', 'ck.debug', { icon: 'bug' })}${btn('Jump to Source', 'ck.source', { title: 'Jump to Source  F4' })}
    </div>
    ${iff('ck.t.hasProves', `<div style="display: flex; align-items: baseline; gap: 6px; font-size: 12px"><span style="flex: none; color: var(--muted)">Proves</span><button type="button" class="lnk" onClick="{{ ck.toOverview }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link); text-align: left">{{ ck.t.proves }}</button></div>`)}
    ${iff('ck.t.failed', `${expAct('ck.t')}<div style="${MONO}; font-size: 12px; line-height: 18px; color: var(--sec)">at <button type="button" class="lnk" onClick="{{ ck.source }}" style="padding: 0; border: 0; background: none; font: inherit; color: var(--link)">{{ ck.t.at }}</button></div>`)}
    ${codeBox('ck.t.lines')}
    <div style="${MONO}; font-size: 12px; line-height: 18px; color: var(--muted)">{{ ck.t.out }}</div>
  </div>
</div>`;

// Coverage: the IDE's own table and gutter bars.
const coverage = `
<div style="flex: 1; min-height: 0; display: flex">
  <div style="flex: none; width: 46%; min-width: 320px; overflow-y: auto; border-right: 1px solid var(--line)">
    <table class="t" style="width: 100%; table-layout: fixed; font-size: 13px">
      <thead><tr>
        <th scope="col" style="width: 46%; height: 28px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line); text-align: left; font-size: 12px; font-weight: 400; color: var(--muted)">Element</th>
        <th scope="col" style="width: 27%; padding: 0 8px; border-bottom: 1px solid var(--line); text-align: left; font-size: 12px; font-weight: 400; color: var(--muted)">Line, %</th>
        <th scope="col" style="width: 27%; padding: 0 12px 0 8px; border-bottom: 1px solid var(--line); text-align: left; font-size: 12px; font-weight: 400; color: var(--muted)">Branch, %</th>
      </tr></thead>
      <tbody>
        ${each('ck.cov', 'r', `<tr class="row" onClick="{{ r.pick }}" style="background: {{ r.bg }}">
          <td style="height: 24px; padding: 0 8px 0 {{ r.pad }}"><span style="display: flex; align-items: center; gap: 6px; min-width: 0"><span style="flex: none; display: flex; color: var(--muted)">${iff('r.isDir', ic('folder', 14))}${iff('r.isFile', ic('file', 14), 'true')}</span><button type="button" onClick="{{ r.pick }}" style="min-width: 0; padding: 0; border: 0; background: none; color: {{ r.c }}; text-align: left; ${ELL}">{{ r.name }}</button>${iff('r.changed', `<span title="Changed by this task" style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--v-mod)"></span>`)}</span></td>
          <td style="padding: 0 8px; ${MONO}; font-size: 12px; color: var(--fg); white-space: nowrap">{{ r.line }}</td>
          <td style="padding: 0 12px 0 8px; ${MONO}; font-size: 12px; color: var(--fg); white-space: nowrap">{{ r.branch }}</td>
        </tr>`, 6)}
      </tbody>
    </table>
  </div>
  <div class="scol" style="flex: 1; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px 16px 16px">
    <div style="display: flex; align-items: center; gap: 8px; min-height: 28px">
      <h2 style="margin: 0; ${MONO}; font-size: 13px; font-weight: 600; color: var(--strong)">{{ ck.cf.name }}</h2>
      <span style="font-size: 12px; color: var(--muted)">{{ ck.cf.sum }}</span>
      ${grow}${btn('Jump to Source', 'ck.source', { title: 'Jump to Source  F4' })}
    </div>
    ${codeBox('ck.cf.lines', { cov: true })}
    <div style="display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 12px; color: var(--muted)">
      <span style="display: flex; align-items: center; gap: 6px"><span style="width: 3px; height: 12px; background: var(--g-add)"></span>Covered</span>
      <span style="display: flex; align-items: center; gap: 6px"><span style="width: 3px; height: 12px; background: var(--warn)"></span>Partly covered</span>
      <span style="display: flex; align-items: center; gap: 6px"><span style="width: 3px; height: 12px; background: var(--bad)"></span>Not covered</span>
    </div>
    ${iff('ck.cf.hasNote', `<p style="margin: 0; max-width: 62ch; font-size: 12px; color: var(--sec); text-wrap: pretty">{{ ck.cf.note }}</p>`)}
  </div>
</div>`;

export const checks = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  <div role="toolbar" aria-label="Checks" style="flex: none; display: flex; align-items: center; gap: 2px; min-height: 40px; padding: 0 8px; border-bottom: 1px solid var(--line)">
    ${seg('ck.segTests')}${seg('ck.segCov')}
    ${sep}
    ${ib('rerun', 'Rerun', 'ck.rerun', { title: 'Rerun  \u2318R', color: 'var(--ok)' })}${ib('fail', 'Rerun Failed Tests', 'ck.rerun')}
    ${iff('ck.isTests', `<button type="button" class="ib" aria-label="Show Passed" title="Show Passed" aria-pressed="{{ ck.passed.on }}" onClick="{{ ck.togglePassed }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: {{ ck.passed.bg }}; color: {{ ck.passed.fg }}">${ic('check')}</button>`, 'true')}
    ${grow}
    <span style="flex: none; padding: 0 6px; font-size: 12px; color: {{ ck.sumC }}; white-space: nowrap">{{ ck.sum }}</span>
    <span style="flex: none; padding: 0 6px; font-size: 12px; color: var(--muted); white-space: nowrap">{{ ck.by }}</span>
  </div>
  ${iff('ck.isTests', tests, 'true')}${iff('ck.isCov', coverage)}
</div>`;
