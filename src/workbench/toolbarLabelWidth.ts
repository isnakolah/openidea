import { useLayoutEffect } from "react";

const widthProperty = "--toolbar-label-width";
const fitAttribute = "data-toolbar-fit";
/**
 * What a bar that is too narrow gives up, in this order (TitleBar.module.css); each step keeps those before it:
 * 1 fixed boxes are as wide as their content, 2 what else runs and the port go, 3 arrows and air go,
 * 4 the names of the project, branch and conversation go, 5 the other names go and buttons get small,
 * 6 the conversations' counts go, 7 the conversations' control goes (the Agents window has it all). No button
 * leaves before all names have.
 */
const FIT_STEPS = 7;
/** A name with less than this, in em, says nothing: the next thing goes instead. */
const READABLE = 5;

/** Short labels keep their full width. Divide the remaining space between the longer ones. */
function labelLimit(widths: number[], available: number): number | undefined {
  widths.sort((a, b) => a - b);
  for (const [index, width] of widths.entries()) {
    const limit = Math.max(0, Math.floor(available / (widths.length - index)));
    if (width > limit) return limit;
    available -= width;
  }
}

const pixels = (value: string) => Number.parseFloat(value) || 0;

const clips = (style: CSSStyleDeclaration) => !["", "visible"].includes(style.overflowX);

function toolbarSpace(toolbar: HTMLElement) {
  const children = Array.from(toolbar.children).filter((child) => child.getClientRects().length > 0);
  const labels = Array.from(toolbar.querySelectorAll<HTMLElement>("[data-toolbar-label]")).filter(
    (label) => label.getClientRects().length > 0,
  );
  const style = getComputedStyle(toolbar);
  const padding = pixels(style.paddingLeft) + pixels(style.paddingRight);
  const gaps = Math.max(0, children.length - 1) * pixels(style.columnGap);
  let menuWidth = 0;
  let menuLeast = 0;
  const occupied = children.reduce((sum, child) => {
    const childStyle = getComputedStyle(child);
    const margins = pixels(childStyle.marginLeft) + pixels(childStyle.marginRight);
    if (child.hasAttribute("data-toolbar-spacer")) return sum + margins + pixels(childStyle.minWidth);
    if (child.hasAttribute("data-toolbar-menu")) {
      // Only charge the labels for the rendered titles, not the squeezed slot or the hidden full copy.
      menuLeast = pixels(childStyle.minWidth);
      menuWidth = child.querySelector('[role="menubar"]')?.getBoundingClientRect().width ?? 0;
      return sum + margins;
    }
    // A squeezed item still needs its content width unless it clips the overflow.
    const width = Math.max(child.getBoundingClientRect().width, clips(childStyle) ? 0 : child.scrollWidth);
    return sum + width + margins;
  }, 0);
  const labelWidth = labels.reduce((sum, label) => sum + label.getBoundingClientRect().width, 0);
  const available = toolbar.clientWidth - padding - gaps - occupied + labelWidth;
  // A bar short of room has no fixed boxes any more.
  const boxes = !toolbar.hasAttribute(fitAttribute);
  /** The least each label has to have for the bar to be right as it is. */
  const least: number[] = [];
  const fontSize = pixels(style.fontSize);
  const preferredWidths = labels.map((label) => {
    const max = Number.parseFloat(getComputedStyle(label).getPropertyValue("--toolbar-label-max"));
    const localMax = Number.isNaN(max) ? Infinity : max;
    // A fixed-width label wants that width whatever its text is; its scrollWidth is only what it has now.
    const fixed = boxes && label.dataset.toolbarLabel === "fixed";
    const width = fixed && localMax < Infinity ? localMax : Math.min(label.scrollWidth, localMax);
    // Cutting the name in a fixed box makes no room: its box has to go first.
    least.push(fixed ? width : Math.min(width, READABLE * fontSize));
    return width;
  });
  return { available, menuWidth, menuLeast, least, preferredWidths, fontSize };
}

/** Fit the menu independently of the previous label cap. Keep up to 8em of each
 * label readable, then let labels share whatever the visible titles leave. */
export function toolbarMenuWidth(toolbar: HTMLElement) {
  const { available, preferredWidths, fontSize } = toolbarSpace(toolbar);
  return available - preferredWidths.reduce((sum, width) => sum + Math.min(width, 8 * fontSize), 0);
}

/** Per toolbar: the cap it had before the current one, at the toolbar width it was set at. */
const previousCaps = new WeakMap<HTMLElement, { width: number; value: string }>();

/** Gives up as little as leaves the names readable. Always tried from the start, so a width has one answer. */
function fitToolbar(toolbar: HTMLElement) {
  const cap = toolbar.style.getPropertyValue(widthProperty);
  // A cap from another width would count as what the names want.
  toolbar.style.removeProperty(widthProperty);
  for (let step = 0; step <= FIT_STEPS; step++) {
    if (step === 0) toolbar.removeAttribute(fitAttribute);
    else toolbar.setAttribute(fitAttribute, Array.from({ length: step }, (_, i) => i + 1).join(" "));
    const { available, menuLeast, least } = toolbarSpace(toolbar);
    if (available - menuLeast >= least.reduce((sum, width) => sum + width, 0)) break;
  }
  if (cap) toolbar.style.setProperty(widthProperty, cap);
}

/** `fits`: the bar gives things up step by step (`data-toolbar-fit`) before its names are cut to nothing. */
export function measureLabelWidth(toolbar: HTMLElement, fits = false) {
  const width = toolbar.clientWidth;
  if (!width) return;
  if (fits) fitToolbar(toolbar);
  const { available, menuWidth, preferredWidths, fontSize } = toolbarSpace(toolbar);
  const limit = labelLimit(preferredWidths, available - menuWidth);
  // Below one em, the icon and tooltip identify the control more clearly than clipped text.
  let value = limit === undefined ? "" : `${limit < fontSize ? 0 : limit}px`;
  const current = toolbar.style.getPropertyValue(widthProperty);
  if (current === value) return;
  // Capping a label can move the measured widths by a pixel or two (fractional text widths), which
  // asks for the previous cap back: settle on the narrower of the two instead of flipping every frame.
  const previous = previousCaps.get(toolbar);
  if (value && current && previous?.width === width && previous.value === value) {
    value = `${Math.min(pixels(value), pixels(current))}px`;
    if (current === value) return;
  }
  previousCaps.set(toolbar, { width, value: current });
  toolbar.style.setProperty(widthProperty, value);
}

export function useToolbarLabelWidth(toolbar: HTMLElement | null, fits = false) {
  useLayoutEffect(() => {
    if (!toolbar || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measureLabelWidth(toolbar, fits);
      });
    };
    const sizes = new ResizeObserver(schedule);
    const observeEntries = () => {
      sizes.disconnect();
      sizes.observe(toolbar);
      for (const child of toolbar.children) sizes.observe(child);
    };
    // A renamed label can stay the same size while clipped, so watch its text as well.
    const content = new MutationObserver((changes) => {
      if (changes.some((change) => change.target === toolbar)) observeEntries();
      schedule();
    });
    observeEntries();
    content.observe(toolbar, { childList: true, characterData: true, subtree: true });
    // Measure after the first paint: the initial widths can wait one frame, and skipping
    // the synchronous read avoids laying out the whole workbench during start-up.
    schedule();
    return () => {
      sizes.disconnect();
      content.disconnect();
      cancelAnimationFrame(frame);
      toolbar.style.removeProperty(widthProperty);
      toolbar.removeAttribute(fitAttribute);
    };
  }, [toolbar, fits]);
}
