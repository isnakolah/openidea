import { note } from './comments.mjs';
import { dots } from './motion.mjs';
import { followTab } from './follow.mjs';
import { limitsButton, limitsPop } from './usage.mjs';
export { titlebar } from './run.mjs';
import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL, kbd, sglyph, ftype } from './ui.mjs';

const tab = (label, h, sel, o = {}) => `
<span style="flex: none; display: flex; align-items: center; height: 28px; border-radius: 6px; background: {{ ${sel}.bg }}; box-shadow: inset 0 0 0 1px {{ ${sel}.edge }}; color: {{ ${sel}.fg }}">
  <button type="button" class="${o.cls || ''}" onClick="{{ ${h} }}" aria-current="{{ ${sel}.cur }}" title="${o.title || ''}" style="display: flex; align-items: center; gap: 6px; height: 28px; max-width: ${o.max || 240}px; padding: 0 ${o.close ? 2 : 8}px 0 8px; border: 0; border-radius: 6px; background: none; color: inherit">${o.icon ? ic(o.icon) : ''}<span style="${ELL}">${label}</span></button>${o.close ? `<button type="button" class="ib" aria-label="Close Tab" title="Close Tab" onClick="{{ ${o.close} }}" style="display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-right: 4px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button>` : ''}
</span>`;

export const tabbar = `
<nav aria-label="Open tabs" style="flex: none; display: flex; align-items: center; gap: 4px; height: 40px; padding: 0 6px; border-bottom: 1px solid var(--line)">
  ${iff('tabs.hasWork', tab('Work', 'toWork', 'tabs.work', { icon: 'board', title: 'Work, always pinned  \u23181' }), 'true')}
  ${followTab}
  ${iff('tabs.hasTask', tab('{{ tabs.taskName }}', 'toTask', 'tabs.task', { close: 'closeTask', max: 250 }))}
  ${iff('tabs.hasTool', tab('{{ tabs.toolName }}', 'noop', 'tabs.tool', { close: 'closeTool', icon: 'file', max: 200 }))}
  <span aria-hidden="true" style="flex: none; width: 1px; height: 16px; margin: 0 2px; background: var(--edge)"></span>
  <div style="flex: 1; min-width: 0; display: flex; gap: 4px; overflow: hidden">
    ${each('tabs.files', 'f', `<button type="button" class="tabq" onClick="{{ f.open }}" aria-current="{{ f.cur }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: {{ f.bg }}; box-shadow: inset 0 0 0 1px {{ f.edge }}; color: {{ f.fg }}"><span aria-hidden="true" style="${MONO}; font-size: 10px; font-weight: 600; color: {{ f.tint }}">{{ f.kind }}</span>{{ f.name }}</button>`, 3)}
  </div>
</nav>`;

// One line under the tab row: what is wrong, and the one thing to do about it.
export const notice = `<div data-mo="noteline" data-mo-size style="flex: none">${iff('note.on', `
<div role="status" style="flex: none; display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px 0 12px; background: {{ note.bg }}; border-bottom: 1px solid {{ note.edge }}; color: var(--fg)">
  <span style="display: flex; color: {{ note.tone }}">${ic('warn')}</span>
  <span style="flex: 1; min-width: 0; ${ELL}"><strong style="font-weight: 600; color: var(--strong)">{{ note.title }}</strong> {{ note.text }}</span>
  ${iff('note.hasAct', btn('{{ note.act }}', 'note.run'))}
  ${iff('note.hasAlt', ghost('{{ note.alt }}', 'note.runAlt'))}
</div>`)}</div>`;

const attachDiff = `
<div style="margin-top: 6px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: var(--island)">
  <div style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 4px 0 8px; background: var(--elev)">
    <span style="display: flex; color: var(--muted)">${ic('file')}</span>
    <button type="button" class="lnk" onClick="{{ m.diff.open }}" style="min-width: 0; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--v-mod); ${ELL}">{{ m.diff.file }}</button>
    ${grow}
    <span style="${MONO}; font-size: 12px; color: var(--ok)">+{{ m.diff.adds }}</span><span style="${MONO}; font-size: 12px; color: var(--muted)">\u2212{{ m.diff.dels }}</span>
    ${ib('expand', 'Open in the diff viewer', 'm.diff.open', { s: 20 })}
  </div>
  <div style="padding: 4px 0; ${MONO}; font-size: 12px; line-height: 20px; overflow-x: auto">
    ${each('m.diff.lines', 'l', `<div style="display: flex; min-width: max-content; background: {{ l.bg }}"><span style="flex: none; width: 30px; padding-right: 6px; text-align: right; color: var(--ln)">{{ l.n }}</span><span style="flex: none; width: 14px; color: {{ l.signC }}">{{ l.sign }}</span><span style="white-space: pre; padding-right: 10px">${code('l.toks')}</span></div>`, 4)}
  </div>
