/**
 * The browser pane's one row: history, the pinned tabs, the tabs, New Tab, Claude's control and
 * the page menu. The selected tab is the address field; the others show a favicon and a title,
 * shrink first, and in a narrow pane become icons and then entries of the overflow menu.
 */
import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import clsx from "clsx";
import { useShallow } from "zustand/react/shallow";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Icon, IconButton, Input, Spinner, Toolbar, showContextMenu, type MenuItem } from "@/ui";
import { useWebRunConfigs } from "@/workbench/contributions";
import {
  addressToUrl,
  configFor,
  displayUrl,
  PAGE_SIZES,
  rowLayout,
  securityBadge,
  tileOf,
  type RowLayout,
} from "./model";
import { browserNative } from "./native";
import { orderedTabs, tabTitleOf, updateTab, useBrowser, type BrowserTab } from "./store";
import styles from "./Browser.module.css";

const TONES = [styles.tone0, styles.tone1, styles.tone2, styles.tone3];

const driving = (tab: BrowserTab) => !!tab.agent && !tab.tookOver;
const paused = (tab: BrowserTab) => (!!tab.agent && tab.tookOver) || tab.stoppedByPin;

/** What a tab shows before its name: loading, a failed load, or its favicon tile. */
function TabMark({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (tab.loading) return <Spinner size={14} label={tx("Loading")} className={styles.mark} />;
  if (tab.error || tab.crashed)
    return <Icon name="warning" size={14} className={styles.markWarning} aria-label={tx("The page didn't load")} />;
  const tile = tileOf(tab.url, tab.title);
  if (!tile.letter) return <Icon name="web" size={14} className={styles.mark} aria-hidden="true" />;
  return (
    <span className={clsx(styles.tile, TONES[tile.tone])} aria-hidden="true">
      {tile.letter}
    </span>
  );
}

/** Claude's mark on a tab that isn't the selected one. */
function ClaudeMark({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (tab.request)
    return (
      <Icon
        name="agent-claude"
        size={12}
        className={styles.claudeAsks}
        aria-label={tx("Claude asks to use this tab")}
      />
    );
  if (paused(tab))
    return <Icon name="pause" size={12} className={styles.claudeMark} aria-label={tx("Claude paused here")} />;
  if (tab.agent)
    return (
      <Icon name="agent-claude" size={12} className={styles.claudeMark} aria-label={tx("Claude is using this tab")} />
    );
  return null;
}

function tabTip(tab: BrowserTab, tx: ReturnType<typeof useTx>): string {
  return [
    tab.pinned ? tx("Pinned") : "",
    tabTitleOf(tab.key),
    tab.request
      ? tx("Claude asks to use this tab")
      : paused(tab)
        ? tx("Claude paused here")
        : tab.agent
          ? tx("Claude is using this tab")
          : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function tabMenu(e: MouseEvent, tab: BrowserTab) {
  e.preventDefault();
  const arg = { tab: tab.key };
  showContextMenu(e, [
    { kind: "action", action: "browser.togglePin", arg, label: tab.pinned ? "Unpin Tab" : "Pin Tab" },
    { kind: "action", action: "browser.duplicateTab", arg },
    { kind: "separator" },
    { kind: "action", action: "browser.closeTab", arg, disabled: tab.pinned },
    { kind: "action", action: "browser.closeOtherTabs", arg },
  ]);
}

function PinnedTab({ tab, selected }: { tab: BrowserTab; selected: boolean }) {
  const tx = useTx();
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      aria-label={tabTip(tab, tx)}
      title={tabTip(tab, tx)}
      className={clsx(styles.pin, selected && styles.pinSelected)}
      onClick={() => void executeAction("browser.selectTab", { tab: tab.key })}
      onContextMenu={(e) => tabMenu(e, tab)}
    >
      <TabMark tab={tab} />
      {paused(tab) ? (
        <span className={styles.pinPaused} aria-hidden="true" />
      ) : (
        tab.changed && <span className={styles.pinChanged} aria-hidden="true" />
      )}
    </button>
  );
}

function OtherTab({ tab, icon }: { tab: BrowserTab; icon: boolean }) {
  const tx = useTx();
  const tip = tabTip(tab, tx);
  return (
    <div className={clsx(styles.tab, icon && styles.tabIcon)} onContextMenu={(e) => tabMenu(e, tab)}>
      <button
        type="button"
        role="tab"
        aria-selected={false}
        aria-label={icon ? tip : undefined}
        title={tip}
        className={styles.tabButton}
        onClick={() => void executeAction("browser.selectTab", { tab: tab.key })}
        onAuxClick={(e) => e.button === 1 && void executeAction("browser.closeTab", { tab: tab.key })}
      >
        <TabMark tab={tab} />
        {!icon && <span className={styles.tabTitle}>{tabTitleOf(tab.key)}</span>}
        {!icon && <ClaudeMark tab={tab} />}
        {tab.changed && <span className={styles.changed} role="img" aria-label={tx("Changed while you were away")} />}
      </button>
      {!icon && (
        <IconButton
          icon="close"
          size="small"
          iconSize={12}
          className={styles.tabClose}
          title={tx("Close Tab")}
          onClick={() => void executeAction("browser.closeTab", { tab: tab.key })}
        />
      )}
    </div>
  );
}

/** Claude's chip inside the address field: driving (with its step), paused, or asking. */
function ClaudeChip({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (tab.request)
    return (
      <span className={clsx(styles.chip, styles.chipAsks)} role="status" title={tab.request.reason}>
        <Icon name="agent-claude" size={10} />
        {tx("Claude asks")}
      </span>
    );
  if (paused(tab))
    return (
      <span
        className={styles.chip}
        title={
          tab.stoppedByPin
            ? tx("Pinned tabs are yours: Claude stopped here and will open its own tab")
            : tx("Claude paused here: you took over")
        }
      >
        <Icon name="pause" size={10} />
        {tx("Paused")}
      </span>
    );
  if (!tab.agent) return null;
  const { doing, step } = tab.agent;
  const [done, total] = (step ?? "").split("/");
  const detail = ["Claude", step ? tx`step ${done} of ${total}` : "", doing ?? ""].filter(Boolean);
  return (
    <span className={styles.chip} role="status" title={detail.join(" · ")} aria-label={detail.join(" · ")}>
      <Icon name="agent-claude" size={10} />
      <b className={styles.chipName} aria-hidden="true">
        Claude
      </b>
      {step && <span aria-hidden="true">{step}</span>}
    </span>
  );
}

/** The selected tab: the address field, with what Claude does in it, pin and close. */
function SelectedTab({ tab, only, narrow }: { tab: BrowserTab; only: boolean; narrow: boolean }) {
  const tx = useTx();
  const configs = useWebRunConfigs((s) => s.configs);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const badge = securityBadge(tab.url);
  const hint = tab.pinned
    ? tx("Pinned · other sites open in a new tab")
    : !driving(tab) && tab.url && configFor(configs, tab.url)
      ? tx("this workspace's app")
      : "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const url = addressToUrl(draft ?? "");
    if (!url) {
      setInvalid(true);
      return;
    }
    setDraft(null);
    setInvalid(false);
    void executeAction("browser.openUrl", { url, focus: true, source: "user", tab: tab.key });
  };
  return (
    <form
      aria-current="page"
      role="search"
      className={clsx(
        styles.selected,
        only && styles.selectedOnly,
        narrow && styles.selectedNarrow,
        driving(tab) && styles.selectedDriving,
        invalid && styles.selectedInvalid,
      )}
      onSubmit={submit}
    >
      {tab.loading ? (
        <Spinner size={14} label={tx("Loading")} className={styles.mark} />
      ) : badge === "secure" ? (
        <Icon name="lock" size={12} className={styles.markSecure} aria-label={tx("Secure connection")} />
      ) : badge === "insecure" ? (
        <Icon name="unlock" size={12} className={styles.mark} aria-label={tx("Not secure")} />
      ) : (
        tab.url && <TabMark tab={tab} />
      )}
      <ClaudeChip tab={tab} />
      <Input
        data-browser-address
        variant="bare"
        className={styles.addressInput}
        aria-label={tx("Address")}
        placeholder={tx("Address")}
        value={draft ?? displayUrl(tab.url)}
        invalid={invalid}
        autoSelect
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
            setInvalid(false);
          }
        }}
        onBlur={() => setDraft(null)}
      />
      {badge === "devCert" && (
        <span className={styles.devCert} title={tx("The local development certificate")}>
          {tx("dev cert")}
        </span>
      )}
      {hint && <span className={styles.hint}>{hint}</span>}
      <IconButton
        icon="pin"
        size="small"
        iconSize={13}
        pressed={tab.pinned}
        className={clsx(styles.fieldButton, tab.pinned && styles.pinOn)}
        title={
          tab.pinned
            ? tx(
                "Unpin tab. Pinned: stays at the left as an icon, reopens with this workspace, ⌘W skips it, Claude never drives it, and links to other sites open in a new tab",
              )
            : tx(
                "Pin tab: keep it at the left as an icon, across restarts and workspace switches. Claude won't drive a pinned tab",
              )
        }
        aria-label={tab.pinned ? tx("Unpin tab") : tx("Pin tab")}
        onClick={() => void executeAction("browser.togglePin", { tab: tab.key })}
      />
      {!tab.pinned && !narrow && (
        <IconButton
          icon="close"
          size="small"
          iconSize={12}
          className={styles.fieldButton}
          action="browser.closeTab"
          actionArg={{ tab: tab.key }}
        />
      )}
    </form>
  );
}

