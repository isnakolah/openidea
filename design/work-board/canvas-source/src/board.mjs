import { mark } from './motion.mjs';
import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, MONO, ELL, sglyph } from './ui.mjs';
import { cardWhere, cardWait, repoFilter } from './repos.mjs';

const viewTab = (label, h, v) => `<button type="button" class="gh" onClick="{{ ${h} }}" aria-current="{{ ${v}.cur }}" style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 0; border-radius: 6px; position: relative; isolation: isolate; background: none; color: {{ ${v}.fg }}">${mark(`${v}.on`, 'view')}${label}${iff(`${v}.hasDot`, `<span title="{{ ${v}.dotTitle }}" style="width: 6px; height: 6px; border-radius: 50%; background: {{ ${v}.dotC }}"></span>`)}</button>`;

// Factory carries Health's count, so it can be read from any view. It keeps its place in the row: other tabs shrink first.
const factoryTab = `<button type="button" class="gh" onClick="{{ views.health.go }}" aria-current="{{ views.health.cur }}" aria-label="{{ views.health.label }}" title="{{ views.health.dotTitle }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 0; border-radius: 6px; position: relative; isolation: isolate; background: none; color: {{ views.health.fg }}">${mark('views.health.on', 'view')}Factory${iff('views.health.hasDot', `<span style="min-width: 16px; height: 16px; box-sizing: border-box; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, {{ views.health.dotC }} 22%, transparent); font-size: 11px; line-height: 16px; text-align: center; color: var(--strong); font-variant-numeric: tabular-nums"><span data-mo="facn" data-mo-on="num" data-mo-v="{{ views.health.count }}" style="display: inline-block">{{ views.health.count }}</span></span>`)}</button>`;

// Board, Design and Browser are views of the one Work tab; the board's own tools share the row.
export const viewbar = `
<div class="vbar" style="flex: none; display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 8px; border-bottom: 1px solid var(--line)">
  ${viewTab('Board', 'toBoard', 'views.board')}${viewTab('Standup', 'toStandup', 'views.standup')}${viewTab('Design', 'toDesign', 'views.design')}${viewTab('Browser', 'toBrowser', 'views.browser')}${factoryTab}
  ${grow}
  ${iff('views.onBoard', `
    ${iff('search.open', `<input aria-label="Search cards" value="{{ search.q }}" onChange="{{ search.type }}" placeholder="Search cards" autofocus="true" autocomplete="off" style="width: 180px; height: 28px; box-sizing: border-box; margin-right: 4px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--field); color: var(--fg)">`)}
    ${iff('needs.some', `<button type="button" class="gh" onClick="{{ needs.toggle }}" aria-pressed="{{ needs.on }}" title="Show only the cards that wait for you" style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: {{ needs.bg }}; color: var(--strong)"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span><span class="vb-l" data-mo="needsn" data-mo-on="num" data-mo-v="{{ needs.label }}" style="white-space: nowrap">{{ needs.label }}</span><span class="vb-n" aria-label="{{ needs.label }}" style="display: none">{{ needs.n }}</span></button>`, 'true')}
    ${iff('upd.some', `<button type="button" class="gh" onClick="{{ upd.toggle }}" aria-pressed="{{ upd.on }}" title="Show only the cards that changed in Jira or Azure DevOps since you last looked" style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: {{ upd.bg }}; color: var(--strong)"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--info)"></span><span class="vb-l" data-mo="updn" data-mo-on="num" data-mo-v="{{ upd.label }}" style="white-space: nowrap">{{ upd.label }}</span><span class="vb-n" aria-label="{{ upd.label }}" style="display: none">{{ upd.n }}</span></button>`)}
    ${iff('sync.on', `<button type="button" class="gh" onClick="{{ sync.menu }}" aria-haspopup="menu" title="{{ sync.tip }}" style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: none; font-size: 12px; white-space: nowrap; color: {{ sync.c }}">${ic('refresh', 14)}<span class="vb-s">{{ sync.label }}</span></button>`, 'true')}
    ${ib('search', 'Search Cards', 'search.toggle', { s: 28, title: 'Search Cards  \u2318F' })}
    ${repoFilter}${ib('filter', 'Filter Cards', 'filterMenu', { s: 28 })}
  `, 'true')}
</div>`;

