// Repositories: the page that holds what the agents know, the brief on a ticket, and the marks on cards. Logic in logic/repos.js.
import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL, sglyph } from './ui.mjs';
import { pageHead, partHead, NUM } from './factory.mjs';

const S12 = 'font-size: 12px';
const SM = `${S12}; color: var(--muted)`;
const K = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
const svg = (s, body) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 16 16" style="flex: none">${body}</svg>`;
// A repository is a book with a mark in it; a folder already means a place.
export const repoIc = (s = 14) => svg(s, `<path ${K} d="M4.5 2.5H12.5V13.5H4.5A1.5 1.5 0 0 1 3 12V4A1.5 1.5 0 0 1 4.5 2.5ZM3 12A1.5 1.5 0 0 1 4.5 10.5H12.5M7 2.5V7L8.5 5.75L10 7V2.5"/>`);
const subIc = (s = 12) => svg(s, `<path ${K} d="M3.5 2.5V8A2 2 0 0 0 5.5 10H12.5M10 7.5L12.5 10L10 12.5"/>`);
// How sure a connection is, one mark everywhere: both ends read, one end read, or the person said so.
const both = svg(14, `<circle cx="4.25" cy="8" r="2.75" fill="currentColor"/><circle cx="11.75" cy="8" r="2.75" fill="currentColor"/><path ${K} stroke-width="1.5" d="M4 8H12"/>`);
const half = svg(14, `<circle cx="4.25" cy="8" r="2.75" fill="currentColor"/><circle cx="11.75" cy="8" r="2.25" ${K} stroke-dasharray="1.6 1.6"/><path ${K} d="M7 8H9"/>`);
const none = svg(14, `<circle cx="8" cy="8" r="5.75" ${K} stroke-dasharray="2 2"/><path ${K} stroke-width="1.5" d="M6.5 6.4A1.6 1.6 0 1 1 8 8.2V8.9"/><circle cx="8" cy="11" r=".9" fill="currentColor"/>`);
const sure = (v) => `<span role="img" aria-label="{{ ${v}.sureT }}" title="{{ ${v}.sureT }}" style="flex: none; display: flex; color: {{ ${v}.sureC }}">${iff(`${v}.sBoth`, both)}${iff(`${v}.sHalf`, half)}${iff(`${v}.sYou`, ic('person', 14))}${iff(`${v}.sNone`, none)}</span>`;
// What happens in a repository for one ticket.
const take = svg(14, `<path ${K} stroke-width="1.5" d="M8 2.5V9.5M5 7L8 10L11 7M2.75 10.5V13.25H13.25V10.5"/>`);
const verdict = (v) => `<span aria-hidden="true" style="flex: none; display: flex; color: {{ ${v}.vC }}">${iff(`${v}.vChange`, ic('edit', 14))}${iff(`${v}.vCheck`, ic('link', 14))}${iff(`${v}.vReuse`, take)}${iff(`${v}.vNone`, ic('minus', 14))}${iff(`${v}.vLock`, ic('lock', 14))}${iff(`${v}.vAsk`, none)}</span>`;
const lnk = (t, h, o = '') => `<button type="button" class="lnk" onClick="{{ ${h} }}" style="padding: 0; border: 0; border-radius: 4px; background: none; color: var(--link); text-align: left; ${o}">${t}</button>`;
const mono = (t, c = 'var(--fg)') => `<code style="${MONO}; ${S12}; color: ${c}">${t}</code>`;
const undo = (h, label) => ib('undo', label, h, { s: 22 });

export const reposCss = `
.rp-go{position:absolute;inset:0;border:0;background:none;border-radius:6px;cursor:pointer}
.rp-r{position:relative}.rp-r:has(>.rp-go)>:not(.rp-go){position:relative;pointer-events:none}.rp-r:has(>.rp-go)>.rp-act{pointer-events:auto}
.rp-r .rp-hov{opacity:0}.rp-r:hover .rp-hov,.rp-r:focus-within .rp-hov{opacity:1}
.rp-g{display:grid;grid-template-columns:160px minmax(0,1fr) 78px 78px 92px 76px 60px 52px;column-gap:12px;align-items:center}
.rp-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
@container (max-width:760px){.rp-g{grid-template-columns:140px minmax(0,1fr) 72px 72px 52px}.rp-g>.rp-w1{display:none}.rp-nt{white-space:normal!important;padding:4px 0}.rp-at{display:none}.rp-two.rp-code{grid-template-columns:minmax(0,1fr)}}
@container (max-width:560px){.rp-g{grid-template-columns:132px minmax(0,1fr) 52px}.rp-g>.rp-w1,.rp-g>.rp-w2{display:none}.rp-two{grid-template-columns:minmax(0,1fr)}.rp-map{grid-template-columns:minmax(0,1fr)!important}.rp-arr{display:none!important}}
`;
const style = `<style>${reposCss}</style>`;

