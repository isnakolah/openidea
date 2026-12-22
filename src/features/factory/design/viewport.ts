/** Where the canvas is looked at from: a point on the screen is `canvas point * zoom + offset`. */

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Point, Size {}
export interface View extends Point {
  zoom: number;
}

export const HOME: View = { x: 0, y: 0, zoom: 1 };
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;
const FIT_MARGIN = 48;
/** The steps of Zoom In and Zoom Out. */
const STEPS = [0.05, 0.1, 0.17, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const clampZoom = (zoom: number) => clamp(zoom, MIN_ZOOM, MAX_ZOOM);

export const toScreen = (view: View, p: Point): Point => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y });
export const toCanvas = (view: View, p: Point): Point => ({
  x: (p.x - view.x) / view.zoom,
  y: (p.y - view.y) / view.zoom,
});

export const panBy = (view: View, dx: number, dy: number): View => ({ ...view, x: view.x + dx, y: view.y + dy });

/** Zooms while the canvas point under `at` (on the screen) stays where it is. */
export function zoomAt(view: View, zoom: number, at: Point): View {
  const next = clampZoom(zoom);
  const p = toCanvas(view, at);
  return { zoom: next, x: at.x - p.x * next, y: at.y - p.y * next };
}

/** The next step up (`1`) or down (`-1`) from any zoom. */
export function zoomStep(zoom: number, direction: 1 | -1): number {
  // A zoom that is almost a step counts as that step.
  const near = 1.01;
  return direction > 0
    ? (STEPS.find((s) => s > zoom * near) ?? MAX_ZOOM)
    : (STEPS.findLast((s) => s < zoom / near) ?? MIN_ZOOM);
}

/** The factor of one wheel event: a pinch arrives in small steps, a mouse wheel in notches. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-clamp(pixels, -50, 50) * 0.01);
}

export function boundsOf(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

/** Shows all of `area` in the middle of `screen`, never larger than `max`. */
export function fitTo(area: Rect | null, screen: Size, max = 1): View {
  if (!area || !screen.width || !screen.height) return HOME;
  const zoom = clamp(
    Math.min(
      Math.max(1, screen.width - 2 * FIT_MARGIN) / Math.max(1, area.width),
      Math.max(1, screen.height - 2 * FIT_MARGIN) / Math.max(1, area.height),
    ),
    MIN_ZOOM,
    max,
  );
  return {
    zoom,
    x: (screen.width - area.width * zoom) / 2 - area.x * zoom,
    y: (screen.height - area.height * zoom) / 2 - area.y * zoom,
  };
}

/** A page seen for the first time: as it was laid out when that fits, else all of it. */
export function firstView(area: Rect | null, screen: Size): View {
  if (!area) return HOME;
  const fits =
    area.x >= 0 && area.y >= 0 && area.x + area.width <= screen.width && area.y + area.height <= screen.height;
  return fits ? HOME : fitTo(area, screen);
}

/** The smallest move that brings `area` on screen; the same view when it already is. */
export function reveal(view: View, area: Rect, screen: Size, margin = 24): View {
  const a = toScreen(view, area);
  const shift = (at: number, size: number, room: number) =>
    at < margin || size > room - 2 * margin ? margin - at : Math.min(0, room - margin - (at + size));
  const inside = (at: number, size: number, room: number) => at >= margin && at + size <= room - margin;
  const w = area.width * view.zoom;
  const h = area.height * view.zoom;
  const dx = inside(a.x, w, screen.width) ? 0 : shift(a.x, w, screen.width);
  const dy = inside(a.y, h, screen.height) ? 0 : shift(a.y, h, screen.height);
  return dx || dy ? panBy(view, dx, dy) : view;
}

export const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The canvas area on screen, with half a screen more on every side so panning shows no gaps. */
export function drawnArea(view: View, screen: Size, margin = 0.5): Rect {
  const from = toCanvas(view, { x: -screen.width * margin, y: -screen.height * margin });
  const size = 1 + 2 * margin;
  return { ...from, width: (screen.width * size) / view.zoom, height: (screen.height * size) / view.zoom };
}

/** The rectangle between two corners, in any order. */
export const between = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});
