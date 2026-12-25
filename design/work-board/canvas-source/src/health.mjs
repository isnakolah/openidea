import { dots } from './motion.mjs';
import { ic, btn, pri, ghost, ib, av, grow, iff, each, rich, MONO, ELL } from './ui.mjs';
import { factoryView, pageHead, partHead, icons, NUM } from './factory.mjs';

const chips = `${iff('p.hasChips', `<span class="fchips" style="display: flex; gap: 4px; overflow: hidden">${each('p.chips', 'c', `<button type="button" class="lnk up" onClick="{{ c.open }}" title="{{ c.tip }}" style="flex: none; padding: 0 2px; border: 0; border-radius: 4px; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ c.ref }}</button>`, 3)}</span>`)}`;
const badge = `<span style="flex: none; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: {{ p.tintBg }}; color: {{ p.c }}">${icons('p', { kUndo: 'undo', kLock: 'lock', kClock: 'clock', kCheck: 'check', kChat: 'chat' })}</span>`;
const count = `<span style="flex: none; font-size: 12px; color: var(--muted); white-space: nowrap">{{ p.count }}</span>`;
const fold = `<button type="button" class="fold" onClick="{{ p.fold }}" aria-expanded="{{ p.exp }}" style="min-width: 0; padding: 0; border: 0; background: none; font-weight: 600; color: var(--strong); text-align: left; ${ELL}">{{ p.title }}</button>`;
const chevron = `<span style="flex: none; display: flex; color: var(--muted)">${iff('p.isOpen', ic('down', 12))}${iff('p.isShut', ic('right', 12), 'true')}</span>`;
const list = (rows, mo) => `<ul ${mo} style="margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px">${rows}</ul>`;
const line = 'min-width: 0; color: var(--sec); ' + ELL;
// Reading text, the same as on a task's page: 13px on 20px lines, 72 characters wide, code and addresses inside the sentence.
const READ = 'font-size: 13px; line-height: 20px; color: var(--fg); overflow-wrap: anywhere';
const MEASURE = 'max-width: 72ch; text-wrap: pretty';
const parts = (list) =>
  each(list, 'p', `${iff('p.isUrl', `<button type="button" class="lnk up" onClick="{{ p.go }}" title="{{ p.tip }}" style="display: inline; padding: 0; border: 0; background: none; font: inherit; color: var(--link)">{{ p.t }}<span aria-hidden="true" style="display: inline-block; margin-left: 3px; vertical-align: -2px">${ic('link', 12)}</span></button>`)}${iff('p.isLink', `<button type="button" class="lnk up" onClick="{{ p.go }}" style="display: inline; padding: 0; border: 0; background: none; font: inherit; color: var(--link)">{{ p.t }}</button>`)}${iff('p.isText', `<span style="color: {{ p.c }}; font-weight: {{ p.w }}; font-family: {{ p.f }}; font-size: {{ p.s }}; background: {{ p.bg }}; padding: {{ p.pad }}; border-radius: 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone">{{ p.t }}</span>`, 'true')}`, 2);
const QUIET = 'font-size: 12px; line-height: 18px; color: var(--muted)';
const small = (label, h, attrs = '') => `<button type="button" class="lnk up" onClick="{{ ${h} }}" ${attrs} style="flex: none; padding: 0; border: 0; border-radius: 4px; background: none; font-size: 12px; line-height: 18px; color: var(--link)">${label}</button>`;
const talkTo = (v, id = '') => `<span style="flex: none; display: flex">${ib('chat', `{{ ${v}.askLabel }}`, `${v}.ask`, { cls: 'up', title: 'Ask the Lead About It  \u2318L' })}${ib('more', `{{ ${v}.moreLabel }}`, `${v}.more`, { cls: 'up', title: 'More', attrs: `aria-haspopup="menu"${id}` })}</span>`;
// Every row reads the same: what, how often, which tasks; under it one line; its answers on the right.
const row = (second, right, cls = 'frow row') => `<div class="${cls}" style="display: flex; align-items: center; gap: 10px; min-height: 46px; box-sizing: border-box; padding: 4px 10px">${badge}<div style="flex: 1; min-width: 0; display: flex; flex-direction: column"><div style="display: flex; align-items: center; gap: 8px">${second.head}${count}${chips}</div>${second.body}</div>${right}</div>`;

