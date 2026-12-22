/** Over the Work tab: its views, and at the right what the shown one can do. */
import clsx from "clsx";
import { useRef, useState, type RefCallback } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { IconButton, Menu, tooltipAttrs } from "@/ui";
import { showAgentView } from "@/workbench/contributions";
import { LEAD_ROW } from "../place/rows";
import { setView } from "./view";
import { useWorkEntries, useWorkView, type WorkView } from "./workViews";
import styles from "./work.module.css";

const VIEWS: readonly [WorkView, string][] = [
  ["board", "Board"],
  ["standup", "Standup"],
  ["design", "Design"],
  ["browser", "Browser"],
  ["health", "Health"],
];

export function WorkBar({
  factory,
  slot,
}: {
  factory: FactorySnapshot;
  /** Where the shown view puts its own controls. */
  slot: RefCallback<HTMLElement>;
}) {
  const tx = useTx();
  const entries = useWorkEntries();
  const current = useWorkView();
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.bar}>
      <nav aria-label={tx("Views")} className={styles.views}>
        {VIEWS.map(([id, title]) => {
          const entry = entries.find((e) => e.id === id);
          if (id !== "board" && !entry) return null;
          const news = entry?.dot?.(factory) ?? null;
          const tone = entry?.tone ?? (id === "health" ? "info" : "warning");
          return (
            <button
              key={id}
              type="button"
              className={styles.view}
              data-work-view={id}
              aria-current={id === current ? "page" : undefined}
              onClick={() => setView(factory.projectId, { view: id, resume: false, adding: false })}
              {...tooltipAttrs(news ?? undefined, undefined, true)}
            >
              {tx(title)}
              {news !== null && (
                <i role="img" aria-label={news} className={clsx(styles.dot, tone === "info" && styles.info)} />
              )}
            </button>
          );
        })}
      </nav>
      <div ref={slot} className={styles.own} />
      <IconButton
        ref={moreButton}
        icon="more"
        title="More Pages"
        aria-haspopup="menu"
        aria-expanded={more}
        onClick={() => setMore(!more)}
      />
      <Menu
        open={more}
        onClose={() => setMore(false)}
        anchor={moreButton}
        placement="bottom-end"
        aria-label={tx("More Pages")}
        items={[
          { label: "Plan", icon: "document", run: () => void executeAction("factory.plan.open") },
          { label: "All Live", icon: "people", run: () => showAgentView(LEAD_ROW, "all") },
          { label: "Team", icon: "people", run: () => void executeAction("factory.team.open", {}) },
        ]}
      />
    </div>
  );
}
