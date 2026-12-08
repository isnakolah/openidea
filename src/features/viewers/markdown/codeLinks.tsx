/**
 * Code-symbol links in the Read view: marks the rendered links `symbolLinks.ts` recognises,
 * re-resolves them once when the document opens, and shows how many still match the code.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { tx, useT } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { Icon } from "@/ui";
import type { MarkdownMarkup } from "./render";
import { linkSymbolText, parseSymbolLink, type SymbolLink } from "./symbolLinks";
import { ideResolveDeps, linkKey, resolveSymbolLinks, staleCount, type SymbolResolution } from "./symbolResolve";
import styles from "./Reading.module.css";

const LINK_ATTR = "data-symbol-link";

/** Marks the symbol links under `root` and returns them by key (each anchor carries its key). */
export function markSymbolLinks(root: HTMLElement, docPath: string): Map<string, SymbolLink> {
  const out = new Map<string, SymbolLink>();
  for (const a of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const known = a.getAttribute(LINK_ATTR);
    if (known) {
      const link = parseSymbolLink(docPath, a.getAttribute("href") ?? "", linkSymbolText(a) ?? "", a.dataset.note);
      if (link && linkKey(link) === known) {
        out.set(known, link);
        continue;
      }
    }
    const symbol = linkSymbolText(a);
    const title = a.getAttribute("title") ?? a.dataset.note ?? null;
    const link = symbol ? parseSymbolLink(docPath, a.getAttribute("href") ?? "", symbol, title) : null;
    if (!link) {
      a.removeAttribute(LINK_ATTR);
      continue;
    }
    const key = linkKey(link);
    a.setAttribute(LINK_ATTR, key);
    // The title is the writer's note, shown in the peek; the tooltip says what a click does.
    if (title !== null) a.dataset.note = title;
    a.removeAttribute("title");
    out.set(key, link);
  }
  return out;
}

/** The symbol link an event target is inside, by its key. */
export function symbolLinkAt(target: Element | null): HTMLAnchorElement | null {
  return target?.closest<HTMLAnchorElement>(`a[${LINK_ATTR}]`) ?? null;
}

/** `path` relative to the project root, for tooltips and the peek. */
export function projectRelative(path: string, root: string | null | undefined): string {
  const base = root?.replace(/\/$/, "");
  return base && path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

export interface CodeLinksState {
  links: Map<string, SymbolLink>;
  resolutions: Map<string, SymbolResolution>;
}

const EMPTY: CodeLinksState = { links: new Map(), resolutions: new Map() };

/**
 * The symbol links of the preview in `root` after each render of `markup`, resolved once per
 * link while the view is open. Off (`enabled` false) it leaves the links as ordinary links.
 */
export function useCodeLinks(
  root: RefObject<HTMLElement | null>,
  markup: MarkdownMarkup,
  docPath: string,
  enabled: boolean,
): CodeLinksState {
  const projectRoot = useProject((s) => s.project?.root ?? null);
  const [found, setFound] = useState<{
    markup: MarkdownMarkup;
    links: Map<string, SymbolLink>;
  } | null>(null);
  const [resolutions, setResolutions] = useState<Map<string, SymbolResolution>>(() => new Map());

  useEffect(() => {
    const el = root.current;
    if (!el || !enabled) return;
    // After the render's layout effects have put the blocks in place.
    const frame = requestAnimationFrame(() => setFound({ markup, links: markSymbolLinks(el, docPath) }));
    return () => cancelAnimationFrame(frame);
  }, [root, markup, docPath, enabled]);

  const links = enabled && found ? found.links : EMPTY.links;

  const requested = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!projectRoot || !links.size) return;
    const missing = [...links]
      .filter(([key]) => !requested.current.has(key))
      .map(([key, link]) => {
        requested.current.add(key);
        return link;
      });
    if (!missing.length) return;
    void resolveSymbolLinks(missing, projectRoot, ideResolveDeps).then((resolved) => {
      if (mounted.current) setResolutions((prev) => new Map([...prev, ...resolved]));
    });
  }, [links, projectRoot]);

  // Tooltips and stale marks follow the resolutions.
  useEffect(() => {
    const el = root.current;
    if (!el || !links.size) return;
    for (const a of el.querySelectorAll<HTMLAnchorElement>(`a[${LINK_ATTR}]`)) {
      const key = a.getAttribute(LINK_ATTR)!;
      const link = links.get(key);
      if (!link) continue;
      const r = resolutions.get(key);
      const target = r && r.status !== "stale" ? r : link;
      const location = `${projectRelative(target.path, projectRoot)}:${target.line + 1}`;
      a.toggleAttribute("data-stale", r?.status === "stale");
      a.setAttribute(
        "data-tooltip",
        r?.status === "stale"
          ? tx`${location} — not found in the code now; ⌥-click to peek`
          : link.generated
            ? tx`Generated code; emitted by ${location} — click to open, ⌥-click to peek`
            : tx`${location} — click to open, ⌥-click to peek`,
      );
      a.setAttribute("data-tooltip-verbatim", "");
    }
  }, [root, links, resolutions, projectRoot]);

  return links.size ? { links, resolutions } : EMPTY;
}

/** "Linked to code: 5 symbols in vertical-slice-template, all found · checked when opened". */
export function CodeLinksStatus({ state }: { state: CodeLinksState }) {
  const t = useT();
  const project = useProject((s) => (s.project ? basename(s.project.root) : ""));
  const count = state.links.size;
  if (!count) return null;
  const checked = [...state.links.keys()].every((key) => state.resolutions.has(key));
  const stale = staleCount(state.resolutions.values());
  return (
    <div className={styles.codeLinks} role="status" data-stale={stale > 0 || undefined}>
      <Icon name="code-link" size={14} />
      <span>
        {checked
          ? t("markdown.codeLinks.status", { count, project, stale })
          : t("markdown.codeLinks.checking", { count, project })}
      </span>
    </div>
  );
}