// What the record shows, each line read whole: the task, what happened, and the test or file it is about.
const evidence = `${iff('p.hasEv', `<div style="display: flex; flex-direction: column; gap: 2px; margin-top: 2px">
  <div style="display: flex; align-items: center; gap: 8px; ${QUIET}"><span>From the record: {{ p.evNote }}</span>${iff('p.evMore', small('{{ p.evLabel }}', 'p.evFlip', 'aria-expanded="{{ p.evExp }}"'))}</div>
  ${each('p.evLines', 'l', `<div style="display: flex; gap: 8px; ${READ}"><span style="flex: none; display: flex; align-items: center; height: 20px; color: {{ l.c }}">${iff('l.bad', ic('fail', 12))}${iff('l.fine', ic('check', 12), 'true')}</span><button type="button" class="lnk" onClick="{{ l.open }}" title="{{ l.tip }}" style="flex: none; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ l.ref }}</button><span style="min-width: 0; ${MEASURE}; color: var(--sec)">${parts('l.parts')}</span></div>`, 3)}
  ${iff('p.hasBars', `<div style="max-width: 400px">${each('p.evBars', 'b', `<div title="{{ b.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 18px; font-size: 12px"><span style="flex: none; width: 36px; color: var(--muted)">{{ b.k }}</span><span aria-hidden="true" style="flex: 1; height: 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: {{ b.w }}; height: 6px; border-radius: 2px; background: {{ b.c }}"></span></span><span style="flex: none; width: 44px; text-align: right; color: var(--sec); ${NUM}">{{ b.v }}</span></div>`, 1)}</div>`)}
</div>`, 'true')}`;

