/** What the pages about repositories know: the network as it was read last, and the words and rows made of it. */
import { useEffect } from "react";
import { create } from "zustand";
import { t, tx, useI18n } from "@/platform/i18n";
import { onIdeEvent, type FactorySnapshot } from "@/platform/ipc";
import { factoryClient } from "../../client";
import { age, clock, day, daysAgo, duration, money, now } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import type {
  CodePlace,
  ConnectionKind,
  Network,
  NetworkChange,
  NetworkRepository,
  ReadingEstimate,
  ReadingRun,
  RepositoryLink,
} from "../../shared/networkTypes";
import { HOME, type RepositoryId, type RepositorySummary, type WithRepositories } from "../../shared/repositoryTypes";
import { onOtherProject, useFactory } from "../../store";

// ---------------------------------------------------------------------------
// Reading it

interface Known {
  network: Network | null;
  /** Why it could not be read; what was read before stays. */
  error: string | null;
  /** The project it was asked for. */
  of: string | null;
}

const NOTHING: Known = { network: null, error: null, of: null };
export const useKnownNetwork = create<Known>(() => NOTHING);

let turn = 0;
let running: Promise<void> | null = null;
let after: Promise<void> | null = null;

async function read(): Promise<void> {
  const mine = ++turn;
  try {
    const network = await factoryClient().network();
    if (mine === turn) useKnownNetwork.setState({ network, error: null });
  } catch (e) {
    if (mine === turn) useKnownNetwork.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}

/** Reads it again. A call during a read gets the one read that follows it. */
export function readNetwork(): Promise<void> {
  if (running) return (after ??= running.then(() => ((after = null), readNetwork())));
  running = read().finally(() => (running = null));
  return running;
}

onOtherProject(() => {
  turn++;
  useKnownNetwork.setState(NOTHING);
});

/** Follows what the host says of it, once somebody has looked at it. */
export const followNetwork = (): (() => void) =>
  onIdeEvent("factoryChanged", (e) => {
    if ((e as { network?: boolean }).network && useKnownNetwork.getState().of !== null) void readNetwork();
  });

/** `null` until it was read: once for a project, and again whenever the host says that it changed. */
export function useNetwork(): Network | null {
  const project = useFactory((s) => s.factory?.projectId ?? null);
  useEffect(() => {
    if (project === null || useKnownNetwork.getState().of === project) return;
    useKnownNetwork.setState({ of: project });
    void readNetwork();
  }, [project]);
  return useKnownNetwork((s) => (s.of === project ? s.network : null));
}

// ---------------------------------------------------------------------------
// Repositories and what connects them

export const repositoryIn = (network: Network, id: RepositoryId): NetworkRepository | undefined =>
  network.repositories.find((r) => r.id === id);

export const homeOf = (network: Network): NetworkRepository | undefined => network.repositories.find((r) => r.home);

/** Connections in use whose other end is known. */
const joined = (network: Network) => network.connections.filter((c) => !c.unused && c.to !== null);

/** What `id` uses of others, and what others use of it. What nobody provides is in `ownerless`. */
export function connectionsOf(
  network: Network,
  id: RepositoryId,
): { uses: RepositoryLink[]; usedBy: RepositoryLink[] } {
  const all = joined(network);
  return { uses: all.filter((c) => c.from === id), usedBy: all.filter((c) => c.to === id) };
}

/** What is used and nobody was found for. */
export const ownerless = (network: Network): RepositoryLink[] =>
  network.connections.filter((c) => !c.unused && c.to === null);

/** How many things home uses of `id`, and `id` of home. */
export function withHome(network: Network, id: RepositoryId): { uses: number; usedBy: number } {
  const { uses, usedBy } = connectionsOf(network, id);
  return {
    uses: usedBy.filter((c) => c.from === HOME).length,
    usedBy: uses.filter((c) => c.to === HOME).length,
  };
}

/** One step further than home's neighbours: only its name is known. */
function isBeyond(network: Network, r: NetworkRepository): boolean {
  if (r.home || r.depth !== "name" || r.state === "leftOut") return false;
  const { uses, usedBy } = withHome(network, r.id);
  // One the person added is connected with nothing yet, and belongs to the list.
  return uses + usedBy === 0 && r.state === "notRead" && metThrough(network, r.id) !== undefined;
}

export const beyond = (network: Network): NetworkRepository[] =>
  network.repositories.filter((r) => isBeyond(network, r));

/** The neighbour a repository further away is connected with. */
export function metThrough(network: Network, id: RepositoryId): NetworkRepository | undefined {
  const { uses, usedBy } = connectionsOf(network, id);
  const by = uses[0]?.to ?? usedBy[0]?.from;
  return by === undefined ? undefined : repositoryIn(network, by);
}

export const leftOut = (network: Network): NetworkRepository[] =>
  network.repositories.filter((r) => !r.home && r.state === "leftOut");

/**
 * The repositories of the list: home, what home uses most, what uses home, and last what could not be read. Those
 * that are alike keep the order the host gave them.
 */
export function listed(network: Network): NetworkRepository[] {
  const rows = network.repositories
    .filter((r) => r.home || (r.state !== "leftOut" && !isBeyond(network, r)))
    .map((r) => ({ r, ...withHome(network, r.id) }));
  const last = (r: NetworkRepository) => (r.state === "noAccess" ? 1 : 0);
  return rows
    .sort(
      (a, b) =>
        Number(b.r.home) - Number(a.r.home) || last(a.r) - last(b.r) || b.uses - a.uses || b.usedBy - a.usedBy,
    )
    .map(({ r }) => r);
}

export interface Counts {
  repositories: number;
  connections: number;
  noOwner: number;
}

/** The numbers of the page's head, of what stands under it: names one step further are not in them. */
export function countsOf(network: Network): Counts {
  const rows = new Set(listed(network).map((r) => r.id));
  return {
    repositories: rows.size,
    connections: joined(network).filter((c) => rows.has(c.from) && rows.has(c.to!)).length,
    noOwner: ownerless(network).length,
  };
}

export function countWords({ repositories, connections, noOwner }: Counts): string {
  const words = [
    t("factory.repos.repositories", { count: repositories }),
    t("factory.repos.connections", { count: connections }),
  ];
  if (noOwner > 0) words.push(t("factory.repos.noOwner", { count: noOwner }));
  return words.join(t("factory.comma"));
}

// ---------------------------------------------------------------------------
// Which page it is

export type Page =
  /** Nothing leads out of home, or home was not read yet. */
  | "alone"
  /** Neighbours were found and nobody has said yet that they may be read. */
  | "first"
  /** They are read for the first time. */
  | "reading"
  | "list";

const isUnread = (r: NetworkRepository) =>
  r.readMs === null && (r.state === "notRead" || r.state === "waiting" || r.state === "reading");

export function pageOf(network: Network): Page {
  const others = listed(network).filter((r) => !r.home);
  const { run } = network;
  if (others.length === 0) return ownerless(network).length > 0 ? "list" : "alone";
  const known = others.filter((r) => r.readMs !== null);
  if (run) {
    // Later runs go on inside the list, which has what was read before.
    const isFirst = known.every((r) => run.ids.includes(r.id));
    const left = run.ids.some((id) => id !== HOME && others.some((r) => r.id === id && isUnread(r)));
    return isFirst && left ? "reading" : "list";
  }
  return known.length === 0 && others.some((r) => r.state === "notRead") ? "first" : "list";
}

// ---------------------------------------------------------------------------
// Words

const nameOfFile = (path: string) => path.split("/").findLast(Boolean) ?? path;

/** "GeoClient.cs:22", for a row; `fullPlace` is for its tooltip. */
export const placeText = (place: CodePlace): string => `${nameOfFile(place.path)}:${place.line + 1}`;
export const fullPlace = (place: CodePlace): string => `${place.path}:${place.line + 1}`;

/** "12 min ago"; where there is no time to tell, why not. */
export function readWords(repository: NetworkRepository): string {
  switch (repository.state) {
    case "waiting":
    case "reading":
      return tx("Being read");
    case "noAccess":
      return tx("Not read: you have no access");
    case "failed":
      return tx("Could not be read");
    case "leftOut":
      return tx("Left out");
    default:
      return repository.readMs === null ? tx("Not read yet") : tx`${age(now() - repository.readMs)} ago`;
  }
}

const KINDS: Readonly<Record<Exclude<ConnectionKind, "queue">, string>> = {
  endpoint: "API",
  event: "Event",
  package: "Package",
  pipeline: "Pipeline",
  setting: "Setting",
  database: "Database",
};
/** A queue has a text of its own: "Queue" alone is what a button does with a message. */
export const kindWord = (kind: ConnectionKind): string =>
  kind === "queue" ? t("factory.repos.queue") : tx(KINDS[kind]);

/** What the team does there; "" where nobody can work or nobody has asked. */
export function teamWord(r: NetworkRepository, factory: WithRepositories): string {
  if (r.home) return tx("Home");
  if (r.state === "noAccess") return "";
  switch (summaryOf(factory, r.id)?.work) {
    case "works":
      return tx("Works here");
    case "asked":
      return tx("Asks you");
    case "preparing":
      return tx("Gets ready");
    case "stopped":
      return tx("Stopped");
    default:
      return tx("Read only");
  }
}

export const summaryOf = (factory: WithRepositories, id: RepositoryId): RepositorySummary | undefined =>
  factory.repositories?.find((r) => r.id === id);

/** Why nobody was found for it, in the host's words or by what kind of thing it is. */
export function lostWords(link: RepositoryLink): string {
  if (link.steps.length > 0) return link.steps.map((step) => worded(step)).join(" ");
  return link.kind === "event" || link.kind === "queue"
    ? tx("Nobody is seen reading it")
    : tx("No repository answers it");
}

/** Where it is hosted, or that it is here already. */
export function whereWords(r: NetworkRepository, factory: WithRepositories): string {
  if (r.state === "noAccess") return tx("no access");
  if (summaryOf(factory, r.id)?.root) return tx("on this machine");
  const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^/:]+)/i.exec(r.remote ?? "")?.[1]?.toLowerCase() ?? "";
  if (/(?:^|\.)(?:dev\.azure|visualstudio)\.com$/.test(host)) return "Azure DevOps";
  return host === "github.com" ? "GitHub" : host;
}

