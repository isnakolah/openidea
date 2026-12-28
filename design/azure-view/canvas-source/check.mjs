#!/usr/bin/env node
// Source checker for Design-canvas screens (*.dc.html). Plain Node, no dependencies. See README.md.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const EXT = '.dc.html';
const SUPPORT = '<script src="./support.js"></script>';
const SCALE = new Set([11, 12, 13, 15]);
const TITLE_GAP = 223;
const LIGHT = 'Islands Light';
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const INTERACTIVE = new Set('button a input select textarea label summary details form'.split(' '));
// Attributes a screen may leave off on purpose, by setting the value to undefined or null.
const OPTIONAL = /^(?:disabled|checked|selected|hidden|readonly|required|open|multiple|aria-(?:current|pressed|expanded|selected|checked|disabled|busy|haspopup))$/i;
const PATH = /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*$/;
const LITERAL = /^(?:true|false|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*")$/;
const HEX = /(?<![\w&#-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;

// ---------------------------------------------------------------- command line

function usage(message) {
  console.error(`${message}\nUsage: node check.mjs [--dir <folder>] [--state '<json>'] [--props '<json>'] [--strict] [--json] [Name …]`);
  process.exit(2);
}

const opts = { dir: resolve(dirname(fileURLToPath(import.meta.url)), '..'), state: {}, props: {}, strict: false, json: false, names: [] };
for (let argv = process.argv.slice(2), i = 0; i < argv.length; i++) {
  const [flag, inline] = argv[i].startsWith('--') ? argv[i].split(/=(.*)/s) : [argv[i]];
  const value = () => inline ?? argv[++i] ?? usage(`${flag} needs a value`);
  const json = () => {
    const text = value();
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { usage(`${flag} is not valid JSON: ${e.message}`); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) usage(`${flag} must be a JSON object`);
    return parsed;
  };
  if (flag === '--dir') opts.dir = resolve(value());
  else if (flag === '--state') opts.state = json();
  else if (flag === '--props') opts.props = json();
  else if (flag === '--strict') opts.strict = true;
  else if (flag === '--json') opts.json = true;
  else if (flag.startsWith('-')) usage(`Unknown option ${flag}`);
  else opts.names.push(flag.replace(/\.dc\.html$/, ''));
}
const project = existsSync(join(opts.dir, 'project')) ? join(opts.dir, 'project') : opts.dir;
const files = existsSync(project) ? readdirSync(project).filter((f) => f.endsWith(EXT)).sort() : [];
if (!files.length) usage(`No ${EXT} files in ${project}`);
const fileSet = new Set(files);
for (const n of opts.names) if (!fileSet.has(n + EXT)) usage(`No screen ${n}${EXT} in ${project}`);

// ---------------------------------------------------------------- parsing

function lineIndex(text) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  hex || dec ? String.fromCodePoint(Math.min(parseInt(hex || dec, hex ? 16 : 10), 0x10ffff)) : ENTITIES[name] ?? all);

/** Reads one start tag at `pos` ('<'). Attributes keep the offset of their value. */
function readTag(src, pos, end, report) {
  const m = /^<([A-Za-z][^\s/>]*)/.exec(src.slice(pos, pos + 80));
  const tag = { type: 'element', tag: m[1], pos, attrs: [], selfClosed: false, children: [] };
  let i = pos + m[0].length;
  const seen = new Set();
  for (;;) {
    while (i < end && /\s/.test(src[i])) i++;
    if (i >= end) {
      report(pos, `<${tag.tag}> never ends: a ">" or a closing quote is missing`);
      break;
    }
    if (src[i] === '>') { i++; break; }
    if (src[i] === '/') { tag.selfClosed = src[i + 1] === '>'; i++; continue; }
    const start = i;
    while (i < end && !/[\s=>/]/.test(src[i])) i++;
    if (i === start) i++;
    const name = src.slice(start, i);
    if (/["'<{}]/.test(name)) report(start, `stray ${JSON.stringify(name.slice(0, 30))} inside <${tag.tag}>: a quote is missing or doubled just before it`);
    let j = i;
    while (j < end && /\s/.test(src[j])) j++;
    const attr = { name, value: '', pos: start, quote: null, bare: true };
    if (src[j] === '=') {
      j++;
      while (j < end && /\s/.test(src[j])) j++;
      attr.bare = false;
      const q = src[j];
      if (q === '"' || q === "'") {
        let close = src.indexOf(q, j + 1);
        if (close < 0 || close >= end) {
          report(start, `${name} on <${tag.tag}> has no closing quote`);
          close = end;
        }
        attr.quote = q;
        attr.pos = j + 1;
        attr.value = src.slice(j + 1, close);
        i = close + 1;
        if (i < end && !/[\s/>]/.test(src[i])) report(start, `${name} on <${tag.tag}>: text follows the closing quote, so a quote is missing or extra`);
      } else {
        const from = j;
        while (j < end && !/[\s>]/.test(src[j])) j++;
        attr.pos = from;
        attr.value = src.slice(from, j);
        i = j;
        report(start, `${name} on <${tag.tag}> is not quoted`);
      }
    }
    const key = name.toLowerCase();
    if (seen.has(key)) report(start, `${name} is given twice on <${tag.tag}>: only one of them counts`);
    seen.add(key);
    tag.attrs.push(attr);
  }
  tag.end = Math.min(i, end);
  return tag;
}

const attrOf = (el, name) => el.attrs.find((a) => a.name === name);

/** Builds the template tree from src[from, end). */
function parseMarkup(src, from, end, report, lineAt) {
  const root = { type: 'root', tag: 'x-dc', children: [], attrs: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const text = (a, b) => { if (b > a) top().children.push({ type: 'text', pos: a, value: src.slice(a, b) }); };
  // The close that is missing may belong to a child of the same name, which then took this one's.
  const lookIn = (open) => {
    const last = open.children.findLast((c) => c.tag === open.tag && c.closed);
    return last ? `: its own </${open.tag}> on line ${lineAt(last.closed)} went to the <${open.tag}> from line ${lineAt(last.pos)}, so look from there on` : '';
  };
  let i = from, textStart = from;
  while (i < end) {
    if (src.startsWith('{{', i)) {
      const close = src.indexOf('}}', i);
      const lt = src.indexOf('{{', i + 2);
      i = close > 0 && close < end && (lt < 0 || close < lt) ? close + 2 : i + 2;
      continue;
    }
    if (src[i] !== '<') { i++; continue; }
    if (src.startsWith('<!--', i)) {
      text(textStart, i);
      const close = src.indexOf('-->', i + 4);
      if (close < 0 || close > end) { report(i, 'comment is never closed'); return root; }
      i = textStart = close + 3;
      continue;
    }
    if (/[A-Za-z]/.test(src[i + 1] ?? '')) {
      text(textStart, i);
      const el = readTag(src, i, end, report);
      top().children.push(el);
      i = textStart = el.end;
      const lower = el.tag.toLowerCase();
      if (VOID.has(lower)) continue;
      const foreign = lower === 'svg' || stack.findLastIndex((n) => n.tag === 'svg') > stack.findLastIndex((n) => n.tag === 'foreignObject');
      if (el.selfClosed) {
        if (foreign) continue;
        report(el.pos, `<${el.tag} …/> is self-closed: write <${el.tag} …></${el.tag}>, or everything after it lands inside it`);
        continue;
      }
      if (lower === 'style' || lower === 'script' || lower === 'textarea') {
        const m = new RegExp(`</${lower}\\s*>`, 'i').exec(src.slice(i, end));
        if (!m) { report(el.pos, `<${el.tag}> is never closed`); return root; }
        if (m.index) el.children.push({ type: 'text', pos: i, value: src.slice(i, i + m.index) });
        i = textStart = i + m.index + m[0].length;
        continue;
      }
      stack.push(el);
      continue;
    }
    if (src[i + 1] === '/') {
      text(textStart, i);
      const m = /^<\/([A-Za-z][^\s>]*)\s*>/.exec(src.slice(i, Math.min(end, i + 80)));
      if (!m) { report(i, 'broken closing tag'); i = textStart = i + 2; continue; }
      const at = stack.findLastIndex((n) => n.tag === m[1]);
      if (VOID.has(m[1].toLowerCase())) report(i, `</${m[1]}>: ${m[1]} has no closing tag`);
      else if (at <= 0) report(i, `</${m[1]}> closes nothing: there is no open <${m[1]}>`);
      else {
        for (const open of stack.slice(at + 1)) report(open.pos, `<${open.tag}> is not closed before </${m[1]}> on line ${lineAt(i)}${lookIn(open)}`);
        stack[at].closed = i;
        stack.length = at;
      }
      i = textStart = i + m[0].length;
      continue;
    }
    i++;
  }
  text(textStart, end);
  for (const open of stack.slice(1)) report(open.pos, `<${open.tag}> is never closed${lookIn(open)}`);
  return root;
}

/** Splits text into literal strings and {{holes}}. */
function holesIn(value, pos) {
  const parts = [];
  let last = 0;
  for (const m of value.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
    if (m.index > last) parts.push(value.slice(last, m.index));
    parts.push({ path: m[1].trim(), pos: pos + m.index });
    last = m.index + m[0].length;
  }
  if (last < value.length) parts.push(value.slice(last));
  return parts;
}
const wholeHole = (parts) => {
  const holes = parts.filter((p) => typeof p === 'object');
  return holes.length === 1 && parts.every((p) => typeof p === 'object' || !p.trim()) ? holes[0] : null;
};

/** Flat list of { selector, body, pos, media } from a stylesheet. */
function parseCss(css, base, report) {
  const rules = [];
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));
  const open = [];
  let start = 0, quote = null, paren = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (paren) continue;
    else if (c === ';') { if (!open.length || open.at(-1).group) start = i + 1; }
    else if (c === '{') {
      const raw = src.slice(start, i);
      const selector = raw.trim();
      open.push({ selector, group: /^@(?:media|supports|keyframes|-webkit-keyframes|layer|container)/.test(selector), from: i + 1, pos: base + start + raw.length - raw.trimStart().length });
      start = i + 1;
    } else if (c === '}') {
      const block = open.pop();
      if (!block) report(base + i, 'the style sheet has a "}" that closes nothing');
      else if (!block.group) rules.push({ selector: block.selector, body: src.slice(block.from, i), bodyPos: base + block.from, pos: block.pos, media: open.some((b) => b.group) });
      start = i + 1;
    }
  }
  if (quote || paren) report(base, 'the style sheet has a quote or "(" that is never closed');
  for (const b of open) report(b.pos, `the CSS rule "${b.selector.slice(0, 40)}" is never closed, so the rules after it are lost`);
  return rules;
}

function declarations(body) {
  const out = [];
  let start = 0, quote = null, paren = 0;
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (i < body.length && quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') paren++;
    else if (c === ')') paren--;
    if (i === body.length || (c === ';' && paren <= 0)) {
      const text = body.slice(start, i);
      const colon = text.indexOf(':');
      if (colon > 0) {
        const lead = text.length - text.trimStart().length;
        out.push({ prop: text.slice(0, colon).trim(), value: text.slice(colon + 1).replace(/!important/i, '').trim(), offset: start + lead });
      }
      start = i + 1;
      paren = 0;
    }
  }
  return out;
}

// A small selector matcher: enough to know which elements the style sheet hides by default.
function compileSelector(selector) {
  const plain = selector.replace(/:where\(([^()]*)\)/g, '$1').trim();
  if (/[:+~*]/.test(plain.replace(/\[[^\]]*\]/g, ''))) return null;
  const steps = plain.replace(/\s*>\s*/g, ' > ').split(/\s+(?![^[]*\])/);
  const compiled = [];
  let direct = false;
  for (const step of steps) {
    if (step === '>') { direct = true; continue; }
    const tag = /^[\w-]+/.exec(step)?.[0];
    compiled.push({
      tag, direct,
      classes: [...step.replace(/\[[^\]]*\]/g, '').matchAll(/\.([\w-]+)/g)].map((m) => m[1]),
      id: /#([\w-]+)/.exec(step.replace(/\[[^\]]*\]/g, ''))?.[1],
      attrs: [...step.matchAll(/\[([\w-]+)(?:="?([^"\]]*)"?)?\]/g)].map((m) => [m[1], m[2]]),
    });
    direct = false;
  }
  const one = (c, el) => (!c.tag || c.tag === el.tag) && (!c.id || el.attrs.id === c.id)
    && c.classes.every((k) => el.classes.has(k))
    && c.attrs.every(([n, v]) => (v === undefined ? el.attrs[n] != null : String(el.attrs[n]) === v));
  const match = (i, el) => {
    if (!one(compiled[i], el)) return false;
    if (i === 0) return true;
    for (let p = el.parent; p; p = p.parent) {
      if (match(i - 1, p)) return true;
      if (compiled[i].direct) return false;
    }
    return false;
  };
  return (el) => match(compiled.length - 1, el);
}

const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const src = readFileSync(join(project, file), 'utf8');
  const lineAt = lineIndex(src);
  const screen = { file, name: file.slice(0, -EXT.length), src, lineAt, problems: [], warnings: [], props: null, rules: [], tree: null, script: null };
  cache.set(file, screen);
  const problem = (pos, message) => screen.problems.push({ line: pos == null ? undefined : lineAt(pos), message });
  screen.problem = problem;

  if (!src.includes(SUPPORT)) problem(null, `the line ${SUPPORT} is missing or changed: nothing will run`);

  const xOpen = src.indexOf('<x-dc>');
  const xClose = src.lastIndexOf('</x-dc>');
  if (xOpen < 0 || xClose < xOpen) {
    problem(null, 'no <x-dc> … </x-dc> block');
    return screen;
  }

  // The logic script.
  const open = /<script\b[^>]*type="text\/x-dc"/.exec(src.slice(xClose));
  if (!open) problem(null, 'no <script type="text/x-dc" data-dc-script> after </x-dc>');
  else {
    const tag = readTag(src, xClose + open.index, src.length, problem);
    const props = attrOf(tag, 'data-props');
    if (!attrOf(tag, 'data-dc-script')) problem(tag.pos, 'the script tag has no data-dc-script');
    if (!props) problem(tag.pos, 'the script tag has no data-props');
    else {
      if (props.quote !== "'") problem(props.pos, 'data-props must be in single quotes');
      try {
        screen.props = JSON.parse(decode(props.value));
        const p = screen.props?.$preview;
        if (!Number.isFinite(p?.width) || !Number.isFinite(p?.height)) problem(props.pos, 'data-props has no "$preview" with a width and a height');
      } catch (e) {
        problem(props.pos, `data-props is not valid JSON (${e.message}). An apostrophe inside it ends the attribute`);
      }
    }
    const close = src.indexOf('</script', tag.end);
    if (close < 0) problem(tag.pos, 'the logic script is never closed');
    else screen.script = { code: src.slice(tag.end, close), pos: tag.end };
  }

  // Helmet, then template.
  let from = xOpen + '<x-dc>'.length;
  const hOpen = src.indexOf('<helmet>', from);
  const hClose = src.indexOf('</helmet>', from);
  if (hOpen >= 0 && hOpen < xClose) {
    if (hClose < 0 || hClose > xClose) problem(hOpen, '<helmet> is never closed');
    else {
      const helmet = parseMarkup(src, hOpen + '<helmet>'.length, hClose, problem, lineAt);
      const stray = src.slice(from, hOpen).trim();
      if (stray) problem(from, 'there is markup before <helmet>');
      collectStyles(helmet, screen);
      from = hClose + '</helmet>'.length;
    }
  } else if (hClose >= 0 && hClose < xClose) problem(hClose, '</helmet> without <helmet>');
  screen.tree = parseMarkup(src, from, xClose, problem, lineAt);
  collectStyles(screen.tree, screen);
  screen.hiders = [];
  for (const r of screen.rules) {
    if (r.media) continue;
    const effect = visibility(declarations(r.body));
    if (!Object.keys(effect).length) continue;
    for (const s of r.selector.split(',')) {
      const match = compileSelector(s);
      if (match) screen.hiders.push({ match, effect });
    }
  }
  lintTree(screen);
  return screen;
}