// The words a yes puts in place, set apart from the talk around them.
const words = (label, list, edge) => `<div style="flex: 1 1 250px; min-width: 0; padding-left: 10px; border-left: 2px solid ${edge}"><div style="${QUIET}">${label}</div><p style="margin: 0; ${READ}; ${MEASURE}">${parts(list)}</p></div>`;
const suggestion = `<li data-mo="{{ p.mk }}" data-mo-to="{{ p.mto }}" data-mo-size data-mo-in="row" data-mo-out="row" data-mo-trace onKeyDown="{{ p.keys }}" style="border-top: {{ p.top }}">
  ${iff('p.isShut', row({ head: fold, body: `<div style="${line}">${parts('p.line')}</div>` }, `${btn('{{ p.yes }}', 'p.apply', { up: true })}${talkTo('p')}${chevron}`))}
  ${iff('p.isOpen', `<div class="frow" style="display: flex; align-items: center; gap: 10px; min-height: 30px; padding: 6px 10px 0">${badge}${fold.replace(ELL, 'text-wrap: pretty')}${count}${chips}${grow}${talkTo('p')}${chevron}</div>
  <div data-mo="{{ p.mo }}" data-mo-in="fade" data-mo-out="fold" style="display: flex; flex-direction: column; gap: 6px; padding: 2px 10px 10px 42px">
    ${iff('p.fromYou', `<p style="margin: 0; ${READ}; ${MEASURE}; color: var(--sec)">You wrote: \u201c{{ p.from }}\u201d</p>`)}
    ${iff('p.fromLead', `<p style="margin: 0; ${READ}; ${MEASURE}">${parts('p.parts')}</p>`, 'true')}
    ${iff('p.isTwo', `<div style="display: flex; flex-wrap: wrap; gap: 8px 16px">${words('Now', 'p.old', 'var(--edge)')}${words('New wording', 'p.now', 'var(--ok)')}</div>`)}
    ${iff('p.isOne', `<div style="display: flex">${words('{{ p.adds }}', 'p.text', 'var(--ok)')}</div>`, 'true')}
    ${evidence}
    <div style="display: flex; align-items: center; gap: 6px; padding-top: 2px">${pri('{{ p.yes }}', 'p.apply')}${btn('{{ p.no }}', 'p.later')}</div>
  </div>`, 'true')}
</li>`;
const later = `<li data-mo="{{ p.mk }}" data-mo-in="row" data-mo-out="row" data-mo-trace style="border-top: {{ p.top }}">${row({ head: `<span style="min-width: 0; color: var(--sec); ${ELL}">{{ p.title }}</span>`, body: `<div style="${line}; color: var(--muted)">Put off. ${parts('p.line')}</div>` }, ghost('Bring Back', 'p.back'), 'row')}</li>`;
const healed = `<li data-mo="{{ p.mk }}" data-mo-size data-mo-in="row" data-mo-out="row" style="border-top: {{ p.top }}">
  ${row({ head: fold, body: `<div style="${line}; white-space: {{ p.ws }}">${parts('p.parts')}</div>` }, `${iff('p.hasUndo', ghost('{{ p.undo }}', 'p.runUndo', { up: true }))}${chevron}`)}
  ${iff('p.isOpen', `<div data-mo="{{ p.mo }}" data-mo-in="fade" data-mo-out="fold" style="display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; padding: 0 10px 8px 42px; font-size: 12px; color: var(--muted)"><span style="flex-basis: 100%; color: var(--fg)">{{ p.cause }}</span><code style="padding: 1px 6px; border-radius: 4px; background: var(--elev); ${MONO}; font-size: 11px; color: var(--fg)">{{ p.tech }}</code>{{ p.techNote }}</div>`)}
</li>`;
// Rules are scanned first: one line each, the name and the start of the sentence. One opens in place to be read whole.
const cmp = (k, w, c, v, vc) => `<span style="display: flex; align-items: center; gap: 6px"><span>${k}</span><span aria-hidden="true" style="width: 48px; height: 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: ${w}; height: 6px; border-radius: 2px; background: ${c}"></span></span><span style="color: ${vc}; ${NUM}">${v}</span></span>`;
const rule = `<li data-mo="{{ r.mk }}" data-mo-size data-mo-in="row" data-mo-out="row" data-mo-trace onKeyDown="{{ r.keys }}" style="border-top: {{ r.top }}">
  ${iff('r.isLine', `<div class="frow row msg" style="display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 0 6px 0 12px"><button type="button" class="fold" onClick="{{ r.flip }}" aria-expanded="false" style="flex: none; padding: 0; border: 0; background: none; font-weight: 600; color: var(--strong); text-align: left; white-space: nowrap">{{ r.name }}</button><span style="flex: 1; ${line}; color: var(--muted)">${parts('r.parts')}</span><span style="flex: none; ${QUIET}">{{ r.when }}</span><span class="acts" style="flex: none; display: flex; align-items: center">${talkTo('r')}</span></div>`)}
  ${iff('r.isFull', `<div data-mo="{{ r.mo }}" data-mo-in="fade" data-mo-out="fold" style="display: flex; align-items: flex-start; gap: 8px; padding: 6px 6px 8px 12px">
    <div style="flex: 1; min-width: 0">
      <h4 style="margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--strong)">{{ r.name }}</h4>
      <p style="margin: 0; ${READ}; ${MEASURE}; display: {{ r.disp }}; -webkit-box-orient: vertical; -webkit-line-clamp: {{ r.clamp }}; overflow: hidden">${parts('r.parts')}</p>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; margin-top: 2px; ${QUIET}">${iff('r.hasMore', small('{{ r.moreText }}', 'r.flip', 'aria-expanded="{{ r.allExp }}"'))}${iff('r.canFold', small('Show Less', 'r.flip', 'aria-expanded="true"'))}<span>{{ r.meta }}</span>${iff('r.hasCmp', `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px"><span style="color: var(--sec)">{{ r.metric }}</span>${cmp('before', '{{ r.wasW }}', 'var(--muted)', '{{ r.was }}', 'var(--sec)')}${cmp('since', '{{ r.nowW }}', 'var(--ok)', '{{ r.now }}', 'var(--fg)')}</div>`)}</div>
    </div>
    ${talkTo('r', ' data-more="{{ r.id }}"')}
  </div>`, 'true')}
  ${iff('r.isEdit', `<div data-mo="{{ r.me }}" data-mo-in="fade" data-mo-out="fold" class="fedit" style="display: flex; flex-direction: column; gap: 6px; padding: 6px 12px 10px">
    <h4 style="margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--strong)">{{ r.name }}</h4>
    <textarea aria-label="Wording of the rule" value="{{ r.draft }}" onChange="{{ r.type }}" onKeyDown="{{ r.editKey }}" style="box-sizing: border-box; width: 100%; max-width: calc(72ch + 18px); height: {{ r.rows }}; margin-left: -9px; resize: vertical; padding: 6px 8px; border: 1px solid var(--edge); border-radius: 6px; background: var(--field); font: inherit; ${READ}"></textarea>
    <div style="display: flex; align-items: center; gap: 6px">${pri('Save', 'r.save', { title: 'Save  \u2318\u21b5' }).replace('<button', '<button aria-disabled="{{ r.saveOff }}"').replace('background: var(--accent)', 'background: var(--accent); opacity: {{ r.saveOn }}')}${btn('Cancel', 'r.back', { title: 'Cancel  Esc' })}<span style="${QUIET}">Applies from the next task. The Lead is told.</span></div>
  </div>`)}
