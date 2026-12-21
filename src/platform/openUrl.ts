import { isTauri } from "./ipc";
import { guessOs } from "./osInfo";
import { isWebMode } from "./webBridge";

const OPENABLE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** Plugins and rendered content reach this with arbitrary strings: never hand `file:` or app-launching schemes to the OS. */
export function isOpenable(url: string): boolean {
  if (url !== url.trim()) return false;
  try {
    return OPENABLE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** Opens `url` in the IDE's browser; answers false when it can't show it there. */
export type LinkOpener = (url: string, options: { behind: boolean }) => Promise<boolean>;

let linkOpener: LinkOpener | null = null;

/** The built-in browser takes this window's web links while it can show them; null when it goes. */
export function setLinkOpener(opener: LinkOpener | null) {
  linkOpener = opener;
}

/** A click this recent is the one that opens the link now, after what its handler waited for. */
const CLICK_MS = 1_000;
const NO_KEYS = { mod: false, alt: false, middle: false };
let lastClick = { at: -Infinity, ...NO_KEYS };

function noteClick(e: MouseEvent) {
  const mod = guessOs() === "macos" ? e.metaKey : e.ctrlKey;
  lastClick = {
    at: performance.now(),
    mod,
    alt: e.altKey,
    middle: e.button === 1,
  };
}

export interface OpenLinkOptions {
  /** Links open with ⌘-click (Ctrl elsewhere) here, as in code: that key doesn't open them behind. */
  modClickOpens?: boolean;
}

/** Opens a web or `mailto:` URL with the system handler (the default browser); other schemes are ignored. */
export async function openInDefaultBrowser(url: string): Promise<void> {
  if (!isOpenable(url)) return;
  if (!isTauri() || isWebMode()) {
    window.open(url, "_blank", "noopener");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}

/**
 * Opens a link: a web page in the IDE's browser (⌘-click behind the tab on screen, ⌥-click in the
 * default browser), or in the default browser when this window has none; `mailto:` in its own app.
 */
export async function openExternalUrl(url: string, options: OpenLinkOptions = {}): Promise<void> {
  if (!isOpenable(url)) return;
  const keys = performance.now() - lastClick.at < CLICK_MS ? lastClick : NO_KEYS;
  if (linkOpener && !keys.alt && /^https?:/i.test(url)) {
    const behind = keys.middle || (keys.mod && !options.modClickOpens);
    if (await linkOpener(url, { behind }).catch(() => false)) return;
  }
  await openInDefaultBrowser(url);
}

/** Link targets that load in this window: in the top-level page, `_parent` and `_top` are this window too. */
const THIS_WINDOW_TARGETS = new Set(["", "_self", "_parent", "_top"]);

/**
 * A link no handler took would navigate this window away from the IDE on a click, and open a
 * new webview window on a middle click (`auxclick`), leaving no way back to the workbench. A web
 * or `mailto:` link opens as links do (`openExternalUrl`) instead; a link into the app itself does
 * nothing, except a click on an anchor of this page or a browser-managed download.
 */
export function installLinkClicks(target: Window = window): () => void {
  const pending = new WeakMap<MouseEvent, () => void>();
  const onBubble = (e: MouseEvent) => pending.get(e)?.();
  const onCapture = (e: MouseEvent) => {
    const click = e.type === "click";
    if (e.defaultPrevented || e.button !== (click ? 0 : 1)) return;
    const path = e.composedPath();
    const link = path.find((node) => node instanceof HTMLAnchorElement && node.hasAttribute("href"));
    if (!(link instanceof HTMLAnchorElement)) return;

    // Run after existing listeners on the last node reached, including a node that
    // stops propagation. This lets handlers cancel the link's default action first.
    // A Window capture listener outside the workbench can still bypass this fallback
    // with stopPropagation or stopImmediatePropagation.
    const listeners = new AbortController();
    const cleanup = () => {
      pending.delete(e);
      listeners.abort();
    };
    // Also remove the listeners if an immediate stop kept them from running.
    const timer = setTimeout(cleanup, 0);
    const finish = () => {
      clearTimeout(timer);
      cleanup();
      if (e.defaultPrevented || !link.hasAttribute("href")) return;

      const { location } = target;
      const url = new URL(link.href, location.href);
      const sameOrigin = url.protocol === location.protocol && url.host === location.host;
      // A primary click for a new window uses the webview's new-window handler, which knows the
      // default browser only.
      if (click && !THIS_WINDOW_TARGETS.has(link.target.toLowerCase()) && (sameOrigin || !linkOpener)) return;
      // Browsers can ignore `download` on cross-origin links and navigate instead.
      if (link.hasAttribute("download") && (sameOrigin || url.protocol === "blob:" || url.protocol === "data:")) {
        return;
      }
      if (sameOrigin) {
        const anchor = url.hash !== "" && url.pathname === location.pathname && url.search === location.search;
        if (!(click && anchor)) e.preventDefault();
        return;
      }
      e.preventDefault();
      void openExternalUrl(url.href);
    };
    const onStopped = (event: Event) => {
      if (event === e && e.cancelBubble) finish();
    };
    pending.set(e, finish);
    for (const node of path.slice(0, -1)) {
      node.addEventListener(e.type, onStopped, { signal: listeners.signal });
      node.addEventListener(e.type, onStopped, { capture: true, signal: listeners.signal });
    }
  };
  const clicks = ["pointerdown", "click", "auxclick"] as const;
  for (const type of clicks) target.addEventListener(type, noteClick, { capture: true, passive: true });
  target.addEventListener("click", onCapture, true);
  target.addEventListener("auxclick", onCapture, true);
  target.addEventListener("click", onBubble);
  target.addEventListener("auxclick", onBubble);
  return () => {
    for (const type of clicks) target.removeEventListener(type, noteClick, { capture: true });
    target.removeEventListener("click", onCapture, true);
    target.removeEventListener("auxclick", onCapture, true);
    target.removeEventListener("click", onBubble);
    target.removeEventListener("auxclick", onBubble);
  };
}
