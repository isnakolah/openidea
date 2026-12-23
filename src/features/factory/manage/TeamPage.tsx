/** Work › Factory › Team and delegation: who works on what model, and what is decided without the person. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { tx as translate, txTemplate, useTx } from "@/platform/i18n";
import type { Delegation, FactorySnapshot, RoleSetup } from "@/platform/ipc";
import { formatBinding } from "@/platform/keymap";
import { Button, Checkbox, Icon, IconButton, Input, Select, T, tooltipAttrs, type SelectOption } from "@/ui";
import { clockOrDay, now, useNow, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import { LinkedText, TaskRef } from "../shared/ui";
import { refused, useFactory } from "../store";
import { CommitRules } from "./CommitRules";
import { registerSection } from "./FactoryView";
import { say, useHealth } from "./health/state";
import { readOnly } from "./healthNumbers";
import { ruleTitle } from "./healthWords";
import { onwards } from "./onwards";
import { GridTable, LinkButton, PageHead, Problem } from "./parts";
import { standingIn } from "./standing";
import { change, editNow, leaveEdit, openSection, useSection } from "./state";
import { EFFORTS, effortWord, fixedCount, modelName, modelsFor, namesIn, ROLES, tasksOf, type RoleDraft } from "./team";
import {
  changes,
  draftFrom,
  isEmpty,
  placesOfRole,
  readDraft,
  send,
  termsOf,
  type Sent,
  type TeamDraft,
  type Terms,
} from "./teamDraft";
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
}

function RoleRow({ role: r, at, terms, tasks, edit }: RoleRowProps) {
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
    const known = modelsFor(terms.team, r.provider);
    const all = !has || known.includes(has) ? known : [has, ...known];
    return all.filter((m) => m !== but).map((m) => ({ value: m, label: modelsIn(m), keywords: m, verbatim: true }));
  };
  const efforts = EFFORTS.filter((e) => e !== "xhigh" || r.effort === e);
  if (r.effort && !efforts.includes(r.effort)) efforts.push(r.effort);
  return (
    <div role="row">
      <span role="cell" className={styles.role} {...tooltipAttrs(worded(r.responsibility), undefined, true)}>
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
        {draft ? (
          <Select
            aria-label={tx`Effort of ${role}`}
            value={draft.effort}
            options={["", ...efforts].map((e) => ({ value: e, label: effortWord(e || null), verbatim: true }))}
            onChange={(effort) => set({ effort })}
          />
        ) : (
          <span className={styles.shown}>{effortWord(r.effort)}</span>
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
            <div key={c.id} role="row" data-change={c.id}>
              <span role="cell" className={styles.muted} {...tooltipAttrs(when(c.atMs), undefined, true)}>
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

interface Form {
  /** What the factory has of it: what is saved already moves in here. */
  base: Terms;
  /** What it had when the editing began: Undo goes back to it. */
  first: Terms;
  draft: TeamDraft;
  /** The last try to save, when a part of it was refused. */
  sent: Sent | null;
}

/** The fields while another view of the Work tab is open. */
let kept: { project: string; form: Form } | null = null;

const openForm = (factory: FactorySnapshot): Form => {
  const base = termsOf(factory);
  return { base, first: base, draft: draftFrom(base), sent: null };
};

/** Says that it is saved; Undo puts the same settings back, the others stay as they are by then. */
function tellSaved(factory: FactorySnapshot, before: Terms, saved: Terms): void {
  say(translate("Saved. Work that runs finishes on the model it started with."), () => {
    void send(changes(saved, before), factory).then(({ refused: no }) => {
      if (no) refused("The factory did not take the change", no.why);
    });
  });
}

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
  const editing = useSection((s) => s.editing === "team");
  const [form, setForm] = useState<Form | null>(() => (kept?.project === factory.projectId ? kept.form : null));
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  if (editing && !form) setForm(openForm(factory));
  else if (!editing && form) setForm(null);

  useEffect(() => {
    kept = form && { project: factory.projectId, form };
  }, [form, factory.projectId]);

  const wasEditing = useRef(false);
  useEffect(() => {
    const page = root.current;
    if (editing) page?.querySelector<HTMLElement>("[role=table] button")?.focus({ preventScroll: true });
    // Save and Cancel are gone, and the focus with them.
    else if (wasEditing.current && document.activeElement === document.body)
      page?.querySelector<HTMLElement>("[data-edit]")?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);

  const read = form && readDraft(form.draft, form.base, now(), factory.host);
  const terms = form?.base ?? termsOf(factory);
  const fixed = readOnly(factory);
  const edit: Editing | null = form &&
    read && {
      draft: form.draft,
      read,
      set: (over) => setForm((f) => f && { ...f, draft: { ...f.draft, ...over } }),
      choose: (over) => setForm((f) => f && { ...f, draft: { ...f.draft, chosen: { ...f.draft.chosen, ...over } } }),
    };

  const cancel = () => {
    if (!form || saving) return;
    leaveEdit();
    // A part of it was saved before the rest was refused.
    if (form.base !== form.first) tellSaved(factory, form.first, form.base);
  };
  const save = async () => {
    if (!form || !read || saving || fixed) return;
    if (!read.terms) {
      root.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      return;
    }
    const patch = changes(form.base, read.terms);
    if (isEmpty(patch)) return cancel();
    setSaving(true);
    const sent = await send(patch, factory).finally(() => setSaving(false));
    const saved = { ...form.base };
    if (sent.done.includes("team")) saved.team = read.terms.team;
    if (sent.done.includes("delegation")) saved.delegation = read.terms.delegation;
    if (sent.done.includes("limits")) saved.limits = read.terms.limits;
    if (sent.refused) {
      setForm((f) => f && { ...f, base: sent.done.length > 0 ? saved : f.base, sent });
      return;
    }
    leaveEdit();
    tellSaved(factory, form.first, saved);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // A menu that is open takes its own keys.
    if (!edit || e.defaultPrevented || e.nativeEvent.isComposing) return;
    const inText = e.target instanceof HTMLInputElement && e.target.type !== "checkbox";
    if (e.key === "Escape") cancel();
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || inText)) void save();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const hasCommitter = terms.delegation.commit !== undefined || terms.team.some((r) => r.role === "committer");
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- ⌘↵ and Esc anywhere in the fields save and cancel
    <div ref={root} className={styles.page} data-page="team" data-editing={edit ? "" : undefined} onKeyDown={onKeyDown}>
      <PageHead title="Team and delegation">
        {edit ? (
          <>
            <Note>{tx("Work that runs finishes on the model it started with")}</Note>
            <Button size="small" title={withKey(tx("Cancel"), "Escape")} onClick={cancel}>
              Cancel
            </Button>
            <Button
              size="small"
              variant="primary"
              title={withKey(tx("Save"), "Mod+Enter")}
              disabled={saving || fixed}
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
      {form?.sent && <Problem>{partlySaved(form.sent)}</Problem>}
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

export function registerTeam(): void {
  registerSection("team", { render: () => <TeamPage /> });
  // Fields that were left with another section are not opened again.
  useSection.subscribe(({ editing }) => {
    if (editing !== "team") kept = null;
  });
}
