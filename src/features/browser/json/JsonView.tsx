/**
 * The JSON viewer: a JSON document (the browser page, or a Network response) as a folding tree
 * with line numbers and syntax colours, a filter, the raw text and the response headers, and a
 * side panel with the selected value's JSONPath and the code that served the response.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { Button, Icon, SearchField, SegmentedControl } from "@/ui";
import type { NetworkHop } from "@/workbench/contributions";
import {
  allContainers,
  defaultCollapsed,
  filterTree,
  flattenVisible,
  formatBytes,
  isParseError,
  linkTargetOf,
  nextPageUrl,
  pagingOf,
  parseJsonTree,
  previewParts,
  printNode,
  type JsonNode,
  type JsonRow,
  type PartClass,
  type PreviewPart,
} from "./model";
import styles from "./JsonView.module.css";

export interface JsonViewProps {
  text: string;
  url?: string | null;
  status?: number | null;
  contentType?: string | null;
  size?: number | null;
  headers?: readonly (readonly [string, string])[] | null;
  headersUnavailableReason?: string | null;
  servedBy?: readonly NetworkHop[] | null;
  onOpenInEditor?: (prettyText: string) => void;
  onOpenSource?: (ref: { path: string; line: number }) => void;
  onNavigate?: (url: string) => void;
  /** In the Network tool window: the side panel goes when the view is narrow. */
  compact?: boolean;
}

type Mode = "json" | "raw" | "headers";

/** Row height in px; the CSS module uses the same. */
const ROW = 20;
const OVERSCAN = 20;

const fileName = (path: string) => path.slice(path.replace(/\\/g, "/").lastIndexOf("/") + 1);

const CLASS: Record<PartClass, string | undefined> = {
  key: styles.key,
  string: styles.string,
  number: styles.number,
  literal: styles.literal,
  punct: styles.punct,
  muted: styles.muted,
};

function valueClass(n: JsonNode): string | undefined {
  return n.kind === "string" ? styles.string : n.kind === "number" ? styles.number : styles.literal;
}

let nextDocument = 0;

export function JsonView(props: JsonViewProps) {
  const tree = useMemo(() => ({ tree: parseJsonTree(props.text), id: ++nextDocument }), [props.text]);
  // A new document starts with its own folding, selection and filter.
  return <DocumentView key={tree.id} {...props} tree={tree.tree} />;
}

