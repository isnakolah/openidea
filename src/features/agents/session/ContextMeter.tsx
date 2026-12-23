import { useEffect, useRef, useState, type RefObject } from "react";
import clsx from "clsx";
import type {
  AgentContextCategory,
  AgentContextUsage,
  AgentCost,
  AgentLimit,
  AgentTask,
  AgentTokens,
  AgentUsage,
  SessionObservabilityReport,
} from "@/bindings";
import { hostSupports } from "@/platform/hostCommands";
import { call, commands } from "@/platform/ipc";
import { useT, useTx } from "@/platform/i18n";
import { reducedMotion } from "@/platform/motion";
import { Button, Popup, T, tooltipAttrs } from "@/ui";
import { costLabel, groupContextCategories, limitParts, turnTokensLabel, usageLabel } from "../composerModel";
import { isBusy } from "../model";
import { defaultObservabilityBackend } from "../observabilityModel";
import { resendMessage, setTaskMcpOverrides } from "../store";
import { limitKey, useAgents } from "../storeState";
import styles from "../Session.module.css";
import meter from "./UsageMeter.module.css";
import { useSessionInfoRequest } from "./sessionInfo";

const RING_RADIUS = 5;
const LIMITS_FRESH_MS = 300_000;
const LIMITS_RETRY_MS = 30_000;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** A progress ring, as the context meter draws it. */
function UsageRing({ percent }: { percent: number }) {
  return (
    <svg className={styles.usageRing} viewBox="0 0 14 14" aria-hidden>
      <circle className={styles.usageRingTrack} cx="7" cy="7" r={RING_RADIUS} />
      <circle
        className={styles.usageRingArc}
        cx="7"
        cy="7"
        r={RING_RADIUS}
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={RING_CIRCUMFERENCE * (1 - percent / 100)}
        strokeOpacity={percent > 0 ? 1 : 0}
        transform="rotate(-90 7 7)"
        data-percent={percent}
      />
    </svg>
  );
}

/**
 * The windows the meter always shows, as Claude reports them for the account: the 5-hour and
 * weekly windows on a personal plan, the 5-hour window and usage credits on Enterprise.
 */
function shownLimits<T extends { window: string }>(items: T[]): T[] {
  return ["five_hour", "seven_day", "overage"].flatMap((w) => items.filter((i) => i.window === w));
}

/** Every reported window, the always-shown ones first. */
function orderedLimits<T extends { window: string }>(items: T[]): T[] {
  const first = shownLimits(items);
  return [...first, ...items.filter((i) => !first.includes(i))];
}

type Tone = "warning" | "danger" | undefined;

/** A window running out: amber with a quarter left, red with a tenth. */
function limitTone(usedPercent: number): Tone {
  if (usedPercent >= 90) return "danger";
  if (usedPercent >= 75) return "warning";
  return undefined;
}

/** A context window filling up: amber from 70%, red from 90%. */
function contextTone(percent: number): Tone {
  if (percent >= 90) return "danger";
  if (percent >= 70) return "warning";
  return undefined;
}

const toneClass = (tone: Tone) =>
  tone === "danger" ? meter.partDanger : tone === "warning" ? meter.partWarning : undefined;

/** How long each known window lasts, to tell whether usage runs ahead of an even pace. */
const WINDOW_MS: Record<string, number> = {
  five_hour: 5 * 3_600_000,
  seven_day: 7 * 86_400_000,
  seven_day_opus: 7 * 86_400_000,
  seven_day_sonnet: 7 * 86_400_000,
};

