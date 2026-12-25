// The Committer: the sorted file list beside the diff, the rules in Factory, and the Commit window of the person's own checkout.
import { ic, btn, pri, ghost, ib, grow, av, iff, each, rich, MONO, ELL } from './ui.mjs';
import { changes } from './changes.mjs';
import { partHead } from './factory.mjs';

const SMALL = 'font-size: 12px; color: var(--muted)';
const KINDS = { kOurs: 'spark', kGen: 'gear', kOther: 'swap', kYours: 'person', kSecret: 'lock', kWait: 'bell', kNext: 'hourglass' };
const kind = (v) => Object.entries(KINDS).map(([k, n]) => iff(`${v}.${k}`, ic(n, 14))).join('');
const css = `<style>
.cm-wrap{container:cmwrap/inline-size}
.cm-r:hover{background:var(--row-hover)}.cm-r:has([aria-current="true"]):hover{background:var(--sel)}
.cm-a{display:none!important}.cm-r:hover .cm-a,.cm-r:focus-within .cm-a{display:flex!important}.cm-r:hover .cm-s,.cm-r:focus-within .cm-s{display:none!important}
.cm-in{flex:1}.cm-view{container:cmview/inline-size}
@container cmview (max-width:860px){.cm-view [aria-label="Whitespace"],.cm-view [aria-label="Highlighting"]{display:none!important}}
@container cmview (max-width:540px){.cm-view [role=toolbar]>span:last-of-type{display:none!important}}
@container cmview (max-width:580px){.cm-view [role=toolbar] [aria-label="Synchronize Scrolling"],.cm-view [role=toolbar] [aria-label="Show Coverage"],.cm-view [role=toolbar] [aria-label="Revert Change"],.cm-view [role=toolbar] [aria-label="Show Diff in New Window"]{display:none!important}}
@container cmwrap (max-width:720px){.cm-in{flex-direction:column!important}.cm-list{width:auto!important;max-height:196px;border-right:0!important;border-bottom:1px solid var(--line)}}
@container cmwrap (max-width:720px){.cm-bar{flex-wrap:wrap}.cm-bar p{flex-basis:calc(100% - 30px)!important}.cm-bar .cm-acts{margin-left:22px}}
</style>`;

const act = (icon, label, h) => `<button type="button" class="ib cm-a" tabindex="-1" aria-label="{{ ${label} }}" title="{{ ${label} }}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${ic(icon, 14)}</button>`;
// One file: its icon says why it is here, its colour what happened to it, as in every file list of the IDE.
const fileRow = `<div class="cm-r" role="listitem" style="display: flex; align-items: center; height: 24px; padding: 0 4px 0 0; border-radius: 6px; background: {{ r.bg }}">
  <button type="button" data-cm-row="{{ r.id }}" aria-current="{{ r.cur }}" tabindex="{{ r.tab }}" onClick="{{ r.open }}" onKeyDown="{{ r.key }}" title="{{ r.tip }}" style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 24px; padding: 0 4px 0 8px; border: 0; border-radius: 6px; background: none; text-align: left">
    ${iff('r.notKept', `<span role="img" aria-label="{{ r.ktip }}" title="{{ r.ktip }}" style="flex: none; display: flex; color: {{ r.kc }}">${kind('r')}</span>`)}${iff('r.isKept', `<span aria-hidden="true" style="flex: none; width: 14px"></span>`, 'true')}
    <span style="min-width: 40px; flex: 0 1 auto; color: {{ r.c }}; ${ELL}">{{ r.name }}</span>${iff('r.hasWhy', `<span style="flex: 1 1 0; min-width: 32px; ${SMALL}; ${ELL}">{{ r.why }}</span>`)}
  </button>
  ${iff('r.hasStat', `<span class="cm-s" style="flex: none; padding: 0 4px; ${SMALL}; font-variant-numeric: tabular-nums">{{ r.stat }}</span>`)}${iff('r.canOut', act('minus', 'r.outLabel', 'r.out'))}${iff('r.canIn', act('plus', 'r.inLabel', 'r.in'))}
</div>`;
const files = (list, n = 3) => `<div role="list" style="display: flex; flex-direction: column">${each(list, 'r', fileRow, n)}</div>`;
const groupHead = (name, count, first) => `<div style="display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; ${first ? '' : 'margin-top: 6px; border-top: 1px solid var(--line); padding-top: 4px'}"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong); white-space: nowrap">${name}</h2>${count ? `<span style="${SMALL}">${count}</span>` : ''}</div>`;