</div>`;

const attachRun = `
<div style="margin-top: 6px; border: 1px solid {{ m.run.edge }}; border-radius: 6px; overflow: hidden">
  <button type="button" class="row" onClick="{{ m.run.open }}" style="display: flex; align-items: center; gap: 6px; width: 100%; min-height: 28px; padding: 0 8px; border: 0; background: var(--elev); color: var(--fg); text-align: left">
    <span style="display: flex; color: {{ m.run.tone }}">${iff('m.run.failed', ic('fail'))}${iff('m.run.passed', ic('ok'))}</span>
    <span style="font-weight: 600; color: var(--strong)">{{ m.run.title }}</span><span style="flex: 1; min-width: 0; color: {{ m.run.tone }}; ${ELL}">{{ m.run.state }}</span>
    <span style="display: flex; color: var(--muted)">${ic('right', 12)}</span>
  </button>
  ${each('m.run.rows', 'r', `<div style="display: flex; align-items: baseline; gap: 8px; min-height: 22px; padding: 0 8px 0 30px; font-size: 12px; border-top: 1px solid var(--line)"><span style="flex: none; width: 62px; color: var(--muted)">{{ r.k }}</span><span style="min-width: 0; ${MONO}; color: {{ r.c }}; ${ELL}">{{ r.v }}</span></div>`, 2)}
</div>`;

const say = `
<div data-wait="{{ m.w }}" data-mo="{{ m.mk }}" data-mo-from="{{ m.mf }}" data-mo-in="{{ m.mi }}" style="display: flex; flex-direction: column; padding: {{ m.pad }}; border: 1px solid {{ m.edge }}; border-radius: 8px; background: {{ m.bg }}">
  <div style="display: flex; align-items: center; gap: 6px; height: 20px">
    ${av('m.who')}<strong style="font-weight: 600; color: var(--strong)">{{ m.who.name }}</strong><span style="font-size: 12px; color: var(--muted)">{{ m.time }}</span>
    ${iff('m.side', `<span style="font-size: 12px; color: var(--muted)">{{ m.sideText }}</span>`)}
  </div>
  <div style="padding-left: 24px">
    <div data-mo-words data-mo-read style="line-height: 18px; text-wrap: pretty">${rich('m.parts')}</div>
    ${iff('m.hasFold', `<button type="button" class="gh" onClick="{{ m.toggleFold }}" aria-expanded="{{ m.foldOpen }}" style="display: flex; align-items: center; gap: 4px; margin: 2px 0 0 -4px; height: 22px; padding: 0 6px 0 2px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">${ic('right', 12, 'transform: rotate({{ m.foldRot }})')}{{ m.fold }}</button>${iff('m.foldOpen', `<div style="margin: 0 0 2px 6px; padding-left: 10px; border-left: 1px solid var(--edge); font-size: 12px; color: var(--sec); display: flex; flex-direction: column">${each('m.trail', 't', `<span style="height: 20px; ${ELL}"><span style="${MONO}; color: var(--muted)">{{ t.k }}</span> {{ t.v }}</span>`, 3)}</div>`)}`)}
    ${iff('m.hasDiff', attachDiff)}
    ${iff('m.hasRun', attachRun)}
    ${iff('m.hasRef', `<button type="button" class="lnk" onClick="{{ m.ref.open }}" style="display: flex; align-items: baseline; gap: 4px; margin-top: 2px; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">${ftype('m.ref.type')}{{ m.ref.label }}</button>`)}
    ${iff('m.hasDelivery', `<div data-mo-late style="display: flex; align-items: center; gap: 4px; margin-top: 3px; font-size: 12px; color: {{ m.delivery.c }}">${iff('m.delivery.done', ic('check', 12))}${iff('m.delivery.wait', `<span class="live" style="width: 6px; height: 6px; margin: 0 3px; border-radius: 50%; background: var(--warn)"></span>`)}{{ m.delivery.text }}</div>`)}
    ${iff('m.hasActs', `<div data-mo-late style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px">${each('m.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'))}`, 2)}</div>`)}
  </div>
</div>`;

