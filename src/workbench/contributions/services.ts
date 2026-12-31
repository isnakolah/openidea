import { Fragment, createElement, type ComponentType, type ReactNode } from "react";
import type { AgentTask, DataSource, WorkflowCard, WorkflowCardKind } from "@/bindings";
import { notifyEach } from "@/platform/listeners";
import type { MenuItem } from "@/ui/Menu";
import type { TreeReorder } from "@/ui/Tree";
import { create } from "zustand";
import { toolWindowService } from "./shellServices";

/**
 * A view in the Services tool window (IDEA's Services: Docker, HTTP requests,
 * database consoles…), one header tab each.
 */
export interface ServiceViewContribution {
  id: string;
  title: string;
  icon: string;
  /** Tab order; lower first. */
  order?: number;
  component: ComponentType;
  /** Extra Services header controls while this view is selected. */
  headerActions?: ComponentType;
  /** Listed only once shown with `showServiceView` (a request ran…), like `stripe: "onUse"`. */
  onUse?: boolean;
}

/** A node of the Services tree; `key` is unique across providers (prefix it with the provider id). */
export interface ServiceTreeItem {
  key: string;
  label: string;
  icon: string;
  /** Shows a loading spinner instead of `icon` (e.g. while a service is starting). */
  loading?: boolean;
  /** Grey text after the label (status, counts…). */
  detail?: string;
  /** Greyed label (stopped, not running). */
  dim?: boolean;
  /** Expanded the first time the node appears. */
  expanded?: boolean;
  /** Shows an expander before its children are known (the provider's `expand` loads them). */
  expandable?: boolean;
  /** Undefined for leaves. */
  children?: ServiceTreeItem[];
}

/** A toolbar button the Services tree shows for the selected node. */
export interface ServiceItemAction {
  id: string;
  title: string;
  icon: string;
  shortcut?: string;
  tone?: "default" | "danger";
  disabled?: boolean;
  run(): void;
}

/**
 * Top-level nodes of the Services tree (IDEA's ServiceViewContributor): Docker
 * connections, run configurations… Each provider owns its nodes' toolbar,
 * context menu and detail pane, and adds entries to the "Add Service" menu.
 */
export interface ServiceProviderContribution {
  id: string;
  /** Root order; lower first. */
  order?: number;
  /** React hook: this provider's root nodes (none: nothing shown). */
  useRoots(): ServiceTreeItem[];
  /** Keeps the provider's data live while the tree is shown; returns a disposer. */
  watch?(): () => void;
  /** Toolbar buttons for a selected node of this provider. */
  actions?(item: ServiceTreeItem): ServiceItemAction[];
  /** Inline quick-action buttons shown directly on a tree row. */
  rowActions?(item: ServiceTreeItem): ServiceItemAction[];
  menu?(item: ServiceTreeItem): MenuItem[];
  /**
   * Several selected nodes, all of this provider: toolbar buttons and menu entries that
   * replace the same-keyed ones merged from each node's own, so that one dialog covers
   * them all (a merged entry would open one per node, and a merged `…` entry is disabled).
   */
  batchActions?(items: ServiceTreeItem[]): ServiceItemAction[];
  batchMenu?(items: ServiceTreeItem[]): MenuItem[];
  /** The service a node stands for, as other contributors see it (plugins' Services menus); null for groups. */
  context?(item: ServiceTreeItem): ServiceContext | null;
  /** Double click / Enter. */
  activate?(item: ServiceTreeItem): void;
  /** Jump to Source (F4 / ⌘↓); a provider without it activates the node instead. */
  jumpToSource?(item: ServiceTreeItem): void;
  /** A node of this provider became the lead selection. */
  select?(item: ServiceTreeItem): void;
  /** A node of this provider was expanded or collapsed. */
  expand?(item: ServiceTreeItem, expanded: boolean): void;
  /** Right pane for a selected node. */
  detail?: ComponentType<{ item: ServiceTreeItem }>;
  /** Status line above the tree (a long operation in progress…); renders null when idle. */
  banner?: ComponentType;
  /** Entries of the "Add Service" (+, ⌘N) menu. */
  addMenu?(): MenuItem[];
  /** Optional sibling display ordering; does not move services between groups. */
  reorder?: TreeReorder<ServiceTreeItem>;
}

/** A selected Services node as contributors outside its provider see it. */
export interface ServiceContext {
  /** The provider's id: `run`, `docker`. */
  provider: string;
  /** Stable within the provider: a run configuration's id, a container's id. */
  id: string;
  /** `spring-boot`, `application`, … (a run configuration's kind), `docker-container`. */
  kind: string;
  name: string;
  running: boolean;
  /** When a run configuration backs the service. */
  runConfigurationId?: string;
}

/**
 * Entries other features add to the Services tree's context menu and toolbar for the
 * selected services (all of which have a {@link ServiceContext}).
 */
export interface ServiceSelectionContribution {
  id: string;
  menu?(services: ServiceContext[]): MenuItem[];
  actions?(services: ServiceContext[]): ServiceItemAction[];
}

const serviceSelectionItems = new Map<string, ServiceSelectionContribution>();

export function registerServiceSelectionItems(c: ServiceSelectionContribution): () => void {
  serviceSelectionItems.set(c.id, c);
  return () => {
    if (serviceSelectionItems.get(c.id) === c) serviceSelectionItems.delete(c.id);
  };
}

