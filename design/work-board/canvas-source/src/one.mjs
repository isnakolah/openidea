import { dots, mark as pill } from './motion.mjs';
import { ic, btn, pri, ghost, ib, grow, av, iff, each, MONO, ELL, sglyph } from './ui.mjs';
import { face, needsBlock } from './comments.mjs';
import { stateIcon } from './task.mjs';

// Reading text. One size, 20px lines, a measure of about 85 characters; hierarchy is weight and ink, never size.
const READ = 'font-size: 13px; line-height: 20px; color: var(--fg); overflow-wrap: break-word';
const MEASURE = 'max-width: 72ch; text-wrap: pretty';
const parts = (list) =>
  each(list, 'p', `${iff('p.isLink', `<button type="button" class="lnk up" onClick="{{ p.go }}" style="display: inline; padding: 0; border: 0; background: none; font: inherit; color: var(--link)">{{ p.t }}</button>`)}${iff('p.isText', `<span style="color: {{ p.c }}; font-weight: {{ p.w }}; font-family: {{ p.f }}; font-size: {{ p.s }}; background: {{ p.bg }}; padding: {{ p.pad }}; border-radius: 3px">{{ p.t }}</span>`, 'true')}`, 2);

// A table keeps its words whole. Too wide, it scrolls inside its frame with the first column in place;
// a column edge can be dragged, and Expand opens it as wide as the window.
const table = (v, wide) => `
<div class="scol tbl" tabindex="0" role="region" aria-label="{{ ${v}.label }}" style="max-width: 100%; ${wide ? 'flex: 1; min-height: 0; overflow: auto' : 'overflow-x: auto'}; border: 1px solid var(--line); border-radius: 6px">
  <table style="border-collapse: separate; border-spacing: 0; table-layout: {{ ${v}.layout }}; width: {{ ${v}.tw }}; min-width: {{ ${v}.minw }}; font-size: 12px; line-height: 18px">
    <thead><tr>
      ${each(`${v}.head`, 'h', `<th scope="col" style="position: {{ h.pin }}; left: 0; z-index: 1; box-sizing: border-box; width: {{ h.w }}; padding: 5px 10px; border-bottom: 1px solid var(--line); background: var(--elev); vertical-align: bottom; text-align: {{ h.al }}; font-weight: 600; color: var(--sec); overflow: hidden">{{ h.t }}<span role="separator" tabindex="0" aria-orientation="vertical" aria-label="{{ h.label }}" title="Drag to resize. Arrow keys work too" class="grip" onMouseDown="{{ h.grab }}" onKeyDown="{{ h.key }}" style="position: absolute; top: 0; right: 0; bottom: 0; width: 7px; cursor: col-resize; touch-action: none"></span></th>`, 4)}
      ${wide ? '' : `<th style="position: sticky; right: 0; z-index: 2; box-sizing: border-box; width: 28px; padding: 0 2px; border-bottom: 1px solid var(--line); background: var(--elev)">${ib('expand', 'Expand the Table', `${v}.expand`, { s: 22, title: 'Expand the Table' })}</th>`}
    </tr></thead>
    <tbody>
      ${each(`${v}.rows`, 'r', `<tr class="trow">${each('r.cells', 'c', `<td style="position: {{ c.pin }}; left: 0; box-sizing: border-box; padding: 5px 10px; border-top: 1px solid var(--line); background: var(--island); vertical-align: top; text-align: {{ c.al }}; font-weight: {{ c.w }}; font-variant-numeric: {{ c.num }}; white-space: {{ c.nw }}; min-width: {{ c.mw }}; color: {{ c.c }}">${parts('c.parts')}</td>`, 4)}${wide ? '' : `<td style="position: sticky; right: 0; padding: 0; border-top: 1px solid var(--line); background: var(--island)"></td>`}</tr>`, 3)}
    </tbody>
  </table>
</div>`;

// Everything a ticket or a comment can hold, in one rhythm: 8px between blocks, 16px before a heading, 4px after it.
const blocks = (list) => each(list, 'b', `
  ${iff('b.isH', `<h3 style="margin: {{ b.mt }} 0 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--strong)">{{ b.t }}</h3>`)}
  ${iff('b.isP', `<p style="margin: {{ b.mt }} 0 0; ${MEASURE}">${parts('b.parts')}</p>`)}
  ${iff('b.isList', `<ul style="margin: {{ b.mt }} 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; ${MEASURE}">${each('b.items', 'i', `<li style="display: flex; gap: 8px"><span aria-hidden="true" style="flex: none; min-width: 14px; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums">{{ i.mark }}</span><span style="min-width: 0">${parts('i.parts')}</span></li>`, 3)}</ul>`)}
  ${iff('b.isTable', `<div style="margin-top: {{ b.mt }}">${iff('b.tb.hasCap', `<div style="margin-bottom: 4px; font-size: 12px; line-height: 16px; color: var(--muted)">{{ b.tb.cap }}</div>`)}${table('b.tb', false)}</div>`)}
  ${iff('b.isQuote', `<blockquote style="margin: {{ b.mt }} 0 0; padding: 0 0 0 10px; border-left: 2px solid var(--edge); color: var(--sec); ${MEASURE}">${parts('b.parts')}<span style="display: block; font-size: 12px; line-height: 18px; color: var(--muted)">{{ b.by }}</span></blockquote>`)}
  ${iff('b.isCode', `<pre class="scol" tabindex="0" style="margin: {{ b.mt }} 0 0; max-width: 100%; overflow-x: auto; padding: 6px 10px; border-radius: 6px; background: var(--code-bg); ${MONO}; font-size: 12px; line-height: 18px">${each('b.lines', 'l', `<span style="display: block; white-space: pre">${each('l.toks', 'k', `<span style="color: {{ k.c }}">{{ k.t }}</span>`, 2)}</span>`, 2)}</pre>`)}
  ${iff('b.isFiles', `<div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: {{ b.mt }}">${each('b.files', 'f', `<button type="button" class="btn" onClick="{{ f.open }}" title="{{ f.tip }}" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); font-size: 12px; color: var(--fg)"><span style="display: flex; color: var(--muted)">${ic('file', 14)}</span>{{ f.name }}<span style="color: var(--muted)">{{ f.size }}</span></button>`, 2)}</div>`)}
