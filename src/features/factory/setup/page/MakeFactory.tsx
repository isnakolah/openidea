/** Settings › Software Factory in a project without one. */
import { useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { primaryKeyBinding, shortcutLabel, useKeymap } from "@/platform/keymap";
import { useTx } from "@/platform/i18n";
import { Button, Icon } from "@/ui";
import { factoryClient } from "../../client";
import { useManage } from "../../manage/state";
import { worded } from "../../shared/hostWords";
import { refreshFactory } from "../../store";
import { useSetup } from "../store";
import { useProjectName } from "./names";
import styles from "./page.module.css";

const SEARCH = "navigate.searchEverywhere";

/** The page opens in the project's window; a Settings window of its own is closed last, or nothing would follow. */
async function make(): Promise<void> {
  if (useManage.getState().overlays) {
    await executeAction("settings.close");
    await executeAction("factory.setup.enable");
  } else {
    await executeAction("factory.setup.enable");
    await executeAction("settings.close");
  }
}

export function MakeFactory() {
  const tx = useTx();
  const project = useProjectName();
  const external = useSetup((s) => s.setup?.external === "inspect");
  useKeymap();
  const [kept, setKept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let left = false;
    factoryClient()
      .kept()
      .then((is) => !left && setKept(is))
      .catch(() => {});
    return () => {
      left = true;
    };
  }, []);

  const turnOn = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await factoryClient().turnOn(false);
      await refreshFactory();
    } catch (e) {
      setProblem(e instanceof Error ? worded(e.message) : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!project) return <p className={styles.muted}>{tx("Open a project to make it a factory.")}</p>;
  const keys = shortcutLabel(SEARCH);
  const twice = primaryKeyBinding(SEARCH) === "Shift Shift";
  return (
    <div className={styles.make}>
      <div className={styles.project}>
        <Icon name="folder" />
        <b>{project}</b>
        <span>{kept ? tx("Turned off") : tx("Not a factory")}</span>
        <span className={styles.grow} />
        {kept ? (
          <Button variant="primary" disabled={busy} onClick={() => void turnOn()}>
            Turn On
          </Button>
        ) : (
          <Button variant="primary" disabled={external} onClick={() => void make()}>
            Make It a Factory
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className={styles.failed}>
          {problem}
        </p>
      )}
      <p className={styles.muted}>
        {external
          ? tx("Another tool already runs this project. The factory can show its work, but it changes nothing.")
          : kept
            ? tx("Turn it on to go on with the same cards, conversations and versions.")
            : tx(
                "A team of agents reads the project and shows you a plan on the Work tab. Nothing changes before you start.",
              )}
      </p>
      {!kept && !external && (
        <p className={styles.muted}>
          {twice
            ? tx("Also in Search Everywhere: press Shift twice and type factory.")
            : keys
              ? tx`Also in Search Everywhere: press ${keys} and type factory.`
              : tx("Also in Search Everywhere: type factory.")}
        </p>
      )}
    </div>
  );
}
