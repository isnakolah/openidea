import type { CSSProperties } from "react";
import { executeAction } from "@/platform/actions";
import { useI18n } from "@/platform/i18n";
import { BarButton } from "@/ui";
import { useNow } from "../shared/format";
import { useFactory } from "../store";
import { limitsRing, ringText, tightest } from "./limits";
import { showPopup, useManage } from "./state";
import styles from "./limits.module.css";

/** A ring in the status bar that fills with the tightest limit; its tooltip names that limit. */
export function SpendStatus() {
  // Its words come from `tx`: another language draws them again.
  useI18n((s) => s.texts);
  const factory = useFactory((s) => s.factory);
  const open = useManage((s) => s.popup === "limits");
  const now = useNow();
  if (!factory || factory.external !== "none") return null;
  const { usage } = factory;
  const top = tightest(usage, now);
  const text = ringText(usage, now);
  return (
    <BarButton
      ref={(el) => {
        limitsRing.current = el;
      }}
      className={styles.ring}
      data-tone={top?.tone ?? "ok"}
      aria-label={text}
      aria-haspopup="dialog"
      aria-expanded={open}
      tooltip={text}
      onClick={(e) => {
        if (open) return showPopup(null);
        // WebKit doesn't focus a clicked button, and the popup gives the focus back to where it was.
        e.currentTarget.focus();
        void executeAction("factory.limits.open");
      }}
    >
      <span aria-hidden="true" style={{ "--fill": `${Math.min(100, top?.percent ?? 0)}%` } as CSSProperties} />
      {(usage.queue?.length ?? 0) > 0 && <i aria-hidden="true" />}
    </BarButton>
  );
}