</li>`;

// One box, one line tall until it is typed in. The answer is one line above it; the talk itself is in the Lead window.
const talk = `
<div class="fbox" style="flex: none; border-top: 1px solid var(--line)"><div data-mo="hbox" data-mo-size style="box-sizing: border-box; max-width: 1040px; padding: 6px 16px 10px; display: flex; flex-direction: column; justify-content: flex-end">
  ${iff('ht.hasLast', `<div role="status" title="{{ ht.tip }}" data-mo="{{ ht.my }}" data-mo-in="row" data-mo-from="box:health" style="flex: none; display: flex; align-items: center; gap: 6px; height: 24px; margin-bottom: 4px; font-size: 12px; color: var(--sec)">
    <span class="fyou" data-mo-words style="flex: 0 1 auto; max-width: 28%; color: var(--muted); ${ELL}">You: {{ ht.you }}</span>${av('ht.who', 16)}
    ${iff('ht.isSaid', `<span data-mo="{{ ht.ma }}" data-mo-in="say" data-mo-read style="flex: 0 1 auto; min-width: 0; color: var(--fg); ${ELL}">{{ ht.say }}</span>`, 'true')}${iff('ht.isBusy', `<span data-mo-late style="display: flex; align-items: center; gap: 6px">Lead is reading it${dots}</span>`)}${iff('ht.isStuck', '<span style="color: var(--warn)">Not delivered yet. It is sent when the Lead answers again.</span>')}
    ${grow}${small('Open the Conversation', 'ht.openTalk')}
  </div>`)}
  <form onSubmit="{{ ht.send }}" style="flex: none; display: flex; flex-direction: column; border: 1px solid var(--edge); border-radius: 8px; background: var(--field)">
    ${iff('ht.hasAbout', `<div data-mo="{{ ht.mb }}" data-mo-in="row" data-mo-out="fade" style="display: flex; align-items: center; gap: 6px; margin: 4px 4px 0; height: 24px; padding: 0 2px 0 8px; border-radius: 4px; background: var(--elev); font-size: 12px; color: var(--sec)">${ic('chat', 14)}<span style="flex: 1; min-width: 0; color: var(--fg); ${ELL}">{{ ht.about }}</span>${ib('close', 'Remove', 'ht.drop', { s: 20 })}</div>`)}
    <div style="display: flex; align-items: flex-start; padding: 0 4px 0 10px">
      <span title="The Lead sees this page: the counts, the suggestions and the rules" style="flex: none; display: flex; align-items: center; gap: 4px; height: 32px; font-size: 12px; color: var(--muted)">${ic('eye', 12)}Health</span>
      <textarea data-mo="box:health" data-mo-still aria-label="Message the Lead about Health" rows="1" value="{{ ht.draft }}" onChange="{{ ht.type }}" onKeyDown="{{ ht.key }}" placeholder="{{ ht.ph }}" style="flex: 1; min-width: 0; resize: none; field-sizing: content; min-height: 32px; max-height: 112px; box-sizing: border-box; padding: 6px 10px; border: 0; background: none; color: var(--fg); font: inherit; line-height: 20px; outline: none"></textarea>
      <button type="submit" aria-label="Send" title="Send  \u21b5" style="flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin-top: 4px; padding: 0; border: 0; border-radius: 6px; background: {{ ht.bg }}; color: {{ ht.fg }}">${ic('arrowUp', 14)}</button>
    </div>
  </form>
