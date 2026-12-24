/** What became of a message to the Lead until its answer is there: read, worked on, waiting, stopped or failed. */
import { create } from "zustand";
import { tx as txNow } from "@/platform/i18n";
import type { Delivery, FactorySnapshot, Member, Message } from "@/platform/ipc";
import type { SessionNow, SessionStep } from "@/workbench/contributions";
import { worded } from "./hostWords";
import { oneLine } from "./message-blocks";
import { leadNeedsModel } from "./models";
import { withNames } from "./names";
import { modelName } from "../manage/team";

export type LeadAnswer =
  /** On its way to the factory. */
  | { kind: "sent" }
  /** `text`: what it does, or what this waits for; `said`: the words it writes meanwhile, before them the model that stands in. */
  | { kind: "busy"; text: string; said: string; sinceMs: number; heardMs: number }
  /** The Lead does not answer now: the board says so, and it is sent when it does. */
  | { kind: "held" }
  | { kind: "stopped" }
  /** `raw`: the reason as it came. */
  | { kind: "failed"; text: string; raw: string | null; isModel: boolean };

/** After this long without a sign of life it is said. */
export const SILENT_MS = 60_000;
/** Only what takes longer than this shows for how long. */
export const SHOWS_TIME_MS = 5_000;

/** The host's words under a message the person stopped (`engine/talk.rs`). */
const STOPPED = "You stopped it.";

const isForLead = (d: Delivery, lead: Member | undefined) =>
  d.state !== "forInformation" && (lead ? d.member === lead.name || d.to === lead.name : /^lead$/i.test(d.to));

/** The request in `message` that the Lead answers. */
const toLead = (message: Pick<Message, "deliveries">, lead: Member | undefined): Delivery | undefined =>
  message.deliveries.findLast((d) => isForLead(d, lead));

/** In a prompt, before each request (`prompts::marker`). */
const has = (text: string, id: string) => text.includes(`[board ${id}]`);

/** What each tool of the board does, for who waits. */
const TOOLS: Readonly<Record<string, string>> = {
  board_read: "Reading the plan",
  board_note: "Writing the answer",
  board_pickup: "Passing it on",
  board_lead: "Changing the plan",
  board_comment: "Drafting a reply",
  board_overview: "Writing the overview",
  board_standup: "Writing the standup",
  board_rule: "Writing down a rule",
};

function stepWords({ kind, tool, file }: SessionStep, tx: typeof txNow): string {
  const known = TOOLS[tool];
  if (known) return tx(known);
  if (tool.startsWith("board_")) return tx("Working on the board");
  switch (kind) {
    case "read":
      return file ? tx`Reading ${file}` : tx("Reading the project");
    case "search":
      return tx("Searching the project");
    case "edit":
      return file ? tx`Writing ${file}` : tx("Writing");
    case "execute":
      return tx("Running a command");
    case "fetch":
      return tx("Looking something up");
    case "think":
      return tx("Thinking");
    default:
      return tx("Working");
  }
}

/** What the turn before this message is about, as far as its request says. */
function behindWords(asked: string | null, tx: typeof txNow): string {
  // The first message of a session has all the rules in it, which name everything.
  const request = asked?.startsWith("New on the board") ? asked : "";
  if (/\boverview\b/i.test(request)) return tx("Waits for the Lead to finish the overview");
  if (/\bstandup\b/i.test(request)) return tx("Waits for the Lead to finish the standup");
  return tx("Waits for the Lead to finish what it is doing");
}

const REASONS: readonly (readonly [RegExp, string])[] = [
  [/usage limit|limit reached|rate.?limit|too many requests|\b429\b|quota/i, "The usage limit is reached"],
  [
    /not (?:signed|logged) in|sign in|log ?in|unauthori[sz]ed|authenticat|api key|\b401\b/i,
    "The Lead's agent is not signed in",
  ],
  [/read.?only|another OpenIDEA/i, "The factory's record can only be read now"],
  [/did not begin within/i, "The Lead did not begin within three minutes"],
  [/ended its turn three times/i, "The Lead ended its turn three times without an answer"],
  [/^There is no Lead/i, "There is no Lead to answer it"],
  [
    /network|connect|offline|unreachable|resolve host|ENOTFOUND|timed? ?out/i,
    "The Lead's agent can't reach its service",
  ],
];

