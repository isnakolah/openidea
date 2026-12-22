/** What waits in Health, said once under the Lead's conversation. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { factoryClient } from "../client";
import styles from "./lead.module.css";
import { openWorkView } from "./workViews";

/** The record changes many times a minute; the suggestions of a retrospective don't. */
const AGAIN_MS = 60_000;

/** Suggestions nobody said yes or no to. */
function useSuggestions({ projectId, revision }: FactorySnapshot): number {
  const [found, setFound] = useState({ projectId, count: 0 });
  const read = useRef({ projectId: "", atMs: 0 });
  useEffect(() => {
    const look = () => {
      read.current = { projectId, atMs: Date.now() };
      factoryClient()
        .retros()
        .then((retros) => {
          const open = retros.flatMap((r) => r.proposals).filter((p) => p.approved === null);
          setFound({ projectId, count: new Set(open.map((p) => p.id)).size });
        })
        // The line is a hint: without an answer there is none.
        .catch(() => undefined);
    };
    const since = read.current.projectId === projectId ? Date.now() - read.current.atMs : AGAIN_MS;
    const timer = setTimeout(look, Math.max(0, AGAIN_MS - since));
    return () => clearTimeout(timer);
  }, [projectId, revision]);
  return found.projectId === projectId ? found.count : 0;
}

export function HealthLine({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const count = useSuggestions(factory);
  if (!count) return null;
  return (
    <p className={styles.health}>
      {count === 1 ? tx("One suggestion waits in Health.") : tx`${count} suggestions wait in Health.`}{" "}
      <button type="button" className={styles.link} onClick={() => void openWorkView("health")}>
        {tx("Open Health")}
      </button>
    </p>
  );
}
