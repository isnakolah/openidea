/** What the computer, the plan and the money still give, over the ring in the status bar. */
import { Fragment, useId, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot, UsagePart } from "@/platform/ipc";
import { Button, CountText, Icon, IconButton, Input, Popup, T, tooltipAttrs, type PopupAnchor } from "@/ui";
import { clock, day, dollars, money, now, useNow } from "../shared/format";
import { changeLimits } from "./changeLimits";
import { LimitRequest, type OpenDialog } from "./LimitRequest";
import { countsAgents, tenth, withoutAgents } from "./limitRows";
import {
  consequences,
  draftOf,
  limitsRing,
  meterRows,
  partsShown,
  placesOf,
  planRows,
  readLimits,
  shareOf,
  spendNow,
  toneOf,
  waitingNow,
  type Field,
} from "./limits";
import { aboutPart, PartName } from "./PartName";
import { LinkButton } from "./parts";
import { keyTip, useRowKeys } from "./rowKeys";
import { editNow, openSection, showPopup, useManage } from "./state";
import { CleanupDialog } from "./Usage";
import { UseBar, type UseBarProps } from "./UseBar";
import { WaitingStarts } from "./WaitingStarts";
import styles from "./limits.module.css";

const close = () => showPopup(null);

/** Something else takes the popup's place; what closes later finds the focus on what the popup stood at. */
function leave(open: () => unknown) {
  const { anchor } = useManage.getState();
  const back = anchor instanceof HTMLElement && anchor.isConnected ? anchor : limitsRing.current;
  back?.focus({ preventScroll: true });
  close();
  void open();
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
    const saved = await changeLimits(factory, wanted);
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
        {...keyTip(`${tip}\n${tx("Click to change the limit")}`)}
      >
        <CountText value={value} />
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
function LimitRow({ bar, ...limit }: LimitProps & { bar?: UseBarProps }) {
  const tx = useTx();
  const { control, note } = useLimit(limit);
  return (
    <>
      <div className={styles.row} {...tooltipAttrs(limit.tip, undefined, true)}>
        <span className={styles.name}>{tx(limit.name)}</span>
        {bar ? <UseBar {...bar} /> : <span className={styles.grow} />}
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
                      project: percent,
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
              bar={{ project: percent, tone: percent >= 100 ? "full" : "ok" }}
            />
          );
        })}
    </>
  );
}

const cell = (n: number) => String(tenth(n));

