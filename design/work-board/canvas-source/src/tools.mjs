import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL } from './ui.mjs';

// The editor, on the task's worktree. With Debug This Step it stops on the line.
export const editor = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  ${iff('ed.fromTask', `<div style="flex: none; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--sec)">
    <span style="display: flex; color: var(--muted)">${ic('branch', 14)}</span><span style="${MONO}; color: var(--fg); ${ELL}">fix/CRT-733-refuse-late-orders</span><span style="flex: none">the worktree of CRT-733, read only until you choose Edit There</span>
    ${grow}${ghost('Edit There', 'ed.editThere')}${ghost('Back to CRT-733', 'closeTool', { color: 'var(--link)' })}
  </div>`, 'true')}
  <div style="flex: 1; min-height: 0; overflow: auto; padding: 4px 0 16px; ${MONO}; font-size: 13px; line-height: 22px">
    ${each('ed.lines', 'l', `<div style="display: flex; min-width: max-content; background: {{ l.bg }}">
      <span style="flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 4px; width: 56px; padding-right: 6px; color: {{ l.nC }}; user-select: none">${iff('l.bp', `<span title="Breakpoint" style="width: 12px; height: 12px; border-radius: 50%; background: var(--bad)"></span>`)}${iff('l.noBp', `{{ l.n }}`, 'true')}</span>
      <span aria-hidden="true" style="flex: none; width: 3px; margin-right: 13px; background: {{ l.vcs }}"></span>
      <span style="white-space: pre">${code('l.toks')}</span>
      ${iff('l.hasInlay', `<span style="margin-left: 24px; color: var(--inlay); white-space: pre">{{ l.inlay }}</span>`)}
    </div>`, 12)}
  </div>
</div>`;

const dbgBtn = (icon, label, o = {}) => ib(icon, label, 'dbg.act', o);
// The Debug tool window, docked under the editor as in the IDE.
export const bottom = `
<section aria-label="Debug" style="flex: none; height: 300px; display: flex; flex-direction: column; background: var(--island); border-radius: 10px; overflow: hidden">
  <header style="flex: none; display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line)">
    <h2 style="margin: 0 8px 0 0; font-size: 13px; font-weight: 600; color: var(--strong)">Debug</h2>
    <span style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 4px 0 8px; border-radius: 6px; background: var(--tab); box-shadow: inset 0 0 0 1px var(--tab-edge); color: var(--strong); white-space: nowrap"><span style="display: flex; color: var(--muted)">${ic('flow', 14)}</span>Flow step 4: POST /orders${ib('close', 'Close the debug session', 'dbg.stop', { s: 20 })}</span>
    ${sep}
    ${dbgBtn('rerun', 'Rerun', { color: 'var(--ok)' })}${ib('stop', 'Stop', 'dbg.stop', { color: 'var(--bad)', title: 'Stop  \u2318F2' })}
    ${sep}
    ${dbgBtn('resume', 'Resume Program', { color: 'var(--ok)', title: 'Resume Program  \u2325\u2318R' })}${dbgBtn('pause', 'Pause Program')}
    ${sep}
    ${dbgBtn('stepOver', 'Step Over', { title: 'Step Over  F8' })}${dbgBtn('stepInto', 'Step Into', { title: 'Step Into  F7' })}${dbgBtn('stepOut', 'Step Out', { title: 'Step Out  \u21e7F8' })}
    ${sep}
    ${dbgBtn('breakpoints', 'View Breakpoints\u2026')}${dbgBtn('mute', 'Mute Breakpoints')}
    ${grow}
    <div role="tablist" style="display: flex; gap: 2px">
      ${each('dbg.tabs', 't', `<button type="button" role="tab" class="gh" aria-selected="{{ t.on }}" onClick="{{ t.go }}" style="height: 26px; padding: 0 10px; border: 0; border-radius: 6px; background: {{ t.bg }}; color: {{ t.fg }}; white-space: nowrap">{{ t.label }}</button>`, 2)}
    </div>
    ${ib('minus', 'Hide', 'dbg.stop')}
  </header>
  ${iff('dbg.isVars', `<div style="flex: 1; min-height: 0; display: flex">
    <div style="flex: none; width: 34%; min-width: 240px; overflow-y: auto; padding: 4px 6px; border-right: 1px solid var(--line)">
      <div style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; font-size: 12px; color: var(--sec)"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span>Request 4183, stopped at a breakpoint</div>
      <ul aria-label="Frames" style="margin: 0; padding: 0; list-style: none">${each('dbg.frames', 'f', `<li><button type="button" class="row" onClick="{{ f.pick }}" style="display: flex; align-items: center; gap: 6px; width: 100%; height: 24px; padding: 0 8px; border: 0; border-radius: 4px; background: {{ f.bg }}; ${MONO}; font-size: 12px; text-align: left"><span style="color: {{ f.c }}; ${ELL}">{{ f.name }}</span><span style="color: var(--muted); ${ELL}">{{ f.where }}</span></button></li>`, 4)}</ul>
    </div>
    <div style="flex: 1; min-width: 0; overflow-y: auto; padding: 6px 8px">
      <input aria-label="Evaluate expression" value="{{ dbg.expr }}" onChange="{{ dbg.typeExpr }}" placeholder="Evaluate expression (\u21b5) or add a watch (\u21e7\u2318\u21b5)" style="display: block; width: 100%; box-sizing: border-box; height: 26px; margin-bottom: 4px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); ${MONO}; font-size: 12px">
      <ul role="tree" aria-label="Variables" style="margin: 0; padding: 0; list-style: none">${each('dbg.vars', 'v', `<li role="treeitem" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px 0 {{ v.pad }}; border-radius: 4px; background: {{ v.bg }}; ${MONO}; font-size: 12px; white-space: nowrap">
        <span style="flex: none; display: flex; width: 12px; color: var(--muted); transform: rotate({{ v.rot }})">${iff('v.tree', ic('right', 12))}</span>
        ${iff('v.watch', `<span title="Watch" style="display: flex; color: var(--muted)">${ic('eye', 14)}</span>`)}
        <span style="color: {{ v.nameC }}">{{ v.name }}</span><span style="color: var(--muted)">=</span><span style="color: var(--muted)">{{ v.type }}</span><span style="color: {{ v.valC }}; ${ELL}">{{ v.val }}</span>
      </li>`, 6)}</ul>
    </div>
  </div>`, 'true')}
  ${iff('dbg.isConsole', `<div style="flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; ${MONO}; font-size: 12px; line-height: 18px">${each('dbg.out', 'g', `<div style="color: {{ g.c }}; white-space: pre-wrap">{{ g.t }}</div>`, 4)}</div>`)}
