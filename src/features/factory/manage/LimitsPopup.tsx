/** "Limits for Table for Two": what is used, reserved and held, over the work it explains. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { CleanupReceipt, Decision, FactorySnapshot } from "@/platform/ipc";
import { Button, IconButton, T } from "@/ui";
import { factoryClient } from "../client";
import { answerDecision, declining, inOrder, wantsWords } from "../shared/decide";
import { bytes, clock } from "../shared/format";
import { LinkedText, Tag } from "../shared/ui";
import { LinkButton } from "./parts";
import { editNow, openSection, showPopup, useManage } from "./state";
import { Costs, Held, Meters } from "./Usage";
import styles from "./manage.module.css";

/** The question a full disk makes; its id names the limit it is about. */
export const isAboutDisk = (d: Pick<Decision, "id" | "kind">) => d.kind === "limit" && d.id.startsWith("limit-disk-");

/** What a cleanup would free now; `null` while that is not known. */
function useReclaimable(asked: boolean, revision: number): CleanupReceipt | null {
  const [preview, setPreview] = useState<CleanupReceipt | null>(null);
  useEffect(() => {
    if (!asked) return;
    let left = false;
    // Without an answer the button is not offered; "Clean Up…" says why.
    factoryClient()
      .cleanupPreview()
      .then(
        (p) => !left && setPreview(p),
        () => !left && setPreview(null),
      );
    return () => void (left = true);
  }, [asked, revision]);
  return asked ? preview : null;
}

function LimitRequest({ decision, revision }: { decision: Decision; revision: number }) {
  const tx = useTx();
  const no = declining(decision.options);
  const free = useReclaimable(isAboutDisk(decision), revision)?.freedBytes ?? 0;
  return (
    <section className={styles.ask} aria-label={decision.question}>
      <span className={styles.asking}>
        <T>Limit</T>
      </span>
      <h3>{decision.question}</h3>
      {decision.why && (
        <p>
          <LinkedText>{decision.why}</LinkedText>
        </p>
      )}
      {decision.recommendation && (
        <p>
          <b>{tx("The Lead suggests:")}</b> <LinkedText>{decision.recommendation}</LinkedText>
        </p>
      )}
      {decision.impact.map((line) => (
        <p key={line} className={styles.muted}>
          <LinkedText>{line}</LinkedText>
        </p>
      ))}
      <div className={styles.answers}>
        {free > 0 && (
          <Button size="small" variant="primary" onClick={() => useManage.setState({ cleaning: true })}>
            {tx`Clean Up ${bytes(free)} Now…`}
          </Button>
        )}
        {inOrder(decision.options)
          .filter((o) => !wantsWords(o))
          .map((o) => (
            <Button
              key={o.id}
              size="small"
              variant={o.recommended && free === 0 ? "primary" : o === no ? "ghost" : "secondary"}
              title={o.detail ?? undefined}
              onClick={() => void answerDecision(decision, o.id, null)}
            >
              {o.label}
            </Button>
          ))}
      </div>
    </section>
  );
}

export function LimitsPopup({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const box = useRef<HTMLElement>(null);
  const covered = useManage((s) => s.edit !== null || s.cleaning);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const asks = factory.decisions.filter((d) => d.kind === "limit" && d.state === "waiting");
  const place = tx`on ${factory.host.name}, at ${clock(factory.host.asOfMs)}`;
  return (
    <section
      ref={box}
      className={styles.popup}
      role="dialog"
      aria-label={tx("Limits")}
      tabIndex={-1}
      hidden={covered}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        showPopup(null);
      }}
    >
      <header>
        <h2>{tx`Limits for ${factory.title}`}</h2>
        <span className={styles.muted}>{place}</span>
        <span className={styles.grow} />
        <Button size="small" variant="ghost" onClick={() => editNow("limits")}>
          Change Limits…
        </Button>
        <IconButton icon="close" title="Close" onClick={() => showPopup(null)} />
      </header>
      <div className={styles.popupBody}>
        <div>
          <Meters factory={factory} />
          <Held factory={factory} />
        </div>
        <div>
          {asks.map((d) => (
            <LimitRequest key={d.id} decision={d} revision={factory.revision} />
          ))}
          <Costs factory={factory} most={3} />
          <div className={styles.answers}>
            <Button size="small" onClick={() => useManage.setState({ cleaning: true })}>
              Clean Up…
            </Button>
            <LinkButton
              onClick={() => {
                showPopup(null);
                void openSection("usage");
              }}
            >
              {tx("Show the record by day and task")}
            </LinkButton>
            {!factory.usage.cpuCores.enforced && <Tag tone="quiet">Measured, not enforced</Tag>}
          </div>
        </div>
      </div>
    </section>
  );
}
