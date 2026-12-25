import { ic } from './icons.mjs';
export { ic };
export const MONO = `font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace`;
export const ELL = `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`;
const on = (h) => (h ? ` onClick="{{ ${h} }}"` : '');
// Secondary button: island fill, 1px inset control edge (Button.arc 8).
export const btn = (label, h, o = {}) =>
  `<button type="button" class="btn${o.up ? ' up' : ''}"${on(h)}${o.title ? ` title="${o.title}"` : ''} style="flex: none; display: flex; align-items: center; gap: 6px; height: ${o.h || 24}px; padding: 0 ${o.px || 10}px; border: 0; box-shadow: inset 0 0 0 1px var(--edge); border-radius: 4px; background: var(--btn); color: var(--fg); white-space: nowrap${o.css ? '; ' + o.css : ''}">${o.icon ? ic(o.icon) : ''}${label}</button>`;
export const pri = (label, h, o = {}) =>
  `<button type="button" class="pri${o.up ? ' up' : ''}"${on(h)}${o.title ? ` title="${o.title}"` : ''} style="flex: none; display: flex; align-items: center; gap: 6px; height: ${o.h || 24}px; padding: 0 ${o.px || 12}px; border: 0; border-radius: 4px; background: var(--accent); color: var(--on-accent); white-space: nowrap${o.css ? '; ' + o.css : ''}">${o.icon ? ic(o.icon) : ''}${label}</button>`;
export const ghost = (label, h, o = {}) =>
  `<button type="button" class="gh${o.up ? ' up' : ''}"${on(h)}${o.title ? ` title="${o.title}"` : ''}${o.attrs ? ' ' + o.attrs : ''} style="flex: none; display: flex; align-items: center; gap: 6px; height: ${o.h || 24}px; padding: 0 ${o.px || 8}px; border: 0; border-radius: 4px; background: none; color: ${o.color || 'var(--sec)'}; white-space: nowrap${o.css ? '; ' + o.css : ''}">${o.icon ? ic(o.icon) : ''}${label}${o.tail ? ic(o.tail, 12) : ''}</button>`;
// Icon button: no frame at rest, toolbar hover wash over the whole hit target.
export const ib = (icon, label, h, o = {}) =>
  `<button type="button" class="ib${o.cls ? ' ' + o.cls : ''}" aria-label="${label}" title="${o.title || label}"${on(h)}${o.attrs ? ' ' + o.attrs : ''} style="flex: none; display: flex; align-items: center; justify-content: center; width: ${o.s || 24}px; height: ${o.s || 24}px; padding: 0; border: 0; border-radius: ${o.s === 20 ? 4 : 6}px; background: ${o.bg || 'none'}; color: ${o.color || 'var(--muted)'}${o.css ? '; ' + o.css : ''}">${ic(icon)}</button>`;
export const sep = `<span aria-hidden="true" style="flex: none; width: 1px; height: 16px; margin: 0 4px; background: var(--edge)"></span>`;
// The file-type label the editor tabs use, in front of a file name.
export const ftype = (v) => `<span aria-hidden="true" style="flex: none; ${MONO}; font-size: 10px; font-weight: 600; color: {{ ${v}.tint }}">{{ ${v}.kind }}</span>`;
export const grow = `<span style="flex: 1"></span>`;
export const kbd = (k) => `<span style="font-family: -apple-system, system-ui, sans-serif; font-size: 12px; color: var(--muted)">${k}</span>`;
// An avatar is a 16 or 18px rounded square with the role's picture in the role's colour.
export const av = (v, s = 18) =>
  `<span role="img" aria-label="{{ ${v}.name }}" title="{{ ${v}.name }}" style="flex: none; display: inline-flex; align-items: center; justify-content: center; width: ${s}px; height: ${s}px; box-sizing: border-box; border-radius: 4px; background: {{ ${v}.bg }}; color: {{ ${v}.fg }}; border: 1px solid {{ ${v}.edge }}"><span aria-hidden="true" style="width: ${s - 5}px; height: ${s - 5}px; background: currentColor; -webkit-mask: {{ ${v}.mask }} center / contain no-repeat; mask: {{ ${v}.mask }} center / contain no-repeat"></span></span>`;
export const iff = (cond, html, ph = 'false') => `<sc-if value="{{ ${cond} }}" hint-placeholder-val="{{ ${ph} }}">${html}</sc-if>`;
export const each = (list, as, html, n = 3) => `<sc-for list="{{ ${list} }}" as="${as}" hint-placeholder-count="${n}">${html}</sc-for>`;
// Rich text: mentions, task numbers, ticket keys and code inside one sentence.
export const rich = (list) =>
  each(list, 'p', `${iff('p.isLink', `<button type="button" class="lnk up" onClick="{{ p.go }}" style="display: inline; padding: 0; border: 0; background: none; font: inherit; color: var(--link); font-weight: {{ p.w }}">{{ p.t }}</button>`)}${iff('p.isText', `<span style="color: {{ p.c }}; font-weight: {{ p.w }}; font-family: {{ p.f }}; font-size: {{ p.s }}">{{ p.t }}</span>`, 'true')}`, 2);
// One line of code, coloured as the editor does.
export const code = (v) => each(`${v}`, 'k', `<span style="color: {{ k.c }}; background: {{ k.bg }}; font-style: {{ k.fs }}">{{ k.t }}</span>`, 4);

// A status drawn as a ring that fills as the work moves on.
export const sglyph = (v, s = 12) => `<span aria-hidden="true" style="flex: none; width: ${s}px; height: ${s}px; box-sizing: border-box; border-radius: 50%; border: 1.5px {{ ${v}.sb }} {{ ${v}.sc }}; padding: 1.5px; background: conic-gradient({{ ${v}.sc }} {{ ${v}.sp }}, transparent 0) content-box"></span>`;
