import { ic, btn, pri, ghost, ib, av, grow, iff, each, MONO, ELL, sglyph } from './ui.mjs';

/* ---------- the scale: three steps that exist, three that are new ---------- */
export const TOKENS = [
  ['--dur-fast', 80, 'Hover and press, and everything that goes'],
  ['--dur', 140, 'Menus, dialogs, counts, words that change'],
  ['--dur-slow', 220, 'Rows, folds and windows: what makes room'],
  ['--dur-move', 280, 'A thing that travels to another place', 1],
  ['--dur-read', 440, 'An answer, read as it lands. At most this', 1],
  ['--dur-trace', 600, 'The tint on a new arrival fades', 1],
];
export const motionCss = `
[data-theme]{--ease:cubic-bezier(.2,0,0,1);--ease-leave:cubic-bezier(.4,0,1,1);--dur-fast:80ms;--dur:140ms;--dur-slow:220ms;--dur-move:280ms;--dur-read:440ms;--dur-trace:600ms}
[data-mo-busy]{overflow:clip!important}
[data-mo-trace]{position:relative}
[data-mo-trace]::after{content:"";position:absolute;inset:0;border-radius:inherit;background:var(--accent-soft);opacity:0;pointer-events:none}
.mo-dots{flex:none;display:inline-flex;align-items:center;gap:3px;height:18px;color:var(--sec)}
.mo-dots i{width:3px;height:3px;border-radius:50%;background:currentColor;opacity:.3;animation:moWrite 1.2s ease-in-out infinite}
.mo-dots i:nth-child(2){animation-delay:.16s}.mo-dots i:nth-child(3){animation-delay:.32s}
@keyframes moWrite{0%,60%,100%{opacity:.3}30%{opacity:1}}
.mo-pill{transform-origin:0 0;position:absolute;inset:0;z-index:-1;border-radius:inherit;background:var(--tb-press)}
.mo-bar{transform-origin:0 50%;transition:transform var(--dur-slow) var(--ease)}
.mo-turn,svg[style*="rotate("]{transition:transform var(--dur-slow) var(--ease)}
.mo-t{transition:background-color var(--dur-fast) var(--ease),color var(--dur-fast) var(--ease),border-color var(--dur-fast) var(--ease)}
@media (prefers-reduced-motion:reduce){.mo-dots i{animation:none;opacity:.7}.mo-bar,.mo-turn,.mo-t,svg[style*="rotate("]{transition:none}}
.mo-calm .mo-dots i{animation:none;opacity:.7}.mo-calm .mo-bar,.mo-calm .mo-turn,.mo-calm svg[style*="rotate("]{transition:none}
.mo-slow .mo-bar,.mo-slow .mo-turn{transition-duration:880ms}.mo-slow .mo-dots i{animation-duration:4.8s}
`;
// The sign that somebody is writing: three dots, only while it is true.
export const dots = '<span aria-hidden="true" class="mo-dots"><i></i><i></i><i></i></span>';

// The mark of what is chosen in a row of choices: one thing that slides from the last choice to the next.
export const mark = (flag, key, bg = '') => `<sc-if value="{{ ${flag} }}" hint-placeholder-val="{{ false }}"><span data-mo="pill:${key}" data-mo-fit aria-hidden="true" class="mo-pill"${bg ? ` style="background: ${bg}"` : ''}></span></sc-if>`;

/* ---------- the sheet ---------- */
const SMALL = 'font-size: 12px; line-height: 16px; color: var(--muted)';
const bubble = (key, text, from = '') => `<div data-mo="${key}" data-mo-in="row" ${from ? `data-mo-from="${from}"` : ''} style="display: flex; justify-content: flex-end"><div data-mo-words style="padding: 5px 10px; border-radius: 6px; background: var(--hover); line-height: 18px">${text}</div></div>`;
const small = (t) => `<span style="${SMALL}">${t}</span>`;

