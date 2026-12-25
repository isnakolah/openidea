import { ic, btn, ghost, ib, grow, av, iff, each, MONO, ELL } from './ui.mjs';

const NUM = 'font-variant-numeric: tabular-nums';
const H = (text, extra = '') => `<div style="display: flex; align-items: center; gap: 8px; height: 26px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">${text}</h2>${extra}</div>`;
const swatch = (c) => `<span aria-hidden="true" style="flex: none; width: 8px; height: 8px; border-radius: 2px; background: ${c}"></span>`;
// One bar per row, thin, grown from the left edge; a second segment sits after a 2px gap.
const bar = (segs) => `<span aria-hidden="true" style="flex: 1; min-width: 40px; display: flex; gap: 2px; height: 8px">${segs}</span>`;
const seg = (w, c, o = 1, round = '2px') => `<span style="flex: none; width: ${w}; height: 8px; border-radius: ${round}; background: ${c}; opacity: ${o}"></span>`;
const box = `padding: 8px 12px 10px; border: 1px solid var(--line); border-radius: 8px`;

// What the task used, in the forms the agent chat's session info already has: totals, who and
// what used the tokens, how full the context is, and the turn that used the most.
export const usage = `
<div class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
  <div style="box-sizing: border-box; max-width: 960px; margin: 0 auto; padding: 12px 20px 16px; display: flex; flex-direction: column; gap: 10px">
    <div role="toolbar" aria-label="Usage" style="display: flex; align-items: center; gap: 6px; height: 24px">
      <button type="button" class="btn" onClick="{{ us.scopeMenu }}" aria-haspopup="menu" aria-label="Show usage of" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap">{{ us.scope }}${ic('down', 12)}</button>
      <span style="min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ us.asOf }}</span>
      ${grow}
      ${ghost('Open Trace', 'us.trace', { title: 'Every turn and tool call on a timeline, in the session\u2019s Usage and Trace' })}
      ${ib('copy', 'Copy Trace as OpenTelemetry', 'us.otel', { s: 24 })}
    </div>
    <dl style="display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin: 0">
      ${each('us.tiles', 't', `<div style="display: flex; flex-direction: column; gap: 1px; ${box}; padding: 8px 12px">
        <dt style="font-size: 12px; color: var(--muted)">{{ t.k }}</dt>
        <dd style="margin: 0; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--strong); ${NUM}">{{ t.v }}</dd>
        <span style="min-height: 16px; font-size: 11px; color: var(--muted); ${ELL}">{{ t.note }}</span>
      </div>`, 5)}
    </dl>
    <div style="display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 10px; align-items: start">
      <div style="display: flex; flex-direction: column; gap: 10px; min-width: 0">
        <section aria-label="Tokens by agent" style="display: flex; flex-direction: column; ${box}">
          ${H('By agent', `${grow}<span style="display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--muted)">${swatch('var(--info)')}new<span style="width: 4px"></span>${swatch('color-mix(in srgb, var(--info) 38%, var(--track))')}from cache</span>`)}
          ${each('us.agents', 'a', `<div title="{{ a.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 28px">
            ${av('a.who', 18)}
            <span style="flex: none; width: 150px; min-width: 0; display: flex; align-items: baseline; gap: 6px"><span style="color: var(--fg)">{{ a.who.name }}</span><span style="min-width: 0; font-size: 11px; color: var(--muted); ${ELL}">{{ a.model }}</span></span>
            ${bar(`${seg('{{ a.wNew }}', 'var(--info)')}${seg('{{ a.wCached }}', 'color-mix(in srgb, var(--info) 38%, var(--track))')}`)}
            <span style="flex: none; width: 40px; text-align: right; color: var(--fg); ${NUM}">{{ a.tok }}</span>
            <span style="flex: none; width: 44px; text-align: right; font-size: 12px; color: var(--muted); ${NUM}">{{ a.cost }}</span>
          </div>`, 4)}
        </section>
        <section aria-label="Tokens by status" style="display: flex; flex-direction: column; ${box}">
          ${H('By status')}
          ${each('us.steps', 's', `<div title="{{ s.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 23px">
            <span style="flex: none; width: 176px; min-width: 0; display: flex; align-items: center; gap: 6px; color: var(--fg)">${iff('s.again', `<span style="flex: none; display: flex; color: var(--warn)">${ic('undo', 12)}</span>`)}<span style="min-width: 0; ${ELL}">{{ s.name }}</span></span>
            ${bar(seg('{{ s.w }}', '{{ s.c }}'))}
            <span style="flex: none; width: 40px; text-align: right; color: var(--fg); ${NUM}">{{ s.tok }}</span>
            <span style="flex: none; width: 44px"></span>
          </div>`, 4)}
          ${iff('us.hasRework', `<p style="display: flex; align-items: center; gap: 6px; margin: 4px 0 0; font-size: 12px; color: var(--sec)"><span style="flex: none; display: flex; color: var(--warn)">${ic('undo', 12)}</span>{{ us.rework }}</p>`)}
        </section>
        <section aria-label="Where the time went" style="display: flex; flex-direction: column; ${box}">
          ${H('Time', `<span style="font-size: 12px; color: var(--muted)">{{ us.timeNote }}</span>`)}
          <div aria-hidden="true" style="display: flex; gap: 2px; height: 8px; margin: 2px 0 6px">${each('us.time', 't', `<span title="{{ t.tip }}" style="flex: none; width: {{ t.w }}; height: 8px; border-radius: 2px; background: {{ t.c }}"></span>`, 4)}</div>
          <ul style="display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; margin: 0; padding: 0; list-style: none">
            ${each('us.time', 't', `<li style="display: flex; align-items: center; gap: 6px; min-height: 22px; font-size: 12px"><span aria-hidden="true" style="flex: none; width: 8px; height: 8px; border-radius: 2px; background: {{ t.c }}"></span><span style="flex: 1; min-width: 0; color: var(--fg); ${ELL}">{{ t.name }}</span><span style="flex: none; color: var(--muted); ${NUM}">{{ t.v }}</span></li>`, 4)}
          </ul>
        </section>
        <section aria-label="Machine" style="display: flex; flex-direction: column; ${box}">
          ${H('Machine', `<span title="{{ us.treeTip }}" style="${MONO}; font-size: 12px; color: var(--muted)">{{ us.tree }}</span>${grow}<button type="button" class="lnk" onClick="{{ us.openLimits }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Limits</button>`)}
          ${each('us.machine', 'r', `<div title="{{ r.tip }}" style="display: flex; align-items: center; gap: 10px; min-height: 24px"><span style="flex: none; width: 72px; color: var(--fg)">{{ r.name }}</span><span aria-hidden="true" style="position: relative; flex: 1; display: flex; height: 6px; border-radius: 2px; background: var(--track)"><span style="flex: none; width: {{ r.w }}; border-radius: 2px; background: var(--info)"></span><span style="position: absolute; left: {{ r.peak }}; top: -3px; width: 1.5px; height: 12px; background: var(--strong)"></span></span><span style="flex: none; width: 150px; text-align: right; font-size: 12px; color: var(--sec); white-space: nowrap; ${NUM}"><span style="color: var(--fg)">{{ r.now }}</span>, {{ r.note }}</span></div>`, 3)}
          <p style="margin: 4px 0 0; font-size: 12px; color: var(--sec); text-wrap: pretty">{{ us.machineNote }}</p>
        </section>
      </div>
      <div style="display: flex; flex-direction: column; gap: 10px; min-width: 0">
        <section aria-label="Context" style="display: flex; flex-direction: column; ${box}">
          ${H('Context', `${av('us.ctxWho', 16)}<span style="font-size: 12px; color: var(--muted)">the Builder\u2019s session</span>${grow}<span style="font-size: 15px; font-weight: 600; color: var(--strong); ${NUM}">{{ us.ctxPct }}</span><span style="font-size: 12px; color: var(--muted); ${NUM}">{{ us.ctxDetail }}</span>`)}
          <div aria-hidden="true" style="position: relative; display: flex; gap: 2px; height: 8px; margin: 4px 0 14px; border-radius: 2px; background: var(--track)">
            ${each('us.ctx', 'c', `<span title="{{ c.tip }}" style="flex: none; width: {{ c.w }}; height: 8px; border-radius: 2px; background: {{ c.c }}; box-shadow: 2px 0 0 var(--island)"></span>`, 4)}
            <span style="position: absolute; left: 80%; top: -3px; width: 1.5px; height: 14px; background: var(--sec)"></span>
            <span style="position: absolute; left: 80%; top: 12px; transform: translateX(-50%); font-size: 11px; color: var(--muted); white-space: nowrap">auto-compact</span>
          </div>
          <ul style="display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; margin: 0; padding: 0; list-style: none">
            ${each('us.ctx', 'c', `<li style="display: flex; align-items: center; gap: 6px; min-height: 22px; font-size: 12px"><span aria-hidden="true" style="flex: none; width: 8px; height: 8px; border-radius: 2px; background: {{ c.c }}"></span><span style="flex: 1; min-width: 0; color: var(--fg); ${ELL}">{{ c.name }}</span><span style="flex: none; color: var(--muted); ${NUM}">{{ c.tok }}</span></li>`, 4)}
          </ul>
        </section>
        <section aria-label="Tokens per turn" style="display: flex; flex-direction: column; ${box}">
          ${H('Per turn', `<span style="font-size: 12px; color: var(--muted)">{{ us.turnCount }}</span>`)}
          <div role="img" aria-label="Tokens per turn" style="display: flex; align-items: flex-end; gap: 2px; height: 56px; padding-top: 2px; border-bottom: 1px solid var(--line)">
            ${each('us.turns', 't', `<span title="{{ t.tip }}" style="flex: 1; max-width: 24px; height: {{ t.h }}; border-radius: 3px 3px 0 0; background: {{ t.c }}"></span>`, 8)}
          </div>
          <p style="margin: 6px 0 0; font-size: 12px; color: var(--sec); text-wrap: pretty">{{ us.turnNote }}</p>
        </section>
        <section aria-label="Tokens by tool" style="display: flex; flex-direction: column; ${box}">
          ${H('By tool')}
          ${each('us.tools', 't', `<div title="{{ t.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 24px">
            <span style="flex: none; width: 76px; color: var(--fg); ${ELL}">{{ t.name }}</span>
            <span style="flex: none; width: 56px; font-size: 12px; color: var(--muted); ${NUM}">{{ t.calls }}</span>
            ${bar(seg('{{ t.w }}', 'var(--info)'))}
            <span style="flex: none; width: 36px; text-align: right; color: var(--fg); ${NUM}">{{ t.tok }}</span>
          </div>`, 4)}
        </section>
        <section aria-label="Loaded for the agents" style="display: flex; flex-direction: column; ${box}">
          ${H('Loaded for the agents', `${grow}<span style="font-size: 11px; color: var(--muted)">used of loaded</span><span style="flex: none; width: 52px; text-align: right; font-size: 11px; color: var(--muted)">each turn</span>`)}
          ${each('us.loaded', 'l', `<div title="{{ l.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 24px">
            <span style="flex: none; width: 92px; color: var(--fg); ${ELL}">{{ l.name }}</span>
            <span style="flex: 1; min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ l.what }}</span>
            <span style="flex: none; font-size: 12px; color: {{ l.c }}; ${NUM}">{{ l.used }}</span>
            <span style="flex: none; width: 52px; text-align: right; color: var(--fg); ${NUM}">{{ l.tok }}</span>
          </div>`, 4)}
          ${iff('us.hasUnused', `<p style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 4px 0 0; font-size: 12px; color: var(--sec)"><span style="min-width: 0; text-wrap: pretty">{{ us.unused }}</span><button type="button" class="lnk" onClick="{{ us.dropUnused }}" style="flex: none; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Turn Them Off for This Task</button></p>`)}
        </section>
      </div>
    </div>
  </div>