`, 3);

const H = (text, extra = '') => `<div style="display: flex; align-items: center; gap: 8px; min-height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">${text}</h2>${extra}</div>`;
const mark = `${iff('w.isOk', `<span style="display: flex; color: var(--ok)">${ic('check', 14)}</span>`)}${iff('w.isBad', `<span style="display: flex; color: var(--bad)">${ic('fail', 14)}</span>`)}${iff('w.isYou', `<span style="display: flex; color: var(--warn)">${ic('bell', 14)}</span>`)}${iff('w.isNow', `<span style="display: flex; color: var(--info)">${ic('hourglass', 14)}</span>`)}${iff('w.isNone', `<span style="display: flex; color: var(--faint)">${ic('ring', 14)}</span>`, 'true')}`;
const drawn = (key) => `<span data-mo="${key}" data-mo-on="draw" data-mo-v="{{ w.mv }}" style="display: flex">${mark}</span>`;

// 1. The overview: what it is for, and where it stands, in the Lead's words.
const overview = `
<section aria-label="Overview" data-mo="ov" data-mo-size style="position: relative; display: flex; flex-direction: column; ${READ}">
  ${iff('o.canTalk', `<div style="position: absolute; top: -2px; right: 0; display: flex; gap: 2px">
    <button type="button" class="ib" onClick="{{ o.askOpen }}" aria-pressed="{{ o.askPressed }}" aria-label="Ask the Lead about the overview" title="Ask the Lead about this, or say how it should read" style="display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('chat', 14)}</button>
    <button type="button" class="ib" onClick="{{ o.ovwMenu }}" aria-haspopup="menu" aria-label="Reword the overview, and more" title="Reword it, and more" style="display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('more', 14)}</button>
  </div>`, 'true')}
  ${iff('o.hasGoal', `<p style="margin: 0 60px 6px 0; ${MEASURE}; color: var(--strong)">{{ o.goal }}</p>`, 'true')}
  <ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px">
    ${each('o.ovw', 'w', `<li data-mo="{{ w.mk }}" data-mo-in="row" data-mo-out="fade" style="display: flex; gap: 8px"><span style="flex: none; display: flex; align-items: center; justify-content: center; width: 14px; height: 20px">${drawn('{{ w.mm }}')}</span><span data-mo="{{ w.mt }}" data-mo-on="read" data-mo-v="{{ w.raw }}" style="min-width: 0; ${MEASURE}">${parts('w.parts')}${iff('w.hasGo', ` <button type="button" class="lnk" onClick="{{ w.go }}" style="display: inline; padding: 0; border: 0; background: none; font: inherit; color: var(--link)">{{ w.goLabel }}</button>`)}</span></li>`, 3)}
  </ul>
  ${iff('o.hasTalk', `<div data-mo="ovlog" data-mo-in="fade" data-mo-out="fade" role="log" aria-label="What was said about the overview" style="display: flex; flex-direction: column; gap: 2px; margin: 6px 0 0 22px; padding-left: 10px; border-left: 2px solid var(--line)">
    ${iff('o.talkMore', `<button type="button" class="lnk" onClick="{{ o.talkAll }}" style="align-self: flex-start; padding: 0; border: 0; background: none; font-size: 12px; line-height: 20px; color: var(--link)">Earlier, in Activity</button>`)}
    ${each('o.talk', 'm', `<div data-mo="{{ m.mk }}" data-mo-own data-mo-from="{{ m.mf }}" data-mo-in="{{ m.mi }}" style="display: flex; gap: 6px"><span data-mo-first style="flex: none; font-weight: 600; color: var(--strong)">{{ m.who }}</span><span data-mo-words data-mo-read style="min-width: 0; ${MEASURE}">${iff('m.busy', `<span style="display: flex; align-items: center; gap: 6px; height: 20px; color: var(--sec)">is writing${dots}</span>`)}${parts('m.parts')}${iff('m.canUndo', ` <button type="button" class="lnk" onClick="{{ m.undo }}" style="display: inline; padding: 0; border: 0; background: none; font: inherit; color: var(--link)">Undo</button>`)}</span></div>`, 2)}
  </div>`)}
  ${iff('o.asking', `<form data-mo="ovform" data-mo-in="fade" data-mo-out="fade" onSubmit="{{ o.askLead }}" style="display: flex; align-items: center; gap: 2px; margin: 6px 0 0 22px; padding: 0 4px 0 2px; height: 32px; border: 1px solid var(--edge); border-radius: 8px; background: var(--field)">
    <input id="ovask" data-mo="box:ov" data-mo-still aria-label="Ask the Lead about the overview, or say how it should read" value="{{ o.askDraft }}" onChange="{{ o.askType }}" onKeyDown="{{ o.askKey }}" placeholder="Ask the Lead about this, or say how it should read" style="flex: 1; min-width: 0; height: 30px; padding: 0 8px; border: 0; background: none; color: var(--fg); font: inherit; outline: none">
    ${each('o.quick', 'q', `<button type="button" class="gh" onClick="{{ q.go }}" style="flex: none; height: 22px; padding: 0 8px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">{{ q.label }}</button>`, 3)}
    <button type="submit" aria-label="Send" title="Send  \u21b5" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin-left: 2px; padding: 0; border: 0; border-radius: 6px; background: {{ o.askBg }}; color: {{ o.askFg }}">${ic('arrowUp', 14)}</button>
  </form>`)}
  ${iff('o.canHand', `<div style="display: flex; gap: 6px; margin-top: 8px">${pri('Hand to Team', 'o.hand', { h: 28 })}</div>`)}
  ${iff('o.follows', `<div style="display: flex; gap: 6px; margin-top: 8px">${btn('Stop Following', 'o.unfollow', { h: 28 })}</div>`)}
