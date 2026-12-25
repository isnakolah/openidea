import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL } from './ui.mjs';
import { phoneA, phoneB } from './design.mjs';
import { stateIcon } from './task.mjs';

// The built-in browser on the task's running app. The Tester drives it; you can take over.
export const browser = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  <div role="toolbar" aria-label="Browser" style="flex: none; display: flex; align-items: center; gap: 2px; min-height: 40px; padding: 0 8px; border-bottom: 1px solid var(--line)">
    ${ib('arrowLeft', 'Back', 'noop')}${ib('arrowRight', 'Forward', 'noop')}${ib('refresh', 'Reload', 'br.reload', { title: 'Reload  \u2318R' })}
    <label style="flex: 1; min-width: 120px; max-width: 420px; display: flex; align-items: center; gap: 6px; height: 26px; margin: 0 6px; padding: 0 8px; border-radius: 6px; box-shadow: inset 0 0 0 1px var(--edge); background: var(--field)"><span style="display: flex; color: var(--muted)">${ic('web', 14)}</span><input aria-label="Address" value="{{ br.url }}" onChange="{{ br.typeUrl }}" style="flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--fg); ${MONO}; font-size: 12px"></label>
    <button type="button" class="btn" aria-haspopup="menu" onClick="{{ br.device }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap">${ic('phone', 14)}Phone, 393${ic('down', 12)}</button>
    ${grow}
    ${iff('br.running', `<span style="display: flex; align-items: center; gap: 6px; padding: 0 6px; white-space: nowrap">${av('br.who')}<span style="color: var(--fg)">{{ br.driving }}</span>${iff('br.live', `<span class="live" style="width: 6px; height: 6px; border-radius: 50%; background: var(--info)"></span>`)}</span>${btn('{{ br.take }}', 'br.toggle')}`, 'true')}
    ${sep}${ib('bug', 'Developer Tools', 'noop')}
  </div>
  ${iff('br.stopped', `<div style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; text-align: center"><span style="display: flex; color: var(--faint)">${ic('web', 24)}</span><span style="color: var(--strong)">Nothing is running</span><span style="max-width: 340px; color: var(--sec); text-wrap: pretty">The app starts by itself when a task reaches Testing. You can also start the one on main.</span><div style="display: flex; gap: 6px; margin-top: 4px">${btn('Start the App', 'br.start', { h: 28, icon: 'run' })}</div></div>`)}
  ${iff('br.running', `<div style="flex: 1; min-height: 0; display: flex">
    <div style="flex: 1; min-width: 0; overflow: auto; display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--frame)">${iff('br.showA', phoneA(300, 540), 'true')}${iff('br.showB', phoneB(300, 540))}</div>
    <aside aria-label="What was tried" class="scol" style="flex: none; width: 288px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px 14px 14px; border-left: 1px solid var(--line)">
      <div style="display: flex; align-items: baseline; gap: 8px; height: 24px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Tried here</h2><button type="button" class="lnk" onClick="{{ br.openTask }}" style="padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">CRT-733</button></div>
      <ol style="margin: 0; padding: 0; list-style: none">${each('br.steps', 's', `<li style="display: flex; align-items: flex-start; gap: 8px; padding: 5px 0; border-top: 1px solid var(--line)"><span style="flex: none; display: flex; margin-top: 1px">${stateIcon('s')}${iff('s.isNow', `<span class="live" style="width: 6px; height: 6px; margin: 5px; border-radius: 50%; background: var(--info)"></span>`)}</span><span style="flex: 1; min-width: 0; color: {{ s.c }}; text-wrap: pretty">{{ s.text }}</span><span style="flex: none; font-size: 12px; color: var(--muted)">{{ s.time }}</span></li>`, 4)}</ol>
      <dl style="display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 4px 8px; margin: 0; font-size: 12px"><dt style="color: var(--muted)">App</dt><dd style="margin: 0; color: var(--fg)">worktree of CRT-733</dd><dt style="color: var(--muted)">Test clock</dt><dd style="margin: 0; color: var(--fg)">22:30</dd><dt style="color: var(--muted)">Console</dt><dd style="margin: 0; color: var(--fg)">No errors</dd><dt style="color: var(--muted)">Network</dt><dd style="margin: 0; color: var(--fg)">14 requests, 1 refused (409)</dd></dl>
    </aside>
  </div>`, 'true')}
</div>`;