</div>`;

const row = (label, barHtml, value, w = 96) => `<div title="{{ r.tip }}" style="display: flex; align-items: center; gap: 10px; min-height: 24px"><span style="flex: none; width: 72px; color: var(--fg); ${ELL}">${label}</span>${barHtml}<span style="flex: none; width: ${w}px; text-align: right; font-size: 12px; color: var(--sec); white-space: nowrap; ${NUM}">${value}</span></div>`;
const HATCH = 'repeating-linear-gradient(135deg, {{ r.c }} 0 2px, transparent 2px 4px)';

// Machine, plan and spend in one small popup, opened from the ring in the status bar.
export const limitsButton = `
<button type="button" class="ib" onClick="{{ lim.toggle }}" aria-label="Limits" aria-haspopup="dialog" aria-expanded="{{ lim.expanded }}" title="{{ lim.ringTip }}" style="position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 26px; height: 22px; padding: 0; border: 0; border-radius: 4px; background: none"><span aria-hidden="true" style="width: 14px; height: 14px; border-radius: 50%; background: conic-gradient({{ lim.ringC }} {{ lim.ring }}, var(--track) 0); -webkit-mask: radial-gradient(circle, transparent 3.6px, black 4.2px); mask: radial-gradient(circle, transparent 3.6px, black 4.2px)"></span>${iff('lim.hasWait', `<span aria-hidden="true" style="position: absolute; top: 1px; right: 2px; width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span>`)}</button>`;
export const limitsPop = iff('lim.open', `
<button type="button" aria-label="Close Limits" onClick="{{ lim.close }}" style="position: fixed; inset: 0; z-index: 18; padding: 0; border: 0; background: none"></button>
<section role="dialog" data-mo="limpop" data-mo-in="pop" data-mo-out="pop" data-mo-at="bottom" aria-label="Limits" style="position: fixed; right: 8px; bottom: 32px; z-index: 19; width: 404px; box-sizing: border-box; display: flex; flex-direction: column; padding: 8px 12px 10px; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
  <div style="display: flex; align-items: center; gap: 8px; height: 28px"><strong style="font-weight: 600; color: var(--strong)">Limits</strong><span title="{{ lim.scopeTip }}" style="min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ lim.scope }}</span>${grow}${ghost('Change\u2026', 'lim.change')}${ib('close', 'Close', 'lim.close', { s: 24 })}</div>
  ${each('lim.res', 'r', row('{{ r.name }}', `<span aria-hidden="true" style="position: relative; flex: 1; display: flex; gap: 2px; height: 6px; border-radius: 2px; background: var(--track)"><span style="flex: none; width: {{ r.wUsed }}; border-radius: 2px; background: {{ r.c }}"></span><span style="flex: none; width: {{ r.wHeld }}; border-radius: 2px; background: ${HATCH}"></span><span style="position: absolute; left: {{ r.peak }}; top: -3px; width: 1.5px; height: 12px; background: var(--strong)"></span></span>`, '{{ r.value }}'), 3)}
  <div style="display: flex; align-items: center; gap: 6px; height: 22px; font-size: 11px; color: var(--muted)">
    <span aria-hidden="true" style="width: 8px; height: 6px; border-radius: 2px; background: var(--info)"></span>in use
    <span aria-hidden="true" style="width: 10px; height: 6px; margin-left: 6px; border-radius: 2px; background: repeating-linear-gradient(135deg, var(--info) 0 2px, transparent 2px 4px)"></span>reserved
    <span aria-hidden="true" style="width: 1.5px; height: 10px; margin-left: 6px; background: var(--strong)"></span>peak today
    ${grow}${ghost('Clean Up\u2026', 'lim.clean')}
  </div>
  ${iff('lim.hasWait', `<div style="display: flex; gap: 6px; margin: 2px 0 4px; padding: 6px 8px; border: 1px solid var(--warn-edge); border-radius: 6px; background: var(--elev); font-size: 12px; color: var(--fg)"><span style="flex: none; display: flex; height: 17px; align-items: center; color: var(--warn)">${ic('hourglass', 12)}</span><span style="min-width: 0; text-wrap: pretty">{{ lim.wait }}</span></div>`)}
  <div style="height: 1px; margin: 4px 0; background: var(--edge-pop)"></div>
  <div style="display: flex; align-items: center; gap: 10px; height: 22px; font-size: 12px; color: var(--muted)"><span style="flex: 1">What uses it</span><span style="flex: none; width: 52px; text-align: right">Cores</span><span style="flex: none; width: 60px; text-align: right">Memory</span><span style="flex: none; width: 60px; text-align: right">Disk</span></div>
  ${each('lim.trees', 'w', `<div style="display: flex; align-items: center; gap: 10px; min-height: 22px; font-size: 12px"><span style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px">${iff('w.isTree', av('w.who', 16), 'true')}${iff('w.isIde', `<span style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; color: var(--sec)">${ic('window', 14)}</span>`)}<span style="flex: none; font-family: {{ w.font }}; color: var(--fg)">{{ w.name }}</span><span style="min-width: 0; color: var(--muted); ${ELL}">{{ w.what }}</span></span><span style="flex: none; width: 52px; text-align: right; color: var(--sec); ${NUM}">{{ w.cpu }}</span><span style="flex: none; width: 60px; text-align: right; color: var(--sec); ${NUM}">{{ w.mem }}</span><span style="flex: none; width: 60px; text-align: right; color: var(--sec); ${NUM}">{{ w.disk }}</span></div>`, 5)}
  <p style="margin: 4px 0 0; font-size: 11px; line-height: 15px; color: var(--muted); text-wrap: pretty">{{ lim.rule }}</p>
  <div style="height: 1px; margin: 6px 0 4px; background: var(--edge-pop)"></div>
  <div style="height: 22px; display: flex; align-items: center; font-size: 12px; color: var(--muted)">Plan</div>
  ${each('lim.plan', 'r', row('{{ r.name }}', `<span aria-hidden="true" style="position: relative; flex: 1; display: flex; height: 6px; border-radius: 2px; background: var(--track)"><span style="flex: none; width: {{ r.w }}; border-radius: 2px; background: {{ r.c }}"></span><span title="Where an even pace would put you" style="position: absolute; left: {{ r.pace }}; top: -3px; width: 1.5px; height: 12px; background: var(--sec)"></span></span>`, '<span style="color: var(--fg)">{{ r.value }}</span>, {{ r.resets }}', 150), 2)}
  <div style="height: 1px; margin: 6px 0 4px; background: var(--edge-pop)"></div>
  <div style="display: flex; align-items: flex-end; gap: 12px">
    <div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
      <span style="font-size: 12px; color: var(--muted)">Spend</span>
      <span style="display: flex; align-items: baseline; gap: 6px"><strong style="font-size: 15px; line-height: 22px; font-weight: 600; color: var(--strong); ${NUM}">{{ lim.spend }}</strong><span style="font-size: 12px; color: var(--muted)">{{ lim.spendNote }}</span></span>
      <span style="font-size: 11px; color: var(--muted); text-wrap: pretty">{{ lim.missing }}</span>
    </div>
    <div role="img" aria-label="Spend of the last seven days" style="flex: none; display: flex; align-items: flex-end; gap: 2px; width: 92px; height: 36px">${each('lim.days', 'd', `<span title="{{ d.tip }}" style="flex: 1; height: {{ d.h }}; border-radius: 2px 2px 0 0; background: {{ d.c }}"></span>`, 7)}</div>
  </div>
  <div style="display: flex; margin-top: 6px"><button type="button" class="lnk" onClick="{{ lim.byDay }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">By Day and Task</button></div>
</section>`);
