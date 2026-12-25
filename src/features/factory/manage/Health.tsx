/**
 * Health: five numbers, what keeps going wrong with the one change that would end each of it, and what
 * the factory put right by itself. Everything is counted from the record.
 */
import { useEffect, useRef, useState } from "react";
import { t, txTemplate, useTx } from "@/platform/i18n";
import type { FactoryAction, FactorySnapshot, Health, Retro } from "@/platform/ipc";
import { Button, Icon, Menu, MotionGroup, tooltipAttrs, type MenuItem } from "@/ui";
import { now } from "../shared/format";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { act, useFactory } from "../store";
import { registerSection, SectionFoot } from "./FactoryView";
import {
  datesOf,
  dayStart,
  edgesBetween,
  edgesOf,
  lookBackDay,
  lookBackName,
  RANGE_NAMES,
  readOnly,
  useHealthRange,
  type Range,
} from "./healthNumbers";
import { agreedTo } from "./healthWords";
import { DeclinedRows, LookBackRows } from "./health/LookBackRows";
import { LookingBack } from "./health/LookingBack";
import { Proposals } from "./health/Proposals";
import { Repairs } from "./health/Repairs";
import { RowList } from "./health/RowList";
import { Rules } from "./health/Rules";
import { SpendByRole } from "./health/SpendByRole";
import { useRetros } from "./health/retros";
import { say, turnHealthPage, useHealth, useHealthPage } from "./health/state";
import { laterId, PutOffRow, SuggestionRow, type Answer } from "./health/SuggestionRow";
import { TalkBox } from "./health/TalkBox";
import { Tiles } from "./health/Tiles";
import { PageHead } from "./parts";
import { change, useSection } from "./state";
import rows from "./health/row.module.css";
import styles from "./Health.module.css";

const SUGGESTIONS = "factory-health-suggestions";

/** Look-backs the menu has. */
const LOOK_BACKS = 5;

function Period({ project, edges }: { project: string; edges: readonly number[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const { retros: made, read } = useRetros();
  const retros = made?.slice(0, LOOK_BACKS) ?? [];
  const { range, lookBack } = useHealthRange();
  const back = lookBack?.project === project ? lookBack : null;
  const today = dayStart(now());
  const itemOf = (r: Range): MenuItem => ({
    id: r,
    label: RANGE_NAMES[r],
    hint: datesOf(edgesOf(r, today)),
    checked: !back && r === range,
    run: () => useHealthRange.setState({ range: r, lookBack: null }),
  });
  const backOf = (r: Retro): MenuItem => {
    const name = lookBackName(r);
    return {
      id: r.id,
      label: t("factory.health.lookBack", { name, day: lookBackDay(r) }),
      verbatim: true,
      hint: datesOf(edgesBetween(r.fromMs, r.toMs)),
      checked: back?.id === r.id,
      run: () => useHealthRange.setState({ lookBack: { project, id: r.id, name, fromMs: r.fromMs, toMs: r.toMs } }),
    };
  };
  const backs: MenuItem[] =
    retros.length > 0 ? [{ kind: "header", label: "Look-backs" }, ...retros.map(backOf), { kind: "separator" }] : [];
  const items: MenuItem[] = [
    itemOf("sevenDays"),
    itemOf("today"),
    { kind: "separator" },
    ...backs,
    itemOf("lastWeek"),
    itemOf("twoWeeks"),
    itemOf("fourWeeks"),
  ];
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.period}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          // One may have been made since.
          if (!open) void read();
          setOpen(!open);
        }}
        {...tooltipAttrs(edges.length > 1 ? datesOf(edges) : undefined, undefined, true)}
      >
        <span>{back ? back.name : tx(RANGE_NAMES[range])}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        aria-label={tx("Show Health of")}
        items={items}
      />
    </>
  );
}

function Unread({ error, onAgain }: { error: string; onAgain: () => void }) {
  return (
    <div className={styles.error} role="alert">
      <Icon name="error" size={14} />
      <span>{withNames(txTemplate(worded(error)))}</span>
      <Button size="small" onClick={onAgain}>
        Try Again
      </Button>
    </div>
  );
}

function Reading() {
  const tx = useTx();
  return (
    <div className={styles.waiting} role="status" aria-busy="true" aria-label={tx("Reading the record…")}>
      <div />
      <div>
        {[1, 2, 3].map((row) => (
          <span key={row}>
            <i />
          </span>
        ))}
      </div>
    </div>
  );
}

const rowOf = (id: string) =>
  [...document.querySelectorAll<HTMLElement>("li[data-row]")].find((row) => row.dataset.row === id);

/** Goes to the suggestion that was asked for, or to all of them, once they are read. "Looking back" goes to itself. */
function useAsked(ready: boolean, later: readonly string[]) {
  const { part, of } = useSection();
  useEffect(() => {
    if (!ready || part !== "suggestions") return;
    const id = of === null ? "" : later.includes(String(of)) ? laterId(String(of)) : String(of);
    const row = rowOf(id);
    if (row) useHealthPage.setState({ open: id });
    const at = row ?? document.getElementById(SUGGESTIONS)?.closest("section");
    at?.scrollIntoView?.({ block: "start" });
    at?.querySelector<HTMLElement>(row ? "button[aria-expanded]" : "h2")?.focus({ preventScroll: true });
    useSection.setState({ part: null, of: null });
  }, [ready, part, of, later]);
}

