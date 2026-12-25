import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL } from './ui.mjs';
import { face } from './comments.mjs';

const tgl = (icon, label, h, v) => `<button type="button" class="ib" aria-label="${label}" title="${label}" aria-pressed="{{ ${v}.on }}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: {{ ${v}.bg }}; color: {{ ${v}.fg }}">${ic(icon)}</button>`;
const sel = (v, h, label) => `<button type="button" class="btn" aria-haspopup="menu" aria-label="${label}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap">{{ ${v} }}${ic('down', 12)}</button>`;

// The IDE's diff viewer (vcs/DiffEditor), with its toolbar in its own order.
const toolbar = `
<div role="toolbar" aria-label="Diff" style="flex: none; display: flex; align-items: center; gap: 2px; min-height: 40px; padding: 0 8px; border-bottom: 1px solid var(--line)">
  ${ib('arrowUp', 'Previous Difference', 'df.prev', { title: 'Previous Difference  \u21e7F7' })}${ib('arrowDown', 'Next Difference', 'df.next', { title: 'Next Difference  F7' })}
  ${ib('arrowLeft', 'Compare Previous File', 'df.prevFile')}
  <button type="button" class="gh" aria-haspopup="menu" onClick="{{ df.filesMenu }}" title="Show the changed files" style="flex: none; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec); white-space: nowrap">{{ df.counter }}</button>
  ${ib('arrowRight', 'Compare Next File', 'df.nextFile')}
  ${ib('edit', 'Jump to Source', 'df.source', { title: 'Jump to Source  F4' })}
  ${sep}
  ${tgl('side', 'Side-by-side Viewer', 'df.setSide', 'df.side')}${tgl('unified', 'Unified Viewer', 'df.setUnified', 'df.uni')}
  ${sep}
  ${sel('df.ws', 'df.wsMenu', 'Whitespace')}<span style="width: 2px"></span>${sel('df.hl', 'df.hlMenu', 'Highlighting')}<span style="width: 2px"></span>
  ${tgl('collapse', 'Collapse Unchanged Fragments', 'df.toggleCollapse', 'df.col')}${tgl('lock', 'Synchronize Scrolling', 'noop', 'df.sync')}
  ${ib('undo', 'Revert Change', 'df.revert')}
  ${sep}
  ${tgl('shield', 'Show Coverage', 'df.toggleCov', 'df.cov')}<button type="button" class="ib" aria-label="Show Comments" title="{{ df.notesTip }}" aria-pressed="{{ df.notes.on }}" onClick="{{ df.toggleNotes }}" style="flex: none; display: flex; align-items: center; justify-content: center; gap: 3px; min-width: 24px; height: 24px; padding: 0 5px; border: 0; border-radius: 6px; background: {{ df.notes.bg }}; color: {{ df.notes.fg }}; font-size: 12px">${ic('chat')}{{ df.nThreads }}</button>
  ${grow}
  ${iff('df.hasPr', `<button type="button" class="gh" onClick="{{ df.openPr }}" title="{{ df.prTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec); white-space: nowrap"><span style="display: flex; color: var(--pr)">${ic('pr', 14)}</span><span style="${MONO}; color: var(--fg)">{{ df.pr }}</span></button>`)}
  <span style="flex: none; padding: 0 6px; font-size: 12px; color: var(--muted); white-space: nowrap">{{ df.count }}</span>
  ${ib('window', 'Show Diff in New Window', 'noop')}
  <button type="button" class="ib" aria-label="Settings" aria-haspopup="menu" title="Settings" onClick="{{ df.gear }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('gear')}</button>
</div>`;

const titleBar = (label, path, badge) => `<div style="min-width: 0; display: flex; align-items: center; gap: 8px; height: 24px; padding: 0 12px; ${MONO}; font-size: 12px"><span style="flex: none; color: var(--fg)">${label}</span><span style="min-width: 0; color: var(--muted); ${ELL}">${path}</span>${badge ? `<span style="flex: none; padding: 0 5px; border-radius: 3px; background: var(--accent-soft); color: var(--link); font-family: Inter, system-ui, sans-serif; font-size: 11px; line-height: 16px">${badge}</span>` : ''}</div>`;