/** Take over while Claude drives; Hand back once the user has; an answer while Claude asks for the tab. */
/**
 * What the user may do about Claude in the selected tab. A narrow pane keeps the one answer and
 * drops the key hints; Decline is in the overflow menu there.
 */
function ClaudeControl({ tab, narrow }: { tab: BrowserTab; narrow: boolean }) {
  const tx = useTx();
  if (tab.request) {
    const who = tab.request.title || "Claude";
    const reason = tab.request.reason;
    return (
      <>
        <Button
          size="small"
          className={styles.takeOver}
          title={tx`${who} asks to click and type in this tab: ${reason}`}
          onClick={() => void executeAction("browser.answerRequest", { tab: tab.key, choice: "hand" })}
        >
          {tx("Hand over")}
          {!narrow && <kbd className={styles.kbd}>{shortcutLabel("browser.handBack")}</kbd>}
        </Button>
        {!narrow && (
          <Button
            size="small"
            variant="ghost"
            title={tx("Claude keeps reading this tab and works in its own")}
            onClick={() => void executeAction("browser.answerRequest", { tab: tab.key, choice: "decline" })}
          >
            {tx("Decline")}
          </Button>
        )}
      </>
    );
  }
  if (tab.agent && tab.tookOver)
    return (
      <Button
        size="small"
        variant="primary"
        title={tx("Claude paused in this tab and waits for you")}
        onClick={() => void executeAction("browser.handBack", { tab: tab.key })}
      >
        {tx("Hand back")}
        {!narrow && <kbd className={styles.kbdOnPrimary}>{shortcutLabel("browser.handBack")}</kbd>}
      </Button>
    );
  if (!driving(tab)) return null;
  return (
    <Button
      size="small"
      className={styles.takeOver}
      title={tx("Take over, or just click or type in the page")}
      onClick={() => void executeAction("browser.takeOver", { tab: tab.key })}
    >
      {tx("Take over")}
      {!narrow && <kbd className={styles.kbd}>{shortcutLabel("browser.takeOver")}</kbd>}
    </Button>
  );
}