// Every card is the same: where it is linked, its name, two lines on what is going on, how far its checks are, and who has it or what it asks.
const chip = 'flex: none; display: flex; align-items: center; gap: 3px; padding: 0; border: 0; background: none; font: inherit; white-space: nowrap';
const card = `
<article class="card" data-mo="card:{{ c.key }}" data-mo-in="row" data-mo-out="fade" data-mo-to="rail" data-mo-on="swap" data-mo-v="{{ c.line }}" data-mo-trace style="position: relative; flex: none; display: flex; flex-direction: column; padding: 9px 8px 7px 12px; border-radius: 8px; background: {{ c.bg }}; border: 1px {{ c.rule }} {{ c.edge }}; opacity: {{ c.dim }}">
  <div style="display: flex; align-items: center; gap: 6px; height: 16px; padding-right: 4px; ${MONO}; font-size: 11px; color: var(--muted)">
    <span title="{{ c.refTip }}" style="flex: none">{{ c.ref }}</span>
    ${iff('c.hasTicket', `<button type="button" class="lnk up" onClick="{{ c.openTicket }}" title="{{ c.ticketTitle }}" style="${chip}; color: var(--link)">{{ c.ticket }}</button>`)}
    ${iff('c.hasPrio', `<span role="img" aria-label="{{ c.prioTip }}" title="{{ c.prioTip }}" style="flex: none; display: flex; margin-left: -3px; color: {{ c.prioC }}">${iff('c.pHigh', ic('arrowUp', 12))}${iff('c.pLow', ic('arrowDown', 12))}</span>`)}
    ${iff('c.hasCode', `<span role="img" aria-label="{{ c.codeTip }}" title="{{ c.codeTip }}" style="${chip}"><span style="display: flex; color: {{ c.codeC }}">${iff('c.cTree', ic('branch', 12))}${iff('c.cPr', ic('pr', 12))}${iff('c.cMerged', ic('merge', 12))}</span>{{ c.codeText }}${iff('c.cOk', `<span style="display: flex; color: var(--ok)">${ic('check', 10)}</span>`)}${iff('c.cChanges', `<span style="width: 5px; height: 5px; margin-left: 1px; border-radius: 50%; background: var(--warn)"></span>`)}</span>`)}
    ${iff('c.hasNotes', `<button type="button" class="lnk up" onClick="{{ c.openNotes }}" title="{{ c.notesTip }}" style="${chip}; color: {{ c.notesC }}">${ic('chat', 12)}{{ c.notes }}</button>`)}
    ${grow}
    ${iff('c.canFollow', `<button type="button" class="ib up more" aria-label="Follow {{ c.title }}" title="Follow  \u2303\u2325F" onClick="{{ c.follow }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 20px; margin: -2px -4px -2px 0; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec); opacity: {{ c.demo }}">${ic('follow')}</button>`)}
    ${iff('c.full', `<button type="button" class="ib up" aria-label="More actions for {{ c.title }}" aria-haspopup="menu" title="More actions" onClick="{{ c.menu }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 20px; margin: -2px -4px -2px 0; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('more')}</button>`, 'true')}
    ${iff('c.compact', `<span style="flex: none; font-family: Inter, system-ui, sans-serif; white-space: nowrap">{{ c.when }}</span>`)}
  </div>
  <button type="button" class="open" data-card="{{ c.key }}" data-col="{{ c.col }}" data-row="{{ c.row }}" onClick="{{ c.open }}" title="{{ c.title }}" style="display: block; width: 100%; height: 18px; margin-top: 3px; padding: 0 4px 0 0; border: 0; background: none; font-weight: 600; color: var(--strong); text-align: left; line-height: 18px; ${ELL}">{{ c.title }}</button>
  <div style="display: flex; flex-direction: column; height: {{ c.lineH }}; margin-top: 2px; padding-right: 4px; font-size: 11px; line-height: 15px">
    ${cardWhere}<div style="display: flex; gap: 6px">${cardWait}
      ${iff('c.hasAsk', `<button type="button" class="gh up" onClick="{{ c.askOpen }}" aria-haspopup="dialog" aria-label="Needs you: {{ c.ask }}" title="{{ c.ask }}" style="display: flex; align-items: center; gap: 4px; height: 17px; margin: -1px 0 -1px -4px; padding: 0 5px 0 3px; border: 0; border-radius: 4px; background: none; font-size: 11px; line-height: 15px; color: var(--warn)">${ic('bell', 12)}<span style="font-weight: 600">{{ c.askKind }}</span></button>`)}
      ${iff('c.hasJira', `<span title="{{ c.jiraTip }}" style="display: flex; align-items: center; gap: 5px; height: 15px">${sglyph('c.jg', 9)}<span style="color: {{ c.jiraC }}">{{ c.jiraName }}</span><span style="color: var(--muted)">{{ c.jiraOwner }}</span></span>`)}
      ${iff('c.hasLine', `<span style="color: {{ c.lineC }}; display: -webkit-box; -webkit-line-clamp: {{ c.clamp }}; -webkit-box-orient: vertical; overflow: hidden">{{ c.line }}</span>`, 'true')}
    </div>
    ${iff('c.hasUpd', `<div title="{{ c.updTip }}" style="display: flex; align-items: center; gap: 5px"><span style="flex: none; display: flex; color: var(--info)">${iff('c.uComment', ic('chat', 12))}${iff('c.uEdit', ic('edit', 12))}${iff('c.uMerge', ic('merge', 12))}</span><span style="min-width: 0; ${ELL}"><span style="color: var(--fg)">{{ c.updWho }}</span><span style="color: var(--sec)">{{ c.upd }}</span></span>${grow}<span style="flex: none; color: var(--muted)">{{ c.updWhen }}</span></div>`)}
  </div>
  ${iff('c.full', `
  <div style="display: flex; align-items: center; gap: 6px; height: 24px; margin-top: 6px; padding-right: 4px; font-size: 12px; color: var(--sec)">
    ${each('c.answers', 'a', btn('{{ a.label }}', 'a.pick', { up: true }), 2)}
    ${each('c.people', 'p', av('p', 18), 1)}
    ${iff('c.hasTag', `<span style="min-width: 0; font-size: 11px; color: {{ c.tagC }}; ${ELL}">{{ c.tag }}</span>`)}
    ${grow}
    ${iff('c.showWhen', `<span style="flex: none; font-size: 11px; color: var(--muted); white-space: nowrap">{{ c.when }}</span>`, 'true')}
    ${iff('c.hasSegs', `<span title="{{ c.countTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--sec); white-space: nowrap"><span aria-hidden="true" style="width: 12px; height: 12px; border-radius: 50%; background: conic-gradient(var(--ok) {{ c.p1 }}, var(--bad) {{ c.p1 }} {{ c.p2 }}, var(--track) 0); -webkit-mask: radial-gradient(circle, transparent 3px, black 3.6px); mask: radial-gradient(circle, transparent 3px, black 3.6px)"></span><span data-mo="cn:{{ c.key }}" data-mo-on="num" data-mo-v="{{ c.count }}">{{ c.count }}</span></span>`, 'true')}
  </div>`, 'true')}
