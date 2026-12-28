/** The Follow switch: first in the status bar of every window, and beside it who is followed. */
import { useRef, useSyncExternalStore, type CSSProperties } from "react";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import type { FollowChoice } from "@/workbench/contributions";
import { canFollow, followChoices, isFollowOn, watchFollow } from "./who";
import styles from "./FollowSwitch.module.css";

/** Who to Follow is open. */
export const useWho = create<{ open: boolean }>(() => ({ open: false }));
const close = () => useWho.setState({ open: false });

let version = 0;
const subscribe = (changed: () => void) =>
  watchFollow(() => {
    version++;
    changed();
  });

export function FollowSwitch() {
  const tx = useTx();
  useSyncExternalStore(subscribe, () => version);
  const open = useWho((s) => s.open);
  const arrow = useRef<HTMLButtonElement>(null);
  const on = isFollowOn();
  const can = canFollow();
  const choices = can ? followChoices() : [];
  const whom = choices.find((c) => c.current);
  const row = (c: FollowChoice): MenuItem => ({
    id: c.id,
    label: c.label,
    verbatim: true,
    icon: c.icon ?? `role-${c.role}`,
    checked: c.current,
    run: c.follow,
  });
  const isSession = (c: FollowChoice) => c.id.startsWith("session:");
  // The menu leaves out a separator with nothing before or after it.
  const items: MenuItem[] = [
    ...choices.filter((c) => !isSession(c)).map(row),
    { kind: "separator" },
    ...choices.filter(isSession).map(row),
  ];
  const keys = shortcutLabel("agents.toggleFollow");
  return (
    <span
      className={styles.switch}
      style={whom?.color ? ({ "--followed": whom.color } as CSSProperties) : undefined}
      // A disabled button gets no pointer events: this says why.
      {...(can ? {} : tooltipAttrs(tx("No agent is working"), undefined, true))}
    >
      <IconButton
        icon="follow"
        size="small"
        className={styles.toggle}
        action="agents.toggleFollow"
        title={on ? "Stop Following" : "Follow"}
        aria-label="Follow"
        pressed={on}
        disabled={!can}
        {...(!on && whom ? tooltipAttrs(whom.action, keys, true) : {})}
      />
      {on && whom && (
        <span className={styles.face}>
          {whom.role ? <RoleFace role={whom.role} title={whom.label} /> : <Icon name={whom.icon!} label={whom.label} />}
        </span>
      )}
      <IconButton
        ref={arrow}
        icon="chevron-down"
        size="small"
        iconSize={12}
        className={styles.arrow}
        title="Who to Follow"
        aria-haspopup="menu"
        aria-expanded={open && can}
        disabled={!can}
        onClick={() => useWho.setState({ open: !open })}
      />
      <Menu
        open={open && can}
        onClose={close}
        anchor={arrow}
        items={items}
        placement="top-start"
        aria-label="Who to Follow"
      />
    </span>
  );
}