const you = `
<div data-mo="{{ m.mk }}" data-mo-from="{{ m.mf }}" data-mo-in="row" style="display: flex; flex-direction: column; align-items: flex-end; gap: 2px">
  <div data-mo-words style="max-width: 82%; padding: 6px 10px; border-radius: 6px; background: var(--hover); line-height: 18px; text-wrap: pretty">${rich('m.parts')}</div>
  ${iff('m.hasDelivery', `<div data-mo-late style="display: flex; align-items: center; gap: 4px; font-size: 12px; color: {{ m.delivery.c }}">${iff('m.delivery.done', ic('check', 12))}${iff('m.delivery.wait', `<span style="width: 6px; height: 6px; margin: 0 3px; border-radius: 50%; background: var(--warn)"></span>`)}{{ m.delivery.text }}</div>`)}
</div>`;

const jira = `
<div style="display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 6px; overflow: hidden">
  <div style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; background: var(--elev); font-size: 12px">
    <span style="display: flex; color: var(--info)">${ic('ticket')}</span>
    <span style="min-width: 0; ${ELL}"><strong style="font-weight: 600; color: var(--strong)">{{ m.author }}</strong> <span style="color: var(--sec)">commented in Jira</span></span>
    ${grow}
    <button type="button" class="lnk" onClick="{{ m.openTicket }}" style="padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ m.key }}</button><span style="color: var(--muted)">{{ m.time }}</span>
  </div>
  <div style="padding: 6px 10px; line-height: 18px; text-wrap: pretty">{{ m.text }}</div>
  ${iff('m.hasReply', `<div style="display: flex; align-items: center; gap: 4px; padding: 0 10px 6px; font-size: 12px; color: var(--sec)">${ic('check', 12)}{{ m.reply }}</div>`)}
</div>`;

const stream = each('talk.items', 'm', `
${iff('m.isDiv', `<div data-mo="{{ m.mk }}" data-mo-in="row" style="display: flex; align-items: center; gap: 8px; min-height: 20px; padding-left: 3px; font-size: 12px; color: var(--sec)">${sglyph('m.g')}<span>Status changed to <strong style="font-weight: 600; color: var(--fg)">{{ m.label }}</strong></span><span style="color: var(--muted)">{{ m.time }}</span></div>`)}
${iff('m.isFold', `<button type="button" class="gh" onClick="{{ m.open }}" style="align-self: flex-start; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px 0 4px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--link)">${ic('down', 12)}{{ m.label }}</button>`)}
${iff('m.isSay', say)}${iff('m.isNote', note('m', 'data-wait="{{ m.nw }}"'))}
${iff('m.isGo', `<div style="display: flex; padding-left: 24px; min-height: 20px"><button type="button" class="lnk" onClick="{{ m.go }}" title="{{ m.tip }}" style="display: flex; align-items: center; gap: 6px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)"><span style="display: flex">${ic('bulb', 14)}</span>{{ m.text }}</button></div>`)}
${iff('m.isEvent', `<div data-mo="{{ m.mk }}" data-mo-in="row" style="display: flex; align-items: center; gap: 6px; padding-left: 24px; min-height: 20px; font-size: 12px; color: var(--sec)"><span style="display: flex; color: var(--muted)">${ic('link', 14)}</span><span style="min-width: 0; text-wrap: pretty">${rich('m.parts')}</span>${iff('m.hasUndo', `<button type="button" class="lnk" onClick="{{ m.undo }}" style="flex: none; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">{{ m.undoLabel }}</button>`)}</div>`)}
${iff('m.isTyping', `<div data-mo="{{ m.mk }}" data-mo-in="fade" style="display: flex; align-items: center; gap: 6px; height: 20px; font-size: 12px; color: var(--sec)">${av('m.who')}<span class="{{ m.tcls }}">{{ m.text }}</span>${iff('m.isWriting', dots)}${iff('m.hasFollow', `<button type="button" class="lnk" onClick="{{ m.follow }}" title="Follow  \u2303\u2325F" style="padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Follow</button>`)}</div>`)}
`, 4);

