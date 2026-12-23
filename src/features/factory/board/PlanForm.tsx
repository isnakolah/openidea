/** Editing the agreement where it stands, by the revision of the plan that was read. */
import { useState } from "react";
import { create } from "zustand";
import { t, useTx } from "@/platform/i18n";
import type { Plan, PlanChange } from "@/platform/ipc";
import { Button } from "@/ui";
import { act, refreshFactory } from "../store";
import styles from "./plan.module.css";

type Field = "outcome" | "summary" | "firstWorking" | "riskiest" | "inScope" | "later" | "outOfScope" | "text";
type Draft = Partial<Record<Field, string>>;

const FIELDS: readonly { field: Field; label: string; rows: number; list?: boolean }[] = [
  { field: "outcome", label: "Outcome", rows: 1 },
  { field: "summary", label: "Summary", rows: 2 },
  { field: "firstWorking", label: "First working version", rows: 1 },
  { field: "riskiest", label: "Riskiest part", rows: 1 },
  { field: "inScope", label: "What you will be able to do", rows: 3, list: true },
  { field: "later", label: "Later", rows: 2, list: true },
  { field: "outOfScope", label: "Out of scope", rows: 2, list: true },
  { field: "text", label: "Full text", rows: 8 },
];

const textOf = (plan: Plan, field: Field): string => {
  const value = plan[field];
  return typeof value === "string" ? value : value.join("\n");
};
const linesOf = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** What was typed and differs from `plan`; everything else is `null` and stays as it is. */
export function changeOf(plan: Plan, draft: Draft): PlanChange {
  const change: Record<Field, string | string[] | null> = {
    outcome: null,
    summary: null,
    firstWorking: null,
    riskiest: null,
    inScope: null,
    later: null,
    outOfScope: null,
    text: null,
  };
  for (const { field, list } of FIELDS) {
    const typed = draft[field];
    if (typed === undefined) continue;
    const next = list ? linesOf(typed) : typed.trim();
    if ((typeof next === "string" ? next : next.join("\n")) !== textOf(plan, field).trim()) change[field] = next;
  }
  return change as PlanChange;
}

/** What is typed and not saved, by project: leaving the tab or closing the form loses nothing. */
export const usePlanDraft = create<Record<string, { read: Plan; draft: Draft; open: boolean }>>(() => ({}));

export const editPlan = (project: string, plan: Plan) =>
  usePlanDraft.setState((s) => {
    const was = s[project];
    // With nothing typed there is nothing to keep: it starts from the plan as it is now.
    const kept = was && Object.keys(was.draft).length > 0 ? was : { read: plan, draft: {} };
    return { [project]: { ...kept, open: true } };
  });

export function PlanForm({ project, plan }: { project: string; plan: Plan }) {
  const tx = useTx();
  const { read, draft } = usePlanDraft((s) => s[project]!);
  const [busy, setBusy] = useState(false);
  const moved = read.revision !== plan.revision;
  const set = (change: Partial<{ read: Plan; draft: Draft; open: boolean }>) =>
    usePlanDraft.setState((s) => ({ [project]: { ...s[project]!, ...change } }));
  const drop = () => set({ draft: {}, open: false });
  const change = changeOf(plan, draft);
  const dirty = Object.values(change).some((v) => v !== null);
  const noOutcome = change.outcome === "";
  const save = async () => {
    if (busy || moved || noOutcome) return;
    if (!dirty) return drop();
    setBusy(true);
    const done = await act({ type: "setPlan", revision: read.revision, change });
    // Refused as too old: the newer plan has to be on screen before the person decides again.
    if (!done) await refreshFactory();
    setBusy(false);
    if (done) drop();
  };
  return (
    <form
      className={styles.planForm}
      aria-label={tx("Edit the Plan")}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void save();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          set({ open: false });
        }
      }}
    >
      {moved && (
        <div role="alert" className={styles.moved}>
          <p>
            {tx("The plan changed while you were writing. What you typed is kept, and the rest shows the newer plan.")}
          </p>
          <Button size="small" onClick={() => set({ read: plan })}>
            Keep Mine and Go On
          </Button>
        </div>
      )}
      {FIELDS.map(({ field, label, rows, list }, i) => {
        const id = `factory-plan-${field}`;
        const now = textOf(plan, field);
        const typed = draft[field];
        const differs = moved && typed !== undefined && now !== textOf(read, field);
        return (
          <div key={field} className={styles.field}>
            <label htmlFor={id}>
              {tx(label)}
              {list && <small>{t("factory.onePerLine")}</small>}
            </label>
            <div>
              <textarea
                id={id}
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person asked to edit it
                autoFocus={i === 0}
                rows={rows}
                value={typed ?? now}
                onChange={(e) => set({ draft: { ...draft, [field]: e.target.value } })}
              />
              {differs && (
                <p className={styles.newer}>
                  <b>{tx("In the newer plan:")}</b> {now || tx("Nothing.")}
                </p>
              )}
            </div>
          </div>
        );
      })}
      <footer>
        <Button size="small" variant="primary" type="submit" disabled={busy || moved || noOutcome}>
          Save
        </Button>
        <Button size="small" variant="ghost" onClick={drop}>
          Cancel
        </Button>
        <small>
          {noOutcome
            ? tx("The plan needs an outcome.")
            : tx("The Lead brings the cards in line with it. Work goes on.")}
        </small>
      </footer>
    </form>
  );
}
