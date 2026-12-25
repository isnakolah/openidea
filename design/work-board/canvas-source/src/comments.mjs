import { ic, btn, pri, ghost, grow, iff, each, rich, ftype, MONO, ELL } from './ui.mjs';

export const face = (v, s = 18) => `<span role="img" aria-label="{{ ${v}.name }}" title="{{ ${v}.name }}" style="flex: none; display: inline-flex; align-items: center; justify-content: center; width: ${s}px; height: ${s}px; box-sizing: border-box; border-radius: 4px; font-size: ${s > 16 ? 10 : 9}px; line-height: 1; font-weight: 600; background: {{ ${v}.bg }}; color: {{ ${v}.fg }}; border: 1px solid {{ ${v}.edge }}">${iff(`${v}.isAgent`, `<span aria-hidden="true" style="width: ${s - 5}px; height: ${s - 5}px; background: currentColor; -webkit-mask: {{ ${v}.mask }} center / contain no-repeat; mask: {{ ${v}.mask }} center / contain no-repeat"></span>`)}${iff(`${v}.isPerson`, `{{ ${v}.code }}`, 'true')}</span>`;

// The answer box under one comment: back to where it came from, or to the team.
const answerBox = (n) => `
<form onSubmit="{{ ${n}.submit }}" style="display: flex; flex-direction: column; gap: 4px; margin-top: 6px; padding: 6px; border: 1px solid var(--edge-pop); border-radius: 6px; background: var(--island)">
  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px">
    <button type="button" class="gh" aria-pressed="{{ ${n}.tsrc.on }}" onClick="{{ ${n}.toSrc }}" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border: 0; border-radius: 4px; background: {{ ${n}.tsrc.bg }}; color: {{ ${n}.tsrc.fg }}">${ic('arrowLeft', 14)}{{ ${n}.replyLabel }}</button>
    <button type="button" class="gh" aria-pressed="{{ ${n}.team.on }}" onClick="{{ ${n}.toTeam }}" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border: 0; border-radius: 4px; background: {{ ${n}.team.bg }}; color: {{ ${n}.team.fg }}">${ic('spark', 14)}Send to the Team</button>
  </div>
  <textarea aria-label="{{ ${n}.placeholder }}" rows="2" value="{{ ${n}.draft }}" onChange="{{ ${n}.type }}" placeholder="{{ ${n}.placeholder }}" style="resize: none; height: 44px; box-sizing: border-box; padding: 4px 6px; border: 0; border-radius: 4px; background: none; color: var(--fg); font: inherit; line-height: 18px; outline: none"></textarea>
  <div style="display: flex; align-items: center; gap: 6px"><span style="flex: 1; min-width: 0; padding: 0 6px; font-size: 12px; color: var(--muted); ${ELL}">{{ ${n}.goesTo }}</span>${ghost('Cancel', `${n}.cancel`)}${pri(`{{ ${n}.sendLabel }}`, `${n}.submit`)}</div>
</form>`;

