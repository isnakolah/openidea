/** Work › Factory › Team and delegation: who works on what model, and what is decided without the person. */
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { tx as translate, txTemplate, useTx } from "@/platform/i18n";
import type { Delegation, FactorySnapshot, RoleSetup } from "@/platform/ipc";
import { formatBinding } from "@/platform/keymap";
import { Button, Checkbox, Icon, IconButton, Input, Select, T, type SelectOption } from "@/ui";
import { clockOrDay, now, useNow, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import { LinkedText, TaskRef } from "../shared/ui";
import { useFactory } from "../store";
import { Changed, toProblem } from "./Changed";
import { CommitRules } from "./CommitRules";
import { draftsOf, keepDraft, leaveDraft, teamChanged, useDrafts, useSaving, type TeamForm } from "./drafts";
import { registerSection } from "./FactoryView";
import { useHealth } from "./health/state";
import { readOnly } from "./healthNumbers";
import { ruleTitle } from "./healthWords";
import { mergeTeam, teamWithTheirs } from "./merge";
import { onwards } from "./onwards";
import { GridTable, LinkButton, PageHead, Problem } from "./parts";
import { keyTip, useRowKeys } from "./rowKeys";
import { discardTeam, saveTeam } from "./saving";
import { standingIn } from "./standing";
import { change, editNow, openSection, useSection } from "./state";
import {
  choicesFor,
  EFFORTS,
  effortOf,
  effortWord,
  fixedCount,
  modelName,
  namesIn,
  ROLES,
  tasksOf,
  type RoleDraft,
} from "./team";
import { draftFrom, placesOfRole, readDraft, termsOf, type Sent, type TeamDraft, type Terms } from "./teamDraft";
import { Fact, ListFact, Note, ReviewFact, TextFact, type Editing } from "./teamFields";
import styles from "./TeamPage.module.css";

// The team

const COLUMNS = "110px 52px 116px 92px 140px minmax(0, 1fr)";
const MOST = 20;

const typed = (text: string): SelectOption => ({ value: text, label: text, verbatim: true });
const modelsIn = (models: string) => namesIn(models).map(modelName).join(", ");

interface RoleRowProps {
  role: RoleSetup;
  at: number;
  terms: Terms;
  tasks: readonly number[];
  edit: Editing | null;
  keys: ReturnType<ReturnType<typeof useRowKeys>>;
}

function RoleRow({ role: r, at, terms, tasks, edit, keys }: RoleRowProps) {
  const tx = useTx();
  const role = tx(ROLES[r.role]);
  const draft = edit?.draft.roles[at];
  const set = (over: Partial<RoleDraft>) =>
    edit?.set({ roles: edit.draft.roles.map((d, i) => (i === at ? { ...d, ...over } : d)) });
  const count = placesOfRole(r, terms.limits);
  const least = r.role === "builder" || r.role === "tester" ? 1 : 0;
  const counts = [...new Set([...Array.from({ length: MOST + 1 - least }, (_, i) => i + least), count])];
  /** Of the provider the role has, and what it has now, which can be of another one. */
  const models = (has: string, but?: string): SelectOption[] => {
    const known = choicesFor(terms.team, r);
    const all = !has || known.includes(has) ? known : [has, ...known];
    return all.filter((m) => m !== but).map((m) => ({ value: m, label: modelsIn(m), keywords: m, verbatim: true }));
  };
  const efforts = EFFORTS.filter((e) => e !== "xhigh" || r.effort === e);
  if (r.effort && !efforts.includes(r.effort)) efforts.push(r.effort);
  return (
    <div role="row" {...keys} {...keyTip([role, worded(r.responsibility)].join("\n"))}>
      <span role="cell" className={styles.role}>
        <span aria-hidden="true">
          <RoleFace role={r.role} />
        </span>
        <b>{role}</b>
      </span>
      <span role="cell">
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
      <span role="cell">
        {draft ? (
          <Select
            aria-label={tx`Model of ${role}`}
            value={draft.model}
            options={[{ value: "", label: "Chosen by the Lead" }, ...models(draft.model)]}
            searchable
            searchPlaceholder="Find or type a model"
            customOption={typed}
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
          <span className={styles.shown}>{r.model ? modelName(r.model) : tx("Chosen by the Lead")}</span>
        )}
      </span>
      <span role="cell" className={styles.secondary}>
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
      <span role="cell" className={styles.secondary}>
        <span className={styles.lead} aria-hidden="true">
          {tx("If it is not available")}
        </span>
        {draft ? (
          <Select
            aria-label={tx`Fallback models of ${role}`}
            value={draft.fallback}
            options={[{ value: "", label: "Waits" }, ...models(draft.fallback, draft.model)]}
            searchable
            searchPlaceholder="Find or type a model"
            customOption={typed}
            onChange={(fallback) => set({ fallback })}
          />
        ) : (
          <span className={styles.shown}>{r.fallback.length > 0 ? modelsIn(r.fallback.join(", ")) : tx("Waits")}</span>
        )}
      </span>
      <span role="cell" className={styles.secondary}>
        {r.role === "lead" ? (
          tx("The whole board")
        ) : r.role === "committer" ? (
          tx("Every hand-over")
        ) : tasks.length > 0 ? (
          tasks.map((id, i) => (
            <span key={id}>
              {i > 0 && " "}
              <TaskRef id={id} />
            </span>
          ))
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
  return (
    <>
      <GridTable
        label="Team"
        columns={COLUMNS}
        className={styles.team}
        head={["Role", "At once", "Model", "Effort", "If it is not available", "Works on"].map((name) => tx(name))}
      >
        {terms.team.map((r, i) => (
          <RoleRow
            // oxlint-disable-next-line react/no-array-index-key -- the rows are the roles, in their order
            key={`${r.role}${i}`}
            role={r}
            at={i}
            terms={terms}
            tasks={tasksOf(factory, r.role)}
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

function FinishedFact({ delegation: d, edit }: { delegation: Delegation; edit: Editing | null }) {
  const tx = useTx();
  const id = useId();
  const asPull = d.landing?.type === "pullRequest";
  const target = d.landing?.type === "pullRequest" ? d.landing.target : null;
  if (edit)
    return (
      <Fact name={tx("Finished work")} id={id}>
        <Select
          id={id}
          className={styles.pick}
          aria-label={tx("Finished work")}
          value={asPull ? "pullRequest" : "merge"}
          options={[
            { value: "merge", label: tx`Merge into ${d.branch} here`, verbatim: true },
            { value: "pullRequest", label: "Open a pull request" },
          ]}
          onChange={(to) =>
            edit.choose({
              landing:
                to === "merge" ? { type: "merge" } : { type: "pullRequest", target: edit.draft.target.trim() || null },
            })
          }
        />
        {asPull && (
          <Input
            className={styles.branch}
            aria-label={tx("Into branch")}
            placeholder={tx("The repository's default branch")}
            title={tx("Into branch")}
            spellCheck={false}
            value={edit.draft.target}
            onChange={(e) => edit.set({ target: e.target.value })}
          />
        )}
      </Fact>
    );
  return (
    <Fact name={tx("Finished work")}>
      <span className={styles.value}>
        {!asPull
          ? tx`Merge into ${d.branch} here`
          : target
            ? tx`A pull request into ${target}`
            : tx("A pull request into the default branch")}
      </span>
      <Note>
        {asPull ? tx("you approve each one") : d.autoLand ? tx("as soon as it works") : tx("after you say yes")}
      </Note>
    </Fact>
  );
}

function Delegated({ terms, edit }: { terms: Terms; edit: Editing | null }) {
  const tx = useTx();
  const { delegation: d, limits } = terms;
  return (
    <dl className={styles.facts}>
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
      <FinishedFact delegation={edit?.draft.chosen ?? d} edit={edit} />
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
  const asPull = d.landing?.type === "pullRequest";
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
            {!asPull &&
              given(d.autoLand, tx`Put finished work on ${d.branch} once it works`, (autoLand) => ({ autoLand }))}
          </ul>
        </Part>
        <Part title="Comes to you">
          <ul>
            {delegation.protected.length > 0 && <Line icon="lock">{tx("Anything protected")}</Line>}
            {asPull && <Line icon="lock">{tx("Opening a pull request")}</Line>}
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
  const busy = useRef(false);
  const fixed = readOnly(factory);
  const recent = [...factory.plan.changes].sort((a, b) => b.atMs - a.atMs).slice(0, RECENT);
  const keys = useRowKeys(recent.map((c) => c.id));
  const undo = async (button: HTMLElement, id: string) => {
    if (busy.current) return;
    busy.current = true;
    await onwards(button, () => change({ type: "undoChange", change: id }));
    busy.current = false;
  };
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
        <GridTable
          label="What it decided lately"
          columns="68px minmax(0, 1fr) minmax(0, 1fr) 60px"
          className={styles.lately}
          head={[tx("When"), tx("What"), tx("Why"), ""]}
        >
          {recent.map((c) => (
            <div key={c.id} role="row" data-change={c.id} {...keys(c.id)} {...keyTip(when(c.atMs))}>
              <span role="cell" className={styles.muted}>
                {clockOrDay(c.atMs)}
              </span>
              <span role="cell">
                <LinkedText>{c.what}</LinkedText>
                {c.before && c.after && (
                  <span className={styles.before}>
                    {worded(c.before)} → {worded(c.after)}
                  </span>
                )}
              </span>
              <span role="cell" className={styles.secondary}>
                <LinkedText>{c.why}</LinkedText>
              </span>
              <span role="cell" data-end="">
                {c.undone ? (
                  <span className={styles.muted}>{tx("Undone")}</span>
                ) : (
                  c.undoable && (
                    <Button
                      size="small"
                      variant="ghost"
                      data-act="undo"
                      disabled={fixed}
                      onClick={(e) => void undo(e.currentTarget, c.id)}
                    >
                      Undo
                    </Button>
                  )
                )}
              </span>
            </div>
          ))}
        </GridTable>
      )}
    </Part>
  );
}

// The page and its editing

/** "Save  ⌘↵". */
const withKey = (name: string, binding: string) => [name, formatBinding(binding)].join("  ");

const sentence = (text: string) => (/[.!?…。！？]$/.test(text) ? text : `${text}.`);

/** What of a save went through, what did not, and why. */
function partlySaved({ done, refused: no }: Sent): string {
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
  const not = {
    team: () => translate("The change of the team is not saved."),
    delegation: () => translate("What the Lead may decide is not saved."),
    limits: () => translate("The review date and how many work at once are not saved."),
  }[no.step]();
  const why = sentence(withNames(txTemplate(worded(no.why))));
  return [saved, not, why, translate("Your changes are still here.")].filter(Boolean).join(" ");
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

  const wasEditing = useRef(false);
  useEffect(() => {
    const page = root.current;
    if (editing) {
      // Who only came back to the section goes on from its entry in the list.
      if (useSection.getState().editing === "team")
        page?.querySelector<HTMLElement>("[role=table] button")?.focus({ preventScroll: true });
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
    if (!read?.terms || form.both.length > 0) toProblem(root.current);
    else await saveTeam();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // A menu that is open takes its own keys.
    if (!edit || e.defaultPrevented || e.nativeEvent.isComposing) return;
    const inText = e.target instanceof HTMLInputElement && e.target.type !== "checkbox";
    if (e.key === "Escape") discardTeam();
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
      <PageHead title="Team and delegation">
        {edit ? (
          <>
            <Note>{tx("Work that runs finishes on the model it started with")}</Note>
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
            <IconButton
              icon="people"
              title="Show Who Is at Work"
              onClick={() => void executeAction("factory.team.open")}
            />
            <Button
              size="small"
              title="Change the team and what the Lead may decide, here"
              data-edit=""
              disabled={fixed}
              onClick={() => editNow("team")}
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
      {form?.sent?.refused && <Problem>{partlySaved(form.sent)}</Problem>}
      <Team factory={factory} terms={terms} edit={edit} />
      <Part title="What you delegated to the Lead">
        <Delegated terms={terms} edit={edit} />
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

export const registerTeam = (): void => registerSection("team", { render: () => <TeamPage /> });