/** Page size, Console, Network, Web Inspector and Open in Safari. */
function pageItems(tab: BrowserTab, hasPage: boolean, tx: ReturnType<typeof useTx>): MenuItem[] {
  const arg = { tab: tab.key };
  return [
    {
      label: tx("Page size"),
      submenu: PAGE_SIZES.map((s, i) => ({
        label: s ? `${s.width} × ${s.height}` : tx("Fill the pane"),
        verbatim: !!s,
        checked: i === tab.size,
        run: () => updateTab(tab.key, { size: i }),
      })),
    },
    { kind: "separator" },
    { kind: "action", action: "browser.showConsole", arg },
    { kind: "action", action: "browser.showNetwork", arg },
    { kind: "action", action: "browser.openInspector", arg, disabled: tab.view === null || !hasPage },
    {
      label: tx("Open in Safari"),
      icon: "browser-safari",
      disabled: !hasPage,
      run: () => void browserNative.openInSafari(tab.url),
    },
  ];
}

/** Measures the tab list and decides what fits it. */
function useRowLayout(pinned: number, others: readonly string[]): [(el: HTMLDivElement | null) => void, RowLayout] {
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!list) return;
    setWidth(list.clientWidth);
    const observer = new ResizeObserver(() => setWidth(list.clientWidth));
    observer.observe(list);
    return () => observer.disconnect();
  }, [list]);
  const key = others.join("\n");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `others`.
  const layout = useMemo(() => rowLayout(width, pinned, others), [width, pinned, key]);
  return [setList, layout];
}

