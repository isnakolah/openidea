/** What was found, in cells of one line; each is corrected where it stands. */
import clsx from "clsx";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { DesignBuiltBy, Setup } from "@/platform/ipc";
import { Button, Icon, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { breathing, mo } from "@/ui/motion";
import { isOffered } from "../../shared/trackers";
import { workFrom } from "../plan/corrections";
import { change } from "../Review";
import { editSetup, useSetup } from "../store";
import {
  factGroups,
  finishOf,
  isAtOnce,
  isMenu,
  limitsSaid,
  PRESETS,
  targetOf,
  withFinish,
  type Fact,
  type Finish,
  type MenuFact,
} from "./factList";
import styles from "./page.module.css";

/** Bars of three lengths, so that they do not read as a table. */
const WAITS = [styles.short, styles.long, styles.middle];
/** Cells this close are the same row or column, and further than this is another one. */
const SAME = 8;
const AWAY = 4;

/** The proposed branch, the one the person is on, and the chosen one when it is neither. */
function branchItems({ facts, delegation, reading }: Setup): MenuItem[] {
  const now = delegation.branch;
  const names = [facts?.branch?.main ?? now, facts?.branch?.here ?? now, now];
  return [...new Set(names)].map((branch) => ({
    label: branch,
    verbatim: true,
    checked: branch === now,
    disabled: reading,
    why: reading ? tx("The project is still being read") : undefined,
    run: () => {
      if (branch !== now) void workFrom(branch);
    },
  }));
}

function finishItems(setup: Setup, canOpen: boolean): MenuItem[] {
  const now = finishOf(setup.delegation);
  const branch = targetOf(setup.delegation);
  const item = (finish: Finish, label: string, more: Partial<MenuItem> = {}): MenuItem =>
    ({
      label,
      verbatim: true,
      checked: now === finish,
      run: () => {
        if (now !== finish) void editSetup({ type: "setDelegation", delegation: withFinish(setup.delegation, finish) });
      },
      ...more,
    }) as MenuItem;
  const off = !canOpen && now !== "pullRequest";
  return [
    item("pullRequest", tx`Pull Request to ${branch}`, {
      disabled: off,
      hint: off ? tx("Pull requests are opened in Azure DevOps only") : undefined,
    }),
    item("merge", tx`Merge Into ${setup.delegation.branch} When Every Check Passes`),
    item("ask", tx("Ask Me Each Time")),
  ];
}

const limitItems = (setup: Setup): MenuItem[] => [
  ...PRESETS.map((preset): MenuItem => ({
    label: limitsSaid(preset),
    verbatim: true,
    checked: isAtOnce(setup.limits, preset),
    run: () => {
      if (!isAtOnce(setup.limits, preset))
        void editSetup({ type: "setLimits", limits: { ...setup.limits, ...preset } });
    },
  })),
  { kind: "separator" },
  { label: "Set Each Limit…", run: () => change("limits", setup) },
];

/** The book itself, then the three ways Built is filled; a command is one only when the project has it. */
function designItems({ design }: Setup, command: string | null): MenuItem[] {
  const item = (by: DesignBuiltBy, label: string, more: { disabled?: boolean; why?: string } = {}): MenuItem => ({
    label,
    verbatim: true,
    checked: design?.by === by,
    run: () => {
      if (design?.by !== by) void editSetup({ type: "setDesign", by, capture: by === "command" ? command : null });
    },
    ...more,
  });
  return [
    {
      label: "Open the Design Book",
      icon: "toolwindow-documentation",
      run: () => void executeAction("factory.design.open"),
    },
    { kind: "separator" },
    { kind: "header", label: "How Built Is Filled" },
    item("browser", tx("The Browser Draws the Screens")),
    item("pictures", tx("The Tester’s Pictures")),
    item(
      "command",
      command ?? tx("A Command of the Project"),
      command === null
        ? { disabled: true, why: tx("The project has no design:capture script. It can be named later in Design.") }
        : {},
    ),
  ];
}

const MENU_TITLES: Readonly<Record<MenuFact, string>> = {
  branch: "The branch the team works from",
  finish: "What happens to finished work",
  limits: "How much runs at once",
  design: "Design",
};

function Value({ fact, still }: { fact: Fact; still: boolean }) {
  return (
    <>
      <span className={clsx(styles.value, fact.code && styles.code)} {...mo(`fact:${fact.id}`, "fade")}>
        {fact.value}
      </span>
      {fact.rest && <span className={styles.rest}>{fact.rest}</span>}
      {fact.meta && (
        <span className={clsx(styles.meta, fact.mark === "wrong" && styles.wrong)}>
          {fact.mark === "ok" && <Icon name="check" size={12} className={styles.ok} />}
          {fact.mark === "wrong" && <Icon name="warning" size={12} />}
          {fact.mark === "busy" && <i aria-hidden="true" className={clsx(styles.dot, !still && breathing)} />}
          <span>{fact.meta}</span>
        </span>
      )}
    </>
  );
}

export function Facts({ setup, readOnly = false }: { setup: Setup; readOnly?: boolean }) {
  const tx = useTx();
  const look = useSetup((s) => s.look);
  const open = useSetup((s) => s.open);
  const root = useRef<HTMLDivElement>(null);
  const offer = useId();
  const [menu, setMenu] = useState<{ fact: MenuFact; anchor: HTMLElement } | null>(null);
  // The host forgets the command of a way that is not chosen; here it can be chosen again.
  const chosen = setup.design?.capture ?? null;
  const [command, setCommand] = useState(chosen);
  if (chosen !== null && chosen !== command) setCommand(chosen);
  const still = readOnly || !setup.reading;
  const shown = open && "fact" in open ? open.fact : null;

  const press = (fact: Fact, anchor: HTMLElement) => {
    if (fact.value === null) return;
    if (isMenu(fact.id)) setMenu(menu ? null : { fact: fact.id, anchor });
    else useSetup.setState({ open: shown === fact.id ? null : { fact: fact.id } });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!/^Arrow/.test(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const from = (e.target as HTMLElement).closest<HTMLElement>("[data-fact]");
    if (!from || !root.current?.contains(from)) return;
    e.preventDefault();
    const at = from.getBoundingClientRect();
    const across = e.key === "ArrowLeft" || e.key === "ArrowRight";
    const sign = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const far = (r: DOMRect) => (across ? r.left - at.left : r.top - at.top) * sign;
    const beside = (r: DOMRect) => Math.abs(across ? r.top - at.top : r.left - at.left);
    const [next] = [...root.current.querySelectorAll<HTMLElement>("[data-fact]")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => far(r) > AWAY && beside(r) < SAME)
      .sort((a, b) => far(a.r) - far(b.r));
    if (next) next.el.focus();
    else if (e.key === "ArrowDown")
      root.current.closest("[data-setup]")?.querySelector<HTMLElement>("[data-card] > button")?.focus();
  };

  const cell = (fact: Fact, at: number) => {
    const inside = (
      <>
        <span className={styles.name}>{fact.name}</span>
        {fact.value === null ? (
          <i aria-hidden="true" className={clsx(styles.wait, WAITS[at % WAITS.length], !still && breathing)} />
        ) : (
          <Value fact={fact} still={still} />
        )}
      </>
    );
    if (readOnly)
      return (
        <div key={fact.id} role="listitem" aria-label={fact.say} className={clsx(styles.fact, styles.whole)}>
          {inside}
        </div>
      );
    return (
      <button
        key={fact.id}
        type="button"
        data-fact={fact.id}
        className={clsx(styles.fact, styles.cell)}
        aria-label={fact.say}
        aria-disabled={fact.value === null || undefined}
        aria-haspopup={isMenu(fact.id) ? "menu" : "dialog"}
        aria-expanded={isMenu(fact.id) ? menu?.fact === fact.id : shown === fact.id}
        onClick={(e) => press(fact, e.currentTarget)}
        data-tooltip-focus=""
        {...tooltipAttrs(fact.say, undefined, true)}
      >
        {inside}
        {fact.value !== null && (
          <span aria-hidden="true" className={styles.more}>
            <Icon name="chevron-down" size={12} />
          </span>
        )}
      </button>
    );
  };

  const offered = readOnly || setup.reading ? undefined : setup.sources.find(isOffered);
  const cells = (
    <div
      ref={root}
      role={readOnly ? "list" : "group"}
      aria-label={tx("What was found")}
      className={styles.facts}
      onKeyDown={readOnly ? undefined : onKeyDown}
    >
      {factGroups(setup, look).map((facts) => (
        <div key={facts[0]!.id} role="presentation">
          {facts.map(cell)}
        </div>
      ))}
      {menu && (
        <Menu
          open
          onClose={() => setMenu(null)}
          anchor={menu.anchor}
          title={MENU_TITLES[menu.fact]}
          items={
            menu.fact === "branch"
              ? branchItems(setup)
              : menu.fact === "finish"
                ? finishItems(setup, !!look?.canOpenPullRequests)
                : menu.fact === "limits"
                  ? limitItems(setup)
                  : designItems(setup, command)
          }
        />
      )}
    </div>
  );
  return (
    <>
      {cells}
      {offered && (
        <p className={styles.offer}>
          <span id={offer}>{tx("Jira is signed in here, and this project does not name its tickets.")}</span>
          <Button
            variant="ghost"
            size="small"
            aria-describedby={offer}
            onClick={() => void executeAction("factory.setup.source.bringBack", { source: offered.id })}
          >
            Add It
          </Button>
        </p>
      )}
    </>
  );
}
