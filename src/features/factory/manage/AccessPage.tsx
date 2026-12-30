/** Work › Factory › Access given: what is open on top of what each role always has, and what was. */
import clsx from "clsx";
import { useRef } from "react";
import { t, tx as translate, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Grant, GrantState } from "@/platform/ipc";
import { Button, mo, MotionGroup, T } from "@/ui";
import { clock, useStamp } from "../shared/format";
import { worded, wordedAction } from "../shared/hostWords";
import { LinkedText, TaskRef } from "../shared/ui";
import { act, useFactory } from "../store";
import { inLedgerOrder } from "./Delegation";
import { registerSection } from "./FactoryView";
import { removing } from "./health/ruleWords";
import { say, useHealth } from "./health/state";
import { readOnly } from "./healthNumbers";
import { removedOf } from "./healthWords";
import { onwards } from "./onwards";
import { GridTable, LinkButton, PageHead } from "./parts";
import { standingIn, type Standing } from "./standing";
import { change, openSection } from "./state";
import { MANY, ROLES } from "./team";
import styles from "./TeamPage.module.css";

const STATES: Record<GrantState, () => string> = {
  waiting: () => translate("Waiting for the Lead"),
  active: () => t("factory.grant.active"),
  used: () => "",
  ended: () => "",
  denied: () => translate("Not given"),
  revoked: () => translate("Taken back"),
  escalated: () => translate("Asked you"),
};

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** "14:18, until this run ends", "13:05 to 13:40"; nothing for what was never given. */
function givenWords({ state, answeredMs, endedMs, until }: Grant, stamp: (ms: number) => string): string {
  if (state === "denied" || state === "waiting" || state === "escalated") return "";
  if (state === "active") return [answeredMs !== null && stamp(answeredMs), worded(until)].filter(Boolean).join(", ");
  if (answeredMs === null || endedMs === null) return answeredMs === null ? "" : stamp(answeredMs);
  const [from, to] = [stamp(answeredMs), sameDay(answeredMs, endedMs) ? clock(endedMs) : stamp(endedMs)];
  return translate`${from} to ${to}`;
}

/** The one who had it hears of it, unless they are not in the team any more. */
function toldWords(factory: FactorySnapshot, { by }: Grant): string {
  const member = factory.members.find((m) => m.name === by && m.state !== "gone");
  if (!member) return translate("Taken back.");
  const role = translate(ROLES[member.role]);
  return translate`Taken back. The ${role} is told.`;
}

type Revoke = (button: HTMLElement) => void;

function StateCell({ state, onRevoke, fixed }: { state: GrantState; onRevoke: Revoke; fixed: boolean }) {
  const active = state === "active";
  return (
    <span role="cell" data-col="state" className={styles.state}>
      <span className={clsx(active && styles.active)}>{STATES[state]()}</span>
      {active && (
        <Button size="small" data-act="revoke" disabled={fixed} onClick={(e) => onRevoke(e.currentTarget)}>
          Revoke
        </Button>
      )}
    </span>
  );
}

function GrantRow({ grant: g, onRevoke, fixed }: { grant: Grant; onRevoke: Revoke; fixed: boolean }) {
  const stamp = useStamp();
  return (
    <div role="row" data-grant={g.id} {...mo(`grant:${g.id}`, "card", { out: "row" })}>
      <span role="cell" data-col="task" className={styles.ref}>
        <TaskRef id={g.task} />
      </span>
      <span role="cell" data-col="what">
        {wordedAction(g.action)} <code>{g.target}</code>
      </span>
      <span role="cell" data-col="given" className={styles.secondary}>
        {givenWords(g, stamp)}
      </span>
      <span role="cell" data-col="used" className={styles.secondary}>
        <LinkedText>{g.used ?? g.note ?? g.why}</LinkedText>
      </span>
      <StateCell state={g.state} onRevoke={onRevoke} fixed={fixed} />
    </div>
  );
}