const ask = `<div style="flex: 1; height: 72px; display: flex; flex-direction: column; justify-content: flex-end; gap: 6px">
  ${iff('ms.askSent', bubble('sp:ask:msg', 'Which task is closest to done?', 'sp:ask:box'), 'true')}
  <div style="display: flex; align-items: center; height: 32px; padding: 0 4px 0 0; border: 1px solid var(--edge); border-radius: 8px; background: var(--field)"><input data-mo="sp:ask:box" data-mo-still readonly tabindex="-1" aria-label="Sample message box" value="{{ ms.askBox }}" placeholder="Message the Lead" style="flex: 1; min-width: 0; height: 30px; box-sizing: border-box; padding: 0 10px; border: 0; background: none; color: var(--fg); outline: none"><span style="display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; background: {{ ms.askBg }}; color: {{ ms.askFg }}">${ic('arrowUp', 14)}</span></div>
</div>`;
const answer = `<div style="flex: 1; height: 76px; display: flex; flex-direction: column; justify-content: flex-end">
  ${iff('ms.anBusy', `<div data-mo="sp:an:busy" data-mo-in="fade" data-mo-out="fade" style="display: flex; align-items: center; gap: 6px; height: 20px; font-size: 12px; color: var(--sec)">${av('ms.lead')}<span>Lead is reading it</span>${dots}</div>`)}
  ${iff('ms.anSaid', `<div data-mo="sp:an:said" data-mo-in="say" data-mo-from="sp:an:busy"><div style="display: flex; align-items: center; gap: 6px; height: 20px">${av('ms.lead')}<strong style="font-weight: 600; color: var(--strong)">Lead</strong>${small('now')}</div><div data-mo-read style="padding-left: 24px; line-height: 18px">#49 Waiting list is closest. Its queue rules are written and one check is still open. It should reach review in about 20 minutes.</div></div>`, 'true')}
</div>`;
const row = `<div data-mo="sp:row" data-mo-size style="align-self: flex-start; flex: 1; display: flex; flex-direction: column">${each('ms.rows', 'r', `<div data-mo="sp:row:{{ r.k }}" data-mo-in="row" data-mo-trace style="flex: none; display: flex; align-items: center; gap: 10px; height: 26px; padding: 0 6px; border-radius: 4px; font-size: 12px; color: var(--sec)">${sglyph('r.g')}<span style="flex: 1; min-width: 0; ${ELL}">{{ r.t }}</span><span style="flex: none; font-size: 11px; color: var(--muted)">{{ r.time }}</span></div>`, 3)}</div>`;
const lane = (id, name, list, n, g) => `<div data-mo-list="sp:${id}" style="flex: 1 1 0; min-width: 0; align-self: stretch; padding-top: 10px; display: flex; flex-direction: column; gap: 6px"><div style="display: flex; align-items: center; gap: 6px; height: 18px; font-size: 12px">${sglyph(g)}<b style="font-weight: 600; color: var(--strong)">${name}</b><span style="color: var(--muted)"><span data-mo="sp:${id}:n" data-mo-on="num" data-mo-v="{{ ${n} }}" style="display: inline-block">{{ ${n} }}</span></span></div>
  ${each(list, 'c', `<div data-mo="sp:{{ c.k }}" style="display: flex; flex-direction: column; padding: 6px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--elev)"><span style="${MONO}; font-size: 11px; line-height: 14px; color: var(--muted)">#49</span><span style="font-weight: 600; color: var(--strong)">Waiting list</span></div>`, 1)}</div>`;
const card = `${lane('colA', 'Building', 'ms.colA', 'ms.nA', 'ms.gA')}<span style="align-self: stretch; width: 1px; background: var(--line)"></span>${lane('colB', 'Testing', 'ms.colB', 'ms.nB', 'ms.gB')}`;
const num = (key, v, css = '') => `<span data-mo="sp:n:${key}" data-mo-on="num" data-mo-v="{{ ${v} }}" style="display: inline-block; font-variant-numeric: tabular-nums; ${css}">{{ ${v} }}</span>`;
const count = `<span style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 6px; background: var(--elev); color: var(--strong)"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span><span>${num('need', 'ms.nNeed')} need you</span></span>
  <span style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 6px; background: var(--elev); color: var(--strong)">Checks ${num('done', 'ms.nDone', 'font-size: 12px; color: var(--muted)')}</span>
  <span style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 6px; background: var(--elev); color: var(--strong)">Done ${num('sent', 'ms.nSent', 'font-size: 12px; color: var(--muted)')}</span>`;
