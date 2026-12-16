/** Flows Claude proposes: refused or proven before anyone sees them, waiting here until kept. */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { relativePath, useProject } from "@/platform/project";
import { routeName } from "./cover";
import { writeText } from "./files";
import { tx } from "@/platform/i18n";
import { parseFlow, slug, type FlowStep } from "./flowFile";
import { rememberKept } from "./learn";
import { covers, flowText, isProven, judge, refusals, stepsOf, type Proof, type ProposedStep } from "./good";
import { entries, flowsDir, loadApi, useApi } from "./project";
import { startRun, troubleOf } from "./runs";
import { startApi } from "./send";
import { resolveFrom } from "./setup";

export interface Proposal {
  id: string;
  path: string;
  rel: string;
  title: string;
  summary: string;
  text: string;
  /** The flow it changes, as it is in the file; null for a new one. */
  before: string | null;
  catches: readonly string[];
  untested: readonly string[];
  agent: string | null;
  /** `help`: not good after three tries, or it can't be tried. `bug`: the API answers wrong. */
  state: "proving" | "ready" | "fixing" | "help" | "bug";
  tries: number;
  proof: Proof | null;
  at: number;
  /** Indexes of the steps to leave out when it is kept. */
  without: readonly number[];
}

export const MAX_TRIES = 3;

/** What went wrong with it, for a person: `problems` tells Claude what to change. */
export function whyNot(p: Proposal): string {
  const at = p.proof?.went?.findIndex((w) => w.state === "failed") ?? -1;
  const step = parseFlow(p.text).steps[at];
  if (!step) return p.proof?.problems[0] ?? "";
  const { status, failed } = p.proof!.went![at]!;
  const wanted = step.checks.find((c) => c.subject === "status" && c.op === "is")?.value;
  const title = step.title ?? step.id ?? step.url;
  if (status !== null && wanted && String(status) !== wanted) return tx`${title} answered ${status}, not ${wanted}`;
  return failed.length ? tx`${title}: “${failed[0]}” failed` : (p.proof?.problems[0] ?? "");
}

/** The user asks for something: what was tried before no longer counts. */
export const startOver = (id: string) =>
  useProposals.setState((s) => ({ list: s.list.map((p) => (p.id === id ? { ...p, tries: 0 } : p)) }));

export const useProposals = create<{ list: readonly Proposal[]; building: readonly string[] }>(() => ({
  list: [],
  building: [],
}));

const put = (p: Proposal) =>
  useProposals.setState((s) => ({
    list: s.list.some((x) => x.id === p.id) ? s.list.map((x) => (x.id === p.id ? p : x)) : [...s.list, p],
  }));

export const change = (id: string, by: Partial<Proposal>) =>
  useProposals.setState((s) => ({ list: s.list.map((p) => (p.id === id ? { ...p, ...by } : p)) }));

export const discard = (id: string) => useProposals.setState((s) => ({ list: s.list.filter((p) => p.id !== id) }));

/** Proposals someone can decide on. */
export const toReview = (list: readonly Proposal[]) =>
  list.filter((p) => p.state !== "proving" && p.state !== "fixing");

/** The proposed file without the steps left out. */
export function keptText(p: Proposal): string {
  if (!p.without.length) return p.text;
  const flow = parseFlow(p.text);
  return flowText(
    p.title,
    flow.as,
    flow.steps.filter((_, i) => !p.without.includes(i)),
  );
}

export async function keep(id: string): Promise<void> {
  const p = useProposals.getState().list.find((x) => x.id === id);
  if (!p) return;
  const text = keptText(p);
  await writeText(p.path, text);
  if (p.agent) rememberKept(p.path, text);
  discard(id);
  await loadApi();
}

export interface ProposeArgs {
  title: string;
  summary?: string;
  profile?: string;
  steps: ProposedStep[];
  catches?: string[];
  untested?: string[];
  /** What the API does wrong, when a check fails because of it. */
  bug?: string;
  path?: string;
}

/** A free file name for a new flow. */
function newPath(title: string): string {
  const taken = new Set([
    ...useApi.getState().flows.map((f) => f.path),
    ...useProposals.getState().list.map((p) => p.path),
  ]);
  const base = `${flowsDir()}/${slug(title)}`;
  let path = `${base}.http`;
  for (let n = 2; taken.has(path); n++) path = `${base}-${n}.http`;
  return path;
}

/** Runs the steps from nothing, twice, trying their checks on broken answers. */
export async function prove(
  path: string,
  title: string,
  text: string,
  steps: readonly FlowStep[],
  agent: string | null,
): Promise<Proof> {
  const { address } = useApi.getState();
  const run = (proving: boolean) => startRun(`prove:${path}`, { path, text, title, address, prove: proving }, agent);
  let first = await run(true);
  if (first.results.some((r) => troubleOf(r) === "notRunning")) {
    try {
      await startApi();
      first = await run(true);
    } catch (e) {
      return judge(title, steps, first, null, e instanceof Error ? e.message : String(e));
    }
  }
  const trouble = first.results.find((r) => troubleOf(r) !== null);
  if (trouble) return judge(title, steps, first, null, trouble.error);
  return judge(title, steps, first, first.passed ? await run(false) : null, null);
}

