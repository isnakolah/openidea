import { ic, btn, pri, ghost, ib, sep, grow, av, iff, each, rich, code, MONO, ELL } from './ui.mjs';

// The app the team is building is drawn in its own colours, not the IDE's.
const APP = `font-family: Inter, system-ui, sans-serif; color: #1f2328; background: #fffdf9`;
const dish = (name, price, off) => `<div style="display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid #efe9df; opacity: ${off ? 0.45 : 1}"><span style="flex: none; width: 44px; height: 44px; border-radius: 8px; background: #f0e6d6"></span><span style="flex: 1; min-width: 0"><span style="display: block; font-size: 13px; font-weight: 600">${name}</span><span style="display: block; font-size: 12px; color: #6b6f76">${price}</span></span><span style="flex: none; width: 26px; height: 26px; border-radius: 13px; border: 1px solid #d9d2c5; text-align: center; line-height: 24px; color: #6b6f76">+</span></div>`;
const top = `<div style="display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px"><span style="font-size: 16px; font-weight: 600; white-space: nowrap">Trattoria Nove</span><span style="font-size: 12px; color: #6b6f76; white-space: nowrap">Pickup</span></div>`;
const frame = (inner, w = 248, h = 440) => `<div style="flex: none; width: ${w}px; height: ${h}px; border-radius: 22px; box-shadow: 0 0 0 1px var(--edge), 0 0 0 6px var(--elev); overflow: hidden; display: flex; flex-direction: column; ${APP}">${inner}</div>`;
export const phoneA = (w, h) => frame(`${top}
  <div style="margin: 0 12px 6px; padding: 10px 12px; border-radius: 10px; background: #fff1e6; border: 1px solid #f3c9a5"><span style="display: block; font-size: 13px; font-weight: 600; color: #9a3412">Closed now</span><span style="display: block; font-size: 12px; color: #7a4a2b">Opens tomorrow at 11:00</span></div>
  <div style="flex: 1; padding: 0 16px; overflow: hidden">${dish('Margherita', '\u20ac 9', true)}${dish('Cacio e pepe', '\u20ac 12', true)}${dish('Tiramis\u00f9', '\u20ac 6', true)}${dish('Espresso', '\u20ac 2', true)}</div>
  <div style="padding: 10px 12px 14px"><div style="height: 40px; border-radius: 10px; background: #c2410c; color: #fff; text-align: center; line-height: 40px; font-size: 13px; font-weight: 600">Order for tomorrow</div></div>`, w, h);
export const phoneB = (w, h) => frame(`${top}
  <div style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 0 24px; text-align: center">
    <span style="width: 56px; height: 56px; border-radius: 28px; background: #fff1e6; border: 1px solid #f3c9a5"></span>
    <span style="font-size: 16px; font-weight: 600">The kitchen is closed</span>
    <span style="font-size: 13px; color: #6b6f76">We open again tomorrow at 11:00.</span>
    <span style="margin-top: 6px; font-size: 13px; font-weight: 600; color: #c2410c">See the menu</span>
  </div>
  <div style="padding: 10px 12px 14px"><div style="height: 40px; border-radius: 10px; border: 1px solid #d9d2c5; text-align: center; line-height: 38px; font-size: 13px; font-weight: 600">Tell me when it opens</div></div>`, w, h);
const wire = frame(`<div style="padding: 14px 16px 10px"><span style="display: block; width: 120px; height: 12px; border-radius: 3px; background: #d9d2c5"></span></div>
  <div style="margin: 0 12px 6px; padding: 12px; border-radius: 10px; border: 1px dashed #b9b2a6; font-size: 12px; color: #6b6f76">Say it is closed, and when it opens</div>
  <div style="flex: 1; padding: 6px 16px; display: flex; flex-direction: column; gap: 12px">${[0, 1, 2, 3].map(() => `<span style="display: flex; gap: 10px; align-items: center"><span style="width: 44px; height: 44px; border-radius: 8px; background: #ece5d8"></span><span style="flex: 1; height: 10px; border-radius: 3px; background: #ece5d8"></span></span>`).join('')}</div>
  <div style="padding: 10px 12px 14px"><div style="height: 40px; border-radius: 10px; border: 1px dashed #b9b2a6; text-align: center; line-height: 38px; font-size: 12px; color: #6b6f76">What can the guest still do?</div></div>`);