const num = (v, c = 'var(--ln)') => `<span style="flex: none; width: 34px; padding-right: 8px; text-align: right; color: ${c}; user-select: none">{{ ${v} }}</span>`;
const cov = `<span aria-hidden="true" style="flex: none; width: 3px; align-self: stretch; margin-right: 5px; border-radius: 0 1px 1px 0; background: {{ r.cov }}"></span>`;

// A thread on a line: the team's own review note, or a comment from the pull request. Its state is an icon, the names are small,
// and what is said stays in plain words; what the agents told each other in detail is one click away.
const tAct = (icon, label, h) => `<button type="button" class="ib" aria-label="${label}" title="${label}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${ic(icon, 14)}</button>`;
const thread = (m) => `
<div style="${m}; display: flex; flex-direction: column; border: 1px solid {{ r.edge }}; border-radius: 8px; background: var(--elev); overflow: hidden; font-family: Inter, system-ui, sans-serif; font-size: 13px; line-height: 18px">
  <div style="display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 4px 0 10px; border-bottom: 1px solid var(--line); font-size: 12px">
    <span title="{{ r.stateTip }}" style="flex: none; display: flex; align-items: center; gap: 5px; font-weight: 600; color: {{ r.stateC }}; white-space: nowrap">${iff('r.stInfo', ic('info', 14))}${iff('r.stBlock', ic('warn', 14))}${iff('r.stWork', ic('ring', 14))}${iff('r.stDone', ic('check', 14))}{{ r.state }}</span>
    <span style="min-width: 0; display: flex; align-items: center; gap: 4px; color: var(--muted); ${ELL}">${iff('r.isPr', `<span style="display: flex; color: var(--pr)">${ic('pr', 14)}</span>`)}{{ r.src }}</span>
    ${grow}
    ${tAct('reply', '{{ r.replyLabel }}', 'r.reply')}${iff('r.canSend', tAct('people', 'Send to the Team', 'r.send'))}${iff('r.canResolve', tAct('check', 'Resolve', 'r.resolve'))}${iff('r.isPr', tAct('ext', 'Open in Azure DevOps', 'r.openSrc'))}
  </div>
  <div style="display: flex; flex-direction: column; gap: 6px; padding: 7px 10px 8px">
    ${each('r.thread', 'c', `<div style="display: flex; gap: 8px">${face('c.face', 18)}<div style="flex: 1; min-width: 0"><div style="display: flex; align-items: baseline; gap: 6px; height: 16px; line-height: 16px"><span style="font-size: 12px; font-weight: 600; color: {{ c.nameC }}">{{ c.name }}</span><span style="font-size: 11px; color: var(--muted)">{{ c.time }}</span></div><div style="color: var(--fg); text-wrap: pretty">${rich('c.parts')}</div></div></div>`, 2)}
    ${iff('r.hasDoing', `<div style="padding-left: 26px; font-size: 12px; color: var(--sec); text-wrap: pretty">{{ r.doing }}</div>`)}
    ${iff('r.hasMore', `<div style="display: flex; flex-direction: column; padding-left: 22px"><button type="button" class="gh" onClick="{{ r.toggleMore }}" aria-expanded="{{ r.moreOpen }}" style="align-self: flex-start; display: flex; align-items: center; gap: 4px; height: 20px; padding: 0 6px 0 2px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--muted)">${ic('right', 12, 'transform: rotate({{ r.moreRot }})')}{{ r.moreLabel }}</button>${iff('r.moreOn', `<div style="display: flex; flex-direction: column; gap: 2px; margin: 2px 0 0 7px; padding-left: 10px; border-left: 1px solid var(--edge); ${MONO}; font-size: 12px; line-height: 17px; color: var(--sec)">${each('r.more', 'x', `<span style="text-wrap: pretty"><span style="color: var(--muted)">{{ x.k }}</span> {{ x.t }}</span>`, 1)}</div>`)}</div>`)}
  </div>
</div>`;
const note = thread('grid-column: 3; margin: 4px 12px 6px 42px');