</div></div>`;

// The Lead watches the record for what keeps happening and says what it would change.
const page = `
${pageHead('Health', '', `<button type="button" class="gh" onClick="{{ hv.rangeMenu }}" aria-haspopup="menu" title="{{ hv.rangeTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: none; color: var(--sec)">{{ hv.range }}${ic('down', 12)}</button>`)}
<dl class="ftiles" style="display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0; border: 1px solid var(--line); border-radius: 8px">
  ${each('hv.tiles', 't', `<div class="ftile" title="{{ t.tip }}" style="min-width: 0; padding: 6px 10px 7px">
    <dt style="display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted); white-space: nowrap"><span style="display: flex; color: {{ t.c }}">${icons('t', { iDone: 'check', iBack: 'undo', iRestart: 'rerun', iWait: 'clock', iAsk: 'bell' }, 12)}</span>{{ t.k }}</dt>
    <dd style="display: flex; align-items: flex-end; margin: 0"><span style="font-size: 15px; font-weight: 600; line-height: 22px; color: var(--strong); white-space: nowrap; ${NUM}">{{ t.v }}</span>${grow}<span aria-hidden="true" style="display: flex; align-items: flex-end; gap: 2px; height: 18px; padding-bottom: 2px">${each('t.days', 'd', `<span title="{{ d.tip }}" style="width: 4px; height: {{ d.h }}; border-radius: 1px; background: {{ d.c }}"></span>`, 7)}</span></dd>
    <dd style="margin: 0; font-size: 12px; line-height: 16px; color: var(--sec); ${ELL}">{{ t.note }}</dd>
  </div>`, 5)}
</dl>
<section aria-label="Suggestions" data-part="suggest">
  ${partHead('The Lead suggests', 'Each changes one thing, and can be taken back')}
  ${list(`${each('hv.suggest', 'p', suggestion, 3)}${iff('hv.noSuggest', `<li style="padding: 10px 12px; color: var(--muted)">{{ hv.none }}</li>`)}${each('hv.later', 'p', later, 0)}`, 'data-mo="hsug" data-mo-size data-mo-list="hsug"')}