const list = `
${iff('cm.hasSort', `${groupHead('Sorting', '{{ cm.nSort }}', true)}${files('cm.sort', 6)}`)}
${iff('cm.hasWait', `${groupHead('Waits for you', '', true)}${files('cm.wait', 1)}<div style="height: 6px; margin-bottom: 4px; border-bottom: 1px solid var(--line)"></div>`)}
${iff('cm.hasCommits', `${groupHead('Commits', '{{ cm.nCommits }}', true)}
${each('cm.commits', 'g', `<div style="display: flex; flex-direction: column; margin-top: {{ g.top }}">
  ${iff('g.isShow', `<div class="cm-r" style="display: flex; align-items: center; gap: 8px; min-height: 24px; padding: 0 4px 0 8px; border-radius: 6px"><span style="flex: none; display: flex; color: var(--muted)">${ic('commit', 14)}</span><span title="{{ g.msg }}" onDoubleClick="{{ g.edit }}" style="flex: 1; min-width: 0; font-weight: 600; color: var(--fg); ${ELL}">{{ g.msg }}</span><button type="button" class="ib cm-a" aria-label="{{ g.editLabel }}" title="Edit Message  F2" onClick="{{ g.edit }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${ic('edit', 14)}</button></div>`, 'true')}
  ${iff('g.isEdit', `<input id="cm-msg" aria-label="Commit message" value="{{ g.draft }}" onChange="{{ g.type }}" onKeyDown="{{ g.key }}" onBlur="{{ g.blur }}" spellcheck="false" style="height: 24px; box-sizing: border-box; margin: 0 4px 0 6px; padding: 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; outline-offset: -1px">`)}
  ${files('g.files', 2)}
</div>`, 2)}`, 'true')}
${iff('cm.hasNext', `<div style="margin-top: 6px">${files('cm.next', 1)}</div>`)}
${iff('cm.hasLeft', `${groupHead('Left out', '{{ cm.nLeft }}')}${files('cm.left', 4)}`)}`;

const bar = iff('cm.bar.on', `<div class="cm-bar" role="group" aria-label="{{ cm.bar.head }}" style="flex: none; display: flex; align-items: center; gap: 8px; min-height: 36px; box-sizing: border-box; padding: 5px 12px; border-bottom: 1px solid {{ cm.bar.edge }}; background: {{ cm.bar.tint }}">
  <span aria-hidden="true" style="flex: none; display: flex; color: {{ cm.bar.kc }}">${kind('cm.bar')}</span>
  <p style="flex: 1 1 0; min-width: 0; margin: 0; color: var(--sec); text-wrap: pretty"><strong style="font-weight: 600; color: var(--strong)">{{ cm.bar.head }}</strong><span style="display: inline-block; width: 8px"></span>${rich('cm.bar.parts')}</p>
  <div class="cm-acts" style="display: flex; flex-wrap: wrap; gap: 6px">${each('cm.bar.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'), 'true')}`, 3)}</div>
</div>`);

// A picture is shown as one, and a large generated file is not laid out line by line.
const picture = iff('cm.pic', `<div role="img" aria-label="refused-order.png" style="flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: var(--elev)"><div style="width: 220px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px; padding: 18px 16px; border: 1px solid var(--edge); border-radius: 12px; background: var(--island)"><span style="font-size: 15px; font-weight: 600; color: var(--strong)">Trattoria Nove</span><span style="height: 8px; width: 80%; border-radius: 4px; background: var(--track)"></span><span style="height: 8px; width: 60%; border-radius: 4px; background: var(--track)"></span><span style="padding: 8px 10px; border-radius: 6px; background: var(--bad-bg); color: var(--fg); font-size: 12px">The shop is closed. Your card was not charged.</span></div></div>`);
const large = iff('cm.big', `<div style="flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; color: var(--muted)">{{ cm.bigText }} Too large to compare.</div>`);
const viewer = (html) => `${bar}${picture}${large}${iff('cm.plain', html, 'true')}`;
const withList = (html) => `<div class="cm-wrap" style="flex: 1; min-height: 0; display: flex"><div class="cm-in" style="min-width: 0; min-height: 0; display: flex">
${iff('cm.list', `<section class="cm-list scol" aria-label="Changed files" style="flex: none; width: 300px; box-sizing: border-box; overflow-y: auto; padding: 6px 6px 10px; border-right: 1px solid var(--line)">${list}</section>`)}
<div class="cm-view" style="flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column">${viewer(html)}</div></div></div>`;