const wait = `<div data-mo="sp:wait" data-mo-size style="flex: 1; align-self: flex-end; box-sizing: border-box; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--elev); overflow: hidden">
  <div style="display: flex; align-items: center; height: 26px; padding: 0 10px; font-size: 12px"><b style="flex: 1; font-weight: 600; color: var(--strong)">Waits for you</b><span style="color: var(--warn)">${num('wait', 'ms.nWait')} blocking</span></div>
  ${each('ms.waits', 'w', `<div data-mo="sp:{{ w.k }}" data-mo-in="row" data-mo-out="row" style="display: flex; align-items: center; gap: 6px; height: 27px; box-sizing: border-box; padding: 0 10px; border-top: 1px solid var(--edge-pop); font-size: 12px"><span style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span><span style="flex: none; ${MONO}; color: var(--link)">{{ w.ref }}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ w.q }}</span></div>`, 1)}</div>`;
const check = `<div style="flex: 1; display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px"><span data-mo="sp:ck" data-mo-on="draw" data-mo-v="{{ ms.ckV }}" style="flex: none; display: flex">${iff('ms.ckOk', `<span style="display: flex; color: var(--ok)">${ic('check')}</span>`, 'true')}${iff('ms.ckNo', `<span style="display: flex; color: var(--faint)">${ic('ring')}</span>`)}</span><span style="flex: 1; min-width: 0; ${ELL}">The refusal says when the shop opens again</span><span style="flex: none; font-size: 12px; color: var(--muted)">${num('ck', 'ms.ckN')}</span></div>`;
const bar = `<span style="flex: none; color: var(--sec); white-space: nowrap">Build of CRT-733</span><span aria-hidden="true" style="flex: 1; height: 4px; border-radius: 2px; background: var(--track); overflow: hidden"><span class="mo-bar" style="display: block; height: 4px; background: var(--accent); transform: {{ ms.bar }}"></span></span><span style="flex: none; width: 74px; display: flex; align-items: center; justify-content: flex-end; font-size: 12px; color: var(--sec); font-variant-numeric: tabular-nums">${iff('ms.barRun', '{{ ms.barPct }}')}${iff('ms.barDone', `<span data-mo="sp:bar:ok" data-mo-in="fade" style="display: flex; align-items: center; gap: 4px; white-space: nowrap"><span style="display: flex; color: var(--ok)">${ic('check', 14)}</span>Built</span>`, 'true')}</span>`;
const mi = (t) => `<div style="display: flex; align-items: center; height: 26px; padding: 0 8px; border-radius: 4px">${t}</div>`;
const menu = `<div style="align-self: flex-start; position: relative"><span aria-hidden="true" style="display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border-radius: 4px; background: var(--tb-hover); font-size: 12px; color: var(--sec)">Newest First${ic('down', 12)}</span>
  ${iff('ms.menu', `<div data-mo="sp:menu" data-mo-in="pop" data-mo-out="pop" style="position: absolute; left: 0; top: 27px; z-index: 2; width: 180px; box-sizing: border-box; padding: 3px; border: 1px solid var(--edge-pop); border-radius: 8px; background: var(--popup); box-shadow: var(--sh-pop)">${mi('Newest First')}${mi('Oldest First')}</div>`)}</div>`;
const fold = `<div data-mo="sp:fold" data-mo-size style="align-self: flex-start; flex: 1; border: 1px solid var(--line); border-radius: 8px"><div style="display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 10px"><span style="display: flex; color: var(--info)">${ic('ticket', 14)}</span><span style="${MONO}; font-size: 12px; color: var(--link)">CRT-733</span><span style="flex: 1; font-weight: 600; color: var(--strong)">Late orders are accepted</span><span class="mo-turn" style="display: flex; color: var(--muted); transform: {{ ms.foldRot }}">${ic('right', 12)}</span></div>
  ${iff('ms.fold', `<div data-mo="sp:fold:in" data-mo-in="fade" data-mo-out="fold" style="padding: 6px 12px 8px 32px; border-top: 1px solid var(--line); line-height: 18px">Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted.</div>`)}</div>`;
