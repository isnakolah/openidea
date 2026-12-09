import { useTx } from "@/platform/i18n";
import { Button, Checkbox } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { useState } from "react";
import { CardFrame } from "./CardFrame";
import { readFindings, type Finding, type Severity } from "./data";
import { FileLink } from "./links";
import styles from "./WorkflowCards.module.css";

/** The actions of the findings card's own buttons: `workflow.card.findings.<id>`. */
export const FIX_SELECTED_ACTION = "fixSelected";
export const SKIP_ALL_ACTION = "skipAll";

const SEVERITY_TITLES: Record<Severity, string> = {
  blocker: "Blocker",
  major: "Major",
  minor: "Minor",
  info: "Note",
};

/** Findings that start ticked: everything open except notes. */
function initialSelection(findings: Finding[]): Set<string> {
  return new Set(findings.filter((f) => !f.fixed && f.severity !== "info").map((f) => f.id));
}

/** The pre-review's findings: tick the ones to fix, then Fix selected (n) or Skip all. */
export function FindingsCard(props: ChatCardProps) {
  const t = useTx();
  const data = readFindings(props.card.data);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  if (!data) return props.fallback;
  const open = data.findings.filter((f) => !f.fixed);
  const selected = picked ?? initialSelection(data.findings);
  const chosen = open.filter((f) => selected.has(f.id));
  const active = props.card.state === "active";
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const title = props.card.title ?? (data.base ? t`Pre-review against ${data.base}` : t("Pre-review findings"));
  const checks = data.checkCount;
  const caption = checks === undefined ? undefined : checks === 1 ? t("1 check") : t`${checks} checks`;
  const buttons = active && open.length > 0 && (
    <>
      <Button
        size="small"
        onClick={() =>
          props.runAction(SKIP_ALL_ACTION, {
            name: "Skip all",
            note: `skip findings ${open.map((f) => f.id).join(", ")}`,
          })
        }
      >
        {t("Skip all")}
      </Button>
      <Button
        size="small"
        variant="primary"
        disabled={chosen.length === 0}
        onClick={() =>
          props.runAction(FIX_SELECTED_ACTION, {
            name: "Fix selected",
            note: `fix findings ${chosen.map((f) => f.id).join(", ")}`,
            value: chosen.map((f) => f.id),
          })
        }
      >
        {t`Fix selected (${chosen.length})`}
      </Button>
    </>
  );
  return (
    <CardFrame props={props} title={title} caption={caption} buttons={buttons}>
      {data.verdict && <p className={styles.verdict}>{data.verdict}</p>}
      {data.findings.length === 0 && !data.verdict && <p className={styles.verdict}>{t("No findings.")}</p>}
      {data.findings.length > 0 && (
        <ul className={styles.findings}>
          {data.findings.map((f, i) => (
            <li key={f.id} className={clsx(styles.finding, f.fixed && styles.fixed)}>
              {f.fixed ? (
                <span className={styles.fixedMark}>{t("Fixed")}</span>
              ) : (
                <Checkbox
                  checked={selected.has(f.id)}
                  disabled={!active}
                  onChange={(on) => toggle(f.id, on)}
                  aria-label={t`Fix finding ${i + 1}`}
                />
              )}
              <span className={clsx(styles.severity, styles[`severity_${f.severity}`])}>
                {t(SEVERITY_TITLES[f.severity])}
              </span>
              <span className={styles.findingText}>
                {f.text}
                {f.file && (
                  <>
                    {" "}
                    <FileLink cwd={props.cwd} file={f.file} />
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </CardFrame>
  );
}
