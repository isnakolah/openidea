import { ic, btn, pri, ghost, grow, iff, each, rich, MONO, ELL } from './ui.mjs';

const H = (text, n, extra = '') => `<div style="display: flex; align-items: center; gap: 8px; height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">${text}</h2><span style="font-size: 12px; color: var(--muted)">{{ ${n} }}</span>${extra}</div>`;
const chips = `${iff('p.hasChips', `<span style="display: flex; flex-wrap: wrap; gap: 4px">${each('p.chips', 'c', `<button type="button" class="lnk" onClick="{{ c.open }}" title="{{ c.tip }}" style="padding: 0 2px; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ c.ref }}</button>`, 3)}</span>`)}`;
const kindIcon = (s = 14) => `${iff('p.kUndo', ic('undo', s))}${iff('p.kLock', ic('lock', s))}${iff('p.kClock', ic('clock', s))}${iff('p.kCheck', ic('check', s))}${iff('p.kRule', ic('shield', s))}`;
const badge = `<span style="flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: {{ p.tintBg }}; color: {{ p.c }}">${kindIcon()}</span>`;
const pill = `<span style="flex: none; height: 18px; padding: 0 6px; border-radius: 9px; background: {{ p.tintBg }}; font-size: 11px; line-height: 18px; color: var(--fg); white-space: nowrap">{{ p.count }}</span>`;
const head = `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; min-height: 22px">${badge}<strong style="font-weight: 600; color: var(--strong)">{{ p.title }}</strong>${pill}${chips}</div>`;
const list = (rows) => `<ul style="margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px">${rows}</ul>`;
const panel = `border: 1px solid var(--line); border-radius: 6px; background: var(--elev)`;
// What the record shows, as it is written there: test names, paths, commands and counts.
const evidence = `
<div style="flex: 1 1 300px; max-width: 360px; min-width: 0; display: flex; flex-direction: column; ${panel}">
  <div style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border-bottom: 1px solid var(--line); font-size: 11px; color: var(--muted)"><span>From the record</span>${grow}<span>{{ p.evNote }}</span></div>
  <div class="scol" style="display: flex; flex-direction: column; padding: 4px 8px 5px; overflow-x: auto">
    ${each('p.evLines', 'l', `<div title="{{ l.tip }}" style="display: flex; align-items: center; gap: 6px; min-height: 19px; ${MONO}; font-size: 11px; white-space: nowrap"><span style="flex: none; display: flex; color: {{ l.c }}">${iff('l.bad', ic('fail', 12))}${iff('l.fine', ic('check', 12), 'true')}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ l.t }}</span>${grow}<span style="flex: none; color: var(--muted)">{{ l.ref }}</span></div>`, 3)}
    ${each('p.evBars', 'b', `<div title="{{ b.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 19px; font-size: 11px"><span style="flex: none; width: 26px; color: var(--muted)">{{ b.k }}</span><span aria-hidden="true" style="flex: 1; height: 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: {{ b.w }}; height: 6px; border-radius: 2px; background: {{ b.c }}"></span></span><span style="flex: none; width: 44px; text-align: right; color: var(--sec); font-variant-numeric: tabular-nums">{{ b.v }}</span></div>`, 1)}
  </div>
  <div title="What saying yes changes" style="display: flex; align-items: center; gap: 6px; min-height: 24px; padding: 0 8px; border-top: 1px solid var(--line); border-radius: 0 0 6px 6px; background: var(--d-ins); ${MONO}; font-size: 11px; white-space: nowrap"><span style="flex: none; color: var(--ok)">+</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ p.diff }}</span>${grow}<span style="flex: none; color: var(--sec)">{{ p.diffIn }}</span></div>
</div>`;