/* ---------- the rules, in Team and delegation ---------- */
const drop = (text, h, label, w) => `<button type="button" class="drop" onClick="{{ ${h} }}" aria-haspopup="menu" aria-label="{{ ${label} }}" title="{{ ${label} }}" style="flex: none; display: flex; align-items: center; justify-content: space-between; gap: 4px; width: ${w}; height: 22px; box-sizing: border-box; padding: 0 3px 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; text-align: left"><span style="min-width: 0; ${ELL}">{{ ${text} }}</span><span style="flex: none; display: flex; color: var(--muted)">${ic('down', 12)}</span></button>`;
const note = (t, mono) => `<span title="${t}" style="min-width: 0; ${mono ? MONO + '; font-size: 12px; ' : ''}color: var(--muted); ${ELL}">${t}</span>`;
const line = (k, v) => `<dt style="color: var(--muted); white-space: nowrap">${k}</dt><dd style="margin: 0; min-width: 0; min-height: 22px; display: flex; align-items: center; gap: 8px">${v}</dd>`;
const pick = (v, n, w = '170px') => `${iff('fac.show', `<span style="flex: none; white-space: nowrap">{{ fac.cmr.${v} }}</span>`, 'true')}${iff('fac.edit', drop(`fac.cmr.${v}`, `fac.cmr.pick${n}`, `fac.cmr.${v}Label`, w))}`;
const rules = iff('fac.cmr.on', `<section aria-label="Commits" id="cm-rules">
  ${partHead('What the Committer keeps to')}
  <dl style="display: grid; grid-template-columns: 90px minmax(0, 1fr); align-items: center; gap: 4px 12px; margin: 2px 0 0; padding: 0 6px">
    ${line('Never goes in', `${iff('fac.show', `<code title="{{ fac.cmr.never }}" style="min-width: 0; ${MONO}; font-size: 12px; color: var(--fg); ${ELL}">{{ fac.cmr.never }}</code>`, 'true')}${iff('fac.edit', `<input aria-label="Never goes in" value="{{ fac.cmr.never }}" onChange="{{ fac.cmr.typeNever }}" spellcheck="false" style="flex: 0 1 460px; min-width: 0; height: 22px; box-sizing: border-box; padding: 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); ${MONO}; font-size: 12px; outline-offset: -1px">`)}<span style="flex: none; color: var(--muted); white-space: nowrap">and any secret</span>`)}
    ${line('Larger than', `${pick('size', 'Size')}${note('is left out too')}`)}
    ${line('Commits', `${pick('split', 'Split')}${note('{{ fac.cmr.splitNote }}')}`)}
    ${line('Message', `${pick('style', 'Style')}${note('{{ fac.cmr.example }}', true)}`)}
    ${line('Last line', `${pick('end', 'End')}${note('{{ fac.cmr.endNote }}')}`)}
  </dl>
</section>`);