/* ---------- the page: a list first ---------- */
const row = `<div role="listitem" class="row rp-r rp-g" title="{{ r.tip }}" style="min-height: 30px; padding: 0 6px; border-bottom: 1px solid var(--line)">
  <button type="button" class="rp-go" onClick="{{ r.open }}" aria-label="Open {{ r.name }}"></button>
  <span style="min-width: 0; display: flex; align-items: center; gap: 8px"><span style="flex: none; display: flex; color: {{ r.iconC }}">${repoIc(16)}</span><span style="min-width: 0; font-weight: 600; color: var(--strong); ${ELL}">{{ r.name }}</span></span>
  <span style="min-width: 0; display: flex; align-items: center; gap: 6px; color: {{ r.whatC }}">${iff('r.locked', `<span style="flex: none; display: flex; color: var(--warn)">${ic('lock', 14)}</span>`)}<span class="rp-nt" title="{{ r.what }}" style="min-width: 0; ${ELL}">{{ r.what }}</span></span>
  <span class="rp-w2" style="text-align: right; ${NUM}; color: var(--sec)">{{ r.out }}</span><span class="rp-w2" style="text-align: right; ${NUM}; color: var(--sec)">{{ r.inn }}</span>
  <span class="rp-w1" style="color: var(--sec); ${ELL}">{{ r.owner }}</span><span class="rp-w1" style="${S12}; color: {{ r.teamC }}; white-space: nowrap">{{ r.team }}</span>
  <span class="rp-w1" style="text-align: right; ${S12}; color: {{ r.ageC }}; white-space: nowrap">{{ r.age }}</span>
  <span class="rp-act" style="display: flex; justify-content: flex-end">${iff('r.canAccess', btn('Access\u2026', 'r.access', { h: 22, px: 6 }))}${iff('r.canMenu', `<span class="rp-hov" style="display: flex">${ib('refresh', 'Read It Again', 'r.again', { s: 24 })}${ib('more', 'More', 'r.menu', { s: 24, attrs: 'aria-haspopup="menu"' })}</span>`)}</span>
</div>`;
const listHead = `<div aria-hidden="true" class="rp-g" style="height: 24px; padding: 0 6px; ${SM}; border-bottom: 1px solid var(--line)"><span>Repository</span><span>What it is</span><span class="rp-w2" style="text-align: right">orders uses</span><span class="rp-w2" style="text-align: right">uses orders</span><span class="rp-w1">Owner</span><span class="rp-w1">Team</span><span class="rp-w1" style="text-align: right">Read</span><span></span></div>`;
const news = iff('rp.hasNews', `<section aria-label="Changed since Monday" style="padding: 2px 4px 6px 12px; border: 1px solid var(--line); border-radius: 8px">
  <div style="display: flex; align-items: center; gap: 8px; height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Changed since Monday</h2>${grow}${ib('check', 'Seen', 'rp.seen', { s: 24 })}</div>
  ${each('rp.news', 'n', `<div class="rp-r" style="display: flex; align-items: center; gap: 8px; min-height: 26px"><span style="flex: none; display: flex; color: var(--muted)">${iff('n.iNew', ic('plus', 14))}${iff('n.iEdit', ic('edit', 14))}${iff('n.iGone', ic('minus', 14))}${iff('n.iLearn', ic('bulb', 14))}${iff('n.iYou', ic('person', 14))}</span><span class="rp-nt" title="{{ n.t }}" style="flex: 1; min-width: 0; ${ELL}">${rich('n.parts')}</span>${iff('n.isYou', `<span class="rp-act" style="flex: none; display: flex; gap: 4px">${btn('Keep Mine', 'n.keep', { h: 22, px: 8 })}${ghost('Take the Code\u2019s', 'n.take', { h: 22, px: 6 })}</span>`)}<span style="flex: none; width: 34px; text-align: right; ${SM}; ${NUM}">{{ n.when }}</span><span class="rp-act" style="flex: none; width: 22px; display: flex">${iff('n.canUndo', undo('n.undo', 'Undo'))}</span></div>`, 5)}
</section>`);
const lost = iff('rp.hasLost', `<section aria-label="No owner found">
  ${partHead('No owner found', 'A ticket that touches one of these waits for you')}
  ${each('rp.lost', 'l', `<div class="row" style="display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 6px; border-top: 1px solid var(--line)"><span style="flex: none; display: flex; color: var(--warn)">${none}</span><span style="flex: none">${mono('{{ l.name }}', 'var(--strong)')}</span><span class="rp-nt" title="{{ l.why }}" style="flex: 1; min-width: 0; color: var(--sec); ${ELL}">{{ l.why }}</span>${lnk('{{ l.at }}', 'l.go', `flex: 0 1 auto; min-width: 0; ${MONO}; ${S12}; ${ELL}`)}${btn('Whose Is It?', 'l.ask', { h: 22, px: 8 })}</div>`, 2)}
</section>`, 'true');
const beyond = iff('rp.hasBeyond', `<section aria-label="Beyond" style="display: flex; align-items: center; flex-wrap: wrap; gap: 2px 14px; min-height: 28px; padding: 0 6px; ${SM}"><span>One step further, names only</span>${each('rp.beyond', 'b', `<button type="button" class="lnk" onClick="{{ b.menu }}" title="{{ b.tip }}" aria-haspopup="menu" style="display: flex; align-items: center; gap: 4px; padding: 0; border: 0; border-radius: 4px; background: none; ${S12}; color: var(--sec)">${repoIc(12)}{{ b.name }}</button>`, 3)}</section>`, 'true');
const list = iff('rp.list', `
${pageHead('Repositories', '{{ rp.fact }}', `${iff('rp.finding', `<input id="rp-q" type="search" aria-label="Find a repository, an address or an event" placeholder="POST /refunds, OrderPlaced\u2026" value="{{ rp.q }}" onChange="{{ rp.type }}" style="flex: none; width: 190px; height: 24px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; ${S12}">`)}${ib('search', 'Find', 'rp.find')}${ib('chat', 'Ask the Architect', 'rp.ask')}${ib('plus', 'Add a Repository', 'rp.add', { attrs: 'aria-haspopup="menu"' })}${ib('refresh', 'Read Again', 'rp.again')}`)}
${news}
<section role="list" aria-label="Repositories">${listHead}${each('rp.rows', 'r', row, 7)}</section>
${iff('rp.hasHits', `<section aria-label="Found">${each('rp.hits', 'h', `<button type="button" class="row" onClick="{{ h.go }}" style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 28px; padding: 0 6px; border: 0; border-bottom: 1px solid var(--line); background: none; text-align: left">${sure('h')}${mono('{{ h.name }}', 'var(--strong)')}<span style="min-width: 0; color: var(--sec); ${ELL}">{{ h.t }}</span></button>`, 2)}</section>`)}
${iff('rp.noHits', `<p style="margin: 0; padding: 4px 6px; color: var(--muted)">Nothing is called that. The Architect can look closer.</p>`)}
${lost}${beyond}`);

