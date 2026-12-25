import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL, sglyph } from './ui.mjs';
import { commentList, commentBox, face, needsBlock } from './comments.mjs';

// What stands before a value: the status ring, the type and priority as Jira colours them, a person's initials.
const mark = (flag, name) => iff(`f.${flag}`, `<span style="flex: none; display: flex; color: {{ f.c }}">${ic(name, 14)}</span>`);
const factMark = `${iff('f.isStatus', `<span style="flex: none; display: flex; width: 14px; justify-content: center">${sglyph('f.g')}</span>`)}${mark('isBug', 'bug')}${mark('isStory', 'note')}${mark('isTask', 'check')}${mark('isUp', 'arrowUp')}${mark('isMid', 'minus')}${mark('isDown', 'arrowDown')}${mark('isSprint', 'rerun')}${mark('isClock', 'clock')}${iff('f.isFace', face('f.face', 16))}`;

const H = (text, extra = '') => `<div style="display: flex; align-items: baseline; gap: 8px; height: 24px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">${text}</h2>${extra}</div>`;

// A Jira ticket, read from Jira and shown the way a task is.
export const ticketHead = `
<header style="flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line)">
  ${ib('left', 'Back to the Board', 'toWork', { s: 28, title: 'Back to the Board  \u2318[' })}
  <span style="flex: none; display: flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 6px; background: var(--elev); font-size: 12px; color: var(--fg)"><span style="display: flex; color: var(--info)">${ic('ticket', 14)}</span>{{ tk.status }}</span>
  <h1 style="margin: 0; min-width: 0; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ tk.title }}</h1>
  <span style="flex: none; ${MONO}; font-size: 12px; color: var(--muted)">{{ tk.key }}</span>
  ${grow}
  <span style="flex: none; font-size: 12px; color: var(--muted); white-space: nowrap">{{ tk.read }}</span>
  ${ghost('Open in Jira', 'tk.openJira', { icon: 'ext' })}
  <button type="button" class="ib" aria-label="More about this ticket" aria-haspopup="menu" title="More About This Ticket" onClick="{{ tk.menu }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('more')}</button>
</header>`;