</section>`;

// A query console of the Database tool, on the task's test database.
export const dbconsole = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  <div role="toolbar" aria-label="Console" style="flex: none; display: flex; align-items: center; gap: 2px; min-height: 40px; padding: 0 8px; border-bottom: 1px solid var(--line)">
    ${ib('run', 'Execute', 'db.run', { color: 'var(--ok)', title: 'Execute  \u2318\u21b5' })}${ib('clock', 'Browse Query History', 'noop')}${ib('stop', 'Cancel Running Statements', 'noop')}
    ${sep}
    <button type="button" class="btn" aria-haspopup="menu" onClick="{{ db.tx }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg)">Tx: Auto${ic('down', 12)}</button>
    ${grow}
    <span style="display: flex; align-items: center; gap: 6px; padding: 0 6px; font-size: 12px; color: var(--sec)"><span style="display: flex; color: var(--muted)">${ic('db', 14)}</span>orders-test<span style="color: var(--muted)">public</span></span>
    ${ghost('Back to CRT-733', 'closeTool', { color: 'var(--link)' })}
  </div>
  <div style="flex: none; padding: 6px 0; border-bottom: 1px solid var(--line); ${MONO}; font-size: 13px; line-height: 22px">
    ${each('db.sql', 'l', `<div style="display: flex"><span style="flex: none; display: flex; align-items: center; justify-content: flex-end; width: 44px; padding-right: 12px; color: var(--ln)">${iff('l.mark', `<span style="display: flex; color: var(--ok)">${ic('check', 12)}</span>`)}${iff('l.plain', `{{ l.n }}`, 'true')}</span><span style="white-space: pre">${code('l.toks')}</span></div>`, 4)}
  </div>
  <div style="flex: none; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--sec)">
    <span style="color: var(--strong)">Result</span><span style="color: var(--muted)">{{ db.sum }}</span>${grow}${ib('refresh', 'Reload Page', 'db.run')}
  </div>
  <div style="flex: 1; min-height: 0; overflow: auto">
    <table class="t" style="width: 100%; table-layout: fixed; ${MONO}; font-size: 12px">
      <thead><tr>
        <th scope="col" style="width: 5%; height: 24px; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); text-align: right; font-weight: 400; color: var(--muted)">#</th>
        <th scope="col" style="width: 11%; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); text-align: left; font-weight: 400; color: var(--sec)">id</th>
        <th scope="col" style="width: 11%; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); text-align: left; font-weight: 400; color: var(--sec)">shop_id</th>
        <th scope="col" style="width: 27%; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); text-align: left; font-weight: 400; color: var(--sec)">placed_at</th>
        <th scope="col" style="width: 16%; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); text-align: left; font-weight: 400; color: var(--sec)">state</th>
        <th scope="col" style="width: 30%; padding: 0 8px; border-bottom: 1px solid var(--line); text-align: left; font-weight: 400; color: var(--sec)">refused_reason</th>
      </tr></thead>
      <tbody>${each('db.rows', 'r', `<tr style="background: {{ r.bg }}">
        <td style="height: 24px; padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); text-align: right; color: var(--muted)">{{ r.n }}</td>
        <td style="padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); color: var(--fg)">{{ r.id }}</td>
        <td style="padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); color: var(--fg)">{{ r.shop }}</td>
        <td style="padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{{ r.at }}</td>
        <td style="padding: 0 8px; border-bottom: 1px solid var(--line); border-right: 1px solid var(--line); color: {{ r.stateC }}">{{ r.state }}</td>
        <td style="padding: 0 8px; border-bottom: 1px solid var(--line); color: {{ r.whyC }}; font-style: {{ r.whyS }}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{{ r.why }}</td>
      </tr>`, 3)}</tbody>
    </table>
    ${iff('db.hasNote', `<p style="margin: 0; padding: 8px 12px; font-size: 12px; color: var(--sec)">{{ db.note }}</p>`)}
  </div>
</div>`;