/* ---------- the first time, and while it reads ---------- */
const first = iff('rp.first', `
${pageHead('Repositories', 'orders is read. It works with six others.')}
<section role="list" aria-label="Repositories that orders names" style="border: 1px solid var(--line); border-radius: 8px; overflow: hidden">
  ${each('rp.found', 'f', `<label role="listitem" class="row" style="display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 0 10px; border-bottom: 1px solid var(--line); opacity: {{ f.dim }}"><input type="checkbox" checked="{{ f.on }}" onChange="{{ f.flip }}" disabled="{{ f.locked }}" style="flex: none; width: 14px; height: 14px; margin: 0; accent-color: var(--accent)"><span style="flex: none; display: flex; color: var(--sec)">${repoIc(16)}</span><span style="flex: none; width: 118px; font-weight: 600; color: var(--strong)">{{ f.name }}</span><span class="rp-nt" title="{{ f.why }}" style="flex: 1 1 200px; min-width: 0; ${ELL}">{{ f.why }}</span><span class="rp-at" title="{{ f.at }}" style="flex: 0 1 auto; min-width: 0; ${MONO}; ${S12}; color: var(--muted); ${ELL}">{{ f.at }}</span><span style="flex: none; width: 110px; text-align: right; ${SM}">{{ f.where }}</span></label>`, 6)}
  <div style="display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 10px; background: var(--elev)">${pri('{{ rp.goLabel }}', 'rp.start')}${btn('Not Now', 'rp.later')}<span style="min-width: 0; ${SM}; ${ELL}">{{ rp.estimate }}</span>${grow}${ghost('Add One by Name', 'rp.add', { icon: 'plus' })}</div>
</section>
<p style="margin: 0; padding: 0 6px; ${SM}">They are read, never changed. Your own folders stay as they are.</p>`);
const reading = iff('rp.reading', `
${pageHead('Repositories', '{{ rp.readFact }}', `${iff('rp.runs', btn('Stop', 'rp.stop', { icon: 'stop', title: 'Keep what is read, and stop' }), 'true')}${iff('rp.stopped', btn('Go On', 'rp.goOn', { icon: 'resume' }))}`)}
<div role="progressbar" aria-label="Read" aria-valuenow="{{ rp.pct }}" aria-valuemin="0" aria-valuemax="100" style="flex: none; height: 4px; margin: 0 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: {{ rp.pct }}%; height: 4px; border-radius: 2px; background: var(--info)"></span></div>
<section role="list" aria-label="Repositories being read">
  ${each('rp.steps', 's', `<div role="listitem" class="rp-r" style="display: flex; align-items: flex-start; gap: 10px; padding: 7px 6px; border-bottom: 1px solid var(--line)">
    <span style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 18px; color: {{ s.c }}">${iff('s.done', ic('check', 14))}${iff('s.now', `<span class="live" style="width: 7px; height: 7px; border-radius: 50%; background: var(--info)"></span>`)}${iff('s.wait', ic('ring', 14))}${iff('s.lock', ic('lock', 14))}</span>
    <span style="flex: none; width: 118px; font-weight: 600; color: var(--strong)">{{ s.name }}</span>
    <span style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px"><span style="color: {{ s.tc }}; text-wrap: pretty">${rich('s.parts')}</span>${iff('s.hasWho', `<span style="display: flex; align-items: center; gap: 6px; ${S12}; color: var(--sec)">${av('s.who', 16)}{{ s.doing }}</span>`)}</span>
    <span class="rp-act" style="flex: none; display: flex; margin: -2px 0">${iff('s.canFix', `<span class="rp-hov">${ib('edit', 'Not Right?', 's.fix', { s: 22, attrs: 'aria-haspopup="menu"' })}</span>`)}${iff('s.canAccess', btn('Access\u2026', 's.access', { h: 22, px: 8 }))}</span>
  </div>`, 7)}
</section>
<p style="margin: 0; padding: 0 6px; ${SM}">{{ rp.leave }}</p>`);
const alone = iff('rp.alone', `
${pageHead('Repositories', '', `${ib('plus', 'Add a Repository', 'rp.add', { attrs: 'aria-haspopup="menu"' })}${ib('refresh', 'Read Again', 'rp.again')}`)}
<div style="display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 6px"><span style="flex: none; display: flex; color: var(--info)">${repoIc(16)}</span><strong style="font-weight: 600; color: var(--strong)">orders</strong><span style="min-width: 0; color: var(--sec)">stands alone. Nothing in it leads to another repository.</span></div>`);

/* ---------- one repository ---------- */
const crumb = `<nav aria-label="Where you are" style="display: flex; align-items: center; gap: 4px; min-width: 0">${lnk('Repositories', 'rp.toList')}<span style="display: flex; color: var(--muted)">${ic('right', 12)}</span>`;
const node = (v) => `<button type="button" class="row" onClick="{{ ${v}.open }}" title="{{ ${v}.tip }}" style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 30px; box-sizing: border-box; padding: 0 10px; border: 1px {{ ${v}.rule }} var(--edge); border-radius: 8px; background: none; text-align: left"><span style="flex: none; display: flex; color: {{ ${v}.iconC }}">${repoIc(14)}</span><span style="flex: 1; min-width: 0; color: {{ ${v}.c }}; ${ELL}">{{ ${v}.name }}</span><span style="flex: none; ${SM}; ${NUM}">{{ ${v}.n }}</span></button>`;
const oneRepo = iff('rp.one', `
<header style="display: flex; align-items: center; gap: 8px; min-height: 28px">${crumb}<h1 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">{{ rp.r.name }}</h1></nav>${grow}${ib('chat', 'Ask the Architect', 'rp.ask')}${ib('refresh', 'Read Again', 'rp.r.again')}${ib('ext', 'Open in Azure DevOps', 'rp.r.web')}${ib('more', 'More', 'rp.r.menu', { attrs: 'aria-haspopup="menu"' })}${iff('rp.r.canWork', btn('Let the Team Work Here\u2026', 'rp.r.work'))}</header>
<div style="padding: 0 6px"><p style="margin: 0; color: var(--fg)">{{ rp.r.what }}</p>
<div style="display: flex; flex-wrap: wrap; gap: 2px 16px; margin-top: 4px; ${S12}; color: var(--sec)">${each('rp.r.facts', 'f', `<span style="display: flex; align-items: center; gap: 5px" title="{{ f.tip }}"><span style="color: var(--muted)">{{ f.k }}</span><span style="font-family: {{ f.ff }}">{{ f.v }}</span></span>`, 5)}</div></div>
<div class="rp-map" role="group" aria-label="What it is connected with" style="display: grid; grid-template-columns: minmax(0,1fr) 28px minmax(0,1fr) 28px minmax(0,1fr); align-items: center; padding: 6px">
  <div style="display: flex; flex-direction: column; gap: 6px"><span style="${SM}">Used by</span>${each('rp.r.left', 'n', node('n'), 2)}</div>
  <span class="rp-arr" style="display: flex; justify-content: center; padding-top: 20px; color: var(--muted)">${ic('arrowRight')}</span>
  <div style="display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; margin-top: 20px; border: 1px solid var(--accent); border-radius: 8px; background: var(--accent-soft); font-weight: 600; color: var(--strong)">${repoIc(16)}{{ rp.r.name }}</div>
  <span class="rp-arr" style="display: flex; justify-content: center; padding-top: 20px; color: var(--muted)">${ic('arrowRight')}</span>
  <div style="display: flex; flex-direction: column; gap: 6px"><span style="${SM}">Uses</span>${each('rp.r.right', 'n', node('n'), 2)}</div>
</div>
<section aria-label="Provides">
  ${partHead('Provides')}
  ${each('rp.r.gives', 'g', `<div class="row rp-r" style="display: flex; align-items: center; gap: 10px; min-height: 28px; padding: 0 6px; border-top: 1px solid var(--line)"><button type="button" class="rp-go" onClick="{{ g.open }}" aria-label="Evidence of {{ g.name }}"></button>${sure('g')}<span style="flex: none; width: 170px; ${ELL}">${mono('{{ g.name }}', 'var(--strong)')}</span><span style="flex: none; width: 60px; ${SM}">{{ g.kind }}</span><span title="{{ g.t }}" style="flex: 1; min-width: 0; color: var(--sec); ${ELL}">{{ g.t }}</span><span style="flex: none; ${S12}; color: var(--sec)">{{ g.by }}</span><span style="flex: none; display: flex; color: var(--muted)">${ic('right', 12)}</span></div>`, 4)}
</section>
<div class="fcols">
  <section aria-label="Where things are">${partHead('Where things are')}${each('rp.r.places', 'p', `<div style="display: flex; align-items: center; gap: 10px; min-height: 24px; padding: 0 6px"><span style="flex: none; width: 92px; color: var(--sec); ${ELL}">{{ p.k }}</span>${lnk('{{ p.at }}', 'p.go', `min-width: 0; ${MONO}; ${S12}; ${ELL}`)}</div>`, 4)}</section>
  <section aria-label="Good to know">${partHead('Good to know', '', ib('plus', 'Add What You Know', 'rp.r.tell', { s: 22 }))}${each('rp.r.notes', 'n', `<div class="rp-r" style="display: flex; align-items: flex-start; gap: 8px; padding: 3px 6px"><span style="flex: none; display: flex; height: 18px; align-items: center">${av('n.who', 16)}</span><span style="flex: 1; min-width: 0; text-wrap: pretty">${rich('n.parts')}</span><span class="rp-act rp-hov" style="flex: none; display: flex">${ib('close', 'Take It Out', 'n.off', { s: 20 })}</span></div>`, 2)}</section>
</div>`);

