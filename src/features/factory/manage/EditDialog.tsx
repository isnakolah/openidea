/** The owner's own settings: limits, the team, and what the Lead may decide. Saved at once or not at all. */
import { useId, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { Delegation, Limits, RoleSetup } from "@/platform/ipc";
import { Checkbox, Dialog, Icon, Input, Select, T } from "@/ui";
import { now } from "../shared/format";
import { worded } from "../shared/hostWords";
import { useFactory } from "../store";
import { consequences, draftOf, readLimits, type LimitsDraft } from "./limits";
import { Lines, Problem, Section } from "./parts";
import { useManage, type EditRequest } from "./state";
import { useModels } from "../shared/models";
import { choicesFor, EFFORTS, effortOf, effortWord, modelsFor, modelsOf, readTeam, roleDraft, ROLES } from "./team";
import styles from "./manage.module.css";

const close = () => useManage.setState({ edit: null });

interface FormDialogProps<V> {
  title: string;
  width: number;
  /** `null` while a field is wrong. */
  value: V | null;
  save: (value: V) => Promise<boolean>;
  children: ReactNode;
}

function FormDialog<V>({ title, width, value, save, children }: FormDialogProps<V>) {
  const [state, setState] = useState<"open" | "saving" | "refused">("open");
  const submit = async () => {
    if (value === null || state === "saving") return;
    setState("saving");
    if (await save(value).catch(() => false)) close();
    else setState("refused");
  };
  return (
    <Dialog
      open
      title={title}
      width={width}
      onClose={close}
      primaryEnter
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: "Save",
          role: "default",
          // Not while it saves: the button would lose the focus. `submit` takes no second press.
          disabled: value === null,
          onClick: () => void submit(),
        },
      ]}
    >
      <div className={styles.form}>
        {children}
        {state === "refused" && (
          <Problem>
            <T>This was not saved. Your changes are still here.</T>
          </Problem>
        )}
      </div>
    </Dialog>
  );
}

function LimitsForm({ value, host, save }: Extract<EditRequest, { what: "limits" }>) {
  const tx = useTx();
  const id = useId();
  const usage = useFactory((s) => s.factory?.usage ?? null);
  const [draft, setDraft] = useState(() => draftOf(value));
  const { limits, errors } = readLimits(draft, value, now(), host);
  const field = (key: keyof LimitsDraft, name: string, unit: string, hint: string, type = "text") => (
    <div className={styles.field}>
      <label htmlFor={`${id}${key}`}>{tx(name)}</label>
      <span className={styles.withUnit}>
        {key === "spendUsd" && <span>$</span>}
        <Input
          id={`${id}${key}`}
          type={type}
          inputMode={type === "text" ? "decimal" : undefined}
          value={draft[key]}
          invalid={!!errors[key]}
          aria-invalid={!!errors[key]}
          aria-describedby={`${id}${key}-hint`}
          placeholder={key === "builders" || key === "testers" ? undefined : tx("No limit")}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        />
        <span>{unit}</span>
      </span>
      <span id={`${id}${key}-hint`} className={errors[key] ? styles.error : styles.muted}>
        {errors[key] ?? hint}
      </span>
    </div>
  );
  const effects = limits ? consequences(limits, usage) : [];
  return (
    <FormDialog<Limits> title="Limits" width={520} value={limits} save={save}>
      {field("spendUsd", "Spend", "", tx("For the whole project. Only you can raise it."))}
      {field("cpuCores", "Processor", tx("cores"), "")}
      {field("memoryGb", "Memory", "GB", "")}
      {field("diskGb", "Disk", "GB", tx("The project, its worktrees and build caches."))}
      {field("builders", "Builders at once", "", "")}
      {field("testers", "Testers at once", "", "")}
      {field("review", "Review date", "", tx("After that day nothing new starts until you renew this."), "date")}
      {!host.enforcesLimits && (
        <p className={styles.muted}>
          {tx`At a limit, new starts on ${host.name} wait in line. What already runs is never stopped, so it can go past a limit for a while.`}
        </p>
      )}
      {effects.length > 0 && <Lines icon="warning" items={effects} />}
    </FormDialog>
  );
}

