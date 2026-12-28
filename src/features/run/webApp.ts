/**
 * Run configurations that serve a web app: the URL each one opens (a .NET launch profile's
 * `applicationUrl` + `launchUrl`, Tomcat's browser URL, or the address a dev server printed the
 * last time it ran), and, while one runs, opening that URL once the app answers, as the
 * configuration's "Opens in" setting says (the IDE browser by default).
 */
import { create } from "zustand";
import { executeAction, getAction } from "@/platform/actions";
import { call, commands, type IdeError, type RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useWebRunConfigs, type WebAppService, type WebRunConfig } from "@/workbench/contributions";
import { upsertConfig } from "./configs";
import { dotnetCommand } from "./dotnetTypes";
import { worktreeAt, type Place } from "./places";
import {
  adoptTemporary,
  isLive,
  persistTemporary,
  placeOfSession,
  runtime,
  saveUserConfigs,
  selectConfig,
  startRun,
  stopSession,
  useRun,
  type RunSession,
} from "./store";
import { tomcatBrowserUrl } from "./tomcat";
import { openUrl } from "./navigate";
import { opensIn, withOpensIn, type OpensIn } from "./opensIn";

export { OPENS_IN_CHOICES, opensIn, withOpensIn, type OpensIn } from "./opensIn";

interface LaunchProfile {
  applicationUrl?: string;
  launchUrl?: string;
  environmentVariables?: Record<string, string>;
}

/** The selected launch profile of a .NET configuration (detection stores them all as JSON). */
export function dotnetLaunchProfile(params: Readonly<Record<string, string>> | null | undefined): LaunchProfile {
  if (!params?.launchProfile) return {};
  try {
    return (JSON.parse(params.profiles || "{}") as Record<string, LaunchProfile>)[params.launchProfile] ?? {};
  } catch {
    return {};
  }
}

const ABSOLUTE = /^https?:\/\//i;
/** Wildcard hosts a server binds to; a browser goes to this machine's name instead. */
const WILDCARD_HOST = /^(https?:\/\/)(?:\*|\+|0\.0\.0\.0|\[::\])(?=[:/]|$)/i;

const browsable = (url: string) => url.replace(WILDCARD_HOST, "$1localhost");

/**
 * The page `dotnet run` would open with `launchBrowser: true`: the profile's first application
 * URL joined with its launch URL (an absolute launch URL stands alone).
 */
export function launchProfileUrl(applicationUrl: string | undefined, launchUrl: string | undefined): string | null {
  const launch = launchUrl?.trim() ?? "";
  if (ABSOLUTE.test(launch)) return browsable(launch);
  const base = (applicationUrl ?? "")
    .split(";")
    .map((u) => u.trim())
    .find((u) => ABSOLUTE.test(u));
  if (!base) return null;
  const root = browsable(base).replace(/\/+$/, "");
  return `${root}/${launch.replace(/^\/+/, "")}`;
}

/** The URL a configuration declares before it runs, or null. */
export function declaredAppUrl(config: RunConfig): string | null {
  if (config.isTest) return null;
  if (config.kind === "dotnet") {
    const profile = dotnetLaunchProfile(config.params);
    return launchProfileUrl(profile.applicationUrl, profile.launchUrl);
  }
  if (config.kind === "tomcat") return tomcatBrowserUrl(config);
  return null;
}

/**
 * Lines that announce where a server listens: ASP.NET's "Now listening on:", Vite's, Next.js's
 * and Angular's "Local:", Flask's and Uvicorn's "Running on", Puma's "Listening on", Django's
 * "development server at", Python's http.server "Serving HTTP on". "Network:" addresses are other
 * machines' way in, not ours.
 */