/* ---------- one connection, with both ends ---------- */
const pane = (v, title) => `<section aria-label="${title}" style="min-width: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden">
  <header style="display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 4px 0 10px; background: var(--elev); border-bottom: 1px solid var(--line)"><span style="flex: none; ${SM}">${title}</span><span style="flex: none; display: flex; color: var(--sec)">${repoIc(14)}</span><strong style="flex: none; font-weight: 600; color: var(--strong)">{{ ${v}.repo }}</strong><span title="{{ ${v}.file }}:{{ ${v}.line }}" style="flex: 1; min-width: 0; ${MONO}; ${S12}; color: var(--sec); ${ELL}">{{ ${v}.file }}:{{ ${v}.line }}</span>${ib('ext', 'Open the File', `${v}.go`, { s: 22 })}</header>
  <div class="scol" style="padding: 6px 0; overflow-x: auto; ${MONO}; ${S12}; line-height: 20px">${each(`${v}.code`, 'l', `<div style="display: flex; min-width: max-content; background: {{ l.bg }}"><span style="flex: none; width: 34px; padding-right: 10px; text-align: right; color: var(--ln)">{{ l.n }}</span><span style="white-space: pre; padding-right: 12px">${code('l.toks')}</span></div>`, 5)}</div>
</section>`;
const evidence = iff('rp.ev', `
<header style="display: flex; align-items: center; gap: 8px; min-height: 28px">${crumb}${lnk('payments', 'rp.toRepo')}<span style="display: flex; color: var(--muted)">${ic('right', 12)}</span><h1 style="margin: 0; ${MONO}; ${S12}; font-weight: 600; color: var(--strong)">POST /refunds</h1></nav>${grow}${ib('refresh', 'Read Again', 'rp.e.again')}${btn('Not Right?', 'rp.e.fix', { up: false })}</header>
<div style="display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; padding: 0 6px"><span style="display: flex; align-items: center; gap: 6px; color: var(--strong)">${sure('rp.e')}{{ rp.e.sureT }}</span><span style="${SM}">{{ rp.e.when }}</span></div>
<div class="rp-two rp-code">${pane('rp.e.a', 'Calls it')}${pane('rp.e.b', 'Answers it')}</div>
<section aria-label="How the two were matched">${partHead('How they were matched')}${each('rp.e.why', 'w', `<div style="display: flex; align-items: center; gap: 10px; min-height: 26px; padding: 0 6px; border-top: 1px solid var(--line)"><span style="flex: none; ${SM}; width: 14px; text-align: right">{{ w.n }}</span><span style="flex: none">${rich('w.parts')}</span>${grow}${lnk('{{ w.at }}', 'w.go', `min-width: 0; ${MONO}; ${S12}; ${ELL}`)}</div>`, 3)}</section>`);

export const reposPage = `${style}${first}${reading}${list}${oneRepo}${evidence}${alone}`;