</section>`;

// 2. The ticket: its first lines, and the whole of it on request.
const ticketSec = iff('o.hasTicket', `
<section aria-label="Jira ticket" data-mo="tk" data-mo-size style="display: flex; flex-direction: column; margin-top: 14px; border: 1px solid var(--line); border-radius: 8px">
  <div style="display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 4px 0 10px">
    <span style="flex: none; display: flex; color: var(--info)">${ic('ticket', 14)}</span>
    <button type="button" class="lnk" onClick="{{ o.openJira }}" title="Open in Jira" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ o.tkKey }}</button>
    <span style="min-width: 0; font-weight: 600; color: var(--strong); ${ELL}">{{ o.tkTitle }}</span>
    ${iff('o.hasUpd', `<span style="flex: none; display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--link)"><span aria-hidden="true" style="width: 6px; height: 6px; border-radius: 50%; background: var(--info)"></span>{{ o.tkUpd }}</span>`)}
    ${grow}
    <button type="button" class="ib" onClick="{{ o.tkToggle }}" aria-expanded="{{ o.tkExpanded }}" aria-label="{{ o.tkLabel }}" title="{{ o.tkLabel }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${iff('o.tkClosed', ic('expand', 14), 'true')}${iff('o.tkOpen', ic('collapse', 14))}</button>
  </div>
  ${iff('o.tkClosed', `<p data-mo="tk:first" onClick="{{ o.tkToggle }}" style="margin: 0; padding: 0 12px 8px 32px; ${READ}; color: var(--sec); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden">${parts('o.excerpt')}</p>`, 'true')}
  ${iff('o.tkOpen', `<div data-mo="tk:all" data-mo-out="fold" style="padding: 10px 12px 12px 32px; border-top: 1px solid var(--line); ${READ}">${blocks('o.blocks')}</div>`)}
</section>`, 'true');

// 3. The criteria come from the ticket; what each agent did for one is under it.
const criteria = iff('o.hasCrit', `
<section aria-label="Acceptance criteria" style="display: flex; flex-direction: column; margin-top: 10px">
  ${H('{{ o.critTitle }}', `<span data-mo="critn" data-mo-on="num" data-mo-v="{{ o.critCount }}" style="font-size: 12px; color: {{ o.critC }}">{{ o.critCount }}</span>`)}
  <ul data-mo="crit" data-mo-size style="margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px">
    ${each('o.crit', 'k', `<li data-mo="{{ k.mk }}" data-mo-size data-mo-in="row" data-mo-out="row" data-mo-trace style="display: flex; flex-direction: column; border-top: {{ k.top }}">
      <button type="button" class="row" onClick="{{ k.toggle }}" aria-expanded="{{ k.open }}" title="{{ k.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 10px; border: 0; border-radius: 7px; background: none; text-align: left">
        <span data-mo="{{ k.mm }}" data-mo-on="draw" data-mo-v="{{ k.mv }}" style="flex: none; display: flex">${stateIcon('k')}</span>
        <span style="flex: 0 1 auto; min-width: 0; color: var(--fg); ${ELL}">{{ k.text }}</span>
        ${iff('k.added', `<span title="Not in the ticket. The Lead added it to the plan" style="flex: none; font-size: 11px; color: var(--muted)">added by the Lead</span>`)}
        <span data-mo="{{ k.ml }}" data-mo-on="swap" data-mo-v="{{ k.last }}" style="flex: 1 1 0; min-width: 0; font-size: 12px; color: {{ k.lastC }}; text-align: right; ${ELL}">{{ k.last }}</span>
        <span style="flex: none; display: flex; gap: 2px">${each('k.faces', 'f', av('f', 16), 2)}</span>
        <span style="flex: none; width: 34px; font-size: 12px; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums">{{ k.time }}</span>
      </button>
      ${iff('k.isOpen', `<div data-mo="{{ k.mo }}" data-mo-in="fade" data-mo-out="fold" style="display: flex; flex-direction: column; padding: 0 10px 6px 32px">
        ${each('k.did', 'd', `<button type="button" class="lnk" onClick="{{ d.go }}" title="{{ d.tip }}" style="display: flex; align-items: center; gap: 6px; min-height: 22px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--sec); text-align: left">${av('d.who', 16)}<span style="min-width: 0; ${ELL}">{{ d.text }}</span><span style="flex: none; color: var(--muted)">{{ d.time }}</span></button>`, 2)}
      </div>`)}
    </li>`, 3)}
  </ul>