const LISTENING =
  /\b(?:now listening on|local|listening on|listening at|running on|running at|started server on|server running at|development server at|available on|serving at|serving https? on)\b.*?(https?:\/\/[^\s'"<>)\]]+)/i;

/** The URL a line of run output says the app serves, or null. */
export function urlFromOutput(line: string): string | null {
  const m = LISTENING.exec(line);
  if (!m) return null;
  return browsable(m[1]!.replace(/[.,;]+$/, ""));
}

/** The origin of `url` (`https://localhost:57293`), or null when it doesn't parse. */
export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** `localhost:57293` for the title bar. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The port `url` names (`57293`), or "" when it names none. */
export function portOf(url: string): string {
  try {
    return new URL(url).port;
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// URLs a dev server printed, remembered per project so its configuration keeps a globe.

const REMEMBERED_KEY = "openidea.run.appUrls:";
let remembered: { root: string; urls: Record<string, string> } | null = null;

function rememberedUrls(): Record<string, string> {
  const root = useProject.getState().project?.root ?? "";
  if (remembered?.root !== root) {
    let urls: Record<string, string> = {};
    try {
      urls = JSON.parse(localStorage.getItem(REMEMBERED_KEY + root) || "{}") as Record<string, string>;
    } catch {
      /* storage unavailable */
    }
    remembered = { root, urls };
  }
  return remembered.urls;
}

function remember(configId: string, url: string) {
  const urls = rememberedUrls();
  if (urls[configId] === url) return;
  urls[configId] = url;
  try {
    localStorage.setItem(REMEMBERED_KEY + (remembered?.root ?? ""), JSON.stringify(urls));
  } catch {
    /* storage unavailable */
  }
}

/** The URL a configuration opens: the one it declares, else the one its output printed last time. */
export function appUrlOf(config: RunConfig): string | null {
  if (config.isTest) return null;
  return declaredAppUrl(config) ?? rememberedUrls()[config.id] ?? null;
}

// ---------------------------------------------------------------------------
// Live apps

export interface WebApp {
  sessionId: string;
  configId: string;
  /** The worktree it runs in; `null` is the project. */
  place: Place;
  name: string;
  startedAt: number;
  /** Where the app serves, once known (declared, or printed by the run). */
  url: string | null;
  /** The app answered at `url`. */
  answered: boolean;
}

/** Run sessions that serve a web app, by session id. */
export const useWebApps = create<{ apps: Readonly<Record<string, WebApp>> }>(() => ({ apps: {} }));

/** Whether the app at `url` answers. Connects to its port, so a self-signed dev certificate is no obstacle. */
export type AppProbe = (url: string) => Promise<boolean>;
type ProbeCommand = (url: string) => Promise<{ status: "ok"; data: boolean } | { status: "error"; error: IdeError }>;

const defaultProbe: AppProbe = async (url) => {
  // `run_probe_url` is new: until the bindings list it, a known URL counts as answering.
  const probe = (commands as unknown as { runProbeUrl?: ProbeCommand }).runProbeUrl;
  if (!probe) return true;
  return call(probe(url));
};

/** Delays between probes: quick at first, then every two seconds. */
export const PROBE_DELAYS_MS = [250, 400, 700, 1000, 1500, 2000];
/** A run that builds first (`dotnet run`) can take minutes before it listens. */
export const PROBE_GIVE_UP_MS = 10 * 60_000;

export interface WebAppHooks {
  probe: AppProbe;
  /** The app answered: open `url` as `where` says. `place`: the worktree it runs in, when it does in one. */
  open: (url: string, where: OpensIn, config: RunConfig, place?: string) => void;
  /** The app at `origin` stopped. */
  stopped: (origin: string) => void;
}

const defaultHooks: WebAppHooks = {
  probe: defaultProbe,
  open: (url, where, config, place) => {
    if (where === "none") return;
    if (where === "ide" && getAction("browser.openUrl")) {
      void executeAction("browser.openUrl", {
        url,
        reuse: true,
        reload: true,
        source: "run",
        // The browser follows the project's run of a configuration: a page of a worktree is not its.
        ...(place === undefined ? { runConfigId: config.id } : {}),
      });
      return;
    }
    void openUrl(url, { outside: true });
  },
  stopped: (origin) => {
    if (getAction("browser.appStopped")) void executeAction("browser.appStopped", { origin });
  },
};

/** Where the next answer of the project's run of a configuration opens, whatever its setting ("Run and open"). */
const openRequested = new Map<string, OpensIn>();

export function requestOpenInIde(configId: string) {
  openRequested.set(configId, "ide");
}

/** Started for something else than looking at it: its page stays closed this time. */
export function requestNotOpened(configId: string) {
  openRequested.set(configId, "none");
}

interface Watcher {
  startedAt: number;
  update(session: RunSession): void;
  end(): void;
}

const watchers = new Map<string, Watcher>();

function patchApp(sessionId: string, patch: Partial<WebApp>) {
  useWebApps.setState((s) => {
    const app = s.apps[sessionId];
    return app ? { apps: { ...s.apps, [sessionId]: { ...app, ...patch } } } : s;
  });
}

function dropApp(sessionId: string) {
  useWebApps.setState((s) => {
    if (!(sessionId in s.apps)) return s;
    return {
      apps: Object.fromEntries(Object.entries(s.apps).filter(([id]) => id !== sessionId)),
    };
  });
}

/** `declared` at the port the host gave a worktree's run; its root when nothing is declared. */
export function urlAtPort(declared: string | null, port: number): string {
  const url = new URL(declared !== null && originOf(declared) ? declared : "http://localhost/");
  url.port = String(port);
  return url.href;
}

function watch(session: RunSession, hooks: WebAppHooks): Watcher {
  const { id: sessionId, config, startedAt } = session;
  const place = placeOfSession(session);
  const declared = declaredAppUrl(config);
  let url: string | null = null;
  let answered = false;
  let ended = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  const deadline = Date.now() + PROBE_GIVE_UP_MS;

  useWebApps.setState((s) => ({
    apps: {
      ...s.apps,
      [sessionId]: {
        sessionId,
        configId: config.id,
        place,
        name: config.name,
        startedAt,
        url: null,
        answered: false,
      },
    },
  }));

  const poll = async () => {
    timer = undefined;
    if (ended || answered || !url) return;
    const target = url;
    let up = false;
    try {
      up = await hooks.probe(target);
    } catch {
      up = false;
    }
    if (ended || answered || url !== target) return;
    if (up) {
      answered = true;
      patchApp(sessionId, { answered: true });
      if (place !== null) {
        hooks.open(target, opensIn(config), config, place);
        return;
      }
      if (!declared) remember(config.id, target);
      const forced = openRequested.get(config.id);
      openRequested.delete(config.id);
      // Tomcat keeps its own "Open browser after launch".
      if (forced || config.kind !== "tomcat") hooks.open(target, forced ?? opensIn(config), config);
      return;
    }
    if (Date.now() > deadline) return;
    const delay = PROBE_DELAYS_MS[Math.min(attempt++, PROBE_DELAYS_MS.length - 1)]!;
    timer = setTimeout(() => void poll(), delay);
  };

  const found = (next: string) => {
    if (url || ended) return;
    url = next;
    patchApp(sessionId, { url });
    void poll();
  };

  // The address a configuration declares is the project's: a worktree's run is moved to a port of its own.
  if (declared && place === null) found(declared);
  else {
    runtime(sessionId)?.lineListeners.push((line) => {
      const printed = urlFromOutput(line);
      if (printed) found(printed);
    });
  }

  const fromPort = (s: RunSession) => {
    if (s.httpPort) return `http://localhost:${s.httpPort}${s.httpPath ? `${s.httpPath}/` : "/"}`;
    return place !== null && s.port ? urlAtPort(declared, s.port) : null;
  };

  return {
    startedAt,
    update(s) {
      const port = fromPort(s);
      if (port) found(port);
    },
    end() {
      ended = true;
      clearTimeout(timer);
      const origin = answered && url ? originOf(url) : null;
      dropApp(sessionId);
      if (origin) hooks.stopped(origin);
    },
  };
}

const servesApp = (s: RunSession) => isLive(s) && !s.backgroundCheck && !s.config.isTest;

/** Follows Run sessions: probes each app's URL, opens it once it answers, and reports its stop. */
export function trackWebApps(hooks: WebAppHooks = defaultHooks): () => void {
  const sync = (sessions: readonly RunSession[]) => {
    for (const s of sessions) {
      const current = watchers.get(s.id);
      if (servesApp(s)) {
        if (current && current.startedAt === s.startedAt) {
          current.update(s);
          continue;
        }
        current?.end();
        const next = watch(s, hooks);
        watchers.set(s.id, next);
        next.update(s);
      } else if (current) {
        current.end();
        watchers.delete(s.id);
      }
    }
    for (const [id, w] of watchers) {
      if (!sessions.some((s) => s.id === id)) {
        w.end();
        watchers.delete(id);
      }
    }
  };
  sync(useRun.getState().sessions);
  const unsubscribe = useRun.subscribe((s, prev) => {
    if (s.sessions !== prev.sessions) sync(s.sessions);
  });
  return () => {
    unsubscribe();
    for (const w of watchers.values()) w.end();
    watchers.clear();
    openRequested.clear();
    useWebApps.setState({ apps: {} });
  };
}

/** The answering app a configuration runs in `place` (the project when left out), if any. */
export function liveAppOf(configId: string, place: Place = null): WebApp | undefined {
  return Object.values(useWebApps.getState().apps).find(
    (a) => a.configId === configId && a.place === place && a.answered,
  );
}

const TAIL = 10;

/** The web apps for features that need one running and don't show it. */
export const webApps: WebAppService = {
  urlAt: (configId, place) => liveAppOf(configId, worktreeAt(place))?.url ?? null,
  runAt: (configId, place) => {
    const at = worktreeAt(place);
    const [last] = useRun
      .getState()
      .sessions.filter((s) => s.config.id === configId && placeOfSession(s) === at)
      .sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.startedAt - a.startedAt);
    if (!last) return null;
    return {
      session: last.id,
      running: isLive(last),
      tail: consoleTexts(last.id)
        .filter((line) => line.trim())
        .slice(-TAIL),
      stop: () => stopSession(last.id),
    };
  },
};

/**
 * "Run and open" (the browser's empty page): opens the app of `configId` in the IDE browser,
 * starting it first when it isn't running.
 */
export async function runAndOpen(configId: string, run: (id: string) => Promise<unknown>): Promise<void> {
  const live = liveAppOf(configId);
  if (live?.url) {
    const config = useRun.getState().configs.find((c) => c.id === configId);
    if (config) defaultHooks.open(live.url, "ide", config);
    return;
  }
  requestOpenInIde(configId);
  await run(configId);
}

const RELOADERS: readonly [RegExp, string][] = [
  [/\buvicorn\b.*--reload\b/, "uvicorn --reload"],
  [/\bfastapi\s+dev\b/, "fastapi dev"],
  [/\bflask\b.*(?:--debug|--reload)\b/, "flask --debug"],
  [/\bmanage\.py\s+runserver\b(?!.*--noreload)/, "runserver"],
  [/\bgunicorn\b.*--reload\b/, "gunicorn --reload"],
  [/\bnodemon\b/, "nodemon"],
  [/\b(?:tsx|node|bun)\b.*\s--?watch\b/, "--watch"],
  [/\bnest\s+start\b.*--watch\b/, "nest --watch"],
  [/\bquarkus(?::|\s+)dev\b|\bquarkusDev\b/, "quarkus dev"],
  [/\bair\b(?:\s|$)/, "air"],
];

/** What restarts the app when its code changes, or undefined. */
export function reloadsWith(config: Pick<RunConfig, "kind" | "command" | "args" | "params">): string | undefined {
  if (config.kind === "dotnet")
    return config.args[0] === "watch" || config.params?.watch === "true" ? "dotnet watch" : undefined;
  const command = [config.command, ...config.args, ...Object.values(config.params ?? {})].join(" ");
  return RELOADERS.find(([pattern]) => pattern.test(command))?.[1];
}

/** Keeps `useWebRunConfigs` (the browser's "Run and open" list) in step with configurations and the project's runs. */
export function publishWebRunConfigs(): () => void {
  const publish = () => {
    const { configs, sessions } = useRun.getState();
    const apps = Object.values(useWebApps.getState().apps).filter((a) => a.place === null);
    const own = sessions.filter((s) => isLive(s) && placeOfSession(s) === null);
    const list: WebRunConfig[] = [];
    for (const c of configs) {
      const live = apps.find((a) => a.configId === c.id && a.url);
      const url = live?.url ?? appUrlOf(c);
      if (!url) continue;
      list.push({
        id: c.id,
        name: c.name,
        url,
        running: own.some((s) => s.config.id === c.id),
        kind: c.kind,
        reloads: reloadsWith(c),
      });
    }
    const before = useWebRunConfigs.getState().configs;
    if (JSON.stringify(before) !== JSON.stringify(list)) useWebRunConfigs.setState({ configs: list });
  };
  publish();
  const offRuns = useRun.subscribe((s, prev) => {
    if (s.configs !== prev.configs || s.sessions !== prev.sessions) publish();
  });
  const offApps = useWebApps.subscribe(publish);
  return () => {
    offRuns();
    offApps();
    useWebRunConfigs.setState({ configs: [] });
  };
}

/** The lines of a session's console, a terminal one's too. */
function consoleTexts(sessionId: string): readonly string[] {
  const rt = runtime(sessionId);
  return rt?.terminal?.textLines ?? rt?.console.lines.map((l) => l.text) ?? [];
}

/**
 * Console lines of the Run sessions that `matches` accepts, newest session first, at most
 * `limit`: a request's server log, found by its trace id.
 */
export function consoleLinesMatching(matches: (line: string) => boolean, limit = 200): string[] {
  const out: string[] = [];
  const sessions = [...useRun.getState().sessions].sort((a, b) => b.startedAt - a.startedAt);
  for (const s of sessions) {
    for (const line of consoleTexts(s.id)) {
      if (!matches(line)) continue;
      out.push(line);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Console lines grouped into log entries: a line, then the indented lines that continue it. */
export function logEntries(lines: readonly string[]): string[][] {
  const entries: string[][] = [];
  for (const line of lines) {
    const last = entries[entries.length - 1];
    if (last && /^\s/.test(line) && line.trim()) last.push(line);
    else entries.push([line]);
  }
  return entries;
}

/**
 * Like `consoleLinesMatching`, per Run session (newest first), keeping whole log entries: when any
 * line of an entry matches (ASP.NET prints the trace id on an indented scope line), the entry's
 * lines all come along. Sessions without a match are listed with no lines.
 */
export function consoleSessionLinesMatching(matches: (line: string) => boolean, limit = 400) {
  const sessions = [...useRun.getState().sessions].sort((a, b) => b.startedAt - a.startedAt);
  return sessions.map((s) => {
    const lines: string[] = [];
    let left = limit;
    for (const entry of logEntries(consoleTexts(s.id))) {
      if (left <= 0) break;
      if (!entry.some(matches)) continue;
      const taken = entry.slice(0, left);
      lines.push(...taken);
      left -= taken.length;
    }
    return {
      configId: s.config.id,
      name: s.config.name,
      cwd: s.config.cwd ?? null,
      // A .NET configuration names its project in a parameter, not in its arguments.
      args: s.config.params?.project ? [...s.config.args, s.config.params.project] : s.config.args,
      lines,
      running: isLive(s),
    };
  });
}

/** Calls `listener` when the Run sessions or their states change. */
export function onRunSessionsChange(listener: () => void): () => void {
  return useRun.subscribe((s, before) => {
    if (s.sessions !== before.sessions) listener();
  });
}

// ---------------------------------------------------------------------------
// Settings changed from the run popover's chips

/** Saves a change to one configuration: a temporary one stays temporary, a detected one becomes an override. */
export async function updateConfig(next: RunConfig): Promise<void> {
  const { configs, temporary } = useRun.getState();
  if (temporary.includes(next.id)) {
    useRun.setState({
      configs: configs.map((c) => (c.id === next.id ? next : c)),
    });
    persistTemporary();
    return;
  }
  await saveUserConfigs(
    upsertConfig(
      configs.filter((c) => !c.detected && !temporary.includes(c.id)),
      next,
    ),
  );
}

export async function setOpensIn(configId: string, where: OpensIn): Promise<void> {
  const config = useRun.getState().configs.find((c) => c.id === configId);
  if (!config || opensIn(config) === where) return;
  await updateConfig(withOpensIn(config, where));
}

/** The launch profiles a .NET configuration's project offers (`commandName: "Project"`). */
export function launchProfileNames(config: RunConfig): string[] {
  if (config.kind !== "dotnet") return [];
  try {
    return Object.keys(JSON.parse(config.params?.profiles || "{}") as Record<string, unknown>);
  } catch {
    return [];
  }
}

/**
 * The project's configuration for launch profile `profile`: the detected or saved one, else a
 * temporary copy of `config` set to it (a profile added since detection ran).
 */
export function profileConfigOf(config: RunConfig, profile: string): RunConfig {
  const project = config.params?.project ?? "";
  const found = useRun
    .getState()
    .configs.find(
      (c) =>
        c.kind === "dotnet" && (c.params?.project ?? "") === project && (c.params?.launchProfile ?? "") === profile,
    );
  if (found) return found;
  const params = { ...config.params, launchProfile: profile };
  return {
    ...config,
    id: `context:dotnet:${project}:${profile}`,
    name: `${config.name.replace(/ \(.NET Project\)$|: .*$/, "")}: ${profile}`,
    args: dotnetCommand(params).args,
    params,
    detected: true,
  };
}

/**
 * Switches a running .NET app to launch profile `profile`: selects that profile's configuration
 * and restarts the app with it in the same Run tab.
 */
export async function switchLaunchProfile(sessionId: string, profile: string): Promise<void> {
  const session = useRun.getState().sessions.find((s) => s.id === sessionId);
  if (!session || (session.config.params?.launchProfile ?? "") === profile) return;
  let next = profileConfigOf(session.config, profile);
  if (!useRun.getState().configs.some((c) => c.id === next.id)) next = adoptTemporary(next, false);
  selectConfig(next.id);
  await startRun(next, sessionId);
}
