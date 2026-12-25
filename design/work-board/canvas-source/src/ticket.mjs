import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL, sglyph } from './ui.mjs';
import { commentList, commentBox, face, needsBlock } from './comments.mjs';

// What stands before a value: the status ring, the type and priority as Jira colours them, a person's initials.
const mark = (flag, name) => iff(`f.${flag}`, `<span style="flex: none; display: flex; color: {{ f.c }}">${ic(name, 14)}</span>`);
const factMark = `${iff('f.isStatus', `<span style="flex: none; display: flex; width: 14px; justify-content: center">${sglyph('f.g')}</span>`)}${mark('isBug', 'bug')}${mark('isStory', 'note')}${mark('isTask', 'check')}${mark('isUp', 'arrowUp')}${mark('isMid', 'minus')}${mark('isDown', 'arrowDown')}${mark('isSprint', 'rerun')}${mark('isClock', 'clock')}${iff('f.isFace', face('f.face', 16))}`;

const H = (text, extra = '') => `<div style="display: flex; align-items: baseline; gap: 8px; height: 24px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">${text}</h2>${extra}</div>`;

// A Jira ticket, read from Jira and shown the way a task is.
export const ticket = `
<header style="flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line)">
  ${ib('left', 'Back to the Board', 'toWork', { s: 28, title: 'Back to the Board  \u2318[' })}
  <span style="flex: none; display: flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 6px; background: var(--elev); font-size: 12px; color: var(--fg)"><span style="display: flex; color: var(--info)">${ic('ticket', 14)}</span>{{ tk.status }}</span>
  <h1 style="margin: 0; min-width: 0; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ tk.title }}</h1>
  <span style="flex: none; ${MONO}; font-size: 12px; color: var(--muted)">{{ tk.key }}</span>
  ${grow}
  <span style="flex: none; font-size: 12px; color: var(--muted); white-space: nowrap">{{ tk.read }}</span>
  ${ghost('Open in Jira', 'tk.openJira', { icon: 'ext' })}
  <button type="button" class="ib" aria-label="More about this ticket" aria-haspopup="menu" title="More About This Ticket" onClick="{{ tk.menu }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('more')}</button>
</header>
<div style="flex: 1; min-height: 0; display: flex; overflow: hidden">
  <div class="scol" style="flex: 1; min-width: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 12px 16px 16px">
    <section style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border: 1px solid {{ tk.edge }}; border-radius: 6px; background: var(--elev)">
      <div style="flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 2px">
        <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ tk.head }}</h2>
        <p style="margin: 0; color: var(--sec); text-wrap: pretty">{{ tk.sub }}</p>
      </div>
      ${iff('tk.canHand', pri('Hand to Team', 'tk.hand', { h: 28 }))}
      ${iff('tk.hasTask', btn('{{ tk.taskLabel }}', 'tk.openTask', { h: 28 }))}
      ${iff('tk.follows', btn('Stop Following', 'tk.unfollow', { h: 28 }))}
    </section>
    <section style="display: flex; flex-direction: column; gap: 6px">
      ${each('tk.body', 'p', `<p style="margin: 0; max-width: 70ch; color: var(--fg); text-wrap: pretty">{{ p.t }}</p>`, 2)}
    </section>
    <section style="display: flex; flex-direction: column">
      ${H('Acceptance criteria', `<span style="font-size: 12px; color: var(--muted)">{{ tk.critNote }}</span>`)}
      <ul style="margin: 0; padding: 0; list-style: none">${each('tk.criteria', 'c', `<li style="display: flex; align-items: center; gap: 8px; min-height: 28px; border-top: 1px solid var(--line)"><span style="display: flex; color: {{ c.c }}">${iff('c.done', ic('check'))}${iff('c.open', ic('ring'), 'true')}</span><span style="color: var(--fg)">{{ c.t }}</span></li>`, 3)}</ul>
    </section>
    <section style="display: flex; flex-direction: column">
      ${H('Comments', `<span style="font-size: 12px; color: var(--muted)">{{ tk.notesNote }}</span>`)}
      ${iff('tk.noNotes', `<p style="margin: 0; padding: 6px 0; border-top: 1px solid var(--line); color: var(--sec)">Nobody has commented in Jira yet.</p>`)}
      ${commentList('tk.notes')}
      ${iff('tk.canComment', commentBox('tk.box'), 'true')}
    </section>
    <section style="display: flex; flex-direction: column">
      ${H('What it touches', `<span style="font-size: 12px; color: var(--muted)">found in the code by the Lead</span>`)}
      <ul style="margin: 0; padding: 0; list-style: none">
        ${each('tk.touches', 'e', `<li><button type="button" class="row" onClick="{{ e.go }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 28px; padding: 0 4px; border: 0; border-top: 1px solid var(--line); background: none; text-align: left; ${MONO}; font-size: 12px"><span style="flex: none; width: 52px; color: {{ e.mc }}">{{ e.m }}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ e.path }}</span>${grow}<span style="flex: none; font-family: Inter, system-ui, sans-serif; color: {{ e.c }}">{{ e.note }}</span></button></li>`, 2)}
        ${each('tk.files', 'f', `<li><button type="button" class="row" onClick="{{ f.go }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 28px; padding: 0 4px; border: 0; border-top: 1px solid var(--line); background: none; text-align: left; ${MONO}; font-size: 12px"><span style="flex: none; display: flex; width: 52px; color: var(--muted)">${ic('file', 14)}</span><span style="min-width: 0; color: var(--fg); ${ELL}">{{ f.name }}</span></button></li>`, 2)}
      </ul>
    </section>
  </div>
  <aside aria-label="Details" class="scol" style="flex: none; width: 304px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 12px 18px 16px; border-left: 1px solid var(--line)">
    ${needsBlock('tk')}
    <section style="display: flex; flex-direction: column">
      ${H('In Jira')}
      <dl style="display: grid; grid-template-columns: 86px minmax(0, 1fr); align-items: center; gap: 2px 8px; margin: 0; font-size: 12px">
        ${each('tk.facts', 'f', `<dt style="color: var(--muted)">{{ f.k }}</dt><dd style="margin: 0; min-width: 0; min-height: 24px; display: flex; align-items: center; gap: 6px; color: var(--fg)">${factMark}<span style="min-width: 0; ${ELL}">{{ f.v }}</span></dd>`, 6)}
      </dl>
    </section>
    ${iff('tk.hasLinks', `<section style="display: flex; flex-direction: column">
      ${H('Linked')}
      <ul style="margin: 0; padding: 0; list-style: none; font-size: 12px">${each('tk.links', 'l', `<li style="display: flex; flex-direction: column; padding: 3px 0"><span style="color: var(--muted)">{{ l.k }}</span><button type="button" class="lnk" onClick="{{ l.go }}" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link); text-align: left">{{ l.v }}</button></li>`, 1)}</ul>
    </section>`)}
  </aside>
</div>`;
