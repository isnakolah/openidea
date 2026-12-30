/** The limits page: what is in use, who uses it, what it cost by task and by day, and the record. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { t, useTx } from "@/platform/i18n";
import type { CleanupLine, CleanupReceipt, FactorySnapshot, UsageDay, UsageKind, UsageRecord } from "@/platform/ipc";
import { Button, Checkbox, CountText, Dialog, EmptyState, Fold, Icon, Spinner, T, tooltipAttrs } from "@/ui";
import { factoryClient } from "../client";
import { bytes, clock, day, daysAgo, dollars, money, now, useNow, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { taskName, withNames, withoutName } from "../shared/names";
import { LinkedText, Tag } from "../shared/ui";
import { useFactory } from "../store";
import { openTaskSubView } from "../task/taskViews";
import { Changed, toProblem } from "./Changed";
import { keepDraft, leaveDraft, limitsChanged, useDrafts, type LimitsForm } from "./drafts";
import { registerSection } from "./FactoryView";
import { land } from "./land";
import { LimitRequest } from "./LimitRequest";
import { countsAgents, limitsCount, limitsTip, splitOf, tenth, withoutAgents } from "./limitRows";
import { consequences, dateOf, draftOf, partsShown, readLimits, receipts, waitingNow, weekday } from "./limits";
import { LimitsTable, type LimitsEdit } from "./LimitsTable";
import { readOnly } from "./healthNumbers";
import { limitsWithTheirs, mergeLimits } from "./merge";
import { aboutPart, PartName } from "./PartName";
import { GridTable, LinkButton, PageHead, Problem, Section } from "./parts";
import { Reason } from "./PathText";
import { groupRecord, type RecordGroup } from "./record";
import { keyTip, useRowKeys } from "./rowKeys";
import { discardLimits, leaveLimits, saveLimits } from "./saving";
import { change, openSection, useManage, useSection } from "./state";
import { modelName, ROLES } from "./team";
import { WaitingStarts } from "./WaitingStarts";
import styles from "./manage.module.css";
import page from "./Usage.module.css";

/** The same table where the limits are only read: in the settings. */
export const Meters = ({ factory }: { factory: FactorySnapshot }) => <LimitsTable factory={factory} />;

