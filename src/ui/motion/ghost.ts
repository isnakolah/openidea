import styles from "./motion.module.css";

/**
 * Pictures of things that are on their way or already gone. They are drawn over the page in one layer that takes no
 * clicks, no focus and no place in the accessibility tree.
 */

/** A rectangle in the window; `DOMRect` is one. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a thing stands in the document, so that its picture gets the same styles. */
export interface Place {
  parent: Element | null;
  prev: Element | null;
  next: Element | null;
}

/** A copy of a thing, with the parts of it that were scrolled. */
export interface Look {
  el: HTMLElement;
  scrolled: [el: Element, top: number, left: number][];
}

export interface Ghost {
  /** Cut off at the edge of the scrolling box; fades. */
  box: HTMLElement;
  /** Stands where the thing stood; moves. */
  mover: HTMLElement;
  look: HTMLElement;
  end: () => void;
}

const FOCUSABLE = "a, button, input, textarea, select, summary, [tabindex], [contenteditable]";
const MEDIA = "iframe, object, embed, video, audio";
/** What code and tests find the real things by; no style of a copy depends on it. */
const HOOKS = [
  "data-testid",
  "data-toolwindow",
  "data-factory-board",
  "data-factory-task",
  "data-lane",
  "data-card",
  "data-card-slot",
  "data-task",
  "data-thread",
  "data-question",
  "data-finding",
];
const DROPPED = ["id", "name", "autofocus", "contenteditable", ...HOOKS];
const NAMED = [...DROPPED.map((name) => `[${name}]`), "[data-mo]", FOCUSABLE].join(", ");

function clean(el: Element) {
  for (const name of DROPPED) el.removeAttribute(name);
  for (const { name } of [...el.attributes]) if (name.startsWith("data-mo")) el.removeAttribute(name);
  if (el.matches(FOCUSABLE)) el.setAttribute("tabindex", "-1");
}

/** A copy that shows what `el` shows, and is nothing else: no names, no focus, nothing that loads or plays. */
export function lookOf(el: HTMLElement, scrolled: readonly [index: number, top: number, left: number][] = []): Look {
  const copy = el.cloneNode(true) as HTMLElement;
  const twins = scrolled.length ? copy.getElementsByTagName("*") : null;
  const moved = scrolled.flatMap(([index, top, left]): Look["scrolled"] => {
    const twin = twins?.[index];
    return twin ? [[twin, top, left]] : [];
  });
  const fields = "textarea, input, select";
  const from = [...(el.matches(fields) ? [el] : []), ...el.querySelectorAll(fields)] as HTMLInputElement[];
  const to = [...(copy.matches(fields) ? [copy] : []), ...copy.querySelectorAll(fields)] as HTMLInputElement[];
  from.forEach((field, i) => {
    const twin = to[i];
    if (!twin) return;
    // A copied radio button with the same name would take the mark from the real one.
    twin.removeAttribute("name");
    if (field.type !== "file") twin.value = field.value;
    twin.checked = field.checked;
  });
  clean(copy);
  for (const inner of copy.querySelectorAll(NAMED)) clean(inner);
  for (const inner of copy.querySelectorAll(MEDIA)) inner.remove();
  return { el: copy, scrolled: moved };
}

/** Everything around the thing again, empty and without a box, so that inherited and nested styles still apply. */
function surroundings(place: Place, look: HTMLElement): Element {
  let inner: Element = look;
  const beside = (el: Element | null) => {
    if (!el) return null;
    const twin = el.cloneNode(false) as HTMLElement;
    clean(twin);
    twin.style?.setProperty("display", "none", "important");
    return twin;
  };
  const prev = beside(place.prev);
  const next = beside(place.next);
  for (let at = place.parent; at && at !== at.ownerDocument.body; at = at.parentElement) {
    const twin = at.cloneNode(false) as HTMLElement;
    clean(twin);
    if (twin.style) {
      const type = getComputedStyle(at).getPropertyValue("container-type");
      if (type && type !== "normal") {
        // Rules that ask for the width of this box still find one.
        Object.assign(twin.style, {
          position: "absolute",
          inset: "0 auto auto 0",
          boxSizing: "content-box",
          width: `${innerWidth(at)}px`,
          minWidth: "0",
          maxWidth: "none",
          height: "0",
          minHeight: "0",
          margin: "0",
          border: "0",
          padding: "0",
          overflow: "visible",
          background: "none",
          boxShadow: "none",
          transform: "none",
          opacity: "1",
        });
      } else twin.style.setProperty("display", "contents", "important");
    }
    if (at === place.parent && prev) twin.append(prev);
    twin.append(inner);
    if (at === place.parent && next) twin.append(next);
    inner = twin;
  }
  return inner;
}

function innerWidth(el: Element): number {
  const style = getComputedStyle(el);
  return Math.max(0, el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
}

function layerOf(doc: Document): HTMLElement {
  const there = doc.querySelector<HTMLElement>("[data-mo-layer]");
  if (there) return there;
  const layer = doc.createElement("div");
  layer.className = styles.layer!;
  layer.setAttribute("data-mo-layer", "");
  layer.setAttribute("aria-hidden", "true");
  doc.body.append(layer);
  return layer;
}

/** Keeps the look of a thing where `rect` is, whatever becomes of the thing. */
export function pin(look: HTMLElement, rect: Box) {
  Object.assign(look.style, {
    position: "absolute",
    inset: "0 auto auto 0",
    margin: "0",
    boxSizing: "border-box",
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    minWidth: "0",
    minHeight: "0",
    maxWidth: "none",
    maxHeight: "none",
    transform: "none",
    zIndex: "auto",
  });
}

/** Draws a look at a place in the window. `clip` cuts it off where its scrolling box ends. */
export function ghost(look: Look, place: Place, rect: Box, clip: Box | null, over: boolean): Ghost {
  const doc = look.el.ownerDocument;
  const box = doc.createElement("div");
  box.className = styles.box!;
  if (over) box.dataset.over = "";
  const at = clip ?? { left: 0, top: 0 };
  Object.assign(box.style, { left: `${at.left}px`, top: `${at.top}px` });
  if (clip) Object.assign(box.style, { width: `${clip.width}px`, height: `${clip.height}px`, overflow: "hidden" });
  const mover = doc.createElement("div");
  mover.className = styles.mover!;
  Object.assign(mover.style, {
    left: `${rect.left - at.left}px`,
    top: `${rect.top - at.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  pin(look.el, rect);
  mover.append(surroundings(place, look.el));
  box.append(mover);
  layerOf(doc).append(box);
  for (const [el, top, left] of look.scrolled) {
    el.scrollTop = top;
    el.scrollLeft = left;
  }
  return { box, mover, look: look.el, end: () => box.remove() };
}
