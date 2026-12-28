/** What the converter does inside the page: runs a board in one state, lets it come to rest and cuts it out. */
import { cutOut, settle, type RawPicture } from "../inpage.ts";
import type { Board } from "./board.ts";
import { mount, press } from "./runtime.ts";
import { PLAY_MS, type PlannedState } from "./states.ts";
import { answersOf, parseCss, questionsOf } from "./styles.ts";

export interface DrawRequest {
  boards: Record<string, Board>;
  name: string;
  state: PlannedState;
  size: { width: number; height: number };
  /** A class for the outer element. Boards that have no switch for it turn dark that way. */
  outerClass?: string;
}

export interface Shot {
  html: string;
  pictures: RawPicture[];
  css: string;
  /** Which selectors and `@media` conditions of `css` this drawing uses. */
  used: { selectors: string[]; media: string[] };
  size: { width: number; height: number };
  /** Holes that named nothing. */
  unresolved: string[];
  /** Pictures that did not come, by the last part of their address. */
  missing: string[];
}

/** Boards measure themselves a moment after they start. Less than any of them takes for its first step. */
const REST_MS = 60;

/** One state of a board, or null for "at the end" when nothing plays. */
export async function draw(request: DrawRequest): Promise<Shot | null> {
  const { boards, name, state } = request;
  const host = document.body.appendChild(document.createElement("div"));
  const mounted = mount(host, boards, name, state.props);
  try {
    mounted.advance(REST_MS);
    if (state.atEnd) {
      if (!mounted.playing) return null;
      mounted.advance(PLAY_MS);
    }
    for (const words of state.click ?? []) {
      press(host, words);
      mounted.advance(REST_MS);
    }
    const [only, second] = host.children;
    const root = only && !second ? only : host;
    if (request.outerClass) root.classList.add(request.outerClass);

    const missing = await drawMissingPictures(host);
    await settle({ loading: true });
    keepSpaces(root);
    // A board says how high it is only once it is drawn, and some states are higher than others.
    const height = Math.max(request.size.height, document.documentElement.scrollHeight);
    const size = { width: request.size.width, height: Math.round(height) };
    const { html, pictures } = cutOut(root, { size, keepIds: true });

    const css = mounted.css().join("\n");
    const drawing = new DOMParser().parseFromString(html, "text/html");
    const used = answersOf(questionsOf(parseCss(css)), drawing, (condition) => matchMedia(condition).matches);
    return { html, pictures, css, used, size, unresolved: mounted.unresolved, missing };
  } finally {
    mounted.unmount();
    host.remove();
  }
}

/** A grey box with its words stands where a picture could not be found. */
async function drawMissingPictures(host: Element): Promise<string[]> {
  const missing: string[] = [];
  for (const image of host.querySelectorAll("img")) {
    // Without an address there is nothing to wait for, and nothing was meant to be shown.
    if (!image.getAttribute("src")) continue;
    const decoded = image.decode().then(
      () => true,
      () => false,
    );
    // oxlint-disable-next-line no-await-in-loop -- they load side by side already; this only looks
    if (await decoded) continue;
    missing.push(image.src.split(/[?#]/)[0]!.split("/").at(-1)!);
    const { width, height } = image.getBoundingClientRect();
    const box = document.createElement("div");
    box.className = image.className;
    box.textContent = image.alt || "Picture";
    box.style.cssText = image.style.cssText;
    Object.assign(box.style, {
      display: "grid",
      placeItems: "center",
      overflow: "hidden",
      background: "#7f848e40",
      fontSize: "12px",
      width: `${Math.round(width)}px`,
      height: `${Math.round(height)}px`,
    });
    image.replaceWith(box);
  }
  return missing;
}

/** Marks what shows its blanks and line breaks, such as code: the book closes them up everywhere else. */
function keepSpaces(root: Element): void {
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
    if (!text.some((node) => /^\s|\s$|\s\s|[\n\t]/.test(node.nodeValue ?? ""))) continue;
    if (/^(?:pre|break-spaces)/.test(getComputedStyle(element).whiteSpace)) element.setAttribute("data-keep", "");
  }
}