/** A part of the page under its own heading. */
function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const tx = useTx();
  return (
    <section aria-label={tx(title)} className={page.part}>
      <header>
        <h2>{tx(title)}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

const End = ({ children }: { children: string }) => {
  const tx = useTx();
  return <span data-end="">{tx(children)}</span>;
};

const Empty = ({ children }: { children: string }) => (
  <p className={page.empty}>
    <T>{children}</T>
  </p>
);

function Uses({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { usage, title } = factory;
  const { shown, rest } = partsShown(usage.parts ?? []);
  const cell = (value: string | null) => (
    <span role="cell" data-end="">
      {value === null ? <span aria-label={tx("Not measured yet")}>–</span> : <CountText value={value} />}
    </span>
  );
  const cells = (cores: number | null, memory: number | null, disk: number | null) => (
    <>
      {cell(cores === null ? null : String(tenth(cores)))}
      {cell(memory === null ? null : tx`${tenth(memory)} GB`)}
      {cell(disk === null ? null : tx`${tenth(disk)} GB`)}
    </>
  );
  const [cores, memory, disk] = [splitOf(usage, "cpuCores"), splitOf(usage, "memoryGb"), splitOf(usage, "diskGb")];
  const places = shown
    .filter((p) => p.place !== "ide")
    .map((part, i) => ({ part, id: `${part.place}:${part.name}:${i}` }));
  const keys = useRowKeys(["ide", "project", ...places.map((p) => p.id), ...(rest.length > 0 ? ["rest"] : [])]);
  const top = (icon: string, name: string, what: string, of: "ide" | "project") => (
    <div role="row" className={page.whole} {...keys(of)} {...keyTip(`${name}\n${what}`)}>
      <span role="cell">
        <span className={page.place}>
          <Icon name={icon} size={14} />
          <b>{name}</b>
          <span>{what}</span>
        </span>
      </span>
      {cells(cores?.[of] ?? null, memory?.[of] ?? null, disk?.[of] ?? null)}
    </div>
  );
  // Without its own numbers for them, the host counts the agents where they work.
  const agents = countsAgents(usage);
  const sum = (of: (part: (typeof rest)[number]) => number | null) => rest.reduce((n, p) => n + (of(p) ?? 0), 0);
  return (
    <Part
      title="What uses it"
      action={
        factory.external === "none" && (
          <Button
            size="small"
            {...keyTip(tx("Give back the disk of build caches and finished work"))}
            onClick={(e) => {
              // WebKit doesn't focus a clicked button, and the dialog gives the focus back to where it was.
              e.currentTarget.focus();
              useManage.setState({ cleaning: true });
            }}
          >
            Clean Up…
          </Button>
        )
      }
    >
      {shown.length === 0 ? (
        <Empty>Not measured yet</Empty>
      ) : (
        <GridTable
          label="What uses it"
          className={page.table}
          columns="minmax(0, 1fr) 36px 50px 50px"
          head={["Where", <End key="c">Cores</End>, <End key="m">Memory</End>, <End key="d">Disk</End>]}
        >
          {top("window", "OpenIDEA", agents ? tx("editor, servers, agents") : tx("editor, servers"), "ide")}
          {top("folder", title, agents ? tx("builds, tests, runs") : tx("agents, builds, tests, runs"), "project")}
          {places.map(({ part, id }) => (
            <div
              role="row"
              key={id}
              className={page.under}
              {...keys(id)}
              {...keyTip(aboutPart(part, factory.cards.find((c) => c.id === part.task)?.title, tx))}
            >
              <span role="cell">
                <PartName part={part} />
              </span>
              {cells(withoutAgents(part, "cpuCores"), withoutAgents(part, "memoryGb"), part.diskGb)}
            </div>
          ))}
          {rest.length > 0 && (
            <div role="row" className={page.under} {...keys("rest")}>
              <span role="cell">{rest.length === 1 ? tx("1 more worktree") : tx`${rest.length} more worktrees`}</span>
              {cells(
                sum((p) => withoutAgents(p, "cpuCores")),
                sum((p) => withoutAgents(p, "memoryGb")),
                sum((p) => p.diskGb),
              )}
            </div>
          )}
        </GridTable>
      )}
    </Part>
  );
}

/** What the cost depends on, beside it. What each role cost stands in Health. */
function Models({ team }: Pick<FactorySnapshot, "team">) {
  const tx = useTx();
  if (team.length === 0) return null;
  const all = team
    .map((r) => tx`${tx(ROLES[r.role])}: ${r.model ? modelName(r.model) : tx("Chosen by the Lead")}`)
    .join(" · ");
  return (
    <p className={page.models}>
      <span>{all}</span>
      <LinkButton onClick={() => void openSection("team")}>
        <T>Choose the Models</T>
      </LinkButton>
      <LinkButton onClick={() => void openSection("health")}>
        <T>Spend by role</T>
      </LinkButton>
    </p>
  );
}

function Finished({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { byTask, suggestion } = factory.usage;
  const done = byTask.filter((task) => task.done);
  const open = byTask.flatMap(({ task, usd, done: over }) => (over || usd === null ? [] : [{ ref: `#${task}`, usd }]));
  const versionOf = new Map(factory.cards.map((c) => [c.id, c.version]));
  const estimate = suggestion ?? open.map(({ ref, usd }) => tx`${ref}: about ${dollars(usd)}`).join(" · ");
  return (
    <Part title="Finished tasks">
      {done.length === 0 ? (
        <Empty>No task is finished yet.</Empty>
      ) : (
        <GridTable
          label="Cost of finished tasks"
          className={page.table}
          columns="minmax(0, 1fr) 46px 60px"
          head={["Task", <End key="v">Version</End>, <End key="c">Cost</End>]}
        >
          {done.map(({ task, title, usd, estimate: atLeast }) => (
            <div role="row" key={task}>
              <span role="cell">
                <button
                  type="button"
                  className={page.task}
                  onClick={() => void openTaskSubView(task, "usage")}
                  {...keyTip(
                    [
                      tx("Show what used the tokens and the time"),
                      usd === null ? tx("An agent did not report its cost") : atLeast && tx`At least ${money(usd)}`,
                    ]
                      .filter(Boolean)
                      .join("\n"),
                  )}
                >
                  <code>{taskName(task, factory)}</code> {withoutName(taskName(task, factory), title) || title}
                </button>
              </span>
              <span role="cell" data-end="" className={page.quiet}>
                {versionOf.get(task) ?? ""}
              </span>
              {usd === null ? (
                <span
                  role="cell"
                  data-end=""
                  className={page.quiet}
                  {...tooltipAttrs("An agent did not report its cost")}
                >
                  {tx("Unknown")}
                </span>
              ) : (
                <span
                  role="cell"
                  data-end=""
                  {...tooltipAttrs(atLeast ? tx`At least ${money(usd)}` : undefined, undefined, true)}
                >
                  {atLeast ? `≥ ${money(usd)}` : money(usd)}
                </span>
              )}
            </div>
          ))}
        </GridTable>
      )}
      {estimate && (
        <p className={page.estimate}>
          <Tag tone="quiet">Estimate</Tag>
          <span>
            <LinkedText>{estimate}</LinkedText>
          </span>
        </p>
      )}
      <Models team={factory.team} />
    </Part>
  );
}

const noon = (date: string) => new Date(`${date}T12:00`).getTime();

/** The last seven days, today first; none from before the record began. */
function lastDays(days: readonly UsageDay[], nowMs: number): UsageDay[] {
  const known = new Map(days.map((d) => [d.day, d]));
  const began = days.reduce((first, d) => (d.day < first ? d.day : first), dateOf(nowMs));
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(nowMs);
    date.setDate(date.getDate() - i);
    const name = dateOf(date.getTime());
    return known.get(name) ?? { day: name, usd: 0, peakCpu: 0, peakMemoryGb: 0, peakDiskGb: 0 };
  }).filter((d) => d.day >= began);
}

function Days({ days }: { days: readonly UsageDay[] }) {
  const tx = useTx();
  const shown = lastDays(days, useNow());
  const most = Math.max(...shown.map((d) => d.usd), 0.01);
  const id = useId();
  const keys = useRowKeys(shown.map((d) => d.day));
  const wholeOf = (d: UsageDay) => {
    const at = noon(d.day);
    const [cores, memory, disk] = [tenth(d.peakCpu), tenth(d.peakMemoryGb), tenth(d.peakDiskGb)];
    const peaks = tx`At most ${cores} cores, ${memory} GB of memory and ${disk} GB of disk`;
    return `${weekday(at)}, ${day(at)}: ${money(d.usd)}\n${peaks}`;
  };
  if (days.length === 0) return <Empty>The first day is written when the first task has run.</Empty>;
  return (
    <>
      <GridTable
        label="Use by day"
        className={clsx(page.table, page.days)}
        names={["day", "bar", "spend", "cores", "memory", "disk"]}
        columns="40px minmax(40px, 1fr) 56px 40px 50px 50px"
        head={[
          "Day",
          "",
          <End key="s">Spend</End>,
          <End key="c">Cores</End>,
          <End key="m">Memory</End>,
          <End key="d">Disk</End>,
        ]}
      >
        {shown.map((d) => {
          const at = noon(d.day);
          const today = daysAgo(at) === 0;
          const [cores, memory, disk] = [tenth(d.peakCpu), tenth(d.peakMemoryGb), tenth(d.peakDiskGb)];
          return (
            <div
              role="row"
              key={d.day}
              data-today={today ? "" : undefined}
              aria-describedby={`${id}-${d.day}`}
              {...keys(d.day)}
              {...tooltipAttrs(wholeOf(d), undefined, true)}
            >
              <span role="cell" data-col="day">
                {today ? tx("Today") : weekday(at)}
              </span>
              <span role="cell" data-col="bar">
                <span className={page.dayBar} aria-hidden="true">
                  <i style={{ transform: `translateX(${(d.usd / most) * 100 - 100}%)` }} />
                </span>
              </span>
              <span role="cell" data-col="spend" data-end="">
                <CountText value={money(d.usd)} />
              </span>
              <span role="cell" data-col="cores" data-end="" className={page.quiet}>
                {cores}
              </span>
              <span role="cell" data-col="memory" data-end="" className={page.quiet}>{tx`${memory} GB`}</span>
              <span role="cell" data-col="disk" data-end="" className={page.quiet}>{tx`${disk} GB`}</span>
            </div>
          );
        })}
      </GridTable>
      <div hidden>
        {shown.map((d) => (
          <span key={d.day} id={`${id}-${d.day}`}>
            {wholeOf(d)}
          </span>
        ))}
      </div>
    </>
  );
}

const KINDS: Record<UsageKind, string> = {
  wait: "hourglass",
  cleanup: "trash",
  limitReached: "warning",
  limitChanged: "edit",
  peak: "gauge",
  start: "run",
};

/** "14:31" of today, "Tue" of this week, else "12 Dec". */
function recordTime(ms: number): string {
  const ago = daysAgo(ms);
  return ago === 0 ? clock(ms) : ago < 7 ? weekday(ms) : day(ms);
}

interface RecordLineProps {
  group: RecordGroup;
  /** Of the rows: a cut line is whole in its tooltip. */
  keys: ReturnType<ReturnType<typeof useRowKeys>>;
}

function RecordLine({ group, keys }: RecordLineProps) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [first] = group.lines as [UsageRecord, ...UsageRecord[]];
  const n = group.lines.length;
  const lineKeys = useRowKeys(group.lines.map((_, i) => String(i)));
  const freed = group.bytes === null ? null : bytes(group.bytes);
  const times = n > 1 ? t("factory.limits.times", { count: n }) : null;
  const end = freed && times ? tx`${freed}, ${times}` : (freed ?? times);
  const line = (text: ReactNode) => (
    <>
      <time dateTime={new Date(first.atMs).toISOString()}>{recordTime(first.atMs)}</time>
      <Icon name={KINDS[first.kind]} size={14} />
      <span className={page.text}>{text}</span>
      {end && <span className={page.end}>{end}</span>}
    </>
  );
  if (n === 1)
    return (
      <li data-kind={first.kind} {...keys}>
        <div>{line(<LinkedText>{first.text}</LinkedText>)}</div>
      </li>
    );
  return (
    <li data-kind={first.kind}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} {...keys}>
        {line(group.title ? tx(group.title) : withNames(worded(first.text)))}
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
      </button>
      <Fold open={open}>
        <ul data-rows="" className={page.lines}>
          {group.lines.map((l, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- a line has no id
            <li key={i} {...lineKeys(String(i))}>
              <time dateTime={new Date(l.atMs).toISOString()}>{clock(l.atMs)}</time>
              <span className={page.text}>
                <LinkedText>{l.text}</LinkedText>
              </span>
              {l.bytes !== null && <span className={page.end}>{bytes(l.bytes)}</span>}
            </li>
          ))}
        </ul>
      </Fold>
    </li>
  );
}