const NONE: readonly string[] = [];

/** Every row and the list it is in: when one of these changes, something moved. */
const rowsOf = ({ proposals = [], suggestions, putOff, repairs, rules }: Health): string[] =>
  Object.entries<readonly { id: string }[]>({ proposals, suggestions, putOff, repairs, rules }).flatMap(([list, all]) =>
    all.map(({ id }) => `${list} ${id}`),
  );

function HealthPage({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { health, edges, error, reload } = useHealth();
  const { retros } = useRetros();
  const proposed = retros?.[0]?.proposals.filter((p) => p.approved === null) ?? [];
  const declined = retros?.[0]?.proposals.filter((p) => p.approved === false) ?? [];
  /** The suggestion that was agreed to last, and the rule it goes to. */
  const [agreed, setAgreed] = useState<{ id: string; rule: string } | null>(null);
  const busy = useRef(false);
  useAsked(health !== null || error !== null, health ? health.putOff.map((s) => s.id) : NONE);

  /** One answer at a time: a second press while the first is on its way does nothing. */
  const once = async (run: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await run();
    } finally {
      busy.current = false;
    }
  };
  const undo = (action: FactoryAction) => () => void change(action);
  const answer: Answer = (s, given) =>
    void once(async () => {
      const receipt = await act({ type: "answerSuggestion", suggestion: s.id, answer: given });
      if (!receipt || given === "bringBack") return;
      const back = undo({ type: "answerSuggestion", suggestion: s.id, answer: "bringBack" });
      if (given === "putOff") say(tx("Put off. It stays at the end of the list."), back);
      else if (given === "refuse") say(tx("This is not suggested again for a month."), back);
      else {
        const { made } = receipt;
        if (made) setAgreed({ id: s.id, rule: made });
        say(agreedTo(s), made ? undo({ type: "undoChange", change: made }) : undefined);
      }
    });
  const stop = (lesson: string, name: string) =>
    void once(async () => {
      if (await change({ type: "forgetLesson", lesson }))
        say(tx`Stopped: ${name}. Nobody is told this any more.`, undo({ type: "putBack", rule: lesson }));
    });

  const page = () => {
    if (!health) return error === null ? <Reading /> : <Unread error={error} onAgain={reload} />;
    const { suggestions, putOff, repairs, rules, proposals = [] } = health;
    const fixed = readOnly(factory);
    return (
      <>
        {error !== null && <Unread error={error} onAgain={reload} />}
        <Tiles health={health} edges={edges} />
        <RowList
          id={SUGGESTIONS}
          title="The Lead suggests"
          fact="Each changes one thing, and can be taken back"
          list="suggest"
        >
          <Proposals proposals={proposals} rules={rules} />
          <LookBackRows proposals={proposed} fixed={fixed} />
          {suggestions.map((s) => (
            <SuggestionRow
              key={s.id}
              suggestion={s}
              becomes={agreed?.id === s.id ? agreed.rule : null}
              onAnswer={fixed ? null : answer}
            />
          ))}
          {retros !== null && proposals.length + proposed.length + suggestions.length === 0 && (
            <li className={rows.none}>
              {tx("Nothing to suggest right now. The Lead writes here when something keeps happening.")}
            </li>
          )}
          {putOff.map((s) => (
            <PutOffRow key={laterId(s.id)} suggestion={s} onAnswer={fixed ? null : answer} />
          ))}
          <DeclinedRows proposals={declined} fixed={fixed} />
        </RowList>
        <Repairs repairs={repairs} onStop={fixed ? null : stop} />
        <Rules rules={rules} keptIn={health.keptIn} kept={health.kept} />
        <SpendByRole health={health} />
        <LookingBack />
      </>
    );
  };
  return (
    <>
      {/* What is there when the page has been read does not arrive. */}
      <MotionGroup
        when={health && [...rowsOf(health), ...proposed.map((p) => p.id), ...declined.map((p) => `declined ${p.id}`)]}
        off={!health}
        className={styles.motion}
      >
        <PageHead title="Health">
          <Period project={factory.projectId} edges={edges} />
        </PageHead>
        {page()}
      </MotionGroup>
      <SectionFoot>
        <TalkBox />
      </SectionFoot>
    </>
  );
}

export function HealthView() {
  const factory = useFactory((s) => s.factory);
  return factory ? <HealthPage key={factory.projectId} factory={factory} /> : null;
}

/** "3 suggestions wait, 7 rules in effect"; an engine that does not count the rules leaves them out. */
export function healthTip({
  healthWaiting = 0,
  rulesInEffect,
}: Pick<FactorySnapshot, "healthWaiting" | "rulesInEffect">): string {
  const waiting = t("factory.health.waiting", { count: healthWaiting });
  if (rulesInEffect == null) return waiting;
  return [waiting, t("factory.health.inEffect", { count: rulesInEffect })].join(t("factory.listComma"));
}

/** Health in Work › Factory, with the number of suggestions that wait. */
export function registerHealth(): () => void {
  registerSection("health", {
    render: () => <HealthView />,
    count: ({ healthWaiting = 0 }) => (healthWaiting > 0 ? { n: healthWaiting, tone: "info" } : null),
    tip: healthTip,
  });
  return useFactory.subscribe((s, before) => {
    const [to, from] = [s.factory?.projectId, before.factory?.projectId];
    if (to !== from) turnHealthPage(from, to);
  });
}