const mentionPop = iff('mention.open', `
<div role="listbox" aria-label="Mention" data-mo="mention" data-mo-in="pop" data-mo-out="pop" data-mo-at="bottom" style="position: absolute; left: 0; bottom: calc(100% + 4px); width: 250px; padding: 4px; border: 1px solid var(--edge-pop); border-radius: 8px; background: var(--popup); box-shadow: var(--sh-pop); z-index: 5">
  ${each('mention.list', 'p', `<button type="button" role="option" class="mi" onClick="{{ p.pick }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 6px; border: 0; border-radius: 4px; background: none; text-align: left">${av('p')}<span style="color: var(--strong)">{{ p.name }}</span><span style="flex: 1; min-width: 0; font-size: 12px; color: var(--muted); text-align: right; ${ELL}">{{ p.doing }}</span></button>`, 4)}
</div>`);

const composer = `
<form onSubmit="{{ talk.send }}" style="position: relative; flex: none; margin: 0 8px 8px; display: flex; flex-direction: column; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--island)">
  ${iff('talk.hasCtx', `<div title="The Lead sees what is on your screen" style="display: flex; align-items: center; gap: 4px; margin: 6px 6px 0; height: 16px; padding: 0 8px; font-size: 11px; color: var(--muted)">${ic('eye', 12)}<span style="min-width: 0; ${ELL}">{{ talk.ctx }}</span></div>`)}
  ${iff('talk.hasQuote', `<div style="display: flex; align-items: center; gap: 6px; margin: 6px 6px 0; height: 24px; padding: 0 4px 0 8px; border-radius: 4px; background: var(--elev); font-size: 12px; color: var(--sec)">${iff('talk.qFile', ic('file', 14), 'true')}${iff('talk.qNote', ic('chat', 14))}<span title="{{ talk.quote }}" style="flex: 1; min-width: 0; ${ELL}">{{ talk.quote }}</span>${ib('close', 'Remove', 'talk.dropQuote', { s: 20 })}</div>`)}
  <textarea data-mo="{{ talk.bk }}" data-mo-still aria-label="{{ talk.placeholder }}" rows="1" value="{{ talk.draft }}" onChange="{{ talk.type }}" onKeyDown="{{ talk.key }}" placeholder="{{ talk.placeholder }}" style="resize: none; height: {{ talk.boxH }}; box-sizing: border-box; padding: 8px 10px 0; border: 0; border-radius: 10px; background: none; color: var(--fg); line-height: 18px; outline: none"></textarea>
  <div style="position: relative; display: flex; align-items: center; gap: 2px; height: 32px; padding: 0 4px">
    ${ib('plus', 'Add Context', 'noop')}
    ${iff('talk.canMention', ib('at', 'Mention someone on the team', 'mention.toggle', { attrs: 'aria-expanded="{{ mention.open }}"' }))}
    ${mentionPop}
    ${iff('talk.hasDest', `<button type="button" class="gh" onClick="{{ talk.destMenu }}" aria-haspopup="menu" aria-label="Goes to {{ talk.dest }}" title="Where this comment goes" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; margin-left: 2px; padding: 0 4px 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--fg); white-space: nowrap">${iff('talk.dTeam', `<span style="display: flex; color: var(--sec)">${ic('people', 14)}</span>`)}${iff('talk.dJira', `<span style="display: flex; color: var(--info)">${ic('ticket', 14)}</span>`)}${iff('talk.dPr', `<span style="display: flex; color: var(--pr)">${ic('pr', 14)}</span>`)}{{ talk.dest }}<span style="display: flex; color: var(--muted)">${ic('down', 12)}</span></button>`)}
    <span style="flex: 1; min-width: 0; padding: 0 4px; font-size: 12px; color: var(--muted); ${ELL}">{{ talk.hint }}</span>
    ${iff('talk.hasImproved', `<button type="button" class="lnk" onClick="{{ talk.undoImprove }}" title="Put your own words back" style="flex: none; margin-right: 4px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">Undo Improve</button>`)}
    ${iff('talk.canImprove', `<button type="button" class="ib" onClick="{{ talk.improve }}" aria-label="Improve With Claude" title="Improve With Claude: the same content, clearer. You read it before it goes anywhere" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin-right: 2px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec); opacity: {{ talk.improveOn }}">${ic('spark')}</button>`)}
    <button type="submit" aria-label="Send" title="Send  \u21b5" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: {{ talk.sendBg }}; color: {{ talk.sendFg }}">${ic('arrowUp')}</button>
  </div>