function RecordList({ record }: { record: readonly UsageRecord[] }) {
  // "Today" ends while the page is open.
  useNow();
  const groups = useMemo(() => groupRecord(record), [record]);
  const keys = useRowKeys(groups.map((g) => g.key));
  return (
    <Part title="Record">
      {groups.length === 0 ? (
        <Empty>Nothing yet. Waits, peaks, cleanups and changed limits are written here.</Empty>
      ) : (
        <ul data-rows="" className={page.record}>
          {groups.map((group) => (
            <RecordLine key={group.key} group={group} keys={keys(group.key)} />
          ))}
        </ul>
      )}
    </Part>
  );
}

function Lost({ title, icon, lines }: { title: string; icon: string; lines: readonly CleanupLine[] }) {
  if (lines.length === 0) return null;
  return (
    <Section title={title}>
      <ul className={styles.rows}>
        {lines.map((l) => (
          <li key={`${l.what}:${l.why}`}>
            <Icon name={icon} size={14} />
            <span className={styles.what}>{withNames(worded(l.what))}</span>
            <span className={styles.why}>
              <Reason>{l.why}</Reason>
            </span>
            {l.bytes !== null && <span className={styles.muted}>{bytes(l.bytes)}</span>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Receipt({ receipt }: { receipt: CleanupReceipt }) {
  const tx = useTx();
  return (
    <article className={styles.receipt} aria-label={tx`Cleanup, ${when(receipt.atMs)}`}>
      <p>
        <b>{tx`Cleanup, ${when(receipt.atMs)}`}</b>{" "}
        <span className={styles.muted}>{tx`${bytes(receipt.freedBytes)} freed`}</span>
      </p>
      <Lost title="Reclaimed" icon="trash" lines={receipt.reclaimed} />
      <Lost title="Kept" icon="check" lines={receipt.kept} />
      <Lost title="Left alone" icon="lock" lines={receipt.leftAlone} />
    </article>
  );
}

interface Form extends LimitsEdit {
  /** It can't be saved as it stands. */
  wrong: boolean;
  /** It is what was left here earlier. */
  left: boolean;
  /** What somebody else changed too. */
  changed: ReactNode;
}

/** The limits while they are fields. */
function useForm(factory: FactorySnapshot, editing: boolean): Form | null {
  const tx = useTx();
  const kept = useDrafts((drafts) => drafts.limits);
  useEffect(() => () => leaveDraft("limits"), []);
  if (!editing && !kept) return null;
  const { limits } = factory;
  const form: LimitsForm = kept
    ? mergeLimits(kept, limits)
    : { base: limits, draft: draftOf(limits), refused: false, both: [], left: false };
  const { base, draft, refused, both, left } = form;
  const { limits: read, errors } = readLimits(draft, base, now(), factory.host);
  const before = consequences(base, factory.usage);
  const keep = (over: Partial<LimitsForm>) => keepDraft("limits", { ...form, ...over });
  return {
    draft,
    errors,
    effects: [
      ...(refused ? [tx("This was not saved. Your changes are still here.")] : []),
      ...(read ? consequences(read, factory.usage).filter((line) => !before.includes(line)) : []),
    ],
    type: (field, value) => keep({ draft: { ...draft, [field]: value }, refused: false }),
    wrong: read === null || both.length > 0,
    left: left && limitsChanged(form),
    changed: both.length > 0 && (
      <Changed
        said={both.map((b) => b.said)}
        onMine={() => keep({ both: [] })}
        onTheirs={() => keep({ both: [], draft: limitsWithTheirs(form) })}
      />
    ),
  };
}

function LimitsPage() {
  const factory = useFactory((s) => s.factory);
  return factory ? <Limits factory={factory} /> : null;
}

function Limits({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { usage } = factory;
  const mine = factory.external === "none";
  const asked = useSection((s) => s.editing === "limits") && mine;
  const form = useForm(factory, asked);
  const editing = form !== null;
  const part = useSection((s) => s.part);
  const details = useFactory((s) => s.details);
  const written = useMemo(() => receipts(details), [details]);
  const root = useRef<HTMLDivElement>(null);
  const byDay = useRef<HTMLDivElement>(null);
  const edited = useRef(false);

  useEffect(() => {
    if (editing) {
      edited.current = true;
      // Who only came back to the section goes on from its entry in the list.
      if (useSection.getState().editing !== "limits") return;
      land(root.current?.querySelector("input") ?? null, (el) => {
        el.focus({ preventScroll: true });
        (el as HTMLInputElement).select();
      });
    } else if (edited.current) {
      edited.current = false;
      // The field or the button that had the focus is gone; somewhere else it stays.
      if (document.activeElement === document.body)
        root.current?.querySelector<HTMLElement>("[data-edit-limits]")?.focus({ preventScroll: true });
    }
  }, [editing]);

  useEffect(() => {
    if (part !== "days") return;
    useSection.setState({ part: null });
    byDay.current?.scrollIntoView({ block: "start" });
    land(byDay.current);
  }, [part]);

  const save = () => {
    if (form?.wrong) toProblem(root.current);
    else void saveLimits();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys of an open menu bubble here too, though it stands elsewhere in the document.
    if (!form || e.nativeEvent.isComposing || !e.currentTarget.contains(e.target as Node)) return;
    if (e.key === "Escape") void leaveLimits();
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || e.target instanceof HTMLInputElement)) save();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={root} className={page.limits} data-fields="" onKeyDown={onKeyDown}>
      <PageHead
        title="Limits and use"
        fact="New starts wait at a limit. Nothing that runs is stopped, but a quick task asks at its own."
      >
        {form ? (
          <>
            <Button
              key="cancel"
              size="small"
              {...keyTip(form.left ? tx("Discard  Esc") : tx("Cancel  Esc"))}
              onClick={discardLimits}
            >
              {form.left ? "Discard" : "Cancel"}
            </Button>
            <Button
              key="save"
              size="small"
              variant="primary"
              className={page.save}
              data-save=""
              {...keyTip(tx("Save  ↵"))}
              aria-disabled={form.wrong}
              disabled={readOnly(factory)}
              onClick={save}
            >
              Save
            </Button>
          </>
        ) : (
          mine &&
          factory.host.connected && (
            <Button
              key="edit"
              size="small"
              data-edit-limits=""
              {...keyTip(tx("Change the limits, here"))}
              onClick={() => useSection.setState({ editing: "limits" })}
            >
              Edit
            </Button>
          )
        )}
      </PageHead>
      {form?.changed}
      {factory.decisions
        .filter((d) => d.kind === "limit" && d.state === "waiting")
        .map((d) => (
          <LimitRequest
            key={d.id}
            decision={d}
            revision={factory.revision}
            cleanUp={(e) => {
              e.currentTarget.focus();
              useManage.setState({ cleaning: true });
            }}
          />
        ))}
      <LimitsTable factory={factory} edit={form} />
      <WaitingStarts factory={factory} starts={waitingNow(usage)} />
      <div className={page.columns}>
        <div>
          <Uses factory={factory} />
          <Finished factory={factory} />
        </div>
        <div>
          <div ref={byDay} className={page.landing} role="group" aria-label={tx("By Day and Task")} tabIndex={-1}>
            <Part title="By day">
              <Days days={usage.days} />
            </Part>
          </div>
          <RecordList record={usage.record} />
        </div>
      </div>
      {written.length > 0 && (
        <Part title="Where the cleaned-up things went">
          {written.map(({ task, receipt }) => (
            <Receipt key={`${task}:${receipt.atMs}`} receipt={receipt} />
          ))}
        </Part>
      )}
    </div>
  );
}

/** The section of the Factory view. */
export const registerLimits = (): void =>
  registerSection("limits", { render: () => <LimitsPage />, count: limitsCount, tip: limitsTip });

/** What a cleanup would take, before it takes anything. */
export function CleanupDialog({ factory, onClose: close }: { factory: FactorySnapshot; onClose: () => void }) {
  const tx = useTx();
  const { revision } = factory;
  // Of one revision only: work that ended or began meanwhile changes what can go.
  const [looked, setLooked] = useState<{ at: number; preview?: CleanupReceipt; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [oldSaved, setOldSaved] = useState(false);
  useEffect(() => {
    let left = false;
    factoryClient()
      .cleanupPreview()
      .then(
        (preview) => !left && setLooked({ at: revision, preview }),
        (e: unknown) => !left && setLooked({ at: revision, error: e instanceof Error ? e.message : String(e) }),
      );
    return () => void (left = true);
  }, [revision]);
  const { preview = null, error = null } = looked?.at === revision ? looked : {};
  const offered = preview?.oldSavedBytes ?? null;
  // Never without its choice in sight.
  const also = oldSaved && offered !== null;
  const frees = (preview?.freedBytes ?? 0) + (also ? offered : 0);
  const some = preview !== null && (preview.reclaimed.length > 0 || also);
  const clean = async () => {
    if (busy) return;
    setBusy(true);
    if (await change(also ? { type: "cleanUp", oldSaved: true } : { type: "cleanUp" }).catch(() => false)) close();
    else setBusy(false);
  };
  return (
    <Dialog
      open
      title="Clean up finished work?"
      width={560}
      onClose={close}
      buttons={[
        { label: "Cancel", role: "cancel", autoFocus: true },
        {
          label: some && frees > 0 ? tx`Clean Up ${bytes(frees)} Now` : "Clean Up Now",
          role: "default",
          disabled: !some,
          onClick: () => void clean(),
        },
      ]}
    >
      <div className={styles.form}>
        {error ? (
          <Problem>{error}</Problem>
        ) : !preview ? (
          <EmptyState title="Measuring what can go…">
            <Spinner size={14} />
          </EmptyState>
        ) : (
          <>
            {preview.reclaimed.length > 0 ? (
              <Lost title="Can go" icon="trash" lines={preview.reclaimed} />
            ) : (
              <p>
                <T>Nothing can go now.</T>
              </p>
            )}
            <Lost title="Stays" icon="check" lines={preview.kept} />
            <Lost title="Left alone" icon="lock" lines={preview.leftAlone} />
            {offered !== null && (
              <Checkbox
                checked={oldSaved}
                disabled={busy}
                onChange={setOldSaved}
                label={tx`Also remove saved uncommitted files older than 30 days (${bytes(offered)})`}
              />
            )}
            <p className={styles.muted}>
              <T>Versions, proof and conversations are always kept. A receipt lists what went.</T>
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}
