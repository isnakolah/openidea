/**
 * Who a new message goes to, in the bottom row of the box it is written in: the Lead, or an agent
 * of your own. Shows only while a new message is written and there is someone to choose.
 */
import { useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Icon, List, Popup } from "@/ui";
import {
  agentRecipients,
  useAgentPlace,
  useAgentRevision,
  writeToAgent,
  type AgentRecipient,
} from "@/workbench/contributions";
import { useAgents } from "../store";
import styles from "./RecipientChoice.module.css";

const ROW = 40;
const HEADING = 26;

type Item = { heading: string } | AgentRecipient;
const isHeading = (item: Item): item is { heading: string } => "heading" in item;

export function RecipientChoice() {
  const tx = useTx();
  const writing = useAgentPlace((s) => s.writing);
  // The recipients come from the sources, and yours are named after the agent the box is set to.
  useAgentRevision();
  useAgents((s) => s.draft.provider);
  useAgents((s) => s.providers);
  const all = agentRecipients();
  const to = all.find((r) => r.id === writing);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const items = useMemo<Item[]>(() => {
    const groups = [...new Set(all.map((r) => r.group))];
    return groups.flatMap((group): Item[] => [{ heading: group }, ...all.filter((r) => r.group === group)]);
  }, [all]);
  if (!to || all.length < 2) return null;
  const choose = (item: Item) => {
    if (isHeading(item)) return;
    setOpen(false);
    writeToAgent(item.id);
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.choice}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${tx("Who gets this")}: ${to.title}`}
        title={to.detail}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.name}>{to.title}</span>
        <Icon name="chevron-down" size={12} className={styles.chevron} />
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top-start"
        role="presentation"
        className={styles.popup}
      >
        <div style={{ height: items.reduce((sum, item) => sum + (isHeading(item) ? HEADING : ROW), 0) }}>
          <List<Item>
            aria-label={tx("Who gets this")}
            className={styles.list}
            items={items}
            getKey={(item) => (isHeading(item) ? `group:${item.heading}` : item.id)}
            isSection={isHeading}
            renderSection={(item) => (isHeading(item) ? item.heading : null)}
            rowHeight={ROW}
            sectionHeight={HEADING}
            defaultActiveIndex={items.indexOf(to)}
            hoverSelects
            autoFocus
            onActivate={choose}
            renderItem={(item) =>
              isHeading(item) ? null : (
                <span className={clsx(styles.row, item === to && styles.chosen)}>
                  {item.badge && <span className={styles.badge}>{item.badge}</span>}
                  <span className={styles.words}>
                    <span className={styles.title}>{item.title}</span>
                    <span className={styles.detail}>{item.detail}</span>
                  </span>
                  {item === to && <Icon name="check" size={14} label={tx("Chosen")} />}
                </span>
              )
            }
          />
        </div>
      </Popup>
    </>
  );
}