</form>`;

export const side = `
<aside class="side talk" aria-label="Agents" data-mo="side" data-mo-in="panel" data-mo-out="panel" style="position: relative; flex: none; width: 380px; display: flex; flex-direction: column; background: var(--island); border-radius: 10px; min-height: 0">
  <header style="flex: none; display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line)">
    <span style="min-width: 0; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px 0 8px; color: var(--strong)"><span style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: {{ talk.dot }}"></span><span style="font-weight: 600">Lead</span><span title="One conversation for the whole board. It stays as it is when you change tab, task or worktree" style="min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ talk.sub }}</span></span>
    ${grow}
    ${ib('pause', 'Pause the Factory', 'pause')}
    ${ib('minus', 'Hide', 'hideLead')}
  </header>
  ${iff('talk.hasPlan', `<button type="button" class="row" onClick="{{ togglePlan }}" aria-expanded="{{ planOpen }}" style="flex: none; display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 12px; border: 0; border-bottom: 1px solid var(--line); background: none; text-align: left"><span style="font-size: 12px; color: var(--muted)">Plan</span><span style="flex: 1; min-width: 0; color: var(--fg); ${ELL}">Usable checkout and menu</span><span style="font-size: 12px; color: var(--muted)">stage 5 of 9</span>${ic('down', 12)}</button><div data-mo="plan" data-mo-size style="flex: none">${iff('planOpen', `<div data-mo="plan:in" data-mo-in="fade" data-mo-out="fold" style="display: flex; flex-direction: column; gap: 4px; padding: 8px 12px 10px; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--sec)"><div style="display: flex; gap: 8px"><span style="flex: none; width: 76px; color: var(--muted)">Goal</span><span style="color: var(--fg)">Guests order and pay on a phone without help.</span></div><div style="display: flex; gap: 8px"><span style="flex: none; width: 76px; color: var(--muted)">Only you</span><span style="color: var(--fg)">Payment rules, publishing, changes to the API.</span></div><div style="display: flex; gap: 8px"><span style="flex: none; width: 76px; color: var(--muted)">Spent</span><span style="color: var(--fg)">$21 so far. No limit is set.</span></div></div>`)}</div>`)}
  <div id="stream" style="flex: 1; min-height: 0; display: flex; flex-direction: column-reverse; overflow-y: auto">
    <div style="display: flex; flex-direction: column; gap: 12px; padding: 12px">${stream}</div>
  </div>
  <div data-mo="waitbox" data-mo-size style="flex: none; max-height: 52%; display: flex; flex-direction: column">${iff('talk.hasWaits', `<section aria-label="Waits for you" data-mo="waits" data-mo-in="row" data-mo-out="row" style="flex: 0 1 auto; min-height: 0; margin: 0 8px 6px; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--elev)">
    <header style="flex: none; display: flex; align-items: center; gap: 10px; height: 28px; padding: 0 10px; font-size: 12px">
      <strong style="font-weight: 600; color: var(--strong)">Waits for you</strong>${grow}
      <span data-mo="waitn" data-mo-on="num" data-mo-v="{{ talk.blocks }}" style="color: var(--warn)">{{ talk.blocks }}</span><span style="color: var(--link)">{{ talk.soft }}</span>
    </header>
    <div class="scol" data-mo="waitlist" data-mo-size style="min-height: 0; overflow-y: auto; display: flex; flex-direction: column">
    ${each('talk.waits', 'w', `
      ${iff('w.isOpen', `<div data-mo="{{ w.mk }}" data-mo-size data-mo-in="row" data-mo-out="fade" data-mo-on="swap" data-mo-v="open" style="display: flex; flex-direction: column; gap: 2px; padding: 8px 10px 10px; border-top: 1px solid var(--edge-pop); background: {{ w.tint }}">
        <div style="display: flex; align-items: center; gap: 6px; height: 18px; font-size: 12px">
          <span style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: {{ w.c }}"></span>
          <button type="button" class="lnk" onClick="{{ w.open }}" title="Open the task" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ w.ref }}</button>
          <span style="flex: 1; min-width: 0; color: var(--sec); ${ELL}">{{ w.title }}</span>
          <span title="{{ w.tip }}" style="flex: none; color: {{ w.c }}">{{ w.tag }}</span>
        </div>
        <div style="font-weight: 600; line-height: 18px; color: var(--strong); text-wrap: pretty">{{ w.q }}</div>
        ${iff('w.hasWhy', `<div style="font-size: 12px; line-height: 17px; color: var(--sec); text-wrap: pretty">{{ w.why }}</div>`)}
        <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px">${each('w.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'))}${iff('a.soft', ghost('{{ a.label }}', 'a.run'))}`, 2)}</div>
      </div>`, 'true')}
      ${iff('w.shut', `<button data-mo="{{ w.mk }}" data-mo-size data-mo-in="row" data-mo-out="fade" data-mo-on="swap" data-mo-v="shut" type="button" class="row" onClick="{{ w.pick }}" aria-expanded="false" title="{{ w.tip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px 0 10px; border: 0; border-top: 1px solid var(--edge-pop); background: none; text-align: left; font-size: 12px">
        <span style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: {{ w.c }}"></span>
        <span style="flex: none; ${MONO}; color: var(--link)">{{ w.ref }}</span>
        <span style="flex: 1; min-width: 0; color: var(--fg); ${ELL}">{{ w.q }}</span>
        <span style="flex: none; display: flex; color: var(--muted)">${ic('down', 12)}</span>
      </button>`)}`, 3)}
    </div>
  </section>`)}</div>
  ${composer}
</aside>`;