const pill = `<div style="display: flex; gap: 4px">${each('ms.pills', 'p', `<span style="position: relative; isolation: isolate; display: flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 4px; font-size: 12px; color: {{ p.fg }}">${iff('p.sel', '<span data-mo="sp:pill" data-mo-fit aria-hidden="true" class="mo-pill"></span>')}{{ p.label }}</span>`, 3)}</div>`;
const list = (id, title, src, empty) => `<div style="flex: 1 1 0; min-width: 0; display: flex; flex-direction: column"><span style="${SMALL}; height: 18px">${title}</span><div data-mo="sp:${id}" data-mo-size data-mo-list="sp:${id}" style="border: 1px solid var(--line); border-radius: 8px">${each(src, 'x', `<div data-mo="sp:li:{{ x.k }}" data-mo-trace style="display: flex; align-items: center; height: 27px; padding: 0 10px; font-size: 12px; border-radius: 7px"><span style="min-width: 0; color: var(--fg); ${ELL}">{{ x.name }}</span></div>`, 2)}</div></div>`;
const lists = `<div style="flex: 1; display: flex; align-items: flex-start; gap: 16px; align-self: flex-start">${list('sug', 'The Lead suggests', 'ms.sug')}${list('eff', 'In effect', 'ms.eff')}</div>`;
const panel = `<div style="flex: 1; align-self: stretch; display: flex; gap: 4px; padding: 4px; border-radius: 10px; background: var(--frame)"><div style="flex: 1; border-radius: 6px; background: var(--island); padding: 6px 10px; ${SMALL}">Board</div>${iff('ms.panel', `<div data-mo="sp:panel" data-mo-in="panel" data-mo-out="panel" style="flex: none; width: 150px; border-radius: 6px; background: var(--island); padding: 6px 10px; font-size: 12px"><b style="font-weight: 600; color: var(--strong)">Lead</b><div style="color: var(--muted)">the whole board</div></div>`, 'true')}<div style="flex: none; width: 24px; display: flex; justify-content: center; padding-top: 4px; color: var(--sec)">${ic('spark', 14)}</div></div>`;
const note = `<div style="flex: 1; display: flex; align-items: center; height: 28px; padding: 0 12px; border-radius: 6px; background: var(--frame); font-size: 12px; color: var(--muted)">${iff('ms.noteOn', `<span class="news" data-mo="sp:note" data-mo-out="fade" style="display: flex; align-items: center; gap: 6px; height: 22px; margin-left: -6px; padding: 0 8px 0 7px; border-radius: 6px; background: var(--island); box-shadow: inset 0 0 0 1px var(--line); color: var(--fg)"><span style="display: flex; color: var(--ok)">${ic('check', 14)}</span>#53 is set aside.<span style="color: var(--link)">Undo</span></span>`)}${iff('ms.noteOff', '<span class="crumbs">orders</span>', 'true')}</div>`;