// A comment someone outside the team wrote, drawn as Jira draws one: who, where it was written, what is happening with it, what you can do.
// Everything a Jira or pull request comment can hold is kept: headings, lists, tables, quotes, code and files.
const blocks = (n) => each(`${n}.blocks`, 'b', `
  ${iff('b.isH', `<h4 style="margin: 4px 0 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ b.t }}</h4>`)}
  ${iff('b.isP', `<p style="margin: 0; max-width: 72ch; line-height: 18px; color: var(--fg); text-wrap: pretty">${rich('b.parts')}</p>`)}
  ${iff('b.isList', `<ol style="margin: 0; padding: 0; list-style: none; max-width: 72ch">${each('b.items', 'i', `<li style="display: flex; gap: 6px; line-height: 20px; color: var(--fg)"><span style="flex: none; width: 14px; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums">{{ i.mark }}</span><span style="min-width: 0; text-wrap: pretty">{{ i.t }}</span></li>`, 3)}</ol>`)}
  ${iff('b.isTable', `<div class="scol" tabindex="0" role="region" aria-label="{{ b.label }}" style="max-width: 100%; overflow-x: auto; border: 1px solid var(--edge); border-radius: 6px"><table style="width: 100%; border-collapse: collapse; font-size: 12px; line-height: 16px"><thead><tr>${each('b.head', 'h', `<th scope="col" style="padding: 5px 10px; text-align: {{ h.al }}; font-weight: 600; color: var(--sec); white-space: nowrap; background: var(--island); border-bottom: 1px solid var(--edge)">{{ h.t }}</th>`, 4)}</tr></thead><tbody>${each('b.rows', 'r', `<tr>${each('r.cells', 'c', `<td style="padding: 5px 10px; text-align: {{ c.al }}; color: {{ c.c }}; white-space: nowrap; border-top: 1px solid var(--line); font-variant-numeric: tabular-nums">{{ c.t }}</td>`, 4)}</tr>`, 3)}</tbody></table></div>`)}
  ${iff('b.isQuote', `<blockquote style="margin: 0; max-width: 72ch; padding: 6px 10px; border-radius: 6px; background: var(--island); line-height: 18px; color: var(--sec); text-wrap: pretty">{{ b.t }}<span style="display: block; font-size: 12px; color: var(--muted)">{{ b.by }}</span></blockquote>`)}
  ${iff('b.isCode', `<pre class="scol" tabindex="0" style="margin: 0; max-width: 100%; overflow-x: auto; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--island); ${MONO}; font-size: 12px; line-height: 18px">${each('b.lines', 'l', `<span style="display: block; white-space: pre">${each('l.toks', 'k', `<span style="color: {{ k.c }}">{{ k.t }}</span>`, 2)}</span>`, 3)}</pre>`)}
  ${iff('b.isFiles', `<div style="display: flex; flex-wrap: wrap; gap: 6px">${each('b.files', 'f', `<button type="button" class="btn" onClick="{{ f.open }}" title="{{ f.tip }}" style="display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); font-size: 12px; color: var(--fg)"><span style="display: flex; color: var(--muted)">${ic('file', 14)}</span>{{ f.name }}<span style="color: var(--muted)">{{ f.size }}</span></button>`, 2)}</div>`)}
`, 2);
const fold = (n) => iff(`${n}.hasFold`, `<div style="display: flex; align-items: center; gap: 8px; min-height: 20px; font-size: 12px"><button type="button" class="lnk" onClick="{{ ${n}.toggleFold }}" aria-expanded="{{ ${n}.foldOpen }}" style="display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">{{ ${n}.foldLabel }}</button><span style="min-width: 0; color: var(--muted); ${ELL}">{{ ${n}.foldNote }}</span></div>`);

// One comment from outside the team, in three parts: who wrote it and where, what it says, and what is happening with it.
const act = (icon, label, h, tip) => `<button type="button" class="ib" aria-label="${label}" title="${tip || label}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${ic(icon, 14)}</button>`;
export const note = (n, attrs = '') => `
<div ${attrs} style="display: flex; flex-direction: column; border: 1px solid {{ ${n}.boxEdge }}; border-radius: 8px; background: var(--elev); overflow: hidden">
  <div style="display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 0 10px; border-bottom: 1px solid var(--line)">
    ${face(`${n}.face`)}
    <strong style="flex: none; font-weight: 600; color: var(--strong)">{{ ${n}.who }}</strong>
    <span style="flex: none; font-size: 11px; color: var(--muted)">{{ ${n}.time }}</span>
    ${iff(`${n}.hasTag`, `<span style="flex: none; display: flex; align-items: center; gap: 5px; margin-left: 2px; font-size: 12px; color: var(--sec)"><span aria-hidden="true" style="width: 6px; height: 6px; border-radius: 50%; background: {{ ${n}.tagC }}"></span>{{ ${n}.tag }}</span>`)}
    ${grow}
    <button type="button" class="lnk" onClick="{{ ${n}.openRef }}" title="{{ ${n}.refTip }}" style="min-width: 0; display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font-size: 12px; color: var(--sec); white-space: nowrap"><span style="display: flex; color: {{ ${n}.srcC }}">${iff(`${n}.isJira`, ic('ticket', 14))}${iff(`${n}.isPr`, ic('pr', 14))}${iff(`${n}.isReview`, ic('eye', 14))}</span>{{ ${n}.srcName }}<span style="${MONO}; color: var(--link)">{{ ${n}.ref }}</span></button>
    ${iff(`${n}.hasAt`, `<button type="button" class="lnk" onClick="{{ ${n}.openAt }}" title="Open the line in Changes" style="min-width: 0; display: flex; align-items: baseline; gap: 4px; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">${ftype(`${n}.atType`)}<span style="min-width: 0; ${ELL}">{{ ${n}.at }}</span></button>`)}
    ${iff(`${n}.hasThread`, `<span title="{{ ${n}.threadTip }}" style="flex: none; display: flex; align-items: center; gap: 3px; height: 16px; padding: 0 5px; border-radius: 4px; background: var(--island); font-size: 11px; color: {{ ${n}.threadC }}">{{ ${n}.thread }}</span>`)}
  </div>
  <div style="display: flex; flex-direction: column; gap: 4px; padding: 7px 12px 8px 10px">
    <div style="max-width: 72ch; line-height: 18px; color: var(--fg); text-wrap: pretty">${rich(`${n}.parts`)}</div>
    ${blocks(n)}${fold(n)}
    ${each(`${n}.replies`, 'r', `<div style="display: flex; gap: 6px; margin-top: 2px; padding-left: 10px; border-left: 1px solid var(--edge)">${face('r.face', 16)}<div style="flex: 1; min-width: 0"><span style="font-size: 12px"><strong style="font-weight: 600; color: var(--strong)">{{ r.who }}</strong> <span style="font-size: 11px; color: var(--muted)">{{ r.where }}, {{ r.time }}</span></span><div style="max-width: 72ch; line-height: 18px; color: var(--fg); text-wrap: pretty">${rich('r.parts')}</div></div></div>`, 1)}
  </div>
  <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; min-height: 28px; padding: 2px 4px 2px 10px; border-top: 1px solid var(--line); background: var(--island); font-size: 12px">
    <span style="flex: none; display: flex; align-items: center; gap: 5px; font-weight: 600; color: {{ ${n}.stateC }}; white-space: nowrap">${iff(`${n}.stNew`, ic('dot', 12))}${iff(`${n}.stYou`, ic('bell', 12))}${iff(`${n}.stWork`, ic('ring', 12))}${iff(`${n}.stDone`, ic('check', 12))}{{ ${n}.state }}</span>
    ${iff(`${n}.hasDoing`, `<span style="flex: 1 1 160px; min-width: 0; color: var(--sec); text-wrap: pretty">{{ ${n}.doing }}</span>`)}
    ${iff(`${n}.hasGo`, `<button type="button" class="lnk" onClick="{{ ${n}.go }}" style="flex: none; padding: 0; border: 0; background: none; font-size: 12px; color: var(--link)">{{ ${n}.goLabel }}</button>`)}
    ${each(`${n}.answers`, 'a', `${iff('a.first', pri('{{ a.label }}', 'a.pick'))}${iff('a.rest', btn('{{ a.label }}', 'a.pick'))}`, 2)}
    ${grow}
    <span style="flex: none; display: flex; align-items: center">${iff(`${n}.showActs`, `${act('reply', `{{ ${n}.replyLabel }}`, `${n}.reply`, `{{ ${n}.replyLabel }}, after the team has checked it`)}${iff(`${n}.canSend`, act('people', 'Send to the Team', `${n}.send`, 'Send to the Team: it does the work and drafts the reply'))}<button type="button" class="ib" aria-label="Ask the Lead About This Comment" title="Ask the Lead about this comment. Only you see the answer" onClick="{{ ${n}.askLead }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; border: 0; border-radius: 4px; background: none"><span aria-hidden="true" style="width: 13px; height: 13px; background: {{ ${n}.lead.fg }}; -webkit-mask: {{ ${n}.lead.mask }} center / contain no-repeat; mask: {{ ${n}.lead.mask }} center / contain no-repeat"></span></button>`, 'true')}${iff(`${n}.canResolve`, act('check', 'Resolve', `${n}.resolve`, 'Resolve the thread on the pull request'))}${iff(`${n}.canReopen`, act('undo', 'Reopen', `${n}.reopen`, 'Reopen the thread on the pull request'))}<button type="button" class="ib" aria-label="More for this comment" aria-haspopup="menu" title="More" onClick="{{ ${n}.more }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--sec)">${ic('more', 14)}</button></span>
  </div>
  ${iff(`${n}.hasPending`, `<div style="display: flex; flex-direction: column; gap: 4px; margin: 8px 10px 10px; padding: 8px 10px; border: 1px solid var(--warn-edge); border-radius: 6px; background: var(--island)">
    <div style="display: flex; align-items: center; gap: 6px; font-size: 12px">${face(`${n}.pend.face`, 16)}<strong style="font-weight: 600; color: var(--strong)">{{ ${n}.pend.title }}</strong><span style="color: var(--muted)">{{ ${n}.pend.sub }}</span></div>
    <div style="max-width: 72ch; line-height: 18px; color: var(--fg); text-wrap: pretty">{{ ${n}.pend.text }}</div>
    <div style="display: flex; gap: 6px; font-size: 12px; line-height: 17px; color: var(--sec)">${iff(`${n}.pend.isFine`, `<span style="flex: none; display: flex; height: 17px; align-items: center; color: var(--ok)">${ic('check', 12)}</span>`, 'true')}${iff(`${n}.pend.isWarn`, `<span style="flex: none; display: flex; height: 17px; align-items: center; color: var(--warn)">${ic('warn', 12)}</span>`)}<span style="min-width: 0; text-wrap: pretty">{{ ${n}.pend.check }}</span></div>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px">${pri(`{{ ${n}.pend.postLabel }}`, `${n}.pend.post`)}${iff(`${n}.isPr`, btn('Post and Resolve', `${n}.pend.postResolve`, { title: 'Post the reply and resolve the thread on the pull request' }))}${btn('Change', `${n}.pend.change`)}${ghost('Discard', `${n}.pend.drop`)}</div>
  </div>`)}
  ${iff(`${n}.composing`, `<div style="padding: 0 10px 10px">${answerBox(n)}</div>`)}
</div>`;

// Where the person is needed on this task, as short links at the top of the properties.
export const needsBlock = (v) => iff(`${v}.hasNeeds`, `<section aria-label="Needs you" style="display: flex; flex-direction: column; margin-bottom: 8px; border: 1px solid var(--warn-edge); border-radius: 8px; background: color-mix(in srgb, var(--warn) 6%, transparent)">
  <div style="display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; font-size: 12px; font-weight: 600; color: var(--warn)">${ic('bell', 12)}Needs you<span style="font-weight: 400; color: var(--muted)">{{ ${v}.nNeeds }}</span></div>
  ${each(`${v}.needs`, 'w', `<button type="button" class="row" onClick="{{ w.run }}" aria-haspopup="{{ w.pop }}" title="{{ w.tip }}" style="display: flex; flex-direction: column; gap: 1px; padding: 4px 10px 6px; border: 0; border-top: 1px solid var(--warn-edge); background: none; text-align: left"><span style="color: var(--fg); line-height: 17px; text-wrap: pretty">{{ w.text }}</span><span style="display: flex; align-items: center; gap: 5px; font-size: 11px; line-height: 14px; color: var(--sec)"><span aria-hidden="true" style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: {{ w.c }}"></span>{{ w.sub }}</span></button>`, 2)}
</section>`);

export const commentList = (list) => `
<ul style="margin: 0; padding: 0; list-style: none">
  ${each(list, 'n', `<li style="margin-top: 8px">${note('n')}</li>`, 2)}
</ul>`;

// Write to the ticket without leaving the page: your own words, or the Lead's draft, posted as you.
export const commentBox = (v) => `
<form onSubmit="{{ ${v}.submit }}" style="display: flex; flex-direction: column; margin-top: 8px; border: 1px solid var(--edge-pop); border-radius: 8px; background: var(--island)">
  <textarea aria-label="{{ ${v}.placeholder }}" rows="2" value="{{ ${v}.draft }}" onChange="{{ ${v}.type }}" onKeyDown="{{ ${v}.key }}" placeholder="{{ ${v}.placeholder }}" style="resize: none; height: {{ ${v}.h }}; box-sizing: border-box; padding: 8px 10px 0; border: 0; border-radius: 8px; background: none; color: var(--fg); font: inherit; line-height: 18px; outline: none"></textarea>
  <div style="display: flex; align-items: center; gap: 6px; height: 36px; padding: 0 6px 0 10px">
    <span style="flex: 1; min-width: 0; font-size: 12px; color: var(--muted); ${ELL}">{{ ${v}.hint }}</span>
    ${ghost('Lead Drafts It', `${v}.draftIt`, { icon: 'spark', title: 'The Lead writes the comment. You read it and post it' })}
    ${pri(`{{ ${v}.label }}`, `${v}.submit`, { title: 'Post  \u2318\u21b5' })}
  </div>
</form>`;
