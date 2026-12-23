/** What the computer, the plan and the money still give, over the ring in the status bar. */
import { Fragment, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import clsx from "clsx";
import { t, useTx } from "@/platform/i18n";
import type { CleanupReceipt, Decision, FactorySnapshot, UsagePart } from "@/platform/ipc";
import { Button, Icon, IconButton, Input, Popup, T, tooltipAttrs, type PopupAnchor } from "@/ui";
import { factoryClient } from "../client";
import { answerDecision, declining, inOrder, wantsWords } from "../shared/decide";
import { bytes, clock, day, dollars, money, now, useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { RoleFace } from "../shared/RoleFace";
import { LinkedText } from "../shared/ui";
import {
  consequences,
  draftOf,
  limitsRing,
  meterRows,
  partsShown,
  placesOf,
  planRows,
  queueText,
  readLimits,
  reasonOf,
  shareOf,
  spendNow,
  toneOf,
  type Field,
  type Tone,
} from "./limits";
import { LinkButton } from "./parts";
import { change, editNow, openSection, showPopup } from "./state";
import { CleanupDialog } from "./Usage";
import styles from "./limits.module.css";

const close = () => showPopup(null);

/** Something else takes the popup's place; what closes later finds the focus on the ring. */
function leave(open: () => unknown) {
  limitsRing.current?.focus({ preventScroll: true });
  close();
  void open();
}

/** The question a full disk makes; its id names the limit it is about. */
const isAboutDisk = (d: Pick<Decision, "id" | "kind">) => d.kind === "limit" && d.id.startsWith("limit-disk-");

/** What a cleanup would free now; `null` while that is not known. */
function useReclaimable(asked: boolean, revision: number): CleanupReceipt | null {
  const [preview, setPreview] = useState<CleanupReceipt | null>(null);
  useEffect(() => {
    if (!asked) return;
    let left = false;
    // Without an answer the button is not offered; "Clean Up…" says why.
    factoryClient()
      .cleanupPreview()
      .then(
        (p) => !left && setPreview(p),
        () => !left && setPreview(null),
      );
    return () => void (left = true);
  }, [asked, revision]);
  return asked ? preview : null;
}

/** Opens a dialog and leaves the focus on what opened it: WebKit doesn't focus a clicked button. */
type OpenDialog = (e: MouseEvent<HTMLElement>) => void;

interface LimitRequestProps {
  decision: Decision;
  revision: number;
  cleanUp: OpenDialog;
}

function LimitRequest({ decision, revision, cleanUp }: LimitRequestProps) {
  const tx = useTx();
  const no = declining(decision.options);
  const free = useReclaimable(isAboutDisk(decision), revision)?.freedBytes ?? 0;
  return (
    <section className={styles.ask} aria-label={worded(decision.question)}>
      <h3>{worded(decision.question)}</h3>
      {decision.why && (
        <p>
          <LinkedText>{decision.why}</LinkedText>
        </p>
      )}
      {decision.recommendation && (
        <p>
          <b>{tx("The Lead suggests:")}</b> <LinkedText>{decision.recommendation}</LinkedText>
        </p>
      )}
      {decision.impact.map((line) => (
        <p key={line} className={styles.quiet}>
          <LinkedText>{line}</LinkedText>
        </p>
      ))}
      <div className={styles.answers}>
        {free > 0 && (
          <Button size="small" variant="primary" onClick={cleanUp}>
            {tx`Clean Up ${bytes(free)} Now…`}
          </Button>
        )}
        {inOrder(decision.options)
          .filter((o) => !wantsWords(o))
          .map((o) => (
            <Button
              key={o.id}
              size="small"
              variant={o.recommended && free === 0 ? "primary" : o === no ? "ghost" : "secondary"}
              title={o.detail ?? undefined}
              onClick={() => void answerDecision(decision, o.id, null)}
            >
              {o.label}
            </Button>
          ))}
      </div>
    </section>
  );
}

const width = (percent: number) => `${Math.min(100, Math.max(0, percent))}%`;

interface BarProps {
  percent: number;
  /** Kept for running tasks beyond what they use. */
  held?: number;
  /** The most of today, or where an even pace would be. */
  mark?: number | null;
  /** The mark is a pace, which is quieter than a peak. */
  pace?: boolean;
  tone?: Tone;
}

/** The numbers beside it say the same in words. */
function Bar({ percent, held = 0, mark = null, pace, tone = "ok" }: BarProps) {
  return (
    <span className={styles.bar} data-tone={tone} aria-hidden="true">
      <i className={styles.used} style={{ width: width(percent) }} />
      {held > 0 && <i className={styles.reserved} style={{ width: width(Math.min(held, 100 - percent)) }} />}
      {mark !== null && <i className={styles.mark} data-pace={pace ? "" : undefined} style={{ left: width(mark) }} />}
    </span>
  );
}

interface LimitProps {
  factory: FactorySnapshot;
  field: Exclude<Field, "review">;
  name: string;
  value: string;
  tip: string;
  unit?: string;
}

/** The number of a limit: a button that turns into the field of the limit, and what to say below it. */
function useLimit({ factory, field, name, value, tip, unit }: LimitProps): { control: ReactNode; note: ReactNode } {
  const tx = useTx();
  const id = useId();
  const { limits, host } = factory;
  const [draft, setDraft] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const saving = useRef(false);
  const refocus = useRef(false);
  const label = tx(name);

  const end = (focus: boolean) => {
    refocus.current = focus;
    setDraft(null);
    setRefused(false);
  };
  const read = draft === null ? null : readLimits({ ...draftOf(limits), [field]: draft }, limits, now(), host);
  const save = async (focus: boolean) => {
    if (!read || saving.current) return;
    const { limits: wanted } = read;
    // Left with something that is no limit: nothing was changed.
    if (!wanted) return focus ? undefined : end(false);
    if (wanted[field] === limits[field]) return end(focus);
    saving.current = true;
    const saved = await change({ type: "setLimits", limits: wanted });
    saving.current = false;
    if (saved) end(focus);
    else setRefused(true);
  };
  const effect = read?.limits && read.limits[field] !== limits[field] ? consequences(read.limits, factory.usage) : [];
  const problem = refused ? tx("This was not saved. Your changes are still here.") : (read?.errors[field] ?? null);
  const said = problem ?? effect.find((line) => line.startsWith(label)) ?? null;

  const control =
    draft === null ? (
      <button
        type="button"
        ref={(el) => {
          if (!el || !refocus.current) return;
          refocus.current = false;
          el.focus();
        }}
        className={styles.value}
        aria-label={tx`${label}: ${value}. Change the limit`}
        onClick={() => setDraft(draftOf(limits)[field])}
        {...tooltipAttrs(`${tip}\n${tx("Click to change the limit")}`, undefined, true)}
      >
        {value}
      </button>
    ) : (
      <span className={styles.edit}>
        {field === "spendUsd" && <span>$</span>}
        <Input
          autoFocus
          autoSelect
          inputMode="decimal"
          aria-label={tx`Limit: ${label}`}
          aria-describedby={said ? id : undefined}
          aria-invalid={problem !== null}
          value={draft}
          invalid={problem !== null}
          placeholder={field === "builders" || field === "testers" ? undefined : tx("No limit")}
          onChange={(e) => {
            setDraft(e.target.value);
            setRefused(false);
          }}
          onBlur={() => void save(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              void save(true);
            } else if (e.key === "Escape") {
              // Only the field: the popup stays.
              e.stopPropagation();
              e.preventDefault();
              end(true);
            }
          }}
        />
        {unit && <span>{unit}</span>}
      </span>
    );
  const note = said && (
    <p id={id} className={styles.note} role={problem ? "alert" : "status"} data-refused={problem ? "" : undefined}>
      {said}
    </p>
  );
  return { control, note };
}

/** A limit with its use. Without a limit there is nothing to fill. */
function LimitRow({ bar, ...limit }: LimitProps & { bar?: BarProps }) {
  const tx = useTx();
  const { control, note } = useLimit(limit);
  return (
    <>
      <div className={styles.row} {...tooltipAttrs(limit.tip, undefined, true)}>
        <span className={styles.name}>{tx(limit.name)}</span>
        {bar ? <Bar {...bar} /> : <span className={styles.grow} />}
        {control}
      </div>
      {note}
    </>
  );
}

const UNITS: Record<string, string | undefined> = { cpuCores: "cores", memoryGb: "GB", diskGb: "GB" };

/** The processor, the memory and the disk, and the places in the team when none is free. */
function Machine({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { usage, host } = factory;
  const places = placesOf(factory);
  // One that was full when the popup opened stays, so that its raised limit is seen.
  const [full] = useState(() => places.filter((p) => p.used >= p.most).map((p) => p.id));
  return (
    <>
      {meterRows(usage, host)
        .filter((row) => row.id !== "spendUsd")
        .map(({ id, name, meter, use, more, held }) => {
          const share = (n: number) => shareOf(n, meter.limit);
          const percent = share(meter.used);
          return (
            <LimitRow
              key={id}
              factory={factory}
              field={id}
              name={name}
              value={use}
              tip={`${more}\n${held}`}
              unit={tx(UNITS[id])}
              bar={
                meter.limit === null
                  ? undefined
                  : {
                      percent,
                      held: share(meter.reserved - meter.used),
                      mark: share(meter.peak),
                      tone: toneOf(percent),
                    }
              }
            />
          );
        })}
      {places
        .filter((p) => p.used >= p.most || full.includes(p.id))
        .map(({ id, name, used, most }) => {
          const percent = shareOf(used, most);
          return (
            <LimitRow
              key={id}
              factory={factory}
              field={id}
              name={name}
              value={tx`${used} of ${most}`}
              tip={tx("How many may work at once. The next task waits for a free place.")}
              bar={{ percent, tone: percent >= 100 ? "full" : "ok" }}
            />
          );
        })}
    </>
  );
}

function Waiting({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const queue = factory.usage.queue ?? [];
  const [first] = queue;
  if (!first) return null;
  const reason = reasonOf(first, factory.usage);
  const names = queueText(queue, factory.cards);
  const n = queue.length;
  return (
    <div className={styles.wait} role="status">
      <Icon name="clock" size={12} />
      {/* A task that is opened from here takes the popup's place, once its link has done so. */}
      <span onClickCapture={(e) => (e.target as Element).closest("button") && setTimeout(close)}>
        <LinkedText>{reason}</LinkedText>{" "}
        <LinkedText>
          {n === 1
            ? tx`1 start waits and goes on by itself: ${names}.`
            : tx`${n} starts wait and go on by themselves: ${names}.`}
        </LinkedText>
      </span>
    </div>
  );
}

/** Who works there and at what. */
function whatOf({ place, member, role, task }: UsagePart, tx: ReturnType<typeof useTx>): string {
  if (place === "ide") return tx("editor, servers, index");
  if (place === "main") return member ? tx("you and the Lead") : tx("you");
  if (role === "builder") return tx("building");
  if (role === "tester") return tx("testing");
  if (role === "reviewer") return tx("review");
  if (role) return tx("at work");
  return task === null ? tx("you") : tx("nobody at work");
}

function PartName({ part, title }: { part: UsagePart; title: string | undefined }) {
  const tx = useTx();
  const { place, role, task } = part;
  const what = whatOf(part, tx);
  const ide = place === "ide";
  const person = place === "main" || (role === null && task === null);
  // The main checkout is known by that name; its folder has the project's.
  const name = place === "main" ? "main" : part.name;
  const about = task === null ? null : `#${task}${title ? ` ${title}` : ""}`;
  const whole = [place === "main" ? tx`${part.name}, the main checkout` : name, about, what].filter(Boolean).join("\n");
  return (
    <span {...tooltipAttrs(whole, undefined, true)}>
      <span className={styles.face}>
        {ide ? (
          <Icon name="window" size={14} />
        ) : person ? (
          <RoleFace role="person" size={16} />
        ) : (
          role && <RoleFace role={role} size={16} />
        )}
      </span>
      {ide ? <span>{name}</span> : <code>{name}</code>}
      <span className={styles.what}>{what}</span>
    </span>
  );
}

const cell = (n: number) => String(Math.round(n * 10) / 10);

function Parts({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { parts = [] } = factory.usage;
  if (parts.length === 0) return null;
  const { shown, rest } = partsShown(parts);
  const sum = (of: (p: UsagePart) => number) => rest.reduce((n, p) => n + of(p), 0);
  const numbers = (cores: number, memory: number, disk: number | null) => (
    <>
      <td>{cell(cores)}</td>
      <td>{tx`${cell(memory)} GB`}</td>
      <td>{disk === null ? <span aria-label={tx("Not measured yet")}>–</span> : tx`${cell(disk)} GB`}</td>
    </>
  );
  return (
    <table className={styles.parts}>
      <thead>
        <tr>
          <th scope="col">{tx("What uses it")}</th>
          <th scope="col">{tx("Cores")}</th>
          <th scope="col">{tx("Memory")}</th>
          <th scope="col">{tx("Disk")}</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((p, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- two worktrees can have one name
          <tr key={`${p.place}:${p.name}:${i}`}>
            <th scope="row">
              <PartName part={p} title={factory.cards.find((c) => c.id === p.task)?.title} />
            </th>
            {numbers(p.cpuCores, p.memoryGb, p.diskGb)}
          </tr>
        ))}
        {rest.length > 0 && (
          <tr>
            <th scope="row" className={styles.quiet}>
              {rest.length === 1 ? tx("1 more worktree") : tx`${rest.length} more worktrees`}
            </th>
            {numbers(
              sum((p) => p.cpuCores),
              sum((p) => p.memoryGb),
              sum((p) => p.diskGb ?? 0),
            )}
          </tr>
        )}
      </tbody>
    </table>
  );
}

function Plan({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const rows = planRows(factory.usage, useNow());
  const several = new Set(rows.map((r) => r.provider)).size > 1;
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("factory.limits.plan")}>
      {rows.map((r, i) => {
        const pace = r.pace === null ? null : Math.round(r.pace);
        const used = Math.round(r.percent);
        return (
          <Fragment key={r.id}>
            {r.provider !== rows[i - 1]?.provider && (
              <h3
                {...tooltipAttrs(
                  tx("Measured, not enforced: the agents report it, and nothing waits for it."),
                  undefined,
                  true,
                )}
              >
                {several ? tx`Plan of ${r.provider}` : t("factory.limits.plan")}
              </h3>
            )}
            <div
              className={styles.row}
              {...tooltipAttrs(
                pace === null ? tx`${used}% used` : tx`${used}% used. An even pace would be at ${pace}%`,
                undefined,
                true,
              )}
            >
              <span className={styles.name}>{r.name}</span>
              <Bar percent={r.percent} mark={r.pace} pace tone={r.tone} />
              <span className={styles.plan}>
                <b>{used}%</b>
                {r.resets && tx`, resets ${r.resets}`}
              </span>
            </div>
          </Fragment>
        );
      })}
    </section>
  );
}

function Spend({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { usage, limits, host } = factory;
  const spend = spendNow(usage, useNow());
  const row = meterRows(usage, host).find((r) => r.id === "spendUsd")!;
  const most = Math.max(...spend.days.map((d) => d.usd), 0.01);
  const missing =
    spend.missing === 1
      ? tx("At least: 1 task did not report its cost.")
      : spend.missing > 1
        ? tx`At least: ${spend.missing} tasks did not report their cost.`
        : usage.spendUsd.estimate
          ? tx("At least: an agent did not report its cost.")
          : null;
  const percent = shareOf(usage.spendUsd.used, limits.spendUsd);
  const { control, note } = useLimit({
    factory,
    field: "spendUsd",
    name: "Spend",
    value:
      limits.spendUsd === null
        ? tx("no limit is set")
        : tx`${dollars(usage.spendUsd.used)} of ${dollars(limits.spendUsd)} in all`,
    tip: `${row.more}\n${row.held}`,
  });
  return (
    <section aria-label={tx("Spend")}>
      <h3>{tx("Spend")}</h3>
      {limits.spendUsd !== null && (
        <div className={styles.whole}>
          <Bar percent={percent} tone={toneOf(percent)} />
        </div>
      )}
      <div className={styles.spend}>
        <div>
          <span className={styles.today}>
            <strong>{money(spend.today)}</strong> <T>today,</T> {control}
          </span>
          {missing && <small>{missing}</small>}
        </div>
        <div className={styles.days} role="img" aria-label={tx("Spend of the last seven days")}>
          {spend.days.map((d) => (
            <i
              key={d.day}
              style={{ height: `${Math.max(3, (d.usd / most) * 100)}%` }}
              {...tooltipAttrs(`${day(new Date(`${d.day}T12:00`).getTime())}: ${money(d.usd)}`, undefined, true)}
            />
          ))}
        </div>
      </div>
      {note}
      <div className={styles.more}>
        <LinkButton onClick={() => leave(() => openSection("usage", "days"))}>{tx("By Day and Task")}</LinkButton>
      </div>
    </section>
  );
}

const Legend = ({ of, children }: { of: string | undefined; children: ReactNode }) => (
  <span>
    <i className={of} aria-hidden="true" />
    {children}
  </span>
);

export function LimitsPopup({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  // Opened by its action with the status bar hidden, it stands in the window's corner.
  const [anchor] = useState<PopupAnchor>(
    () => limitsRing.current ?? { x: window.innerWidth, y: window.innerHeight - 28 },
  );
  const asks = factory.decisions.filter((d) => d.kind === "limit" && d.state === "waiting");
  const [cleaning, setCleaning] = useState(false);
  const cleanUp: OpenDialog = (e) => {
    e.currentTarget.focus();
    setCleaning(true);
  };
  const readAt = clock(factory.usage.readMs ?? factory.host.asOfMs);
  return (
    <Popup
      open
      anchor={anchor}
      placement="top-end"
      offset={6}
      className={clsx(styles.popup, cleaning && styles.behind)}
      style={{ left: "auto", right: 8 }}
      aria-label={tx("Limits")}
      onClose={(reason) => {
        // A click elsewhere leaves the field being edited, which saves it.
        if (reason === "outside" && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        close();
      }}
    >
      <header>
        <h2>{tx("Limits")}</h2>
        <span
          className={styles.quiet}
          {...tooltipAttrs(tx`For the whole project on ${factory.host.name}, read at ${readAt}`, undefined, true)}
        >
          <T>enforced in every worktree</T>
        </span>
        <span className={styles.grow} />
        <Button size="small" variant="ghost" onClick={() => leave(() => editNow("limits"))}>
          Change…
        </Button>
        <IconButton icon="close" title="Close" onClick={close} />
      </header>
      {asks.map((d) => (
        <LimitRequest key={d.id} decision={d} revision={factory.revision} cleanUp={cleanUp} />
      ))}
      <Machine factory={factory} />
      <div className={styles.legend}>
        <Legend of={styles.used}>{tx("in use")}</Legend>
        <Legend of={styles.reserved}>{tx("reserved")}</Legend>
        <Legend of={styles.mark}>{tx("peak today")}</Legend>
        <span className={styles.grow} />
        <Button size="small" variant="ghost" className={styles.cleanUp} onClick={cleanUp}>
          Clean Up…
        </Button>
      </div>
      <Waiting factory={factory} />
      <hr />
      <Parts factory={factory} />
      <p className={styles.rule}>
        <T>
          Everything the project needs is counted: the IDE with its language servers and index, and in every worktree
          the agents, runs, tests, builds and terminals. At a limit, new starts wait in line. Nothing that runs is
          stopped.
        </T>
      </p>
      <hr />
      <Plan factory={factory} />
      <Spend factory={factory} />
      {cleaning && <CleanupDialog factory={factory} onClose={() => setCleaning(false)} />}
    </Popup>
  );
}
