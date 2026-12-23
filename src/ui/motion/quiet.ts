/** When the person's own hand moves things: then nothing else does. */

/** How long after the last key, drag, scroll or resize a change still counts as an answer to it. */
const HOLD_MS = 500;
/** Movement of a pressed pointer before it is a drag. */
const SLOP = 6;

const FIELD = "textarea, input, [contenteditable='true'], [contenteditable='']";
const NOT_TEXT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/;
const SCROLL_KEYS = /^(PageUp|PageDown|Home|End)$/;

let until = 0;
let pressed: { x: number; y: number } | null = null;
const watched = new WeakSet<Window>();
/** Fields the person wrote in and did not empty: when one is empty all the same, its words were sent. */
const written = new WeakSet<Element>();

const busy = () => {
  until = performance.now() + HOLD_MS;
};
const free = () => {
  until = 0;
};

const isTextField = (el: Element) => el.matches(FIELD) && !(el.tagName === "INPUT" && NOT_TEXT.test(typeOf(el)));
const typeOf = (el: Element) => (el as HTMLInputElement).type;

/** What stands in a text field. */
const wordsIn = (el: Element) =>
  el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? (el as HTMLInputElement).value : (el.textContent ?? "");

/** The text fields under `root`, itself included. */
export function textFields(root: Element): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(FIELD)];
  if (root.matches(FIELD)) found.unshift(root as HTMLElement);
  return found.filter(isTextField);
}

/** Whether a field has words that can leave it, or had them until they were sent. */
export const hadWords = (field: Element) => wordsIn(field) !== "" || written.has(field);
export const wordsLeft = (field: Element) => void written.delete(field);

/** Whether the last thing the person did was typing, dragging, scrolling or resizing. */
export const handBusy = () => performance.now() < until;

/** Starts to listen to a window, once. */
export function watchHand(win: Window | null) {
  if (!win || watched.has(win)) return;
  watched.add(win);
  const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) =>
    win.addEventListener(type, run, { capture: true, passive: true });

  on("input", (e) => {
    const el = e.target as Element | null;
    if (!el?.matches) return;
    if (isTextField(el)) {
      busy();
      if (wordsIn(el)) written.add(el);
      else written.delete(el);
    } else if (el.tagName === "INPUT" && typeOf(el) === "range") busy();
  });
  on("keydown", (e) => {
    const el = e.target as Element | null;
    const inText = !!el?.matches && isTextField(el);
    if (!inText && SCROLL_KEYS.test(e.key)) busy();
    // A key that writes is followed by `input`; Enter, Escape, Tab and shortcuts are commands.
    else if (!inText || e.metaKey || e.ctrlKey || /^(Enter|Escape|Tab)$/.test(e.key)) free();
  });
  on("pointerdown", (e) => {
    free();
    pressed = { x: e.clientX, y: e.clientY };
  });
  on("pointermove", (e) => {
    if (!e.buttons || !pressed) return;
    if (Math.abs(e.clientX - pressed.x) + Math.abs(e.clientY - pressed.y) > SLOP) busy();
  });
  on("dragover", busy);
  on("wheel", busy);
  on("touchmove", busy);
  on("resize", busy);
}
