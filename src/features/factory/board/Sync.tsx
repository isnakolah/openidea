/** How fresh the tickets and pull requests on the board are, and a way to read them now. */
import clsx from "clsx";
import { useRef, useState } from "react";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Icon, Menu, Spinner, tooltipAttrs, type MenuItem } from "@/ui";
import { clock, duration, useNow } from "../shared/format";
import { isFixed, outsideSources, syncOf } from "./model";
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
  const age = lastMs === null ? "" : duration(now - lastMs);
  const label = reading
    ? tx("Reading Jira")
    : problem
      ? tx("Jira not reachable")
      : lastMs === null
        ? t("factory.notRead")
        : now - lastMs < 60_000
          ? tx("just now")
          : tx`${age} ago`;
  const tip = problem ?? tx("When Jira and Azure DevOps were last read");
  const fixed = isFixed(factory);
  const items: MenuItem[] = [
    ...outsideSources(factory).map((s): MenuItem => {
      const time = s.lastMs === null ? null : clock(s.lastMs);
      return { kind: "header", label: time === null ? s.title : tx`${s.title}, read at ${time}`, verbatim: true };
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
