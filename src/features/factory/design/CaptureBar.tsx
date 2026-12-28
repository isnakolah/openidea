/** How Built is filled, seen from the canvas: its tools in the bar, how far a capture is, and what it left. */
import { useEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { txTemplate, useT, useTx } from "@/platform/i18n";
import type { DesignBook, DesignCaptured } from "@/platform/ipc";
import { Button, EmptyState, Icon, IconButton, Menu, ProgressBar, tooltipAttrs, type MenuItem } from "@/ui";
import { toolWindowService, useDesignCapture, useWebRunConfigs } from "@/workbench/contributions";
import { worded } from "../shared/hostWords";
import { useFactory } from "../store";
import { BuiltBy } from "./BuiltBy";
import { LeftOut } from "./LeftOut";
import { nameOfScreen } from "./model";
import { capture, loadBook, onlyToRead, sayWhyOff, shownPage, useDesign } from "./state";
import styles from "./Filling.module.css";

/** Marks the button that takes the keyboard when a line under the bar goes. The cut drops what has `data-capture`. */
const CAPTURE = "data-capture-button";

function useCapturing(): boolean {
  const running = useDesignCapture((s) => s.job !== null);
  return useDesign((s) => s.asking) || running;
}

/** Why no capture can be asked for now. */
function useWhyNot(book: DesignBook): string | undefined {
  const tx = useTx();
  const busy = useCapturing();
  const isOnlyRead = useFactory((s) => s.factory === null);
  if (isOnlyRead) return onlyToRead();
  if (busy) return tx("A capture is running");
  return book.screens?.length ? undefined : tx("No screen is listed yet. Find Screens looks for them.");
}

function CaptureButton({ book, primary }: { book: DesignBook; primary?: boolean }) {
  const tx = useTx();
  const why = useWhyNot(book);
  return (
    <Button
      size="small"
      icon="image"
      variant={primary ? "primary" : "secondary"}
      className={styles.asks}
      aria-label={tx("Capture")}
      // Pressed, it keeps the keyboard and says why it does nothing, which a disabled one can't.
      aria-disabled={why !== undefined || undefined}
      aria-description={why}
      onClick={() => (why === undefined ? void capture() : sayWhyOff(why))}
      {...{ [CAPTURE]: "" }}
      {...tooltipAttrs(why ?? tx("Capture"), undefined, true)}
    >
      <span className={styles.label}>{tx("Capture")}</span>
    </Button>
  );
}

/** In the bar while Built is shown. */
export function CaptureTools({ book }: { book: DesignBook }) {
  const tx = useTx();
  const busy = useCapturing();
  const filling = useDesign((s) => s.filling);
  const page = useDesign((s) => shownPage(s)?.id);
  const more = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const { builtBy } = book;
  const items: MenuItem[] = [
    ...(builtBy === "browser" && page
      ? ([
          { kind: "action", action: "factory.design.capture", arg: { page }, label: "Capture This Page", icon: null },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    { kind: "action", action: "factory.design.builtBy", icon: null },
  ];
  return (
    <span className={styles.tools}>
      {builtBy === "browser" && (
        <>
          <CaptureButton book={book} />
          <IconButton
            icon="search"
            title="Find Screens"
            className={styles.asks}
            aria-disabled={busy || undefined}
            aria-description={busy ? tx("A capture is running") : undefined}
            onClick={() => void capture([], true)}
          />
        </>
      )}
      {builtBy === "pictures" && (
        <span className={styles.from} {...tooltipAttrs(tx("Pictures come from the Tester"), undefined, true)}>
          {tx("Pictures come from the Tester")}
        </span>
      )}
      {builtBy === "command" && book.capture !== null && <IconButton icon="copy" action="factory.design.copyCapture" />}
      <IconButton
        ref={more}
        icon="more"
        title="More"
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
      />
      <Menu
        open={menu}
        onClose={() => setMenu(false)}
        anchor={more}
        placement="bottom-start"
        aria-label={tx("More")}
        items={menu ? items : []}
      />
      {filling && (
        <BuiltBy
          book={book}
          anchor={more}
          onClose={(why) => {
            // Opening the design may have moved the keyboard, so the popup would give it back elsewhere.
            if (why !== "outside") more.current?.focus();
            useDesign.setState({ filling: false });
          }}
        />
      )}
    </span>
  );
}

/** What the window or the host says of a screen: the host's sentence, or one of the catalog. */
function said(text: string): string {
  const as = worded(text);
  return as === text ? txTemplate(text) : as;
}

/** Under the bar: how far the capture is, or what came of it until that is closed. */
export function CaptureLine({ book }: { book: DesignBook }) {
  const tx = useTx();
  const { done, of, screen, last } = useDesignCapture();
  const busy = useCapturing();
  const uncaptured = useDesign((s) => s.uncaptured);
  const putAway = useDesign((s) => s.putAway);
  const root = useRef<HTMLDivElement>(null);
  const known = useRef(last);
  useEffect(() => {
    if (last === known.current) return;
    known.current = last;
    if (last) void loadBook();
  }, [last]);

  /** The keyboard goes back to where a capture is asked for. */
  const toCapture = () => {
    const button = document.querySelector<HTMLElement>(`[${CAPTURE}]`);
    (button ?? root.current?.parentElement?.querySelector<HTMLElement>("[role=region]"))?.focus();
  };
  const close = () => {
    toCapture();
    useDesign.setState({ uncaptured: null, putAway: last });
  };

  if (busy)
    return (
      <div className={styles.line}>
        <span role="status">{of ? tx("Capturing") : tx("Starting the product")}</span>
        <ProgressBar className={styles.progress} value={of ? done / of : null} aria-label={tx("Capture")} />
        {of > 0 && <span className={styles.count}>{tx`${done} of ${of}`}</span>}
        {screen !== null && (
          <span className={styles.screen} {...tooltipAttrs(nameOfScreen(book, screen), undefined, true)}>
            {nameOfScreen(book, screen)}
          </span>
        )}
      </div>
    );
  if (uncaptured !== null)
    return (
      <div ref={root} className={styles.line}>
        <Icon name="warning" size={14} />
        <span role="status" className={styles.words}>
          {said(uncaptured)}
        </span>
        <IconButton size="small" icon="close" title="Close" onClick={close} />
      </div>
    );
  if (!last || last === putAway) return null;
  return (
    <div ref={root} className={styles.result}>
      <div className={styles.parts}>
        <Outcome result={last} />
        <Failed book={book} failed={last.failed} />
        <LeftOut book={book} refused={last.refused} onSettled={toCapture} />
        {last.notes.map((note) => (
          <p key={note} className={styles.quiet}>
            {said(note)}
          </p>
        ))}
      </div>
      <IconButton size="small" icon="close" title="Close" onClick={close} />
    </div>
  );
}

function Outcome({ result }: { result: DesignCaptured }) {
  const t = useT();
  const { changed, gone, same } = result;
  const parts = [
    ...(result.new.length ? [t("factory.design.new", { count: result.new.length })] : []),
    ...(changed.length ? [t("factory.design.changed", { count: changed.length })] : []),
    ...(gone.length ? [t("factory.design.gone", { count: gone.length })] : []),
    ...(same ? [t("factory.design.same", { count: same })] : []),
  ];
  if (!parts.length) return null;
  return (
    <p role="status" className={styles.head}>
      <Icon name="check" size={14} />
      <span>{parts.join(t("factory.listComma"))}</span>
    </p>
  );
}

const NO_CONFIG = /^(?:No run configuration |Its run configuration is not there)/;
const NOT_STARTED = /^The product does not run here, | ended before it served a page\.$| served no page within /;

/** Where it helps to go when the product serves nothing; nowhere when that is not why the capture ended. */
function WayOut({ why, printed }: { why: string; printed: boolean }) {
  if (NO_CONFIG.test(why))
    return (
      <Button size="small" variant="ghost" onClick={() => void executeAction("run.editConfigs")}>
        Edit Configurations…
      </Button>
    );
  if (!printed && !NOT_STARTED.test(why)) return null;
  return (
    <Button size="small" variant="ghost" onClick={() => toolWindowService().show("run", true)}>
      Open Run
    </Button>
  );
}

/** The screens that could not be drawn; without a name it is the product that did not start. */
function Failed({ book, failed }: { book: DesignBook; failed: DesignCaptured["failed"] }) {
  const tx = useTx();
  if (!failed.length) return null;
  const start = failed.find((f) => !f.screen);
  const screens = failed.filter((f) => f.screen);
  // Its reason is one line, and what the product printed follows.
  const [why = "", ...output] = start?.why.split("\n") ?? [];
  return (
    <section aria-label={tx("Not captured")}>
      {start && (
        <div className={styles.rows}>
          <p role="status" className={styles.head}>
            <Icon name="warning" size={14} />
            <span className={styles.words}>{said(why)}</span>
            <WayOut why={why} printed={output.length > 0} />
          </p>
          {output.length > 0 && (
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls, so the keyboard has to reach it
            <pre className={styles.output} role="group" aria-label={tx("Output")} tabIndex={0}>
              {output.join("\n")}
            </pre>
          )}
        </div>
      )}
      {screens.length > 0 && (
        <>
          <p role="status" className={styles.head}>
            <Icon name="warning" size={14} />
            <span>
              {screens.length === 1
                ? tx("1 screen could not be captured. Its old drawings stay.")
                : tx`${screens.length} screens could not be captured. Their old drawings stay.`}
            </span>
          </p>
          <ul className={styles.rows}>
            {screens.map((f) => (
              <li key={f.screen}>
                <b>{nameOfScreen(book, f.screen)}</b>
                <span className={styles.why}>{said(f.why)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Nothing is on Built yet: what fills it, and the first step to it. */
export function EmptyBuilt({ book }: { book: DesignBook }) {
  const tx = useTx();
  const serves = useWebRunConfigs((s) => s.configs.length > 0);
  const busy = useCapturing();
  if (book.builtBy === "pictures")
    return (
      <EmptyState title={tx("Nothing is captured yet")}>
        {tx("The Tester’s pictures come here when a design is built.")}
      </EmptyState>
    );
  if (book.builtBy === "command")
    return (
      <EmptyState
        title={tx("Nothing is captured yet")}
        actions={
          book.capture !== null && (
            <Button icon="copy" onClick={() => void executeAction("factory.design.copyCapture")}>
              Copy the Capture Command
            </Button>
          )
        }
      >
        {tx("Only the capture changes what is built.")}
      </EmptyState>
    );
  if (!serves)
    return (
      <EmptyState
        title={tx("No run configuration serves a page")}
        actions={<Button onClick={() => void executeAction("run.editConfigs")}>Edit Configurations…</Button>}
      >
        {tx("The browser draws the screens of the product, so it has to run.")}
      </EmptyState>
    );
  return (
    <EmptyState
      title={tx("Nothing is captured yet")}
      actions={
        <>
          <CaptureButton book={book} primary />
          <Button
            size="small"
            icon="search"
            className={styles.asks}
            aria-disabled={busy || undefined}
            onClick={() => void capture([], true)}
          >
            Find Screens
          </Button>
        </>
      }
    >
      {tx("Find Screens follows the product’s links and lists its pages.")}
    </EmptyState>
  );
}
