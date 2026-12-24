/** The Plan tab: what was agreed, the stages, and the work in order. */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type {
  FactorySnapshot,
  GoalDefect,
  GoalMet,
  LeadChange,
  TaskCard,
  TaskPriority,
  TaskSize,
  TaskState,
} from "@/platform/ipc";
import { Button, Icon, IconButton, MotionGroup, Select } from "@/ui";
import { RetroPane } from "../manage/Retro";
import { makeTitle, useProjectName } from "../setup/page/names";
import { day, when } from "../shared/format";
import { nameOf, taskName, titleBeside, withNames } from "../shared/names";
import { Avatar, ChangeRows, FactoryRow, LinkedText, PriorityTag, SizeTag, stateWord } from "../shared/ui";
import { Unread } from "../shared/Unread";
import { act, useFactory } from "../store";
import { writeToLead } from "../place/Conversation";
import { editCard, orderPlanned } from "./menu";
import { isEarlier, isFixed, isHeld, reorder } from "./model";
import { editPlan, PlanForm, usePlanDraft } from "./PlanForm";
import { usePlanView } from "./planView";
import styles from "./plan.module.css";

export function PlanEditor() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const unread = useFactory((s) => s.unread !== null);
  const project = useProjectName();
  if (!factory)
    return factory === null ? (
      <div className={styles.none}>
        <p>{tx("This project has no software factory.")}</p>
        <Button onClick={() => void executeAction("factory.setup.enable")}>
          {project ? makeTitle(project) : tx("Make This Project a Factory")}
        </Button>
      </div>
    ) : unread ? (
      <div className={styles.none}>
        <Unread />
      </div>
    ) : null;
  return <Plan factory={factory} />;
}

