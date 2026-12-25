import { ic, btn, ghost, ib, grow, iff, each, MONO, ELL, sglyph } from './ui.mjs';
import { face } from './comments.mjs';

const askIcon = (label, h, cls = '') => `<button type="button" class="ib ${cls}" aria-label="${label}" title="${label}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('spark', 14)}</button>`;
const metaIcon = (flag, name) => iff(`m.${flag}`, ic(name, 12));

// One task, said the way a person would say it at standup: its number first, one line on what it does,
// where it is, and only then the detail.
const item = `
<li class="sdi" style="display: flex; gap: 8px; margin: 0 -8px; padding: 5px 12px 7px 8px; border-top: {{ i.top }}; border-radius: 6px; background: {{ i.bg }}">
  <span style="flex: none; display: flex; align-items: center; height: 20px">${sglyph('i.g', 12)}</span>
  <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px">
    <div style="display: flex; align-items: baseline; gap: 8px; min-height: 20px">
      <button type="button" class="lnk" onClick="{{ i.open }}" title="Open the task" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ i.id }}</button>
      ${iff('i.hasTicket', `<button type="button" class="lnk" onClick="{{ i.openTicket }}" title="Open the Jira ticket" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--sec)">{{ i.ticket }}</button>`)}
      <button type="button" class="lnk" onClick="{{ i.askAbout }}" aria-pressed="{{ i.pressed }}" title="{{ i.pickTip }}" style="min-width: 0; padding: 0; border: 0; background: none; font: inherit; font-weight: 600; color: var(--strong); text-align: left; ${ELL}">{{ i.title }}</button>
      ${grow}
      ${iff('i.hasBadge', `<button type="button" class="gh" onClick="{{ i.askOpen }}" aria-haspopup="dialog" aria-label="Needs you: {{ i.askQ }}" title="{{ i.askQ }}" style="flex: none; align-self: center; display: flex; align-items: center; gap: 4px; height: 18px; padding: 0 5px 0 3px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--warn)">${ic('bell', 12)}<span style="font-weight: 600">{{ i.askKind }}</span></button>`)}
      ${iff('i.hasWhere', `<span style="flex: none; font-size: 12px; color: {{ i.whereC }}; white-space: nowrap">{{ i.where }}</span>`, 'true')}
    </div>
    ${iff('i.hasWhat', `<div style="max-width: 84ch; line-height: 18px; color: var(--fg); text-wrap: pretty">{{ i.what }}</div>`, 'true')}
    ${iff('i.hasMeta', `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0 14px; min-height: 18px; font-size: 12px; color: var(--sec)">
      ${each('i.meta', 'm', `<span style="display: flex; align-items: center; gap: 4px; white-space: nowrap"><span style="display: flex; color: {{ m.c }}">${metaIcon('isPr', 'pr')}${metaIcon('isCheck', 'check')}${metaIcon('isFail', 'fail')}${metaIcon('isDiff', 'diff')}${metaIcon('isTree', 'branch')}</span>{{ m.t }}</span>`, 3)}
      ${iff('i.hasPeople', `<span style="display: flex; align-items: center; gap: 3px">${each('i.people', 'p', face('p', 16), 1)}</span>`)}
      ${grow}${askIcon('Ask About {{ i.id }}', 'i.askAbout', 'sda')}
    </div>`, 'true')}
    ${iff('i.hasAsk', `<div style="display: flex; align-items: baseline; gap: 6px; margin-top: 2px; line-height: 18px"><span style="flex: none; align-self: center; display: flex">${face('i.ask.face', 16)}</span><span style="min-width: 0; color: var(--fg); text-wrap: pretty"><span style="color: var(--info); font-weight: 600">Ask {{ i.ask.who }}</span>  {{ i.ask.text }}</span></div>`)}
    ${iff('i.hasNote', `<div style="display: flex; flex-direction: column; gap: 2px; margin-top: 4px; padding: 5px 8px 6px 10px; border-left: 2px solid var(--info); border-radius: 0 6px 6px 0; background: var(--info-bg)">
      <div style="max-width: 80ch; line-height: 18px; color: var(--fg); text-wrap: pretty"><span style="color: var(--sec)">{{ i.noteQ }}</span>  {{ i.note }}</div>
      <div style="display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--muted)"><span>Added by the Lead, 09:21</span><button type="button" class="lnk" onClick="{{ i.dropNote }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Remove</button></div>
    </div>`)}
  </div>