export function serviceSelectionContributions(): ServiceSelectionContribution[] {
  return [...serviceSelectionItems.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export const useServiceProviders = create<{ providers: Map<string, ServiceProviderContribution> }>(() => ({
  providers: new Map(),
}));

export function registerServiceProvider(p: ServiceProviderContribution): () => void {
  useServiceProviders.setState((s) => ({ providers: new Map(s.providers).set(p.id, p) }));
  return () =>
    useServiceProviders.setState((s) => {
      if (s.providers.get(p.id) !== p) return s;
      const providers = new Map(s.providers);
      providers.delete(p.id);
      return { providers };
    });
}

export function serviceProviders(map = useServiceProviders.getState().providers): ServiceProviderContribution[] {
  return [...map.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id));
}

/** The Services tool window, which hosts the service views. */
export const SERVICES_WINDOW = "services";
export const useActiveServiceView = create<{ active: string | null; used: ReadonlySet<string> }>(() => ({
  active: null,
  used: new Set(),
}));

/** Selects a service view and opens the Services tool window. */
export function showServiceView(id: string, focus = false) {
  useActiveServiceView.setState((s) => ({ active: id, used: s.used.has(id) ? s.used : new Set(s.used).add(id) }));
  toolWindowService().show(SERVICES_WINDOW, focus);
}

export interface DatabaseSearchObject {
  key: string;
  name: string;
  container: string;
  icon: string;
  open(): void;
}

export interface DatabaseSearchIndex {
  /** Reads the tables of connected sources first; never connects one. */
  objects(): Promise<DatabaseSearchObject[]>;
  consoleFolderLabel(folder: string): string | undefined;
}

export interface DatabaseService {
  searchIndex(): Promise<DatabaseSearchIndex | undefined>;
  parseJetBrainsDataSources(
    xml: string | undefined,
    localXml?: string,
    home?: string,
  ): { sources: DataSource[]; skipped: number };
  openConsole(sourceId: string, schema?: string): Promise<void>;
  /** The console with `sql` filled in, not run. */
  openConsoleWith(sourceId: string, sql: string, schema?: string): Promise<void>;
  openTableData(sourceId: string, schema: string, table: string, catalog?: string): void;
  /** The table's rows with the one `key` names (its key columns' values) selected and in view. */
  openTableRow(sourceId: string, schema: string, table: string, key: Readonly<Record<string, string | null>>): void;
}

let databaseServiceImpl: DatabaseService | undefined;
export const provideDatabaseService = (s: DatabaseService | undefined) => void (databaseServiceImpl = s);
export const maybeDatabaseService = (): DatabaseService | undefined => databaseServiceImpl;

/** Opening an agent task, provided by the Agents feature (plugins' `agents.start-task`). */
export interface AgentsService {
  confirmDiscardAutomationPrompt?(): Promise<boolean>;
  /** The existing task's session with `prompt` in its message field, focused, not sent. */
  openTaskWithPrompt(taskId: string, prompt: string): void;
  /** Sends `prompt` to the task now, or queues it until the current step ends. */
  sendToTask(taskId: string, prompt: string): Promise<void>;
  /** The task's workflow cards with its folder and ticket; null until its conversation is loaded. */
  sessionCards?(taskId: string): SessionCards | null;
  /** Calls `listener` whenever some task's cards may have changed. */
  subscribeSessionCards?(listener: () => void): () => void;
  /** Loads the task's conversation when it isn't yet (a tab restored before its session was opened). */
  loadSession?(taskId: string): Promise<void>;
  /**
   * The file edits the agent's tools made after the session's latest card of `kind` (the
   * pre-review's findings), in conversation order; null until its conversation is loaded.
   */
  editsAfterCard?(taskId: string, kind: WorkflowCardKind): readonly AgentFileEdit[] | null;
  /** Presses a card's button the way its chat card does: runs the IDE action, then tells the agent. */
  runCardAction?(taskId: string, card: WorkflowCard, actionId: string, choice?: ChatCardChoice): Promise<void>;
  /** Calls `listener` when a task's agent ended its turn. */
  onTurnEnd?(listener: (turn: AgentTurnEnd) => void): () => void;
  onAgentCommand?(listener: (event: AgentCommandEvent) => void): () => void;
  /** Stops the task's turn and sends `message`, which says why; without one it just stops. */
  interrupt?(taskId: string, message?: string): Promise<void>;
}

/** A turn an agent ended by itself: what it edited and ran since the last message. */
export interface AgentTurnEnd {
  taskId: string;
  /** Absolute paths. */
  edited: readonly string[];
  commands: readonly string[];
}

/** A shell command of an agent, when it starts and when it ends. */
export interface AgentCommandEvent {
  taskId: string;
  id: string;
  command: string;
  running: boolean;
}

/** An edit an agent's tool made to a file: the text it replaced and what it wrote, when known. */
export interface AgentFileEdit {
  /** Absolute. */
  path: string;
  oldText: string | null;
  newText: string | null;
}

/** Where a message sent to a chat with `agents.enqueue` stands. */
export interface EnqueueProgress {
  /** `gone`: taken out of the queue, or its chat was archived. */
  state: "queued" | "working" | "done" | "gone";
  taskId: string;
  /** The chat's title; empty while a new one has none of its own yet. */
  chat: string;
  /** Messages before it in the queue. */
  ahead: number;
  /** The agent's last message of the turn, once done. */
  reply: string;
  /** What the turn changed, in order, once done. */
  edits: readonly AgentFileEdit[];
}

/** An agent session's workflow cards, for the editor tabs that show one of them (the pull request draft). */
export interface SessionCards {
  /** In conversation order. */
  cards: readonly WorkflowCard[];
  cwd: string;
  ticketKey: string | null;
}

/**
 * A question another feature asks about an agent task's tool call, shown in that task's panel
 * like its permission prompts (the browser asks before Claude opens a site outside the project).
 * Answers are on 1, 2, 3…; the first is the main one. An answer with `reason` declines: it asks for
 * a line of text first (its placeholder), sent with it.
 */
export interface AgentSideAsk {
  id: string;
  taskId: string;
  /** Translated. */
  title: string;
  detail?: string;
  options: readonly { id: string; label: string; reason?: string }[];
  answer: (optionId: string, reason?: string) => void;
}

export const useAgentSideAsks = create<{ asks: readonly AgentSideAsk[] }>(() => ({ asks: [] }));

/** Shows `ask` in its task's panel until answered or withdrawn (the returned function). */
export function askInAgentPanel(ask: AgentSideAsk): () => void {
  useAgentSideAsks.setState((s) => ({ asks: [...s.asks.filter((a) => a.id !== ask.id), ask] }));
  return () => useAgentSideAsks.setState((s) => ({ asks: s.asks.filter((a) => a.id !== ask.id) }));
}

let agentsServiceImpl: AgentsService | undefined;
export const provideAgentsService = (s: AgentsService | undefined) => void (agentsServiceImpl = s);
export const maybeAgentsService = (): AgentsService | undefined => agentsServiceImpl;

/** An agent session grouped under a ticket (or on a branch that names it), as the ticket tab lists it. */
export interface TicketSession {
  id: string;
  title: string;
  /** `task`, `review`, `research`, or none. */
  tag: string | null;
  /** The session's stage label and its place, such as `Review` and `5/5`. */
  stage: string | null;
  progress: string | null;
  branch: string | null;
  pr: { id: string; url: string } | null;
  /** The pull request's open threads, once Sessions or the ticket tab read them. */
  openThreads?: number | null;
  /** The first open thread people wrote on a file, to point at: `OrderExtensions.cs:42`. */
  openThread?: { id: number; url: string; path: string | null; line: number | null } | null;
  updatedMs: number;
}

/**
 * The pull request threads that have a reply drafted and not posted yet, as `<pr id>:<thread id>`,
 * kept by the Azure DevOps feature; Sessions' details say "reply drafted" after the open thread.
 */
export const usePrReplyDrafts = create<{ drafted: ReadonlySet<string> }>(() => ({ drafted: new Set() }));

/** The key of a thread in {@link usePrReplyDrafts}. */
export const prReplyDraftKey = (pr: number | string, thread: number | string) => `${pr}:${thread}`;

/** A ticket's type and status, as Sessions' details name them: `Story · Jira: Review`. */
export interface TicketFacts {
  type: string | null;
  status: string | null;
  /** Of the status, as Jira has it. */
  category?: string | null;
}

/** Ticket facts by key, kept by the Jira feature from the tickets it read. */
export const useTicketFacts = create<{ byKey: ReadonlyMap<string, TicketFacts> }>(() => ({ byKey: new Map() }));

export function setTicketFacts(key: string, facts: TicketFacts) {
  useTicketFacts.setState((s) => {
    const was = s.byKey.get(key);
    if (was && was.type === facts.type && was.status === facts.status && was.category === facts.category) return s;
    return { byKey: new Map(s.byKey).set(key, facts) };
  });
}

/** Asks the Jira feature to read a ticket's facts into {@link useTicketFacts}, once: `{ key }`. */
export const LOAD_TICKET_FACTS_ACTION = "jira.ticket.loadFacts";

/** The sessions per ticket key, kept by the Agents feature; the ticket tab shows them. */
export const useTicketSessions = create<{ byTicket: ReadonlyMap<string, readonly TicketSession[]> }>(() => ({
  byTicket: new Map(),
}));

/** A workflow card in an agent session's conversation, as its renderer gets it. */
export interface ChatCardProps {
  /** The session's task id. */
  task: string;
  card: WorkflowCard;
  /** The session's working directory, which the card's relative file paths are in. */
  cwd: string;
  /** The session's ticket key (`ORD-123`), when it has one. */
  ticketKey?: string | null;
  /**
   * Presses the card's button `actionId`: runs the IDE action
   * {@link chatCardActionId}(card.kind, actionId) when one is registered, then, unless the action
   * cancelled or failed, tells the agent which button the user chose, in a short message the
   * conversation shows. A button the
   * renderer draws itself (not one of `card.actions`) passes `choice`.
   */
  runAction: (actionId: string, choice?: ChatCardChoice) => void;
  /**
   * Where it draws: `dock` above the message box, where the card asks and its buttons are;
   * `chat` (or left out) in the conversation, where it reports. A card that asks is drawn in both.
   */
  surface?: "dock" | "chat";
  /** In the conversation: whether the card is asked above the message box, and what was answered. */
  request?: ChatCardRequestState;
  /** Above the message box: puts the request away without telling the agent. */
  dismiss?: () => void;
  /** The plain card (title, state, buttons): what a renderer shows when the card's data is unusable. */
  fallback: ReactNode;
}

export interface ChatCardRequestState {
  /** `open`: it waits above the message box. `none`: it asks nothing, or no longer. */
  state: "open" | "none";
  /** What the user chose, as the conversation shows it; null when nothing was. */
  answer: string | null;
  /** Shows the open request above the message box. */
  show: () => void;
  /** Asks again: an answer that can still change, or a card left unanswered. */
  ask?: () => void;
}

/** What a card asks the user, for the queue above the message box. */
export interface ChatCardRequest {
  /** Translated; the request's line in the queue. */
  title: string;
  /**
   * What exactly is asked: an answer covers the parts it was given for, so an agent update that
   * adds one (a new finding, a different plan) asks again, and one that only ticks some off doesn't.
   */
  parts: readonly string[];
}

/** Whether `card` waits for the user, and what it asks; null when it only reports. */
export type ChatCardAsks = (
  card: WorkflowCard,
  context: { task: string; ticketKey: string | null },
) => ChatCardRequest | null;

/**
 * A button a card renderer draws from the card's data (a decision's option, "Fix selected"):
 * `name` and `note` go into the message the agent gets, in English; `value` goes to the action.
 */
export interface ChatCardChoice {
  name: string;
  note?: string;
  value?: unknown;
}

/**
 * The IDE action a card button runs: `workflow.card.<kind>.<action>`, called with
 * {@link ChatCardActionArgs}. A feature registers the actions of the kinds it renders; a button
 * whose action nobody registered only tells the agent.
 */
export const chatCardActionId = (kind: WorkflowCardKind, action: string) => `workflow.card.${kind}.${action}`;

/** What a card button's IDE action is called with. */
export interface ChatCardActionArgs {
  task: string;
  card: WorkflowCard;
  action: string;
  /** {@link ChatCardChoice.value} of a button the renderer drew. */
  value?: unknown;
  /** The session's working directory, which the cards' relative file paths are in. */
  cwd?: string;
  /** The session's cards, in conversation order (another card may plan what this one does). */
  cards?: readonly WorkflowCard[];
  /**
   * Called by the action when it did not do what the button says (the user cancelled its
   * confirmation, or it failed and said so): the agent is then not told the user chose it.
   */
  cancel?: () => void;
  /** Replaces the button's note in the message the agent gets with what the action did. */
  report?: (note: string) => void;
}

/**
 * The IDE action that moves the session's ticket in the issue tracker, called with
 * {@link TicketTransitionArgs} only from a user's click (the "PR completed" card's Confirm). The
 * feature that talks to the tracker registers it; without it, cards only tell the agent.
 */
export const TICKET_TRANSITION_ACTION = "workflow.ticket.transition";

export interface TicketTransitionArgs {
  task: string;
  ticketKey: string;
  /** A step of `workflow.toml`'s `[jira] transitions`: `start`, `review`, `merged`. */
  step: string;
}

/**
 * The IDE action that pushes a repository's current branch right away (no Push dialog), setting
 * its upstream when it has none, called with {@link PushCurrentBranchArgs}. The version control
 * feature registers it and reports the push's progress and outcome itself.
 */
export const PUSH_CURRENT_BRANCH_ACTION = "vcs.pushCurrentBranch";

export interface PushCurrentBranchArgs {
  /** The repository root. */
  repo: string;
  /** Called once the push ended: whether it succeeded. */
  onDone?: (pushed: boolean) => void;
}

export const useChatCardRenderers = create<{
  renderers: ReadonlyMap<WorkflowCardKind, ComponentType<ChatCardProps>>;
  asks: ReadonlyMap<WorkflowCardKind, { asks: ChatCardAsks; own: readonly string[] }>;
}>(() => ({ renderers: new Map(), asks: new Map() }));

/**
 * Renders agent session cards of `kind` (posted with the `workflow_card` tool). The agents
 * feature draws a plain card (title and state) for a kind nobody renders. With `asks`, a card
 * waiting for the user joins the queue above the message box; a card with buttons of the agent's
 * own always does, unless they are all in `own`: ids the renderer draws itself.
 */
export function registerChatCardRenderer(
  kind: WorkflowCardKind,
  component: ComponentType<ChatCardProps>,
  asks?: ChatCardAsks,
  own: readonly string[] = [],
): () => void {
  useChatCardRenderers.setState((s) => {
    const next = new Map(s.asks);
    if (asks) next.set(kind, { asks, own });
    else next.delete(kind);
    return { renderers: new Map(s.renderers).set(kind, component), asks: next };
  });
  return () =>
    useChatCardRenderers.setState((s) => {
      if (s.renderers.get(kind) !== component) return s;
      const renderers = new Map(s.renderers);
      const rest = new Map(s.asks);
      renderers.delete(kind);
      rest.delete(kind);
      return { renderers, asks: rest };
    });
}

/** Something in an agent session's header: the stage stepper, Tag and Ticket pickers. */
export interface SessionHeaderItemContribution {
  id: string;
  /** Lower first; 0 when left out. */
  order?: number;
  /**
   * `inline` (the default) sits after the header's facts, `start` before them (what the chat is
   * about, read first); `below` gets a full-width row under the header, `transcript` one after
   * the conversation's last message.
   */
  placement?: "start" | "inline" | "below" | "transcript";
  /** `since`: when the running or last turn started, in `transcript`. */
  component: ComponentType<{ task: AgentTask; since?: number | null }>;
}

export const useSessionHeaderItems = create<{ items: ReadonlyMap<string, SessionHeaderItemContribution> }>(() => ({
  items: new Map(),
}));

export function registerSessionHeaderItem(item: SessionHeaderItemContribution): () => void {
  useSessionHeaderItems.setState((s) => ({ items: new Map(s.items).set(item.id, item) }));
  return () =>
    useSessionHeaderItems.setState((s) => {
      if (s.items.get(item.id) !== item) return s;
      const items = new Map(s.items);
      items.delete(item.id);
      return { items };
    });
}

/** A ticket a {@link TicketSearchProvider} found. */
export interface TicketSearchResult {
  /** The issue key, such as `ORD-123`. */
  key: string;
  summary?: string | null;
  status?: string | null;
  /** Of the status, as Jira has it; without it the status is placed by its name. */
  category?: string | null;
  url?: string | null;
}

/**
 * Finds tickets for the ticket pickers (Group under ticket…, the session header's Ticket ▾),
 * which otherwise offer the branch's key, keys of other sessions and a typed key. Called as the
 * user types, with the previous call's signal aborted.
 */
export interface TicketSearchProvider {
  id: string;
  search: (query: string, signal: AbortSignal) => Promise<TicketSearchResult[]>;
}

export const useTicketSearchProviders = create<{ providers: ReadonlyMap<string, TicketSearchProvider> }>(() => ({
  providers: new Map(),
}));

export function registerTicketSearchProvider(provider: TicketSearchProvider): () => void {
  useTicketSearchProviders.setState((s) => ({ providers: new Map(s.providers).set(provider.id, provider) }));
  return () =>
    useTicketSearchProviders.setState((s) => {
      if (s.providers.get(provider.id) !== provider) return s;
      const providers = new Map(s.providers);
      providers.delete(provider.id);
      return { providers };
    });
}

/** Renders the registered session header items of `task` with that placement, in order. */
export function SessionHeaderItems({
  task,
  placement = "inline",
  since,
}: {
  task: AgentTask;
  placement?: SessionHeaderItemContribution["placement"];
  since?: number | null;
}) {
  const items = useSessionHeaderItems((s) => s.items);
  const sorted = [...items.values()]
    .filter((i) => (i.placement ?? "inline") === placement)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return createElement(
    Fragment,
    null,
    sorted.map((i) => createElement(i.component, { key: i.id, task, since })),
  );
}

// Document authors: the agent task that wrote a file, or whose reply a document shows. A comment on
// the document goes to that task's chat. Kept across restarts, newest first, up to `AUTHORS_CAP`.

const AUTHORS_KEY = "openidea.documentAuthors.v1";
const AUTHORS_CAP = 500;

function loadAuthors(): Record<string, string> {
  try {
    const raw = localStorage.getItem(AUTHORS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

let documentAuthors: Record<string, string> | null = null;

/** Records that task `task` wrote `path` (absolute). */
export function setDocumentAuthor(path: string, task: string) {
  const authors = (documentAuthors ??= loadAuthors());
  if (authors[path] === task && Object.keys(authors)[0] === path) return;
  const { [path]: _, ...rest } = authors;
  documentAuthors = Object.fromEntries([[path, task], ...Object.entries(rest).slice(0, AUTHORS_CAP - 1)]);
  try {
    localStorage.setItem(AUTHORS_KEY, JSON.stringify(documentAuthors));
  } catch {
    // Routing comments by author is a convenience; without storage it lasts the session.
  }
}

/** The task that last wrote `path`, if one is known. */
export function documentAuthor(path: string): string | null {
  return (documentAuthors ??= loadAuthors())[path] ?? null;
}

/** A request the built-in browser saw, as the Network drawer passes it to linkers. */
export interface NetworkRequestInfo {
  method: string;
  url: string;
  status: number | null;
  /** W3C trace id from the request's `traceparent`, when it had one. */
  traceId: string | null;
}

/** A place in project code (absolute path, 0-based line), with the symbol shown for it. */
export interface NetworkSourceRef {
  path: string;
  line: number;
  symbol: string;
}

/**
 * One service a request passed through, in order: the BFF route the browser called, then the API
 * route the BFF's generated client called, and so on.
 */
export interface NetworkHop {
  /** Short role shown first: `BFF`, `API`, else the project's name. */
  label: string;
  /** The project (its `.csproj` file name without the extension) that served this hop. */
  project: string | null;
  method: string;
  /** The route template with its group prefixes, `/api/v{version:apiVersion}/scopes`. */
  template: string;
  /** The `Map…` call. */
  route: NetworkSourceRef;
  /** The use case or handler the route calls. */
  useCase?: NetworkSourceRef;
  /** The generated API client method this hop calls to reach the next one. */
  calls?: NetworkSourceRef;
  /** `.RequireAuthorization(…)`'s policy, as written. */
  authorization?: string | null;
  /** The response type of `.WithCommon…ApiResponses<T>()` / `.Produces<T>()`. */
  responseType?: string | null;
}

/** One hop's run-console lines of a request; `null` when that service's log carries no trace ids. */
export interface NetworkHopLog {
  label: string;
  project: string | null;
  lines: string[] | null;
}

/** Where the code that served a request lives (0-based lines). `library` rows render greyed out with `label`. */
export interface NetworkHandlerLink {
  label: string;
  kind: "handler" | "library";
  handler?: { path: string; line: number; symbol: string };
  endpoint?: { path: string; line: number };
  /** The services the request went through, first the one the browser called. */
  hops?: NetworkHop[];
}

/** Links the browser's Network rows to project code (`Handled by`) and to server-log lines. */
export interface NetworkRequestLinker {
  handlerFor: (req: NetworkRequestInfo) => Promise<NetworkHandlerLink | null>;
  /** `null` means the app's log carries no trace ids, so Server log is disabled. */
  serverLogFor: (traceId: string) => Promise<string[] | null>;
  /** Each hop's lines with this trace id, from the run console of the project that served it. */
  hopLogsFor?: (traceId: string, hops: readonly NetworkHop[]) => Promise<NetworkHopLog[]>;
  /** Whether a Run session serves each hop's project now, in the order of `hops`. */
  hopsRunning?: (hops: readonly NetworkHop[]) => boolean[];
}

export const useNetworkRequestLinker = create<{ linker: NetworkRequestLinker | null }>(() => ({ linker: null }));

export function registerNetworkRequestLinker(linker: NetworkRequestLinker): () => void {
  useNetworkRequestLinker.setState({ linker });
  return () => {
    if (useNetworkRequestLinker.getState().linker === linker) useNetworkRequestLinker.setState({ linker: null });
  };
}

/** Active HTTP Client environment per file, provided by the HTTP Client feature. */
export interface HttpClientEnvironmentService {
  environmentsByFile(): Record<string, string>;
  setEnvironment(path: string, environment: string | null): void;
}

let httpClientEnvironmentServiceImpl: HttpClientEnvironmentService | undefined;
export const provideHttpClientEnvironmentService = (s: HttpClientEnvironmentService | undefined) =>
  void (httpClientEnvironmentServiceImpl = s);
export const maybeHttpClientEnvironmentService = (): HttpClientEnvironmentService | undefined =>
  httpClientEnvironmentServiceImpl;

const httpEnvironmentListeners = new Set<(path: string, environment: string | null) => void>();
export function onHttpEnvironmentChanged(listener: (path: string, environment: string | null) => void): () => void {
  httpEnvironmentListeners.add(listener);
  return () => void httpEnvironmentListeners.delete(listener);
}
export function notifyHttpEnvironmentChanged(path: string, environment: string | null): void {
  for (const listener of httpEnvironmentListeners) listener(path, environment);
}

/** Reading Remote Host files directly into memory, provided by the deployment feature. */
export interface RemoteHostService {
  /** Reads `remotePath` on `serverId` up to `maxBytes` without touching the edit cache, or null when skipped. */
  readRemoteFile(serverId: string, remotePath: string, maxBytes: number): Promise<Uint8Array | null>;
}

let remoteHostServiceImpl: RemoteHostService | undefined;
export const provideRemoteHostService = (s: RemoteHostService | undefined) => void (remoteHostServiceImpl = s);
export const maybeRemoteHostService = (): RemoteHostService | undefined => remoteHostServiceImpl;

export interface ServicesActionOptions {
  /** When true, returns false if no matching action is enabled (allowing global fallbacks). */
  onlyEnabled?: boolean;
}

/** Runs toolbar/context actions on the current Services tree selection, provided by the services feature. */
export interface ServicesActionService {
  trigger(ids: readonly string[], options?: ServicesActionOptions): boolean;
}

let servicesActionServiceImpl: ServicesActionService | undefined;
export const provideServicesActionService = (s: ServicesActionService | undefined) =>
  void (servicesActionServiceImpl = s);
export const maybeServicesActionService = (): ServicesActionService | undefined => servicesActionServiceImpl;

/**
 * Context a feature offers the agent composer's `@` menu (`@problems`, `@terminal`): what
 * choosing it inserts, a ``` block (`info` names its kind: `problems`, `terminal <title>`)
 * or references to files.
 */
export type AgentContext = { kind: "block"; info: string; text: string } | { kind: "files"; paths: string[] };

export interface AgentContextSource {
  /** Typed after `@`. */
  id: string;
  /** English: shown through the text catalog. */
  title: string;
  description: string;
  icon: string;
  /** What to insert now; null when there is nothing (no problems, no terminal). */
  resolve(): Promise<AgentContext | null>;
}

const agentContextSources = new Map<string, AgentContextSource>();

export function registerAgentContextSource(source: AgentContextSource): () => void {
  agentContextSources.set(source.id, source);
  return () => {
    if (agentContextSources.get(source.id) === source) agentContextSources.delete(source.id);
  };
}

export const getAgentContextSources = (): AgentContextSource[] => [...agentContextSources.values()];

/** The non-secret identity of a table or view selected in the Database tool window. */
export interface DatabaseTableContext {
  sourceId: string;
  catalog: string | null;
  schema: string;
  table: string;
  kind: string;
  driver: string;
}

/** Contributed entries of a table's context menu in the Database tool window (plugins'). */
export type DatabaseTableMenuProvider = (tables: readonly DatabaseTableContext[]) => MenuItem[];

const databaseTableMenuProviders = new Set<DatabaseTableMenuProvider>();

export function registerDatabaseTableMenuProvider(provider: DatabaseTableMenuProvider): () => void {
  databaseTableMenuProviders.add(provider);
  return () => void databaseTableMenuProviders.delete(provider);
}

/** The contributed entries for the selected `tables`, in registration order. */
export function databaseTableMenuItems(tables: readonly DatabaseTableContext[]): MenuItem[] {
  return [...databaseTableMenuProviders].flatMap((provider) => provider(tables));
}

/** The non-secret identity of a data source selected in the Database tool window (API 1.21). */
export interface DatabaseSourceContext {
  sourceId: string;
  name: string;
  driver: string;
  readOnly: boolean;
}

export type DatabaseSourceMenuProvider = (sources: readonly DatabaseSourceContext[]) => MenuItem[];
const databaseSourceMenuProviders = new Set<DatabaseSourceMenuProvider>();

export function registerDatabaseSourceMenuProvider(provider: DatabaseSourceMenuProvider): () => void {
  databaseSourceMenuProviders.add(provider);
  return () => void databaseSourceMenuProviders.delete(provider);
}

export function databaseSourceMenuItems(sources: readonly DatabaseSourceContext[]): MenuItem[] {
  return [...databaseSourceMenuProviders].flatMap((provider) => provider(sources));
}

/** The non-secret identity of a database or schema node selected in the Database tool window (API 1.21). */
export interface DatabaseSchemaContext {
  sourceId: string;
  catalog: string | null;
  schema: string;
  kind: "database" | "schema";
  driver: string;
}

export type DatabaseSchemaMenuProvider = (schemas: readonly DatabaseSchemaContext[]) => MenuItem[];
const databaseSchemaMenuProviders = new Set<DatabaseSchemaMenuProvider>();

export function registerDatabaseSchemaMenuProvider(provider: DatabaseSchemaMenuProvider): () => void {
  databaseSchemaMenuProviders.add(provider);
  return () => void databaseSchemaMenuProviders.delete(provider);
}

export function databaseSchemaMenuItems(schemas: readonly DatabaseSchemaContext[]): MenuItem[] {
  return [...databaseSchemaMenuProviders].flatMap((provider) => provider(schemas));
}

/** The non-secret identity of a column node selected in the Database tool window (API 1.21). */
export interface DatabaseColumnContext {
  sourceId: string;
  catalog: string | null;
  schema: string;
  table: string;
  column: string;
  typeName: string;
  nullable: boolean;
  primaryKey: boolean;
  foreignKey: boolean;
  driver: string;
}

export type DatabaseColumnMenuProvider = (columns: readonly DatabaseColumnContext[]) => MenuItem[];
const databaseColumnMenuProviders = new Set<DatabaseColumnMenuProvider>();

export function registerDatabaseColumnMenuProvider(provider: DatabaseColumnMenuProvider): () => void {
  databaseColumnMenuProviders.add(provider);
  return () => void databaseColumnMenuProviders.delete(provider);
}

export function databaseColumnMenuItems(columns: readonly DatabaseColumnContext[]): MenuItem[] {
  return [...databaseColumnMenuProviders].flatMap((provider) => provider(columns));
}

/** A node of the Maven or Gradle tool window that belongs to a project, as contributors see it. */
export interface BuildNodeContext {
  tool: "maven" | "gradle";
  /** `project`, `phase`, `goal`, `task`, `dependency`, or a folder of the tree (`lifecycle`, `plugins`, …). */
  kind: string;
  name: string;
  /** Absolute path of the folder of the node's project. */
  projectDir: string;
  /** Absolute path of the project's `pom.xml` or build script, if any. */
  projectFile: string | null;
  /** Gradle path of the project (`:app`); null for Maven. */
  projectPath: string | null;
}

export type BuildNodeMenuProvider = (tool: BuildNodeContext["tool"], nodes: readonly BuildNodeContext[]) => MenuItem[];
const buildNodeMenuProviders = new Set<BuildNodeMenuProvider>();

export function registerBuildNodeMenuProvider(provider: BuildNodeMenuProvider): () => void {
  buildNodeMenuProviders.add(provider);
  return () => void buildNodeMenuProviders.delete(provider);
}

/** The contributed context menu entries for the selected `nodes` of the Maven or Gradle tool window. */
export function buildNodeMenuItems(tool: BuildNodeContext["tool"], nodes: readonly BuildNodeContext[]): MenuItem[] {
  return [...buildNodeMenuProviders].flatMap((provider) => provider(tool, nodes));
}

/** The `when` keys of `node`, one of `count` selected; of the empty selection without it. */
export const buildNodeWhenContext = (node: BuildNodeContext | undefined, count: number) => ({
  buildNodeKind: node?.kind ?? "",
  buildNodeName: node?.name ?? "",
  buildProjectPath: node?.projectPath ?? "",
  buildSelectionCount: count,
});

/** The argument (JSON text) of a command run on `nodes`. */
export const buildNodesArg = (nodes: readonly BuildNodeContext[]) =>
  JSON.stringify({
    nodes: nodes.map(({ tool, kind, name, projectDir, projectFile, projectPath }) => ({
      tool,
      kind,
      name,
      projectDir,
      projectFile,
      projectPath,
    })),
  });

// ---------------------------------------------------------------------------
// Project endpoints supplied by framework features for request-path search.

export interface EndpointEntry {
  /** `GET`, `POST`, … */
  method: string;
  framework?: string;
  handler?: string;
  pluginId?: string;
  /** Class-level and method-level mapping joined; `{var}` kept. */
  url: string;
  controller: string;
  methodName: string;
  path: string;
  rel: string;
  line: number;
  col: number;
  /** Where a generated file maps it, when `path` is the code that declares it. */
  mapped?: { path: string; line: number };
}

export interface EndpointProvider {
  id: string;
  /** Stands in until the provider of the same id loads; taking its place changes no endpoints. */
  placeholder?: boolean;
  endpoints(root: string): Promise<EndpointEntry[]>;
  /** Drops rebuildable indexes without changing the endpoints already shown. */
  releaseCaches?(): void;
}

const endpointProviders = new Map<string, EndpointProvider>();
const endpointListeners = new Set<(providersChanged: boolean) => void>();
export function onEndpointsChanged(listener: (providersChanged: boolean) => void): () => void {
  endpointListeners.add(listener);
  return () => {
    endpointListeners.delete(listener);
  };
}
/** Endpoints a provider reports, or the providers themselves, may have changed: `onEndpointsChanged` listeners ask again. */
export function endpointsChanged(providersChanged = false) {
  notifyEach(endpointListeners, (listener) => listener(providersChanged), "endpoints changed");
}

const runConfigurationsListeners = new Set<() => void>();
export function onRunConfigurationsChanged(listener: () => void): () => void {
  runConfigurationsListeners.add(listener);
  return () => {
    runConfigurationsListeners.delete(listener);
  };
}
/** A plugin's dynamic run configurations changed: `onRunConfigurationsChanged` listeners reload. */
export function runConfigurationsChanged() {
  notifyEach(runConfigurationsListeners, (listener) => listener(), "run configurations changed");
}

export function registerEndpointProvider(p: EndpointProvider): () => void {
  const replaced = endpointProviders.get(p.id);
  endpointProviders.set(p.id, p);
  if (!replaced?.placeholder) endpointsChanged(true);
  return () => {
    if (endpointProviders.get(p.id) === p) {
      endpointProviders.delete(p.id);
      endpointsChanged(true);
    }
  };
}

export function releaseEndpointCaches() {
  notifyEach(endpointProviders.values(), (provider) => provider.releaseCaches?.(), "release endpoint caches");
}

/** Endpoints of every provider, or of those `provider` accepts (by provider id). */
export async function searchEndpoints(
  root: string | null,
  provider: (id: string) => boolean = () => true,
): Promise<EndpointEntry[]> {
  if (!root) return [];
  const results = await Promise.allSettled(
    [...endpointProviders.values()].filter((p) => provider(p.id)).map(async (p) => p.endpoints(root)),
  );
  return results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}

/**
 * The Services tool window's badge: how many of its listed services are running.
 * The run provider (another feature) keeps it current; `null` hides the badge.
 */
export const useServicesRunningCount = create<{ count: number | null }>(() => ({ count: null }));

/** One request of an API flow, with what it did last. */
export interface FlowTestStep {
  title: string;
  /** 0-based line of its request in the flow's file. */
  line: number;
  endpoint: { name: string; path: string; line: number } | null;
  status: "running" | "passed" | "failed" | null;
  durationMs?: number;
  /** What was asked for and what came instead. */
  output: string[];
}

/** An API flow, which runs and fails as any test does. */
export interface FlowTest {
  path: string;
  title: string;
  steps: FlowTestStep[];
}

/** The project's API flows for the Tests window (another feature has them). */
export interface FlowTests {
  load: () => void;
  list: () => FlowTest[];
  onChange: (changed: () => void) => () => void;
  /** Runs these flows one after the other: they share the API's data. */
  run: (paths: readonly string[]) => Promise<void>;
  /** Opens a flow at a step (0-based). */
  open: (path: string, step?: number) => void;
}

let flowTestsImpl: FlowTests | undefined;
export const provideFlowTests = (s: FlowTests | undefined) => void (flowTestsImpl = s);
export const maybeFlowTests = (): FlowTests | undefined => flowTestsImpl;

/** A request the built-in browser's pages sent, oldest first. */
export interface BrowserRequest {
  /** The browser tab and the request's number in it. */
  tab: string;
  id: number;
  method: string;
  url: string;
  status: number | null;
  startedMs: number;
}

/** The built-in browser's traffic, for turning what someone did in the app into an API flow. */
export interface BrowserTraffic {
  since: (ms: number) => BrowserRequest[];
  onChange: (changed: () => void) => () => void;
  bodies: (r: Pick<BrowserRequest, "tab" | "id">) => Promise<{ sent: string | null; received: string | null } | null>;
}

let browserTrafficImpl: BrowserTraffic | undefined;
export const provideBrowserTraffic = (s: BrowserTraffic | undefined) => void (browserTrafficImpl = s);
export const maybeBrowserTraffic = (): BrowserTraffic | undefined => browserTrafficImpl;
