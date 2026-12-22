/**
 * The Browser view of Work: the running result of a task or of everything merged, in the IDE's own
 * browser, with what the Tester tried beside it. The person can take the page and hand it back.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import type { FactoryKind, FactorySnapshot, Member, Role } from "@/platform/ipc";
import { Button, Icon, IconButton, Menu, Spinner, Toolbar, tooltipAttrs, type MenuItem } from "@/ui";
import {
  usePaneShown,
  useBrowserPages,
  useWebRunConfigs,
  type BrowserPagesService,
  type EmbeddedPageState,
} from "@/workbench/contributions";
import { clock } from "../shared/format";
import { RoleFace } from "../shared/RoleFace";
import { loadTask, useFactory } from "../store";
import {
  atWork,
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
import { choose, hold, openPlace, start } from "./browserRun";
import styles from "./BrowserView.module.css";

type Tx = ReturnType<typeof useTx>;

const ROLES: Record<Role, string> = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
};

/** Who drives, as the person knows them: the kind of product may have its own word for a Tester. */
const roleWord = (member: Member, kind: FactoryKind, tx: Tx) =>
  tx(member.role === "tester" ? kind.testerWord : ROLES[member.role]);

const nameOf = (shown: Shown, tx: Tx) => (shown === "merged" ? tx("Merged result") : `#${shown}`);

const startLabel = (shown: Shown, tx: Tx) => {
  if (shown === "merged") return tx("Start the Merged Result");
  const id = `#${shown}`;
  return tx`Start the Result of ${id}`;
};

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
  const landed = factory.cards.filter((c) => c.state === "done").sort((a, b) => b.sinceMs - a.sinceMs)[0];
  const wanted = [...atWork(factory), ...(landed ? [landed] : [])].map((c) => c.id);
  const missing = wanted.filter((id) => !details.has(id)).join(",");
  useEffect(() => {
    if (missing) for (const id of missing.split(",")) loadTask(Number(id)).catch(() => undefined);
  }, [missing]);
  return details;
}