// The Lead watches the record for what keeps happening and says what it would change.
export const health = `
<div class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
  <div style="box-sizing: border-box; max-width: 980px; margin: 0 auto; padding: 10px 24px 20px; display: flex; flex-direction: column; gap: 8px">
    <header style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 28px">
      <h1 style="margin: 0; font-size: 15px; font-weight: 600; color: var(--strong)">Health</h1>
      <span style="color: var(--sec)">{{ hv.range }}</span>
      ${grow}
      <span title="{{ hv.keptNote }}" style="display: flex; align-items: baseline; gap: 5px; font-size: 12px; color: var(--muted)">{{ hv.kept }}<button type="button" class="lnk" onClick="{{ hv.openKept }}" style="padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ hv.keptPath }}</button></span>
    </header>
    <dl style="display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin: 0">
      ${each('hv.tiles', 't', `<div title="{{ t.tip }}" style="display: flex; flex-direction: column; gap: 2px; padding: 8px 10px 8px 12px; border: 1px solid var(--line); border-radius: 8px">
        <dt style="display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted)"><span style="display: flex; color: {{ t.c }}">${iff('t.iDone', ic('check', 12))}${iff('t.iBack', ic('undo', 12))}${iff('t.iRestart', ic('rerun', 12))}${iff('t.iWait', ic('clock', 12))}${iff('t.iAsk', ic('bell', 12))}</span>{{ t.k }}</dt>
        <dd style="display: flex; align-items: flex-end; gap: 8px; margin: 0"><span style="font-size: 15px; font-weight: 600; line-height: 20px; color: var(--strong); font-variant-numeric: tabular-nums; white-space: nowrap">{{ t.v }}</span>${grow}<span aria-hidden="true" style="display: flex; align-items: flex-end; gap: 2px; height: 18px">${each('t.days', 'd', `<span title="{{ d.tip }}" style="width: 5px; height: {{ d.h }}; border-radius: 1.5px; background: {{ d.c }}"></span>`, 7)}</span></dd>
        <dd style="margin: 0; font-size: 12px; line-height: 16px; color: var(--sec); ${ELL}">{{ t.note }}</dd>
      </div>`, 5)}
    </dl>
    <section aria-label="Suggestions" style="display: flex; flex-direction: column">
      ${H('The Lead suggests', 'hv.nSuggest', `<span style="font-size: 12px; color: var(--muted)">Each one changes one thing, and can be taken back</span>`)}
      ${iff('hv.hasSuggest', list(each('hv.suggest', 'p', `<li style="display: flex; flex-wrap: wrap; align-items: flex-start; gap: 10px 16px; padding: 10px 10px 10px 12px; border-top: {{ p.top }}">
        <div style="flex: 1 1 380px; min-width: 0; display: flex; flex-direction: column; gap: 4px">
          ${head}
          <div style="max-width: 68ch; padding-left: 30px; color: var(--sec); text-wrap: pretty">${rich('p.parts')}</div>
          <div style="max-width: 68ch; padding-left: 30px; color: var(--fg); text-wrap: pretty">${rich('p.propose')}</div>
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 4px 0 0 30px">${pri('{{ p.yes }}', 'p.apply')}${btn('{{ p.no }}', 'p.later')}${ghost('Show the Tasks', 'p.show')}</div>
        </div>
        ${evidence}
      </li>`, 3)), 'true')}
      ${iff('hv.hasSuggest', `<p style="margin: 0; padding: 10px 12px; border: 1px dashed var(--edge); border-radius: 8px; color: var(--muted)">{{ hv.none }}</p>`, 'false').replace('value="{{ hv.hasSuggest }}"', 'value="{{ hv.noSuggest }}"')}
    </section>
    <section aria-label="Fixed by itself" style="display: flex; flex-direction: column">
      ${H('Fixed by itself', 'hv.nHealed')}
      ${list(each('hv.healed', 'p', `<li style="display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px 16px; padding: 8px 10px 9px 12px; border-top: {{ p.top }}">
        <div style="flex: 1; min-width: 320px; display: flex; flex-direction: column; gap: 3px">
          ${head}
          <div style="max-width: 76ch; padding-left: 30px; color: var(--sec); text-wrap: pretty">${rich('p.parts')}</div>
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; padding-left: 30px; font-size: 12px"><code style="padding: 1px 6px; border-radius: 4px; background: var(--elev); ${MONO}; font-size: 11px; color: var(--fg)">{{ p.tech }}</code><span style="color: var(--muted)">{{ p.techNote }}</span></div>
        </div>
        ${iff('p.hasUndo', `<div style="flex: none; padding-top: 2px">${ghost('{{ p.undo }}', 'p.runUndo')}</div>`)}
      </li>`, 2))}
    </section>
    <section aria-label="In effect" style="display: flex; flex-direction: column">
      ${H('In effect, and what it changed', 'hv.nRules')}
      ${list(each('hv.rules', 'p', `<li style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; padding: 8px 10px 8px 12px; border-top: {{ p.top }}">
        <div style="flex: 1 1 320px; min-width: 0; display: flex; flex-direction: column; gap: 2px">
          ${head}
          <div style="padding-left: 30px; font-size: 12px; color: var(--muted)">{{ p.metric }}</div>
        </div>
        <div title="{{ p.effect }}" style="flex: none; width: 250px; display: grid; grid-template-columns: 40px 1fr 56px; align-items: center; gap: 2px 8px; font-size: 11px">
          <span style="color: var(--muted)">Before</span><span aria-hidden="true" style="height: 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: {{ p.wasW }}; height: 6px; border-radius: 2px; background: var(--muted)"></span></span><span style="text-align: right; color: var(--sec); font-variant-numeric: tabular-nums">{{ p.was }}</span>
          <span style="color: var(--muted)">Since</span><span aria-hidden="true" style="height: 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: {{ p.nowW }}; height: 6px; border-radius: 2px; background: var(--ok)"></span></span><span style="text-align: right; color: var(--fg); font-variant-numeric: tabular-nums">{{ p.now }}</span>
        </div>
        <div style="flex: none">${ghost('Remove', 'p.remove')}</div>
      </li>`, 2))}
    </section>
    ${iff('hv.hasLater', `<section aria-label="Put off" style="display: flex; flex-direction: column">
      ${H('Put off', 'hv.nLater')}
      ${list(each('hv.later', 'p', `<li style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding: 8px 10px 8px 12px; border-top: {{ p.top }}">
        <div style="flex: 1; min-width: 320px; display: flex; flex-direction: column; gap: 2px">
          ${head}
          <div style="max-width: 72ch; padding-left: 30px; color: var(--sec); text-wrap: pretty">${rich('p.propose')}</div>
        </div>
        <div style="flex: none">${ghost('Bring Back', 'p.back')}</div>
      </li>`, 1))}
    </section>`)}
  </div>
</div>`;