</section>`, 'true');

// 4. The activity, newest first: comments from Jira and the pull request, what the team reported, and what changed.
const hmark = `${iff('a.isStatus', sglyph('a.g'))}${iff('a.isTicket', ic('ticket', 14))}${iff('a.isUp', ic('arrowUp', 14))}${iff('a.isPerson', ic('person', 14))}${iff('a.isLink', ic('link', 14))}${iff('a.isBranch', ic('branch', 14))}${iff('a.isBack', ic('undo', 14))}${iff('a.isPr', ic('pr', 14))}${iff('a.isMerge', ic('merge', 14))}${iff('a.isYou', ic('check', 14))}`;
const act = (icon, label, h, o = {}) => `<button type="button" class="ib" aria-label="${label}" title="${label}" onClick="{{ ${h} }}"${o.attrs ? ' ' + o.attrs : ''} style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${ic(icon, 14)}</button>`;
// What a message answers: one muted line above it.
const reLine = (v) => `<div style="display: flex; align-items: center; gap: 6px; min-height: 18px; font-size: 12px; color: var(--muted)"><span style="flex: none; display: flex">${ic('reply', 12)}</span><span style="min-width: 0; ${ELL}">{{ ${v} }}</span></div>`;
// A reply an agent wrote for you to post: it waits in a frame until you post it or change it.
const draft = (v) => `<div data-mo-late style="display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--elev); ${MEASURE}">
  <div style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--sec)"><span style="flex: none; display: flex; color: var(--info)">${ic('ticket', 14)}</span>{{ ${v}.head }}</div>
  <p data-mo="{{ ${v}.mk }}" data-mo-still style="margin: 0; ${READ}">{{ ${v}.text }}</p>
  ${iff(`${v}.open`, `<div style="display: flex; gap: 6px">${btn('{{ ' + v + '.postLabel }}', v + '.post')}${ghost('Edit First', v + '.edit', { title: 'Put it in the box below to change it' })}</div>`)}
  ${iff(`${v}.sent`, `<span style="display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted)">${ic('check', 12)}{{ ${v}.sentText }}</span>`)}
