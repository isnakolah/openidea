import { useTx } from "@/platform/i18n";
import { Checkbox } from "@/ui";
import { ChatCardFrame, useKept, type ChatCardButton } from "@/workbench/ChatCard";
import { toolWindowService, type ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { useEffect } from "react";
import { FIX_SELECTED_ACTION, SKIP_ALL_ACTION } from "./asks";
import { readFindings, type Finding, type FindingsData, type Severity } from "./data";
import { setFindingMarks, type FindingMark } from "./findingMarks";
import { FileLink, resolvePath } from "./links";
import styles from "./WorkflowCards.module.css";

/** The pre-review's own words: High, Medium, Low and Note. */
const SEVERITY_TITLES: Record<Severity, string> = {
  blocker: "High",
  major: "Medium",
  minor: "Low",
  info: "Note",
};

/** The Commit tool window, where the changed files wait. */
const COMMIT_WINDOW = "commit";

/** The editor marks of the card's open findings that name a line. */
export function findingMarks(data: FindingsData, cwd: string): FindingMark[] {
  return data.findings.flatMap((f, i) =>
    !f.fixed && f.file?.line
      ? [{ path: resolvePath(cwd, f.file.path), line: f.file.line, n: i + 1, severity: f.severity, text: f.text }]
      : [],
  );
}

/** Findings that start ticked: everything open except notes. */
const startsTicked = (f: Finding) => f.severity !== "info";

/** The pre-review's findings. Above the message box: tick the ones to fix, then Fix n, or Skip all. */
export function FindingsCard(props: ChatCardProps) {
  const t = useTx();
  const data = readFindings(props.card.data);
  const key = `${props.task}\u0000${props.card.id}`;
  // What the user ticked or unticked; a finding added later starts as its severity says.
  const [ticked, setTicked] = useKept<ReadonlyMap<string, boolean>>(`${key}\u0000ticked`, new Map());
  const docked = props.surface === "dock";
  // The conversation's line marks the editor; the request above the message box is the same card.
  const marks = data && !docked && props.card.state === "active" ? JSON.stringify(findingMarks(data, props.cwd)) : "[]";
  useEffect(() => {
    if (docked) return;
    setFindingMarks(key, JSON.parse(marks) as FindingMark[]);
    return () => setFindingMarks(key, []);
  }, [docked, key, marks]);
  if (!data) return props.fallback;
  const { findings } = data;
  const count = findings.length;
  const open = findings.filter((f) => !f.fixed);
  const fixed = count - open.length;
  const isTicked = (f: Finding) => ticked.get(f.id) ?? startsTicked(f);
  const chosen = open.filter(isTicked);
  const asking = props.card.state === "active" && open.length > 0;
  const buttons: ChatCardButton[] = [];
  if (asking)
    buttons.push(
      {
        id: FIX_SELECTED_ACTION,
        label: t`Fix ${chosen.length}`,
        kind: "main",
        disabled: chosen.length === 0,
        run: () =>
          props.runAction(FIX_SELECTED_ACTION, {
            name: `Fix ${chosen.length}`,
            note: `fix findings ${chosen.map((f) => f.id).join(", ")}`,
            value: chosen.map((f) => f.id),
          }),
      },
      {
        id: SKIP_ALL_ACTION,
        label: t("Skip all"),
        kind: "no",
        run: () =>
          props.runAction(SKIP_ALL_ACTION, {
            name: "Skip all",
            note: `skip findings ${open.map((f) => f.id).join(", ")}`,
          }),
      },
    );
  if (count > 0)
    buttons.push({
      id: "changes",
      label: t("Show changes"),
      kind: "link",
      run: () => toolWindowService().show(COMMIT_WINDOW, true),
    });
  const found = count === 0 ? t("No findings") : count === 1 ? t("1 finding") : t`${count} findings`;
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? (data.base ? t`Review against ${data.base}` : t("Review"))}
      ask={t("Which of these should be fixed?")}
      figure={found}
      progress={fixed > 0 ? t`${fixed} of ${count} fixed` : undefined}
      tone={open.length === 0 ? "good" : undefined}
      buttons={docked ? buttons.filter((b) => b.kind !== "link") : buttons}
      digits={open.map((f) => () => setTicked(new Map(ticked).set(f.id, !isTicked(f))))}
    >
      {data.verdict && <p className={styles.note}>{data.verdict}</p>}
      {count > 0 && (
        <ul className={styles.findings}>
          {findings.map((f, i) =>
            docked && f.fixed ? null : (
              <li key={f.id} className={clsx(styles.finding, f.fixed && styles.fixed)}>
                {docked && (
                  <Checkbox
                    checked={isTicked(f)}
                    onChange={(on) => setTicked(new Map(ticked).set(f.id, on))}
                    aria-label={t`Fix finding ${i + 1}`}
                  />
                )}
                <span className={styles.findingText}>
                  <span>{f.text}</span>
                  <span className={styles.findingAbout}>
                    <span className={styles[`severity_${f.severity}`]}>{t(SEVERITY_TITLES[f.severity])}</span>
                    {f.fixed && <span className={styles.fixedMark}>{t("Fixed")}</span>}
                    {f.file && <FileLink cwd={props.cwd} file={f.file} />}
                  </span>
                </span>
              </li>
            ),
          )}
        </ul>
      )}
    </ChatCardFrame>
  );
}