const stripeBtn = (icon, label, o = {}) => `<button type="button" class="${o.on ? '' : 'ib'}" aria-label="${label}" title="${label}" aria-pressed="${o.on ? 'true' : 'false'}" onClick="{{ noop }}" style="position: relative; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: ${o.on ? 'var(--accent)' : 'none'}; color: ${o.on ? 'var(--on-accent)' : 'var(--sec)'}">${ic(icon)}${o.dot ? `<span style="position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span>` : ''}</button>`;
export const stripe = `
<nav aria-label="Tool windows" style="flex: none; width: 40px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 6px 0">
  ${iff('leadOn', stripeBtn('spark', 'Agents', { on: true }).replace('noop', 'hideLead'), 'true')}${iff('leadOff', stripeBtn('spark', 'Agents').replace('noop', 'showLead'))}
  ${stripeBtn('bell', 'Notifications', { dot: true })}
  ${stripeBtn('chat', 'Comments')}
  ${stripeBtn('pr', 'Pull Requests')}
  ${stripeBtn('db', 'Database')}
  ${stripeBtn('flow', 'Endpoints')}
  ${stripeBtn('shield', 'Coverage')}
</nav>`;

// The IDE's status bar: on the frame, no divider. The factory's items sit at the right, as they do today.
const barBtn = (inner, h, tip, attrs = '') => `<button type="button" class="gh" onClick="{{ ${h} }}" title="${tip}" ${attrs} style="flex: none; display: flex; align-items: center; gap: 5px; height: 22px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec); white-space: nowrap">${inner}</button>`;
// A notice takes the place of the path in the status bar: a small island on the frame, so nothing covers the work
// and nothing beside it moves. Its tone is the icon; the words stay in the bar's own ink.
const nbtn = (label, h, o = {}) => `<button type="button" class="gh" onClick="{{ ${h} }}"${o.title ? ` title="${o.title}"` : ''} style="flex: none; height: 18px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: ${o.c || 'var(--link)'}; white-space: nowrap; font-variant-numeric: tabular-nums${o.css ? '; ' + o.css : ''}">${label}</button>`;
const barNotice = `<div role="status" class="news" data-mo="toast" data-mo-out="fade" style="flex: 0 1 auto; min-width: 0; overflow: hidden; display: flex; align-items: center; gap: 6px; height: 22px; margin-left: -6px; padding: 0 2px 0 7px; border-radius: 6px; background: var(--island); box-shadow: inset 0 0 0 1px var(--line); font-size: 12px; color: var(--fg)">
  <span aria-hidden="true" style="flex: none; display: flex; color: {{ toast.c }}">${iff('toast.isOk', ic('check', 14))}${iff('toast.isInfo', ic('info', 14))}${iff('toast.isWarn', ic('warn', 14))}${iff('toast.isBad', ic('fail', 14))}</span>
  ${iff('toast.hasHead', `<b style="flex: 0 1 auto; min-width: 40px; font-weight: 600; color: var(--strong); ${ELL}">{{ toast.head }}</b>`)}
  <span title="{{ toast.tip }}" data-mo="toast:t" data-mo-on="swap" data-mo-v="{{ toast.text }}" style="flex: 0 1 auto; min-width: 24px; color: {{ toast.textC }}; ${ELL}">{{ toast.text }}</span>
  ${iff('toast.hasPlace', `<button type="button" class="lnk" onClick="{{ toast.openPlace }}" title="Open {{ toast.place }}" style="flex: 0 2 auto; min-width: 0; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link); ${ELL}">{{ toast.place }}</button>`)}
  <span style="flex: none; display: flex; align-items: center; margin-left: 2px">
    ${iff('toast.hasUndo', nbtn('Undo', 'toast.undo'))}
    ${iff('toast.hasAct', nbtn('{{ toast.act }}', 'toast.actGo'))}
    ${iff('toast.hasMore', nbtn('{{ toast.more }}', 'toast.next', { c: 'var(--muted)', title: '{{ toast.moreTip }}' }))}
    <button type="button" class="ib" aria-label="Dismiss" title="Dismiss" onClick="{{ toast.close }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button>
  </span>
</div>`;
export const statusbar = `
<footer aria-label="Status bar" style="flex: none; display: flex; align-items: center; gap: 2px; height: 28px; padding: 0 8px 0 12px; font-size: 12px; color: var(--muted)">
  ${iff('toast.on', barNotice)}
  ${iff('toast.off', `<span class="crumbs" style="min-width: 0; display: flex; align-items: center; gap: 4px; ${ELL}">${each('sb.crumbs', 'c', `${iff('c.sep', `<span style="display: flex; color: var(--muted)">${ic('right', 12)}</span>`)}<span style="color: {{ c.c }}; font-family: {{ c.font }}">{{ c.t }}</span>`, 1)}</span>`, 'true')}
  ${grow}
  ${iff('sb.hasNeeds', barBtn(`<span style="display: flex; color: var(--warn)">${ic('warn', 14)}</span><b style="font-weight: 600; color: var(--fg)">Needs you</b><span data-mo="sbneeds" data-mo-on="num" data-mo-v="{{ sb.needs }}">{{ sb.needs }}</span>`, 'sb.openNeeds', 'Show the questions. The rest of the team keeps going'))}
  ${iff('sb.hasTeam', barBtn(`<span style="display: flex">${ic('spark', 14)}</span>{{ sb.team }}`, 'fl.openAll', '{{ sb.teamTip }}. Click to follow'))}
  ${limitsButton}
  ${iff('rw.noBar', barBtn(`<span style="display: flex">${ic('branch', 14)}</span><span style="${MONO}">{{ sb.branch }}</span>`, 'noop', '{{ sb.branchTip }}'), 'true')}
</footer>`;