/** The line that leads to a neighbour, or from it to home. */
export function leadsTo(network: Network, id: RepositoryId): CodePlace | null {
  const { uses, usedBy } = connectionsOf(network, id);
  return usedBy.find((c) => c.from === HOME && c.uses)?.uses ?? uses.find((c) => c.to === HOME && c.uses)?.uses ?? null;
}

/** Under a dollar with its cents: "$0.55", "$4". */
const roughly = (usd: number) => (usd < 1 ? money(usd) : `$${Math.round(usd)}`);

/** "About 10 min and $4, within your limits", for as many as are ticked. */
export function estimateWords(estimate: ReadingEstimate, count: number, spend?: FactorySnapshot["usage"]["spendUsd"]) {
  if (estimate.repositories === 0 || count === 0) return "";
  const part = count / estimate.repositories;
  const cost = estimate.costUsd * part;
  const about = tx`About ${duration(estimate.ms * part)} and ${roughly(cost)}`;
  if (!spend || spend.limit === null) return about;
  return spend.reserved + cost <= spend.limit
    ? tx`${about}, within your limits`
    : tx`${about}, more than your limit leaves`;
}

/** "3 of 7, $1.10 so far, about 6 min to go". */
export function runWords(run: ReadingRun): string {
  const [done, all] = [run.done, run.ids.length];
  if (run.stopped) return tx`Stopped. ${done} of ${all} are read and can be used`;
  const words = [tx`${done} of ${all}`];
  if (run.costUsd > 0) words.push(tx`${money(run.costUsd)} so far`);
  if (run.leftMs !== null) words.push(tx`about ${duration(run.leftMs)} to go`);
  return words.join(t("factory.comma"));
}

