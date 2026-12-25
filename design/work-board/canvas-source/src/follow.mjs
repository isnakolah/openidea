// Follow: the tab, the line under one's own work, and the look above that line. Logic in logic/follow.js.
import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, code, MONO, ELL, kbd } from './ui.mjs';

export const followCss = `
[data-theme="dark"]{--st-test:#3bb0ba;--st-review:#b78cf2}[data-theme="light"]{--st-test:#0b7c88;--st-review:#8250c4}
.flw{container:flw/inline-size}.flw:focus{outline:none}
.fl-row .fl-act{opacity:0}.fl-row:hover .fl-act,.fl-row:focus-within .fl-act{opacity:1}
.fl-tick:hover i{background:var(--sec)!important}
.fl-steps-btn{display:none!important}
@container flw (max-width:860px){.fl-rail{display:none!important}.fl-rail.fl-open{display:flex!important;position:absolute;top:0;right:0;bottom:0;z-index:6;box-shadow:-12px 0 28px #0000003d}.fl-steps-btn{display:flex!important}}
@container flw (max-width:620px){.fl-count{display:none!important}}
@container flw (max-width:560px){.fl-title,.fl-chipref{display:none!important}}
.fl-line{container:flline/inline-size}
@container flline (max-width:620px){.fl-wide{display:none!important}}
@keyframes flCaret{50%{opacity:0}}
.fl-caret{display:inline-block;width:2px;height:16px;margin-left:1px;vertical-align:-3px;background:var(--fg);animation:flCaret 1.1s step-end infinite}
@container thead (max-width:640px){.fl-head{display:none!important}}
@container thead (max-width:500px){.th-vs>:nth-child(n+2){display:none!important}}
@media (prefers-reduced-motion:reduce){.fl-caret{animation:none}}
`;

// A picture chosen by the logic, drawn in one colour.
const mk = (v, s = 14, c) => `<span role="img" aria-label="{{ ${v}.name }}" title="{{ ${v}.name }}" style="flex: none; width: ${s}px; height: ${s}px; background: ${c || `{{ ${v}.c }}`}; -webkit-mask: {{ ${v}.mask }} center / contain no-repeat; mask: {{ ${v}.mask }} center / contain no-repeat"></span>`;
const T12 = 'font-size: 12px';
const tog = (icon, label, h, exp, o = {}) => `<button type="button" class="ib" aria-label="${label}" title="${o.title || label}" aria-pressed="{{ ${exp} }}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec)">${ic(icon)}</button>`;

/* ---------- the stage: what the member does, one look per kind of step ---------- */
const lines = (list, fs = 13) => `<div style="padding: 6px 0; ${MONO}; font-size: ${fs}px; line-height: ${fs === 13 ? 22 : 20}px">${each(list, 'l', `<div style="display: flex; min-width: max-content; background: {{ l.bg }}"><span style="flex: none; width: 40px; padding-right: 8px; text-align: right; color: var(--ln); user-select: none">{{ l.n }}</span><span style="flex: none; width: 18px; color: {{ l.sc }}">{{ l.sg }}</span><span style="white-space: pre; padding-right: 16px">${code('l.toks')}${iff('l.caret', '<span aria-hidden="true" class="fl-caret"></span>')}</span></div>`, 8)}</div>`;
const mono = `${MONO}; font-size: 12px; line-height: 20px`;