/** `propose_flow`: what Claude is told. */
export async function propose(args: ProposeArgs, agent: string | null): Promise<string> {
  const { root, flows, openapi, profiles } = useApi.getState();
  const endpoints = entries();
  const steps = stepsOf(args.steps ?? []);
  const title = (args.title ?? "").trim();
  const given = args.path && root ? resolveFrom(root, args.path) : null;
  const open = useProposals.getState().list.find((p) => (given ? p.path === given : p.title === title));
  const path = given ?? open?.path ?? newPath(title);
  const before = flows.find((f) => f.path === path)?.text ?? null;
  const reasons = refusals(steps, {
    endpoints,
    openapi,
    flows: flows.map((f) => ({ path: f.path, title: f.title, flow: f.flow })),
    path,
    profiles: profiles.map((p) => p.name),
  });
  if (!title) reasons.unshift("It has no title. Name it after what a person does.");
  if (reasons.length) return `Not written. Fix these and propose it again:\n${reasons.map((r) => `- ${r}`).join("\n")}`;

  const text = flowText(title, args.profile ?? null, steps);
  const tries = (open?.tries ?? 0) + 1;
  const proposal: Proposal = {
    id: open?.id ?? `${path}:${Date.now()}`,
    path,
    rel: relativePath(root ?? "", path),
    title,
    summary: args.summary ?? "",
    text,
    before,
    catches: args.catches ?? [],
    untested: args.untested ?? [],
    agent,
    state: "proving",
    tries,
    proof: null,
    at: Date.now(),
    without: [],
  };
  put(proposal);
  useProposals.setState((s) => ({ building: s.building.filter((b) => b !== title) }));
  // Some agents escape the quotes a second time.
  const bug = args.bug?.trim().replaceAll('\\"', '"');
  let proof = await prove(path, title, text, steps, agent);
  if (bug && !proof.blocked && !proof.apiBug) {
    if (proof.ranFromNothing)
      proof = {
        ...proof,
        problems: [...proof.problems, `It passes, so nothing checks this bug: ${bug} Add the check that fails.`],
      };
    else proof = { ...proof, apiBug: bug };
  }
  const done = (state: Proposal["state"]) => put({ ...proposal, proof, state });

  if (proof.blocked) {
    done("help");
    return `The flow is written but not proven: ${proof.blocked} The user was told. Don't work around it.`;
  }
  if (proof.apiBug) {
    done("bug");
    return (
      `This looks like a bug in the API, not in the flow: ${proof.problems.join("; ")}. Don't change the check to make ` +
      `it pass. The user sees it with "Fix the Code" and "The Docs Are Wrong". Tell them what you found and where.`
    );
  }
  if (isProven(proof)) {
    done("ready");
    if (root) void executeAction("http.reviewFlows", { quiet: true });
    const routes = covers(parseFlow(text), endpoints).map(routeName);
    return (
      `Proven: it ran from nothing twice, its checks notice ${proof.noticed.length} of ${proof.noticed.length} broken ` +
      `answers, and it follows the rules. It covers ${routes.join(", ")}. It waits for the user to keep it, as ${proposal.rel}; don't write the file yourself.`
    );
  }
  const problems = proof.problems.map((r) => `- ${r}`).join("\n");
  if (tries >= MAX_TRIES) {
    done("help");
    return `Still not good after ${tries} tries:\n${problems}\nLeave this one: the user sees it needs their help. Build the flows that are left, then ask the user the one thing you need to know about it.`;
  }
  done("fixing");
  return `Not good yet (try ${tries} of ${MAX_TRIES}):\n${problems}\nFix these and call propose_flow again with the same title.`;
}

/** "Building": what Claude said it would cover, until the flow arrives. */
export const setBuilding = (titles: readonly string[]) => useProposals.setState({ building: titles });

const WAITING_KEY = "openidea.api.proposals.v1";

function waiting(): Record<string, Proposal[]> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(WAITING_KEY) ?? "{}") as Record<string, Proposal[]>;
  } catch {
    return {};
  }
}

/** Each project has its own, and what waits for review outlives the app. */
export function installProposals(): () => void {
  const rootNow = () => useProject.getState().project?.root ?? null;
  let root: string | null = null;
  const open = () => {
    if (rootNow() === root) return;
    root = rootNow();
    useProposals.setState({ list: (root && waiting()[root]) || [], building: [] });
  };
  open();
  const offProject = useProject.subscribe(open);
  const offList = useProposals.subscribe((s, p) => {
    if (!root || s.list === p.list) return;
    const { [root]: _, ...others } = waiting();
    const list = toReview(s.list);
    try {
      globalThis.localStorage?.setItem(WAITING_KEY, JSON.stringify(list.length ? { ...others, [root]: list } : others));
    } catch {
      // They then last as long as the app runs.
    }
  });
  return () => {
    offProject();
    offList();
  };
}