function Parts({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { parts = [] } = factory.usage;
  const { shown, rest } = partsShown(parts);
  const places = shown.map((part, i) => ({ part, id: `${part.place}:${part.name}:${i}` }));
  // The host tells the agents from what they build and run: they have a line of their own then.
  const agents = countsAgents(factory.usage);
  const keys = useRowKeys([
    ...places.map((p) => p.id),
    ...(agents ? ["agents"] : []),
    ...(rest.length > 0 ? ["rest"] : []),
  ]);
  if (parts.length === 0) return null;
  const sum = (of: (p: UsagePart) => number | null, among: readonly UsagePart[] = rest) =>
    among.reduce((n, p) => n + (of(p) ?? 0), 0);
  const cores = (p: UsagePart) => withoutAgents(p, "cpuCores") ?? 0;
  const memory = (p: UsagePart) => withoutAgents(p, "memoryGb") ?? 0;
  const numbers = (cpu: number, gb: number, disk: ReactNode) => (
    <>
      <td>
        <CountText value={cell(cpu)} />
      </td>
      <td>
        <CountText value={tx`${cell(gb)} GB`} />
      </td>
      <td>{disk}</td>
    </>
  );
  const diskOf = (gb: number | null) =>
    gb === null ? <span aria-label={tx("Not measured yet")}>–</span> : <CountText value={tx`${cell(gb)} GB`} />;
  return (
    <table data-rows="" className={styles.parts}>
      <thead>
        <tr>
          <th scope="col">{tx("What uses it")}</th>
          <th scope="col">{tx("Cores")}</th>
          <th scope="col">{tx("Memory")}</th>
          <th scope="col">{tx("Disk")}</th>
        </tr>
      </thead>
      <tbody>
        {places.map(({ part: p, id }) => (
          <Fragment key={id}>
            <tr {...keys(id)} {...keyTip(aboutPart(p, factory.cards.find((c) => c.id === p.task)?.title, tx))}>
              <th scope="row">
                <PartName part={p} />
              </th>
              {numbers(cores(p), memory(p), diskOf(p.diskGb))}
            </tr>
            {p.place === "ide" && agents && (
              <tr {...keys("agents")}>
                <th scope="row">
                  <span className={styles.part}>
                    <span className={styles.face}>
                      <Icon name="people" size={14} />
                    </span>
                    <span>{tx("Agents")}</span>
                    <span className={styles.what}>{tx("in every worktree")}</span>
                  </span>
                </th>
                {numbers(
                  sum((other) => other.cpuCores - cores(other), parts),
                  sum((other) => other.memoryGb - memory(other), parts),
                  null,
                )}
              </tr>
            )}
          </Fragment>
        ))}
        {rest.length > 0 && (
          <tr {...keys("rest")}>
            <th scope="row" className={styles.quiet}>
              {rest.length === 1 ? tx("1 more worktree") : tx`${rest.length} more worktrees`}
            </th>
            {numbers(sum(cores), sum(memory), diskOf(sum((p) => p.diskGb)))}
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
  const keys = useRowKeys(rows.map((r) => r.id));
  if (rows.length === 0) return null;
  return (
    <section data-rows="" aria-label={t("factory.limits.plan")}>
      {rows.map((r, i) => {
        const pace = r.pace === null ? null : Math.round(r.pace);
        const used = Math.round(r.percent);
        return (
          <Fragment key={r.id}>
            {r.provider !== rows[i - 1]?.provider && (
              <h3>{several ? tx`Plan of ${r.provider}` : t("factory.limits.plan")}</h3>
            )}
            <div
              role="group"
              aria-label={r.name}
              className={styles.row}
              {...keys(r.id)}
              {...keyTip(
                [
                  pace === null ? tx`${used}% used` : tx`${used}% used. An even pace would be at ${pace}%`,
                  tx("Measured, not enforced: the agents report it, and nothing waits for it."),
                ].join("\n"),
              )}
            >
              <span className={styles.name}>{r.name}</span>
              <UseBar project={r.percent} mark={r.pace} pace tone={r.tone} />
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

/** "22 Dec: $25.50". */
const costOf = (d: { day: string; usd: number }) => `${day(new Date(`${d.day}T12:00`).getTime())}: ${money(d.usd)}`;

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
          <UseBar project={percent} tone={toneOf(percent)} />
        </div>
      )}
      <div className={styles.spend}>
        <div>
          <span className={styles.today}>
            <strong>
              <CountText value={money(spend.today)} />
            </strong>{" "}
            <T>today,</T> {control}
          </span>
          {missing && <small>{missing}</small>}
        </div>
        <div
          role="img"
          aria-label={tx("Spend of the last seven days")}
          className={styles.days}
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- its tooltip shows on the keyboard's focus
          tabIndex={0}
          {...keyTip(spend.days.map(costOf).join("\n"))}
        >
          {spend.days.map((d) => (
            <i
              key={d.day}
              style={{ height: `${Math.max(3, (d.usd / most) * 100)}%` }}
              {...tooltipAttrs(costOf(d), undefined, true)}
            />
          ))}
        </div>
      </div>
      {note}
      <div className={styles.more}>
        <LinkButton onClick={() => leave(() => openSection("limits", "days"))}>{tx("By Day and Task")}</LinkButton>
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
  const [from] = useState(() => useManage.getState().anchor);
  // Opened by its action with the status bar hidden, it stands in the window's corner.
  const [anchor] = useState<PopupAnchor>(
    () => from ?? limitsRing.current ?? { x: window.innerWidth, y: window.innerHeight - 28 },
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
      placement={from ? "bottom-end" : "top-end"}
      offset={6}
      className={clsx(styles.popup, cleaning && styles.behind)}
      style={from ? undefined : { left: "auto", right: 8 }}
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
          role="note"
          className={styles.quiet}
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- its tooltip shows on the keyboard's focus
          tabIndex={0}
          {...keyTip(tx`For the whole project on ${factory.host.name}, read at ${readAt}`)}
        >
          <T>enforced in every worktree</T>
        </span>
        <span className={styles.grow} />
        <Button size="small" variant="ghost" data-autofocus="" onClick={() => leave(() => editNow("limits"))}>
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
      <WaitingStarts factory={factory} starts={waitingNow(factory.usage)} onLeave={close} />
      <hr />
      <Parts factory={factory} />
      <p className={styles.rule}>
        <T>
          Everything the project needs is counted: the IDE with its language servers and index, and in every worktree
          the agents, runs, tests, builds and terminals. At a limit, new starts wait in line. Nothing that runs is
          stopped, but a quick task asks at its own.
        </T>
      </p>
      <hr />
      <Plan factory={factory} />
      <Spend factory={factory} />
      {cleaning && <CleanupDialog factory={factory} onClose={() => setCleaning(false)} />}
    </Popup>
  );
}