// A page as the member saw it. It is a picture with its time: nothing in it can be pressed.
const phone = `<div role="img" aria-label="{{ fl.st.shows }}" style="width: min(100%, 520px); border: 1px solid var(--edge); border-radius: 8px; overflow: hidden; background: #ffffff; color: #1b1d20; font-size: 13px; line-height: 18px">
  <div style="display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px; background: #7a2e2e; color: #ffffff; font-weight: 600">Trattoria Nove<span style="flex: 1"></span><span style="font-weight: 400; font-size: 12px">Closes at 22:00</span></div>
  ${iff('fl.st.isOrder', `<div style="display: flex; flex-direction: column; gap: 8px; padding: 16px">
    <strong style="font-size: 15px; font-weight: 600">Your order is placed</strong><span style="color: #5a5e66">Order 4183, ready at 22:25</span>
    <div style="display: flex; justify-content: space-between; padding-top: 8px; border-top: 1px solid #e3e4e8"><span>Tagliatelle al rag\u00f9</span><span>\u20ac 14.50</span></div>
    <div style="display: flex; justify-content: space-between"><span>Insalata mista</span><span>\u20ac 6.00</span></div>
    <div style="display: flex; justify-content: space-between; padding-top: 8px; border-top: 1px solid #e3e4e8; font-weight: 600"><span>Paid</span><span>\u20ac 20.50</span></div>
  </div>`, 'true')}
  ${iff('fl.st.isMenu', `<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 16px">${[['Bruschetta', '\u20ac 7.00', '#c9683f'], ['Tagliatelle al rag\u00f9', '\u20ac 14.50', '#b98a4a'], ['Insalata mista', '\u20ac 6.00', '#7d9a55'], ['Tiramis\u00f9', '\u20ac 6.50', '#8a6a52']].map(([n, p, c]) => `<div style="display: flex; flex-direction: column; gap: 4px"><span style="height: 76px; border-radius: 6px; background: radial-gradient(circle at 50% 55%, ${c} 0 34%, #f3efe8 35% 52%, #ddd6ca 53%)"></span><span style="display: flex; justify-content: space-between"><span>${n}</span><span style="color: #5a5e66">${p}</span></span></div>`).join('')}</div>`)}
</div>`;

const stageHead = `<header style="flex: none; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 4px 0 12px; border-bottom: 1px solid var(--line); background: var(--elev)">
  ${mk('fl.st.icon', 14)}
  <span style="min-width: 0; font-family: {{ fl.st.titleF }}; font-size: {{ fl.st.titleS }}; color: var(--strong); ${ELL}">{{ fl.st.title }}</span>
  ${iff('fl.st.hasDir', `<span class="fl-title" style="min-width: 0; ${MONO}; ${T12}; color: var(--muted); ${ELL}">{{ fl.st.dir }}</span>`)}
  ${iff('fl.st.hasAdd', `<span style="flex: none; display: flex; gap: 6px; ${MONO}; ${T12}"><span style="color: var(--ok)">{{ fl.st.add }}</span><span style="color: var(--sec)">{{ fl.st.del }}</span></span>`)}
  ${grow}
  <span style="flex: 0 1 auto; min-width: 0; ${T12}; color: var(--muted); ${ELL}">{{ fl.st.hint }}</span>
  ${iff('fl.st.canTake', `<button type="button" class="ib" aria-label="{{ fl.st.takeTip }}" title="{{ fl.st.takeTip }}" onClick="{{ fl.st.take }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec)"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 8.5V4A1 1 0 0 1 7.5 4V7.5M7.5 7V3A1 1 0 0 1 9.5 3V7.5M9.5 7.5V4A1 1 0 0 1 11.5 4V9.5C11.5 12 10.2 13.5 8 13.5C6 13.5 5 12.5 4 10.75L2.9 8.8A.9 .9 0 0 1 4.4 7.8L5.5 9"/></svg></button>`)}
  ${ib('ext', '{{ fl.st.openTip }}', 'fl.st.open', { color: 'var(--sec)' })}
</header>`;

const rowIcon = (v) => `${iff(`${v}.ok`, `<span style="flex: none; display: flex; color: var(--ok)">${ic('check')}</span>`)}${iff(`${v}.bad`, `<span style="flex: none; display: flex; color: var(--bad)">${ic('close')}</span>`)}${iff(`${v}.now`, `<span style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px"><span class="live" style="width: 6px; height: 6px; border-radius: 50%; background: var(--info)"></span></span>`)}${iff(`${v}.none`, `<span style="flex: none; display: flex; color: var(--faint)">${ic('ring')}</span>`)}`;
const checkRows = each('fl.st.rows', 'r', `<div style="display: flex; align-items: flex-start; gap: 8px; min-height: 28px; box-sizing: border-box; padding: 5px 12px; border-top: 1px solid var(--line)">${rowIcon('r')}<span style="flex: 1; min-width: 0; line-height: 18px"><span style="color: {{ r.c }}; overflow-wrap: anywhere">{{ r.name }}</span>${iff('r.hasMsg', `<span style="display: block; ${T12}; color: var(--bad)">{{ r.msg }}</span>`)}</span><span style="flex: none; ${T12}; line-height: 18px; color: var(--muted)">{{ r.time }}</span></div>`, 3);

const stageBody = (small) => `<div ${small ? '' : 'onScroll="{{ fl.holdPic }}" onMouseUp="{{ fl.holdPic }}" onWheel="{{ fl.holdPic }}"'} tabindex="0" aria-label="{{ fl.st.title }}" class="scol" style="flex: 1; min-height: 0; overflow: auto">
  ${iff('fl.st.isLines', `${lines('fl.st.lines', small ? 12 : 13)}${iff('fl.st.hasNote', `<div style="display: flex; gap: 8px; margin: 2px 12px 6px 58px; padding: 8px 10px; max-width: 560px; border: 1px solid var(--edge); border-radius: 8px; background: var(--elev)">${av('fl.st.face')}<div style="min-width: 0"><div style="display: flex; gap: 6px; ${T12}; color: var(--muted)"><strong style="font-weight: 600; color: var(--strong)">{{ fl.st.face.name }}</strong><span>{{ fl.st.noteTime }}</span><span style="${MONO}">{{ fl.st.noteAt }}</span></div><div style="text-wrap: pretty">{{ fl.st.note }}</div></div></div>`)}${lines('fl.st.after', small ? 12 : 13)}`, 'true')}
  ${iff('fl.st.isRead', `<div style="display: flex; flex-direction: column">${each('fl.st.files', 'f', `<div style="display: flex; align-items: baseline; gap: 8px; min-height: 28px; box-sizing: border-box; padding: 5px 12px; border-bottom: 1px solid var(--line)"><span style="${MONO}; ${T12}; color: var(--strong)">{{ f.name }}</span><span style="min-width: 0; ${MONO}; ${T12}; color: var(--muted); ${ELL}">{{ f.dir }}</span>${grow}<span style="flex: none; ${T12}; color: var(--muted)">{{ f.what }}</span></div>`, 4)}</div>`)}
  ${iff('fl.st.isRun', `<div style="padding: 8px 12px; ${mono}">
    ${iff('fl.st.hasMore', `<button type="button" class="lnk" onClick="{{ fl.st.open }}" title="Open the Console" style="padding: 0; border: 0; background: none; font: inherit; color: var(--link)">{{ fl.st.more }}</button>`)}
    ${each('fl.st.out', 'o', `<div style="display: flex; align-items: center; gap: 8px; color: {{ o.c }}; white-space: pre-wrap; overflow-wrap: anywhere">{{ o.t }}${iff('o.hid', `<span role="img" aria-label="Hidden: it looks like a key" title="Hidden: it looks like a key" style="display: flex; color: var(--muted)">${ic('lock', 14)}</span>`)}</div>`, 4)}
    ${iff('fl.st.going', `<span aria-hidden="true" class="fl-caret" style="margin: 0"></span>`)}
  </div>`)}
  ${iff('fl.st.isTests', `<div style="padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px">
    <div style="display: flex; align-items: baseline; gap: 12px"><span style="font-size: 15px; font-weight: 600; color: var(--strong)">{{ fl.st.ran }} {{ fl.st.what }}</span><span style="color: var(--ok)">{{ fl.st.okN }} pass</span>${iff('fl.st.hasBad', `<span style="color: var(--bad)">{{ fl.st.badN }} fail</span>`)}${grow}${iff('fl.st.hasCov', `<span style="${T12}; color: var(--sec); text-align: right">{{ fl.st.cov }}</span>`)}</div>
    <div aria-hidden="true" style="display: flex; height: 4px; border-radius: 2px; overflow: hidden; background: var(--track)"><span style="width: {{ fl.st.wBad }}; background: var(--bad)"></span><span style="width: {{ fl.st.wOk }}; background: var(--ok)"></span></div>
  </div>${checkRows}`)}
  ${iff('fl.st.isPlan', `<div style="margin-top: -1px">${checkRows}</div>`)}
  ${iff('fl.st.isBuild', `<div style="padding: 12px; display: flex; flex-direction: column; gap: 8px">
    ${iff('fl.st.building', `<div aria-hidden="true" style="height: 4px; border-radius: 2px; overflow: hidden; background: var(--track)"><span style="display: block; height: 4px; width: {{ fl.st.pct }}; background: var(--info)"></span></div>`)}
    ${iff('fl.st.built', `<span style="display: flex; align-items: center; gap: 6px; color: var(--ok)">${ic('check')}Built, no warnings</span>`)}
    <div style="${mono}">${each('fl.st.out', 'o', `<div style="color: {{ o.c }}; white-space: pre-wrap">{{ o.t }}</div>`, 3)}</div>
    ${each('fl.st.errs', 'e', `<div style="display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap"><span style="align-self: center; display: flex; color: var(--bad)">${ic('close')}</span><span style="color: var(--strong)">{{ e.text }}</span><span style="${MONO}; ${T12}; color: var(--link)">{{ e.at }}</span></div>`, 2)}
  </div>`)}
  ${iff('fl.st.isWeb', `<div style="display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px 12px">${phone}${iff('fl.st.wrong', `<span style="display: flex; align-items: center; gap: 6px; ${T12}; color: var(--bad)">${ic('close', 14)}The criterion asks for \u201cShop is closed\u201d</span>`)}</div>`)}
  ${iff('fl.st.isSort', `<div style="display: flex; flex-direction: column">
    ${each('fl.st.commits', 'c', `<div style="padding: 8px 12px; border-bottom: 1px solid var(--line)"><div style="display: flex; align-items: center; gap: 8px"><span style="display: flex; color: var(--muted)">${ic('commit')}</span><strong style="font-weight: 600; color: var(--strong)">{{ c.msg }}</strong></div>${each('c.files', 'f', `<div style="display: flex; align-items: baseline; gap: 8px; height: 22px; padding-left: 24px; ${MONO}; ${T12}; line-height: 22px"><span>{{ f.name }}</span><span style="color: var(--ok)">{{ f.a }}</span><span style="color: var(--sec)">{{ f.d }}</span></div>`, 2)}</div>`, 2)}
    <div style="padding: 10px 12px 4px; font-weight: 600; color: var(--strong)">What stays out</div>
    ${each('fl.st.left', 'x', `<div style="display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 12px">${mk('x.icon', 16)}<span style="${MONO}; ${T12}">{{ x.name }}</span><span style="min-width: 0; ${T12}; color: var(--sec); ${ELL}">{{ x.why }}</span></div>`, 3)}
  </div>`)}
</div>`;

/* ---------- the tab ---------- */
const chips = `<div role="toolbar" aria-label="Who to follow" style="flex: none; display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line); overflow: hidden">
  <button type="button" class="tabq" onClick="{{ fl.all.go }}" aria-current="{{ fl.all.on }}" title="Everyone  0" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: {{ fl.all.bg }}; box-shadow: inset 0 0 0 1px {{ fl.all.edge }}; color: {{ fl.all.fg }}">${ic('people')}Everyone</button>
  ${each('fl.chips', 'c', `<button type="button" class="tabq" onClick="{{ c.go }}" aria-current="{{ c.on }}" title="{{ c.tip }}" aria-label="{{ c.tip }}" style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 7px 0 5px; border: 0; border-radius: 6px; background: {{ c.bg }}; box-shadow: inset 0 0 0 1px {{ c.edge }}; color: {{ c.fg }}">${av('c.who')}<span class="fl-chipref" style="font-family: {{ c.f }}; font-size: {{ c.sz }}">{{ c.ref }}</span>${iff('c.flag', mk('c.icon', 12))}</button>`, 7)}
  ${grow}
  ${iff('fl.sumOn', `<span class="fl-title" style="flex: none; padding: 0 4px; ${T12}; color: var(--muted)">{{ fl.sum }}</span>`)}
  <button type="button" class="ib" aria-label="Back to My Work" title="Back to My Work, and keep following  \u2303\u2325F" onClick="{{ fl.leave }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec)"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 2.5H13.5V13.5H2.5V2.5ZM2.5 10.5H13.5M8 4.5V8.25M6.25 6.75L8 8.5L9.75 6.75"/></svg></button>
</div>`;

const team = `<div class="scol" style="flex: 1; min-height: 0; overflow-y: auto; padding: 0 0 12px">
  ${each('fl.groups', 'g', `<section aria-label="{{ g.name }}"><h2 style="display: flex; gap: 6px; margin: 0; padding: 12px 16px 6px; font-size: 13px; font-weight: 600; color: var(--strong)">{{ g.name }}<span style="font-weight: 400; color: var(--muted)">{{ g.n }}</span></h2>
    ${each('g.rows', 'r', `<div class="row fl-row" style="position: relative; display: flex; align-items: center; gap: 10px; min-height: 48px; box-sizing: border-box; padding: 6px 12px 6px 16px; border-top: 1px solid var(--line)">
      ${av('r.who', 22)}
      <div style="flex: 1; min-width: 0">
        <button type="button" class="open" data-fl-row onClick="{{ r.open }}" title="{{ r.tip }}" style="display: flex; align-items: center; gap: 6px; max-width: 100%; height: 18px; padding: 0; border: 0; background: none; text-align: left"><span style="min-width: 0; color: {{ r.doC }}; ${ELL}">{{ r.doing }}</span></button>
        <div style="display: flex; align-items: center; gap: 6px; height: 16px; ${T12}; line-height: 16px; color: var(--muted)"><span style="flex: none">{{ r.who.name }}</span>${iff('r.hasRef', `<span style="flex: none; ${MONO}; color: var(--sec)">{{ r.ref }}</span>`)}<span style="min-width: 0; ${ELL}">{{ r.name }}</span></div>
      </div>
      ${iff('r.isAsk', `<span class="up" style="flex: none; display: flex; gap: 6px">${each('r.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'))}`, 2)}</span>`)}
      ${iff('r.hasEv', `<span style="flex: none; display: flex; align-items: center; gap: 6px; ${MONO}; ${T12}; color: var(--sec)">${mk('r.icon', 14)}{{ r.evid }}</span>`)}
      <span style="flex: none; width: 52px; text-align: right; ${T12}; color: var(--muted)">{{ r.mins }}</span>
      <span style="flex: none; display: flex; width: 16px; justify-content: center">${iff('r.mkOn', mk('r.mk', 14))}</span>
      <span aria-hidden="true" style="flex: none; width: 10px; ${T12}; text-align: center; color: var(--muted)">{{ r.key }}</span>
    </div>`, 5)}
  </section>`, 3)}
</div>`;

const noteBar = `${iff('fl.note.on', `<div role="status" data-mo="flnote" data-mo-in="fade" style="flex: none; display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px 0 12px; border-bottom: 1px solid {{ fl.note.edge }}; background: {{ fl.note.bg }}">${mk('fl.note.icon', 16)}<span style="flex: 1; min-width: 0; padding: 6px 0; line-height: 18px"><strong style="font-weight: 600; color: var(--strong)">{{ fl.note.title }}</strong> {{ fl.note.text }}</span>${each('fl.note.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'))}`, 2)}</div>`)}
${iff('fl.q.on', `<section aria-label="Question" style="flex: none; display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--warn-edge); background: var(--warn-bg)"><span style="flex: none; align-self: flex-start; display: flex; padding-top: 1px; color: var(--warn)">${ic('bell')}</span><div style="flex: 1; min-width: 0"><div style="font-weight: 600; color: var(--strong)">{{ fl.q.q }}</div><div style="${T12}; color: var(--sec); text-wrap: pretty">{{ fl.q.why }}</div></div><span style="flex: none; display: flex; gap: 6px">${each('fl.q.acts', 'a', `${iff('a.first', pri('{{ a.label }}', 'a.run'))}${iff('a.rest', btn('{{ a.label }}', 'a.run'))}`, 2)}</span></section>`)}
${iff('fl.away.on', `<section aria-label="{{ fl.away.title }}" style="flex: none; border-bottom: 1px solid var(--line); background: var(--elev)"><div style="display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 8px 0 12px"><strong style="font-weight: 600; color: var(--strong)">{{ fl.away.title }}</strong>${grow}${btn('Catch Up', 'fl.away.go', { title: 'Go to now  End' })}${ib('close', 'Close', 'fl.away.close')}</div><div style="padding: 0 4px 6px">${each('fl.away.rows', 'r', `<button type="button" class="row" onClick="{{ r.go }}" title="Show this step" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: var(--fg); text-align: left">${av('r.who')}<span style="flex: 1; min-width: 0; ${ELL}">{{ r.t }}</span><span style="flex: none; ${T12}; color: var(--muted)">{{ r.at }}</span></button>`, 4)}</div></section>`)}`;

const head = `<header style="flex: none; display: flex; align-items: flex-start; gap: 10px; padding: 8px 8px 8px 12px; border-bottom: 1px solid var(--line)">
  ${av('fl.now.who', 22)}
  <div style="flex: 1; min-width: 0">
    <div style="display: flex; align-items: center; gap: 6px; height: 22px">
      <strong data-mo="flwho" data-mo-on="swap" data-mo-v="{{ fl.now.name }}" style="flex: none; font-weight: 600; color: var(--strong)">{{ fl.now.name }}</strong>
      ${iff('fl.now.mkOn', mk('fl.now.mk', 14))}
      ${iff('fl.now.hasRef', `<button type="button" class="lnk" onClick="{{ fl.now.openTask }}" title="{{ fl.now.tip }}" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; ${T12}; color: var(--link)">{{ fl.now.ref }}</button>`)}
      <span class="fl-title" style="min-width: 0; color: var(--sec); ${ELL}">{{ fl.now.title }}</span>
      ${grow}
      <span style="flex: none; display: flex; align-items: center; gap: 10px; margin-right: 4px; ${T12}; color: var(--sec)">${each('fl.facts', 'f', `<span title="{{ f.tip }}" style="display: flex; align-items: center; gap: 4px"><span aria-hidden="true" style="width: 12px; height: 12px; background: var(--muted); -webkit-mask: {{ f.icon }} center / contain no-repeat; mask: {{ f.icon }} center / contain no-repeat"></span>{{ f.t }}</span>`, 4)}</span>
      ${sep}
      ${tog('chat', '{{ fl.sayTo }}', 'fl.say', 'fl.saySt', { title: '{{ fl.sayTo }}  M' })}
      ${iff('fl.canHold', `<button type="button" class="ib" aria-label="{{ fl.holdTip }}" title="{{ fl.holdTip }}" aria-pressed="{{ fl.holdOn }}" onClick="{{ fl.hold }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec)">${iff('fl.held', ic('resume'))}${iff('fl.notHeld', ic('pause'), 'true')}</button>`, 'true')}
      ${iff('fl.canDiff', ib('diff', 'Show Changes So Far', 'fl.diff', { color: 'var(--sec)', title: 'Show Changes So Far  \u2318D' }), 'true')}
      ${ib('more', 'More', 'fl.more', { color: 'var(--sec)', attrs: 'aria-haspopup="menu"' })}
    </div>
    <div style="line-height: 18px; color: var(--fg); text-wrap: pretty; padding-right: 8px">{{ fl.now.say }}${iff('fl.now.hasNext', `<span style="color: var(--muted)"> Next: {{ fl.now.next }}.</span>`)}</div>
  </div>
</header>`;

const rail = `<aside class="fl-rail {{ fl.listCls }}" aria-label="Steps" style="flex: none; width: 264px; box-sizing: border-box; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--line); background: var(--island)">
  <div class="scol" style="flex: 1; min-height: 0; overflow-y: auto; padding: 4px 4px 8px; display: flex; flex-direction: column">
  ${each('fl.rail', 'r', `
    ${iff('r.isHead', `<div style="display: flex; align-items: center; gap: 6px; height: 28px; margin-top: 2px; padding: 0 8px 0 6px">${av('r.who', 16)}<span style="flex: 1; ${T12}; font-weight: 600; color: var(--strong)">{{ r.name }}</span></div>`)}
    ${iff('r.isStep', `<button type="button" class="row" data-fl-step data-mo-in="row" onClick="{{ r.go }}" aria-current="{{ r.cur }}" title="{{ r.t }}" style="display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: {{ r.bg }}; color: {{ r.tc }}; text-align: left">${mk('r.icon', 14)}<span style="flex: 1; min-width: 0; ${ELL}">{{ r.t }}</span>${iff('r.isNew', `<span role="img" aria-label="New" title="New since you looked" style="flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--link)"></span>`)}<span style="flex: none; font-size: 11px; color: var(--muted)">{{ r.at }}</span></button>`, 'true')}
    ${iff('r.isDec', `<div style="display: flex; align-items: center; gap: 8px; height: 24px; padding: 0 4px 0 30px; ${T12}; color: var(--sec)"><span title="{{ r.t }}" style="flex: 1; min-width: 0; ${ELL}">{{ r.t }}</span>${ib('undo', 'Undo This Decision', 'r.undo', { s: 20 })}</div>`)}
    ${iff('r.isSaid', `<div data-mo="flsaid" data-mo-in="row" style="display: flex; align-items: flex-start; gap: 8px; padding: 4px 8px; ${T12}; line-height: 16px">${mk('r.icon', 14)}<span style="flex: 1; min-width: 0"><span style="color: var(--fg); overflow-wrap: anywhere">{{ r.t }}</span><span style="display: block; color: var(--muted)">{{ r.at }}</span></span></div>`)}`, 9)}
  </div>
</aside>`;

const sayBox = iff('fl.sayOpen', `<form onSubmit="{{ fl.send }}" data-mo="flsay" data-mo-in="fold" style="flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 12px; border-top: 1px solid var(--line); background: var(--elev)">${av('fl.now.who')}<input id="fl-say" type="text" value="{{ fl.draft }}" onChange="{{ fl.type }}" aria-label="{{ fl.sayTo }}" placeholder="{{ fl.sayTo }}" autocomplete="off" style="flex: 1; min-width: 0; height: 28px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--edge); border-radius: 6px; background: var(--field); color: var(--fg)"><span class="fl-count" style="flex: none; ${T12}; color: var(--muted)">{{ fl.sayHint }}</span><button type="submit" aria-label="Send" title="Send  \u21b5" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: {{ fl.sendOn }}; color: {{ fl.sendFg }}">${ic('arrowUp')}</button></form>`);

const step = (icon, label, h, o) => `<button type="button" class="ib" aria-label="${label}" title="${label}  ${icon === 'left' ? '\u2190' : '\u2192'}" onClick="{{ ${h} }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec); opacity: {{ ${o} }}">${ic(icon)}</button>`;
const foot = `<footer style="flex: none; display: flex; align-items: center; gap: 4px; height: 36px; padding: 0 8px; border-top: 1px solid var(--line); ${T12}; color: var(--sec)">
  ${step('left', 'Previous Step', 'fl.prev', 'fl.prevO')}${step('right', 'Next Step', 'fl.next', 'fl.nextO')}
  <div role="group" aria-label="Steps" style="flex: 0 1 auto; min-width: 0; display: flex; align-items: center; height: 24px; overflow: hidden">${each('fl.ticks', 't', `<button type="button" class="fl-tick" tabindex="-1" onClick="{{ t.go }}" title="{{ t.tip }}" aria-label="{{ t.tip }}" aria-current="{{ t.cur }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 12px; height: 24px; margin-left: {{ t.gap }}; padding: 0; border: 0; background: none"><i aria-hidden="true" style="width: 10px; height: {{ t.h }}; border-radius: 2px; background: {{ t.c }}"></i></button>`, 7)}</div>
  <span class="fl-count" style="flex: none; margin-left: 8px; color: var(--muted); white-space: nowrap">{{ fl.count }}</span>
  ${grow}
  <button type="button" class="ib fl-steps-btn" aria-label="Steps" title="Steps" aria-expanded="{{ fl.listEx }}" onClick="{{ fl.list }}" style="flex: none; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec)">${ic('layers')}</button>
  ${iff('fl.live', `<span style="flex: none; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; color: var(--sec); white-space: nowrap">${iff('fl.isLive', `<span class="live" style="width: 6px; height: 6px; border-radius: 50%; background: var(--ok)"></span>`, 'true')}{{ fl.liveT }}</span>`, 'true')}
  ${iff('fl.behind', `<span data-mo="flnew" data-mo-on="num" data-mo-v="{{ fl.freshN }}" style="flex: none; padding: 0 6px; color: var(--link); white-space: nowrap">{{ fl.fresh }}</span>${pri('Catch Up', 'fl.catchUp', { title: 'Go to now and stay with it  End' })}`)}
</footer>`;

const one = `${head}${noteBar}<div style="position: relative; flex: 1; min-height: 0; display: flex"><section aria-label="What happens" style="flex: 1; min-width: 0; display: flex; flex-direction: column">${stageHead}${stageBody(false)}</section>${rail}</div>${sayBox}${foot}`;

const none = `<div style="flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 24px"><div style="max-width: 380px; display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center"><span style="display: flex; margin-bottom: 4px; color: var(--muted)">${ic('follow', 24)}</span><h2 style="margin: 0; font-size: 15px; font-weight: 600; color: var(--strong)">{{ fl.none.title }}</h2><p style="margin: 0; color: var(--sec); text-wrap: pretty">{{ fl.none.text }}</p><div style="display: flex; gap: 6px; margin-top: 8px">${pri('{{ fl.none.act }}', 'fl.none.run')}${btn('Look Back at CRT-733', 'fl.none.back')}</div></div></div>`;

const page = iff('isFollow', `<section id="fl-page" tabindex="-1" class="flw" aria-label="Follow" style="flex: 1; min-height: 0; display: flex; flex-direction: column">${iff('fl.chipsOn', chips)}${iff('fl.isAll', team)}${iff('fl.isOne', one)}${iff('fl.isNone', none)}</section>`);

/* ---------- beside my own work ---------- */
const line = iff('fl.line', `<div class="fl-line" style="flex: none; display: flex; flex-direction: column; border-top: 1px solid var(--line)">
  ${iff('fl.peek', `<section aria-label="A look at what happens" data-mo="flpeek" data-mo-in="fold" style="flex: none; height: 248px; display: flex; flex-direction: column; border-bottom: 1px solid var(--line)">${stageHead}${stageBody(true)}</section>`)}
  <div role="status" aria-label="Following" style="display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 4px 0 12px; background: var(--elev)">
    <span class="{{ fl.liveCls }}" style="flex: none; display: flex; color: var(--ok)">${ic('follow')}</span>
    <button type="button" class="gh" onClick="{{ fl.open }}" title="Open Follow  \u2303\u2325F" style="flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: none; color: var(--fg)">${av('fl.now.who')}<span style="flex: none; ${MONO}; ${T12}; color: var(--sec)">{{ fl.now.ref }}</span><span data-mo="fldo" data-mo-on="swap" data-mo-v="{{ fl.now.doing }}" style="min-width: 0; ${ELL}">{{ fl.now.doing }}</span></button>
    ${iff('fl.hasLineEv', `<span style="flex: none; ${MONO}; ${T12}; color: var(--sec)">{{ fl.lineEv }}</span>`)}
    <span class="fl-wide" style="flex: none; ${T12}; color: var(--muted)">{{ fl.lineMins }}</span>
    ${grow}
    ${iff('fl.hasLineNew', `<button type="button" class="lnk" onClick="{{ fl.open }}" title="Steps since you looked. Open where you left off" style="flex: none; padding: 0 4px; border: 0; background: none; ${T12}; color: var(--link)">{{ fl.lineNew }}</button>`)}
    <button type="button" class="ib" aria-label="{{ fl.peekTip }}" title="{{ fl.peekTip }}" aria-expanded="{{ fl.peekEx }}" onClick="{{ fl.togglePeek }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--sec)">${iff('fl.peek', ic('down'))}${iff('fl.noPeek', ic('up'), 'true')}</button>
    ${ib('close', 'Stop Following', 'fl.stop', { color: 'var(--sec)' })}
  </div>
</div>`);

/* ---------- how it works, on one sheet ---------- */
const H = (t) => `<h2 style="margin: 0; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--strong)">${t}</h2>`;
const P = (t) => `<p style="margin: 0; color: var(--sec); text-wrap: pretty">${t}</p>`;
const box = 'background: var(--island); border-radius: 10px; border: 1px solid var(--line)';
const bar = (w, c = 'var(--track)', h = 6) => `<span style="flex: none; display: block; width: ${w}; height: ${h}px; border-radius: 3px; background: ${c}"></span>`;
const win = (inner) => `<div aria-hidden="true" style="height: 246px; box-sizing: border-box; display: flex; flex-direction: column; border: 1px solid var(--edge); border-radius: 8px; overflow: hidden; background: var(--island)">${inner}</div>`;
const tabs = (on) => `<div style="flex: none; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border-bottom: 1px solid var(--line); ${T12}; color: var(--muted)">${['Work', 'Follow', 'Shop.cs'].map((t) => `<span style="display: flex; align-items: center; gap: 4px; height: 20px; padding: 0 6px; border-radius: 4px; ${t === on ? 'background: var(--tab); box-shadow: inset 0 0 0 1px var(--tab-edge); color: var(--strong)' : ''}">${t === 'Follow' ? ic('follow', 12) : ''}${t}</span>`).join('')}</div>`;
const mine = `<div style="flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 8px; padding: 12px">${bar('48%')}${bar('70%')}${bar('62%')}${bar('34%')}${bar('56%')}</div>`;
const theirs = `<div style="flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 8px; padding: 12px">${bar('60%')}${bar('78%', 'var(--d-ins)')}${bar('52%', 'var(--d-ins)')}${bar('66%')}${bar('40%')}</div>`;
const ln = `<div style="flex: none; display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; border-top: 1px solid var(--line); background: var(--elev); ${T12}; color: var(--fg)"><span style="display: flex; color: var(--ok)">${ic('follow', 14)}</span>Edits OrderService.cs<span style="flex: 1"></span><span style="color: var(--link)">3 new</span></div>`;
const pic = (title, text, art) => `<div style="display: flex; flex-direction: column; gap: 8px; min-width: 0">${win(art)}<div><strong style="font-weight: 600; color: var(--strong)">${title}</strong>${P(text)}</div></div>`;
const li = (icon, t, c = 'var(--muted)') => `<div style="display: flex; gap: 8px; min-height: 24px"><span style="flex: none; display: flex; height: 18px; align-items: center; color: ${c}">${ic(icon, 14)}</span><span style="text-wrap: pretty">${t}</span></div>`;
const key = (k, t) => `<div style="display: flex; align-items: baseline; gap: 12px; min-height: 24px"><span style="flex: none; width: 74px; color: var(--strong)">${k}</span><span>${t}</span></div>`;
const st = (name, text, dot) => `<div style="flex: 1; min-width: 0; padding: 10px 12px; border: 1px solid var(--edge); border-radius: 8px"><div style="display: flex; align-items: center; gap: 6px; font-weight: 600; color: var(--strong)">${dot}${name}</div>${P(text)}</div>`;
const arrow = (t, back) => `<div style="flex: none; width: 178px; display: flex; flex-direction: column; justify-content: center; gap: 2px; ${T12}; line-height: 16px; color: var(--sec); text-align: center"><span>${t}</span><span style="display: flex; justify-content: center; color: var(--muted)">${ic('arrowRight')}</span><span style="display: flex; justify-content: center; color: var(--muted)">${ic('arrowLeft')}</span><span>${back}</span></div>`;
export const followSheet = `<div style="flex: 1; min-height: 0; overflow: auto; box-sizing: border-box; padding: 24px 32px; display: flex; flex-direction: column; gap: 20px; background: var(--frame)">
  <header style="display: flex; align-items: baseline; gap: 12px"><h1 style="margin: 0; display: flex; align-items: center; gap: 8px; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--strong)">${ic('follow')}Follow</h1>${P('One tab to look into what the team does. Your own work stays where it is.')}</header>
  <section style="${box}; padding: 16px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px">
    ${pic('The Follow tab', 'Everyone, or one task as it goes on: files, commands, tests, pages, and why.', tabs('Follow') + theirs)}
    ${pic('One line under your work', 'You went back to your file. The line says what happens, and counts what you have not seen.', tabs('Shop.cs') + mine + ln)}
    ${pic('A look, without leaving', 'The line opens upwards. Your file, your caret and your runs are not touched.', tabs('Shop.cs') + `<div style="flex: none; height: 92px; overflow: hidden; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px 0">${bar('48%')}${bar('70%')}${bar('62%')}${bar('34%')}${bar('56%')}</div><div style="flex: 1; min-height: 0; border-top: 1px solid var(--line); display: flex">${theirs}</div>` + ln)}
  </section>
  <section style="${box}; padding: 16px; display: flex; gap: 12px">
    ${st('Live', 'You see each step as it happens, at a pace you can read.', '<span style="width: 6px; height: 6px; border-radius: 50%; background: var(--ok)"></span>')}
    ${arrow('You scroll, select, click a step, or leave the tab', 'Catch Up, or End')}
    ${st('Behind, 3 new', 'The picture stands still for you. The work goes on, and is counted.', '<span style="width: 6px; height: 6px; border-radius: 50%; background: var(--link)"></span>')}
    <div style="flex: none; width: 1px; background: var(--line)"></div>
    <div style="flex: 1.25; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 6px"><div style="display: flex; align-items: center; gap: 8px; font-weight: 600; color: var(--strong)">${each('fl.hands', 'h', `<span style="display: flex; align-items: center; gap: 8px">${av('h', 22)}${iff('h.more', `<span style="display: flex; color: var(--muted)">${ic('arrowRight', 14)}</span>`)}</span>`, 4)}</div>${P('You follow the task, not the agent. When it is handed over, you are already there.')}</div>
  </section>
  <section style="display: grid; grid-template-columns: 1.1fr 1fr 1fr 1.25fr; gap: 12px; align-items: stretch">
    <div style="${box}; padding: 16px; display: flex; flex-direction: column; gap: 8px">${H('Start from')}<div>${li('board', 'A card, or its menu')}${li('file', 'The head of a task, a hand-over in its activity')}${li('spark', 'Lead: beside \u201cBuilder is writing\u201d')}${li('run', 'The run list: who runs it')}${li('bell', 'A notice that somebody waits')}${li('pulse', 'The status bar: \u201c5 tasks\u201d opens Everyone')}${li('search', 'Search Everywhere: Follow CRT-733')}</div></div>
    <div style="${box}; padding: 16px; display: flex; flex-direction: column; gap: 8px">${H('Moves by itself')}<div>${li('check', 'The step shown, while you are live', 'var(--ok)')}${li('check', 'The member, when the task is handed over', 'var(--ok)')}${li('check', 'The line under your work', 'var(--ok)')}</div></div>
    <div style="${box}; padding: 16px; display: flex; flex-direction: column; gap: 8px">${H('Never moves')}<div>${li('close', 'Your tabs, caret and unsaved text')}${li('close', 'Your runs, breakpoints and browser')}${li('close', 'Build, Run and Git: they stay at your place')}${li('close', 'The focus. No tab opens unasked')}</div></div>
    <div style="${box}; padding: 16px; display: flex; flex-direction: column; gap: 8px">${H('Keys')}<div>${key('\u2303\u2325F', 'To Follow, and back to my work')}${key('0, 1 \u2013 9', 'Everyone, or one of them')}${key('\u2190 \u2192', 'A step back, a step on')}${key('\u2303\u2325[ \u2303\u2325]', 'The same from anywhere')}${key('Space', 'Hold the picture, go on')}${key('End', 'Catch up')}${key('M', 'Write to who works')}${key('\u2303\u2325P', 'Stop at the next step, hand back')}</div></div>
  </section>
</div>`;

// What the shell takes from here.
export const followTab = iff('tabs.hasFollow', `<span style="flex: none; display: flex; align-items: center; height: 28px; border-radius: 6px; background: {{ tabs.follow.bg }}; box-shadow: inset 0 0 0 1px {{ tabs.follow.edge }}; color: {{ tabs.follow.fg }}"><button type="button" onClick="{{ toFollow }}" aria-current="{{ tabs.follow.cur }}" title="Follow  \u2303\u2325F" style="display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 2px 0 8px; border: 0; border-radius: 6px; background: none; color: inherit">${ic('follow')}Follow</button><button type="button" class="ib" aria-label="Stop Following" title="Stop Following" onClick="{{ closeFollow }}" style="display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-right: 4px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--muted)">${ic('close', 12)}</button></span>`);
export const flHook = (pages) => { pages.main += page + line; };
