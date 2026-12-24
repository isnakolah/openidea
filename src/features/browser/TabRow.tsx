/**
 * The browser pane's one row: history, the pinned tabs, the tabs, New Tab, what the page is doing,
 * the way out to the default browser and the page menu. The selected tab is the address field; the
 * others show a favicon and a title, shrink first, and in a narrow pane become icons and then
 * entries of the overflow menu.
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
  isBusy,
  PAGE_SIZES,
  rowLayout,
  securityBadge,
  tileOf,
  type RowLayout,
} from "./model";
import { PageStatusSlot } from "./PageStatus";
import { browserNative } from "./native";
import { orderedTabs, tabTitleOf, updateTab, useBrowser, type BrowserTab } from "./store";
import styles from "./Browser.module.css";

const TONES = [styles.tone0, styles.tone1, styles.tone2, styles.tone3];

const driving = (tab: BrowserTab) => !!tab.agent && !tab.tookOver;
/** The user took it from Claude, and has it until they give it back. */
const yours = (tab: BrowserTab) => !!tab.agent && tab.tookOver;

/** What a tab shows before its name: loading, a failed load, or its favicon tile. */
function TabMark({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (isBusy(tab)) return <Spinner size={14} label={tx("Loading")} className={styles.mark} />;
  if (tab.error || tab.crashed)
    return <Icon name="warning" size={14} className={styles.markWarning} label={tx("The page didn't load")} />;
  const tile = tileOf(tab.url, tab.title);
  const asleep = tab.asleep && styles.asleep;
  if (!tile.letter) return <Icon name="web" size={14} className={styles.mark} aria-hidden="true" />;
  return (
    <span className={clsx(styles.tile, TONES[tile.tone], asleep)} aria-hidden="true">
      {tile.letter}
    </span>
  );
}

/** Claude's mark on a tab that isn't the selected one. */
function ClaudeMark({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (tab.request)
    return (
      <Icon name="agent-claude" size={12} className={styles.claudeAsks} label={tx("Claude asks to use this tab")} />
    );
  if (yours(tab)) return <span className={styles.yours}>{tx("Yours")}</span>;
  if (tab.stoppedByPin)
    return <Icon name="pause" size={12} className={styles.claudeMark} label={tx("Claude paused here")} />;
  if (tab.agent)
    return <Icon name="agent-claude" size={12} className={styles.claudeMark} label={tx("Claude is using this tab")} />;
  return null;
}

function tabTip(tab: BrowserTab, tx: ReturnType<typeof useTx>): string {
  return [
    tab.pinned ? tx("Pinned") : "",
    tabTitleOf(tab.key),
    tab.request
      ? tx("Claude asks to use this tab")
      : yours(tab)
        ? tx("You took over this tab")
        : tab.stoppedByPin
          ? tx("Claude paused here")
          : tab.agent
            ? tx("Claude is using this tab")
            : "",
    tab.asleep ? tx("Sleeping") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What its marks say besides: read after the name, and shown in the tooltip. */
function tabState(tab: BrowserTab, tx: ReturnType<typeof useTx>): string {
  return [
    tabTip(tab, tx),
    !isBusy(tab) && (tab.error || tab.crashed) ? tx("The page didn't load") : "",
    tab.changed ? tx("Changed while you were away") : "",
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
      title={tabState(tab, tx)}
      className={clsx(styles.pin, selected && styles.pinSelected)}
      onClick={() => void executeAction("browser.selectTab", { tab: tab.key })}
      onContextMenu={(e) => tabMenu(e, tab)}
    >
      <TabMark tab={tab} />
      {tab.stoppedByPin ? (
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
  // A tab's marks are no elements of their own to a screen reader: the tooltip says them after this name.
  const name = [
    isBusy(tab) ? tx("Loading") : "",
    tabTitleOf(tab.key),
    yours(tab) ? tx("Yours") : "",
    tab.changed ? tx("Changed while you were away") : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={clsx(styles.tab, icon && styles.tabIcon)} onContextMenu={(e) => tabMenu(e, tab)}>
      <button
        type="button"
        role="tab"
        aria-selected={false}
        aria-label={icon || tab.asleep ? tip : name}
        title={tabState(tab, tx)}
        className={styles.tabButton}
        onClick={() => void executeAction("browser.selectTab", { tab: tab.key })}
        onAuxClick={(e) => e.button === 1 && void executeAction("browser.closeTab", { tab: tab.key })}
      >
        <TabMark tab={tab} />
        {!icon && <span className={styles.tabTitle}>{tabTitleOf(tab.key)}</span>}
        {!icon && <ClaudeMark tab={tab} />}
        {/* The mark a sleeping project has. The name of the tab says it. */}
        {!icon && tab.asleep && <Icon name="moon" size={12} className={styles.mark} />}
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

/** Inside the address field: Claude driving (with its step), asking or stopped, or that the tab is the user's. */
function ClaudeChip({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (tab.request)
    return (
      <span className={clsx(styles.chip, styles.chipAsks)} role="status" title={tab.request.reason}>
        <Icon name="agent-claude" size={10} />
        {tx("Claude asks")}
      </span>
    );
  if (yours(tab))
    return (
      <span
        className={styles.yours}
        title={tx("You took over this tab: Claude leaves it alone until you hand it back")}
      >
        {tx("Yours")}
      </span>
    );
  if (tab.stoppedByPin)
    return (
      <span className={styles.chip} title={tx("Pinned tabs are yours: Claude stopped here and will open its own tab")}>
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
  const [writing, setWriting] = useState(false);
  const [invalid, setInvalid] = useState(false);
  // What was typed stays when the user goes elsewhere; once the page has moved on it no longer applies.
  const draft = tab.draft && (writing || tab.draft.at === tab.url) ? tab.draft.text : null;
  const setDraft = (text: string | null) => updateTab(tab.key, { draft: text === null ? null : { text, at: tab.url } });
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
      {isBusy(tab) ? (
        <Spinner size={14} label={tx("Loading")} className={styles.mark} />
      ) : badge === "secure" ? (
        <Icon name="lock" size={12} className={styles.markSecure} label={tx("Secure connection")} />
      ) : badge === "insecure" ? (
        <Icon name="unlock" size={12} className={styles.mark} label={tx("Not secure")} />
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
        onFocus={() => setWriting(true)}
        onBlur={() => {
          setWriting(false);
          if (draft !== null) setDraft(draft.trim() && draft !== displayUrl(tab.url) ? draft : null);
        }}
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

/**
 * The answer Claude waits for when it asks for the selected tab. A narrow pane keeps the one
 * answer and drops the key hint; Decline is in the overflow menu there.
 */
function ClaudeRequest({ tab, narrow }: { tab: BrowserTab; narrow: boolean }) {
  const tx = useTx();
  if (!tab.request) return null;
  const who = tab.request.title || "Claude";
  const reason = tab.request.reason;
  return (
    <>
      <Button
        size="small"
        className={styles.handOver}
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
      {isBusy(selected) ? (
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
      <ClaudeRequest tab={selected} narrow={layout.narrow} />
      {hasPage && <PageStatusSlot tab={selected} />}
      <IconButton
        action="browser.openInDefaultBrowser"
        icon="external-link"
        actionArg={{ tab: selected.key }}
        disabled={!hasPage}
      />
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
      {selected.load?.phase === "loading" && (
        <span
          className={styles.progress}
          style={{ transform: `scaleX(${Math.max(0.05, selected.progress)})` }}
          aria-hidden="true"
        />
      )}
    </Toolbar>
  );
}