const sideBySide = `
<div style="display: grid; grid-template-columns: minmax(0, 1fr) 30px minmax(0, 1fr); border-bottom: 1px solid var(--line)">
  ${titleBar('main', '{{ df.path }}')}<span style="border-left: 1px solid var(--line); border-right: 1px solid var(--line)"></span>${titleBar('{{ df.right }}', '{{ df.path }}', 'worktree')}
</div>
<div style="flex: 1; min-height: 0; overflow-y: auto; ${MONO}; font-size: 13px; line-height: 22px; padding-bottom: 12px">
  ${each('df.rows', 'r', `
    ${iff('r.isFold', `<button type="button" class="row" onClick="{{ df.toggleCollapse }}" title="Expand" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 27px; padding: 0 12px 0 42px; border: 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--elev); font-family: Inter, system-ui, sans-serif; font-size: 12px; color: var(--muted); text-align: left">${ic('collapse', 14)}{{ r.fold }}</button>`)}
    ${iff('r.isLine', `<div class="codeln" style="display: grid; grid-template-columns: minmax(0, 1fr) 30px minmax(0, 1fr)">
      <div style="display: flex; min-width: 0; overflow: hidden; background: {{ r.lbg }}">${num('r.ln', '{{ r.lnC }}')}<span style="white-space: pre">${code('r.ltoks')}</span></div>
      <div aria-hidden="true" style="display: flex; align-items: center; justify-content: center; border-left: 1px solid var(--line); border-right: 1px solid var(--line); background: {{ r.band }}; color: var(--muted)">${iff('r.first', ic('right', 12))}</div>
      <div style="display: flex; min-width: 0; overflow: hidden; background: {{ r.rbg }}">${cov}${num('r.rn', '{{ r.lnC }}')}<span style="flex: 1; min-width: 0; white-space: pre; overflow: hidden">${code('r.rtoks')}</span><button type="button" class="ib ask" aria-label="Ask the team about line {{ r.rn }}" title="Ask the team about this line" onClick="{{ r.ask }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin: 1px 6px 0 0; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('chat', 14)}</button></div>
    </div>`, 'true')}
    ${iff('r.isNote', `<div style="display: grid; grid-template-columns: minmax(0, 1fr) 30px minmax(0, 1fr)"><span></span><span style="border-left: 1px solid var(--line); border-right: 1px solid var(--line)"></span>${note}</div>`)}
  `, 8)}
</div>`;

const unified = `
<div style="border-bottom: 1px solid var(--line)">${titleBar('main \u2192 {{ df.right }}', '{{ df.path }}', 'worktree')}</div>
<div style="flex: 1; min-height: 0; overflow-y: auto; ${MONO}; font-size: 13px; line-height: 22px; padding-bottom: 12px">
  ${each('df.urows', 'r', `
    ${iff('r.isFold', `<div style="display: flex; align-items: center; gap: 8px; height: 27px; padding: 0 12px 0 84px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--elev); font-family: Inter, system-ui, sans-serif; font-size: 12px; color: var(--muted)">{{ r.fold }}</div>`)}
    ${iff('r.isLine', `<div class="codeln" style="display: flex; background: {{ r.bg }}">${num('r.ln')}${num('r.rn')}<span style="flex: none; width: 16px; color: {{ r.signC }}">{{ r.sign }}</span><span style="flex: 1; white-space: pre; overflow: hidden">${code('r.toks')}</span></div>`, 'true')}
    ${iff('r.isNote', thread('margin: 4px 12px 6px 84px; max-width: 640px'))}
  `, 8)}
</div>`;

export const changes = `
<div style="flex: 1; min-height: 0; display: flex; flex-direction: column">
  ${toolbar}
  ${iff('df.isSide', sideBySide, 'true')}${iff('df.isUnified', unified)}
</div>`;
