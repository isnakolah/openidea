/**
 * On the closed Done column: how many of its released changes fail in Azure and how many wait for an
 * approval, with the marks the cards' Azure chips use. Read only while Azure is set up.
 */
import { useEffect } from "react";
import { tx, useTx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { chipOf, mergedPullRequest, type MergedPr } from "../delivery";
import { useDeliveries, useDeliveryReady, wantDelivery } from "../deliveryStore";
import { Mark } from "../parts/Mark";
import styles from "./doneRail.module.css";

/** The newest done cards looked at: older releases rarely still fail or wait. */
const MOST = 20;

export interface DoneNews {
  failing: number;
  waits: number;
  /** "2 releases failing in nonprod, 1 waits for your approval"; empty when nothing is wrong. */
  text: string;
}

const NONE: DoneNews = { failing: 0, waits: 0, text: "" };

export function useDoneNews(cards: readonly TaskCard[]): DoneNews {
  const ready = useDeliveryReady();
  const prs = ready
    ? cards
        .slice(0, MOST)
        .map(mergedPullRequest)
        .filter((p): p is MergedPr => p !== null)
    : [];
  const key = prs.map((p) => `${p.id}:${p.mergeCommit ?? ""}`).join(",");
  useEffect(() => {
    if (!key) return;
    const offs = key.split(",").map((k) => {
      const [id = "", commit = ""] = k.split(":");
      return wantDelivery({ id: Number(id), mergeCommit: commit || null });
    });
    return () => offs.forEach((off) => off());
  }, [key]);
  const byPr = useDeliveries((s) => s.byPr);
  if (!prs.length) return NONE;
  let failing = 0;
  let waits = 0;
  const where = new Set<string>();
  for (const p of prs) {
    const delivery = byPr[p.id]?.delivery;
    const chip = delivery ? chipOf(delivery) : null;
    if (chip?.state === "failing") {
      failing++;
      where.add(chip.env);
    } else if (chip?.state === "waits") waits++;
  }
  const parts: string[] = [];
  const env = [...where].join(", ");
  if (failing === 1) parts.push(tx`1 release failing in ${env}`);
  else if (failing > 1) parts.push(tx`${failing} releases failing in ${env}`);
  if (waits === 1) parts.push(tx("1 waits for your approval"));
  else if (waits > 1) parts.push(tx`${waits} wait for your approval`);
  return { failing, waits, text: parts.join(", ") };
}

/** The two counts, each with its mark; nothing when both are 0. */
export function DoneRailNews({ news }: { news: DoneNews }) {
  useTx();
  if (!news.failing && !news.waits) return null;
  return (
    <span className={styles.news} aria-hidden="true">
      {news.failing > 0 && (
        <span className={styles.count}>
          <Mark state="failing" iconOnly size={12} tip={null} label="" />
          <span>{news.failing}</span>
        </span>
      )}
      {news.waits > 0 && (
        <span className={styles.count}>
          <Mark state="waits" iconOnly size={12} tip={null} label="" />
          <span>{news.waits}</span>
        </span>
      )}
    </span>
  );
}