</section>
${iff('hv.hasHealed', `<section aria-label="Fixed by itself">
  ${partHead('Fixed by itself')}
  ${list(each('hv.healed', 'p', healed, 2), 'data-mo="hheal" data-mo-size')}
</section>`, 'true')}
${iff('hv.hasRules', `<section aria-label="In effect" data-part="rules">
  ${partHead('In effect', 'What every agent reads when it starts a task', `${iff('hv.many', '<input type="search" aria-label="Find a rule" placeholder="Find a rule" value="{{ hv.find }}" onChange="{{ hv.typeFind }}" style="flex: none; width: 150px; height: 24px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--edge); border-radius: 4px; background: var(--field); color: var(--fg); font: inherit; font-size: 12px">')}<button type="button" class="lnk" onClick="{{ hv.openKept }}" title="{{ hv.keptNote }}" style="padding: 0 2px; border: 0; border-radius: 4px; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ hv.keptPath }}</button>`)}
  <div style="display: flex; flex-direction: column; gap: 4px">${each('hv.groups', 'g', `<div>${iff('g.hasName', `<h3 style="display: flex; align-items: center; gap: 6px; height: 24px; margin: 0; font-size: 12px; font-weight: 600; color: var(--sec)">{{ g.name }}<span data-mo="hgn:{{ g.label }}" data-mo-on="num" data-mo-v="{{ g.count }}" style="font-weight: 400; color: var(--muted)">{{ g.count }}</span></h3>`, 'true')}<ul aria-label="{{ g.label }}" data-mo="hg:{{ g.label }}" data-mo-size data-mo-list="hrules" style="margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px">${each('g.rules', 'r', rule, 2)}</ul></div>`, 3)}</div>
  ${iff('hv.noFind', '<p style="margin: 0; padding: 8px 12px; color: var(--muted)">No rule says that. Ask the Lead below, it can make one.</p>')}
</section>`, 'true')}
<section aria-label="Looking back">
  ${partHead('Looking back', '{{ hv.backNote }}', btn('Look Back Now', 'hv.look', { title: 'It is also made after every ten finished tasks and when the goal is met' }))}
  <div class="fcols" style="padding: 2px 6px 0">
    <div>${each('hv.time', 't', `<div style="display: flex; align-items: center; gap: 8px; min-height: 24px"><span style="flex: none; width: 128px; ${ELL}">{{ t.k }}</span><span aria-hidden="true" style="flex: 1; height: 6px; border-radius: 2px; background: var(--track)"><span style="display: block; width: {{ t.w }}; height: 6px; border-radius: 2px; background: {{ t.c }}"></span></span><span style="flex: none; width: 74px; text-align: right; color: var(--sec); white-space: nowrap; ${NUM}">{{ t.v }}</span></div>`, 5)}</div>
    <div>
      <div style="display: grid; grid-template-columns: 60px minmax(0, 1fr) 40px 64px 60px; column-gap: 8px; align-items: center; min-height: 24px; font-size: 12px; color: var(--muted)"><span>Size</span><span>Model</span><span style="text-align: right">Tasks</span><span style="text-align: right">Sent back</span><span style="text-align: right">Cost</span></div>
      ${each('hv.models', 'm', `<div style="display: grid; grid-template-columns: 60px minmax(0, 1fr) 40px 64px 60px; column-gap: 8px; align-items: center; min-height: 24px"><span>{{ m.work }}</span><span style="color: var(--sec)">{{ m.model }}</span><span style="text-align: right; ${NUM}">{{ m.tasks }}</span><span style="text-align: right; ${NUM}">{{ m.sent }}</span><span title="{{ m.tip }}" style="text-align: right; ${NUM}">{{ m.cost }}</span></div>`, 2)}
      <div style="display: flex; align-items: center; gap: 6px; min-height: 26px; margin-top: 4px"><span style="display: flex; color: var(--warn)">${ic('clock', 14)}</span><span style="min-width: 0; ${ELL}">Found too late: ${rich('hv.late')}</span></div>
    </div>
  </div>
</section>`;

export const health = factoryView(page, talk).replace('</style>', 'body:has(.fbox) [role="status"][style*="fixed"]{bottom:84px!important}body:has(.fbox [role="status"]) [role="status"][style*="fixed"]{bottom:114px!important}.fbox{container-type:inline-size}@container (max-width:640px){.fyou{display:none}}.fbox form:focus-within,.fedit textarea:focus{border-color:var(--accent)!important;outline:none}.ftile+.ftile,sc-for>.ftile{border-left:1px solid var(--line)}</style>');