</article>`;

const skeleton = `<div aria-hidden="true" style="flex: none; display: flex; flex-direction: column; gap: 10px; height: 112px; box-sizing: border-box; padding: 12px; border-radius: 8px; border: 1px dashed var(--edge)"><span class="shim" style="height: 10px; width: {{ k.w }}; border-radius: 3px"></span><span class="shim" style="height: 8px; width: 46%; border-radius: 3px"></span></div>`;

const column = `
<section aria-label="{{ col.name }}" data-mo="col:{{ col.name }}" data-mo-still data-mo-in="fade" style="flex: 1 0 0; min-width: 240px; display: flex; flex-direction: column; border-right: 1px solid var(--line)">
  <header style="flex: none; display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 8px 0 12px">
    ${sglyph('col.g')}<h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ col.name }}</h2>
    <span data-mo="coln:{{ col.name }}" data-mo-on="num" data-mo-v="{{ col.count }}" style="font-size: 12px; color: var(--muted)">{{ col.count }}</span>
    <span style="flex: 1; min-width: 0; font-size: 12px; color: var(--muted); text-align: right; ${ELL}">{{ col.note }}</span>
    ${iff('col.canAdd', ib('plus', 'New Task', 'newTask', { s: 20 }))}
    ${iff('col.canFold', ib('right', 'Collapse Done', 'toggleDone', { s: 20 }))}
  </header>
  <div data-mo-list="col:{{ col.name }}" style="flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 0 8px 8px">
    ${each('col.cards', 'c', card, 2)}
    ${each('col.ghosts', 'k', skeleton, 0)}
    ${iff('col.hasEmpty', `<p style="margin: 4px 4px 0; font-size: 12px; line-height: 17px; color: var(--muted); text-wrap: pretty">{{ col.empty }}</p>${iff('col.hasClear', `<div style="margin: 6px 4px 0">${btn('Show All Cards', 'col.clear')}</div>`)}`)}
    ${iff('col.hasAside', `<button type="button" class="gh" onClick="{{ asideMenu }}" style="align-self: flex-start; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--muted)">${ic('archive', 14)}Set aside {{ col.aside }}</button>`)}
  </div>
</section>`;

// Done stays out of the way: a narrow strip until it is opened, then a column the board scrolls sideways to.
const doneRail = `
<button type="button" class="row" data-mo="rail" data-mo-still data-mo-v="{{ done.count }}" data-mo-in="fade" onClick="{{ toggleDone }}" aria-expanded="false" aria-label="Show Done, {{ done.count }} tasks" title="Show Done" style="flex: none; width: 40px; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 9px 0 0; border: 0; background: none; color: var(--sec)">
  ${ic('left')}
  <span data-mo="railn" data-mo-on="num" data-mo-v="{{ done.count }}" style="font-size: 12px; color: var(--muted)">{{ done.count }}</span>
  ${iff('done.hasNew', `<span title="{{ done.newTip }}" style="width: 6px; height: 6px; margin: -2px 0; border-radius: 50%; background: var(--info)"></span>`)}
  <span style="writing-mode: vertical-rl; font-weight: 600; color: var(--strong); letter-spacing: .01em">Done</span>
</button>`;

export const board = `
<div id="lanes" style="flex: 1; min-height: 0; display: flex; overflow-x: auto; overflow-y: hidden">
  ${each('cols', 'col', column, 4)}
  ${iff('done.closed', doneRail, 'true')}
</div>`;
