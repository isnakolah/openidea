/**
 * The quick documentation hover as a card: kind and container, the signature
 * with its types linked, Overview / Parameters / History tabs and a footer with
 * the usage count and the navigation shortcuts (Standard), or just the kind,
 * one signature line and the usage count (Minimal). A link followed inside the
 * card opens the regular documentation view with its history, Back included.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import clsx from "clsx";
import { useStore } from "zustand";
import { IconButton, Kbd, selectableText } from "@/ui";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { dateFormatOptions, formatDay } from "@/platform/dateFormat";
import type { HoverCardStyle } from "@/platform/editorSettings";
import { docLinkHandler, editDocSource, linkSignatureTypes, moveDocPopupToWindow, type HoverDoc } from "./docs";
import { DocView, DomContent } from "./DocView";
import { renderMarkup } from "./markdown";
import { containerOf, kindOf, parametersOf, splitHover, type HoverCommit } from "./hoverParts";
import styles from "./HoverCard.module.css";

/** What the card loads after it opens, so the hover itself is not slower. */
export interface HoverCardSources {
  /** References to the hovered symbol; null when the server can't tell. */
  usages: () => Promise<number | null>;
  /** Commits that touched the declaration; null without VCS or a declaration. */
  history: () => Promise<HoverCommit[] | null>;
  /** Find Usages for the hovered symbol. */
  openUsages: () => void;
}

type Tab = "overview" | "parameters" | "history";
type Loaded<T> = { state: "loading" } | { state: "done"; value: T };

function usagesText(tx: ReturnType<typeof useTx>, n: number): string {
  if (n === 0) return tx("no usages");
  return n === 1 ? tx("1 usage") : tx`${n} usages`;
}