const failed = (raw: string | null, tx: typeof txNow): LeadAnswer => ({
  kind: "failed",
  text: tx((raw && REASONS.find(([is]) => is.test(raw))?.[1]) || "The Lead's session stopped"),
  raw: raw && withNames(worded(raw)),
  isModel: false,
});

type Known = Pick<FactorySnapshot, "members" | "host" | "modelTrouble">;

/** `null` when there is nothing to wait for: it was answered, passed on, or never asked the Lead. */
export function leadAnswer(
  message: Pick<Message, "deliveries">,
  factory: Known,
  session: SessionNow | null,
  tx: typeof txNow = txNow,
): LeadAnswer | null {
  const lead = factory.members.find((m) => m.role === "lead");
  const d = toLead(message, lead);
  if (!d) return null;
  if (d.state === "blocked") return d.reason === STOPPED ? { kind: "stopped" } : null;
  const isOpen = d.state === "queued" || d.state === "pickedUp";
  if (!isOpen && d.state !== "notDelivered") return null;
  if (!factory.host.connected)
    return { kind: "failed", text: tx("The factory can't be reached"), raw: null, isModel: false };

  const works = session?.state === "running" || session?.state === "starting" || session?.state === "asks";
  const runs = works && session.asked !== null && has(session.asked, d.id);
  const waits = works && session.waiting.some((text) => has(text, d.id));
  const trouble = factory.modelTrouble?.find((t) => t.role === "lead");
  if (trouble && leadNeedsModel(factory) && !runs) {
    const model = modelName(trouble.model);
    const text = tx`${model} is not available for your account`;
    return { kind: "failed", text, raw: d.reason && withNames(worded(d.reason)), isModel: true };
  }
  // Tried again by itself, it may be at work on what failed a moment ago.
  if (!isOpen && !runs && !waits) return failed(d.reason, tx);
  if (session && !works && session.state !== "idle" && session.heardMs >= d.atMs)
    return failed(session.error ?? (session.state === "limited" ? "limit reached" : null), tx);
  if (lead?.state === "notAnswering" && !runs && !waits) return { kind: "held" };

  const heardMs = Math.max(d.atMs, session?.heardMs ?? 0);
  const [instead, usual] = [trouble?.instead, trouble?.model].map((m) => m && modelName(m));
  const note = instead ? tx`${instead} answers instead of ${usual}` : "";
  const busy = (text: string, said = ""): LeadAnswer => ({
    kind: "busy",
    text,
    said: said || note,
    sinceMs: d.atMs,
    heardMs,
  });
  if (runs) {
    if (session.retrying) return busy(tx("The connection broke. It tries again"));
    if (session.state === "asks") return busy(tx("Waits for a permission"));
    const text = session.step ? stepWords(session.step, tx) : tx("The Lead is reading…");
    // The end of what it says is what is new.
    const last = session.said.split(/\n+/).findLast((line) => line.trim()) ?? "";
    return busy(text, withNames(oneLine(last)));
  }
  if (works && session.asked !== null) return busy(behindWords(session.asked, tx));
  if (d.state === "queued" && d.reason) return busy(withNames(worded(d.reason)));
  return busy(tx("The Lead is reading…"));
}

/** Messages on their way from a box, by the place of the box. */
export const useSending = create<Readonly<Record<string, boolean>>>(() => ({}));

/** Runs `send` while the place shows that something is on its way. */
export async function whileSent<T>(place: string, send: () => Promise<T>): Promise<T> {
  useSending.setState({ [place]: true });
  try {
    return await send();
  } finally {
    useSending.setState({ [place]: false });
  }
}