const SPECS = [
  ['ask', 'Asking', '280 ms', 'Your words go from the box to their place. The box is free at once', 'Lead, a task\u2019s chat, overview, Health', ask],
  ['answer', 'An answer', '140 to 440 ms', 'Dots while it is written. Then it is drawn in the order you read it', 'Every box you can ask in', answer],
  ['row', 'Something new', '220 ms, tint 600', 'It unrolls from the line above and the rest makes room', 'Activity, runs, history', row],
  ['card', 'Another place', '280 ms', 'The card itself travels, and both counts follow', 'Board, handing over a ticket', card],
  ['lists', 'Another list', '280 ms, tint 600', 'What you say yes to goes where it now applies', 'Health', lists],
  ['wait', 'A question', '220 ms, goes in 140', 'It comes in under the title. Answered, it closes', 'Waits for you', wait],
  ['count', 'A count', '140 ms', 'More comes from below, less from above', 'Tabs, columns, status bar', count],
  ['check', 'A check passes', '220 ms', 'The tick is drawn from left to right, once', 'Criteria, checks, builds', check],
  ['bar', 'Progress', '220 ms a step', 'It moves when the number does, and not in between', 'Build, limits', bar],
  ['menu', 'A menu', '140 ms, goes in 80', 'It opens from its button and is gone faster than it came', 'Menus, popups, Run', menu],
  ['fold', 'A fold', '220 ms', 'The box grows and what is under it moves along', 'Ticket, rules, criteria', fold],
  ['pill', 'A choice', '220 ms', 'The mark slides from what was chosen to what is', 'Tabs, filters, sections', pill],
  ['panel', 'A side window', '220 ms, goes in 140', 'It comes out of the edge its button is on', 'Lead, tool windows', panel],
  ['note', 'A notice', '220 ms, goes in 80', 'It unrolls from its icon in the status bar', 'Everything you can undo', note],
];
const spec = ([id, name, time, what, where, html]) => `<section aria-label="${name}" data-spec="${id}" style="display: flex; align-items: center; gap: 14px; height: 106px; box-sizing: border-box; border-top: 1px solid var(--line)">
  ${btn('Play', `ms.play.${id}`, { icon: 'run', px: 8, title: `Play: ${name}` }).replace('type="button"', `type="button" aria-label="Play: ${name}"`)}
  <div style="flex: none; width: 214px; display: flex; flex-direction: column; gap: 1px"><div style="display: flex; align-items: baseline; gap: 8px"><h2 style="flex: none; margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">${name}</h2><span style="${SMALL}; white-space: nowrap; font-variant-numeric: tabular-nums">${time}</span></div><p style="margin: 0; font-size: 12px; line-height: 16px; color: var(--sec); text-wrap: pretty">${what}</p><p style="margin: 0; font-size: 11px; line-height: 15px; color: var(--muted)">${where}</p></div>
  <div style="flex: 1; min-width: 0; height: 84px; display: flex; align-items: center; gap: 12px">${html}</div>
</section>`;
const token = ([name, ms, what, fresh]) => `<div style="min-width: 0; display: flex; flex-direction: column; gap: 4px"><span aria-hidden="true" style="height: 4px; border-radius: 2px; background: var(--track)"><span style="display: block; width: ${Math.round((ms / 600) * 100)}%; height: 4px; border-radius: 2px; background: ${fresh ? 'var(--accent)' : 'var(--muted)'}"></span></span><span style="display: flex; align-items: baseline; gap: 6px; white-space: nowrap"><span style="${MONO}; font-size: 12px; color: var(--strong)">${name}</span><span style="font-size: 12px; color: var(--sec); font-variant-numeric: tabular-nums">${ms} ms</span></span><span style="font-size: 11px; line-height: 14px; color: var(--muted); text-wrap: pretty">${what}</span></div>`;
const half = Math.ceil(SPECS.length / 2);
export const motionSheet = `
<main style="flex: 1; min-height: 0; margin: 6px; box-sizing: border-box; padding: 12px 20px 0; display: flex; flex-direction: column; gap: 12px; background: var(--island); border-radius: 10px; overflow: auto">
  <header style="flex: none; display: flex; align-items: center; gap: 10px; min-height: 28px">
    <h1 style="margin: 0; font-size: 15px; font-weight: 600; color: var(--strong)">Motion</h1><span style="min-width: 0; color: var(--sec); ${ELL}">A thing shows where it came from or where it went. Nothing else moves, and you never wait for it.</span>
    ${grow}
    <div role="group" aria-label="How to play" style="display: flex; gap: 2px">${each('ms.modes', 'm', `<button type="button" class="gh" onClick="{{ m.go }}" aria-pressed="{{ m.on }}" style="height: 24px; padding: 0 8px; border: 0; border-radius: 4px; background: {{ m.bg }}; font-size: 12px; color: {{ m.fg }}">{{ m.label }}</button>`, 3)}</div>
    ${pri('Play All', 'ms.all', { icon: 'run' })}
  </header>
  <div aria-label="Durations" style="flex: none; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 16px">${TOKENS.map(token).join('')}</div>
  <div style="flex: none; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 28px"><div>${SPECS.slice(0, half).map(spec).join('')}</div><div>${SPECS.slice(half).map(spec).join('')}</div></div>
</main>`;