function TeamForm({ value, save }: Extract<EditRequest, { what: "team" }>) {
  const tx = useTx();
  const list = useId();
  const offers = useModels((s) => s.offers);
  const [drafts, setDrafts] = useState(() => value.map(roleDraft));
  const { team, errors } = readTeam(drafts, value);
  const set = (i: number, over: Partial<(typeof drafts)[number]>) =>
    setDrafts(drafts.map((d, k) => (k === i ? { ...d, ...over } : d)));
  return (
    <FormDialog<RoleSetup[]> title="Team and models" width={820} value={team} save={save}>
      <datalist id={list}>
        {[...new Set([...modelsFor(value, "claude", offers), ...modelsOf(value)])].map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <datalist id={`${list}-committer`}>
        {choicesFor(value, { role: "committer", provider: "claude" }, offers).map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{tx("Role")}</th>
            <th>{tx("At once")}</th>
            <th>{tx("Model")}</th>
            <th>{tx("Effort")}</th>
            <th>{tx("If it is not available")}</th>
            <th>{tx("When")}</th>
          </tr>
        </thead>
        <tbody>
          {value.map((r, i) => {
            const d = drafts[i]!;
            const role = tx(ROLES[r.role]);
            const models = r.role === "committer" ? `${list}-committer` : list;
            return (
              // oxlint-disable-next-line react/no-array-index-key -- the rows are the roles, in their order
              <tr key={`${r.role}${i}`}>
                <td>{role}</td>
                <td className={styles.count}>
                  <Input
                    aria-label={tx`How many: ${role}`}
                    inputMode="numeric"
                    value={d.count}
                    disabled={r.role === "lead" || r.role === "committer"}
                    invalid={!!errors[i]}
                    onChange={(e) => set(i, { count: e.target.value })}
                  />
                </td>
                <td>
                  <Input
                    aria-label={tx`Model of ${role}`}
                    list={models}
                    value={d.model}
                    placeholder={tx("Chosen by the Lead")}
                    onChange={(e) => set(i, { model: e.target.value })}
                  />
                </td>
                <td>
                  {r.role === "committer" ? (
                    <span className={styles.muted}>{effortOf(r)}</span>
                  ) : (
                    <Select
                      aria-label={tx`Effort of ${role}`}
                      value={d.effort}
                      options={[
                        { value: "", label: "Automatic" },
                        ...EFFORTS.map((e) => ({ value: e, label: effortWord(e), verbatim: true })),
                      ]}
                      onChange={(effort) => set(i, { effort })}
                    />
                  )}
                </td>
                <td>
                  <Input
                    aria-label={tx`Fallback models of ${role}`}
                    list={models}
                    value={d.fallback}
                    placeholder={tx("Wait")}
                    onChange={(e) => set(i, { fallback: e.target.value })}
                  />
                </td>
                <td className={styles.muted}>{worded(r.when)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {errors.map(
        (e, i) =>
          e && (
            // oxlint-disable-next-line react/no-array-index-key -- one problem for each row
            <Problem key={i}>{`${tx(ROLES[value[i]!.role])}: ${e}`}</Problem>
          ),
      )}
      <p className={styles.muted}>
        <T>
          Work that is running finishes on the model it started with. The Lead may move one person to a fallback, and
          says so.
        </T>
      </p>
    </FormDialog>
  );
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

function DelegationForm({ value, save }: Extract<EditRequest, { what: "delegation" }>) {
  const tx = useTx();
  const id = useId();
  const [draft, setDraft] = useState(value);
  const landing = draft.landing ?? { type: "merge" };
  const [areas, setAreas] = useState({ mayChange: value.mayChange.join("\n"), byRequest: value.byRequest.join("\n") });
  const next: Delegation = { ...draft, mayChange: lines(areas.mayChange), byRequest: lines(areas.byRequest) };
  const overlap = next.mayChange.filter((p) => value.protected.includes(p));
  const problem = !next.goal.trim()
    ? tx("Say what the Lead works towards")
    : next.mayChange.length === 0
      ? tx("Name at least one folder the team may change")
      : overlap.length > 0
        ? tx`${overlap.join(", ")} is protected, so the team can't change it freely`
        : null;
  const area = (key: "mayChange" | "byRequest", name: string, hint: string) => (
    <div className={styles.wideField}>
      <label htmlFor={id + key}>{tx(name)}</label>
      <textarea
        id={id + key}
        rows={3}
        spellCheck={false}
        className={styles.area}
        value={areas[key]}
        onChange={(e) => setAreas({ ...areas, [key]: e.target.value })}
      />
      <span className={styles.muted}>{hint}</span>
    </div>
  );
  return (
    <FormDialog<Delegation>
      title="What the Lead May Decide"
      width={600}
      value={problem ? null : { ...next, goal: next.goal.trim() }}
      save={save}
    >
      <div className={styles.wideField}>
        <label htmlFor={`${id}goal`}>
          <T>Goal</T>
        </label>
        <textarea
          id={`${id}goal`}
          rows={2}
          className={styles.area}
          value={draft.goal}
          onChange={(e) => setDraft({ ...draft, goal: e.target.value })}
        />
      </div>
      {area("mayChange", "May change", tx("One folder or pattern on each line."))}
      {area("byRequest", "By request", tx("Opened by the Lead when the work needs it, for one attempt."))}
      <Checkbox
        checked={draft.leadMayAddTasks}
        onChange={(leadMayAddTasks) => setDraft({ ...draft, leadMayAddTasks })}
        label="Create and approve linked tasks inside the goal"
      />
      <Checkbox
        checked={draft.leadMayAddSpecialists}
        onChange={(leadMayAddSpecialists) => setDraft({ ...draft, leadMayAddSpecialists })}
        label="Add a specialist when a task needs one"
      />
      <div className={styles.wideField}>
        <label htmlFor={`${id}landing`}>
          <T>Finished work</T>
        </label>
        <Select
          id={`${id}landing`}
          value={landing.type}
          options={[
            { value: "merge", label: tx`Merge into ${draft.branch} here` },
            { value: "pullRequest", label: tx("Open a pull request") },
          ]}
          onChange={(type) =>
            setDraft({
              ...draft,
              landing: type === "pullRequest" ? { type: "pullRequest", target: null } : { type: "merge" },
            })
          }
        />
        {landing.type === "pullRequest" && (
          <span className={styles.muted}>
            {tx(
              "The Lead finds the ticket each task is for. You approve each pull request; it lands when the pull request is merged.",
            )}
          </span>
        )}
      </div>
      {landing.type === "pullRequest" ? (
        <div className={styles.wideField}>
          <label htmlFor={`${id}target`}>
            <T>Into branch</T>
          </label>
          <Input
            id={`${id}target`}
            value={landing.target ?? ""}
            placeholder={tx("The repository's default branch")}
            onChange={(e) =>
              setDraft({ ...draft, landing: { type: "pullRequest", target: e.target.value.trim() || null } })
            }
          />
        </div>
      ) : (
        <Checkbox
          checked={draft.autoLand}
          onChange={(autoLand) => setDraft({ ...draft, autoLand })}
          label={tx`Put finished work on ${draft.branch} once it works`}
        />
      )}
      <Section title="Always comes to you">
        <Protected delegation={value} />
      </Section>
      {problem && <Problem>{problem}</Problem>}
    </FormDialog>
  );
}

/** What nobody can hand over; shown wherever the delegation is. */
export function Protected({ delegation }: { delegation: Delegation }) {
  const tx = useTx();
  return (
    <ul className={styles.lines}>
      {[
        ...delegation.protected.map((p) => (
          <span key={p}>
            {tx("Any change in")} <code>{p}</code>
          </span>
        )),
        tx("Spending beyond the limit"),
        tx("Changing a locked check"),
        ...(delegation.landing?.type === "pullRequest" ? [tx("Opening each pull request")] : []),
        ...delegation.alwaysAsk.map(worded),
      ].map((item, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a fixed list
        <li key={i}>
          <Icon name="lock" size={14} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function EditDialog() {
  const edit = useManage((s) => s.edit);
  if (!edit) return null;
  if (edit.what === "limits") return <LimitsForm {...edit} />;
  if (edit.what === "team") return <TeamForm {...edit} />;
  return <DelegationForm {...edit} />;
}