function Watching({ factory }: { factory: FactorySnapshot }) {
  const details = useDetails(factory);
  const web = useWebRunConfigs((s) => s.configs);
  const pages = usePages();
  const view = useBrowserView();
  const shown = usePaneShown();
  const now = lookAt({ factory, details, web, pages, view });
  const page = now.page ? (pages?.get(now.page) ?? null) : null;

  // A result nobody drives gets a page of its own in the browser.
  const { url } = now;
  const wanting = shown && !now.page && url !== null;
  useEffect(() => {
    if (wanting && url && pages) useBrowserView.setState({ opened: { url, page: pages.open(url) } });
  }, [wanting, url, pages]);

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

  const [width, setWidth] = useState<number | null>(null);
  const detail = typeof now.shown === "number" ? details.get(now.shown) : undefined;
  const Page = pages?.Page;
  return (
    <div
      className={styles.view}
      onFocus={() => setInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInside(false);
      }}
    >
      <Bar factory={factory} look={now} page={page} pages={pages} />
      {now.shown === null || view.starting === now.shown || !now.running.includes(now.shown) ? (
        <Nothing
          look={now}
          starting={view.starting}
          last={lastRecording(details.values())}
          canStart={!!ofProject(web).length}
        />
      ) : (
        <div className={styles.body}>
          {now.page && Page ? (
            <Page page={now.page} size={sizeOf(view.size)} onWidth={setWidth} />
          ) : (
            <NoPage url={now.url} here={!!pages} />
          )}
          <Beside
            look={now}
            tried={triedIn(detail, now.driver)}
            page={page}
            width={width !== null && width < sizeOf(view.size).width ? width : null}
          />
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

function Bar({
  factory,
  look,
  page,
  pages,
}: {
  factory: FactorySnapshot;
  look: Look;
  page: EmbeddedPageState | null;
  pages: BrowserPagesService | null;
}) {
  const tx = useTx();
  const [open, setOpen] = useState<"result" | "size" | null>(null);
  const result = useRef<HTMLButtonElement>(null);
  const device = useRef<HTMLButtonElement>(null);
  const size = useBrowserView((s) => sizeOf(s.size));
  const titleOf = (shown: Shown) => {
    const title = factory.cards.find((c) => c.id === shown)?.title;
    return title ? `${nameOf(shown, tx)} ${title}` : nameOf(shown, tx);
  };
  const results: MenuItem[] = [
    ...look.running.map((shown): MenuItem => ({
      label: titleOf(shown),
      verbatim: true,
      checked: shown === look.shown,
      run: () => choose(shown),
    })),
    ...(look.running.length && look.startable.length ? [{ kind: "separator" } as const] : []),
    ...look.startable.map((shown): MenuItem => ({
      label: startLabel(shown, tx),
      verbatim: true,
      icon: "run",
      run: () => void start(shown),
    })),
  ];
  const sizes = SIZES.map((s): MenuItem => ({
    label: `${tx(s.name)}, ${s.width}`,
    verbatim: true,
    checked: s.id === size.id,
    run: () => useBrowserView.setState({ size: s.id }),
  }));
  const { driver, held } = look;
  const word = driver ? roleWord(driver, factory.kind, tx) : "";
  const driving = held ? tx("You are driving") : tx`The ${word} is driving`;
  return (
    <Toolbar aria-label="Browser" className={styles.bar}>
      {results.length > 0 && (
        <button
          ref={result}
          type="button"
          className={styles.choice}
          aria-haspopup="menu"
          aria-expanded={open === "result"}
          onClick={() => setOpen(open === "result" ? null : "result")}
          {...tooltipAttrs(look.shown === null ? tx("Choose a Result") : titleOf(look.shown), undefined, true)}
        >
          <span>{look.shown === null ? tx("Result") : nameOf(look.shown, tx)}</span>
          <Icon name="chevron-down" size={12} />
        </button>
      )}
      <IconButton icon="arrow-left" action="factory.browser.back" disabled={!page?.canGoBack} />
      <IconButton icon="arrow-right" action="factory.browser.forward" disabled={!page?.canGoForward} />
      <IconButton icon="refresh" action="factory.browser.reload" disabled={!page} />
      <Address key={look.page ?? "none"} page={look.page} state={page} url={look.url} pages={pages} />
      <button
        ref={device}
        type="button"
        className={styles.choice}
        aria-haspopup="menu"
        aria-expanded={open === "size"}
        onClick={() => setOpen(open === "size" ? null : "size")}
        {...tooltipAttrs(tx("Device"), undefined, true)}
      >
        <Icon name="mobile" size={14} />
        <span>
          {tx(size.name)}, {size.width}
        </span>
        <Icon name="chevron-down" size={12} />
      </button>
      <span className={styles.grow} />
      {driver && (
        <>
          <span className={styles.driver} role="status">
            <RoleFace role={held ? "person" : driver.role} />
            <span className={styles.driverText}>{driving}</span>
            {!held && <span className={styles.live} aria-hidden="true" />}
          </span>
          <Button size="small" onClick={() => void hold(!held)}>
            {held ? tx("Hand Back") : tx("Take Over")}
          </Button>
        </>
      )}
      <span className={styles.separator} aria-hidden="true" />
      <IconButton icon="open-in-tool-window" action="factory.browser.openInBrowser" disabled={!page} />
      <IconButton icon="web-inspector" action="factory.browser.inspect" disabled={!page} />
      <Menu
        open={open === "result"}
        onClose={() => setOpen(null)}
        anchor={result}
        items={results}
        aria-label={tx("Result")}
      />
      <Menu open={open === "size"} onClose={() => setOpen(null)} anchor={device} items={sizes} title="Device" />
    </Toolbar>
  );
}

function Address({
  page,
  state,
  url,
  pages,
}: {
  page: string | null;
  state: EmbeddedPageState | null;
  url: string | null;
  pages: BrowserPagesService | null;
}) {
  const tx = useTx();
  /** What is being typed; the page's own address otherwise. */
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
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
        disabled={!page}
        value={draft ?? state?.address ?? url?.replace(/^https?:\/\//, "") ?? ""}
        onChange={(e) => {
          setDraft(e.target.value);
          setWrong(false);
        }}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          setDraft(null);
          setWrong(false);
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

function Nothing({
  look,
  starting,
  last,
  canStart,
}: {
  look: Look;
  starting: Shown | null;
  last: Recording | null;
  canStart: boolean;
}) {
  const tx = useTx();
  // The button that was pressed goes away; the keyboard stays in the view.
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (starting !== null) line.current?.focus();
  }, [starting]);
  if (starting !== null) {
    const what = nameOf(starting, tx);
    return (
      <div className={styles.empty}>
        <Spinner size={24} />
        <p ref={line} tabIndex={-1} role="status" className={styles.emptyTitle}>
          {starting === "merged" ? tx("Starting the merged result") : tx`Starting the result of ${what}`}
        </p>
      </div>
    );
  }
  const task = look.startable.find((s) => s !== "merged");
  const merged: Shown | undefined = look.startable.includes("merged") ? "merged" : undefined;
  const offers = [task, merged].filter((s) => s !== undefined);
  return (
    <div className={styles.empty}>
      <Icon name="web" size={24} className={styles.emptyIcon} />
      <p className={styles.emptyTitle}>{tx("Nothing is running")}</p>
      <p className={styles.emptyText}>
        {canStart
          ? tx("The Tester starts a task's result when it tries it. You can also start one yourself.")
          : tx("No run configuration of this project serves a web page. With one you can start a result here.")}
      </p>
      <div className={styles.offers}>
        {offers.map((shown) => (
          <Button key={shown} icon="run" onClick={() => void start(shown)}>
            {startLabel(shown, tx)}
          </Button>
        ))}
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
  const [task, time] = [`#${last.task}`, clock(last.atMs)];
  return tx`Play the last recording, ${task} at ${time}`;
}

const MARKS = { ok: "check", failed: "close" } as const;

function Beside({
  look,
  tried,
  page,
  width,
}: {
  look: Look;
  tried: readonly Tried[];
  page: EmbeddedPageState | null;
  /** The width the page got, when there was no room for the device's. */
  width: number | null;
}) {
  const tx = useTx();
  const { shown, driver, held } = look;
  const kind = useFactory((s) => s.factory?.kind);
  const word = driver && kind ? roleWord(driver, kind, tx) : "";
  const task = typeof shown === "number" ? shown : null;
  const [errors, requests, refused] = [page?.errors ?? 0, page?.requests ?? 0, page?.refused ?? []];
  const id = `#${task}`;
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
                      name={MARKS[step.state]}
                      size={16}
                      className={step.state === "ok" ? styles.ok : styles.failed}
                      label={step.state === "ok" ? tx("Done") : tx("Failed")}
                    />
                  )}
                  <StepText step={step} waiting={step.state === "now" && held ? word : null} />
                  <span className={styles.time}>
                    {step.state === "now" ? tx("now") : step.atMs !== null && clock(step.atMs)}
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
        <dd>{task === null ? tx("Merged result") : tx`worktree of ${id}`}</dd>
        {width !== null && (
          <>
            <dt>{tx("Width")}</dt>
            <dd>{tx`${width}, there is no room for more`}</dd>
          </>
        )}
        {page && (
          <>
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
  if (!proof?.available) return <span className={styles.text}>{step.text}</span>;
  return (
    <button
      type="button"
      className={clsx(styles.text, styles.proof)}
      onClick={() => void executeAction("factory.task.proof", { proof })}
      {...tooltipAttrs(tx("Show Proof"), undefined, true)}
    >
      {step.text}
    </button>
  );
}
