/** The question a reached limit makes, in the popup and on top of the limits page. */
import { useEffect, useState, type MouseEvent } from "react";
import { useTx } from "@/platform/i18n";
import type { CleanupReceipt, Decision } from "@/platform/ipc";
import { Button } from "@/ui";
import { factoryClient } from "../client";
import { answerDecision, declining, inOrder, wantsWords } from "../shared/decide";
import { bytes } from "../shared/format";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { LinkedText } from "../shared/ui";
import { keyTip } from "./rowKeys";
import styles from "./limits.module.css";

/** The question a full disk makes; its id names the limit it is about. */
const isAboutDisk = (d: Pick<Decision, "id" | "kind">) => d.kind === "limit" && d.id.startsWith("limit-disk-");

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

/** Opens a dialog and leaves the focus on what opened it: WebKit doesn't focus a clicked button. */
export type OpenDialog = (e: MouseEvent<HTMLElement>) => void;

interface LimitRequestProps {
  decision: Decision;
  revision: number;
  cleanUp: OpenDialog;
}

/** A question about a limit, answered where it stands. */
export function LimitRequest({ decision, revision, cleanUp }: LimitRequestProps) {
  const tx = useTx();
  const no = declining(decision.options);
  const free = useReclaimable(isAboutDisk(decision), revision)?.freedBytes ?? 0;
  return (
    <section className={styles.ask} aria-label={withNames(worded(decision.question))}>
      <h3>{withNames(worded(decision.question))}</h3>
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
        <p key={line} className={styles.quiet}>
          <LinkedText>{line}</LinkedText>
        </p>
      ))}
      <div className={styles.answers}>
        {free > 0 && (
          <Button size="small" variant="primary" onClick={cleanUp}>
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
              {...(o.detail ? keyTip(withNames(worded(o.detail))) : {})}
              onClick={() => void answerDecision(decision, o.id, null)}
            >
              {o.label}
            </Button>
          ))}
      </div>
    </section>
  );
}