function RuleRow({
  standing: { rule, about },
  onRevoke,
  fixed,
}: {
  standing: Standing;
  onRevoke: Revoke;
  fixed: boolean;
}) {
  const tx = useTx();
  const who = tx(MANY[about.role]);
  return (
    <div role="row" data-grant={rule.id} {...mo(`grant:${rule.id}`, "card", { out: "row" })}>
      <span role="cell" data-col="task">
        {tx("All")}
      </span>
      <span role="cell" data-col="what">
        {wordedAction(about.action)} <code>{about.target}</code>
      </span>
      <span role="cell" data-col="given" className={styles.secondary}>
        {tx("now, until you revoke it")}
      </span>
      <span role="cell" data-col="used" className={styles.secondary}>
        {tx`From Health, for ${who}`}
      </span>
      <StateCell state="active" onRevoke={onRevoke} fixed={fixed} />
    </div>
  );
}

function AccessView({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { health, error } = useHealth();
  const busy = useRef(false);
  const fixed = readOnly(factory);
  const standing = standingIn(health);
  const grants = inLedgerOrder(factory.grants);
  const count = standing.length + grants.filter((g) => g.state === "active").length;
  const yours = factory.decisions.filter((d) => d.kind === "protected" && d.state === "waiting" && d.task !== null);

  /** One at a time: a second press while the first is on its way does nothing. */
  const once = async (button: HTMLElement, work: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    await onwards(button, work).finally(() => (busy.current = false));
  };
  const revoke = (grant: Grant) => (button: HTMLElement) =>
    void once(button, async () => {
      if (await change({ type: "revokeAccess", grant: grant.id }))
        say(toldWords(factory, grant), () => void act({ type: "giveBackAccess", grant: grant.id }));
    });
  const remove =
    ({ rule }: Standing) =>
    (button: HTMLElement) =>
      void once(button, async () => {
        const now = removedOf(rule);
        if (await change(removing(rule)))
          say(translate`Taken back. ${now}`, () => void act({ type: "putBack", rule: rule.id }));
      });

  return (
    <div className={styles.page} data-page="access">
      <PageHead title="Access given" fact={t("factory.access.fact", { count })}>
        <LinkButton onClick={() => void openSection("team")}>
          <T>What the Lead May Decide</T>
        </LinkButton>
      </PageHead>
      <MotionGroup
        when={[...standing.map(({ rule }) => rule.id), ...grants.map((g) => `${g.id} ${g.state}`)]}
        off={!health && !error}
      >
        {standing.length + grants.length === 0 ? (
          <p className={styles.none}>
            <T>The Lead has not given anyone extra access.</T>
          </p>
        ) : (
          <GridTable
            label="Access given"
            columns="72px minmax(0, 1.1fr) 158px minmax(0, 1fr) 112px"
            names={["task", "what", "given", "used", "state"]}
            className={styles.grants}
            head={[tx("Task"), tx("What"), tx("Given"), tx("Used for"), ""]}
          >
            {standing.map((s) => (
              <RuleRow key={s.rule.id} standing={s} onRevoke={remove(s)} fixed={fixed} />
            ))}
            {grants.map((g) => (
              <GrantRow key={g.id} grant={g} onRevoke={revoke(g)} fixed={fixed} />
            ))}
          </GridTable>
        )}
      </MotionGroup>
      {error && !health && <p className={styles.foot}>{tx("What you allowed in Health could not be read.")}</p>}
      {yours.length > 0 && (
        <p className={styles.foot}>
          {tx("Requests outside what you delegated come to you.")}{" "}
          {yours.map((d) => (
            <span key={d.id}>
              <TaskRef id={d.task!} /> {tx("is waiting.")}{" "}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

export function AccessPage() {
  const factory = useFactory((s) => s.factory);
  return factory ? <AccessView factory={factory} /> : null;
}

export function registerAccess(): void {
  registerSection("access", { render: () => <AccessPage /> });
}
