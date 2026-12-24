/**
 * The master hover card: one component for every hover in the editor, its slots in a
 * fixed order (header, problems, signature, documentation, meta, actions, footer) and
 * each left out when it has nothing to show. Names link: a type in the signature opens
 * its documentation in the card (Back returns), a rule code opens its documentation page,
 * the usage count opens Find Usages and a commit its details. Code keeps the editor
 * scheme's colours; the card's text size follows Settings › Editor › Hover Card.
 */
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import clsx from "clsx";
import { useStore } from "zustand";
import { Icon, IconButton, Kbd, selectableText } from "@/ui";
import { useTx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { shortcutLabel } from "@/platform/keymap";
import { executeAction } from "@/platform/actions";
import { openExternalUrl } from "@/platform/openUrl";
import { editorPrefs, hoverCardSizes, type HoverCardStyle } from "@/platform/editorSettings";
import { useProject } from "@/platform/project";
import {
  docLinkHandler,
  editDocSource,
  hoverDoc,
  linkSignatureTypes,
  moveDocPopupToWindow,
  type HoverDoc,
} from "./docs";
import type { DocEntry } from "./popupStore";
import { DocView, DomContent, useImportStatement } from "./DocView";
import { highlightInto, renderMarkup } from "./markdown";
import { containerOf, kindOf, splitHover, type HoverCommit } from "./hoverParts";
import type { HoverPluginDocs, HoverPluginSection } from "./hoverAppend";
import {
  cleanSignature,
  docSections,
  kindOfTags,
  layoutSignature,
  type DocSections,
  type NamedText,
} from "./hoverSignature";
import {
  layoutType,
  messageParts,
  missingArguments,
  qualifiedNames,
  ruleDocUrl,
  shortTypeNames,
  typeMismatch,
} from "./hoverProblems";
import styles from "./HoverCard.module.css";

/** What the card loads after it opens, so the hover itself is not slower. */
export interface HoverCardSources {
  /** References to the hovered symbol; null when the server can't tell. */
  usages: () => Promise<number | null>;
  /** Commits that touched the declaration; null without VCS or a declaration. */
  history: () => Promise<HoverCommit[] | null>;
  /** Find Usages for the hovered symbol. */
  openUsages: () => void;
  /** Keeps the documentation open in the documentation popup (⌘↓). */
  pin: () => void;
}

export interface HoverCardProblem {
  severity: "error" | "warning" | "info" | "hint";
  message: string;
  /** The producer (`roslyn-language-server`), shown with the rule code. */
  source: string | null;
  code: string | null;
  /** A plugin's own problem: its message only, no rule or fixes. */
  contributed: boolean;
  /** A spelling problem, shown with the typo icon. */
  typo?: boolean;
}

/** The problems' fixes: the server's preferred quick fix, once it named one, and More actions. */
export interface HoverCardActions {
  quickFix: () => Promise<{ title: string; apply: () => void } | null>;
  moreActions: () => void;
}

export interface HoverCardInput {
  /** The quick documentation; null for a hover with problems only. */
  doc: HoverDoc | null;
  /** Documentation that plugins add after the card opened; shown with the hovered entry's documentation. */
  pluginDocs?: HoverPluginDocs | null;
  problems: HoverCardProblem[];
  /** The hovered name, for the header when the documentation does not name it. */
  symbol: string | null;
  /** The file's language, to colour the code in problems. */
  language: string | null;
  style: HoverCardStyle;
  sources: HoverCardSources | null;
  actions: HoverCardActions | null;
  /** Settings › Code Editing › show the producer and rule code under each problem. */
  showSource: boolean;
}

type Loaded<T> = { state: "loading" } | { state: "done"; value: T };

function usagesText(tx: ReturnType<typeof useTx>, n: number): string {
  if (n === 0) return tx("no usages");
  return n === 1 ? tx("1 usage") : tx`${n} usages`;
}

const hasSections = ({ body: _, ...sections }: DocSections) => Object.values(sections).some((s) => !!s?.length);

/** The syntax colour the editor gives a name of this kind. */
function nameColour(kind: string | null): "function" | "type" | "property" | "variable" | "constant" | "plain" {
  if (!kind) return "plain";
  if (kind === "method" || kind === "function") return "function";
  if (kind === "field" || kind === "property" || kind === "event") return "property";
  if (kind === "variable" || kind === "parameter") return "variable";
  if (kind === "constant") return "constant";
  return ["class", "record", "record struct", "struct", "interface", "enum", "trait", "delegate", "type"].includes(kind)
    ? "type"
    : "plain";
}

/** A one-letter kind badge, as the editor's completion and structure icons show it. */
function kindLetter(kind: string | null): string | null {
  if (!kind) return null;
  const letters: Record<string, string> = {
    class: "C",
    record: "R",
    "record struct": "R",
    struct: "S",
    interface: "I",
    enum: "E",
    trait: "T",
    method: "m",
    function: "f",
    field: "f",
    property: "p",
    parameter: "p",
    event: "e",
    constant: "c",
    variable: "v",
    namespace: "N",
    module: "M",
    package: "P",
    delegate: "D",
    type: "T",
  };
  return letters[kind] ?? kind.charAt(0);
}

/** The text and code sizes as custom properties on the card. */
function useSizes(): CSSProperties {
  const fontSize = useProject((s) => s.settings?.editor?.fontSize ?? 13);
  // Re-render as the settings change, so the Settings preview follows every edit.
  useProject((s) => s.settings);
  const codeEditing = editorPrefs().codeEditing;
  const { text, code } = hoverCardSizes(fontSize, codeEditing);
  return {
    "--hc-text": `${text}px`,
    "--hc-code": `${code}px`,
    "--hc-label": `${Math.max(8, text - 1)}px`,
  } as CSSProperties;
}

/** A type in a problem: short names (full on hover) or every namespace, arguments it lacks marked. */
function TypeBlock({
  type,
  full,
  missing,
  language,
}: {
  type: string;
  full: boolean;
  missing: ReadonlySet<string>;
  language: string | null;
}) {
  const names = useMemo(() => qualifiedNames(type), [type]);
  const shown = layoutType(full ? type : shortTypeNames(type), full ? 40 : 56);
  return (
    <DomContent
      key={`${shown}|${full}`}
      className={clsx(styles.code, styles.typeBlock)}
      build={() => {
        const pre = document.createElement("pre");
        const code = pre.appendChild(document.createElement("code"));
        code.textContent = shown;
        // Each name shows its full name on hover; the arguments the other type lacks get a wash.
        // Highlighting replaces the code's children when the grammar is in, so mark them again then.
        const mark = () => markNames(code, names, missing);
        mark();
        void highlightInto(code, shown, language).then(mark);
        return pre;
      }}
    />
  );
}

/** Wraps the names in `code`'s text in spans: their full name as a tooltip, a wash on the missing ones. */
function markNames(code: HTMLElement, names: ReadonlyMap<string, string>, missing: ReadonlySet<string>) {
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const wrap: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if (/[A-Za-z_]/.test(n.nodeValue ?? "") && !(n.parentElement as HTMLElement | null)?.dataset.hcName)
      wrap.push(n as Text);
  for (const node of wrap) {
    const parts = (node.nodeValue ?? "").split(/([A-Za-z_][\w.:]*)/);
    if (parts.length < 2) continue;
    const frag = document.createDocumentFragment();
    for (const part of parts) {
      const name = part.split(/\.|::/).at(-1) ?? part;
      if (!/^[A-Za-z_]/.test(part) || (!names.has(name) && !missing.has(name))) {
        frag.append(part);
        continue;
      }
      const span = document.createElement("span");
      span.textContent = part;
      span.dataset.hcName = "";
      span.title = names.get(name) ?? part;
      if (missing.has(name)) span.className = styles.miss!;
      frag.append(span);
    }
    node.replaceWith(frag);
  }
}

function ProblemMessage({
  problem,
  full,
  language,
}: {
  problem: HoverCardProblem;
  full: boolean;
  language: string | null;
}) {
  const tx = useTx();
  const mismatch = useMemo(() => typeMismatch(problem.message), [problem.message]);
  if (mismatch) {
    const missing = missingArguments(mismatch.from.type, mismatch.to.type);
    return (
      <>
        <p className={styles.problemTitle} data-problem-message="">
          {mismatch.title}
        </p>
        <dl className={styles.typePair}>
          <dt className={styles.label}>{tx(mismatch.from.label)}</dt>
          <dd>
            <TypeBlock type={mismatch.from.type} full={full} missing={new Set()} language={language} />
          </dd>
          <dt className={styles.label}>{tx(mismatch.to.label)}</dt>
          <dd>
            <TypeBlock type={mismatch.to.type} full={full} missing={missing} language={language} />
          </dd>
        </dl>
      </>
    );
  }
  return (
    <p className={styles.problemTitle} data-problem-message="">
      {messageParts(problem.message).map((part, i) =>
        part.kind === "text" ? (
          // oxlint-disable-next-line react/no-array-index-key -- message parts have no identity but their order
          <span key={i}>{part.text}</span>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- message parts have no identity but their order
          <code key={i} className={styles.chip} title={part.text}>
            {full ? part.text : shortTypeNames(part.text)}
          </code>
        ),
      )}
    </p>
  );
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2, hint: 3 } as const;

function Problems({
  problems,
  language,
  showSource,
}: {
  problems: HoverCardProblem[];
  language: string | null;
  showSource: boolean;
}) {
  const tx = useTx();
  const [full, setFull] = useState(false);
  const sorted = useMemo(
    () => [...problems].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]),
    [problems],
  );
  const qualified = problems.some((p) => /[A-Za-z_]\w*(?:\.|::)[A-Za-z_]/.test(p.message));
  return (
    <div className={clsx(styles.slot, styles.problems)} role="group" aria-label={tx("Problems")}>
      {sorted.map((p, i) => {
        const url = p.contributed ? null : ruleDocUrl(p.source, p.code);
        const meta = !p.contributed && showSource && (p.source || p.code);
        return (
          // oxlint-disable-next-line react/no-array-index-key -- two problems can say the same thing
          <div key={i} className={clsx(styles.problem, styles[p.severity])}>
            <Icon
              name={p.typo ? "typo" : p.severity === "error" ? "error" : p.severity === "warning" ? "warning" : "info"}
              size={14}
              className={styles.problemIcon}
            />
            <div className={styles.problemBody}>
              <ProblemMessage problem={p} full={full} language={language} />
              {(meta || (qualified && i === 0)) && (
                <div className={styles.problemMeta}>
                  {meta && p.source && <span>{p.source}</span>}
                  {meta && p.source && p.code && <span aria-hidden>·</span>}
                  {meta && p.code && url && (
                    <button type="button" className={styles.link} title={url} onClick={() => void openExternalUrl(url)}>
                      {p.code}
                      <Icon name="external-link" size={10} />
                    </button>
                  )}
                  {meta && p.code && !url && <span>{p.code}</span>}
                  <span className={styles.spacer} />
                  {qualified && i === 0 && (
                    <button
                      type="button"
                      className={clsx(styles.toggle, full && styles.toggleOn)}
                      aria-pressed={full}
                      title={tx("Show namespaces")}
                      onClick={() => setFull((v) => !v)}
                    >
                      {tx("Full names")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Actions({ actions }: { actions: HoverCardActions }) {
  const tx = useTx();
  const [fix, setFix] = useState<{ title: string; apply: () => void } | null>(null);
  useEffect(() => {
    let live = true;
    actions.quickFix().then(
      (f) => live && setFix(f),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [actions]);
  const fixKeys = shortcutLabel("code.applyQuickFix");
  const moreKeys = shortcutLabel("code.showIntentions");
  return (
    <div className={clsx(styles.slot, styles.actions)}>
      {fix && (
        <button type="button" className={styles.primary} onClick={fix.apply}>
          {fix.title}
          {fixKeys && (
            <span className={styles.keys} data-keys="">
              {fixKeys}
            </span>
          )}
        </button>
      )}
      <button type="button" className={styles.secondary} onClick={actions.moreActions}>
        {tx("More actions…")}
        {moreKeys && <span className={styles.keys}>{moreKeys}</span>}
      </button>
    </div>
  );
}

/** A short piece of code in the editor's colours. */
function HighlightedCode({ text, language }: { text: string; language: string | null }) {
  return (
    <DomContent
      key={`${text}|${language}`}
      className={styles.inlineCode}
      build={() => {
        const code = document.createElement("code");
        code.textContent = text;
        void highlightInto(code, text, language);
        return code;
      }}
    />
  );
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.metaValue}>{children}</dd>
    </>
  );
}

type RenderMarkdown = (text: string) => ReactNode;

/** Names and what the documentation says of each, in two aligned columns. */
function NamedRow({ label, rows, render }: { label: string; rows: NamedText[]; render: RenderMarkdown }) {
  if (!rows.length) return null;
  return (
    <MetaRow label={label}>
      <div className={styles.named}>
        {rows.map((row) => (
          <Fragment key={row.name}>
            <code className={styles.inlineCode}>{row.name}</code>
            {render(row.text)}
          </Fragment>
        ))}
      </div>
    </MetaRow>
  );
}

function ListRow({ label, rows, render }: { label: string; rows: string[]; render: RenderMarkdown }) {
  if (!rows.length) return null;
  return (
    <MetaRow label={label}>
      <div className={styles.metaList}>
        {rows.map((row) => (
          <Fragment key={row}>{render(row)}</Fragment>
        ))}
      </div>
    </MetaRow>
  );
}

const NO_PLUGIN_DOCS: readonly HoverPluginSection[] = [];
const noSubscription = () => () => {};
const noPluginDocs = () => NO_PLUGIN_DOCS;

function usePluginDocs(docs: HoverPluginDocs | null | undefined): readonly HoverPluginSection[] {
  return useSyncExternalStore(docs?.subscribe ?? noSubscription, docs?.get ?? noPluginDocs);
}

/** Plugin documentation, one section per contribution, below the entry's own documentation. */
function PluginDocs({ items, language }: { items: readonly HoverPluginSection[]; language: string | null }) {
  return items.map((section) => (
    <DomContent
      key={section.id}
      className={clsx(styles.slot, styles.docs, styles.pluginDocs, "cm-lsp-hover-append", selectableText)}
      build={() => renderMarkup({ kind: "markdown", value: section.markdown }, language, undefined, undefined, true)}
    />
  ));
}

type DocHistoryState = ReturnType<HoverDoc["getState"]>;

/** A card with documentation follows its history (links followed in it, Back). */
function DocCard({ input, doc }: { input: HoverCardInput; doc: HoverDoc }) {
  const history = useStore(doc);
  return <Card input={input} history={history} />;
}

function HoverCardView({ input }: { input: HoverCardInput }) {
  return input.doc ? <DocCard input={input} doc={input.doc} /> : <Card input={input} history={null} />;
}

function Card({ input, history }: { input: HoverCardInput; history: DocHistoryState | null }) {
  const tx = useTx();
  const { doc, problems, sources, actions, style } = input;
  const sizes = useSizes();
  const entry = history?.entries[0] ?? null;
  const parts = useMemo(() => (entry?.markup.kind === "markdown" ? splitHover(entry.markup.value) : null), [entry]);
  const clean = useMemo(() => (parts?.signature ? cleanSignature(parts.signature) : null), [parts]);
  const kind = useMemo(() => (clean ? (kindOfTags(clean.tags) ?? kindOf(clean.signature)) : null), [clean]);
  const container = useMemo(() => containerOf(parts?.signature ?? null, parts?.body), [parts]);
  const sections = useMemo(() => docSections(parts?.body ?? ""), [parts]);
  const [usages, setUsages] = useState<Loaded<number | null>>({ state: "loading" });
  const [commits, setCommits] = useState<Loaded<HoverCommit[] | null>>({ state: "loading" });
  const live = useRef(true);
  const appended = usePluginDocs(input.pluginDocs);
  // Plugins documented the hovered entry; a followed link shows without them.
  const pluginDocs = history?.index === 0 && entry ? appended : NO_PLUGIN_DOCS;
  const importStatement = useImportStatement(entry ?? undefined);

  useEffect(() => {
    live.current = true;
    if (sources) {
      sources.usages().then(
        (value) => live.current && setUsages({ state: "done", value }),
        () => live.current && setUsages({ state: "done", value: null }),
      );
      if (style !== "minimal")
        sources.history().then(
          (value) => live.current && setCommits({ state: "done", value }),
          () => live.current && setCommits({ state: "done", value: null }),
        );
    }
    return () => {
      live.current = false;
    };
  }, [sources, style]);

  // A followed link, or documentation with no signature to lay out: the regular documentation view.
  if (doc && history && (history.index > 0 || history.entries.length > 1 || (!parts?.signature && !problems.length)))
    return (
      <div className={styles.followed} style={sizes}>
        <DocView
          host={doc}
          history={history}
          themeClasses=""
          after={pluginDocs.length > 0 && <PluginDocs items={pluginDocs} language={entry?.language ?? null} />}
        />
      </div>
    );

  const minimal = style === "minimal";
  const signature = clean ? layoutSignature(entry?.declaration ?? clean.signature) : null;
  const letter = kindLetter(kind);
  const name = input.symbol;
  const latest = commits.state === "done" ? (commits.value?.[0] ?? null) : null;
  const onKeyDown = (e: KeyboardEvent) => {
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
    if (e.key === "F4" && plain && doc && entry?.source) {
      e.preventDefault();
      void editDocSource(doc);
    } else if (e.key === "ArrowDown" && (e.metaKey || e.ctrlKey) && sources) {
      e.preventDefault();
      sources.pin();
    }
  };
  const markdown: RenderMarkdown = (text) => (
    <DomContent
      key={text}
      className={clsx(styles.metaText, selectableText)}
      build={() =>
        renderMarkup({ kind: "markdown", value: text }, entry?.language ?? null, doc ? docLinkHandler(doc) : undefined)
      }
    />
  );
  const showHeader = !!(letter || container.length || (name && doc));
  const ariaLabel = name
    ? tx(doc ? "{name} documentation" : "{name} problem").replace("{name}", name)
    : tx(doc ? "Documentation" : "Problem");

  return (
    <div
      className={clsx(styles.card, minimal && styles.minimal)}
      style={sizes}
      role="dialog"
      aria-label={ariaLabel}
      data-lsp-doc="hover"
      onKeyDown={onKeyDown}
    >
      {showHeader && (
        <div className={clsx(styles.slot, styles.header)}>
          {letter && (
            <span className={styles.kind} title={kind ?? undefined} aria-label={kind ?? undefined}>
              {letter}
            </span>
          )}
          {name && doc && <span className={clsx(styles.name, styles[`name-${nameColour(kind)}`])}>{name}</span>}
          {container.length > 0 && (
            <span className={styles.container} title={container.join(".")}>
              {container.map((segment, i) => (
                <span key={container.slice(0, i + 1).join(".")} className={styles.segment}>
                  {segment}
                </span>
              ))}
            </span>
          )}
          {clean && clean.overloads > 0 && (
            <span className={styles.overloads}>
              {tx(clean.overloads === 1 ? "+1 overload" : "+{count} overloads").replace(
                "{count}",
                String(clean.overloads),
              )}
            </span>
          )}
        </div>
      )}

      {problems.length > 0 && <Problems problems={problems} language={input.language} showSource={input.showSource} />}

      {doc && entry && signature && (
        <DomContent
          className={clsx(styles.slot, styles.signature, selectableText)}
          build={() => {
            const lang = parts?.signatureLanguage ?? "";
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
      )}

      {doc && importStatement && (
        <div className={clsx(styles.slot, styles.importStatement)}>
          <code className={selectableText} title={importStatement}>
            {importStatement}
          </code>
          <IconButton
            icon="copy"
            size="small"
            title="Copy Import Statement"
            onClick={() => void writeClipboardText(importStatement)}
          />
        </div>
      )}

      {!minimal && doc && (sections.body || hasSections(sections) || latest || pluginDocs.length > 0) && (
        <div className={styles.scroll}>
          {entry && sections.body && (
            <DomContent
              key={sections.body}
              className={clsx(styles.slot, styles.docs, selectableText)}
              build={() =>
                renderMarkup({ kind: "markdown", value: sections.body }, entry.language, docLinkHandler(doc))
              }
            />
          )}

          {pluginDocs.length > 0 && <PluginDocs items={pluginDocs} language={entry?.language ?? null} />}

          {(hasSections(sections) || latest) && (
            <dl className={clsx(styles.slot, styles.meta)}>
              <NamedRow label={tx("Type parameters")} rows={sections.typeParams} render={markdown} />
              {sections.typeArgs.length > 0 && (
                <MetaRow label={tx("Type arguments")}>
                  <div className={styles.named}>
                    {sections.typeArgs.map((a) => (
                      <Fragment key={a.name}>
                        <code className={styles.inlineCode}>{a.name}</code>
                        <HighlightedCode text={a.type} language={entry?.language ?? null} />
                      </Fragment>
                    ))}
                  </div>
                </MetaRow>
              )}
              <NamedRow label={tx("Parameters")} rows={sections.params} render={markdown} />
              {sections.value && <MetaRow label={tx("Value")}>{markdown(sections.value)}</MetaRow>}
              {sections.returns && <MetaRow label={tx("Returns")}>{markdown(sections.returns)}</MetaRow>}
              <ListRow label={tx("Responses")} rows={sections.responses} render={markdown} />
              <ListRow label={tx("Throws")} rows={sections.throws} render={markdown} />
              <ListRow label={tx("See also")} rows={sections.seeAlso} render={markdown} />
              {latest && (
                <MetaRow label={tx("Blame")}>
                  <span className={styles.blame}>
                    <Icon name="commit" size={14} className={styles.blameIcon} />
                    <span className={styles.author}>{latest.author}</span>
                    {latest.timeMs > 0 && (
                      <span className={styles.muted} title={new Date(latest.timeMs).toLocaleString()}>
                        {new Date(latest.timeMs).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    )}
                    <button
                      type="button"
                      className={clsx(styles.link, styles.sha)}
                      title={tx("Show Commit in Git Log")}
                      onClick={() => void executeAction("vcs.showCommit", latest.commit)}
                    >
                      {latest.commit.slice(0, 7)}
                    </button>
                    <span className={styles.summary} title={latest.summary}>
                      {latest.summary}
                    </span>
                  </span>
                </MetaRow>
              )}
            </dl>
          )}
        </div>
      )}

      {actions && <Actions actions={actions} />}

      {(sources || doc) && (
        <div className={styles.footer}>
          {sources &&
            (usages.state === "loading" ? (
              <span className={styles.muted}>{tx("Loading…")}</span>
            ) : usages.value === null ? null : (
              <button
                type="button"
                className={styles.link}
                title={[tx("Find Usages"), shortcutLabel("find.usages")].filter(Boolean).join(" ")}
                onClick={sources.openUsages}
              >
                {usagesText(tx, usages.value)}
              </button>
            ))}
          <span className={styles.spacer} />
          {minimal && (
            <span className={styles.hint}>
              <Kbd action="code.quickDocumentation" />
              {tx("more")}
            </span>
          )}
          {doc && entry?.source && (
            <IconButton
              icon="edit"
              size="small"
              title="Edit Source"
              shortcut="F4"
              onClick={() => void editDocSource(doc)}
            />
          )}
          {doc && (
            <IconButton
              icon="open-in-tool-window"
              size="small"
              title="Show in Documentation Tool Window"
              shortcut={shortcutLabel("code.quickDocumentation") || undefined}
              onClick={() => moveDocPopupToWindow(doc)}
            />
          )}
          {doc && sources && (
            <IconButton icon="pin" size="small" title="Pin" shortcut="⌘↓" pressed={false} onClick={sources.pin} />
          )}
        </div>
      )}
    </div>
  );
}

/** Mounts the hover card into its CodeMirror tooltip; returns its unmount. */
export function mountHoverCard(el: HTMLElement, input: HoverCardInput): () => void {
  const root = createRoot(el);
  // Render before returning: CodeMirror measures the tooltip right after `create()`.
  flushSync(() => root.render(<HoverCardView input={input} />));
  return () => queueMicrotask(() => root.unmount());
}

const PREVIEW_DOC: DocEntry = {
  markup: {
    kind: "markdown",
    value: [
      "```csharp",
      "public Task<Outcome<TodoViewModel, Duplicate>> Handle(TodoCreateCommand request, CancellationToken ct)",
      "```",
      "Creates the todo and returns its view model, or why it could not be saved.",
    ].join("\n"),
  },
  language: "csharp",
};

const PREVIEW_PROBLEM: HoverCardProblem = {
  severity: "error",
  message:
    "Cannot implicitly convert type 'Kernel.Errors<Api.Duplicate>?' to 'Kernel.Outcome<Api.TodoViewModel, Api.Duplicate>'",
  source: "roslyn-language-server",
  code: "CS0029",
  contributed: false,
};

/** The card as it looks with the current settings, for Settings › Editor › Hover Card. */
export function HoverCardPreview() {
  const input = useMemo<HoverCardInput>(
    () => ({
      doc: hoverDoc(PREVIEW_DOC, () => {}),
      problems: [PREVIEW_PROBLEM],
      symbol: "Handle",
      language: "csharp",
      style: "standard",
      sources: {
        usages: async () => 2,
        history: async () => null,
        openUsages: () => {},
        pin: () => {},
      },
      actions: { quickFix: async () => null, moreActions: () => {} },
      showSource: true,
    }),
    [],
  );
  useProject((s) => s.settings);
  return <HoverCardView input={{ ...input, style: editorPrefs().codeEditing.hoverCardStyle }} />;
}