const cap = (title, sub) => `<div style="display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 56px; text-align: center"><span style="font-weight: 600; color: var(--strong)">${title}</span><span style="max-width: 250px; font-size: 12px; color: var(--sec); text-wrap: pretty">${sub}</span></div>`;
const pin = (n, css) => `<button type="button" class="ib" aria-label="Note ${n}" title="Note ${n}" onClick="{{ ds.pin${n} }}" style="position: absolute; ${css}; display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 10px 10px 10px 2px; background: var(--accent); color: var(--on-accent); font-size: 11px; font-weight: 600">${n}</button>`;

const stage = `
<div style="flex: 1; min-height: 0; overflow: auto; display: flex; align-items: center; justify-content: center; gap: 48px; padding: 24px; background: var(--frame)">
  ${iff('ds.isBrief', `<div style="display: flex; flex-direction: column; align-items: center; gap: 14px">${wire}${cap('The Lead\u2019s sketch', 'What the screen has to say, before anyone draws it.')}</div>
    <div style="max-width: 300px; display: flex; flex-direction: column; gap: 8px"><h3 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Brief</h3>
      <ul style="margin: 0; padding: 0 0 0 16px; color: var(--sec); display: flex; flex-direction: column; gap: 4px"><li>The guest sees at once that the shop is closed.</li><li>The next opening time is on the screen.</li><li>The menu stays readable.</li></ul>
      <span style="font-size: 12px; color: var(--muted)">From #52 and CRT-733</span></div>`)}
  ${iff('ds.isOptions', `<div style="display: flex; flex-direction: column; align-items: center; gap: 14px">${phoneA()}${cap('A. A banner over the menu', 'The guest can still read the menu and order for tomorrow.')}<div style="display: flex; gap: 6px">${iff('ds.noChoice', pri('Choose A', 'ds.chooseA', { h: 28 }), 'true')}${iff('ds.choseA', `<span style="display: flex; align-items: center; gap: 6px; height: 28px; color: var(--ok)">${ic('check')}Chosen</span>`)}${iff('ds.choseB', btn('Choose A Instead', 'ds.chooseA', { h: 28 }))}</div></div>
    <div style="display: flex; flex-direction: column; align-items: center; gap: 14px">${phoneB()}${cap('B. A page of its own', 'Clearer, but the menu is one tap away.')}<div style="display: flex; gap: 6px">${iff('ds.noChoice', btn('Choose B', 'ds.chooseB', { h: 28 }), 'true')}${iff('ds.choseB', `<span style="display: flex; align-items: center; gap: 6px; height: 28px; color: var(--ok)">${ic('check')}Chosen</span>`)}${iff('ds.choseA', btn('Choose B Instead', 'ds.chooseB', { h: 28 }))}</div></div>`, 'true')}
  ${iff('ds.isChosen', `<div style="position: relative; transform: scale({{ ds.scale }}); transform-origin: center">${iff('ds.showA', phoneA(280, 500), 'true')}${iff('ds.showB', phoneB(280, 500))}${pin(1, 'top: 64px; right: -10px')}${pin(2, 'bottom: 34px; left: -10px')}</div>
    <div style="width: 280px; display: flex; flex-direction: column; gap: 8px">
      ${each('ds.notes', 'n', `<div style="display: flex; gap: 8px; padding: 8px 10px; border: 1px solid {{ n.edge }}; border-radius: 6px; background: var(--island)"><span style="flex: none; display: flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 9px 9px 9px 2px; background: var(--accent); color: var(--on-accent); font-size: 11px; font-weight: 600">{{ n.n }}</span><div style="flex: 1; min-width: 0"><div style="display: flex; align-items: baseline; gap: 6px"><strong style="font-weight: 600; color: var(--strong)">{{ n.who }}</strong><span style="font-size: 12px; color: var(--muted)">{{ n.time }}</span></div><div style="color: var(--fg); text-wrap: pretty">{{ n.text }}</div></div></div>`, 2)}
      <div style="display: flex; gap: 6px">${btn('Add a Note', 'ds.addNote', { h: 28, icon: 'chat' })}${btn('Ask for a Change', 'ds.change', { h: 28 })}</div>
    </div>`)}
  ${iff('ds.isBuilt', `<div style="display: flex; flex-direction: column; align-items: center; gap: 14px">${iff('ds.showA', phoneA(224, 400), 'true')}${iff('ds.showB', phoneB(224, 400))}${cap('Design', 'What you chose.')}</div>
    <div style="display: flex; flex-direction: column; align-items: center; gap: 14px; margin-left: -16px">${iff('ds.showA', phoneA(224, 400), 'true')}${iff('ds.showB', phoneB(224, 400))}${cap('Built', 'The Tester\u2019s screenshot at 22:30.')}</div>
    <div style="width: 190px; margin-left: -16px; display: flex; flex-direction: column; gap: 8px"><span style="display: flex; align-items: center; gap: 6px; color: var(--ok)">${ic('check')}Matches the design</span><span style="font-size: 12px; color: var(--sec); text-wrap: pretty">Checked at 393 and 320 px wide, and with large text.</span>${btn('Open in the Browser', 'toBrowser', { h: 28, icon: 'web' })}</div>`)}
