/** Which states of a board are worth a drawing: how it starts, each switch turned once, and how it ends. */
import { wrappedBoard, type Board, type Switch } from "./board.ts";

/** What the book takes in one frame: `MOST_STATES` of `crates/ide-design/src/check.rs`. */
export const MOST_STATES = 24;
export const FIRST_STATE = "Usual";
export const LAST_STATE = "At the end";
/** How long a board that plays by itself is left alone before its last state is drawn. */
export const PLAY_MS = 30_000;

export interface PlannedState {
  title: string;
  props: Record<string, unknown>;
  /** The switch that was turned. Empty for the first state, and for those somebody asked for. */
  turned: string;
  /** Somebody asked for it by name, so it stays when there are too many. */
  asked?: boolean;
  /** Words to click, one after the other. */
  click?: string[];
  /** Drawn after `PLAY_MS`, when the board plays by itself. */
  atEnd?: boolean;
}

export interface Click {
  board: string;
  title: string;
  click: string[];
}

export function planStates(board: Board, extra: { shownBy?: Board[]; clicks?: Click[] } = {}): PlannedState[] {
  const usual = usualProps(board);
  const states: PlannedState[] = [{ title: FIRST_STATE, props: usual, turned: "" }];
  for (const other of extra.shownBy ?? []) {
    const wrapped = wrappedBoard(other);
    if (wrapped?.name !== board.name) throw new Error(`${other.name} does not only show ${board.name}`);
    states.push({ title: other.title, props: { ...usual, ...wrapped.props }, turned: "", asked: true });
  }
  for (const [name, options] of switchesOf(board)) {
    for (const option of options) {
      if (option === usual[name]) continue;
      const props = { ...usual, [name]: option };
      if (states.some((state) => sameProps(state.props, props))) continue;
      states.push({ title: stateTitle(name, option), props, turned: name });
    }
  }
  for (const { board: name, title, click } of extra.clicks ?? []) {
    if (name === board.name) states.push({ title, props: usual, turned: "", asked: true, click });
  }
  states.push({ title: LAST_STATE, props: usual, turned: "", atEnd: true });
  return tellApart(states);
}

/** Every switch as the board has it at first, in the dark theme. */
export function usualProps(board: Board): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, entry] of Object.entries(board.switches)) {
    const dark = name === "theme" ? entry.options?.find((option) => /dark/i.test(String(option))) : undefined;
    const value = dark ?? entry.default;
    if (value !== undefined) props[name] = value;
  }
  return props;
}

function switchesOf(board: Board): [string, unknown[]][] {
  const values = (entry: Switch) => entry.options ?? (entry.editor === "boolean" ? [false, true] : []);
  return Object.entries(board.switches)
    .filter(([name]) => name !== "theme")
    .map(([name, entry]) => [name, values(entry)]);
}

const sameProps = (one: Record<string, unknown>, other: Record<string, unknown>): boolean =>
  [...new Set([...Object.keys(one), ...Object.keys(other)])].every((name) => String(one[name]) === String(other[name]));

/** `nothing` → "Nothing", `tb:Open In` → "Open In", a switch `menuIcons` turned off → "Without menu icons". */
export function stateTitle(name: string, option: unknown): string {
  const text = String(option);
  if (text === "true" || text === "false") {
    const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return text === "true" ? capital(words) : `Without ${words}`;
  }
  return capital(text.replace(/^[a-z]+:(?=[A-Z])/, "")) || "Nothing";
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What an option says before its colon: `mod` of `mod:Open In`. */
export const areaOf = ({ turned, props }: PlannedState): string | undefined =>
  (turned && /^([a-z]+):(?=[A-Z])/.exec(String(props[turned]))?.[1]) || undefined;

/** Two states never have one title: the switch, then what the option said before its colon, then a number. */
function tellApart(states: PlannedState[]): PlannedState[] {
  const taken = new Set<string>();
  return states.map((state) => {
    const names = [state.title, `${state.title} (${areaOf(state) ?? (state.turned || "again")})`];
    let title = names.find((name) => !taken.has(name.toLowerCase()));
    for (let count = 2; !title; count++) {
      if (!taken.has(`${state.title} ${count}`.toLowerCase())) title = `${state.title} ${count}`;
    }
    taken.add(title.toLowerCase());
    return { ...state, title };
  });
}

export interface Chosen<T> {
  kept: T[];
  /** Different from all others, but more than `most`. */
  left: T[];
}

/**
 * Drops drawings that are the same as an earlier one, then keeps at most `most`: the first, those somebody asked for,
 * and of the others some of every switch, so a long switch does not push a short one out.
 */
export function chooseStates<T extends { state: PlannedState; html: string }>(
  drawn: T[],
  most: number = MOST_STATES,
): Chosen<T> {
  const seen = new Set<string>();
  const different = drawn.filter(({ html }) => !seen.has(html) && seen.add(html));
  const rank = new Map<T, number>();
  const turns = new Map<string, number>();
  different.forEach((one, index) => {
    const { turned, asked } = one.state;
    const turn = turns.get(turned) ?? 0;
    if (turned) turns.set(turned, turn + 1);
    rank.set(one, index === 0 ? -2 : asked ? -1 : turn);
  });
  const kept = new Set([...different].sort((one, other) => rank.get(one)! - rank.get(other)!).slice(0, most));
  return { kept: different.filter((one) => kept.has(one)), left: different.filter((one) => !kept.has(one)) };
}