/** `15 min`, `2h 40m`, `3d`. */
export function roughDuration(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.round(h / 24)}d`;
}

export interface LimitPace {
  /** Where an even pace would put the bar, 0–100. */
  pace: number;
  /** Used more (`ahead`), less (`under`) or about as much as an even pace would have. */
  state: "ahead" | "on" | "under";
  /** At this rate, how long until the window is used up, when that comes before the reset. */
  runsOutInMs: number | null;
  /** How long before the reset it would run out. */
  beforeResetMs: number | null;
}

/** Pace through a window of known length, from its share used and when it resets. */
export function limitPace(limit: AgentLimit, now: number): LimitPace | null {
  const length = WINDOW_MS[limit.window];
  if (!length || limit.resetsMs == null || limit.usedPercent == null) return null;
  const remaining = Math.max(0, limit.resetsMs - now);
  const elapsed = Math.max(0, length - remaining);
  const pace = Math.min(100, Math.max(0, (elapsed / length) * 100));
  const used = Math.min(100, Math.max(0, limit.usedPercent));
  const state = used - pace > 5 ? "ahead" : used - pace < -5 ? "under" : "on";
  let runsOutInMs: number | null = null;
  let beforeResetMs: number | null = null;
  // Too early in the window to say anything about the pace.
  if (elapsed >= 10 * 60_000 && used > 0 && used < 100) {
    const toFull = ((100 - used) / used) * elapsed;
    if (toFull < remaining) {
      runsOutInMs = toFull;
      beforeResetMs = remaining - toFull;
    }
  }
  return { pace, state, runsOutInMs, beforeResetMs };
}

/** `4:10 PM`, or `Mon 9:00 AM` when the reset isn't today. */
function resetClock(ms: number, now: number): string {
  const at = new Date(ms);
  const sameDay = new Date(now).toDateString() === at.toDateString();
  return new Intl.DateTimeFormat(undefined, {
    ...(sameDay ? {} : { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
}

export function ContextMeter({
  task,
  usage,
  limits,
  refreshLimits,
  cost,
  turnTokens,
  now,
  onOpenMemory,
  onOpenUsage,
  onOpenUsageFacet,
}: {
  task: AgentTask;
  usage: AgentUsage | null;
  limits: readonly AgentLimit[];
  /** Opening the details reads the agent's usage limits again when the last report is stale. */
  refreshLimits?: boolean;
  cost: AgentCost | null;
  turnTokens: AgentTokens | null;
  now: number;
  onOpenMemory?: (button: RefObject<HTMLButtonElement | null>) => void;
  /** Opens the session usage tab: tools, skills, memory and the trace. */
  onOpenUsage?: () => void;
  onOpenUsageFacet?: (facet: "mcp" | "skills" | "memory" | "plugins") => void;
}) {
  const tx = useTx();
  const t = useT();
  const label = usage ? usageLabel(usage) : null;
  const windowLimits = shownLimits(limits.map((limit) => ({ window: limit.window, ...limitParts(limit, now) })));
  const windowDetails = windowLimits.map((item) => item.detail).join(" · ");
  const baseHint = label ? `${tx("Context window")} · ${label.short}` : tx("Session Info");
  const hint = windowDetails ? `${baseHint} · ${windowDetails}` : baseHint;
  const anchor = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const open = phase === "open";
  const close = () => setPhase(reducedMotion() ? "closed" : "closing");
  // Session Info from the Agents header's session menu.
  useEffect(
    () =>
      useSessionInfoRequest.subscribe((r, prev) => {
        if (r.task === task.id && r.n !== prev.n) setPhase("open");
      }),
    [task.id],
  );
  // One read per opening while the report is stale: older than five minutes, or a window has reset.
  const requestKey = limitKey(task.provider, task.id, task.model);
  const lastRead = useRef(0);
  useEffect(() => {
    if (!open || !refreshLimits || !hostSupports("agent_refresh_usage_limits")) return;
    const state = useAgents.getState();
    const key = state.limits.has(requestKey) ? requestKey : task.provider;
    const updated = state.limitInfo.get(key)?.updated;
    const at = Date.now();
    const expired = state.limits.get(key)?.some((w) => w.resetsMs != null && w.resetsMs <= at);
    if (updated != null && !expired && at - updated < LIMITS_FRESH_MS) return;
    // A read that brought no report is not repeated on every reopening.
    if (at - lastRead.current < LIMITS_RETRY_MS) return;
    lastRead.current = at;
    void call(commands.agentRefreshUsageLimits(task.id)).catch(() => {});
  }, [open, refreshLimits, requestKey, task.id, task.provider]);
  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(() => setPhase("closed"), 100);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // The window closest to its limit speaks for all of them; the panel lists each.
  const worst = windowLimits.reduce<(typeof windowLimits)[number] | null>(
    (w, item) => (!w || item.percent > w.percent ? item : w),
    null,
  );
  const ctxTone = label ? contextTone(label.percent) : undefined;
  const limTone = worst ? limitTone(worst.percent) : undefined;
  const urgent = !!ctxTone || !!limTone;
  const limitFirst = !!limTone && (!ctxTone || (limTone === "danger" && ctxTone !== "danger"));

  const contextPart = label && (
    <span key="context" className={clsx(meter.part, toneClass(ctxTone))} data-tone={ctxTone}>
      <UsageRing percent={label.percent} />
      <span>{ctxTone ? tx`${label.percent}% full` : `${label.percent}%`}</span>
    </span>
  );
  const left = worst ? Math.max(0, 100 - worst.percent) : 0;
  const short = worst?.windowShort ?? "";
  const resetIn = worst?.resetIn ?? null;
  const limitPart = worst && (
    <span
      key="limit"
      className={clsx(meter.part, toneClass(limTone))}
      data-tone={limTone}
      data-window={worst.window}
      aria-label={worst.detail}
    >
      <span className={meter.miniBar} aria-hidden>
        <span className={meter.miniFill} style={{ width: `${worst.percent}%` }} />
      </span>
      <span>
        {limTone
          ? resetIn
            ? tx`${short} · ${left}% left · ${resetIn}`
            : tx`${short} · ${left}% left`
          : tx`${short} ${left}% left`}
      </span>
    </span>
  );

  return (
    <>
      <button
        type="button"
        ref={anchor}
        className={clsx(meter.meter, urgent && meter.meterUrgent)}
        data-testid="session-usage-meter"
        data-tone={limTone ?? ctxTone}
        aria-label={hint}
        aria-haspopup="dialog"
        aria-expanded={open}
        {...tooltipAttrs(open ? undefined : hint, undefined, true)}
        onClick={() => (open ? close() : setPhase("open"))}
      >
        {!label && !worst ? t("agents.usage") : limitFirst ? [limitPart, contextPart] : [contextPart, limitPart]}
      </button>
      <Popup
        open={phase !== "closed"}
        onClose={close}
        anchor={anchor}
        placement="bottom-end"
        trapFocus={open}
        role={open ? "dialog" : "presentation"}
        aria-label={tx("Session Info")}
        className={phase === "closing" ? styles.contextClosing : styles.contextPopover}
      >
        <UsagePanel
          task={task}
          usage={usage}
          limits={limits}
          cost={cost}
          turnTokens={turnTokens}
          now={now}
          onClose={close}
          onOpenMemory={onOpenMemory && (() => onOpenMemory(anchor))}
          onOpenUsage={onOpenUsage}
          onOpenUsageFacet={onOpenUsageFacet}
          closing={!open}
        />
      </Popup>
    </>
  );
}

type Bucket = "system" | "mcp" | "memory" | "conversation";

const BUCKET_COLOR: Record<Bucket, string> = {
  system: "var(--fg-muted)",
  mcp: "var(--info)",
  memory: "var(--palette-violet)",
  conversation: "var(--success)",
};

const BUCKET_NAME: Record<Bucket, string> = {
  system: "System and tools",
  mcp: "MCP servers",
  memory: "Memory and instructions",
  conversation: "Conversation",
};

/** What fills the context, in the four groups the panel shows. */
export function contextBuckets(categories: readonly AgentContextCategory[]): { bucket: Bucket; tokens: number }[] {
  const { system, userContext } = groupContextCategories(categories);
  const sums: Record<Bucket, number> = { system: 0, mcp: 0, memory: 0, conversation: 0 };
  for (const c of [...system, ...userContext]) {
    const name = c.name.toLowerCase();
    const bucket: Bucket = name.includes("mcp")
      ? "mcp"
      : name.includes("memory") || name.includes("custom instructions")
        ? "memory"
        : name === "messages" || name === "tool results"
          ? "conversation"
          : "system";
    sums[bucket] += c.tokens;
  }
  return (["system", "mcp", "memory", "conversation"] as const)
    .map((bucket) => ({ bucket, tokens: sums[bucket] }))
    .filter((b) => b.tokens > 0);
}

/** `24k`, `1.2M`, `850`. */
function kTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

function UsagePanel({
  task,
  usage,
  limits,
  cost,
  turnTokens,
  now,
  onClose,
  onOpenMemory,
  onOpenUsage,
  onOpenUsageFacet,
  closing,
}: {
  task: AgentTask;
  usage: AgentUsage | null;
  limits: readonly AgentLimit[];
  cost: AgentCost | null;
  turnTokens: AgentTokens | null;
  now: number;
  onClose: () => void;
  onOpenMemory?: () => void;
  onOpenUsage?: () => void;
  onOpenUsageFacet?: (facet: "mcp" | "skills" | "memory" | "plugins") => void;
  closing: boolean;
}) {
  const canQueryBreakdown = Boolean(usage && task.capabilities?.contextUsage && task.status !== "archived");
  const [report, setReport] = useState<AgentContextUsage | null>(null);
  // `null`: the agent hasn't reported details yet (none kept from a stopped session).
  const [fetched, setFetched] = useState<AgentContextUsage | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [session, setSession] = useState<SessionObservabilityReport | null>(null);
  const tx = useTx();

  // Asked again whenever the meter's numbers or the session's state change while this is open,
  // so it never shows details older than the meter; the last ones stay up meanwhile.
  const used = usage?.used ?? 0;
  useEffect(() => {
    if (!canQueryBreakdown) return;
    let current = true;
    call(commands.agentContextUsage(task.id)).then(
      (value) => {
        if (!current) return;
        setFetched(value);
        if (value) setReport(value);
        setError("");
      },
      (e) => {
        if (current) setError(String(e));
      },
    );
    return () => {
      current = false;
    };
  }, [canQueryBreakdown, task.id, used, task.status]);

  // The session's own numbers (time working, calls, tokens per turn, unused MCP servers).
  useEffect(() => {
    let current = true;
    defaultObservabilityBackend.sessionReport(task.id, { kind: "session" }).then(
      (value) => {
        if (current) setSession(value);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [task.id, task.updatedMs, task.mcpOverrides]);

  const effectiveUsed = report?.totalTokens ?? usage?.used ?? 0;
  const effectiveMax = report?.maxTokens ?? usage?.size ?? 0;
  const summary = effectiveMax > 0 ? usageLabel({ used: effectiveUsed, size: effectiveMax, cost: null }) : null;
  const ctxTone = summary ? contextTone(summary.percent) : undefined;
  const buckets = report ? contextBuckets(report.categories) : null;
  const compactAt =
    report?.isAutoCompactEnabled && report.autoCompactThreshold != null && effectiveMax > 0
      ? Math.min(100, (report.autoCompactThreshold / effectiveMax) * 100)
      : null;
  const canCompact = Boolean(usage && task.commands.some((c) => c.name === "compact"));
  const unusedMcp = (session?.mcpServers ?? []).filter((s) => !s.builtin && s.enabledInSession && s.calls === 0);
  const unusedMcpTokens = session?.kpis.unusedMcpSchemaTokens ?? 0;
  const turns = (session?.turns ?? [])
    .map((t) => ({ index: t.turnIndex, tokens: t.tokens ? t.tokens.input + t.tokens.output : 0 }))
    .filter((t) => t.tokens > 0)
    .slice(-16);
  const topTurn = turns.reduce<(typeof turns)[number] | null>((m, t) => (!m || t.tokens > m.tokens ? t : m), null);
  const maxTurn = topTurn?.tokens ?? 0;
  const limitRows = orderedLimits(limits.map((limit) => ({ window: limit.window, limit })));

  const compact = async () => {
    setSending(true);
    try {
      await resendMessage(task.id, "/compact");
      onClose();
    } catch (e) {
      setError(String(e));
      setSending(false);
    }
  };
  const turnOffUnused = async () => {
    const off = Object.fromEntries(unusedMcp.map((s) => [s.serverId ?? s.name, false]));
    try {
      await setTaskMcpOverrides(task.id, { ...task.mcpOverrides, ...off });
    } catch (e) {
      setError(String(e));
    }
  };
  const go = (fn?: () => void) =>
    fn &&
    (() => {
      onClose();
      fn();
    });

  const compactNow = ctxTone && canCompact;
  const compactPct = compactAt != null ? Math.round(compactAt) : null;
  const unusedTokens = kTokens(unusedMcpTokens);
  const unusedCount = unusedMcp.length;

  return (
    <div className={meter.panel} inert={closing}>
      {limitRows.length > 0 && (
        <section className={meter.section} aria-label={tx("Plan usage")}>
          <div className={meter.sectionHead}>
            <span className={meter.sectionTitle}>
              <T>Plan usage</T>
            </span>
          </div>
          {limitRows.map(({ window, limit }) => {
            const parts = limitParts(limit, now);
            const tone = limitTone(parts.percent);
            const pace = limitPace(limit, now);
            const left = Math.max(0, 100 - parts.percent);
            const clock = limit.resetsMs != null ? resetClock(limit.resetsMs, now) : null;
            const resetIn = parts.resetIn;
            const runsOut = pace?.runsOutInMs != null ? roughDuration(pace.runsOutInMs) : null;
            const early = pace?.beforeResetMs != null ? roughDuration(pace.beforeResetMs) : null;
            return (
              <div key={window} className={meter.limit} data-window={window} data-tone={tone}>
                <div className={meter.sectionHead}>
                  <span className={meter.limitName}>{parts.name}</span>
                  <span className={meter.grow} />
                  <span
                    className={clsx(
                      meter.big,
                      tone === "warning" && meter.bigWarning,
                      tone === "danger" && meter.bigDanger,
                    )}
                  >
                    {left}%
                  </span>
                  <span className={meter.muted}>
                    <T>left</T>
                  </span>
                </div>
                <div className={meter.track} aria-hidden>
                  <span
                    className={clsx(
                      meter.fill,
                      tone === "warning" && meter.fillWarning,
                      tone === "danger" && meter.fillDanger,
                    )}
                    style={{ width: `${parts.percent}%` }}
                  />
                  {pace && (
                    <span
                      className={meter.paceTick}
                      style={{ left: `${pace.pace}%` }}
                      {...tooltipAttrs(tx("Where an even pace would put you"), undefined, true)}
                    />
                  )}
                </div>
                <div className={meter.limitFoot}>
                  {clock && resetIn ? <span>{tx`Resets ${clock} · in ${resetIn}`}</span> : null}
                  <span className={meter.grow} />
                  {pace && (
                    <span className={clsx(pace.state === "ahead" && meter.ahead)}>
                      {pace.state === "ahead" ? (
                        <T>Ahead of pace</T>
                      ) : pace.state === "under" ? (
                        <T>Under pace</T>
                      ) : (
                        <T>On pace</T>
                      )}
                    </span>
                  )}
                </div>
                {runsOut && early && (
                  <div className={meter.warn} role="note">
                    {tx`At this pace it runs out in about ${runsOut}, ${early} before it resets.`}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {usage && summary && (
        <section className={meter.section} aria-label={tx("Context")}>
          <div className={meter.sectionHead}>
            <span className={meter.sectionTitle}>
              <T>Context</T>
            </span>
            <span className={meter.grow} />
            <span
              className={clsx(
                meter.big,
                ctxTone === "warning" && meter.bigWarning,
                ctxTone === "danger" && meter.bigDanger,
              )}
            >
              {summary.percent}%
            </span>
            <span className={meter.muted}>{summary.detail}</span>
          </div>
          <div className={meter.stack} aria-hidden>
            <span className={meter.stackClip}>
              {buckets ? (
                buckets.map((b) => (
                  <span
                    key={b.bucket}
                    className={meter.segment}
                    style={{ width: `${(b.tokens / effectiveMax) * 100}%`, background: BUCKET_COLOR[b.bucket] }}
                  />
                ))
              ) : (
                <span
                  className={meter.segment}
                  style={{ width: `${summary.percent}%`, background: BUCKET_COLOR.system }}
                />
              )}
            </span>
            {compactAt != null && <span className={meter.compactTick} style={{ left: `${compactAt}%` }} />}
          </div>
          {compactAt != null && (
            <div className={meter.compactLabel} aria-hidden>
              <span style={{ left: `${compactAt}%` }}>
                <T>auto-compact</T>
              </span>
            </div>
          )}
          {buckets && buckets.length > 0 && (
            <ul className={meter.legend}>
              {buckets.map((b) => {
                const action =
                  b.bucket === "mcp"
                    ? go(onOpenUsageFacet && (() => onOpenUsageFacet("mcp")))
                    : b.bucket === "memory"
                      ? go(onOpenMemory)
                      : undefined;
                return (
                  <li key={b.bucket} className={meter.legendRow}>
                    <span className={meter.swatch} style={{ background: BUCKET_COLOR[b.bucket] }} aria-hidden />
                    {action ? (
                      <button type="button" className={meter.legendLink} onClick={action}>
                        {tx(BUCKET_NAME[b.bucket])}
                      </button>
                    ) : (
                      <span className={meter.legendName}>{tx(BUCKET_NAME[b.bucket])}</span>
                    )}
                    <span
                      className={meter.muted}
                      {...tooltipAttrs(
                        tx("{tokens} tokens").replace("{tokens}", b.tokens.toLocaleString()),
                        undefined,
                        true,
                      )}
                    >
                      {kTokens(b.tokens)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {canQueryBreakdown && error && !report && (
            <p className={styles.sessionInfoError} role="alert">
              {tx("Context details unavailable") + " · "}
              {error}
            </p>
          )}
          {canQueryBreakdown && !error && !report && fetched === null && (
            <span className={meter.muted} role="status">
              <T>Details appear after the next reply</T>
            </span>
          )}
          {canQueryBreakdown && !error && !report && fetched === undefined && (
            <span className={meter.muted} role="status">
              <T>Loading context details…</T>
            </span>
          )}
          {report?.isAutoCompactEnabled === false && (
            <span className={meter.muted}>
              <T>Auto-compact is off</T>
            </span>
          )}
          {compactNow ? (
            <div className={meter.tip}>
              <span className={meter.tipText}>
                {compactPct != null
                  ? tx`It compacts on its own at ${compactPct}%. Compact now, between steps, to choose what it keeps.`
                  : tx("Compact now, between steps, to choose what it keeps.")}
              </span>
              <Button size="small" disabled={sending || isBusy(task.status)} onClick={() => void compact()}>
                <T>Compact Now</T>
              </Button>
            </div>
          ) : unusedCount > 0 && unusedMcpTokens > 0 ? (
            <div className={meter.tip}>
              <span className={meter.tipText}>
                {unusedCount === 1
                  ? tx`${unusedTokens} of it is an MCP server this session hasn't used.`
                  : tx`${unusedTokens} of it is ${unusedCount} MCP servers this session hasn't used.`}
              </span>
              <Button size="small" onClick={() => void turnOffUnused()}>
                <T>Turn Off</T>
              </Button>
            </div>
          ) : canCompact ? (
            <div className={meter.foot}>
              <button
                type="button"
                className={meter.link}
                disabled={sending || isBusy(task.status)}
                onClick={() => void compact()}
              >
                <T>Compact Conversation</T>
              </button>
            </div>
          ) : null}
        </section>
      )}

      {(session || cost || turnTokens || onOpenUsage) && (
        <section className={meter.sessionSection} aria-label={tx("This session")}>
          <div className={meter.stats}>
            <span className={meter.sectionTitle}>
              <T>This session</T>
            </span>
            <span className={meter.grow} />
            {session && session.kpis.durationMs > 0 && (
              <span>
                <span className={meter.statValue}>{roughDuration(session.kpis.durationMs)}</span> <T>working</T>
              </span>
            )}
            {session && session.kpis.totalCalls > 0 && (
              <span>
                <span className={meter.statValue}>{session.kpis.totalCalls}</span> <T>tool calls</T>
              </span>
            )}
            {cost && (
              <span {...tooltipAttrs(tx("What the session has cost so far, as the agent reports it"), undefined, true)}>
                <span className={meter.statValue}>{costLabel(cost)}</span>
              </span>
            )}
          </div>
          {turns.length > 1 && maxTurn > 0 && (
            <div className={meter.turns} role="img" aria-label={tx("Tokens per turn")}>
              {turns.map((t) => (
                <span
                  key={t.index}
                  className={clsx(meter.turnBar, t === topTurn && meter.turnBarTop)}
                  style={{ height: `${Math.max(7, (t.tokens / maxTurn) * 100)}%` }}
                  {...tooltipAttrs(tx`Turn ${t.index} · ${kTokens(t.tokens)} tokens`, undefined, true)}
                />
              ))}
            </div>
          )}
          <div className={meter.foot}>
            {topTurn && turns.length > 1 ? (
              <span>{tx`Turn ${topTurn.index} used the most.`}</span>
            ) : turnTokens ? (
              <span>{tx`Last turn: ${turnTokensLabel(turnTokens)}`}</span>
            ) : null}
            <span className={meter.grow} />
            {onOpenUsage && (
              <button type="button" className={meter.link} onClick={go(onOpenUsage)}>
                <T>Full trace and tools ›</T>
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