/* ---------- where the team works, on the Team page ---------- */
const drop = (v, h, label, w) => `<button type="button" class="drop" onClick="{{ ${h} }}" aria-haspopup="menu" aria-label="${label}" title="${label}" style="flex: none; display: flex; align-items: center; justify-content: space-between; gap: 4px; width: ${w}; height: 22px; box-sizing: border-box; padding: 0 3px 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; text-align: left"><span style="min-width: 0; ${ELL}">{{ ${v} }}</span><span style="flex: none; display: flex; color: var(--muted)">${ic('down', 12)}</span></button>`;
const teamAt = iff('rp.teamOn', `<section aria-label="Where they work">
  ${partHead('Where they work', 'One Lead, Architect, Reviewer and Committer for all. The counts above are for this machine, over all repositories.')}
  <div role="table" aria-label="Builders and Testers of each repository">
    <div role="row" class="rp-t" style="display: grid; grid-template-columns: 140px 66px 60px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr); column-gap: 12px; align-items: center; height: 24px; padding: 0 6px; ${SM}; border-bottom: 1px solid var(--line)">${['Repository', 'Builders', 'Testers', 'Build', 'Tests', 'Now'].map((t) => `<span role="columnheader">${t}</span>`).join('')}</div>
    ${each('rp.teams', 't', `<div role="row" class="row" style="display: grid; grid-template-columns: 140px 66px 60px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr); column-gap: 12px; align-items: center; min-height: 28px; padding: 0 6px; border-bottom: 1px solid var(--line)">
      <span role="cell" style="min-width: 0; display: flex; align-items: center; gap: 8px"><span style="flex: none; display: flex; color: {{ t.iconC }}">${repoIc(16)}</span><span style="min-width: 0; font-weight: 600; color: var(--strong); ${ELL}">{{ t.name }}</span></span>
      <span role="cell" style="${NUM}">${iff('t.show', `<span title="{{ t.bTip }}">{{ t.b }}</span>`, 'true')}${iff('t.edit', drop('t.b', 't.pickB', 'Builders at most in {{ t.name }}', '50px'))}</span><span role="cell" style="${NUM}">${iff('t.show', '{{ t.t }}', 'true')}${iff('t.edit', drop('t.t', 't.pickT', 'Testers at most in {{ t.name }}', '50px'))}</span>
      <span role="cell" title="{{ t.build }}" style="min-width: 0; ${ELL}">${mono('{{ t.build }}', 'var(--sec)')}</span><span role="cell" title="{{ t.test }}" style="min-width: 0; ${ELL}">${mono('{{ t.test }}', 'var(--sec)')}</span><span role="cell" style="min-width: 0; ${ELL}">${rich('t.now')}</span>
    </div>`, 3)}
  </div>
</section>`);

