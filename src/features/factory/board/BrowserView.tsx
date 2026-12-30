/**
 * The Browser view of Work: the running result of a task or of everything merged, in the IDE's own
 * browser, with what the Tester tried beside it. The person can take the page and hand it back.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { t, useTx } from "@/platform/i18n";
import type { FactoryKind, FactorySnapshot, Member, Role, SuiteProgress, TaskCard } from "@/platform/ipc";
import { Button, Icon, IconButton, Menu, Spinner, Toolbar, tooltipAttrs, type MenuItem } from "@/ui";
import {
  usePaneShown,
  useBrowserPages,
  useWebRunConfigs,
  type BrowserPagesService,
  type EmbeddedPageState,
} from "@/workbench/contributions";
import { useSaySeen } from "../place/seen";
import { clock } from "../shared/format";
import { worded } from "../shared/hostWords";
import { plainNames, taskName, taskTitle } from "../shared/names";
import { closedOnWord } from "../shared/onWord";
import { RoleFace } from "../shared/RoleFace";
import { loadTask, useFactory } from "../store";
import {
  atWork,
  copyOf,
  lastRecording,
  lookAt,
  ofProject,
  SIZES,
  sizeOf,
  triedIn,
  useBrowserView,
  type Look,
  type Recording,
  type Shown,
  type Tried,
} from "./browserModel";
import { choose, compare, hold, openPlace, start } from "./browserRun";
import { isKept } from "./quickRun";
import styles from "./BrowserView.module.css";

type Tx = ReturnType<typeof useTx>;

const ROLES: Record<Role, string> = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  committer: "Committer",
  specialist: "Specialist",
};

/** Who drives, as the person knows them: the kind of product may have its own word for a Tester. */
const roleWord = (member: Member, kind: FactoryKind, tx: Tx) =>
  tx(member.role === "tester" ? kind.testerWord : ROLES[member.role]);

/** "Main checkout", or "ORD-733 Refuse orders after closing". */
function titleOf(shown: Shown, factory: FactorySnapshot, tx: Tx) {
  if (shown === "merged") return tx("Main checkout");
  const card = [...factory.cards, ...factory.setAside].find((c) => c.id === shown);
  return card ? taskTitle(card) : taskName(shown, factory);
}

const startLabel = (shown: Shown, tx: Tx) => {
  if (shown === "merged") return tx("Start the App");
  const id = taskName(shown);
  return tx`Start the Result of ${id}`;
};

function keepPage(shown: Shown, url: string | null, page: string) {
  useBrowserView.setState((s) => {
    const last = s.kept.get(shown);
    return last?.page === page && last.url === url ? s : { kept: new Map(s.kept).set(shown, { url, page }) };
  });
}

const pagesOfOthers = (shown: Shown): string[] =>
  [...useBrowserView.getState().kept].filter(([of]) => of !== shown).map(([, { page }]) => page);

export function BrowserView() {
  const factory = useFactory((s) => s.factory);
  if (!factory) return null;
  if (factory.kind.surface !== "browser") return <Elsewhere kind={factory.kind} />;
  return <Watching factory={factory} />;
}

/** This product is no web page: its result runs in a tab of its own. */
function Elsewhere({ kind }: { kind: FactoryKind }) {
  const tx = useTx();
  const place = tx(kind.surfaceTitle);
  const open = openPlace(kind.surface);
  return (
    <div className={styles.view}>
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>{tx`This product runs in ${place}, not in a browser`}</p>
        {open && <Button onClick={open}>{tx`Open ${place}`}</Button>}
      </div>
    </div>
  );
}

/** The pages of the browser, read again whenever one changes. */
function usePages(): BrowserPagesService | null {
  const service = useBrowserPages((s) => s.service);
  const subscribe = useCallback((changed: () => void) => (service ? service.subscribe(changed) : () => {}), [service]);
  useSyncExternalStore(subscribe, () => service?.snapshot() ?? null);
  return service;
}

