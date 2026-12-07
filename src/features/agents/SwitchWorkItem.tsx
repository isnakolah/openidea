/**
 * Switch Work Item (⌥⇧N, the panel header's title): work items with something waiting first,
 * the previous item preselected; typing filters. ↩ moves the window into the item, ⌥↩ opens
 * only its chat, ⌘↩ opens it in a new window.
 */
import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTx } from "@/platform/i18n";
import { formatBinding, hostBinding, shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { List, Popup, SearchField } from "@/ui";
import { useAgents } from "./store";
import { switchToWorkItem, type SwitchMode } from "./workItemSwitch";
import { closeSwitcher, useWorkItemUi, useWorkItems } from "./workItemState";
import { currentWorkItem, leadTask, sessionState, switcherItems, switcherPreselect, type WorkItem } from "./workItems";
import { SessionStateMark, itemLabel } from "./WorkView";
import styles from "./SwitchWorkItem.module.css";

const modeOf = (e: { altKey: boolean; metaKey: boolean; ctrlKey: boolean }): SwitchMode =>
  e.altKey ? "chat" : e.metaKey || e.ctrlKey ? "window" : "workspace";

export function SwitchWorkItemOverlay() {
  const open = useWorkItemUi((s) => s.switcher.open);
  const anchor = useWorkItemUi((s) => s.switcher.anchor);
  if (!open) return null;
  return <SwitchWorkItemPopup anchor={anchor} />;
}

function SwitchWorkItemPopup({ anchor }: { anchor: HTMLElement | null }) {
  const tx = useTx();
  const items = useWorkItems();
  const root = useProject((s) => s.project?.root);
  const docked = useAgents((s) => s.docked);
  const previous = useWorkItemUi((s) => s.previous);
  const current = currentWorkItem(items, root, docked);
  const [query, setQuery] = useState("");
  const list = useMemo(() => switcherItems(items, query), [items, query]);
  const [active, setActive] = useState(() => switcherPreselect(list, previous?.id, current?.id));
  const choose = (item: WorkItem | undefined, mode: SwitchMode) => {
    if (!item) return;
    closeSwitcher();
    void switchToWorkItem(item, mode);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!list.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + list.length) % list.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(list[active], modeOf(e));
    }
  };
  const shortcut = shortcutLabel("agents.switchWorkItem");
  return (
    <Popup
      open
      anchor={anchor ?? "center"}
      placement="bottom-start"
      offset={4}
      onClose={closeSwitcher}
      aria-label={tx("Switch Work Item")}
      className={styles.popup}
      autoFocus
      trapFocus
    >
      <div className={styles.header}>
        <span className={styles.title}>{tx("Switch Work Item")}</span>
        {shortcut && <span className={styles.shortcut}>{shortcut}</span>}
      </div>
      <div className={styles.search}>
        <SearchField
          data-autofocus
          value={query}
          onChange={(q) => {
            setQuery(q);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={tx("Search work items")}
          aria-label={tx("Search work items")}
        />
      </div>
      <List
        className={styles.list}
        aria-label={tx("Work items")}
        items={list}
        getKey={(item) => item.id}
        rowHeight={40}
        focusable={false}
        hoverSelects
        activeIndex={active}
        onActiveChange={setActive}
        onActivate={(item, _i, e) => choose(item, modeOf(e))}
        empty={<div className={styles.empty}>{tx("No matching work items")}</div>}
        renderItem={(item) => {
          const lead = leadTask(item);
          return (
            <div className={styles.row}>
              <span className={styles.line}>
                {item.key && <span className={styles.key}>{item.key}</span>}
                <span className={styles.itemTitle}>{item.id === "none" ? tx("Not linked yet") : item.title}</span>
                {item.id === current?.id && <span className={styles.tag}>{tx("current")}</span>}
                {item.id === previous?.id && <span className={styles.tag}>{tx("previous")}</span>}
                {lead && <SessionStateMark state={sessionState(lead, item)} compact />}
              </span>
              <span className={styles.detail}>
                {[lead?.title, item.branch].filter(Boolean).join(" · ") || itemLabel(item)}
              </span>
            </div>
          );
        }}
      />
      <div className={styles.footer}>
        {`${formatBinding("Enter")} ${tx("switch the workspace")} · ${formatBinding("Alt+Enter")} ${tx(
          "open the chat only",
        )} · ${formatBinding(hostBinding("Meta+Enter"))} ${tx("in a new window")}`}
      </div>
    </Popup>
  );
}