// ---------------------------------------------------------------------------
// What changed

const WEEK = 7;

function weekday(ms: number, weekday: "short" | "long"): string {
  const { locale } = useI18n.getState();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { weekday }).format(ms);
}

/** "09:00", "Tue", "18 Dec". */
export function shortWhen(ms: number): string {
  const ago = daysAgo(ms);
  return ago <= 0 ? clock(ms) : ago < WEEK ? weekday(ms, "short") : day(ms);
}

function sinceWords(ms: number): string {
  const ago = daysAgo(ms);
  return ago <= 0
    ? tx`Changed since ${clock(ms)}`
    : ago < WEEK
      ? tx`Changed since ${weekday(ms, "long")}`
      : tx`Changed since ${day(ms)}`;
}

/** What the person has not seen, and first what they have to settle. */
export function newsOf(network: Network): { title: string; changes: NetworkChange[] } | null {
  const changes = network.changes
    .filter((c) => !c.undone && (c.conflict || !c.seen))
    .sort((a, b) => Number(b.conflict) - Number(a.conflict) || b.atMs - a.atMs);
  if (changes.length === 0) return null;
  return { title: sinceWords(Math.min(...changes.map((c) => c.atMs))), changes };
}

// ---------------------------------------------------------------------------
// Find

export interface Found {
  repositories: NetworkRepository[];
  links: RepositoryLink[];
}

/** Repositories by name, words and owner; connections by what they are called. */
export function find(network: Network, query: string): Found {
  const words = query.trim().toLowerCase();
  const has = (...texts: (string | null | undefined)[]) => texts.some((text) => text?.toLowerCase().includes(words));
  return {
    repositories: listed(network).filter((r) => has(r.name, r.what, r.owner?.name)),
    links: network.connections.filter((c) => !c.unused && has(c.name)),
  };
}