/* ---------- on a ticket: the brief ---------- */
const evLines = (l) => `<ul style="margin: 0 0 6px; padding: 0 0 0 22px; list-style: none">${each(l, 'e', `<li style="display: flex; align-items: center; gap: 8px; min-height: 22px; ${S12}"><span style="flex: none; display: flex; color: var(--muted)">${iff('e.isFile', ic('file', 12))}${iff('e.isJira', ic('ticket', 12))}${iff('e.isPast', ic('clock', 12))}</span>${lnk('{{ e.at }}', 'e.go', `flex: none; max-width: 58%; ${MONO}; ${S12}; ${ELL}`)}<span title="{{ e.t }}" style="min-width: 0; color: var(--sec); ${ELL}">{{ e.t }}</span></li>`, 2)}</ul>`;
const briefRow = `<li style="border-top: 1px solid var(--line)"><div class="rp-r row" style="display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; min-height: 30px; padding: 0 4px 0 10px">
  <button type="button" class="rp-go" onClick="{{ r.flip }}" aria-expanded="{{ r.exp }}" aria-label="Why {{ r.name }}: {{ r.label }}"></button>
  ${verdict('r')}<span style="flex: none; width: 108px; ${S12}; white-space: nowrap; color: {{ r.labelC }}">{{ r.label }}</span><span title="{{ r.t }}" style="flex: 1 1 230px; min-width: 0; color: var(--fg); white-space: normal; text-wrap: pretty; padding: 4px 0"><span style="margin-right: 8px; font-weight: 600; color: var(--strong)">{{ r.name }}</span>${rich('r.parts')}</span>
  <span class="rp-act" style="flex: none; margin-left: auto; padding: 4px 0; display: flex; align-items: center; gap: 2px">${iff('r.hasActs', `${each('r.acts', 'a', btn('{{ a.label }}', 'a.go', { h: 22, px: 8 }), 2)}`)}${iff('r.canMenu', `<span class="rp-hov" style="display: flex">${ib('more', 'Change This', 'r.menu', { s: 22, attrs: 'aria-haspopup="menu"' })}</span>`)}</span><span style="flex: none; display: flex; color: var(--muted)">${iff('r.isOpen', ic('down', 12))}${iff('r.isShut', ic('right', 12), 'true')}</span>
</div>${iff('r.isOpen', evLines('r.ev'))}</li>`;
const landing = iff('bf.hasLand', `<div style="display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; min-height: 34px; padding: 3px 10px; box-sizing: border-box; border-top: 1px solid var(--line)"><span style="flex: none; width: 130px; ${SM}">How it lands</span>${drop('bf.land', 'bf.pickLand', 'How it lands', '126px')}${each('bf.steps', 's', `<span title="{{ s.tip }}" style="display: flex; align-items: center; gap: 6px">${iff('s.after', `<span style="display: flex; color: var(--muted)">${ic('arrowRight', 14)}</span>`)}<span style="padding: 1px 7px; border: 1px solid var(--edge); border-radius: 4px; ${S12}">{{ s.t }}</span></span>`, 2)}</div>`);
const asks = each('bf.asks', 'q', `<div style="display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-height: 34px; padding: 3px 10px; box-sizing: border-box; border-top: 1px solid var(--line)"><span style="flex: none; display: flex; color: {{ q.c }}">${iff('q.open', ic('bell', 14))}${iff('q.done', ic('check', 14))}</span><span style="flex: 1 1 240px; min-width: 0; text-wrap: pretty">{{ q.t }}</span><span role="radiogroup" aria-label="{{ q.t }}" style="flex: none; display: flex; gap: 2px">${each('q.opts', 'o', `<button type="button" role="radio" class="gh" aria-checked="{{ o.on }}" onClick="{{ o.pick }}" title="{{ o.tip }}" style="height: 22px; padding: 0 8px; border: 0; border-radius: 4px; box-shadow: inset 0 0 0 1px {{ o.edge }}; background: {{ o.bg }}; ${S12}; color: {{ o.c }}">{{ o.t }}</button>`, 2)}</span></div>`, 1);
const brief = iff('bf.full', `<section aria-label="Brief" style="margin-top: 12px; border: 1px solid {{ bf.edge }}; border-radius: 8px">
  <header style="display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 6px 0 10px">${av('bf.who', 18)}<h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Brief</h2><span style="min-width: 0; ${SM}; ${ELL}">{{ bf.by }}</span>${grow}${ib('plus', 'Add a Repository', 'bf.add', { attrs: 'aria-haspopup="menu"' })}${ib('chat', 'Ask the Architect', 'bf.ask')}</header>
  <ul style="margin: 0; padding: 0; list-style: none">${each('bf.rows', 'r', briefRow, 6)}</ul>
  ${asks}${landing}
  <footer style="display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 10px; border-top: 1px solid var(--line)"><button type="button" id="bf-go" class="pri" onClick="{{ bf.go }}" aria-disabled="{{ bf.off }}" title="{{ bf.goTip }}" style="flex: none; height: 24px; padding: 0 12px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent); opacity: {{ bf.op }}">{{ bf.goLabel }}</button><span style="min-width: 0; ${SM}; ${ELL}">{{ bf.goNote }}</span></footer>
</section>`);
// One repository and clear evidence: a line, not a page.
const quiet = iff('bf.quiet', `<section aria-label="Brief" style="margin-top: 10px"><div style="display: flex; align-items: center; gap: 8px; min-height: 28px">${av('bf.who', 18)}<span style="min-width: 0; ${ELL}">${rich('bf.line')}</span>${lnk('{{ bf.whyT }}', 'bf.flip', `flex: none; ${S12}`)}${iff('bf.canUndo', undo('bf.undo', '{{ bf.undoT }}'))}</div>
  ${each('bf.kept', 'l', `<div style="display: flex; align-items: center; gap: 8px; min-height: 26px"><span style="flex: none; display: flex; justify-content: center; width: 18px; color: var(--muted)">${iff('l.isNew', ic('plus', 14))}${iff('l.isLearn', ic('bulb', 14))}</span><span title="{{ l.t }}" style="min-width: 0; ${ELL}">${rich('l.parts')}</span>${undo('l.undo', 'Undo')}</div>`, 0)}
  ${iff('bf.isOpen', `<div style="margin-left: 4px">${iff('bf.lone', evLines('bf.ev'))}${iff('bf.hasRows', `<ul style="margin: 2px 0 0; padding: 0; list-style: none; border: 1px solid var(--line); border-top: 0; border-radius: 8px">${each('bf.rows', 'r', briefRow, 6)}</ul>`)}</div>`)}
</section>`);
const subs = iff('bf.hasSubs', `<section aria-label="Sub-tasks" style="margin-top: 10px">
  <div style="display: flex; align-items: center; gap: 8px; min-height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Sub-tasks</h2><span style="${SM}">{{ bf.subFact }}</span></div>
  <ol style="margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px">${each('bf.subs', 's', `<li style="border-top: {{ s.top }}"><button type="button" class="row" onClick="{{ s.open }}" style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 0 10px; border: 0; border-radius: 7px; background: none; text-align: left">${sglyph('s.g')}<span style="flex: none; ${MONO}; ${S12}; color: var(--link)">{{ s.key }}</span><span style="flex: 0 1 auto; min-width: 60px; padding: 4px 0; text-wrap: pretty">{{ s.title }}</span>${grow}<span style="flex: none; display: flex; align-items: center; gap: 4px; ${S12}; color: {{ s.stC }}">${iff('s.waits', ic('hourglass', 12))}${iff('s.hasWho', av('s.who', 16))}{{ s.st }}</span><span style="flex: none; display: flex; align-items: center; gap: 5px; width: 122px; ${S12}; color: var(--sec)">${repoIc(12)}{{ s.repo }}</span></button></li>`, 3)}</ol>
</section>`);
// A repository the team never worked in: what it will do there, once.
const field = (k, v) => `<dt style="color: var(--muted)">${k}</dt><dd style="margin: 0; min-width: 0; min-height: 24px; display: flex; align-items: center; gap: 8px">${v}</dd>`;
const inp = (label, v, h) => `<input aria-label="${label}" value="{{ ${v} }}" onChange="{{ ${h} }}" spellcheck="false" style="flex: 0 1 300px; min-width: 180px; height: 24px; box-sizing: border-box; padding: 0 7px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); ${MONO}; ${S12}; outline-offset: -1px">`;
const okNote = (v) => `<span style="flex: 1 1 120px; min-width: 0; display: flex; align-items: center; gap: 5px; ${S12}; color: var(--sec)"><span style="flex: none; display: flex; color: var(--ok)">${ic('check', 12)}</span><span style="min-width: 0; white-space: normal; text-wrap: pretty">{{ ${v} }}</span></span>`;
const fresh = iff('bf.isNew', `<section aria-label="First work in payments" style="margin-top: 10px; border: 1px solid var(--warn-edge); border-radius: 8px">
  <header style="display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 10px"><span style="flex: none; display: flex; color: var(--warn)">${ic('bell', 14)}</span><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">First work in payments</h2><span style="min-width: 0; ${SM}; ${ELL}">Asked once. After this, work there starts by itself.</span></header>
  <dl style="display: grid; grid-template-columns: 92px minmax(0, 1fr); align-items: center; gap: 4px 12px; margin: 0; padding: 6px 10px 10px; border-top: 1px solid var(--line)">
    ${field('Copy', `${inp('Where the working copy goes', 'bf.n.at', 'bf.n.typeAt')}<span style="${SM}">{{ bf.n.atNote }}</span>`)}
    ${field('Build', `${inp('Build command', 'bf.n.build', 'bf.n.typeBuild')}${okNote('bf.n.buildNote')}`)}
    ${field('Tests', `${inp('Test command', 'bf.n.test', 'bf.n.typeTest')}${okNote('bf.n.testNote')}`)}
    ${field('Team', `<span>1 Builder, 1 Tester</span><span style="${SM}">within the 3 Builders of this machine</span>`)}
    ${field('Lands', `<span style="flex: none">Pull request to ${mono('main')}</span><span style="min-width: 0; ${SM}">Noor Bakr reviews, as the repository asks</span>`)}
  </dl>
  <footer style="display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 10px; border-top: 1px solid var(--line)">${pri('Approve', 'bf.n.go')}${btn('Not in payments', 'bf.n.no')}<span style="min-width: 0; ${SM}; text-wrap: pretty">Noor Bakr owns it. They see a pull request, nothing before.</span></footer>
</section>`);
const wrong = iff('bf.isWrong', `<section aria-label="In the wrong repository" style="margin-top: 10px; border: 1px solid var(--warn-edge); border-radius: 8px">
  <header style="display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 10px"><span style="flex: none; display: flex; color: var(--warn)">${ic('bell', 14)}</span><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">This belongs in payments</h2><span style="min-width: 0; ${SM}; ${ELL}">The Builder stopped at 14:26</span></header>
  <div style="padding: 0 10px 6px; border-top: 1px solid var(--line)"><p style="margin: 8px 0 2px; text-wrap: pretty">${rich('bf.w.parts')}</p><div style="margin-left: -22px">${evLines('bf.w.ev')}</div></div>
  <div style="display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 10px; border-top: 1px solid var(--line); ${S12}; color: var(--sec)"><span style="flex: none; display: flex; color: var(--muted)">${ic('branch', 14)}</span><span style="min-width: 0; ${ELL}">Written in orders so far: 2 files, +18 \u22123. Kept until the work in payments has landed.</span>${grow}${lnk('Look', 'bf.w.look', `flex: none; ${S12}`)}</div>
  <footer style="display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 10px; border-top: 1px solid var(--line)">${pri('Move It to payments', 'bf.w.move')}${btn('It Needs Both', 'bf.w.both', { title: 'Two sub-tasks, one in each repository' })}${ghost('Stay in orders', 'bf.w.stay')}</footer>
</section>`);
export const briefBlock = `${iff('bf.any', style)}${quiet}${fresh}${wrong}${brief}${subs}`;

/* ---------- on a card, in the title bar ---------- */
export const cardWhere = iff('c.hasWhere', `<div style="flex: none; display: flex; align-items: center; gap: 5px; height: 15px; color: var(--sec)"><span style="flex: none; display: flex">${repoIc(12)}</span><span style="flex: 0 1 auto; min-width: 0; ${ELL}">{{ c.where }}</span>${iff('c.isSub', `<button type="button" class="lnk up" onClick="{{ c.openParent }}" title="{{ c.parentTip }}" style="flex: none; display: flex; align-items: center; gap: 3px; margin-left: 5px; padding: 0; border: 0; background: none; ${MONO}; font-size: 11px; color: var(--muted)">${subIc(12)}{{ c.parent }}</button>`)}</div>`);
export const cardWait = iff('c.hasWait', `<span title="{{ c.waitTip }}" style="min-width: 0; display: flex; align-items: center; gap: 4px; height: 15px; color: var(--sec)"><span style="flex: none; display: flex; color: var(--muted)">${ic('hourglass', 12)}</span><span style="min-width: 0; ${ELL}">{{ c.waitFor }}</span></span>`);
export const repoFilter = iff('rpFilter.on', `<button type="button" id="rp-filter" class="ib" onClick="{{ rpFilter.menu }}" aria-haspopup="menu" aria-label="{{ rpFilter.label }}" title="{{ rpFilter.label }}" style="flex: none; display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 28px; height: 28px; padding: 0 6px; border: 0; border-radius: 6px; background: {{ rpFilter.bg }}; color: {{ rpFilter.c }}">${repoIc(16)}${iff('rpFilter.has', '<span style="font-size: 12px">{{ rpFilter.name }}</span>')}</button>`);
export const placeHead = iff('p.hasHead', `<div role="presentation" style="display: flex; align-items: center; gap: 6px; height: 24px; margin-top: 2px; padding: 0 8px; ${SM}">${repoIc(12)}{{ p.head }}</div>`);
export const barRepo = iff('rw.hasRepo', `<span title="{{ rw.repoTip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; margin-left: -4px; color: var(--strong); white-space: nowrap"><span style="display: flex; color: var(--muted)">${ic('right', 12)}</span><span style="display: flex; color: var(--sec)">${repoIc(14)}</span>{{ rw.repo }}</span>`);

/* ---------- the Project window: home, and the repository of the place you are at ---------- */
const tree = iff('rpTree.on', `<section aria-label="Project" style="flex: none; width: 236px; box-sizing: border-box; display: flex; flex-direction: column; border-radius: 10px; background: var(--island); overflow: hidden">
  <header style="flex: none; display: flex; align-items: center; height: 40px; box-sizing: border-box; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line)"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Project</h2>${grow}${ib('more', 'Options', 'rpTree.menu', { attrs: 'aria-haspopup="menu"' })}</header>
  <div role="tree" aria-label="Files" style="flex: 1; min-height: 0; overflow-y: auto; padding: 6px">${each('rpTree.rows', 'f', `<button type="button" role="treeitem" class="row" onClick="{{ f.go }}" title="{{ f.tip }}" style="display: flex; align-items: center; gap: 6px; width: 100%; height: 24px; padding: 0 6px 0 {{ f.in }}; border: 0; border-radius: 4px; background: {{ f.bg }}; text-align: left"><span style="flex: none; display: flex; width: 12px; color: var(--muted)">${iff('f.isOpen', ic('down', 12))}${iff('f.isShut', ic('right', 12))}</span><span style="flex: none; display: flex; color: var(--sec)">${iff('f.isRepo', repoIc(14))}${iff('f.isDir', ic('folder', 14))}${iff('f.isFile', ic('file', 14))}</span><span style="flex: none; max-width: 150px; font-weight: {{ f.w }}; color: {{ f.c }}; ${ELL}">{{ f.name }}</span><span style="min-width: 0; ${SM}; ${ELL}">{{ f.note }}</span></button>`, 9)}</div>
</section>`);

/* ---------- how it works, on one sheet ---------- */
const box = 'background: var(--island); border-radius: 10px; border: 1px solid var(--line); padding: 16px; min-width: 0';
const H = (t) => `<h2 style="margin: 0; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--strong)">${t}</h2>`;
const P = (t) => `<p style="margin: 0; color: var(--sec); text-wrap: pretty">${t}</p>`;
const li = (icon, t, c = 'var(--muted)') => `<div style="display: flex; gap: 8px; padding: 3px 0"><span style="flex: none; display: flex; height: 18px; align-items: center; color: ${c}">${icon}</span><span style="text-wrap: pretty">${t}</span></div>`;
const chip = (t, o = '') => `<span style="display: inline-flex; align-items: center; gap: 6px; height: 26px; box-sizing: border-box; padding: 0 10px; border: 1px solid var(--edge); border-radius: 6px; white-space: nowrap; ${o}">${repoIc(14)}${t}</span>`;
const step = (n, who, title, text) => `<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 12px; border: 1px solid var(--edge); border-radius: 8px"><div style="display: flex; align-items: center; gap: 8px; ${SM}"><span style="font-weight: 600; color: var(--strong)">${n}</span>${who}</div><strong style="font-weight: 600; color: var(--strong)">${title}</strong>${P(text)}</div>`;
const arr = `<span style="flex: none; display: flex; align-items: center; color: var(--muted)">${ic('arrowRight')}</span>`;
const rules = `<span style="display: flex; align-items: center; gap: 5px">${ic('gear', 14)}Rules, no model</span>`;
const arch = `<span style="display: flex; align-items: center; gap: 5px">${av('rpA', 16)}Architect</span>`;
export const reposSheet = `<div style="flex: 1; min-height: 0; overflow: auto; box-sizing: border-box; padding: 22px 32px; display: flex; flex-direction: column; gap: 14px; background: var(--frame)">
  <header style="display: flex; align-items: center; gap: 12px"><h1 style="margin: 0; display: flex; align-items: center; gap: 8px; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--strong)">${repoIc(16)}One factory, several repositories</h1>${P('The agents learn which repositories yours works with. Each task then works in its own.')}</header>
  <section style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px">
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('What they know')}${P('One page, Repositories. A short record of each, and every connection with the line of code at both ends.')}<div>${li(both, 'Both ends read', 'var(--ok)')}${li(half, 'One end read', 'var(--sec)')}${li(ic('person', 14), 'You said so. It stays until you change it', 'var(--link)')}${li(none, 'No owner found. It stays in sight', 'var(--warn)')}</div></div>
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('A brief before work')}${P('Which repositories a ticket needs, and why. Each gets one word.')}<div>${li(ic('edit', 14), 'Changes here', 'var(--info)')}${li(ic('link', 14), 'Affected, check it', 'var(--st-test, var(--info))')}${li(take, 'Reuse from here', 'var(--ok)')}${li(ic('minus', 14), 'Not affected')}${li(ic('lock', 14), 'Could not be read', 'var(--warn)')}</div></div>
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('One task, one repository')}${P('A task is its repository, its worktree and its own pull request, never a branch name. A ticket that needs three gets three sub-tasks in Jira.')}<div style="display: flex; flex-direction: column; gap: 6px; margin-top: 2px"><span style="${MONO}; ${S12}; color: var(--link)">CRT-820</span>${[['CRT-831', 'shared-contracts'], ['CRT-832', 'orders'], ['CRT-833', 'kitchen-screen']].map(([k, r]) => `<span style="display: flex; align-items: center; gap: 8px; padding-left: 4px"><span style="display: flex; color: var(--muted)">${subIc(14)}</span><span style="${MONO}; ${S12}; color: var(--link)">${k}</span><span style="display: flex; align-items: center; gap: 5px; color: var(--sec)">${repoIc(12)}${r}</span></span>`).join('')}</div></div>
  </section>
  <section style="${box}; display: flex; flex-direction: column; gap: 10px">${H('How they learn it')}
    <div style="display: flex; gap: 8px">${step(1, rules, 'Read home', 'Addresses it calls, events, packages, pipelines, settings.')}${arr}${step(2, rules, 'Find who that is', 'Names are matched with the Git host. You tick the list once.')}${arr}${step(3, rules, 'Read the neighbours', 'From a copy of their own, read only. Both ends are joined.')}${arr}${step(4, arch, 'Read what is left', 'What it is for, where things are, names built in code.')}${arr}${step(5, `<span style="display: flex; align-items: center; gap: 5px">${ic('eye', 14)}Second reader</span>`, 'Check the doubtful', 'Only connections seen from one end. It is not told the first answer.')}</div>
    <div style="display: flex; align-items: center; gap: 8px; color: var(--sec)">${chip('orders', 'border-color: var(--accent); background: var(--accent-soft); font-weight: 600; color: var(--strong)')}<span>home, read in full</span>${arr}${chip('payments')}${chip('notify')}<span>neighbours, read in full</span>${arr}${chip('loyalty', 'border-style: dashed; color: var(--muted)')}<span>one step further: a name, until a ticket leads there. It stops here.</span></div>
  </section>
  <section style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px">
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('Starts by itself')}<div>${li(ic('check', 14), 'One repository, and the evidence is clear', 'var(--ok)')}${li(ic('check', 14), 'A new neighbour joins the list, read only', 'var(--ok)')}${li(ic('undo', 14), 'Each is one line with Undo')}</div></div>
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('Waits for you')}<div>${li(ic('bell', 14), 'Several repositories change', 'var(--warn)')}${li(ic('bell', 14), 'Something it needs has no owner, or could not be read', 'var(--warn)')}${li(ic('bell', 14), 'The first work in a repository', 'var(--warn)')}</div></div>
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('Stays true')}<div>${li(ic('refresh', 14), 'Changed files are read again after a fetch or a landing, and before a brief')}${li(ic('bulb', 14), 'What a Builder learns goes back')}${li(ic('person', 14), 'What you correct wins')}</div></div>
    <div style="${box}; display: flex; flex-direction: column; gap: 8px">${H('Stays yours')}<div>${li(ic('file', 14), 'Plain files beside the factory\u2019s others. Committing them is your choice')}${li(ic('window', 14), 'One window, one board, one Lead')}${li(ic('lock', 14), 'No worktree is deleted when a check of it fails')}${li(repoIc(14), 'Home alone: one line, nothing else')}</div></div>
  </section>
</div>`;

// Puts these parts into the pages others own.
export const rpHook = (pages) => {
  const put = (key, from, to) => { if (!pages[key].includes(from)) throw new Error('repos.mjs: the place in "' + key + '" is gone: ' + from.slice(0, 70)); pages[key] = pages[key].replace(from, () => to); };
  const h = '<sc-if value="{{ fac.is.health }}" hint-placeholder-val="{{ true }}">'; put('work', h, iff('fac.is.repos', reposPage) + h);
  const s = '<sc-if value="{{ s.iSources }}"'; put('work', s, iff('s.iRepos', repoIc(16)) + s);
  const t = pages.work.lastIndexOf('<section>', pages.work.indexOf('What you delegated to the Lead')); if (t < 0) throw new Error('repos.mjs: the Team page moved'); pages.work = pages.work.slice(0, t) + teamAt + pages.work.slice(t);
  pages.main = pages.main.replaceAll(/<sc-if value="\{\{ o\.hasTicket \}\}" hint-placeholder-val="\{\{ (?:true|false) \}\}">\s*<section/g, (x) => briefBlock + x);
  if (!pages.main.includes('First work in payments')) throw new Error('repos.mjs: the brief found no place');
  pages.left = (pages.left || '') + tree;
};