export function TabRow({ sizeLabel }: { sizeLabel: string }) {
  const tx = useTx();
  const tabs = useBrowser(useShallow(orderedTabs));
  const selectedKey = useBrowser((s) => s.selected);
  const selected = tabs.find((t) => t.key === selectedKey);
  const pins = tabs.filter((t) => t.pinned);
  const others = tabs.filter((t) => !t.pinned && t.key !== selectedKey);
  const [listRef, layout] = useRowLayout(
    pins.length,
    others.map((t) => t.key),
  );
  const more = useRef<HTMLButtonElement>(null);
  if (!selected) return null;
  const view = selected.view;
  const hasPage = !!selected.url && selected.url !== "about:blank";
  const shown = new Set(layout.shown);
  const hidden = others.filter((t) => !shown.has(t.key));
  const count = hidden.length;
  const moreTabs = count === 0 ? "" : count === 1 ? tx("1 more tab") : tx`${count} more tabs`;

  const openMenu = () => {
    const r = more.current?.getBoundingClientRect();
    if (!r) return;
    const items: MenuItem[] = [];
    for (const tab of hidden)
      items.push({
        label: tabTitleOf(tab.key),
        verbatim: true,
        icon: tab.agent || tab.request ? "agent-claude" : "web",
        hint: tabTip(tab, tx),
        run: () => void executeAction("browser.selectTab", { tab: tab.key }),
      });
    if (hidden.length) items.push({ kind: "separator" });
    if (layout.narrow && selected.request) {
      const decline = { tab: selected.key, choice: "decline" };
      items.push(
        {
          label: tx("Decline"),
          hint: tx("Claude keeps reading this tab and works in its own"),
          run: () => void executeAction("browser.answerRequest", decline),
        },
        { kind: "separator" },
      );
    }
    if (layout.narrow && !selected.pinned) {
      items.push({ kind: "action", action: "browser.closeTab", arg: { tab: selected.key } }, { kind: "separator" });
    }
    items.push(...pageItems(selected, hasPage, tx));
    showContextMenu({ clientX: r.right, clientY: r.bottom }, items, { owner: more.current });
  };

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const target = e.target as HTMLElement;
    if (target.getAttribute("role") !== "tab") return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
    const next = all[all.indexOf(target) + (e.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  return (
    <Toolbar aria-label={tx("Browser")} className={clsx(styles.toolbar, driving(selected) && styles.driving)}>
      <IconButton
        icon="arrow-left"
        title={tx("Back")}
        disabled={!selected.canGoBack || view === null}
        onClick={() => view !== null && void browserNative.history(view, "back")}
      />
      <IconButton
        icon="arrow-right"
        title={tx("Forward")}
        disabled={!selected.canGoForward || view === null}
        onClick={() => view !== null && void browserNative.history(view, "forward")}
      />
      {selected.loading ? (
        <IconButton
          icon="close"
          title={tx("Stop Loading")}
          onClick={() => view !== null && void browserNative.history(view, "stop")}
        />
      ) : (
        <IconButton icon="refresh" action="browser.reload" actionArg={{ tab: selected.key }} disabled={!hasPage} />
      )}
      <div ref={listRef} role="tablist" aria-label={tx("Browser tabs")} className={styles.tabs} onKeyDown={onListKey}>
        {pins.map((tab) => (
          <PinnedTab key={tab.key} tab={tab} selected={tab.key === selectedKey} />
        ))}
        {pins.length > 0 && <span className={styles.pinDivider} aria-hidden="true" />}
        {tabs.map((tab) =>
          tab.key === selectedKey ? (
            <SelectedTab key={tab.key} tab={tab} only={tabs.length === 1} narrow={layout.narrow} />
          ) : !tab.pinned && shown.has(tab.key) ? (
            <OtherTab key={tab.key} tab={tab} icon={layout.narrow} />
          ) : null,
        )}
        <IconButton icon="plus" size="small" className={styles.newTab} action="browser.newTab" />
      </div>
      <ClaudeControl tab={selected} narrow={layout.narrow} />
      {layout.narrow ? (
        <Button
          ref={more}
          size="small"
          className={styles.overflow}
          aria-haspopup="menu"
          aria-label={moreTabs ? `${moreTabs} · ${tx("Page menu")}` : tx("Page menu")}
          title={moreTabs || tx("Page size, Web Inspector, Open in Safari")}
          onClick={openMenu}
        >
          {hidden.length > 0 && (
            <>
              {hidden.length}
              {hidden.some((t) => t.agent || t.request) && (
                <Icon name="agent-claude" size={10} className={styles.claudeMark} />
              )}
            </>
          )}
          <Icon name={hidden.length ? "chevron-down" : "more-horizontal"} size={12} />
        </Button>
      ) : (
        <IconButton
          ref={more}
          icon="more-horizontal"
          aria-haspopup="menu"
          title={tx`Page size ${sizeLabel}, Web Inspector, Open in Safari`}
          onClick={openMenu}
        />
      )}
    </Toolbar>
  );
}