/** What a set of declarations says about being seen. */
function visibility(decls) {
  const out = {};
  for (const { prop, value } of decls) {
    if (prop === 'display') out.none = value === 'none';
    else if (prop === 'visibility') out.invisible = value === 'hidden';
    else if (prop === 'opacity') out.faded = Number(value) === 0;
    else if (prop === 'clip' && /^rect\(0/.test(value)) out.clipped = true;
  }
  return out;
}

function collectStyles(node, screen) {
  for (const c of node.children) {
    if (c.type !== 'element') continue;
    if (c.tag === 'style') for (const t of c.children) screen.rules.push(...parseCss(t.value, t.pos, screen.problem));
    else collectStyles(c, screen);
  }
}

// ---------------------------------------------------------------- markup rules that need no values

function lintTree(screen) {
  const { problem } = screen;
  const lintHoles = (node, value, pos, where) => {
    const parts = holesIn(value, pos);
    for (const p of parts) {
      if (typeof p === 'string') {
        if (p.includes('{{')) problem(pos + value.indexOf(p), `"{{" without a "}}" in ${where}`);
      } else if (!PATH.test(p.path) && !LITERAL.test(p.path)) {
        problem(p.pos, `{{${p.path.slice(0, 60)}}} in ${where} is an expression: only a dotted name works, so compute it in renderVals()`);
      }
    }
    return parts;
  };
  const visit = (node, ancestors) => {
    for (const el of node.children) {
      if (el.type === 'text') { el.parts = lintHoles(el, el.value, el.pos, `the text of <${node.tag}>`); continue; }
      const tag = el.tag, lower = tag.toLowerCase();
      if (lower === 'style' || lower === 'script') {
        if (lower === 'script') problem(el.pos, '<script> inside the template does not run: put the code in the logic class');
        el.children = [];
        continue;
      }
      if (lower === 'iframe' || lower === 'object' || lower === 'embed') problem(el.pos, `<${tag}> is not allowed`);
      for (const a of el.attrs) {
        a.parts = lintHoles(el, a.value, a.pos, `${a.name} on <${tag}>`);
        a.whole = wholeHole(a.parts);
        if (tag !== 'dc-import' && /^on[a-z]/i.test(a.name) && !INTERACTIVE.has(lower)) problem(a.pos, `${a.name} on <${tag}>: the keyboard cannot reach it. Use a <button>`);
        if (tag !== 'dc-import' && /^on[a-z]/.test(a.name)) screen.warnings.push({ line: screen.lineAt(a.pos), message: `${a.name} on <${tag}>: events are written in camelCase here (onClick)` });
      }
      const need = (name, why = '') => {
        const a = attrOf(el, name);
        if (!a || !a.value.trim()) problem(el.pos, `<${tag}> has no ${name}${why}`);
        return a;
      };
      if (tag === 'sc-if' || tag === 'sc-for') {
        const key = tag === 'sc-if' ? 'value' : 'list';
        const a = need(key);
        if (a?.value.trim() && !a.whole) problem(a.pos, `${key} on <${tag}> must be one hole and nothing else, as in ${key}="{{ name }}"`);
        need(tag === 'sc-if' ? 'hint-placeholder-val' : 'hint-placeholder-count');
        if (tag === 'sc-for') {
          const as = need('as');
          if (as?.value.trim() && !/^[A-Za-z_$][\w$]*$/.test(as.value.trim())) problem(as.pos, `as="${as.value}" on <sc-for> is not a plain name`);
        }
      } else if (/^sc-/.test(tag)) problem(el.pos, `<${tag}> is not a known tag: only sc-if and sc-for exist`);
      if (tag === 'dc-import') {
        const name = need('name');
        need('hint-size', ' (as in hint-size="1066px,320px")');
        if (name?.value.trim() && !fileSet.has(name.value + EXT)) problem(name.pos, `<dc-import name="${name.value}">: there is no ${name.value}${EXT}`);
      }
      const href = attrOf(el, 'href');
      if (href && !href.whole) checkLink(href.value, (m) => problem(href.pos, m));
      if ((lower === 'a' || lower === 'button') && ancestors.includes(lower)) problem(el.pos, `<${tag}> inside another <${tag}>: a browser cannot nest them`);
      visit(el, [...ancestors, lower]);
    }
  };
  visit(screen.tree, []);

  // Screens named in the script, for links in branches that are not on show.
  if (screen.script) {
    const seen = new Set();
    for (const m of screen.script.code.matchAll(/(['"`])(?:\.\/)?([\w-]+\.dc\.html)(?:[?#][^'"`]*)?\1/g)) {
      if (fileSet.has(m[2]) || seen.has(m[2])) continue;
      seen.add(m[2]);
      screen.warnings.push({ line: screen.lineAt(screen.script.pos + m.index), message: `the script names ${m[2]}, which does not exist` });
    }
  }
}

function checkLink(href, report) {
  const target = href.split(/[?#]/)[0].replace(/^\.\//, '');
  if (target.endsWith(EXT) && !fileSet.has(target)) report(`href="${href}": there is no ${target}`);
}

// ---------------------------------------------------------------- running renderVals()

const PRELUDE = `
class DCLogic {
  constructor(props) { this.props = props || {}; this.state = undefined; }
  setState(next) {
    const patch = typeof next === 'function' ? next(this.state || {}, this.props) : next;
    this.state = Object.assign({}, this.state, patch);
  }
  forceUpdate() {}
}`;

/** Returns { vals } or { error: { line, message } }. */
function run(screen, props, state) {
  const noop = () => {};
  const timer = () => 0;
  const sandbox = {
    console: { log: noop, warn: noop, error: noop, info: noop, debug: noop },
    setTimeout: timer, setInterval: timer, requestAnimationFrame: timer, queueMicrotask: noop,
    clearTimeout: noop, clearInterval: noop, cancelAnimationFrame: noop, structuredClone, performance: { now: () => 0 }, URL, URLSearchParams, btoa, atob,
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop }),
  };
  const context = vm.createContext(sandbox);
  const filename = join(project, screen.file);
  // The script starts on the tag's own line, so its line numbers are the file's.
  const lineOffset = screen.lineAt(screen.script.pos) - 1;
  const limits = { timeout: 3000 };
  try {
    vm.runInContext(PRELUDE, context);
    new vm.Script(`${screen.script.code}\n;globalThis.__C = typeof Component === 'undefined' ? null : Component;`, { filename, lineOffset }).runInContext(context, limits);
    if (!sandbox.__C) return { error: { message: 'the script has no "class Component extends DCLogic"' } };
    sandbox.__in = [props, state];
    const vals = vm.runInContext(`(() => {
      const [props, state] = __in;
      const c = new __C(props);
      if (!(c instanceof DCLogic)) throw new Error('Component does not extend DCLogic');
      if (!c.props) c.props = props;
      if (Object.keys(state).length) c.state = Object.assign({}, c.state, state);
      if (typeof c.renderVals !== 'function') throw new Error('Component has no renderVals()');
      return c.renderVals();
    })()`, context, limits);
    if (!vals || typeof vals !== 'object') return { error: { message: 'renderVals() returns nothing' } };
    return { vals };
  } catch (e) {
    const stack = String(e?.stack ?? '');
    const at = stack.indexOf(filename + ':');
    const line = at >= 0 ? parseInt(stack.slice(at + filename.length + 1), 10) : undefined;
    const message = e?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? 'renderVals() does not finish: an endless loop' : `the script fails: ${e?.name ?? 'Error'}: ${e?.message ?? e}`;
    return { error: { line, message } };
  }
}

// ---------------------------------------------------------------- expanding the template

const own = (o, k) => o != null && (typeof o === 'object' || typeof o === 'function') && k in o;

function lookup(path, scope) {
  if (LITERAL.test(path)) return { value: path === 'true' ? true : path === 'false' ? false : /^['"]/.test(path) ? path.slice(1, -1) : Number(path) };
  let value = scope, walked = '';
  for (const key of path.split('.')) {
    const holder = value;
    value = holder == null ? undefined : holder[key];
    if (value === undefined) {
      const owner = walked || 'renderVals()';
      if (holder == null) return { value, why: `${walked} is ${holder}` };
      if (own(holder, key)) return { value, unset: true, why: `${owner} sets ${key} to undefined` };
      const near = nearest(key, holder);
      return { value, why: `${walked ? walked + ' has' : 'renderVals() returns'} no "${key}"${near ? `, did you mean "${near}"?` : ''}` };
    }
    walked = walked ? `${walked}.${key}` : key;
  }
  return { value };
}

function nearest(key, holder) {
  if (typeof holder !== 'object') return null;
  let best = null, bestD = Math.min(3, Math.ceil(key.length / 2));
  for (const k in holder) {
    let row = [...Array(k.length + 1).keys()];
    for (let i = 1; i <= key.length; i++) {
      const next = [i];
      for (let j = 1; j <= k.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (key[i - 1].toLowerCase() === k[j - 1].toLowerCase() ? 0 : 1));
      row = next;
    }
    if (row[k.length] < bestD) { bestD = row[k.length]; best = k; }
  }
  return best;
}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** A value that cannot be shown as text: says what would be printed, or null when it is fine. */
function badOutput(value) {
  if (value === null) return 'null';
  if (typeof value === 'number') return Number.isNaN(value) ? 'NaN' : null;
  if (typeof value === 'function') return 'a function';
  const text = typeof value === 'object' ? String(value) : value;
  if (typeof text !== 'string') return null;
  return /\[object \w+\]/.exec(text)?.[0] ?? /undefined|\bNaN|NaN\b/.exec(text)?.[0] ?? null;
}

/**
 * Expands a screen for one set of props. Problems go to `out.problem(screen, line, message)`.
 * Returns the root nodes: { tag, attrs, classes, children, parent, src, screen } or { text }.
 */
function expand(screen, props, state, out, trail) {
  const result = run(screen, props, state);
  if (result.error) {
    out.problem(screen, result.error.line, result.error.message);
    return null;
  }
  const at = (pos) => screen.lineAt(pos);
  const place = (el, loops) => `<${el.tag}>${loops.length ? `, inside the sc-for as "${loops.at(-1)}"` : ''}`;

  const resolveHole = (hole, scope, el, loops, where) => {
    if (!PATH.test(hole.path) && !LITERAL.test(hole.path)) return { skip: true };
    const r = lookup(hole.path, scope);
    if (r.value === undefined) {
      out.problem(screen, at(hole.pos), `{{${hole.path}}} is undefined in ${where} ${place(el, loops)}: ${r.why}`);
      return { skip: true };
    }
    return r;
  };

  const interpolate = (parts, scope, el, loops, where) => {
    const phrase = where.endsWith(' of') ? where : `${where} of`;
    let text = '';
    for (const p of parts) {
      if (typeof p === 'string') { text += decode(p); continue; }
      const r = resolveHole(p, scope, el, loops, phrase);
      if (r.skip) continue;
      const bad = badOutput(r.value);
      if (bad) {
        out.problem(screen, at(p.pos), `{{${p.path}}} prints ${bad} in ${phrase} ${place(el, loops)}`);
        continue;
      }
      // "null" can be a real word (a database cell, a log line), so in text it is only pointed at.
      if (typeof r.value === 'string' && r.value.trim() !== 'null' && /(?<![\w-])null(?![\w-])/.test(r.value)) {
        const message = `{{${p.path}}} prints null in ${phrase} ${place(el, loops)}`;
        if (/^(?:style|class|href|id|d|points|x|y|width|height)$/.test(where)) out.problem(screen, at(p.pos), message);
        else out.warn(screen, at(p.pos), `${message}: fine if the word is meant`);
      }
      text += r.value;
    }
    return text;
  };

  const walk = (nodes, scope, parent, loops) => {
    const made = [];
    for (const node of nodes) {
      if (node.type === 'text') {
        const text = interpolate(node.parts, scope, parent ?? { tag: 'x-dc' }, loops, 'the text of');
        if (text) made.push({ text, parent });
        continue;
      }
      if (node.tag === 'sc-if') {
        const a = attrOf(node, 'value');
        if (!a?.whole) continue;
        const r = resolveHole(a.whole, scope, node, loops, 'value of');
        if (r.value === 'false') out.warn(screen, at(a.pos), `{{${a.whole.path}}} is the text "false", which counts as true: return a boolean`);
        out.branch?.(screen, at(node.pos), a.whole.path, !!r.value);
        if (!r.skip && r.value) made.push(...walk(node.children, scope, parent, loops));
        continue;
      }
      if (node.tag === 'sc-for') {
        const a = attrOf(node, 'list');
        const as = attrOf(node, 'as')?.value.trim();
        if (!a?.whole || !as) continue;
        const r = resolveHole(a.whole, scope, node, loops, 'list of');
        if (r.skip) continue;
        if (!Array.isArray(r.value)) {
          out.problem(screen, at(a.pos), `{{${a.whole.path}}} in list of <sc-for> is not an array but ${r.value === null ? 'null' : `a ${typeof r.value}`}`);
          continue;
        }
        // Array.from also visits the holes of a sparse array.
        Array.from(r.value).forEach((item, i) => {
          const inner = Object.create(scope, { [as]: { value: item, enumerable: true }, $index: { value: i, enumerable: true } });
          made.push(...walk(node.children, inner, parent, [...loops, as]));
        });
        continue;
      }
      const attrs = {}, positions = {};
      for (const a of node.attrs) {
        if (a.name.startsWith('hint-')) continue;
        positions[a.name] = a.pos;
        const event = /^on[a-z]/i.test(a.name) && node.tag !== 'dc-import';
        if (a.whole) {
          if (OPTIONAL.test(a.name) && PATH.test(a.whole.path)) {
            const v = lookup(a.whole.path, scope);
            if (v.value === null || v.unset) continue;
          }
          const r = resolveHole(a.whole, scope, node, loops, a.name + ' of');
          if (r.skip) { attrs[a.name] = undefined; continue; }
          attrs[a.name] = r.value;
          if (event) {
            if (typeof r.value !== 'function') out.problem(screen, at(a.pos), `{{${a.whole.path}}} in ${a.name} of ${place(node, loops)} is not a function but ${r.value === null ? 'null' : `a ${typeof r.value}`}`);
          } else if (node.tag !== 'dc-import') {
            if (a.name === 'style' && r.value && typeof r.value === 'object') {
              attrs.style = Object.entries(r.value).map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}: ${v}`).join('; ');
            } else attrs[a.name] = typeof r.value === 'boolean' || typeof r.value === 'number' && !Number.isNaN(r.value) ? r.value : interpolate(a.parts, scope, node, loops, a.name).trim();
          }
        } else if (event) {
          out.problem(screen, at(a.pos), `${a.name} on <${node.tag}> is text, not a function: write ${a.name}="{{ name }}"`);
        } else attrs[a.name] = a.bare ? true : interpolate(a.parts, scope, node, loops, a.name);
      }
      const el = { tag: node.tag, attrs, positions, pos: node.pos, screen, parent, children: [] };
      if (node.tag === 'dc-import') {
        const file = attrs.name + EXT;
        if (!fileSet.has(file)) continue;
        const childProps = {};
        for (const [k, v] of Object.entries(attrs)) if (k !== 'name' && v !== undefined) childProps[camel(k)] = v;
        const child = load(file);
        if (trail.includes(file)) { out.problem(screen, at(node.pos), `<dc-import name="${attrs.name}"> imports itself, round and round`); continue; }
        for (const k of Object.keys(childProps)) {
          if (child.props && !(k in child.props)) out.warn(screen, at(node.pos), `<dc-import name="${attrs.name}"> passes ${k}, which ${child.name} does not declare in data-props`);
        }
        if (child.props?.theme && !('theme' in childProps)) out.warn(screen, at(node.pos), `<dc-import name="${attrs.name}"> does not pass theme: it stays in its default theme when this screen is light`);
        if (child.tree && child.script) {
          el.children = expand(child, childProps, {}, out, [...trail, file]) ?? [];
          for (const c of el.children) c.parent = el;
        } else out.problem(screen, at(node.pos), `<dc-import name="${attrs.name}">: ${file} cannot be read, check it first`);
        made.push(el);
        continue;
      }
      el.classes = new Set(String(attrs.class ?? '').split(/\s+/).filter(Boolean));
      const style = declarations(String(attrs.style ?? ''));
      const seen = {};
      for (const h of screen.hiders) if (h.match(el)) Object.assign(seen, h.effect);
      Object.assign(seen, visibility(style));
      el.style = style;
      el.gone = !!(seen.none || seen.invisible) || (attrs.hidden !== undefined && attrs.hidden !== false);
      el.unseen = el.gone || !!(seen.faded || seen.clipped);
      el.children = walk(node.children, scope, el, loops);
      made.push(el);
    }
    return made;
  };
  return walk(screen.tree.children, result.vals, null, []);
}

// ---------------------------------------------------------------- reading the expanded tree

function accessibility(nodes, problem) {
  const name = (el) => el.children.some((c) => {
    if (c.text !== undefined) return /\S/.test(c.text);
    if (c.gone || String(c.attrs.hidden) === 'true' || String(c.attrs['aria-hidden']) === 'true') return false;
    return labelled(c) || (c.tag === 'img' && !!c.attrs.alt) || name(c);
  });
  const labelled = (el) => [el.attrs['aria-label'], el.attrs['aria-labelledby']].some((v) => typeof v === 'string' && v.trim());
  const labels = new Set();
  const gather = (list) => {
    for (const el of list) {
      if (el.text !== undefined) continue;
      if (el.tag === 'label' && el.attrs.for) labels.add(String(el.attrs.for));
      gather(el.children);
    }
  };
  gather(nodes);
  const visit = (list, inLabel) => {
    for (const el of list) {
      if (el.text !== undefined) continue;
      const say = (message, attr) => problem(el.screen, el.screen.lineAt(el.positions[attr] ?? el.pos), message);
      if (el.tag === 'button' || el.tag === 'a') {
        if (!labelled(el) && !name(el)) say(`<${el.tag}> has no text and no aria-label`);
      } else if ((el.tag === 'input' && el.attrs.type !== 'hidden') || el.tag === 'select' || el.tag === 'textarea') {
        if (!inLabel && !labelled(el) && !labels.has(String(el.attrs.id))) say(`<${el.tag}> has no aria-label and no <label>`);
      }
      if (el.tag === 'a') {
        const { href } = el.attrs;
        // An href that did not resolve is already reported as such.
        if (!('href' in el.attrs)) say('<a> has no href: use a <button> for an action');
        else if (typeof href === 'string') {
          if (!href.trim()) say('<a> has an empty href', 'href');
          else checkLink(href, (m) => say(m, 'href'));
        }
      }
      visit(el.children, inLabel || el.tag === 'label');
    }
  };
  visit(nodes, false);
}

const stripUrls = (v) => v.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/gi, (m) => ' '.repeat(m.length));

/** Words count what is seen, imports included. Colours and sizes count this screen's own source only. */
function measure(screen, nodes) {
  const hex = [], sizes = [];
  let words = 0;
  const hexes = (value, pos) => { for (const m of stripUrls(value).matchAll(HEX)) hex.push({ value: m[0].toLowerCase(), line: screen.lineAt(pos) }); };
  const size = (prop, value, pos) => {
    let v = value;
    if (prop === 'font') v = /(?:^|\s)([\d.]+(?:px|em|rem|pt|%))/.exec(value)?.[1] ?? '';
    else if (prop !== 'font-size') return;
    if (!/\d/.test(v) || /^var\(\s*--[\w-]+\s*\)$/.test(v)) return;
    const px = /^([\d.]+)(?:px)?$/.exec(v);
    if (!px || !SCALE.has(Number(px[1]))) sizes.push({ value: px ? `${Number(px[1])}px` : v, line: screen.lineAt(pos) });
  };
  for (const r of screen.rules) {
    const tokens = !r.media && r.selector.split(',').every((s) => /^\.ide(?:\[data-theme[^\]]*\])?$/.test(s.trim()));
    for (const d of declarations(r.body)) {
      if (!tokens) hexes(d.value, r.bodyPos + d.offset);
      size(d.prop, d.value, r.bodyPos + d.offset);
    }
  }
  const visit = (list, unseen) => {
    for (const el of list) {
      if (el.text !== undefined) {
        if (!unseen) words += el.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
        continue;
      }
      if (el.screen === screen && el.style) {
        const pos = el.positions.style ?? el.pos;
        for (const d of el.style) { hexes(d.value, pos); size(d.prop, d.value, pos); }
        for (const a of ['fill', 'stroke', 'stop-color', 'font-size']) {
          if (el.attrs[a] === undefined) continue;
          if (a === 'font-size') size(a, String(el.attrs[a]), el.positions[a]);
          else hexes(String(el.attrs[a]), el.positions[a]);
        }
      }
      const shut = el.tag === 'details' && (el.attrs.open === undefined || el.attrs.open === false);
      const off = unseen || el.unseen || (el.tag === 'title' && el.parent?.tag === 'svg');
      if (shut) for (const c of el.children) visit([c], off || c.tag !== 'summary');
      else visit(el.children, off);
    }
  };
  visit(nodes, false);
  return { words, hex, sizes };
}

function tally(uses) {
  const by = new Map();
  for (const u of uses) {
    const e = by.get(u.value) ?? { value: u.value, count: 0, line: u.line };
    e.count++;
    e.line = Math.min(e.line, u.line);
    by.set(u.value, e);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.line - b.line);
}

// ---------------------------------------------------------------- one screen

const rootOf = (screen) => screen.tree?.children.find((n) => n.type === 'element' && n.tag !== 'style');
const heightOf = (root) => {
  const decls = declarations(String(root?.attrs.style ?? ''));
  const v = (decls.findLast((d) => d.prop === 'min-height') ?? decls.findLast((d) => d.prop === 'height'))?.value;
  return /^[\d.]+px$/.test(v ?? '') ? parseFloat(v) : v;
};

/** Collects messages, folding repeats (a loop says the same thing once per row). */
function collector(home) {
  const map = new Map();
  return {
    map,
    add(screen, line, message, tag) {
      const inside = screen === home ? '' : `${screen.file}:${line ?? '?'} (imported): `;
      const key = `${screen.file}|${line}|${message}`;
      const e = map.get(key);
      if (e) e.count++;
      else map.set(key, { line: screen === home ? line : undefined, message: inside + message, count: 1, ...(tag && { tag }) });
    },
    list: () => [...map.values()].sort((a, b) => (a.line ?? 0) - (b.line ?? 0)),
  };
}

function checkScreen(file) {
  const screen = load(file);
  const problems = collector(screen), warnings = collector(screen);
  for (const p of screen.problems) problems.add(screen, p.line, p.message);
  for (const w of screen.warnings) warnings.add(screen, w.line, w.message);
  const counted = opts.strict ? problems : warnings;
  const report = { name: screen.name, words: 0, hex: 0, offscale: 0, sizes: [], light: 'none', notRendered: [] };
  const branches = new Map();

  const pass = (props, tag) => {
    const fresh = tag ? collector(screen) : problems;
    const out = {
      problem: (s, line, m) => fresh.add(s, line, m),
      warn: (s, line, m) => { if (!tag) warnings.add(s, line, m); },
      branch: tag ? null : (s, line, value, open) => {
        if (s !== screen) return;
        const key = `${line}|${value}`;
        branches.set(key, { line, value, open: open || !!branches.get(key)?.open });
      },
    };
    const nodes = expand(screen, props, opts.state, out, [file]);
    if (nodes) accessibility(nodes, out.problem);
    if (tag) {
      for (const [key, p] of fresh.map) if (!problems.map.has(key)) problems.map.set(key, { ...p, message: `${p.message} (light theme only)` });
    }
    return { nodes, failed: fresh.map.size };
  };

  const themed = !!screen.props?.theme;
  if (screen.tree && screen.script) {
    const { nodes } = pass(opts.props);
    if (nodes) {
      const m = measure(screen, nodes);
      Object.assign(report, { words: m.words, hex: m.hex.length, offscale: m.sizes.length, sizes: tally(m.sizes) });
      report.root = nodes.find((n) => n.tag && n.tag !== 'dc-import');
      if (m.hex.length) {
        const t = tally(m.hex);
        counted.add(screen, undefined, `${m.hex.length} hex colours outside the token block (${t.length} different): ${t.slice(0, 6).map((h) => `${h.value} ×${h.count} from line ${h.line}`).join(', ')}${t.length > 6 ? ', …' : ''}`);
      }
      if (m.sizes.length) counted.add(screen, undefined, `${m.sizes.length} font sizes off the scale 11, 12, 13, 15: ${report.sizes.map((s) => `${s.value} ×${s.count} from line ${s.line}`).join(', ')}`);
    }
    if (themed) {
      const light = pass({ ...opts.props, theme: LIGHT }, 'light');
      report.light = light.failed || !light.nodes ? 'fails' : 'ok';
      const shown = light.nodes?.find((n) => n.tag)?.attrs['data-theme'];
      if (typeof shown === 'string' && shown !== 'light') counted.add(screen, undefined, `with theme "${LIGHT}" the root still says data-theme="${shown}", so light is never drawn`);
    }
  }
  report.notRendered = [...branches.values()].filter((b) => !b.open).map(({ line, value }) => ({ line, value }));
  const missing = [];
  const root = rootOf(screen);
  if (root && !attrOf(root, 'data-theme')) missing.push('the root element has no data-theme');
  if (screen.props && !themed) missing.push('data-props declares no theme, so light was not checked');
  if (missing.length) counted.add(screen, root ? screen.lineAt(root.pos) : undefined, missing.join('; '));

  report.height = heightOf(report.root);
  const preview = screen.props?.$preview;
  if (root && report.root && preview && report.height !== preview.height) {
    problems.add(screen, screen.lineAt(root.pos), `the root's min-height is ${report.height ?? 'not set'}${typeof report.height === 'number' ? 'px' : ''} but $preview says ${preview.height}`);
  }
  delete report.root;
  report.problems = problems.list();
  report.warnings = warnings.list();
  return report;
}

// ---------------------------------------------------------------- the canvas

function checkCanvas() {
  const problems = [];
  const say = (message) => problems.push({ message, count: 1 });
  let canvas;
  try { canvas = JSON.parse(readFileSync(join(project, 'canvas.json'), 'utf8')); } catch (e) {
    say(`canvas.json cannot be read: ${e.message}`);
    return problems;
  }
  const boards = canvas.boards ?? {}, order = canvas.order ?? [], notes = canvas.notes ?? {};
  const pages = new Set((canvas.pages ?? []).map((p) => p.id));
  for (const f of files) {
    if (!boards[f]) say(`${f} has no entry in "boards"`);
    if (!order.includes(f)) say(`${f} is not in "order"`);
  }
  for (const f of Object.keys(boards)) if (!fileSet.has(f)) say(`"boards" names ${f}, which does not exist`);
  for (const f of order) if (!fileSet.has(f)) say(`"order" names ${f}, which does not exist`);
  for (const f of new Set(order.filter((f, i) => order.indexOf(f) !== i))) say(`"order" names ${f} twice`);

  const frames = Object.entries(boards);
  for (const [f, b] of frames) {
    const bad = ['x', 'y', 'w', 'h'].filter((k) => !Number.isFinite(b[k]));
    if (bad.length) say(`${f}: its board has no number for ${bad.join(', ')}`);
    if (pages.size && !pages.has(b.page)) say(`${f}: its board is on page "${b.page}", which does not exist`);
    // The root's min-height is held to $preview in the screen itself, so this covers both.
    const p = fileSet.has(f) ? load(f).props?.$preview : null;
    if (p && (p.width !== b.w || p.height !== b.h)) say(`${f}: $preview is ${p.width}×${p.height} but its board is ${b.w}×${b.h}`);
  }
  for (let i = 0; i < frames.length; i++) {
    for (let j = i + 1; j < frames.length; j++) {
      const [f, a] = frames[i], [g, b] = frames[j];
      if (a.page === b.page && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        say(`${f} and ${g} overlap by ${Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)}×${Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)} px`);
      }
    }
  }
  for (const [id, n] of Object.entries(notes)) {
    if (!/^title/.test(n.kind ?? '')) continue;
    const width = n.maxW ?? n.w ?? Infinity;
    const label = `the title "${n.text}" (${id}, y ${n.y})`;
    const across = frames.filter(([, b]) => b.page === n.page && b.x < n.x + width && n.x < b.x + b.w);
    const on = across.find(([, b]) => b.y <= n.y && n.y < b.y + b.h);
    if (on) say(`${label} lies on ${on[0]}, which ends at y ${on[1].y + on[1].h}`);
    const below = across.filter(([, b]) => b.y > n.y).sort((a, b) => a[1].y - b[1].y)[0];
    if (below && below[1].y - n.y < TITLE_GAP) say(`${label} is ${below[1].y - n.y} px above ${below[0]}: it needs ${TITLE_GAP}`);
  }
  return problems;
}

// ---------------------------------------------------------------- output

const all = !opts.names.length;
const reports = (all ? files : [...new Set(opts.names)].map((n) => n + EXT)).map(checkScreen);
const canvas = all ? checkCanvas() : [];
const notes = [];
for (const key of Object.keys(opts.state)) {
  const read = new RegExp(`(?<![\\w$])${key.replace(/[$]/g, '\\$&')}(?![\\w$])`);
  if (!reports.some((r) => read.test(load(r.name + EXT).script?.code ?? ''))) notes.push(`--state ${key}: no checked screen reads it`);
}
const sum = (f) => reports.reduce((n, r) => n + f(r), 0);
const totals = {
  screens: reports.length, problems: sum((r) => r.problems.length) + canvas.length, warnings: sum((r) => r.warnings.length),
  words: sum((r) => r.words), hex: sum((r) => r.hex), offscale: sum((r) => r.offscale),
};

if (opts.json) console.log(JSON.stringify({ screens: reports.map((r) => ({ ...r, ok: !r.problems.length })), canvas: all ? { ok: !canvas.length, problems: canvas } : null, notes, totals }, null, 2));
else {
  const pad = Math.max(...reports.map((r) => r.name.length), 6);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const verdict = (n) => (n ? plural(n, 'problem') : 'ok');
  const col = Math.max(...reports.map((r) => verdict(r.problems.length).length));
  for (const r of reports) {
    console.log(`${r.name.padEnd(pad)}  ${verdict(r.problems.length).padEnd(col)}  words ${String(r.words).padEnd(4)}  hex ${String(r.hex).padEnd(3)}  offscale ${String(r.offscale).padEnd(3)}  light ${r.light}`);
  }
  if (all) console.log(`${'Canvas'.padEnd(pad)}  ${verdict(canvas.length)}`);
  console.log(`${plural(totals.screens, 'screen')}, ${plural(totals.problems, 'problem')}, ${plural(totals.warnings, 'warning')}, words ${totals.words}, hex ${totals.hex}, offscale ${totals.offscale}`);
  const print = (title, rows) => {
    if (rows.length) console.log(`\n${title}`);
    for (const [name, m] of rows) console.log(`  ${name}${m.line ? `:${m.line}` : ''}  ${m.message}${m.count > 1 ? ` (×${m.count})` : ''}`);
  };
  print('Problems', [...reports.flatMap((r) => r.problems.map((p) => [r.name, p])), ...canvas.map((p) => ['canvas.json', p])]);
  print('Warnings', [...reports.flatMap((r) => r.warnings.map((w) => [r.name, w])), ...notes.map((message) => ['check', { message }])]);
}
process.exitCode = totals.problems ? 1 : 0;
