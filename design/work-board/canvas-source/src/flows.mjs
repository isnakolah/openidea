import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL } from './ui.mjs';
import { stateIcon } from './task.mjs';
import { expAct, codeBox, H3 } from './checks.mjs';

const sel = (v, h, label) => `<button type="button" class="btn" aria-haspopup="menu" aria-label="${label}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap">{{ ${v} }}${ic('down', 12)}</button>`;

// API flows as the HTTP client draws them: steps on the left, the picked step on the right.
export const flows = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  <div role="toolbar" aria-label="Flow" style="flex: none; display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 8px; border-bottom: 1px solid var(--line)">
    <span style="display: flex; color: var(--muted); margin-left: 4px">${ic('flow')}</span>
    ${sel('flw.name', 'flw.pickFlow', 'Flow')}${sel('flw.env', 'flw.pickEnv', 'Environment')}
    ${btn('Run', 'flw.run', { icon: 'run', title: 'Run the flow  \u2318\u21b5' })}
    <span style="display: flex; align-items: center; gap: 6px; padding: 0 6px; color: {{ flw.sumC }}; white-space: nowrap">{{ flw.sum }}</span>
    ${grow}
    <span style="flex: none; font-size: 12px; color: var(--muted); white-space: nowrap">{{ flw.by }}</span>
    ${ghost('place-an-order.http', 'flw.openFile', { icon: 'file', title: 'Open the flow\u2019s file' })}
  </div>
  <div style="flex: 1; min-height: 0; display: flex">
    <div style="flex: none; width: 40%; min-width: 300px; overflow-y: auto; display: flex; flex-direction: column; border-right: 1px solid var(--line)">
      <ol aria-label="Steps" style="margin: 0; padding: 4px 6px; list-style: none">
        ${each('flw.steps', 's', `<li><button type="button" class="row" onClick="{{ s.pick }}" aria-current="{{ s.cur }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 36px; padding: 0 8px; border: 0; border-radius: 4px; background: {{ s.bg }}; text-align: left; opacity: {{ s.dim }}">
          ${stateIcon('s')}
          <span style="flex: none; width: 10px; font-size: 12px; color: var(--muted)">{{ s.n }}</span>
          <span style="flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 16px"><span style="color: var(--fg); ${ELL}">{{ s.name }}</span><span style="${MONO}; font-size: 11px; color: var(--muted); ${ELL}"><span style="color: {{ s.mc }}">{{ s.m }}</span> {{ s.path }}</span></span>
          <span style="flex: none; ${MONO}; font-size: 12px; color: {{ s.codeC }}">{{ s.code }}</span>
          <span style="flex: none; width: 44px; text-align: right; font-size: 12px; color: var(--muted)">{{ s.ms }}</span>
        </button></li>`, 6)}
      </ol>
      <div style="margin-top: auto; padding: 8px 14px 12px; border-top: 1px solid var(--line)">
        ${H3('Endpoints it covers', `<button type="button" class="lnk" onClick="{{ flw.endpoints }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Endpoints</button>`)}
        <ul style="margin: 0; padding: 0; list-style: none">
          ${each('flw.eps', 'e', `<li style="display: flex; align-items: center; gap: 8px; height: 24px; ${MONO}; font-size: 12px"><span style="flex: none; width: 48px; color: {{ e.c }}">{{ e.m }}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ e.path }}</span>${grow}<span style="flex: none; font-family: Inter, system-ui, sans-serif; color: {{ e.noteC }}">{{ e.note }}</span></li>`, 4)}
        </ul>
      </div>
    </div>
    <div class="scol" style="flex: 1; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px 16px 16px">
      <div style="display: flex; align-items: baseline; gap: 10px; min-height: 24px">
        <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong); white-space: nowrap">{{ flw.s.title }}</h2>
        <span style="${MONO}; font-size: 13px; font-weight: 600; color: {{ flw.s.codeC }}; white-space: nowrap">{{ flw.s.status }}</span><span style="${MONO}; font-size: 12px; color: var(--muted); ${ELL}">{{ flw.s.meta }}</span>
      </div>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px">
        ${btn('Rerun from Step {{ flw.s.n }}', 'flw.run', { icon: 'rerun' })}${btn('Debug This Step', 'flw.debug', { icon: 'bug' })}${btn('Open Handler', 'flw.handler')}${btn('Ask the Team', 'flw.ask', { icon: 'chat' })}
      </div>
      ${iff('flw.s.notRun', `<p style="margin: 0; color: var(--sec)">Not run. The flow stopped at step 4.</p>`)}
      ${iff('flw.s.ran', `
      <section>${H3('Checks')}
        <ul style="margin: 0; padding: 0; list-style: none">${each('flw.s.checks', 'k', `<li style="display: flex; align-items: center; gap: 8px; min-height: 26px; border-top: 1px solid var(--line)">${stateIcon('k')}<span style="${MONO}; font-size: 12px; color: var(--fg)">{{ k.text }}</span></li>`, 2)}</ul>
        ${iff('flw.s.failed', `<div style="margin-top: 6px">${expAct('flw.s')}</div>`)}
      </section>
      <section>${H3('Request')}${codeBox('flw.s.req')}</section>
      <section>${H3('Response')}${codeBox('flw.s.res')}</section>
      <section>${H3('SQL', `<button type="button" class="lnk" onClick="{{ flw.console }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Open in a Console</button>`)}${codeBox('flw.s.sql')}</section>
      <section>${H3('Where the time went', `<span style="font-size: 12px; color: var(--muted)">{{ flw.s.ms }}</span>`)}
        <div style="display: flex; flex-direction: column">
          ${each('flw.s.trace', 't', `<div style="display: flex; align-items: center; gap: 8px; height: 24px; font-size: 12px"><span style="flex: none; width: 150px; color: var(--fg); ${ELL}">{{ t.name }}</span><span style="flex: 1; position: relative; height: 8px; border-radius: 2px; background: var(--track)"><span style="position: absolute; top: 0; bottom: 0; left: {{ t.x }}; width: {{ t.w }}; border-radius: 2px; background: {{ t.c }}"></span></span><span style="flex: none; width: 44px; text-align: right; color: var(--muted)">{{ t.ms }}</span></div>`, 4)}
        </div>
      </section>
      <section>${H3('Server log')}
        <div style="${MONO}; font-size: 12px; line-height: 18px">${each('flw.s.log', 'g', `<div style="display: flex; gap: 8px"><span style="flex: none; color: var(--muted)">{{ g.t }}</span><span style="flex: none; width: 34px; color: {{ g.c }}">{{ g.lvl }}</span><span style="min-width: 0; color: var(--fg); overflow-wrap: anywhere">{{ g.text }}</span></div>`, 2)}</div>
      </section>`, 'true')}
    </div>
  </div>
</div>`;
