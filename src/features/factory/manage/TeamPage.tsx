/** Work › Factory › Team and delegation: how a task goes, who works on what model, and what is decided without the person. */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { tx as translate, txTemplate, useTx } from "@/platform/i18n";
import type { Delegation, FactorySnapshot, RoleSetup } from "@/platform/ipc";
import { formatBinding } from "@/platform/keymap";
import { Button, Checkbox, Icon, IconButton, Menu, Select, T, tooltipAttrs, type SelectOption } from "@/ui";
import { ToldDecision } from "../shared/DecisionLine";
import { now, useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { askModels, availableOf, isMissing, notAvailable, troubleOf, useModels, wantModels } from "../shared/models";
import { withNames } from "../shared/names";
import type { WithRepositories } from "../shared/repositoryTypes";
import { RoleFace } from "../shared/RoleFace";
import { goesOut, isQuick, looks, type WorkflowFacts } from "../shared/workflow";
import { WorkflowGrid, WorkflowWay } from "../shared/WorkflowSteps";
import { useFactory } from "../store";
import { Changed, toProblem } from "./Changed";
import { CommitRules } from "./CommitRules";
import { draftsOf, keepDraft, leaveDraft, teamChanged, useDrafts, useSaving, type TeamForm } from "./drafts";
import { registerSection } from "./FactoryView";
import { useHealth } from "./health/state";
import { readOnly } from "./healthNumbers";
import { ruleTitle } from "./healthWords";
import { land } from "./land";
import { placesTaken } from "./limits";
import { mergeTeam, teamWithTheirs } from "./merge";
import { ModelField } from "./ModelField";
import { GridTable, LinkButton, PageHead, Problem } from "./parts";
import { keyTip, useRowKeys } from "./rowKeys";
import { discardTeam, leaveTeam, saveTeam } from "./saving";
import { standingIn } from "./standing";
import { openSection, useSection } from "./state";
import {
  choicesFor,
  EFFORTS,
  effortOf,
  effortWord,
  fixedCount,
  modelName,
  modelsFor,
  namesIn,
  ROLES,
  tasksOf,
  withModel,
  type RoleDraft,
} from "./team";
import { titleOfSection } from "./sections";
import { troubleSaid } from "./troubleSaid";
import { draftFrom, placesOfRole, readDraft, termsOf, type Sent, type TeamDraft, type Terms } from "./teamDraft";
import { BranchFact, KindFact, ListFact, ReviewFact, Tasks, TextFact, type Editing } from "./teamFields";
import { WhereTheyWork } from "./WhereTheyWork";
import styles from "./TeamPage.module.css";

// The team

const COLUMNS = "104px 52px 128px 96px 148px minmax(0, 1fr)";
const MOST = 20;

const typed = (text: string): SelectOption => ({ value: text, label: text, verbatim: true });
const modelsIn = (models: string) => namesIn(models).map(modelName).join(", ");

/** A model as it stands in the table, with a mark when the account does not have it. */
function ModelShown({ models, missing, none }: { models: string; missing: boolean; none: string }) {
  if (!missing) return <span className={styles.shown}>{models ? modelsIn(models) : none}</span>;
  return (
    <span className={styles.shown} {...tooltipAttrs(notAvailable(), undefined, true)}>
      <span className={styles.missing}>
        <Icon name="warning" size={14} />
        <span>{modelsIn(models)}</span>
      </span>
      <span className={styles.unseen}>{notAvailable()}</span>
    </span>
  );
}

interface RoleRowProps {
  role: RoleSetup;
  /** Models of the role that a start was refused. */
  trouble: readonly string[];
  at: number;
  terms: Terms;
  tasks: readonly number[];
  /** Tasks they keep that take no place now: these wait for the person. */
  waiting: readonly number[];
  edit: Editing | null;
  keys: ReturnType<ReturnType<typeof useRowKeys>>;
}

function RoleRow({ role: r, trouble, at, terms, tasks, waiting, edit, keys }: RoleRowProps) {
  const tx = useTx();
  const role = tx(ROLES[r.role]);
  const draft = edit?.draft.roles[at];
  const set = (over: Partial<RoleDraft>) =>
    edit?.set({ roles: edit.draft.roles.map((d, i) => (i === at ? { ...d, ...over } : d)) });
  const count = placesOfRole(r, terms.limits);
  const least = r.role === "builder" || r.role === "tester" ? 1 : 0;
  const counts = [...new Set([...Array.from({ length: MOST + 1 - least }, (_, i) => i + least), count])];
  /** Of the provider the role has, and what it has now, which can be of another one. */
  const models = (has: string, but?: string): string[] => {
    const known = choicesFor(terms.team, r, offers);
    const all = !has || known.includes(has) ? known : [has, ...known];
    return all.filter((m) => m !== but);
  };
  const offers = useModels((s) => s.offers);
  /** Of several, all of them: with one that is there nobody waits. */
  const missing = (names: string) => {
    const all = namesIn(names);
    return all.length > 0 && all.every((m) => isMissing(offers, r.provider, m));
  };
  const refused = !!r.model && trouble.includes(r.model);
  const efforts = EFFORTS.filter((e) => e !== "xhigh" || r.effort === e);
  if (r.effort && !efforts.includes(r.effort)) efforts.push(r.effort);
  return (
    <div role="row" {...keys} {...keyTip([role, worded(r.responsibility)].join("\n"))}>
      <span role="cell" data-col="role" className={styles.role}>
        <span aria-hidden="true">
          <RoleFace role={r.role} />
        </span>
        <b>{role}</b>
      </span>
      <span role="cell" data-col="count">
        {draft && !fixedCount({ role: r.role, count }) ? (
          <Select
            aria-label={tx`How many: ${role}`}
            value={draft.count}
            options={counts.map((n) => typed(String(n)))}
            onChange={(to) => set({ count: to })}
          />
        ) : (
          <span className={styles.shown}>{count}</span>
        )}
      </span>
      <span role="cell" data-col="model">
        {draft ? (
          <ModelField
            label={tx`Model of ${role}`}
            value={draft.model}
            none="Chosen by the Lead"
            models={models(draft.model)}
            nameOf={modelsIn}
            isMissing={(m) => missing(m) || trouble.includes(m)}
            onChange={(model) =>
              set({
                model,
                fallback: namesIn(draft.fallback)
                  .filter((m) => m !== model)
                  .join(", "),
              })
            }
          />
        ) : (
          <ModelShown
            models={r.model ?? ""}
            missing={refused || missing(r.model ?? "")}
            none={tx("Chosen by the Lead")}
          />
        )}
      </span>
      <span role="cell" data-col="effort" className={styles.secondary}>
        {draft && r.role !== "committer" ? (
          <Select
            aria-label={tx`Effort of ${role}`}
            value={draft.effort}
            options={["", ...efforts].map((e) => ({ value: e, label: effortWord(e || null), verbatim: true }))}
            onChange={(effort) => set({ effort })}
          />
        ) : (
          <span className={styles.shown}>{effortOf(r)}</span>
        )}
      </span>
      <span role="cell" data-col="fallback" className={styles.secondary}>
        <span className={styles.lead} aria-hidden="true">
          {tx("If it is not available")}
        </span>
        {draft ? (
          <ModelField
            label={tx`Fallback models of ${role}`}
            value={draft.fallback}
            none="Waits"
            models={models(draft.fallback, draft.model)}
            nameOf={modelsIn}
            isMissing={missing}
            onChange={(fallback) => set({ fallback })}
          />
        ) : (
          <ModelShown models={r.fallback.join(", ")} missing={missing(r.fallback.join(", "))} none={tx("Waits")} />
        )}
      </span>
      <span role="cell" data-col="work" className={styles.secondary}>
        {r.role === "lead" ? (
          tx("The whole board")
        ) : r.role === "committer" ? (
          isQuick(edit?.draft.chosen ?? terms.delegation) ? (
            tx("Full tasks")
          ) : (
            tx("Every hand-over")
          )
        ) : tasks.length + waiting.length > 0 ? (
          <>
            <Tasks ids={tasks} />
            {waiting.length > 0 && (
              <span className={styles.muted} data-waiting="">
                {tasks.length > 0 && ", "}
                {tx("waiting:")} <Tasks ids={waiting} />
              </span>
            )}
          </>
        ) : (
          <span className={styles.muted}>{worded(r.when)}</span>
        )}
      </span>
    </div>
  );
}

function Team({ factory, terms, edit }: { factory: FactorySnapshot; terms: Terms; edit: Editing | null }) {
  const tx = useTx();
  const keys = useRowKeys(terms.team.map((r, i) => `${r.role}${i}`));
  // As the limits count them: "At once 3" never stands beside four tasks at work.
  const taken: Partial<Record<RoleSetup["role"], number[]>> = placesTaken(factory);
  const work = (role: RoleSetup["role"]) => {
    const all = tasksOf(factory, role);
    const tasks = taken[role] ?? all;
    return { tasks, waiting: all.filter((id) => !tasks.includes(id)) };
  };
  return (
    <>
      <GridTable
        label="Team"
        columns={COLUMNS}
        names={["role", "count", "model", "effort", "fallback", "work"]}
        className={styles.team}
        head={["Role", "At once", "Model", "Effort", "If it is not available", "Works on"].map((name) => tx(name))}
      >
        {terms.team.map((r, i) => (
          <RoleRow
            // oxlint-disable-next-line react/no-array-index-key -- the rows are the roles, in their order
            key={`${r.role}${i}`}
            role={r}
            trouble={(factory.modelTrouble ?? []).filter((t) => t.role === r.role).map((t) => t.model)}
            at={i}
            terms={terms}
            {...work(r.role)}
            edit={edit}
            keys={keys(`${r.role}${i}`)}
          />
        ))}
      </GridTable>
      {edit?.read.roles.map(
        (wrong, i) =>
          wrong && (
            // oxlint-disable-next-line react/no-array-index-key -- one problem for each row
            <Problem key={i}>{`${tx(ROLES[terms.team[i]!.role])}: ${wrong}`}</Problem>
          ),
      )}
    </>
  );
}

/** The menu that gives every role on Claude one model. */
function SetAll({ edit, terms }: { edit: Editing; terms: Terms }) {
  const tx = useTx();
  const offers = useModels((s) => s.offers);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const models = availableOf(offers, "claude") ?? modelsFor([], "claude");
  return (
    <>
      <IconButton
        ref={anchor}
        icon="sliders"
        title="Set All To…"
        data-tooltip-focus=""
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        aria-label={tx("Set All To…")}
        items={models.map((m) => ({
          label: modelName(m),
          verbatim: true,
          run: () => edit.set({ roles: withModel(edit.draft.roles, terms.team, m) }),
        }))}
      />
    </>
  );
}

/** Looks again which models the account has; says so when that did not work. */
function CheckModels({ failed }: { failed?: boolean }) {
  const tx = useTx();
  const { asking } = useModels();
  const button = (
    <IconButton
      icon="refresh"
      title={failed ? "Try Again" : "Check Which Models Your Account Has"}
      data-tooltip-focus=""
      aria-busy={asking || undefined}
      onClick={() => !asking && void askModels(true)}
    />
  );
  if (!failed) return button;
  return (
    <p className={styles.unchecked} role="status">
      {tx("Couldn't check which models your account has.")}
      {button}
    </p>
  );
}

// The delegation

function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const tx = useTx();
  return (
    <section className={styles.part} aria-label={tx(title)}>
      <header>
        <h2>{tx(title)}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

const hasJira = ({ sources }: FactorySnapshot) => sources.some((s) => s.id === "jira" && s.state !== "skipped");

/** The command of home's tests; not known while home is alone, `null` when it has none. */
function testsOf({ repositories }: FactorySnapshot & WithRepositories): string | null | undefined {
  const home = repositories?.find((r) => r.home);
  return home && home.terms.tests;
}

/** How a task goes from asked to landed: told, or changed in its place. */
function Workflow({
  factory,
  delegation,
  edit,
}: {
  factory: FactorySnapshot;
  delegation: Delegation;
  edit: Editing | null;
}) {
  const chosen = edit?.draft.chosen ?? delegation;
  const target = edit?.draft.target.trim() || null;
  const branch = edit?.draft.branch.trim() || delegation.branch;
  const facts: WorkflowFacts = {
    delegation: {
      ...chosen,
      branch,
      ...(edit &&
        chosen.landing?.type === "pullRequest" && {
          landing: { type: "pullRequest" as const, target },
        }),
    },
    tests: testsOf(factory),
    jira: hasJira(factory),
    canOpenPullRequests: true,
  };
  const onChange =
    edit &&
    (({ steps, autoLand, landing }: Delegation) =>
      // The branch of a pull request is typed, and read from its own field.
      edit.choose({ steps, autoLand, ...(landing?.type !== chosen.landing?.type && { landing }) }));
  return (
    <Part title="Workflow" action={<WorkflowWay facts={facts} onChange={onChange} />}>
      <WorkflowGrid facts={facts} onChange={onChange} />
    </Part>
  );
}

function Delegated({ factory, terms, edit }: { factory: FactorySnapshot; terms: Terms; edit: Editing | null }) {
  const tx = useTx();
  const { delegation: d, limits } = terms;
  const { landing } = edit?.draft.chosen ?? d;
  return (
    <dl className={styles.facts}>
      <KindFact factory={factory} edit={edit} />
      <BranchFact branch={terms.branch} landing={landing} edit={edit} />
      <TextFact
        name={tx("Goal")}
        field="goal"
        shown={d.goal}
        text={edit?.draft.goal ?? ""}
        onText={(goal) => edit?.set({ goal })}
        edit={edit}
      />
      <ListFact name={tx("May change")} field="mayChange" patterns={d.mayChange} none={tx("No folder")} edit={edit} />
      <ListFact
        name={tx("By request")}
        field="byRequest"
        patterns={d.byRequest}
        none={tx("No folder")}
        edit={edit}
        note={tx("for one attempt, when the work needs it")}
      />
      <ListFact name={tx("Protected")} field="protected" patterns={d.protected} none={tx("No folder")} edit={edit} />
      {landing?.type === "pullRequest" && (
        <TextFact
          name={tx("Into branch")}
          shown={landing.target ?? tx("The repository's default branch")}
          text={edit?.draft.target ?? ""}
          onText={(target) => edit?.set({ target })}
          edit={edit}
          placeholder={tx("The repository's default branch")}
        />
      )}
      <ReviewFact reviewMs={limits.reviewMs} edit={edit} />
    </dl>
  );
}

function Line({ icon, children }: { icon: "check" | "lock"; children: ReactNode }) {
  return (
    <li data-icon={icon}>
      <Icon name={icon} size={14} />
      <span>{children}</span>
    </li>
  );
}

function Decides({ delegation, edit }: { delegation: Delegation; edit: Editing | null }) {
  const tx = useTx();
  const { health } = useHealth();
  const d = edit?.draft.chosen ?? delegation;
  const branch = edit?.draft.branch.trim() || delegation.branch;
  const asPull = goesOut(d);
  /** What can be taken from the Lead: a line while it is given, a box to tick while the page is edited. */
  const given = (is: boolean, words: string, over: (to: boolean) => Partial<Delegation>) =>
    edit ? (
      <li>
        <Checkbox checked={is} label={words} onChange={(to) => edit.choose(over(to))} />
      </li>
    ) : (
      is && <Line icon="check">{words}</Line>
    );
  return (
    <>
      <div className={styles.halves}>
        <Part title="The Lead decides alone">
          <ul>
            <Line icon="check">{tx("Assign tasks and order the backlog")}</Line>
            <Line icon="check">{tx("Open one more file for one attempt")}</Line>
            <Line icon="check">{tx("Start again with someone else")}</Line>
            {asPull && <Line icon="check">{tx("Push fixes to an open pull request")}</Line>}
            {standingIn(health).map(({ rule }) => (
              <Line key={rule.id} icon="check">
                {ruleTitle(rule).replace(/[.。]$/, "")}
              </Line>
            ))}
            {given(d.leadMayAddTasks, tx("Add linked tasks inside the goal"), (leadMayAddTasks) => ({
              leadMayAddTasks,
            }))}
            {given(d.leadMayAddSpecialists, tx("Add a specialist when a task needs one"), (leadMayAddSpecialists) => ({
              leadMayAddSpecialists,
            }))}
            {!looks(d) && <Line icon="check">{tx`Put finished work on ${branch} once it works`}</Line>}
          </ul>
        </Part>
        <Part title="Comes to you">
          <ul>
            {delegation.protected.length > 0 && <Line icon="lock">{tx("Anything protected")}</Line>}
            {asPull ? (
              <Line icon="lock">{tx("Opening a pull request")}</Line>
            ) : (
              looks(d) && <Line icon="lock">{tx("Work that is ready to land")}</Line>
            )}
            <Line icon="lock">{tx("Going past a limit")}</Line>
            <Line icon="lock">{tx("Changing a check you set")}</Line>
            {delegation.alwaysAsk.map((what) => (
              <Line key={what} icon="lock">
                {worded(what)}
              </Line>
            ))}
          </ul>
        </Part>
      </div>
      <p className={styles.rule}>
        <Icon name="lock" size={14} />
        <span>
          {tx("Passing its checks is not permission to merge.")}{" "}
          {tx(
            "The factory merges only when the checks also pass on the integrated result. The Lead cannot pass a check.",
          )}
        </span>
      </p>
    </>
  );
}

const RECENT = 5;

function Lately({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  useNow();
  const fixed = readOnly(factory);
  const recent = [...factory.plan.changes].sort((a, b) => b.atMs - a.atMs).slice(0, RECENT);
  return (
    <Part
      title="What it decided lately"
      action={
        <LinkButton onClick={() => void openSection("access")}>
          <T>Access Given</T>
        </LinkButton>
      }
    >
      {recent.length === 0 ? (
        <p className={styles.none}>
          <T>The Lead has not used this yet.</T>
        </p>
      ) : (
        <ul className={styles.lately} aria-label={tx("What it decided lately")}>
          {recent.map((c) => (
            <li key={c.id}>
              <ToldDecision change={c} fixed={fixed} />
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

// The page and its editing

/** "Save  ⌘↵". */
const withKey = (name: string, binding: string) => [name, formatBinding(binding)].join("  ");

const sentence = (text: string) => (/[.!?…。！？]$/.test(text) ? text : translate`${text}.`);

/** Why a part was not saved: what the page has words for, else what the factory said. */
function whyNot({ why, data }: NonNullable<Sent["refused"]>): string {
  if (data?.type !== "kindRefused") return sentence(withNames(txTemplate(worded(why))));
  const { task } = data;
  const runs = {
    merging: () => translate`#${task} is being merged right now. Try again when it is done.`,
    playTest: () => translate`A play test of #${task} is running. Try again when it is done.`,
    check: () => translate`A check of #${task} is running. Try again when it is done.`,
  }[data.why];
  return withNames(runs());
}

/** What of a save went through, what did not, and why. */
function partlySaved({ done, refused: no }: Sent, repositories: Terms["repositories"]): string {
  if (!no) return "";
  const [team, lead] = [done.includes("team"), done.includes("delegation")];
  const saved =
    team && lead
      ? translate("The team and what the Lead may decide are saved.")
      : team
        ? translate("The team is saved.")
        : lead
          ? translate("What the Lead may decide is saved.")
          : null;
  // Of several, the factory's own words say which one it refused.
  const [only, ...others] = no.repositories;
  const name = others.length === 0 && repositories.find((r) => r.id === only)?.name;
  const not = {
    team: () => translate("The change of the team is not saved."),
    delegation: () => translate("What the Lead may decide is not saved."),
    limits: () => translate("The review date and how many work at once are not saved."),
    repositories: () =>
      name
        ? translate`How many work at once in ${name} is not saved.`
        : translate("How many work at once in each repository is not saved."),
    kind: () => translate("The kind is not saved."),
    branch: () => translate("The branch is not saved."),
  }[no.step]();
  const counts = done.includes("limits") ? translate("The review date and how many work at once are saved.") : null;
  const places = done.includes("repositories") ? translate("How many work at once in each repository is saved.") : null;
  const kind = done.includes("kind") ? translate("The kind is saved.") : null;
  return [saved, counts, places, kind, not, whyNot(no), translate("Your changes are still here.")]
    .filter(Boolean)
    .join(" ");
}

function TeamView({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const asked = useSection((s) => s.editing === "team");
  const kept = useDrafts((drafts) => drafts.team);
  const saving = useSaving((s) => s.team);
  const root = useRef<HTMLDivElement>(null);
  const own = termsOf(factory);
  const form: TeamForm | null = kept
    ? mergeTeam(kept, own)
    : asked
      ? { base: own, first: own, draft: draftFrom(own), sent: null, both: [], left: false }
      : null;
  const editing = form !== null;
  useEffect(() => () => leaveDraft("team"), []);
  useEffect(() => wantModels(), []);
  const failed = useModels((s) => s.failed);

  const wasEditing = useRef(false);
  useEffect(() => {
    const page = root.current;
    if (editing) {
      // Who only came back to the section goes on from its entry in the list.
      if (useSection.getState().editing === "team") land(page?.querySelector<HTMLElement>("[role=table] button"));
    }
    // Save and Cancel are gone, and the focus with them.
    else if (wasEditing.current && document.activeElement === document.body)
      page?.querySelector<HTMLElement>("[data-edit]")?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);

  const read = form && readDraft(form.draft, form.base, now(), factory.host);
  const terms = form?.base ?? own;
  const fixed = readOnly(factory);
  const keep = (to: (draft: TeamDraft, form: TeamForm) => TeamDraft, both?: TeamForm["both"]) => {
    // Two fields can change before the page is drawn again.
    const latest = draftsOf().team;
    const from = latest ? mergeTeam(latest, own) : form;
    if (!from) return;
    // What is on its way is no part of what Undo goes back to.
    const first = saving && latest ? latest.first : from.first;
    keepDraft("team", { ...from, first, draft: to(from.draft, from), both: both ?? from.both });
  };
  const edit: Editing | null = form &&
    read && {
      draft: form.draft,
      read,
      set: (over) => keep((draft) => ({ ...draft, ...over })),
      choose: (over) => keep((draft) => ({ ...draft, chosen: { ...draft.chosen, ...over } })),
    };
  const left = !!form?.left && teamChanged(form);

  const save = async () => {
    if (!form || saving || fixed) return;
    if (!read?.terms || form.both.length > 0) {
      toProblem(root.current);
      const only = read && form.both.length === 0 && Object.keys(read.errors).length === 0;
      if (only) root.current?.querySelector<HTMLElement>("[data-wrong] button")?.focus();
    } else await saveTeam();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys of an open menu bubble here too, though it stands elsewhere in the document.
    if (!edit || e.defaultPrevented || e.nativeEvent.isComposing || !e.currentTarget.contains(e.target as Node)) return;
    const inText = e.target instanceof HTMLInputElement && e.target.type !== "checkbox";
    if (e.key === "Escape") void leaveTeam();
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || inText)) void save();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const hasCommitter = terms.delegation.commit !== undefined || terms.team.some((r) => r.role === "committer");
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- ⌘↵ and Esc anywhere in the fields save and cancel
    <div
      ref={root}
      className={styles.page}
      data-page="team"
      data-fields=""
      data-editing={edit ? "" : undefined}
      onKeyDown={onKeyDown}
    >
      <PageHead title="Team and delegation" fact="Work that runs finishes on the model it started with">
        {edit ? (
          <>
            {terms.team.some((r) => r.provider === "claude") && <SetAll edit={edit} terms={terms} />}
            {!failed && <CheckModels />}
            <Button
              size="small"
              {...keyTip(withKey(left ? tx("Discard") : tx("Cancel"), "Escape"))}
              onClick={discardTeam}
            >
              {left ? "Discard" : "Cancel"}
            </Button>
            <Button
              size="small"
              variant="primary"
              data-save=""
              {...keyTip(withKey(tx("Save"), "Mod+Enter"))}
              // Not `disabled` while it saves: the button would lose the focus.
              aria-disabled={saving || undefined}
              disabled={fixed}
              onClick={() => void save()}
            >
              Save
            </Button>
          </>
        ) : (
          <>
            {!failed && <CheckModels />}
            <IconButton
              icon="people"
              title="Show Who Is at Work"
              data-tooltip-focus=""
              onClick={() => void executeAction("factory.team.open")}
            />
            <Button
              size="small"
              title="Change the team and what the Lead may decide, here"
              data-edit=""
              disabled={fixed}
              onClick={() => useSection.setState({ editing: "team" })}
            >
              Edit
            </Button>
          </>
        )}
      </PageHead>
      {form && form.both.length > 0 && (
        <Changed
          said={form.both.map((b) => b.said)}
          onMine={() => keep((draft) => draft, [])}
          onTheirs={() => keep((_, from) => teamWithTheirs(from), [])}
        />
      )}
      {form?.sent?.refused && <Problem>{partlySaved(form.sent, terms.repositories)}</Problem>}
      <Workflow factory={factory} delegation={terms.delegation} edit={edit} />
      <Team factory={factory} terms={terms} edit={edit} />
      {failed && <CheckModels failed />}
      <WhereTheyWork factory={factory} terms={terms} edit={edit} />
      <Part title="What you delegated to the Lead">
        <Delegated factory={factory} terms={terms} edit={edit} />
      </Part>
      {hasCommitter && (
        <Part title="What the Committer keeps to">
          <CommitRules delegation={terms.delegation} edit={edit} />
        </Part>
      )}
      <Decides delegation={terms.delegation} edit={edit} />
      <Lately factory={factory} />
    </div>
  );
}

export function TeamPage() {
  const factory = useFactory((s) => s.factory);
  return factory ? <TeamView key={factory.projectId} factory={factory} /> : null;
}

/** The roles whose model the account does not have, by what is known now. */
const inVain = (factory: FactorySnapshot) =>
  factory.external === "inspect" ? [] : troubleOf(factory, useModels.getState().offers);

export const registerTeam = (): void =>
  registerSection("team", {
    render: () => <TeamPage />,
    count: (factory) => (inVain(factory).length > 0 ? { n: inVain(factory).length, tone: "warning" } : null),
    tip: (factory) => troubleSaid(inVain(factory)) ?? titleOfSection("team"),
  });
