/** The one review: everything the factory assumed, corrected here and accepted once. */
import clsx from "clsx";
import { useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { t, tx, useTx } from "@/platform/i18n";
import type { Limits, ModelPick, Plan, Role, RoleSetup, Setup } from "@/platform/ipc";
import { Button, Dialog, Icon, Kbd, SegmentedControl, T, tooltipAttrs } from "@/ui";
import { day, dollars } from "../shared/format";
import { modelName } from "../manage/team";
import { troubleSaid } from "../manage/troubleSaid";
import { worded } from "../shared/hostWords";
import { troubleOf, useModels, wantModels } from "../shared/models";
import { Tag } from "../shared/ui";
import { workflowSaid } from "../shared/workflow";
import { Facts, Foot, Head, LinkButton, Section } from "./parts";
import { workflowOf } from "./page/factList";
import { listed } from "./page/names";
import { FIRST, GO } from "./page/PageFrame";
import { acceptSetup, blockers, editSetup, useSetup } from "./store";
import styles from "./setup.module.css";

const ROLE_WORDS: Record<Role, [one: string, many: string]> = {
  lead: ["Lead", "Leads"],
  builder: ["Builder", "Builders"],
  tester: ["Tester", "Testers"],
  designer: ["Designer", "Designers"],
  architect: ["Architect", "Architects"],
  reviewer: ["Reviewer", "Reviewers"],
  committer: ["Committer", "Committers"],
  specialist: ["Specialist", "Specialists"],
};

export function roleLine({ role, count }: Pick<RoleSetup, "role" | "count">): string {
  const [one, many] = ROLE_WORDS[role];
  if (count === 1) return tx(one);
  const word = tx(many);
  return `${count} ${word}`;
}

const teamLine = (limits: Limits) =>
  [roleLine({ role: "builder", count: limits.builders }), roleLine({ role: "tester", count: limits.testers })].join(
    ", ",
  );

const gb = (n: number | null) => (n === null ? tx("No limit") : `${n} GB`);
const usd = (n: number | null) => (n === null ? tx("No limit") : dollars(n));
const cores = (n: number | null) => (n === null ? tx("No limit") : n === 1 ? tx("1 core") : tx`${n} cores`);

/** Rows of the limits with what an owner's edit replaced. */
export function limitRows(now: Limits, before: Limits | null): { name: string; value: string; was: string | null }[] {
  const row = (name: string, text: (l: Limits) => string) => {
    const was = before && text(before) !== text(now) ? text(before) : null;
    return { name, value: text(now), was };
  };
  return [
    row("Spend", (l) => usd(l.spendUsd)),
    row("At once", teamLine),
    row("Processor", (l) => cores(l.cpuCores)),
    row("Memory", (l) => gb(l.memoryGb)),
    row("Disk", (l) => gb(l.diskGb)),
  ];
}

/** Opens the editor of `what`; the review takes the new value at its own revision. */
export const change = (what: "limits" | "team" | "delegation", setup: Setup) =>
  void executeAction("factory.manage.edit", {
    what,
    value: setup[what],
    host: setup.host,
    save: (value: Limits & RoleSetup[] & Setup["delegation"]) =>
      editSetup(
        what === "limits"
          ? { type: "setLimits", limits: value }
          : what === "team"
            ? { type: "setTeam", team: value }
            : { type: "setDelegation", delegation: value },
      ),
  });

/** Why a role of a new team does not have the model it usually has. */
function whyPicked({ wanted, why }: ModelPick): string {
  const than = tx`${modelName(wanted)} is not available for your account.`;
  const because = {
    family: tx("This is the newest of its family you have."),
    fallback: tx("This is the role's next choice."),
    newest: tx("This is the newest model you have."),
  }[why];
  return `${than} ${because}`;
}

function ModelOf({ role: r, setup, missing }: { role: RoleSetup; setup: Setup; missing: boolean }) {
  const tx = useTx();
  if (!r.model) return tx("The provider's default");
  // One the person chose since then has no reason to give.
  const pick = setup.modelPicks?.find((p) => p.role === r.role && p.model === r.model);
  if (!pick && !missing) return modelName(r.model);
  const tip = missing ? tx("Not available for your account") : whyPicked(pick!);
  return (
    <span
      className={styles.picked}
      data-missing={missing || undefined}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- its reason is read by keyboard too
      tabIndex={0}
      aria-description={tip}
      {...tooltipAttrs(tip, undefined, true)}
      data-tooltip-focus=""
    >
      {modelName(r.model)}
      <Icon name={missing ? "warning" : "info"} size={14} />
    </span>
  );
}

export function Review({ setup }: { setup: Setup }) {
  const tx = useTx();
  const { busy, before, look } = useSetup();
  const offers = useModels((s) => s.offers);
  useEffect(() => wantModels(), []);
  const trouble = troubleOf(setup, offers);
  const said = troubleSaid(trouble);
  const [dialog, setDialog] = useState<"files" | "plan" | null>(null);
  const { delegation, limits } = setup;
  const workflow = workflowSaid(workflowOf(setup, look));
  const stops = blockers(setup);
  const paths = (list: string[]) =>
    list.length ? <span className={styles.mono}>{list.join(", ")}</span> : t("factory.nothing");
  const skipped = setup.questions.length;
  const replaced = setup.files.filter((f) => f.exists);
  const folder = commonFolder(setup.files.map((f) => f.path));
  return (
    <>
      <Head
        title={tx("Review and start")}
        text={tx(
          "Everything the factory assumed is on this page. Change what is wrong, then start. Nothing has been written yet.",
        )}
      />
      <div className={styles.review}>
        <div>
          <Section
            title="What you hand over"
            action={
              <LinkButton label={tx("Change the goal and protected areas")} onClick={() => change("delegation", setup)}>
                {tx("Change")}
              </LinkButton>
            }
          >
            <Facts
              rows={[
                [
                  "Goal",
                  <b key="g" className={styles.strong}>
                    {setup.plan.outcome || delegation.goal}
                  </b>,
                ],
                ...(setup.plan.inScope.length > 0
                  ? ([
                      [
                        "What you will be able to do",
                        <ol key="l" className={styles.goalLines}>
                          {setup.plan.inScope.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ol>,
                      ],
                    ] as const)
                  : []),
                ["May change", paths(delegation.mayChange)],
                [
                  "By request",
                  delegation.byRequest.length ? (
                    <>
                      {paths(delegation.byRequest)}, {tx("approved by the Lead")}
                    </>
                  ) : (
                    t("factory.nothing")
                  ),
                ],
                [
                  "Protected",
                  <span key="p" className={styles.locked}>
                    <Icon name="lock" size={12} />
                    <span>
                      {(delegation.protected.length > 0 || delegation.alwaysAsk.length === 0) &&
                        paths(delegation.protected)}
                      {delegation.protected.length > 0 && delegation.alwaysAsk.length > 0 && "; "}
                      {delegation.alwaysAsk.map(worded).join(t("factory.listComma"))}
                      <br />
                      {tx("Any change here comes to you.")}
                    </span>
                  </span>,
                ],
                ["Workflow", listed([workflow.value, workflow.rest])],
                ["Review date", limits.reviewMs === null ? tx("None") : day(limits.reviewMs)],
              ]}
            />
            <LinkButton onClick={() => setDialog("plan")}>{tx("Show the plan")}</LinkButton>
          </Section>
          <Section title="First cards">
            <p className={styles.muted}>
              <T>None yet. The Lead writes the first cards from your goal.</T>
            </p>
          </Section>
        </div>
        <div>
          <Section
            title="Limits"
            action={
              <LinkButton label={tx("Change the limits")} onClick={() => change("limits", setup)}>
                {tx("Change")}
              </LinkButton>
            }
          >
            <div>
              {limitRows(limits, before?.limits ?? null).map((r) => (
                <div key={r.name} className={styles.limit}>
                  <span>{tx(r.name)}</span>
                  <span className={r.was === null ? undefined : styles.strong}>{r.value}</span>
                  {r.was !== null && (
                    <>
                      <Tag tone="accent">{tx("Edited by you")}</Tag>
                      <span className={styles.tiny}>{tx`was ${r.was}`}</span>
                    </>
                  )}
                </div>
              ))}
              <div className={styles.limit}>
                <span>
                  <T>Runs on</T>
                </span>
                <span>{setup.host.kind === "thisComputer" ? tx("This computer") : setup.host.name}</span>
              </div>
            </div>
            <p className={clsx(styles.muted, setup.host.uncontained && styles.warn)}>
              {setup.host.uncontained ? (
                worded(setup.host.uncontained)
              ) : (
                <T>Members write only in their own workspace. The system holds them to it.</T>
              )}
            </p>
            {before && limitRows(limits, before.limits).some((r) => r.was !== null) && (
              <LinkButton onClick={() => void editSetup({ type: "setLimits", limits: before.limits })}>
                {tx("Undo your changes to the limits")}
              </LinkButton>
            )}
          </Section>
          <Section
            title="Team and models"
            action={
              <LinkButton label={tx("Change the team and models")} onClick={() => change("team", setup)}>
                {tx("Change")}
              </LinkButton>
            }
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">
                    <T>Role</T>
                  </th>
                  <th scope="col">
                    <T>Model</T>
                  </th>
                  <th scope="col">
                    <T>When</T>
                  </th>
                </tr>
              </thead>
              <tbody>
                {setup.team.map((r) => (
                  <tr key={r.role}>
                    <td>{roleLine(r)}</td>
                    <td>
                      <ModelOf role={r} setup={setup} missing={trouble.some((t) => t.role === r.role)} />
                    </td>
                    <td>{worded(r.when)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {said && (
              <p className={styles.modelsMissing} role="status">
                {said}
              </p>
            )}
          </Section>
        </div>
        <div>
          {skipped > 0 && (
            <Section title="Open questions" action={<span className={styles.muted}>{skipped}</span>}>
              <p className={styles.muted}>
                <T>The marked answers are used if you skip these.</T>
              </p>
              {setup.questions.map((q, i) => (
                <div key={q.id} className={styles.question}>
                  <span>
                    <i>{i + 1}</i>
                    {worded(q.question)}
                  </span>
                  <div>
                    <SegmentedControl
                      aria-label={worded(q.question)}
                      value={String(q.answer)}
                      options={q.options.map((label, at) => ({ value: String(at), label: worded(label) }))}
                      disabled={busy}
                      onChange={(v) => void editSetup({ type: "answer", question: q.id, option: Number(v) })}
                    />
                  </div>
                  {q.note && <span className={styles.tiny}>{worded(q.note)}</span>}
                </div>
              ))}
            </Section>
          )}
          <Section
            title="Files to add"
            action={
              setup.files.length > 0 && <LinkButton onClick={() => setDialog("files")}>{tx("Preview")}</LinkButton>
            }
          >
            {folder && (
              <span className={styles.muted}>
                <T>New folder</T> <span className={styles.mono}>{folder}</span>
              </span>
            )}
            <ul className={styles.rows}>
              {setup.files.map((f) => (
                <li key={f.path}>
                  <span className={`${styles.grow} ${styles.clip} ${styles.mono}`}>{f.path.slice(folder.length)}</span>
                  {f.exists && <Tag tone="warning">{tx("Changes an existing file")}</Tag>}
                </li>
              ))}
            </ul>
            <span className={styles.muted}>
              {replaced.length === 0 ? <T>No existing file is changed.</T> : null}
              {setup.untouched.length > 0 && (
                <>
                  {" "}
                  <T>Your worktrees with uncommitted work stay as they are.</T>
                </>
              )}
            </span>
          </Section>
          {setup.skills.length > 0 && (
            <Section title="Skills found" action={<span className={styles.muted}>{setup.skills.length}</span>}>
              <p className={styles.muted}>
                {setup.skills.some((s) => s.collidesWith.length)
                  ? tx("Some share a name. You choose which to use in Settings, once the factory runs.")
                  : tx("The team uses them where they fit. You can switch them per role once the factory runs.")}
              </p>
            </Section>
          )}
        </div>
      </div>
      <Foot
        buttons={
          <>
            <Button onClick={() => void executeAction("factory.setup.later")}>Save and Decide Later</Button>
            <Button
              variant="primary"
              disabled={busy || stops.length > 0}
              title={stops.join(" ")}
              {...FIRST}
              {...GO}
              onClick={() => void start()}
            >
              Start the Factory
              <Kbd binding="Meta+Enter" className={styles.key} />
            </Button>
          </>
        }
      >
        {stops.length ? (
          <span className={styles.warn}>{stops.join(" ")}</span>
        ) : (
          <T>If starting stops half-way, nothing is left half-written. You can safely start again.</T>
        )}
      </Foot>
      {dialog === "files" && <FilesDialog setup={setup} onClose={() => setDialog(null)} />}
      {dialog === "plan" && <PlanDialog plan={setup.plan} onClose={() => setDialog(null)} />}
    </>
  );
}

export async function start() {
  if (await acceptSetup()) await executeAction("factory.setup.started");
}

/** `.openidea/factory/` of its files; "" when they share no folder. */
export function commonFolder(paths: readonly string[]): string {
  if (paths.length === 0) return "";
  let folder = paths[0]!.slice(0, paths[0]!.lastIndexOf("/") + 1);
  while (folder && !paths.every((p) => p.startsWith(folder)))
    folder = folder.slice(0, folder.lastIndexOf("/", folder.length - 2) + 1);
  return folder;
}

export function FilesDialog({ setup, onClose }: { setup: Setup; onClose: () => void }) {
  const tx = useTx();
  const [path, setPath] = useState(setup.files[0]?.path);
  const file = setup.files.find((f) => f.path === path);
  // Two files in different folders can have one name.
  const folder = commonFolder(setup.files.map((f) => f.path));
  return (
    <Dialog
      open
      title="Files the factory will write"
      width={820}
      onClose={onClose}
      buttons={[{ label: "Close", role: "cancel" }]}
    >
      <div className={styles.files}>
        <ul>
          {setup.files.map((f) => (
            <li key={f.path}>
              <button
                type="button"
                className={styles.item}
                aria-current={f.path === path}
                data-shown={f.path === path || undefined}
                onClick={() => setPath(f.path)}
              >
                <span>{f.path.slice(folder.length)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div>
          {file?.exists && <Tag tone="warning">{tx("Changes an existing file")}</Tag>}
          <pre className={styles.preview} tabIndex={0} aria-label={file?.path ?? tx("File")}>
            {file?.text}
          </pre>
        </div>
      </div>
    </Dialog>
  );
}

const LINES = [
  ["inScope", "What you will be able to do"],
  ["later", "Later"],
  ["outOfScope", "Not in it"],
] as const;
const TEXTS = [
  ["outcome", "The goal"],
  ["summary", "In a few words"],
  ["firstWorking", "First result you can use"],
  ["riskiest", "Riskiest part"],
] as const;

function PlanDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const tx = useTx();
  const busy = useSetup((s) => s.busy);
  const [draft, setDraft] = useState(plan);
  const save = async () => {
    const lines = (list: string[]) => list.map((l) => l.trim()).filter(Boolean);
    const next = {
      ...draft,
      inScope: lines(draft.inScope),
      later: lines(draft.later),
      outOfScope: lines(draft.outOfScope),
    };
    if (await editSetup({ type: "setPlan", plan: next })) onClose();
  };
  return (
    <Dialog
      open
      title="The plan"
      width={720}
      onClose={onClose}
      primaryEnter
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: "Save",
          role: "default",
          disabled: busy || !draft.outcome.trim(),
          onClick: () => void save(),
        },
      ]}
    >
      <div className={styles.dialog}>
        <div>
          {TEXTS.map(([key, label]) => (
            <label key={key} className={styles.field}>
              <T>{label}</T>
              <textarea
                className={styles.idea}
                style={{ minHeight: 48 }}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <div>
          {LINES.map(([key, label]) => (
            <label key={key} className={styles.field}>
              <span>
                {tx(label)} <span className={styles.tiny}>{t("factory.onePerLine")}</span>
              </span>
              <textarea
                className={styles.idea}
                value={draft[key].join("\n")}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value.split("\n") })}
              />
            </label>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