/** Reads the tasks whose result may run, and the last one that landed for its recording. */
function useDetails(factory: FactorySnapshot) {
  const details = useFactory((s) => s.details);
  const landed = factory.cards
    .filter((c) => c.state === "done" && !closedOnWord(c))
    .sort((a, b) => b.sinceMs - a.sinceMs)[0];
  const wanted = [...atWork(factory), ...(landed ? [landed] : [])].map((c) => c.id);
  const missing = wanted.filter((id) => !details.has(id)).join(",");
  useEffect(() => {
    if (missing) for (const id of missing.split(",")) loadTask(Number(id)).catch(() => undefined);
  }, [missing]);
  return details;
}

function Watching({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const details = useDetails(factory);
  const web = useWebRunConfigs((s) => s.configs);
  const pages = usePages();
  const view = useBrowserView();
  const shown = usePaneShown();
  const now = lookAt({ factory, details, web, pages, view });
  const page = now.page ? (pages?.get(now.page) ?? null) : null;
  // The one Builder tried nothing here: its page has the whole view.
  const quick = copyOf(factory, now, view.compared);
  const watching = shown ? (quick?.id ?? now.shown) : null;
  useEffect(() => {
    useBrowserView.setState({ watching });
    return () => useBrowserView.setState({ watching: null });
  }, [watching]);
  // With nothing running it is where the app will serve.
  const address = page?.address ?? (now.shown === null ? now.home : now.url)?.replace(/^https?:\/\//, "") ?? "";
  useSaySeen("work:browser", address ? tx`Browser, ${address}` : null);

  // A result nobody drives gets a page of its own in the browser, never the page of another result.
  const { url, page: pageKey, shown: result } = now;
  const wanting = shown && !pageKey && url !== null;
  useEffect(() => {
    if (wanting && url && pages && result !== null) keepPage(result, url, pages.open(url, pagesOfOthers(result)));
  }, [wanting, url, pages, result]);
  // It stays the result's page when whoever drove it is done.
  useEffect(() => {
    if (pageKey && result !== null) keepPage(result, url, pageKey);
  }, [pageKey, url, result]);

  // What was handed over since is what the person looks at now.
  const handed =
    (quick &&
      quick.id === result &&
      factory.decisions.find((d) => d.task === quick.id && d.state === "waiting" && d.id.startsWith("result-"))?.id) ||
    null;
  const seen = useRef({ result, handed });
  useEffect(() => {
    const last = seen.current;
    if (last.result === result && (handed === null || handed === last.handed)) return;
    seen.current = { result, handed };
    if (last.result === result && pageKey) pages?.history(pageKey, "reload");
  }, [result, handed, pageKey, pages]);

  // Who clicks into a page has chosen it: another task that starts running does not take its place.
  const used = shown && !!page?.focused;
  useEffect(() => {
    if (used && result !== null) choose(result, quick?.id);
  }, [used, result, quick?.id]);

  const started = view.starting !== null && now.running.includes(view.starting);
  useEffect(() => {
    if (started) useBrowserView.setState({ starting: null });
  }, [started]);

  // A click in the page takes it as well, and the Browser tab can hand it back.
  const session = page?.session ?? null;
  const taken = !!page?.tookOver && session !== null && session === now.driver?.session;
  const before = useRef({ page: now.page, taken: false });
  useEffect(() => {
    const last = before.current;
    before.current = { page: now.page, taken };
    if (taken && !last.taken) void hold(true);
    else if (!taken && last.taken && last.page === now.page && session !== null) void hold(false);
  }, [taken, now.page, session]);

  const [inside, setInside] = useState(false);
  const focused = shown && (inside || !!page?.focused);
  useEffect(() => {
    if (!focused) return;
    setContext("factoryBrowserFocus", true);
    return () => setContext("factoryBrowserFocus", false);
  }, [focused]);

  // What had the keyboard went away with the start: it goes on in the view, not at the page's top.
  const root = useRef<HTMLDivElement>(null);
  const lost = useRef(false);
  const onLeave = useCallback((hadKeyboard: boolean) => void (lost.current = hadKeyboard), []);
  useLayoutEffect(() => {
    if (!lost.current || view.starting !== null) return;
    lost.current = false;
    const at = (what: string) => root.current?.querySelector<HTMLElement>(what);
    (at("[data-start]") ?? at("[data-address]"))?.focus();
  });

  const [width, setWidth] = useState<number | null>(null);
  const size = sizeOf(view.size);
  const detail = typeof now.shown === "number" ? details.get(now.shown) : undefined;
  const Page = pages?.Page;
  return (
    <div
      ref={root}
      className={styles.view}
      onFocus={() => setInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInside(false);
      }}
    >
      <Bar factory={factory} look={now} quick={quick} page={page} address={address} pages={pages} />
      {now.shown === null || view.starting === now.shown || !now.running.includes(now.shown) ? (
        <Nothing
          look={now}
          factory={factory}
          starting={view.starting}
          onLeave={onLeave}
          last={lastRecording(details.values())}
          canStart={!!ofProject(web).length}
        />
      ) : (
        <div className={styles.body}>
          {now.page && Page ? (
            <Page page={now.page} size={size} className={styles.device} onWidth={setWidth} />
          ) : (
            <NoPage url={now.url} here={!!pages} />
          )}
          {!quick && (
            <Beside
              look={now}
              factory={factory}
              tried={triedIn(detail, now.driver)}
              page={page}
              width={width !== null && width < size.width ? width : null}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** It runs, and this window has no browser to show it in, or has not opened the page yet. */
function NoPage({ url, here }: { url: string | null; here: boolean }) {
  const tx = useTx();
  if (here || !url)
    return (
      <div className={clsx(styles.empty, styles.stage)}>
        <Spinner />
      </div>
    );
  return (
    <div className={clsx(styles.empty, styles.stage)}>
      <p className={styles.emptyTitle}>{tx("The built-in browser isn't available on this platform")}</p>
      <Button icon="external-link" onClick={() => void executeAction("factory.browser.openOutside")}>
        {tx("Open in Default Browser")}
      </Button>
    </div>
  );
}

/** Which of the two copies of a quick task's product runs: its own, or the main checkout to compare it with. */
function Copy({ quick, look, factory }: { quick: TaskCard; look: Look; factory: FactorySnapshot }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { shown } = look;
  const nameIn = (one: Shown) => (one === "merged" ? tx("Main checkout") : taskName(one, factory));
  const own = nameIn(quick.id);
  const name = nameIn(shown ?? quick.id);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.choice}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Which copy runs: ${name}`}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(
          shown === "merged" ? tx("Choose What to Watch") : tx`${own}, in its own folder. Choose main to compare.`,
          undefined,
          true,
        )}
      >
        <Icon name="branch" size={14} />
        <span>{name}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        aria-label={tx("Choose What to Watch")}
        items={[quick.id, "merged" as const].map((one) => ({
          label: nameIn(one),
          verbatim: true,
          checked: one === shown,
          run: () => void compare(quick.id, one),
        }))}
      />
    </>
  );
}

/** While it is being kept; a runner that tells nothing until it ends gives no number. */
function Suite({ suite }: { suite: SuiteProgress | null }) {
  const tx = useTx();
  const text = !suite
    ? tx("The whole suite runs")
    : suite.total === null
      ? tx`The whole suite runs: ${suite.done} so far`
      : tx`The whole suite runs: ${suite.done} of ${suite.total}`;
  return (
    <span className={clsx(styles.driver, styles.suite)} role="status" {...tooltipAttrs(text, undefined, true)}>
      <span>{text}</span>
      <span className={styles.live} aria-hidden="true" />
    </span>
  );
}

function Bar({
  factory,
  look,
  quick,
  page,
  address,
  pages,
}: {
  factory: FactorySnapshot;
  look: Look;
  /** The quick task whose copy is in front. */
  quick: TaskCard | null;
  page: EmbeddedPageState | null;
  address: string;
  pages: BrowserPagesService | null;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const device = useRef<HTMLButtonElement>(null);
  const size = useBrowserView((s) => sizeOf(s.size));
  const sizes = SIZES.map((s): MenuItem => ({
    label: tx(s.name) + t("factory.comma") + s.width,
    verbatim: true,
    checked: s.id === size.id,
    run: () => useBrowserView.setState({ size: s.id }),
  }));
  const { driver, held } = look;
  const word = driver ? roleWord(driver, factory.kind, tx) : "";
  const hand = held ? tx("Hand Back") : tx("Take Over");
  const driving = held ? tx("You are driving") : tx`The ${word} is driving`;
  return (
    <Toolbar aria-label="Browser" className={styles.bar}>
      <IconButton icon="arrow-left" action="factory.browser.back" disabled={!page?.canGoBack} />
      <IconButton icon="arrow-right" action="factory.browser.forward" disabled={!page?.canGoForward} />
      <IconButton icon="refresh" action="factory.browser.reload" disabled={!page} />
      <Address page={look.page} address={address} pages={pages} />
      <button
        ref={device}
        type="button"
        className={styles.choice}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tx("Device"), undefined, true)}
      >
        <Icon name="mobile" size={14} />
        <span className={styles.size}>
          {tx(size.name)}
          {t("factory.comma")}
          {size.width}
        </span>
        <Icon name="chevron-down" size={12} />
      </button>
      {quick && <Copy quick={quick} look={look} factory={factory} />}
      <span className={styles.grow} />
      {quick && isKept(quick) && <Suite suite={quick.quick?.suite ?? null} />}
      {driver && (
        <>
          <span className={styles.driver} role="status">
            <RoleFace role={held ? "person" : driver.role} />
            <span className={styles.driverText}>{driving}</span>
            {!held && <span className={styles.live} aria-hidden="true" />}
          </span>
          <Button size="small" title={hand} aria-label={hand} className={styles.hand} onClick={() => void hold(!held)}>
            {held ? <RoleFace role={driver.role} size={14} /> : <Icon name="role-person" size={14} />}
            <span className={styles.handText}>{hand}</span>
          </Button>
        </>
      )}
      <span className={styles.separator} aria-hidden="true" />
      <IconButton icon="open-in-tool-window" action="factory.browser.openInBrowser" disabled={!page} />
      <IconButton icon="web-inspector" action="factory.browser.inspect" disabled={!page} />
      <Menu open={open} onClose={() => setOpen(false)} anchor={device} items={sizes} title="Device" />
    </Toolbar>
  );
}

function Address({
  page,
  address,
  pages,
}: {
  page: string | null;
  address: string;
  pages: BrowserPagesService | null;
}) {
  const tx = useTx();
  const typed = useBrowserView((s) => (page === null ? undefined : s.drafts.get(page)));
  const [writing, setWriting] = useState(false);
  // What was typed stays when the person goes elsewhere; once the page has moved on it no longer applies.
  const draft = typed && (writing || typed.at === address) ? typed.text : null;
  const setDraft = (text: string | null) =>
    useBrowserView.setState((s) => {
      if (page === null || (text === null && !s.drafts.has(page))) return s;
      const drafts = new Map(s.drafts);
      if (text === null) drafts.delete(page);
      else drafts.set(page, { text, at: address });
      return { drafts };
    });
  const [wrong, setWrong] = useState(false);
  const [of, setOf] = useState(page);
  if (of !== page) {
    setOf(page);
    setWrong(false);
  }
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (!page || draft === null) return;
    if (pages?.navigate(page, draft)) setDraft(null);
    else setWrong(true);
  };
  return (
    <form className={styles.address} onSubmit={go}>
      <Icon name="web" size={14} />
      <input
        aria-label={tx("Address")}
        aria-invalid={wrong || undefined}
        spellCheck={false}
        autoComplete="off"
        data-address
        readOnly={!page}
        value={draft ?? address}
        onChange={(e) => {
          setDraft(e.target.value);
          setWrong(false);
        }}
        onFocus={(e) => {
          setWriting(true);
          e.target.select();
        }}
        onBlur={() => {
          setWriting(false);
          setWrong(false);
          if (draft !== null) setDraft(draft.trim() && draft !== address ? draft : null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || draft === null) return;
          e.stopPropagation();
          setDraft(null);
          setWrong(false);
        }}
      />
    </form>
  );
}

/**
 * The button that was pressed goes away; the keyboard waits on this line and says so when it leaves. This is drawn
 * late when the view opens for the first time: who went on elsewhere by then, as to the answers in Agents, stays there.
 */
function Starting({ shown, onLeave }: { shown: Shown; onLeave: (hadKeyboard: boolean) => void }) {
  const tx = useTx();
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = line.current;
    if (document.activeElement === document.body) el?.focus();
    onLeave(false);
    return () => onLeave(document.activeElement === el);
  }, [onLeave]);
  const what = shown === "merged" ? "" : taskName(shown);
  return (
    <div className={styles.empty}>
      <Spinner size={24} />
      <p ref={line} tabIndex={-1} role="status" className={styles.emptyTitle}>
        {shown === "merged" ? tx("Starting the app") : tx`Starting the result of ${what}`}
      </p>
    </div>
  );
}

function Nothing({
  look,
  factory,
  starting,
  onLeave,
  last,
  canStart,
}: {
  look: Look;
  factory: FactorySnapshot;
  starting: Shown | null;
  onLeave: (hadKeyboard: boolean) => void;
  last: Recording | null;
  canStart: boolean;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  if (starting !== null) return <Starting key={starting} shown={starting} onLeave={onLeave} />;
  const tasks = look.startable.filter((s) => s !== "merged");
  const [task] = tasks;
  return (
    <div className={styles.empty}>
      <Icon name="web" size={24} className={styles.emptyIcon} />
      <p className={styles.emptyTitle}>{tx("Nothing is running")}</p>
      <p className={styles.emptyText}>
        {canStart
          ? tx("The app starts by itself when a task reaches Testing. You can also start the one on main.")
          : tx("No run configuration of this project serves a web page. With one you can start a result here.")}
      </p>
      <div className={styles.offers}>
        {look.startable.includes("merged") && (
          <Button data-start icon="run" onClick={() => void start("merged")}>
            {startLabel("merged", tx)}
          </Button>
        )}
        {task !== undefined && tasks.length === 1 && (
          <Button data-start icon="run" onClick={() => void start(task)}>
            {startLabel(task, tx)}
          </Button>
        )}
        {tasks.length > 1 && (
          <>
            <Button ref={more} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
              {tx("Start a Task's Result")}
              <Icon name="chevron-down" size={12} />
            </Button>
            <Menu
              open={open}
              onClose={() => setOpen(false)}
              anchor={more}
              aria-label={tx("Start a Task's Result")}
              items={tasks.map((shown) => ({
                label: titleOf(shown, factory, tx),
                verbatim: true,
                run: () => void start(shown),
              }))}
            />
          </>
        )}
        {!canStart && (
          <Button onClick={() => void executeAction("run.editConfigs")}>{tx("Edit Configurations…")}</Button>
        )}
      </div>
      {last && (
        <button
          type="button"
          className={styles.link}
          onClick={() => void executeAction("factory.task.proof", { proof: last.proof })}
        >
          <Recorded last={last} />
        </button>
      )}
    </div>
  );
}

function Recorded({ last }: { last: Recording }) {
  const tx = useTx();
  const [task, time] = [taskName(last.task), clock(last.atMs)];
  return tx`Play the last recording, ${task} at ${time}`;
}

/** Whose app runs here. With more than one to look at, it is the button that changes it. */
function App({ look, factory }: { look: Look; factory: FactorySnapshot }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { shown, running, startable } = look;
  const id = typeof shown === "number" ? taskName(shown) : "";
  const name = shown === "merged" ? tx("main checkout") : tx`worktree of ${id}`;
  if (running.length + startable.length < 2) return name;
  const items: MenuItem[] = [
    ...running.map((one): MenuItem => ({
      label: titleOf(one, factory, tx),
      verbatim: true,
      checked: one === shown,
      run: () => choose(one),
    })),
    ...(startable.length ? [{ kind: "separator" } as const] : []),
    ...startable.map((one): MenuItem => ({
      label: startLabel(one, tx),
      verbatim: true,
      icon: "run",
      run: () => void start(one),
    })),
  ];
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.app}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tx("Choose What to Watch"), undefined, true)}
      >
        {name}
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        items={items}
        aria-label={tx("Choose What to Watch")}
      />
    </>
  );
}

function Beside({
  look,
  factory,
  tried,
  page,
  width,
}: {
  look: Look;
  factory: FactorySnapshot;
  tried: readonly Tried[];
  page: EmbeddedPageState | null;
  /** The width the page got, when there was no room for the device's. */
  width: number | null;
}) {
  const tx = useTx();
  const { shown, driver, held } = look;
  const word = driver ? roleWord(driver, factory.kind, tx) : "";
  const task = typeof shown === "number" ? shown : null;
  const [errors, requests, refused] = [page?.errors ?? 0, page?.requests ?? 0, page?.refused ?? []];
  const id = task === null ? "" : taskName(task);
  const status = refused[0];
  return (
    <aside aria-label={tx("What was tried")} className={styles.beside}>
      {task !== null && (
        <>
          <div className={styles.head}>
            <h2>{tx("Tried here")}</h2>
            <button
              type="button"
              className={clsx(styles.link, styles.mono)}
              onClick={() => void executeAction("factory.task.open", { task })}
            >
              {id}
            </button>
          </div>
          {tried.length > 0 ? (
            <ol className={styles.steps}>
              {tried.map((step) => (
                <li key={step.key} data-state={step.state}>
                  {step.state === "now" ? (
                    <span className={clsx(styles.now, !held && styles.live)} aria-hidden="true" />
                  ) : (
                    <Icon
                      name={step.state === "ok" ? "check" : "close"}
                      size={16}
                      className={step.state === "ok" ? styles.ok : styles.failed}
                      label={step.state === "ok" ? tx("Done") : tx("Failed")}
                    />
                  )}
                  <StepText step={step} waiting={step.state === "now" && held ? word : null} />
                  <span className={styles.time}>
                    {step.state === "now" ? t("factory.now") : step.atMs !== null && clock(step.atMs)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.none}>{tx("No steps are recorded yet.")}</p>
          )}
        </>
      )}
      <dl className={styles.facts}>
        <dt>{tx("App")}</dt>
        <dd>
          <App look={look} factory={factory} />
        </dd>
        {width !== null && (
          <>
            <dt>{tx("Width")}</dt>
            <dd>{tx`${width}, there is no room for more`}</dd>
          </>
        )}
        {page && (
          <>
            {page.testClock !== null && (
              <>
                <dt>{tx("Test clock")}</dt>
                <dd>{page.testClock}</dd>
              </>
            )}
            <dt>{tx("Console")}</dt>
            <dd className={clsx(errors > 0 && styles.failed)}>
              {errors === 0 ? tx("No errors") : errors === 1 ? tx("1 error") : tx`${errors} errors`}
            </dd>
            <dt>{tx("Network")}</dt>
            <dd>
              {requests === 1 ? tx("1 request") : tx`${requests} requests`}
              {refused.length === 1 && status !== undefined && <>, {tx`1 refused (${status})`}</>}
              {refused.length > 1 && <>, {tx`${refused.length} refused`}</>}
            </dd>
          </>
        )}
      </dl>
    </aside>
  );
}

/** A step opens what was recorded in it. */
function StepText({ step, waiting }: { step: Tried; waiting: string | null }) {
  const tx = useTx();
  if (waiting !== null) return <span className={styles.text}>{tx`You are driving. The ${waiting} waits.`}</span>;
  const { proof } = step;
  const text = plainNames(worded(step.text));
  if (!proof?.available) return <span className={styles.text}>{text}</span>;
  return (
    <button
      type="button"
      className={clsx(styles.text, styles.proof)}
      onClick={() => void executeAction("factory.task.proof", { proof })}
      {...tooltipAttrs(tx("Show Proof"), undefined, true)}
    >
      {text}
    </button>
  );
}