function DocumentView(props: JsonViewProps & { tree: ReturnType<typeof parseJsonTree> }) {
  const { tree, text, url, status, contentType, size, servedBy, onOpenInEditor, onOpenSource, onNavigate, compact } =
    props;
  const tx = useTx();
  const parsed = isParseError(tree) ? null : tree;
  const [mode, setMode] = useState<Mode>("json");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => (parsed ? defaultCollapsed(parsed) : new Set()));
  const [selected, setSelected] = useState<string | null>(null);

  const filter = useMemo(() => (parsed ? filterTree(parsed, query) : null), [parsed, query]);
  const rows = useMemo(
    () => (parsed ? flattenVisible(parsed, collapsed, { visible: filter?.visible }) : []),
    [parsed, collapsed, filter],
  );
  const pretty = useMemo(() => (parsed ? printNode(parsed.root) : text), [parsed, text]);
  const paging = useMemo(() => (parsed ? pagingOf(parsed) : null), [parsed]);
  const next = paging && url && onNavigate ? nextPageUrl(url, paging) : null;
  const selectedNode = useMemo(
    () => (parsed && selected ? (parsed.nodes.find((n) => n.path === selected) ?? null) : null),
    [parsed, selected],
  );
  const anyOpen = parsed ? [...allContainers(parsed)].some((p) => !collapsed.has(p)) : false;
  const shownMode: Mode = !parsed && mode === "json" ? "raw" : mode;

  const toggle = (path: string, open?: boolean) =>
    setCollapsed((c) => {
      const out = new Set(c);
      const fold = open === undefined ? !out.has(path) : !open;
      if (fold) out.add(path);
      else out.delete(path);
      return out;
    });

  const meta = [status ?? null, contentType?.split(";")[0] ?? null, size != null ? formatBytes(size) : null]
    .filter((v) => v !== null && v !== "")
    .join(" · ");

  return (
    <div className={clsx(styles.view, compact && styles.compact)}>
      <div className={styles.toolbar}>
        <SegmentedControl<Mode>
          aria-label={tx("View")}
          value={shownMode}
          onChange={setMode}
          options={[
            { value: "json", label: "JSON", disabled: !parsed },
            { value: "raw", label: "Raw" },
            { value: "headers", label: "Headers" },
          ]}
        />
        {shownMode === "json" && (
          <SearchField
            className={styles.filter}
            aria-label={tx("Filter JSON")}
            placeholder={tx("Filter keys and values")}
            value={query}
            onChange={setQuery}
            clearable
          />
        )}
        {meta && <span className={styles.meta}>{meta}</span>}
        <span className={styles.spacer} />
        {shownMode === "json" && parsed && (
          <Button size="small" onClick={() => setCollapsed(anyOpen ? allContainers(parsed) : new Set())}>
            {anyOpen ? tx("Collapse all") : tx("Expand all")}
          </Button>
        )}
        <Button size="small" onClick={() => void writeClipboardText(shownMode === "raw" ? pretty : text)}>
          {tx("Copy")}
        </Button>
        {onOpenInEditor && (
          <Button size="small" onClick={() => onOpenInEditor(pretty)}>
            {tx("Open in editor")}
          </Button>
        )}
      </div>
      <div className={styles.body}>
        {shownMode === "json" && parsed && (
          <Tree
            rows={rows}
            collapsed={collapsed}
            selected={selected}
            matches={filter?.matches ?? null}
            onSelect={setSelected}
            onToggle={toggle}
            hint={paging && next ? { node: paging.totalNode, onClick: () => onNavigate!(next) } : null}
            linkBase={url ?? null}
            onNavigate={onNavigate}
          />
        )}
        {shownMode === "raw" && (
          <div className={styles.rawPane}>
            {isParseError(tree) && (
              <div className={styles.error} role="status">
                {tx`Not valid JSON: ${tree.error}`}
              </div>
            )}
            <pre className={styles.raw} tabIndex={0} aria-label={tx("Raw")}>
              {pretty}
            </pre>
          </div>
        )}
        {shownMode === "headers" && <Headers headers={props.headers} reason={props.headersUnavailableReason} />}
        {shownMode === "json" && parsed && (
          <aside className={styles.side} aria-label={tx("Selected value")}>
            <Section title={tx("Selected value")}>
              {selectedNode ? (
                <>
                  <div className={styles.kv}>
                    <span className={styles.k}>{tx("Path")}</span>
                    <span className={styles.v} title={selectedNode.path}>
                      {selectedNode.path}
                    </span>
                    <span className={styles.k}>{tx("Value")}</span>
                    <span className={styles.v}>
                      {selectedNode.raw ||
                        previewParts(selectedNode)
                          .map((p) => p.text)
                          .join("")}
                    </span>
                  </div>
                  <div className={styles.actions}>
                    <Button size="small" onClick={() => void writeClipboardText(selectedNode.path)}>
                      {tx("Copy path")}
                    </Button>
                    <Button size="small" onClick={() => void writeClipboardText(printNode(selectedNode))}>
                      {tx("Copy value")}
                    </Button>
                  </div>
                </>
              ) : (
                <span className={styles.note}>{tx("Select a value to see its path")}</span>
              )}
            </Section>
            {servedBy && servedBy.length > 0 && (
              <Section title={tx("Served by")}>
                <div className={styles.kv}>
                  {servedBy.map((hop) => (
                    <HopRow
                      key={`${hop.label}:${hop.route.path}:${hop.route.line}`}
                      hop={hop}
                      onOpenSource={onOpenSource}
                    />
                  ))}
                  {servedBy[servedBy.length - 1]!.responseType && (
                    <>
                      <span className={styles.k}>{tx("Response type")}</span>
                      <span className={styles.v}>{servedBy[servedBy.length - 1]!.responseType}</span>
                    </>
                  )}
                </div>
              </Section>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.label}>{title}</h3>
      {children}
    </section>
  );
}

function HopRow({ hop, onOpenSource }: { hop: NetworkHop; onOpenSource?: JsonViewProps["onOpenSource"] }) {
  const where = `${fileName(hop.route.path)}:${hop.route.line + 1}`;
  return (
    <>
      <span className={styles.k}>{hop.label}</span>
      <span className={styles.v} title={`${hop.method} ${hop.template}`}>
        {onOpenSource ? (
          <button
            type="button"
            className={styles.link}
            onClick={() => onOpenSource({ path: hop.route.path, line: hop.route.line })}
          >
            {where}
          </button>
        ) : (
          where
        )}{" "}
        <span className={styles.template}>{hop.template}</span>
      </span>
    </>
  );
}

function Headers({ headers, reason }: { headers: JsonViewProps["headers"]; reason: string | null | undefined }) {
  const tx = useTx();
  if (!headers || !headers.length)
    return <div className={styles.note}>{reason ?? tx("No headers were captured for this response")}</div>;
  return (
    <div className={styles.headers} role="table" aria-label={tx("Headers")}>
      {headers.map(([name, value]) => (
        <div key={`${name}:${value}`} role="row" className={styles.headerRow}>
          <span role="cell" className={styles.k}>
            {name}
          </span>
          <span role="cell" className={styles.headerValue}>
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}

interface TreeProps {
  rows: JsonRow[];
  collapsed: ReadonlySet<string>;
  selected: string | null;
  matches: ReadonlySet<JsonNode> | null;
  onSelect: (path: string) => void;
  onToggle: (path: string, open?: boolean) => void;
  hint: { node: JsonNode; onClick: () => void } | null;
  /** String values naming a web address link to it, resolved against this one. */
  linkBase: string | null;
  onNavigate?: (url: string) => void;
}

function Tree({ rows, collapsed, selected, matches, onSelect, onToggle, hint, linkBase, onNavigate }: TreeProps) {
  const tx = useTx();
  const ref = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setScroll({ top: el.scrollTop, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const height = scroll.height || 800;
  const first = Math.max(0, Math.floor(scroll.top / ROW) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scroll.top + height) / ROW) + OVERSCAN);
  const index = rows.findIndex((r) => r.node.path === selected && r.kind !== "close");
  const digits = String(rows.length ? Math.max(...rows.slice(-1).map((r) => r.line)) : 1).length;

  const reveal = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const top = i * ROW;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW - el.clientHeight;
  };
  const move = (i: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (!row) return;
    onSelect(row.node.path);
    reveal(rows.indexOf(row));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const row = index >= 0 ? rows[index] : null;
    const container = row && (row.kind === "open" || row.kind === "folded");
    switch (e.key) {
      case "ArrowDown":
        move(index + 1);
        break;
      case "ArrowUp":
        move(index < 0 ? 0 : index - 1);
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(rows.length - 1);
        break;
      case "ArrowRight":
        if (row && row.kind === "folded") onToggle(row.node.path, true);
        else if (row && row.kind === "open") move(index + 1);
        break;
      case "ArrowLeft":
        if (row && row.kind === "open" && row.node.parent) onToggle(row.node.path, false);
        else if (row?.node.parent) {
          const parent = rows.findIndex((r) => r.node === row.node.parent && r.kind === "open");
          if (parent >= 0) move(parent);
        }
        break;
      case "Enter":
      case " ": {
        const link =
          onNavigate && row?.kind === "leaf" && typeof row.node.value === "string"
            ? linkTargetOf(row.node.value, linkBase)
            : null;
        if (container && row.node.parent) onToggle(row.node.path);
        else if (link && e.key === "Enter") onNavigate!(link);
        break;
      }
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      className={styles.tree}
      role="tree"
      aria-label={tx("JSON")}
      tabIndex={0}
      aria-activedescendant={index >= 0 ? rowId(index) : undefined}
      onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      onKeyDown={onKeyDown}
      style={{ ["--json-gutter" as string]: `${digits + 1}ch` }}
    >
      <div className={styles.sizer} style={{ height: rows.length * ROW }}>
        {rows.slice(first, last).map((row, k) => {
          const i = first + k;
          return (
            <RowView
              key={`${row.node.path}:${row.kind}`}
              id={rowId(i)}
              row={row}
              top={i * ROW}
              selected={i === index}
              match={!!matches?.has(row.node) && row.kind !== "close"}
              folded={collapsed.has(row.node.path)}
              onSelect={() => onSelect(row.node.path)}
              onToggle={() => onToggle(row.node.path)}
              hint={hint && hint.node === row.node ? hint.onClick : null}
              link={
                onNavigate && row.kind === "leaf" && typeof row.node.value === "string"
                  ? linkTargetOf(row.node.value, linkBase)
                  : null
              }
              onNavigate={onNavigate}
            />
          );
        })}
      </div>
    </div>
  );
}

const rowId = (i: number) => `json-row-${i}`;

/** Each preview part with its character offset in the preview, a stable key. */
function withOffsets(parts: readonly PreviewPart[]) {
  let at = 0;
  return parts.map((part) => {
    const out = { part, at };
    at += part.text.length;
    return out;
  });
}

function RowView({
  id,
  row,
  top,
  selected,
  match,
  onSelect,
  onToggle,
  hint,
  link: file,
  onNavigate,
}: {
  id: string;
  row: JsonRow;
  top: number;
  selected: boolean;
  match: boolean;
  folded: boolean;
  onSelect: () => void;
  onToggle: () => void;
  hint: (() => void) | null;
  link: string | null;
  onNavigate?: (url: string) => void;
}) {
  const tx = useTx();
  const { node, kind } = row;
  const foldable = (kind === "open" || kind === "folded") && node.parent !== null;
  const key =
    kind !== "close" && typeof node.key === "string" ? (
      <>
        <span className={styles.key}>{JSON.stringify(node.key)}</span>
        <span className={styles.punct}>: </span>
      </>
    ) : null;
  const comma = row.comma ? <span className={styles.punct}>,</span> : null;
  const open = node.kind === "object" ? "{" : "[";
  const close = node.kind === "object" ? "}" : "]";
  const count = node.children.length;
  const items =
    node.kind === "array" ? (
      <span className={styles.count}> {count === 1 ? tx("1 item") : tx`${count} items`}</span>
    ) : null;
  let content: ReactNode;
  if (kind === "close") {
    content = (
      <>
        <span className={styles.punct}>{close}</span>
        {comma}
      </>
    );
  } else if (kind === "open") {
    content = (
      <>
        {key}
        <span className={styles.punct}>{open}</span>
        {items}
      </>
    );
  } else if (kind === "folded") {
    content = (
      <>
        {key}
        {withOffsets(previewParts(node)).map(({ part, at }) => (
          <span key={at} className={CLASS[part.cls]}>
            {part.text}
          </span>
        ))}
        {comma}
        {items}
      </>
    );
  } else {
    const value =
      node.kind === "object" || node.kind === "array" ? (
        <span className={styles.punct}>{`${open}${close}`}</span>
      ) : file && onNavigate ? (
        <button
          type="button"
          tabIndex={-1}
          className={clsx(styles.link, styles.string)}
          title={tx`Open ${file}`}
          onClick={(e) => {
            e.stopPropagation();
            onNavigate(file);
          }}
        >
          {node.raw}
        </button>
      ) : (
        <span className={valueClass(node)}>{node.raw}</span>
      );
    content = (
      <>
        {key}
        {value}
        {comma}
      </>
    );
  }
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-expanded={foldable ? kind === "open" : undefined}
      className={clsx(styles.row, selected && styles.selected, match && styles.match)}
      style={{ top }}
      onClick={onSelect}
    >
      <span className={styles.lineNo}>{row.line}</span>
      <span className={styles.fold}>
        {foldable && (
          <button
            type="button"
            tabIndex={-1}
            className={styles.foldButton}
            aria-label={kind === "open" ? tx("Collapse") : tx("Expand")}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <Icon name={kind === "open" ? "chevron-down" : "chevron-right"} size={12} />
          </button>
        )}
      </span>
      <span className={styles.code} style={{ paddingInlineStart: `${row.depth * 2}ch` }}>
        {content}
        {hint && (
          <span className={styles.hint}>
            {tx("Paged")} ·{" "}
            <button
              type="button"
              className={styles.link}
              onClick={(e) => {
                e.stopPropagation();
                hint();
              }}
            >
              {tx("Next page ›")}
            </button>
          </span>
        )}
      </span>
    </div>
  );
}
