/** Above the recent projects: start a factory project, and what the existing ones are doing. */
import { useEffect, useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { FactoryProject } from "@/platform/ipc";
import { Icon, T } from "@/ui";
import { factoryClient } from "../client";
import styles from "./setup.module.css";

const REFRESH_MS = 20_000;

function projectLine(p: FactoryProject): string {
  const needs = p.needsYou === 1 ? tx("1 thing needs you") : p.needsYou ? tx`${p.needsYou} things need you` : "";
  const work = p.paused ? tx("Paused") : p.running === 0 ? tx("Nothing running") : tx`${p.running} at work`;
  return needs ? `${work} · ${needs}` : work;
}

export function WelcomeFactories() {
  const tx = useTx();
  const [projects, setProjects] = useState<FactoryProject[]>([]);
  useEffect(() => {
    // A host without factories, or one that can't answer, shows only the entry.
    const load = () =>
      void factoryClient()
        .projects()
        .then(setProjects, () => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <section className={styles.band} aria-label={tx("Factory projects")}>
      <button type="button" className={styles.entry} onClick={() => void executeAction("factory.setup.new")}>
        <Icon name="hot-reload" size={20} />
        <span>
          <b>
            <T>New Factory Project</T>
          </b>
          <span>
            <T>Say what you want built. A team of agents plans, builds and tests it.</T>
          </span>
        </span>
      </button>
      <ul className={styles.projects}>
        {projects.map((p) => (
          <li key={p.root}>
            <button
              type="button"
              className={styles.project}
              title={p.root}
              onClick={() => void executeAction("file.openPaths", [p.root])}
            >
              {p.paused ? (
                <Icon name="pause" size={12} />
              ) : (
                <i className={clsx(styles.dot, p.needsYou > 0 && styles.dotNeeds)} aria-hidden="true" />
              )}
              <span>
                <b>{p.title}</b>
                <span className={styles.muted}>{projectLine(p)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