// One menu for the whole window, placed where it was asked for.
export const popups = `
${iff('menu.open', `<button type="button" aria-label="Close the menu" onClick="{{ menu.close }}" style="position: fixed; inset: 0; z-index: 20; padding: 0; border: 0; background: none"></button>
<div role="menu" data-mo="menu" data-mo-in="pop" data-mo-out="pop" data-mo-at="{{ menu.at }}" aria-label="{{ menu.label }}" style="position: fixed; left: {{ menu.x }}; top: {{ menu.y }}; z-index: 21; min-width: 232px; padding: 4px; border: 1px solid var(--edge-pop); border-radius: 8px; background: var(--popup); box-shadow: var(--sh-pop)">
  ${each('menu.items', 'i', `${iff('i.sep', `<div role="separator" style="height: 1px; margin: 4px 6px; background: var(--edge-pop)"></div>`)}${iff('i.head', `<div style="height: 22px; padding: 2px 8px 0; font-size: 12px; color: var(--muted)">{{ i.label }}</div>`)}${iff('i.item', `<button type="button" role="menuitem" class="mi" onClick="{{ i.run }}" style="display: flex; align-items: center; gap: 16px; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: {{ i.c }}; text-align: left"><span style="flex: 1; white-space: nowrap">{{ i.label }}</span><span style="font-family: -apple-system, system-ui, sans-serif; font-size: 12px; color: var(--muted)">{{ i.key }}</span>${iff('i.checked', ic('check', 14))}</button>`, 'true')}`, 6)}
