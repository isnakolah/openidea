/** The left side of New Project: a search over the kinds the features contribute and the templates. */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useTx, useTxTemplate } from "@/platform/i18n";
import { isImeKey } from "@/platform/ime";
import { commands, isTauri, type GeneratorInfo } from "@/platform/ipc";
import { Icon, Input, hasIcon } from "@/ui";
import type { ProjectKind } from "@/workbench/contributions";
import styles from "./newProject.module.css";

/** The list entry standing for every Xcode template (generators with `platforms`). */
const XCODE_ENTRY = "xcode";
export const isXcodeTemplate = (g: GeneratorInfo | null | undefined) => !!g && g.platforms.length > 0;
/** What finds the Xcode Project entry in the generator search, besides its templates' names. */
const XCODE_KEYWORDS = ["xcode project", "ios", "ipados", "macos", "apple", "iphone", "ipad", "swiftui", "app"];

/**
 * Generators in list order, with a heading per group. The Xcode templates are one entry, where
 * the first of them is, that opens the template chooser.
 */
function groupedEntries(catalog: readonly GeneratorInfo[], query: string) {
  const q = query.trim().toLowerCase();
  const matches = (g: GeneratorInfo) =>
    !q || g.name.toLowerCase().includes(q) || g.group.toLowerCase().includes(q) || g.id.includes(q);
  const xcodeMatches = !q || XCODE_KEYWORDS.some((w) => w.includes(q));
  const groups = new Map<string, GeneratorInfo[]>();
  let xcodeListed = false;
  for (const g of catalog) {
    let entry: GeneratorInfo | null = g;
    if (isXcodeTemplate(g)) {
      entry =
        xcodeListed || !(xcodeMatches || matches(g))
          ? null
          : { ...g, id: XCODE_ENTRY, name: "Xcode Project", icon: "project-xcode" };
      xcodeListed ||= entry !== null;
    } else if (!matches(g)) entry = null;
    if (entry) groups.set(g.group, [...(groups.get(g.group) ?? []), entry]);
  }
  return [...groups];
}

let xcodeIcon: Promise<string | null> | null = null;

/**
 * The installed Xcode's own app icon, read at runtime (no Apple artwork ships), or the Simple
 * Icons glyph without Xcode or off macOS.
 */
function XcodeIcon() {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    xcodeIcon ??= commands.xcodeAppIcon().catch(() => null);
    void xcodeIcon.then((icon) => live && setSrc(icon));
    return () => {
      live = false;
    };
  }, []);
  return src ? (
    <img src={src} width={16} height={16} alt="" className={styles.appIcon} />
  ) : (
    <Icon name="project-xcode" />
  );
}

/** What is chosen on the left: a contributed kind, or a template. */
export type Choice = { kind: string } | { template: string };

interface Row {
  key: string;
  name: string;
  choice: Choice;
  selected: boolean;
  icon: ProjectKind["icon"];
  svg?: string | null;
  xcode?: boolean;
}

function kindRows(kinds: readonly ProjectKind[], query: string, kind: string | null, tx: (s: string) => string) {
  const q = query.trim().toLowerCase();
  const groups = new Map<string, Row[]>();
  for (const k of kinds) {
    const words = [k.label, tx(k.label), k.group, tx(k.group), ...(k.keywords ?? [])];
    if (q && !words.some((w) => w.toLowerCase().includes(q))) continue;
    const row = { key: `kind:${k.id}`, name: k.label, choice: { kind: k.id }, selected: k.id === kind, icon: k.icon };
    groups.set(k.group, [...(groups.get(k.group) ?? []), row]);
  }
  return [...groups];
}

export function NewProjectList({
  kinds,
  catalog,
  error,
  kind,
  template,
  disabled,
  onChoose,
}: {
  kinds: readonly ProjectKind[];
  catalog: readonly GeneratorInfo[];
  error: string | null;
  /** The chosen kind; `null` when a template is chosen. */
  kind: string | null;
  template: string;
  /** Work is under way: nothing else can be chosen. */
  disabled: boolean;
  onChoose: (choice: Choice) => void;
}) {
  const tx = useTx();
  const txTemplate = useTxTemplate();
  const id = useId();
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const chosen = kind === null ? catalog.find((g) => g.id === template) : undefined;
  const firstXcode = catalog.find(isXcodeTemplate)?.id;
  const groups: [string, Row[]][] = [
    ...kindRows(kinds, query, kind, tx),
    ...groupedEntries(catalog, query).map(([group, entries]): [string, Row[]] => [
      group,
      entries.map((g) => {
        const xcode = g.id === XCODE_ENTRY;
        const selected = kind === null && (xcode ? isXcodeTemplate(chosen) : g.id === template);
        return {
          key: g.id,
          name: g.name,
          choice: { template: xcode ? (selected ? template : (firstXcode ?? template)) : g.id },
          selected,
          icon: g.icon,
          svg: g.iconSvg,
          xcode,
        };
      }),
    ]),
  ];
  const rows = groups.flatMap(([, entries]) => entries);
  const at = rows.findIndex((r) => r.selected);

  const options = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? [])];
  /** Chooses the row at `to`, with the keyboard on it. */
  const go = (to: number) => {
    const row = rows[to];
    if (!row) return;
    onChoose(row.choice);
    options()[to]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled) return;
    const from = options().indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(Math.min(Math.max(to, 0), rows.length - 1));
  };
  const onSearchKey = (e: KeyboardEvent) => {
    if (isImeKey(e.nativeEvent) || disabled) return;
    if (e.key === "Escape" && query) {
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
    } else if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      go(Math.max(at, 0));
    }
  };
  // The chosen row is in sight, also when it was chosen from elsewhere.
  const chosenKey = rows[at]?.key;
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest" });
  }, [chosenKey]);

  return (
    <>
      <Input
        className={styles.search}
        value={query}
        placeholder="Search"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onSearchKey}
        aria-label="Search generators"
        aria-controls={id}
      />
      <div
        ref={list}
        id={id}
        className={styles.list}
        role="listbox"
        aria-label={tx("Generators")}
        aria-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
      >
        {error && <div className={styles.error}>{txTemplate(error)}</div>}
        {groups.map(([group, entries]) => (
          <div key={group} role="group" aria-label={tx(group)}>
            <div className={styles.groupLabel}>{tx(group)}</div>
            {entries.map((row) => (
              <button
                key={row.key}
                type="button"
                role="option"
                aria-selected={row.selected}
                tabIndex={row === rows[Math.max(at, 0)] ? 0 : -1}
                className={styles.entry}
                title={tx(row.name)}
                disabled={disabled && !row.selected}
                onClick={() => !disabled && onChoose(row.choice)}
              >
                {row.xcode ? (
                  <XcodeIcon />
                ) : row.svg ? (
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(row.svg)}`}
                    width={16}
                    height={16}
                    alt=""
                    className={styles.appIcon}
                  />
                ) : (
                  <Icon name={hasIcon(row.icon) ? row.icon : "folder"} />
                )}
                <span>{tx(row.name)}</span>
              </button>
            ))}
          </div>
        ))}
        {rows.length === 0 && query && <div className={styles.none}>{tx("Nothing matches the search")}</div>}
      </div>
    </>
  );
}