</div>`;
const chips = (v) => each(v, 'c', `<button data-mo-late type="button" class="btn" onClick="{{ c.go }}" style="align-self: flex-start; display: flex; align-items: center; gap: 6px; height: 22px; margin-top: 4px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); font-size: 12px; color: var(--fg)"><span style="display: flex; color: var(--muted)">${iff('c.isDiff', ic('diff', 14))}${iff('c.isFlow', ic('flow', 14))}${iff('c.isCheck', ic('check', 14))}</span>{{ c.t }}<span style="color: {{ c.c }}">{{ c.n }}</span></button>`, 1);
const entry = `
${iff('a.hasDay', `<div data-mo="{{ a.md }}" role="separator" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; height: 22px; font-size: 11px; color: var(--muted)">{{ a.day }}<span aria-hidden="true" style="flex: 1; height: 1px; background: var(--line)"></span></div>`)}
${iff('a.isHist', `<div data-mo="{{ a.mk }}" data-mo-in="row" data-mo-out="fade" data-mo-trace style="display: flex; align-items: center; gap: 10px; min-height: 26px; font-size: 12px; line-height: 18px; color: var(--sec)">
  <span style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; color: var(--muted)">${hmark}</span>
  <span style="flex: 1; min-width: 0; ${ELL}">${parts('a.parts')}</span>
  <span style="flex: none; font-size: 11px; color: var(--muted)">{{ a.by }}</span>
  <span style="flex: none; width: 34px; text-align: right; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums">{{ a.time }}</span>
</div>`)}
${iff('a.isMsg', `<article data-mo="{{ a.mk }}" data-mo-size data-mo-in="row" data-mo-out="fade" data-mo-from="{{ a.mf }}" data-mo-trace class="msg" style="display: flex; gap: 10px; padding: 10px 0 10px 8px; margin-left: -10px; border-top: {{ a.top }}; border-left: 2px solid {{ a.edge }}">
  <span style="flex: none; display: flex; padding-top: 1px">${face('a.face', 20)}</span>
  <div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
    <header style="display: flex; align-items: center; gap: 6px; min-height: 22px">
      <strong style="flex: none; font-weight: 600; color: var(--strong)">{{ a.who }}</strong>
      <span style="flex: none; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums">{{ a.time }}</span>
      ${iff('a.hasState', `<span role="img" aria-label="{{ a.stateText }}" title="{{ a.stateText }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; color: {{ a.stateC }}">${iff('a.stNew', `<span aria-hidden="true" style="width: 7px; height: 7px; border-radius: 50%; background: var(--info)"></span>`)}${iff('a.stYou', ic('bell', 14))}${iff('a.stDone', ic('check', 14))}</span>`)}
      ${grow}
      <span class="acts" style="flex: none; display: flex; align-items: center">${iff('a.canAttach', act('chat', 'Reply or Ask About It', 'a.attach'))}${act('more', 'More About This Comment', 'a.more', { attrs: 'aria-haspopup="menu"' })}</span>
      ${iff('a.hasAt', `<button type="button" class="lnk" onClick="{{ a.openAt }}" title="{{ a.at }}. Open the line in Changes" style="flex: 0 1 auto; min-width: 0; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link); ${ELL}">{{ a.at }}</button>`)}
      ${iff('a.hasSrc', `<button type="button" class="lnk" onClick="{{ a.openSrc }}" title="{{ a.src.label }}" aria-label="{{ a.src.label }}" style="flex: none; display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--sec); white-space: nowrap"><span style="display: flex; color: {{ a.src.c }}">${iff('a.src.isJira', ic('ticket', 14))}${iff('a.src.isPr', ic('pr', 14))}</span><span class="src-l">{{ a.src.label }}</span></button>`)}
    </header>
    ${iff('a.hasRe', reLine('a.re'))}
    <div style="${READ}">
      <p data-mo-words style="margin: 0; ${MEASURE}">${parts('a.parts')}</p>
    ${iff('a.hasPlain', `<div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px">${each('a.plain', 'x', btn('{{ x.label }}', 'x.pick'), 2)}</div>`)}
      ${iff('a.moreOpen', `<div data-mo="{{ a.mb }}" data-mo-in="fade" data-mo-out="fold" style="margin-top: 8px">${blocks('a.blocks')}</div>`)}
    </div>
    ${iff('a.hasMore', `<div style="display: flex; align-items: center; gap: 8px; min-height: 22px; font-size: 12px"><button type="button" class="lnk" onClick="{{ a.toggleMore }}" aria-expanded="{{ a.expanded }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">{{ a.foldLabel }}</button><span style="color: var(--muted)">{{ a.foldNote }}</span></div>`)}
    ${chips('a.chips')}
    ${iff('a.hasReplies', `<div data-mo="{{ a.mr }}" style="display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding-left: 10px; border-left: 1px solid var(--edge)">${each('a.replies', 'r', `<div data-mo="{{ r.mk }}" data-mo-from="{{ r.mf }}" data-mo-in="row" data-mo-out="row" data-mo-trace style="display: flex; gap: 8px">${face('r.face', 16)}<div style="flex: 1; min-width: 0; ${READ}"><span style="font-size: 12px"><strong style="font-weight: 600; color: var(--strong)">{{ r.who }}</strong> <span style="font-size: 11px; color: var(--muted)">{{ r.time }}</span></span><p data-mo-words style="margin: 0; ${MEASURE}">${parts('r.parts')}</p></div></div>`, 1)}</div>`)}
    ${iff('a.hasDraft', draft('a.draft'))}
  </div>
</article>`)}
${iff('a.isAsk', `<article data-mo="{{ a.mk }}" data-mo-size data-mo-in="row" data-mo-out="row" style="display: flex; gap: 10px; padding: 10px 0 10px 8px; margin-left: -10px; border-top: {{ a.top }}; border-left: 2px solid {{ a.edge }}">
  <span style="flex: none; display: flex; padding-top: 1px">${face('a.face', 20)}</span>
  <div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
    <header style="display: flex; align-items: center; gap: 6px; min-height: 22px">
      <strong style="flex: none; font-weight: 600; color: var(--strong)">{{ a.who }}</strong>
      <span style="flex: none; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums">{{ a.time }}</span>
      ${iff('a.waits', `<span role="img" aria-label="Waits for you" title="Waits for you" style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; color: var(--warn)">${ic('bell', 14)}</span>`)}
      ${iff('a.wasAsked', `<span style="flex: none; display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted)">${ic('check', 12)}{{ a.answerText }}</span>`)}
    </header>
    <p style="margin: 0; ${READ}; ${MEASURE}">${parts('a.parts')}</p>
    ${iff('a.waits', `<div data-mo="{{ a.mb }}" data-mo-in="fade" data-mo-out="fold" style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px">${each('a.answers', 'x', `${iff('x.first', pri('{{ x.label }}', 'x.pick'))}${iff('x.rest', btn('{{ x.label }}', 'x.pick'))}`, 2)}</div>`)}
  </div>
</article>`)}`;

const activity = `
<section id="act" aria-label="Activity" style="display: flex; flex-direction: column; margin-top: 10px">
  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; min-height: 28px">
    <h2 style="margin: 0 6px 0 0; font-size: 13px; font-weight: 600; color: var(--strong)">Activity</h2>
    ${each('o.filters', 'f', `<button type="button" class="gh" onClick="{{ f.go }}" aria-pressed="{{ f.on }}" style="flex: none; display: flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px; border: 0; border-radius: 4px; position: relative; isolation: isolate; background: none; font-size: 12px; color: {{ f.fg }}">${pill('f.sel', 'acts')}{{ f.label }}<span data-mo="{{ f.mk }}" data-mo-on="num" data-mo-v="{{ f.count }}" style="color: var(--muted)">{{ f.count }}</span></button>`, 4)}
    ${grow}
    <button type="button" class="ib" onClick="{{ o.filterMenu }}" aria-haspopup="menu" aria-label="Filter the activity" title="{{ o.filterTip }}" style="flex: none; display: flex; align-items: center; justify-content: center; gap: 3px; min-width: 24px; height: 22px; padding: 0 5px; border: 0; border-radius: 4px; background: {{ o.filterBg }}; color: {{ o.filterC }}; font-size: 12px; font-variant-numeric: tabular-nums">${ic('filter', 14)}${iff('o.narrowed', `{{ o.nOn }}`)}</button>
    <button type="button" class="gh" onClick="{{ o.flip }}" title="{{ o.orderTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 22px; padding: 0 6px 0 8px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">{{ o.order }}${ic('arrowDown', 12, 'transform: rotate({{ o.orderRot }})')}</button>
  </div>
  <div data-mo="acts" data-mo-page="{{ moActs }}" data-mo-list="acts" style="display: flex; flex-direction: column">
    ${each('o.items', 'a', entry, 4)}
    ${iff('o.noItems', `<p style="margin: 0; padding: 8px 0; color: var(--sec)">Nothing of this kind yet.</p>`)}
  </div>
</section>`;

// 5. The chat of this task, docked under the page: one box for the team, the ticket and the pull request.
// A speech bubble on a comment attaches it. What you ask the team and its answer show right above the box; closed, they are rows in Activity.
const said = (who, head, body, mo) => `<div ${mo} style="display: flex; gap: 10px"><span style="flex: none; display: flex; padding-top: 1px">${face(who, 20)}</span><div style="flex: 1; min-width: 0; display: flex; flex-direction: column"><header style="display: flex; align-items: center; gap: 6px; min-height: 22px">${head}</header>${body}</div></div>`;
const chat = `
<div id="chat" style="flex: none; border-top: 1px solid var(--line)">
  <div data-mo="dock" data-mo-size style="box-sizing: border-box; max-width: 780px; margin: 0 auto; padding: 8px 24px 12px; display: flex; flex-direction: column; justify-content: flex-end; gap: 8px">
    ${iff('o.chat.live', `<div role="log" aria-label="Your message and its answer" data-mo-list="dock" class="scol" style="display: flex; flex-direction: column; gap: 8px; max-height: 340px; overflow-y: auto">
      ${said('o.chat.me', `<strong style="flex: none; font-weight: 600; color: var(--strong)">You</strong><span style="flex: none; font-size: 11px; color: var(--muted)">now</span><span style="min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ o.chat.to }}</span>${grow}<button type="button" class="ib" onClick="{{ o.chat.hide }}" aria-label="Close" title="Close. It becomes a row in Activity" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button>`,
        `${iff('o.chat.hasRe', reLine('o.chat.re'))}<p data-mo-words style="margin: 0; ${READ}; ${MEASURE}">${parts('o.chat.parts')}</p>`, 'data-mo="{{ o.chat.my }}" data-mo-in="row" data-mo-from="box:chat"')}
      ${iff('o.chat.writing', `<div data-mo="{{ o.chat.mw }}" data-mo-in="fade" style="display: flex; align-items: center; gap: 10px; min-height: 22px">${face('o.chat.by', 20)}<strong style="flex: none; font-weight: 600; color: var(--strong)">{{ o.chat.byName }}</strong><span style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--sec)">is writing${dots}</span></div>`)}
      ${iff('o.chat.done', said('o.chat.by', `<strong style="flex: none; font-weight: 600; color: var(--strong)">{{ o.chat.byName }}</strong><span style="flex: none; font-size: 11px; color: var(--muted)">now</span>`,
        `<p data-mo-read style="margin: 0; ${READ}; ${MEASURE}">${parts('o.chat.answer')}</p>${chips('o.chat.chips')}${iff('o.chat.hasDraft', draft('o.chat.draft'))}`, 'data-mo="{{ o.chat.ma }}" data-mo-in="say" data-mo-from="{{ o.chat.mw }}"'))}
    </div>`)}
    <form onSubmit="{{ o.post }}" style="flex: none; display: flex; flex-direction: column; border: 1px solid var(--edge); border-radius: 8px; background: var(--field)">
      ${iff('o.hasAtt', `<div data-mo="{{ o.att.mk }}" data-mo-in="row" data-mo-out="fade" data-mo-from="{{ o.att.mf }}" style="display: flex; align-items: center; gap: 6px; margin: 6px 6px 0; padding: 0 2px 0 8px; height: 24px; border-radius: 4px; background: var(--elev); font-size: 12px; color: var(--sec)"><span style="flex: none; display: flex; color: var(--muted)">${ic('reply', 12)}</span><strong style="flex: none; font-weight: 600; color: var(--fg)">{{ o.att.who }}</strong><span style="flex: 1; min-width: 0; ${ELL}">{{ o.att.text }}</span><button type="button" class="ib" onClick="{{ o.att.drop }}" aria-label="Remove the attached comment" title="Remove  Esc" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button></div>`)}
      <textarea id="chatbox" data-mo="box:chat" data-mo-still aria-label="{{ o.boxPh }}" rows="1" value="{{ o.box }}" onChange="{{ o.typeBox }}" onKeyDown="{{ o.keyBox }}" placeholder="{{ o.boxPh }}" style="resize: none; height: 32px; box-sizing: border-box; padding: 7px 10px 5px; border: 0; background: none; color: var(--fg); font: inherit; line-height: 20px; outline: none"></textarea>
      <div style="display: flex; align-items: center; gap: 2px; padding: 0 4px 4px 6px">
        ${iff('o.hasDests', each('o.dests', 'd', `<button type="button" class="gh" onClick="{{ d.go }}" aria-pressed="{{ d.on }}" title="{{ d.tip }}" style="flex: none; height: 22px; padding: 0 8px; border: 0; border-radius: 4px; position: relative; isolation: isolate; background: none; font-size: 12px; color: {{ d.fg }}">${pill('d.sel', 'dest')}{{ d.label }}</button>`, 2))}
        <span title="{{ o.boxTip }}" style="flex: 1; min-width: 0; padding: 0 6px; font-size: 12px; color: var(--muted); ${ELL}">{{ o.boxHint }}</span>
        <button type="submit" aria-label="Send" title="Send  \u21b5" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: {{ o.postBg }}; color: {{ o.postFg }}">${ic('arrowUp', 14)}</button>
      </div>
    </form>
  </div>
</div>`;

// The side: who has it, where the work is, what Jira says, what it is linked to, and what was done to it.
const row = (label, body) => `<div style="display: flex; align-items: center; gap: 8px; min-height: 26px"><span style="flex: none; width: 82px; font-size: 12px; color: var(--muted)">${label}</span>${body}</div>`;
const fmark = (flag, name) => iff(`f.${flag}`, `<span style="flex: none; display: flex; color: {{ f.c }}">${ic(name, 14)}</span>`);
const factMark = `${iff('f.isStatus', `<span style="flex: none; display: flex; width: 14px; justify-content: center">${sglyph('f.g')}</span>`)}${fmark('isBug', 'bug')}${fmark('isStory', 'note')}${fmark('isTask', 'check')}${fmark('isUp', 'arrowUp')}${fmark('isMid', 'minus')}${fmark('isDown', 'arrowDown')}${fmark('isSprint', 'rerun')}${iff('f.isFace', face('f.face', 16))}`;
const rule = `<div aria-hidden="true" style="height: 1px; margin: 8px 0 4px; background: var(--line)"></div>`;
const side = `
<aside aria-label="Details" class="scol props {{ o.sideC }}" onKeyDown="{{ o.sideKey }}" style="flex: none; width: 280px; overflow-y: auto; display: flex; flex-direction: column; padding: 12px 14px 16px 16px; border-left: 1px solid var(--line)">
  ${iff('o.hasTask', `${row('Status', `<span data-mo="o:status" data-mo-on="swap" data-mo-v="{{ o.status }}" style="min-width: 0; display: flex; align-items: center; gap: 8px"><span style="flex: none; display: flex; width: 14px; justify-content: center">${sglyph('o.g')}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ o.status }}</span></span>`)}
  ${row('Now with', `<span data-mo="o:who" data-mo-on="swap" data-mo-v="{{ o.whoName }}" style="min-width: 0; display: flex; align-items: center; gap: 8px">${iff('o.hasWho', av('o.who', 16))}${iff('o.noWho', `<span style="flex: none; display: flex; color: var(--faint)">${ic('person', 14)}</span>`)}<span style="min-width: 0; color: {{ o.whoC }}; ${ELL}">{{ o.whoName }}</span></span>`)}
  ${rule}`, 'true')}
  ${H('Where the work is')}
  ${iff('o.noWork', `<p style="margin: 0 0 4px; font-size: 12px; line-height: 18px; color: var(--sec); text-wrap: pretty">{{ o.noWorkText }}</p>`)}
  ${each('o.work', 'w', `<div data-mo="{{ w.mk }}" data-mo-out="fade" class="msg" style="display: flex; align-items: flex-start; gap: 8px; min-height: 26px">
    <span style="flex: none; display: flex; align-items: center; justify-content: center; width: 14px; height: 26px">${drawn('{{ w.mm }}')}</span>
    <span style="flex: none; width: 74px; font-size: 12px; line-height: 26px; color: var(--muted)">{{ w.label }}</span>
    <span data-mo="{{ w.mt }}" data-mo-on="swap" data-mo-v="{{ w.ms }}" style="flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 4px 0">
      ${iff('w.hasGo', `<button type="button" class="lnk" onClick="{{ w.go }}" title="{{ w.tip }}" style="align-self: flex-start; max-width: 100%; padding: 0; border: 0; background: none; line-height: 18px; color: {{ w.c }}; text-align: left; ${ELL}">{{ w.text }}</button>`)}
      ${iff('w.noGo', `<span title="{{ w.title }}" style="line-height: 18px; color: {{ w.c }}; font-family: {{ w.ff }}; font-size: {{ w.fs }}; ${ELL}">{{ w.text }}</span>`, 'true')}
      ${iff('w.hasSub', `<span style="font-size: 12px; line-height: 16px; color: var(--muted)">{{ w.sub }}</span>`)}
    </span>
    ${iff('w.canOff', `<button type="button" class="ib acts" onClick="{{ w.off }}" aria-label="{{ w.offLabel }}" title="{{ w.offLabel }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; margin-top: 2px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button>`)}
  </div>`, 5)}
  ${iff('o.hasTicket', `${rule}
  ${H('In Jira', `${grow}<button type="button" class="lnk" onClick="{{ o.openJira }}" title="Open in Jira" style="display: flex; align-items: center; gap: 2px; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ o.tkKey }}${ic('ext', 12)}</button>`)}
  ${each('o.facts', 'f', row('{{ f.k }}', `${factMark}<span style="min-width: 0; color: var(--fg); ${ELL}">{{ f.v }}</span>`), 5)}
  ${iff('o.hasNext', row('', `<button type="button" class="lnk" onClick="{{ o.moveJira }}" title="{{ o.nextTip }}" style="display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">${ic('arrowRight', 12)}{{ o.next }}</button>`))}`, 'true')}
  ${iff('o.hasLinks', `${rule}
  ${H('Linked')}
  ${each('o.links', 'l', `<button type="button" class="row" onClick="{{ l.go }}" title="{{ l.st }}" style="display: flex; align-items: center; gap: 8px; min-height: 26px; margin: 0 -6px; padding: 0 6px; border: 0; border-radius: 4px; background: none; text-align: left">
    <span style="flex: none; width: 82px; font-size: 12px; color: var(--muted); ${ELL}">{{ l.k }}</span>
    <span style="flex: none; display: flex; width: 14px; justify-content: center">${sglyph('l.g')}</span>
    <span style="flex: none; ${MONO}; font-size: 12px; color: var(--link)">{{ l.key }}</span>
    <span style="min-width: 0; font-size: 12px; color: var(--sec); ${ELL}">{{ l.title }}</span>
  </button>`, 2)}`)}
  ${iff('o.hasHist', `${rule}
  ${H('History', `${grow}<button type="button" class="lnk" onClick="{{ o.showHist }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">{{ o.histAll }}</button>`)}
  <ol style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column">
    ${each('o.hist', 'h', `<li data-mo="{{ h.mk }}" data-mo-in="row" data-mo-out="fade" style="display: flex; gap: 8px; padding: 2px 0; font-size: 11px; line-height: 16px; color: var(--sec)"><span style="flex: 1; min-width: 0; text-wrap: pretty">${parts('h.parts')}</span><span style="flex: none; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums">{{ h.time }}</span></li>`, 3)}
  </ol>`)}
  ${iff('o.hasCost', `${rule}
  ${row('Started', `<span style="flex: none; display: flex; color: var(--muted)">${ic('clock', 14)}</span><span style="min-width: 0; color: var(--sec); ${ELL}">{{ o.started }}</span>`)}
  ${row('Spent', `<span style="flex: none; display: flex; color: var(--muted)">${ic('ring', 14)}</span><button type="button" class="lnk" onClick="{{ o.openUsage }}" title="Open Usage" style="min-width: 0; padding: 0; border: 0; background: none; color: var(--sec); ${ELL}">{{ o.spent }}</button>`)}`)}
</aside>`;

// A table opened as wide as the window. Its columns keep the widths they are dragged to.
const tableDialog = iff('o.tblOpen', `
<div data-mo="tblback" data-mo-in="fade" data-mo-out="fade" role="presentation" onClick="{{ o.closeTbl }}" style="position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, .32)">
  <section role="dialog" aria-modal="true" aria-label="{{ o.tb.label }}" onClick="{{ o.stopTbl }}" style="display: flex; flex-direction: column; gap: 8px; width: min(1180px, calc(100vw - 96px)); max-height: calc(100vh - 120px); box-sizing: border-box; padding: 10px 12px 12px; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
    <header style="display: flex; align-items: center; gap: 8px; min-height: 26px">
      <h2 style="margin: 0; min-width: 0; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ o.tb.label }}</h2>
      <span style="flex: none; font-size: 12px; color: var(--muted)">{{ o.tb.size }}</span>
      ${grow}
      ${iff('o.tb.resized', ghost('Reset Widths', 'o.tb.reset'))}
      ${ghost('Copy', 'o.copyTbl', { icon: 'copy' })}
      ${ib('close', 'Close', 'o.closeTbl', { s: 24, title: 'Close  Esc' })}
    </header>
    ${table('o.tb', true)}
  </section>
</div>`);

export const one = `
<div class="issue" style="position: relative; flex: 1; min-height: 0; display: flex; overflow: hidden">
  <div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
    <div id="issue" class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
      <div class="issue-pad" style="box-sizing: border-box; max-width: 780px; margin: 0 auto; padding: 14px 24px 24px; display: flex; flex-direction: column">${overview}${ticketSec}${criteria}${activity}</div>
    </div>
    ${chat}
  </div>
  ${side}
</div>
${tableDialog}`;
