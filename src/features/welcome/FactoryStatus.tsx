/** What the factory of a project does, in a few quiet words beside its name. */
import clsx from "clsx";
import { tx, useTx } from "@/platform/i18n";
import type { FactoryProject } from "@/platform/ipc";
import { Icon } from "@/ui";
import styles from "./rows.module.css";

type Doing = Pick<FactoryProject, "paused" | "running" | "needsYou">;

export function factoryLine({ paused, running, needsYou }: Doing): string {
  if (paused) {
    if (!needsYou) return tx("Paused");
    return needsYou === 1 ? tx("Paused, 1 needs you") : tx`Paused, ${needsYou} need you`;
  }
  if (!needsYou) return running ? tx`${running} at work` : tx("Nothing running");
  if (!running) return needsYou === 1 ? tx("1 needs you") : tx`${needsYou} need you`;
  return needsYou === 1 ? tx`1 needs you, ${running} at work` : tx`${needsYou} need you, ${running} at work`;
}

export function FactoryStatus({ factory }: { factory: Doing }) {
  // Words follow the language.
  useTx();
  return (
    <span className={styles.status}>
      {factory.paused && !factory.needsYou ? (
        <Icon name="pause" size={12} />
      ) : (
        <i className={clsx(styles.dot, factory.needsYou > 0 && styles.dotNeeds)} aria-hidden="true" />
      )}
      <span className={styles.statusText}>{factoryLine(factory)}</span>
    </span>
  );
}