/* ---------- the Commit window of the person's own checkout ---------- */
const box = `<span aria-hidden="true" style="flex: none; display: flex; align-items: center; justify-content: center; width: 14px; height: 14px; box-sizing: border-box; border-radius: 3px; background: var(--accent); color: var(--on-accent)">${ic('check', 12)}</span>`;
const empty = `<span aria-hidden="true" style="flex: none; width: 14px; height: 14px; box-sizing: border-box; border: 1px solid var(--edge); border-radius: 3px"></span>`;
const tree = (name, count, items, mark) => `<div style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px 0 4px"><span style="display: flex; color: var(--muted)">${ic('down', 12)}</span>${mark}<span style="font-weight: 600; color: var(--strong)">${name}</span><span style="${SMALL}">${count}</span></div>
${each(items, 'r', `<div class="cm-r" title="{{ r.tip }}" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px 0 28px; border-radius: 6px; background: {{ r.bg }}">${mark}<button type="button" onClick="{{ r.open }}" aria-current="{{ r.cur }}" style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0; border: 0; border-radius: 4px; background: none; text-align: left"><span style="flex: none; display: flex; color: var(--muted)">${ic('file', 14)}</span><span style="flex: 0 1 auto; min-width: 40px; color: {{ r.c }}; ${ELL}">{{ r.name }}</span><span style="flex: 1 1 0; min-width: 0; ${SMALL}; ${ELL}">{{ r.dir }}</span></button></div>`, 6)}`;
const windowOf = iff('cw.on', `<section aria-label="Commit" onKeyDown="{{ cw.key }}" style="flex: none; width: 332px; box-sizing: border-box; display: flex; flex-direction: column; border-radius: 10px; background: var(--island); overflow: hidden">
  <header style="flex: none; display: flex; align-items: center; gap: 6px; height: 40px; box-sizing: border-box; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line)"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Commit</h2>${grow}
    ${iff('cw.notPlan', `${ib('refresh', 'Refresh', 'noop')}${ib('undo', 'Rollback\u2026', 'noop')}${ib('eye', 'View Options', 'noop')}`, 'true')}</header>
  ${iff('cw.notPlan', `<div style="flex: none; padding: 8px 8px 2px"><button type="button" id="cm-sort" class="btn" onClick="{{ cw.sort }}" aria-disabled="{{ cw.sortOff }}" title="The Committer groups the files, writes the messages and shows them to you first" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 28px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); text-align: left">${av('cw.who', 18)}${iff('cw.isOpen', `<span>Sort and Commit\u2026</span>`, 'true')}${iff('cw.isRead', `<span>Reading 8 files</span>${grow}<span role="img" aria-label="Not done yet" style="display: flex; color: var(--info)">${ic('hourglass', 14)}</span>`)}</button></div>
  <div class="scol" style="flex: 1; min-height: 0; overflow-y: auto; padding: 4px 6px">${tree('Changes', '{{ cw.nChanges }}', 'cw.changes', box)}${tree('Unversioned Files', '{{ cw.nNews }}', 'cw.news', empty)}</div>
  <div style="flex: none; display: flex; flex-direction: column; gap: 8px; padding: 8px 10px 10px; border-top: 1px solid var(--line)">
    <textarea aria-label="Commit message" placeholder="Commit Message" rows="3" style="height: 66px; box-sizing: border-box; padding: 6px 8px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; resize: none; outline-offset: -1px"></textarea>
    <div style="display: flex; gap: 6px"><button type="button" class="pri" aria-disabled="true" title="Write a message first" style="height: 24px; padding: 0 12px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent); opacity: .5">Commit</button>${btn('Commit and Push\u2026', 'noop')}</div>
  </div>`, 'true')}
  ${iff('cw.isPlan', `<div class="scol" style="flex: 1; min-height: 0; overflow-y: auto; padding: 6px 6px 10px">${list}</div>
  <footer style="flex: none; display: flex; align-items: center; gap: 6px; padding: 10px; border-top: 1px solid var(--line)"><button type="button" id="cm-go" class="pri" onClick="{{ cw.go }}" title="{{ cw.goLabel }}  \u2318\u21b5" style="flex: none; height: 24px; padding: 0 12px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent)">{{ cw.goLabel }}</button>${btn('Cancel', 'cw.cancel', { title: 'Cancel  Esc' })}${grow}<span style="min-width: 0; ${SMALL}; ${ELL}">Not pushed</span></footer>`)}
</section>`);
const ownDiff = iff('cmDiffOn', `<div class="cm-wrap" style="flex: 1; min-height: 0; display: flex"><div class="cm-view" style="flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column">${viewer(changes.replaceAll(/<span style="[^"]*">worktree<\/span>/g, ''))}</div></div>`);

// Puts these parts into the pages others own, without a change in their files.
export const cmHook = (pages) => {
  const put = (key, from, to) => { if (!pages[key].includes(from)) throw new Error('commit.mjs: the place in "' + key + '" is gone: ' + from.slice(0, 60)); pages[key] = pages[key].replace(from, () => to); };
  put('main', changes, withList(changes));
  const alone = `<div class="fcols">\n  <section>${partHead('The Lead decides alone')}`;
  put('work', alone, rules + alone);
  pages.main += css + ownDiff;
  pages.left = windowOf;
};