</li>`;

// The standup the Lead writes from the record. One list, in plain words, and a box to ask for more or to change it.
export const standup = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  <div class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
    <div style="box-sizing: border-box; max-width: 860px; margin: 0 auto; padding: 10px 24px 14px; display: flex; flex-direction: column">
      <header style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 28px">
        <h1 style="margin: 0; font-size: 15px; font-weight: 600; color: var(--strong)">Standup</h1>
        <span style="color: var(--sec)">{{ sd.date }}</span>
        <button type="button" class="gh" onClick="{{ sd.rangeMenu }}" aria-haspopup="menu" title="What the standup covers" style="display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">{{ sd.range }}${ic('down', 12)}</button>
        ${grow}
        <span title="{{ sd.schedule }}" style="font-size: 12px; color: var(--muted)">{{ sd.written }}</span>
        ${ib('refresh', 'Write It Again', 'sd.refresh', { s: 24 })}
        ${btn('Copy', 'sd.copy', { title: 'Copy as text, to paste in chat or a ticket' })}
      </header>
      <p style="margin: 2px 0 6px; max-width: 84ch; line-height: 19px; color: var(--fg); text-wrap: pretty">{{ sd.summary }}</p>
      ${each('sd.sections', 's', `<section aria-label="{{ s.name }}" style="display: flex; flex-direction: column; margin-top: 4px">
        <div style="display: flex; align-items: center; gap: 8px; height: 26px">
          <span aria-hidden="true" style="flex: none; width: 3px; height: 12px; border-radius: 2px; background: {{ s.c }}"></span>
          <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ s.name }}</h2><span style="font-size: 12px; color: var(--muted)">{{ s.n }}</span>
          <span aria-hidden="true" style="flex: 1; height: 1px; background: var(--line)"></span>
          ${askIcon('Ask About {{ s.name }}', 's.askAbout')}
        </div>
        <ul style="margin: 0; padding: 0; list-style: none">${each('s.items', 'i', item, 3)}</ul>
      </section>`, 3)}
    </div>
  </div>
  <div style="flex: none; border-top: 1px solid var(--line)"><div style="box-sizing: border-box; max-width: 860px; margin: 0 auto; padding: 8px 16px 8px">
    ${iff('sd.hasTries', `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 0 2px 6px">${each('sd.tries', 't', `<button type="button" class="btn" onClick="{{ t.run }}" style="height: 22px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 11px; background: var(--btn); font-size: 12px; color: var(--sec)">{{ t.label }}</button>`, 3)}</div>`)}
    <form onSubmit="{{ sd.send }}" style="display: flex; align-items: center; gap: 2px; height: 36px; padding: 0 4px 0 10px; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--island)">
      <span style="flex: none; display: flex; color: var(--sec)">${ic('spark')}</span>
      ${iff('sd.hasCtx', `<span style="flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 2px; height: 22px; margin-left: 6px; padding: 0 2px 0 7px; border-radius: 5px; background: color-mix(in srgb, var(--accent) 14%, transparent); font-size: 12px; color: var(--fg)"><span style="min-width: 0; ${ELL}">{{ sd.ctx }}</span><button type="button" class="gh" onClick="{{ sd.dropCtx }}" aria-label="Take {{ sd.ctx }} out of the question" title="Take it out" style="flex: none; display: flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 10)}</button></span>`)}
      <input type="text" aria-label="Ask about the standup, or say what to change" value="{{ sd.draft }}" onChange="{{ sd.type }}" placeholder="{{ sd.placeholder }}" style="flex: 1; min-width: 0; height: 28px; padding: 0 8px; border: 0; background: none; color: var(--fg); font: inherit; outline: none">
      <button type="button" class="gh" onClick="{{ sd.scopeMenu }}" aria-haspopup="menu" aria-label="About {{ sd.scope }}" title="What the question is about" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 4px 0 8px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--fg); white-space: nowrap">{{ sd.scope }}<span style="display: flex; color: var(--muted)">${ic('down', 12)}</span></button>
      <button type="submit" aria-label="Send" title="Send  \u21b5" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: {{ sd.sendBg }}; color: {{ sd.sendFg }}">${ic('arrowUp')}</button>
    </form>
  </div></div>
</div>`;