function HoverCardView({ doc, style, sources }: { doc: HoverDoc; style: HoverCardStyle; sources: HoverCardSources }) {
  const tx = useTx();
  const history = useStore(doc);
  const entry = history.entries[0]!;
  const parts = useMemo(
    () => (entry.markup.kind === "markdown" ? splitHover(entry.markup.value) : null),
    [entry.markup.kind, entry.markup.value],
  );
  const kind = useMemo(() => kindOf(parts?.signature ?? null), [parts]);
  const container = useMemo(() => containerOf(parts?.signature ?? null, parts?.body), [parts]);
  const params = useMemo(() => parametersOf(parts?.signature ?? null), [parts]);
  const [tab, setTab] = useState<Tab>("overview");
  const [usages, setUsages] = useState<Loaded<number | null>>({ state: "loading" });
  const [commits, setCommits] = useState<Loaded<HoverCommit[] | null> | null>(null);
  const tabsId = useId();
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    sources.usages().then(
      (value) => live.current && setUsages({ state: "done", value }),
      () => live.current && setUsages({ state: "done", value: null }),
    );
    return () => {
      live.current = false;
    };
  }, [sources]);

  /** History is blamed the first time its tab opens, not with every hover. */
  const selectTab = (next: Tab) => {
    setTab(next);
    if (next !== "history" || commits) return;
    setCommits({ state: "loading" });
    sources.history().then(
      (value) => live.current && setCommits({ state: "done", value }),
      () => live.current && setCommits({ state: "done", value: null }),
    );
  };

  // A followed link, or a hover with no signature to lay out: the regular documentation view.
  if (history.index > 0 || history.entries.length > 1 || !parts?.signature)
    return <DocView host={doc} history={history} themeClasses="" />;

  const minimal = style === "minimal";
  const signature = parts.signature;
  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: tx("Overview") },
    ...(params.length ? [{ id: "parameters" as const, label: tx("Parameters") }] : []),
    { id: "history", label: tx("History") },
  ];
  const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    const i = tabs.findIndex((t) => t.id === tab);
    const next = tabs[(i + (e.key === "ArrowLeft" ? tabs.length - 1 : 1)) % tabs.length]!;
    selectTab(next.id);
    document.getElementById(`${tabsId}-${next.id}`)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "F4" && entry.source && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      void editDocSource(doc);
    }
  };
  const count =
    usages.state === "loading" ? (
      <span className={styles.muted}>{tx("Loading…")}</span>
    ) : usages.value === null ? null : (
      <button type="button" className={styles.link} onClick={sources.openUsages}>
        {usagesText(tx, usages.value)}
      </button>
    );

  return (
    <div className={clsx(styles.card, minimal && styles.minimal)} data-lsp-doc="hover" onKeyDown={onKeyDown}>
      <div className={styles.header}>
        {kind && <span className={styles.kind}>{kind}</span>}
        {container.length > 0 && (
          <span className={styles.container} title={container.join(".")}>
            {container.map((segment, i) => (
              <span key={container.slice(0, i + 1).join(".")} className={styles.segment}>
                {segment}
              </span>
            ))}
          </span>
        )}
        <span className={styles.spacer} />
        {entry.source && (
          <IconButton
            icon="edit"
            size="small"
            title="Edit Source"
            shortcut="F4"
            onClick={() => void editDocSource(doc)}
          />
        )}
        <IconButton
          icon="open-in-tool-window"
          size="small"
          title="Show in Documentation Tool Window"
          shortcut={shortcutLabel("code.quickDocumentation") || undefined}
          onClick={() => moveDocPopupToWindow(doc)}
        />
      </div>

      <DomContent
        className={clsx(styles.signature, selectableText)}
        build={() => {
          const lang = parts.signatureLanguage ?? "";
          const dom = renderMarkup(
            { kind: "markdown", value: `\`\`\`${lang}\n${signature}\n\`\`\`` },
            entry.language,
            docLinkHandler(doc),
          );
          linkSignatureTypes(dom, doc, entry);
          if (minimal) dom.title = signature;
          return dom;
        }}
      />

      {!minimal && (
        <>
          <div role="tablist" aria-label={tx("Documentation sections")} className={styles.tabs} onKeyDown={onTabKey}>
            {tabs.map((t) => (
              <button
                key={t.id}
                id={`${tabsId}-${t.id}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls={`${tabsId}-panel`}
                tabIndex={tab === t.id ? 0 : -1}
                className={styles.tab}
                onClick={() => selectTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div
            id={`${tabsId}-panel`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-${tab}`}
            className={clsx(styles.panel, selectableText)}
          >
            {tab === "overview" &&
              (parts.body ? (
                <DomContent
                  key="overview"
                  className={styles.body}
                  build={() =>
                    renderMarkup({ kind: "markdown", value: parts.body }, entry.language, docLinkHandler(doc))
                  }
                />
              ) : (
                <p className={styles.muted}>{tx("No documentation")}</p>
              ))}
            {tab === "parameters" && (
              <dl className={styles.params}>
                {params.map((p) => (
                  <div key={p.name} className={styles.param}>
                    <dt className={styles.paramName}>{p.name}</dt>
                    <dd className={styles.paramType}>{p.type ?? ""}</dd>
                    <dd className={styles.paramValue}>{p.value ? `= ${p.value}` : ""}</dd>
                  </div>
                ))}
              </dl>
            )}
            {tab === "history" && <HistoryPanel commits={commits} />}
          </div>
        </>
      )}

      <div className={styles.footer}>
        {count}
        <span className={styles.spacer} />
        {minimal ? (
          <span className={styles.hint}>
            <Kbd action="code.quickDocumentation" />
            {tx("more")}
          </span>
        ) : (
          <>
            <ShortcutHint action="navigate.declaration" label={tx("Definition")} />
            <ShortcutHint action="find.usages" label={tx("Usages")} />
            <ShortcutHint action="refactor.rename" label={tx("Rename")} />
          </>
        )}
      </div>
    </div>
  );
}

function ShortcutHint({ action, label }: { action: string; label: string }) {
  if (!shortcutLabel(action)) return null;
  return (
    <span className={styles.hint}>
      <Kbd action={action} />
      {label}
    </span>
  );
}

function HistoryPanel({ commits }: { commits: Loaded<HoverCommit[] | null> | null }) {
  const tx = useTx();
  if (!commits || commits.state === "loading") return <p className={styles.muted}>{tx("Loading…")}</p>;
  if (!commits.value?.length) return <p className={styles.muted}>{tx("No commits")}</p>;
  return (
    <ul className={styles.commits}>
      {commits.value.map((c) => (
        <li key={c.commit} className={styles.commit}>
          <span className={styles.sha}>{c.commit.slice(0, 7)}</span>
          <span className={styles.summary} title={c.summary}>
            {c.summary}
          </span>
          <span className={styles.muted}>
            {c.author}
            {c.timeMs > 0 ? ` · ${formatDay(new Date(c.timeMs), dateFormatOptions(), true)}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Mounts the hover card into its CodeMirror tooltip; returns its unmount. */
export function mountHoverCard(
  el: HTMLElement,
  doc: HoverDoc,
  style: HoverCardStyle,
  sources: HoverCardSources,
): () => void {
  const root = createRoot(el);
  // Render before returning: CodeMirror measures the tooltip right after `create()`.
  flushSync(() => root.render(<HoverCardView doc={doc} style={style} sources={sources} />));
  return () => queueMicrotask(() => root.unmount());
}