</div>`)}
${iff('ap.open', `
<button type="button" aria-label="Close the question" onClick="{{ ap.close }}" style="position: fixed; inset: 0; z-index: 18; padding: 0; border: 0; background: none"></button>
<section role="dialog" data-mo="ap" data-mo-in="pop" data-mo-out="pop" aria-label="{{ ap.q }}" style="position: fixed; left: {{ ap.x }}; top: {{ ap.y }}; z-index: 19; width: 300px; box-sizing: border-box; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px 10px 12px; border: 1px solid var(--edge-pop); border-radius: 10px; background: var(--popup); box-shadow: var(--sh-pop)">
  <div style="display: flex; align-items: center; gap: 6px; height: 22px; font-size: 12px"><span style="flex: none; display: flex; color: var(--warn)">${ic('bell', 14)}</span><button type="button" class="lnk" onClick="{{ ap.openTask }}" title="Open the task" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ ap.ref }}</button><span style="min-width: 0; color: var(--sec); ${ELL}">{{ ap.title }}</span>${grow}<span style="flex: none; color: var(--muted)">{{ ap.waited }}</span>${ib('close', 'Close', 'ap.close', { s: 20 })}</div>
  <strong style="font-weight: 600; color: var(--strong); text-wrap: pretty">{{ ap.q }}</strong>
  <p style="margin: 0; font-size: 12px; line-height: 17px; color: var(--sec); text-wrap: pretty">{{ ap.why }}</p>
  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px">${each('ap.answers', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.pick'))}${iff('a.rest', btn('{{ a.label }}', 'a.pick'))}`, 2)}</div>
</section>`)}
${limitsPop}
`;

const forTask = (tpl) => tpl.replaceAll('talk.', 'tt.').replaceAll('mention.', 'tmention.');
export const taskStream = forTask(stream);
export const taskComposer = forTask(composer);
