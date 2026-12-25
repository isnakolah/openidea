/** How fresh the tickets and pull requests on the board are, and a way to read them now. */
import clsx from "clsx";
import { useRef, useState } from "react";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Icon, Menu, Spinner, tooltipAttrs, type MenuItem } from "@/ui";
import { duration, useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { ago, agoIn } from "../task/ticketModel";
import { isFixed, outsideCounts, outsideSources, syncOf } from "./model";
import { markSeen, readOutside } from "./updates";
import styles from "./work.module.css";

export function SyncButton({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const sync = syncOf(factory);
  // Another tool's board says itself when it was read, and can be read again there.
  if (!sync || factory.external === "inspect" || (factory.cards.length === 0 && !sync.first)) return null;
  const { reading, lastMs, problem } = sync;
  const label = reading
    ? tx("Reading Jira")
    : problem
      ? tx("Jira not reachable")
      : lastMs === null
        ? t("factory.notRead")
        : ago(lastMs, now);
  const away =
    lastMs === null
      ? tx("Jira does not answer.")
      : agoIn(lastMs, now, {
          fresh: () => tx`Jira does not answer. Cards show what was read ${duration(now - lastMs)} ago.`,
          ago: (age) => tx`Jira does not answer. Cards show what was read ${age} ago.`,
          on: (date) => tx`Jira does not answer. Cards show what was read ${date}.`,
        });
  const tip = problem
    ? `${away} ${worded(problem)}`
    : tx("Jira and Azure DevOps are read every minute. A card that changed gets a blue line until you open it.");
  const fixed = isFixed(factory);
  const counts = outsideCounts(factory);
  const items: MenuItem[] = [
    ...outsideSources(factory).map((s): MenuItem => {
      const n = counts[s.id] ?? 0;
      const last = s.id === "jira" ? lastMs : s.lastMs;
      const count =
        s.id === "azure"
          ? n === 1
            ? tx("1 pull request")
            : tx`${n} pull requests`
          : n === 1
            ? tx("1 ticket")
            : tx`${n} tickets`;
      const unread = problem !== null && s.id === "jira";
      const state =
        last === null
          ? unread
            ? tx("not reachable")
            : count
          : agoIn(last, now, {
              fresh: () =>
                unread ? tx`not reachable, last read ${duration(now - last)} ago` : tx`${count}, read just now`,
              ago: (age) => (unread ? tx`not reachable, last read ${age} ago` : tx`${count}, read ${age} ago`),
              on: (date) => (unread ? tx`not reachable, last read ${date}` : tx`${count}, read ${date}`),
            });
      return { kind: "header", label: `${s.title}: ${state}`, verbatim: true };
    }),
    ...(outsideSources(factory).length ? [{ kind: "separator" } as MenuItem] : []),
    { label: "Read Now", icon: "refresh", disabled: reading || !factory.host.connected, run: () => void readOutside() },
    {
      label: "Mark Everything as Seen",
      disabled: fixed || !factory.cards.some((c) => c.update),
      run: () => void markSeen([]),
    },
  ];
  return (
    <>
      <button
        ref={button}
        type="button"
        className={clsx(styles.sync, problem && !reading && styles.late)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        data-tooltip-focus=""
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tip, undefined, true)}
      >
        {reading ? <Spinner size={14} /> : <Icon name="refresh" size={14} />}
        <span>{label}</span>
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        items={open ? items : []}
        placement="bottom-end"
        aria-label={tx("Jira and Azure DevOps")}
      />
    </>
  );
}
