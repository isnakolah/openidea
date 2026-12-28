/**
 * Runs a canvas board. The runtime boards were made for is not in the repository, so this is a small one of our own:
 * holes, `sc-if`, `sc-for`, `dc-import` and the logic class. It draws into the page it is in, because boards measure
 * themselves and look their own elements up.
 */
import type { Board } from "./board.ts";
import { Clock } from "./clock.ts";

export interface Mounted {
  /** The style sheets of every board that is on show, the outer board's first. */
  css(): string[];
  /** Lets the board's time go on. */
  advance(ms: number): void;
  /** A timer waits, so the board may still change by itself. */
  readonly playing: boolean;
  /** Holes that named nothing, each once. */
  readonly unresolved: string[];
  unmount(): void;
}

/** Boards inside boards inside boards: deeper than this is a board that imports itself. */
const DEEPEST = 5;
/** Drawings one change may cause before it counts as one that never ends. */
const MOST_DRAWINGS = 50;
/** Where the parser would move a `<sc-for>` out of a table or a list, it leaves a `<template>` alone. */
const CONTROL = "data-sc";

const CONTROL_TAGS = /<(\/?)(sc-if|sc-for|dc-import)\b/gi;
const LITERAL = /^(?:true|false|null|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*")$/;
/** Style numbers that are no lengths, beside custom properties. */
const PLAIN_NUMBERS = new Set(
  (
    "opacity zIndex flex flexGrow flexShrink order fontWeight lineHeight zoom scale fillOpacity strokeOpacity " +
    "strokeWidth gridRow gridColumn aspectRatio columnCount"
  ).split(" "),
);
/** The names boards use for events, as the browser knows them. Others only lose their `on`. */
const EVENTS: Record<string, string> = { doubleclick: "dblclick", focus: "focusin", blur: "focusout" };

type Scope = Record<string, unknown>;
type Handler = (event: Event) => unknown;
type Props = Record<string, unknown>;

interface Logic {
  props: Props;
  state?: Props;
  renderVals?(): Scope;
  componentDidMount?(): void;
  componentDidUpdate?(props: Props, state: Props | undefined): void;
  componentWillUnmount?(): void;
}

interface Instance {
  board: Board;
  logic: Logic;
  template: Node;
  /** What the last drawing used, for `componentDidUpdate`. Null before the first. */
  drawn: { props: Props; state: Props | undefined } | null;
}

interface TextPiece {
  key: string;
  text: string;
}
interface ElementPiece {
  key: string;
  tag: string;
  namespace: string | null;
  attributes: Map<string, { namespace: string | null; value: string }>;
  handlers: Map<string, Handler>;
  /** Set on the element itself, since the attribute is only its first value. */
  live: { value?: string; checked?: boolean };
  ref: unknown;
  children: Piece[];
}
type Piece = TextPiece | ElementPiece;

export function mount(host: Element, boards: Record<string, Board>, name: string, props: Props): Mounted {
  const page = host.ownerDocument;
  const instances = new Map<string, Instance>();
  const styles = new Map<string, HTMLStyleElement>();
  const keys = new WeakMap<Node, string>();
  const pieces = new WeakMap<Element, ElementPiece>();
  const unresolved = new Set<string>();
  let dirty = true;
  let drawing = false;
  let gone = false;

  const settle = () => {
    if (drawing || gone) return;
    drawing = true;
    try {
      for (let count = 0; dirty; count++) {
        if (count === MOST_DRAWINGS) throw new Error(`${name} draws itself again without end`);
        dirty = false;
        draw();
      }
    } catch (error) {
      // Whatever still waits must not draw a broken board once more.
      gone = true;
      throw error;
    } finally {
      drawing = false;
    }
  };
  const change = () => {
    dirty = true;
    // Inside a timer or a handler the drawing follows at once. This is for what comes back from a promise.
    queueMicrotask(settle);
  };
  const clock = new Clock(settle);

  class DCLogic implements Logic {
    props: Props;
    state?: Props;
    constructor(given: Props) {
      this.props = given ?? {};
    }
    setState(next: Props | ((state: Props, given: Props) => Props | null) | null): void {
      const patch = typeof next === "function" ? next(this.state ?? {}, this.props) : next;
      if (!patch) return;
      this.state = { ...this.state, ...patch };
      change();
    }
    forceUpdate(): void {
      change();
    }
  }

  function start(board: Board, given: Props): Instance {
    const globals = { DCLogic, ...clock.globals() };
    let logic: Logic;
    try {
      // The logic of a board is code of this repository's own design folder, run in an empty page without a network.
      const build = new Function(
        ...Object.keys(globals),
        `${board.logic}\n;return typeof Component === "undefined" ? DCLogic : Component;`,
      ) as (...values: unknown[]) => new (given: Props) => Logic;
      logic = new (build(...Object.values(globals)))(given);
    } catch (error) {
      throw new Error(`${board.name}: its logic fails: ${messageOf(error)}`, { cause: error });
    }
    // A class that forgets to hand its props on still has them.
    logic.props ??= given;
    return { board, logic, template: parseTemplate(page, board.template), drawn: null };
  }

  /** The pieces of one board. `drew` gets every board that was drawn, inner ones first. */
  function expandBoard(board: Board, given: Props, path: string, depth: number, drew: Map<string, Instance>): Piece[] {
    let instance = instances.get(path);
    if (instance) instance.logic.props = given;
    else instances.set(path, (instance = start(board, given)));
    if (!styles.has(board.name)) {
      const style = page.createElement("style");
      style.textContent = board.css.join("\n");
      page.head.append(style);
      styles.set(board.name, style);
    }
    let values: Scope;
    try {
      values = instance.logic.renderVals?.() ?? {};
    } catch (error) {
      throw new Error(`${board.name}: renderVals() fails: ${messageOf(error)}`, { cause: error });
    }

    const hole = (text: string, scope: Scope): unknown => {
      const value = lookUp(text, scope);
      if (value === undefined && !isNamed(text, scope)) unresolved.add(`${board.name}: {{${text}}}`);
      return value;
    };
    const filled = (text: string, scope: Scope): string =>
      text.replace(/\{\{([\s\S]*?)\}\}/g, (_, path: string) => shown(hole(path.trim(), scope)));

    const walk = (nodes: Iterable<Node>, scope: Scope, at: string): Piece[] => {
      const made: Piece[] = [];
      let index = 0;
      for (const node of nodes) {
        const key = `${at}.${index++}`;
        if (node.nodeType === Node.TEXT_NODE) {
          const text = filled(node.nodeValue ?? "", scope);
          if (text) made.push({ key, text });
        } else if (node.nodeType === Node.ELEMENT_NODE) made.push(...walkElement(node as Element, scope, key));
      }
      return made;
    };

    const walkElement = (node: Element, scope: Scope, key: string): Piece[] => {
      const control = node.getAttribute(CONTROL);
      const value = (attribute: string): unknown => {
        const text = node.getAttribute(attribute) ?? "";
        const whole = wholeHole(text);
        return whole === null ? filled(text, scope) : hole(whole, scope);
      };
      if (control === "sc-if") return value("value") ? walk(insideOf(node), scope, key) : [];
      if (control === "sc-for") {
        const list = value("list");
        const as = node.getAttribute("as")?.trim() ?? "item";
        if (list === undefined || list === null) return [];
        if (!Array.isArray(list)) throw new Error(`${board.name}: the list of <sc-for as="${as}"> is not a list`);
        return list.flatMap((item: unknown, $index) => {
          const inner = Object.assign(Object.create(scope) as Scope, { [as]: item, $index });
          return walk(insideOf(node), inner, `${key}[${$index}]`);
        });
      }
      if (control === "dc-import") {
        const wanted = String(value("name"));
        const inner = boards[wanted];
        if (!inner) throw new Error(`${board.name} shows ${wanted}, which is not in the folder`);
        if (depth === DEEPEST) throw new Error(`${board.name} shows ${wanted} more than ${DEEPEST} boards deep`);
        const handed: Props = {};
        for (const { name: attribute } of node.attributes) {
          if (attribute === "name" || attribute === CONTROL || attribute.startsWith("hint-")) continue;
          handed[propName(attribute, inner)] = value(attribute);
        }
        // An inner board that has a theme of its own follows the outer one when nothing else is said.
        if ("theme" in inner.switches && props.theme !== undefined) handed.theme ??= props.theme;
        return expandBoard(inner, handed, `${key}/${wanted}`, depth + 1, drew);
      }
      const piece: ElementPiece = {
        key,
        tag: node.localName,
        namespace: node.namespaceURI,
        attributes: new Map(),
        handlers: new Map(),
        live: {},
        ref: null,
        children: [],
      };
      for (const attribute of node.attributes) {
        const { name: called, namespaceURI: namespace } = attribute;
        if (called.startsWith("hint-")) continue;
        const given = value(called);
        if (called === "ref") piece.ref = given;
        else if (/^on[a-z]/.test(called)) {
          if (typeof given === "function") piece.handlers.set(eventName(called, node), given as Handler);
        } else {
          const text = called === "style" ? styleText(given) : attributeText(called, given);
          if (text !== null) piece.attributes.set(called, { namespace, value: text });
          if (called === "value" && /^(?:input|textarea|select)$/.test(node.localName)) piece.live.value = shown(given);
          if (called === "checked") piece.live.checked = text !== null;
        }
      }
      piece.children = walk(insideOf(node), scope, key);
      return [piece];
    };

    const made = walk(insideOf(instance.template), values, path);
    drew.set(path, instance);
    return made;
  }

  function draw(): void {
    const drew = new Map<string, Instance>();
    const outer = boards[name];
    if (!outer) throw new Error(`There is no board ${name}`);
    const wanted = expandBoard(outer, props, name, 1, drew);
    for (const [path, instance] of instances) {
      if (drew.has(path)) continue;
      instance.logic.componentWillUnmount?.();
      instances.delete(path);
    }
    patch(host, wanted);
    for (const instance of drew.values()) {
      const { logic, drawn } = instance;
      instance.drawn = { props: logic.props, state: logic.state };
      if (drawn) logic.componentDidUpdate?.(drawn.props, drawn.state);
      else logic.componentDidMount?.();
    }
  }

  /** Makes the children of `parent` what is wanted and keeps the elements that stay, with their focus and scrolling. */
  function patch(parent: Element, wanted: Piece[]): void {
    const kept = new Set(wanted.map((piece) => piece.key));
    const had = new Map<string, Node>();
    for (const node of [...parent.childNodes]) {
      const key = keys.get(node);
      if (key !== undefined && kept.has(key)) had.set(key, node);
      else node.remove();
    }
    let at = parent.firstChild;
    for (const piece of wanted) {
      const node = had.get(piece.key) ?? create(piece);
      if (node === at) at = at.nextSibling;
      else parent.insertBefore(node, at);
      if ("text" in piece) {
        if (node.nodeValue !== piece.text) node.nodeValue = piece.text;
      } else update(node as Element, piece);
    }
  }

  function create(piece: Piece): Node {
    const node = "text" in piece ? page.createTextNode(piece.text) : page.createElementNS(piece.namespace, piece.tag);
    keys.set(node, piece.key);
    return node;
  }

  function update(element: Element, piece: ElementPiece): void {
    const before = pieces.get(element);
    pieces.set(element, piece);
    for (const called of before?.attributes.keys() ?? []) {
      if (!piece.attributes.has(called)) element.removeAttribute(called);
    }
    for (const [called, { namespace, value }] of piece.attributes) {
      if (before?.attributes.get(called)?.value !== value) element.setAttributeNS(namespace, called, value);
    }
    for (const type of piece.handlers.keys()) {
      if (before?.handlers.has(type)) continue;
      element.addEventListener(type, (event) => {
        pieces.get(element)?.handlers.get(type)?.(event);
        settle();
      });
    }
    patch(element, piece.children);
    // After the children: a select has its options by then.
    const field = element as HTMLInputElement;
    if (piece.live.value !== undefined && field.value !== piece.live.value) field.value = piece.live.value;
    if (piece.live.checked !== undefined) field.checked = piece.live.checked;
    if (typeof piece.ref === "function") (piece.ref as (target: Element) => void)(element);
    else if (piece.ref && typeof piece.ref === "object") (piece.ref as { current: Element }).current = element;
  }

  settle();
  return {
    css: () => [...styles.keys()].flatMap((shownBoard) => boards[shownBoard]?.css ?? []),
    advance: (ms) => clock.advance(ms),
    get playing() {
      return clock.waiting;
    },
    get unresolved() {
      return [...unresolved];
    },
    unmount() {
      for (const { logic } of instances.values()) logic.componentWillUnmount?.();
      gone = true;
      host.replaceChildren();
      for (const style of styles.values()) style.remove();
    },
  };
}

/** Clicks what has these words. Inner elements come last, so the innermost wins. */
export function press(host: Element, words: string): void {
  const plain = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();
  const says = (element: Element) =>
    plain(element.getAttribute("aria-label")) === words || plain(element.textContent) === words;
  const found = [...host.querySelectorAll<HTMLElement>("*")].findLast(says);
  if (!found) throw new Error(`nothing says “${words}”`);
  found.click();
}

function parseTemplate(page: Document, markup: string): Node {
  const template = page.createElement("template");
  template.innerHTML = markup.replace(CONTROL_TAGS, (_, slash: string, tag: string) =>
    slash ? "</template" : `<template ${CONTROL}="${tag.toLowerCase()}"`,
  );
  return template;
}

/** In HTML a template keeps its children in `content`; inside an SVG it is an element like others. */
const insideOf = (node: Node): NodeListOf<ChildNode> =>
  "content" in node ? (node as HTMLTemplateElement).content.childNodes : node.childNodes;

/** The path when the text is one hole and nothing else, so that its value stays what it is. */
const wholeHole = (text: string): string | null => /^\s*\{\{([^{}]*)\}\}\s*$/.exec(text)?.[1]?.trim() ?? null;

function lookUp(path: string, scope: Scope): unknown {
  if (LITERAL.test(path)) return /^['"]/.test(path) ? path.slice(1, -1) : (JSON.parse(path) as unknown);
  return path
    .split(".")
    .reduce<unknown>((from, key) => (from === null || from === undefined ? undefined : (from as Scope)[key]), scope);
}

/** Whether something was said for a path, even if that is nothing: boards leave attributes off that way. */
function isNamed(path: string, scope: Scope): boolean {
  const end = path.lastIndexOf(".");
  const owner = end < 0 ? scope : lookUp(path.slice(0, end), scope);
  return typeof owner === "object" && owner !== null && path.slice(end + 1) in owner;
}

/** A value as text. Yes, no and nothing are not shown. */
function shown(value: unknown): string {
  if (Array.isArray(value)) return value.map(shown).join("");
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** The attribute for a value; null leaves it out. */
function attributeText(name: string, value: unknown): string | null {
  if (value === null || value === undefined || typeof value === "function") return null;
  if (typeof value === "boolean") {
    if (/^(?:aria-|data-)/.test(name)) return String(value);
    return value ? "" : null;
  }
  return shown(value);
}

function styleText(value: unknown): string | null {
  if (!value || typeof value !== "object") return attributeText("style", value);
  return Object.entries(value)
    .filter(([, part]) => part !== null && part !== undefined && part !== false)
    .map(([name, part]) => {
      const property = name.startsWith("--") ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      const isLength = typeof part === "number" && part !== 0 && !name.startsWith("--") && !PLAIN_NUMBERS.has(name);
      return `${property}: ${String(part)}${isLength ? "px" : ""}`;
    })
    .join("; ");
}

/** The parser writes attribute names small; the board that is shown knows how it spells its own. */
function propName(attribute: string, board: Board): string {
  const plain = attribute.replaceAll("-", "").toLowerCase();
  const declared = Object.keys(board.switches).find((name) => name.toLowerCase() === plain);
  return declared ?? attribute.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function eventName(attribute: string, element: Element): string {
  const type = attribute.slice(2).toLowerCase();
  const isTyped =
    element.localName === "textarea" ||
    (element.localName === "input" && !/^(?:checkbox|radio)$/.test(element.getAttribute("type") ?? ""));
  // While typing, boards expect their change handler at every letter.
  if (type === "change" && isTyped) return "input";
  return EVENTS[type] ?? type;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