</div>`;

export const design = `
<div style="flex: 1; min-height: 0; display: flex">
  <nav aria-label="Designs" style="flex: none; width: 232px; overflow-y: auto; padding: 6px; border-right: 1px solid var(--line)">
    <ul style="margin: 0; padding: 0; list-style: none">${each('ds.list', 'd', `<li><button type="button" class="row" onClick="{{ d.pick }}" aria-current="{{ d.cur }}" style="display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 4px 8px; border: 0; border-radius: 4px; background: {{ d.bg }}; text-align: left"><span style="flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 16px"><span style="color: var(--fg); ${ELL}">{{ d.name }}</span><span style="font-size: 12px; color: {{ d.subC }}; ${ELL}">{{ d.sub }}</span></span><span style="flex: none; ${MONO}; font-size: 11px; color: var(--muted)">{{ d.ref }}</span></button></li>`, 4)}</ul>
  </nav>
  ${iff('ds.none', `<div style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; text-align: center"><span style="display: flex; color: var(--faint)">${ic('layers', 24)}</span><span style="color: var(--strong)">No design yet</span><span style="max-width: 320px; color: var(--sec); text-wrap: pretty">A task gets one when it changes what people see. The Designer draws it before the Builder starts.</span></div>`)}
  ${iff('ds.some', `<div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
    <div style="flex: none; display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 8px 0 14px; border-bottom: 1px solid var(--line)">
      <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong); white-space: nowrap">{{ ds.title }}</h2>
      <button type="button" class="lnk" onClick="{{ ds.openTask }}" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ ds.ref }}</button>
      ${grow}
      <ol aria-label="Steps of the design" style="display: flex; align-items: center; gap: 2px; margin: 0; padding: 0; list-style: none">
        ${each('ds.steps', 's', `<li style="display: flex; align-items: center; gap: 2px">${iff('s.link', `<span aria-hidden="true" style="width: 12px; height: 1px; background: var(--edge)"></span>`)}<button type="button" class="gh" onClick="{{ s.go }}" aria-current="{{ s.cur }}" style="display: flex; align-items: center; gap: 5px; height: 26px; padding: 0 8px; border: 0; border-radius: 6px; background: {{ s.bg }}; color: {{ s.fg }}">${iff('s.done', `<span style="display: flex; color: var(--ok)">${ic('check', 12)}</span>`)}${iff('s.wait', `<span style="width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span>`)}{{ s.label }}</button></li>`, 4)}
      </ol>
      ${sep}
      ${ib('minus', 'Zoom Out', 'ds.zoomOut')}<span style="flex: none; width: 40px; text-align: center; font-size: 12px; color: var(--sec)">{{ ds.zoom }}</span>${ib('plus', 'Zoom In', 'ds.zoomIn')}
    </div>
    ${iff('ds.hasAsk', `<div style="flex: none; display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 14px; border-bottom: 1px solid var(--warn-edge); background: var(--warn-bg)"><span style="width: 6px; height: 6px; border-radius: 50%; background: var(--warn)"></span><span style="color: var(--strong)">Which one do we build?</span><span style="min-width: 0; color: var(--sec); ${ELL}">The Designer drew two. The Builder waits for your choice.</span></div>`)}
    ${stage}
  </div>`, 'true')}
</div>`;