/** The Lead closed the goal: every part of the plan with the tasks that prove it. */
function Met({ met }: { met: GoalMet }) {
  const tx = useTx();
  return (
    <section className={styles.met} aria-label={tx("The goal is met")}>
      <b>
        <Icon name="check" size={14} />
        {met.version === null
          ? tx`The goal is met · ${when(met.atMs)}`
          : tx`The goal is met with Version ${met.version} · ${when(met.atMs)}`}
      </b>
      {met.note && (
        <p>
          <LinkedText>{met.note}</LinkedText>
        </p>
      )}
      <ul>
        {met.items.map((item) => (
          <li key={item.text}>
            {withNames(item.text)}{" "}
            <small>
              <LinkedText>{item.tasks.map((id) => `#${id}`).join(", ")}</LinkedText>
              {item.note && ` · ${withNames(item.note)}`}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the person will be able to do, with what still keeps a line from holding. */
function Lines({ plan, fixed }: { plan: FactorySnapshot["plan"]; fixed: boolean }) {
  const tx = useTx();
  const open = (plan.defects ?? []).filter((d) => d.state === "open");
  const extras = open.filter((d) => d.line === null);
  if (plan.inScope.length === 0 && open.length === 0) return null;
  return (
    <>
      <h2>{tx("What you will be able to do")}</h2>
      <ol className={styles.lines}>
        {plan.inScope.map((line) => (
          <li key={line}>
            {withNames(line)}
            {open
              .filter((d) => d.line === line)
              .map((d) => (
                <OpenDefect key={d.id} defect={d} fixed={fixed} />
              ))}
          </li>
        ))}
      </ol>
      {extras.length > 0 && (
        <>
          <h2>{tx("Also noticed, not part of the goal")}</h2>
          <ul className={styles.extras}>
            {extras.map((d) => (
              <li key={d.id}>{withNames(d.what)}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function OpenDefect({ defect: d, fixed }: { defect: GoalDefect; fixed: boolean }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  return (
    <div className={styles.defect}>
      <Icon name="warning" size={12} />
      <p>
        {withNames(d.what)}{" "}
        <small>
          {d.fix === null ? tx("Not repaired yet") : <LinkedText>{tx`Being repaired in ${`#${d.fix}`}`}</LinkedText>}
        </small>
      </p>
      {!fixed && (
        <Button
          size="small"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await act({ type: "waiveDefect", defect: d.id, note: null });
            setBusy(false);
          }}
        >
          Leave It As It Is
        </Button>
      )}
    </div>
  );
}

/** The Plan tab has the look-backs to choose from; Health shows what the last one found. */
function Retrospective({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  return (
    <div className={styles.retro}>
      {factory.cards.some((c) => c.state === "done") && (
        <p className={styles.newest}>
          {tx("The newest one is in Health.")}{" "}
          <button type="button" className={styles.link} onClick={() => void executeAction("factory.manage.retro")}>
            {tx("Open Health")}
          </button>
        </p>
      )}
      <RetroPane />
    </div>
  );
}

/** What is being worked on first, then what is planned, in the agreed order. */
const RANK: Record<TaskState, number> = { needsYou: 0, review: 1, testing: 2, building: 3, planned: 4, done: 5 };

function Plan({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { plan, stages } = factory;
  // Jira tickets it only shows and reviews for colleagues are no part of what the team set out to do.
  const cards = useMemo(() => factory.cards.filter((c) => !c.mirror && !c.review), [factory.cards]);
  const view = usePlanView((s) => s.view);
  const offline = !factory.host.connected;
  const fixed = isFixed(factory);
  const rows = useMemo(
    () =>
      cards
        .filter((c) => c.state !== "done")
        .sort((a, b) => RANK[a.state] - RANK[b.state] || a.order - b.order || a.id - b.id),
    [cards],
  );
  const done = cards.filter((c) => c.state === "done" && !isEarlier(c)).sort((a, b) => a.sinceMs - b.sinceMs);
  const earlier = cards.filter(isEarlier).length;
  const planned = rows.filter((c) => c.state === "planned").map((c) => c.id);
  const changes = plan.changes.filter((c) => !c.undone).sort((a, b) => b.atMs - a.atMs);
  const changed = changes[0];
  const general = changes.filter((c) => c.task === null || !rows.some((r) => r.id === c.task));
  const [editing, setEditing] = useState<number | null>(null);
  const writing = usePlanDraft((s) => s[factory.projectId]?.open ?? false) && !fixed;
  return (
    <div className={styles.plan}>
      <FactoryRow
        left={
          <>
            <div className={styles.switch} role="group" aria-label={tx("Plan")}>
              <button
                type="button"
                aria-pressed={view === "plan"}
                onClick={() => usePlanView.setState({ view: "plan" })}
              >
                {tx("Plan")}
              </button>
              <button
                type="button"
                aria-pressed={view === "retro"}
                onClick={() => usePlanView.setState({ view: "retro" })}
              >
                {tx("Retrospective")}
              </button>
            </div>
            {view === "plan" && (
              <span className={styles.stamp}>
                {changed
                  ? tx`Changed by the Lead ${when(changed.atMs)}`
                  : plan.approvedMs === null
                    ? tx("Not agreed yet")
                    : tx`Agreed on ${day(plan.approvedMs)}`}
              </span>
            )}
          </>
        }
      />
      <MotionGroup when={view} page={view} className={styles.scroll}>
        {view === "retro" ? (
          <Retrospective factory={factory} />
        ) : (
          <article className={styles.page}>
            {writing ? (
              <PlanForm project={factory.projectId} plan={plan} />
            ) : (
              <>
                <h2>
                  {tx("Outcome")}
                  {!fixed && (
                    <IconButton
                      icon="edit"
                      size="small"
                      title="Edit the Plan"
                      className={styles.editPlan}
                      onClick={() => editPlan(factory.projectId, plan)}
                    />
                  )}
                </h2>
                <h1>{withNames(plan.outcome)}</h1>
                {plan.summary && <p className={styles.quiet}>{withNames(plan.summary)}</p>}
                {plan.met && <Met met={plan.met} />}
                <Lines plan={plan} fixed={fixed} />
              </>
            )}

            <h2>{tx("Stages")}</h2>
            <ol className={styles.stages}>
              {stages.map((s, i) => (
                <li key={s.id} aria-current={s.state === "now" ? "step" : undefined}>
                  {i > 0 && <Icon name="chevron-right" size={12} />}
                  {s.state === "done" && <Icon name="check" size={12} />}
                  <span>{s.state === "now" ? tx`${tx(s.title)} · now` : tx(s.title)}</span>
                </li>
              ))}
            </ol>

            <h2>
              {tx("Tasks, in order")}
              {earlier > 0 && (
                <small>
                  {earlier === 1 ? tx("1 delivered before the factory") : tx`${earlier} delivered before the factory`}
                </small>
              )}
              {done.length > 0 && (
                <small>
                  <LinkedText>{tx`${done.length} done so far: ${done.map((c) => `#${c.id}`).join(", ")}`}</LinkedText>
                </small>
              )}
            </h2>
            {rows.length === 0 ? (
              <p className={styles.quiet}>
                {tx("Nothing is planned.")}{" "}
                {!fixed && (
                  <button type="button" className={styles.link} onClick={() => writeToLead(null)}>
                    {tx("Ask the Lead for Something")}
                  </button>
                )}
              </p>
            ) : (
              <ol className={styles.rows}>
                {rows.map((c, i) => (
                  <PlanRow
                    key={c.id}
                    number={i + 1}
                    card={c}
                    change={changes.find((x) => x.task === c.id)}
                    planned={planned}
                    offline={offline}
                    fixed={fixed}
                    unsized={factory.external === "inspect"}
                    editing={editing === c.id}
                    onEdit={(on) => setEditing(on ? c.id : null)}
                  />
                ))}
              </ol>
            )}

            {general.length > 0 && (
              <>
                <h2>{tx("Also changed by the Lead")}</h2>
                <ul className={styles.changes}>
                  {general.map((c) => (
                    <li key={c.id}>
                      <Changed change={c} fixed={fixed} named />
                    </li>
                  ))}
                </ul>
              </>
            )}

            {!writing && <Agreement factory={factory} />}

            <h2>{tx("Checks")}</h2>
            <p>
              {tx(
                "Every task has its checks written before work starts. Once you approve them, only you can change them.",
              )}
            </p>
            <p>
              {tx(
                "Every check gets a test in the project. Somebody who did not build it makes sure the test shows what it should, and uses the result as you would. All tests run again before a version is made.",
              )}
            </p>
          </article>
        )}
      </MotionGroup>
    </div>
  );
}

function PlanRow({
  number,
  card: c,
  change,
  planned,
  offline,
  fixed,
  unsized,
  editing,
  onEdit,
}: {
  number: number;
  card: TaskCard;
  change: LeadChange | undefined;
  planned: readonly number[];
  offline: boolean;
  fixed: boolean;
  unsized: boolean;
  editing: boolean;
  onEdit: (on: boolean) => void;
}) {
  const tx = useTx();
  const name = nameOf(c);
  const at = planned.indexOf(c.id);
  const move = (index: number) => void orderPlanned(reorder(planned, c.id, index));
  const place =
    c.state !== "planned"
      ? tx(stateWord(c.state))
      : c.after.length
        ? tx`After ${c.after.map((id) => taskName(id)).join(", ")}`
        : isHeld(c)
          ? tx("Held")
          : c.next
            ? t("factory.next")
            : tx("Planned");
  return (
    <li className={clsx(change && styles.changed)}>
      {editing ? (
        <EditRow card={c} number={number} onDone={() => onEdit(false)} />
      ) : (
        <div className={styles.row}>
          <span className={styles.quiet}>{number}</span>
          <button
            type="button"
            className={styles.task}
            disabled={offline}
            onClick={() => void executeAction("factory.task.open", { task: c.id })}
          >
            <span className={styles.quiet}>{name}</span>
            <span>{titleBeside(c)}</span>
          </button>
          <span className={styles.priority}>
            <PriorityTag priority={c.priority} />
          </span>
          <span>{!unsized && <SizeTag size={c.size} />}</span>
          <span className={styles.quiet}>
            {c.checksTotal === 0
              ? tx("Not written")
              : c.checksTotal === 1
                ? tx("1 check")
                : tx`${c.checksTotal} checks`}
          </span>
          <button
            type="button"
            className={styles.place}
            disabled={offline}
            data-tooltip={tx("Show the links to other tasks")}
            onClick={() => void executeAction("factory.task.links", { task: c.id })}
          >
            {place}
          </button>
          <span className={styles.tools}>
            {at >= 0 && !fixed && (
              <>
                <IconButton
                  icon="arrow-up"
                  size="small"
                  title={tx`Move ${name} Up`}
                  disabled={at === 0}
                  onClick={() => move(at - 1)}
                />
                <IconButton
                  icon="arrow-down"
                  size="small"
                  title={tx`Move ${name} Down`}
                  disabled={at === planned.length - 1}
                  onClick={() => move(at + 2)}
                />
              </>
            )}
            {!fixed && <IconButton icon="edit" size="small" title={tx`Edit ${name}`} onClick={() => onEdit(true)} />}
          </span>
        </div>
      )}
      {change && <Changed change={change} fixed={fixed} />}
    </li>
  );
}

/** What the Lead changed, and the way back. */
function Changed({ change, fixed, named }: { change: LeadChange; fixed: boolean; named?: boolean }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  return (
    <div className={clsx(named && styles.apart)}>
      <ChangeRows change={change} />
      <div className={styles.change}>
        <Avatar name="Lead" size="small" />
        <p>
          <b>
            <LinkedText>{change.what}</LinkedText>
          </b>{" "}
          <LinkedText>{change.why}</LinkedText> <small>{tx`Changed by the Lead ${when(change.atMs)}`}</small>
        </p>
        {change.undoable && !fixed && (
          <Button
            size="small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await act({ type: "undoChange", change: change.id });
              setBusy(false);
            }}
          >
            Undo
          </Button>
        )}
      </div>
    </div>
  );
}

/** Edits the card at the revision that was read; the row keeps what was typed when that is refused. */
function EditRow({ card, number, onDone }: { card: TaskCard; number: number; onDone: () => void }) {
  const tx = useTx();
  const [title, setTitle] = useState(card.title);
  const [size, setSize] = useState<TaskSize>(card.size);
  const [priority, setPriority] = useState<TaskPriority>(card.priority);
  // The revision that was read when editing started: a change meanwhile is not overwritten.
  const [read, setRead] = useState(card);
  const [busy, setBusy] = useState(false);
  const moved = read.revision !== card.revision;
  const save = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const change = {
      ...(title.trim() === read.title ? {} : { title: title.trim() }),
      ...(size === read.size ? {} : { size }),
      ...(priority === read.priority ? {} : { priority }),
    };
    const done = Object.keys(change).length === 0 || (await editCard(read, change)) !== null;
    setBusy(false);
    if (done) onDone();
  };
  return (
    <form
      className={styles.edit}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onDone();
      }}
    >
      <span className={styles.quiet}>{number}</span>
      <input
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person asked to edit it
        autoFocus
        type="text"
        value={title}
        aria-label={tx("Title")}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Select
        aria-label={tx("Size")}
        value={size}
        onChange={setSize}
        options={[
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
        ]}
      />
      <Select
        aria-label={tx("Priority")}
        value={priority}
        onChange={setPriority}
        options={[
          { value: "high", label: "High" },
          { value: "normal", label: "Normal" },
          { value: "low", label: "Low" },
        ]}
      />
      <Button size="small" variant="primary" type="submit" disabled={busy || !title.trim() || moved}>
        Save
      </Button>
      <Button size="small" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
      {moved && (
        <p role="alert">
          {tx`${nameOf(card)} changed while you were writing. It is now “${titleBeside(card)}”.`}{" "}
          <button type="button" className={styles.link} onClick={() => setRead(card)}>
            {tx("Keep Mine")}
          </button>
        </p>
      )}
    </form>
  );
}

function Agreement({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { plan, delegation } = factory;
  const [open, setOpen] = useState(false);
  const rows: [string, readonly string[]][] = [
    [tx("First working version"), [plan.firstWorking]],
    [tx("Riskiest part"), [plan.riskiest]],
    [tx("Later"), plan.later],
    [tx("Out of scope"), plan.outOfScope],
    [tx("Only you decide"), delegation.alwaysAsk],
  ];
  return (
    <section>
      <button type="button" className={styles.fold} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        {tx("The agreement")}
      </button>
      {open && (
        <>
          <dl className={styles.agreement}>
            {rows
              .filter(([, lines]) => lines.some(Boolean))
              .map(([name, lines]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{withNames(lines.join(" · "))}</dd>
                </div>
              ))}
          </dl>
          {plan.text && <p className={styles.text}>{withNames(plan.text)}</p>}
          {!isFixed(factory) && (
            <p className={styles.offers}>
              <button type="button" className={styles.link} onClick={() => editPlan(factory.projectId, plan)}>
                {tx("Edit the Plan")}
              </button>
              <button type="button" className={styles.link} onClick={() => writeToLead(null, tx("About the plan: "))}>
                {tx("Ask the Lead to Change It")}
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
