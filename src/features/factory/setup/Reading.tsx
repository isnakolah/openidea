/** What the factory reads before the review, how far it is, and what it leaves alone. */
import { useState } from "react";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { t, tx, useTx } from "@/platform/i18n";
import type { FoundTask, Setup, Source, SourceState } from "@/platform/ipc";
import { Button, Checkbox, Icon, Input, ProgressBar, Spinner, T } from "@/ui";
import { bytes } from "../shared/format";
import { worded } from "../shared/hostWords";
import { Note } from "../shared/ui";
import { Foot, Head, Section } from "./parts";
import { cancelReading, editSetup, startSetup, useSetup } from "./store";
import styles from "./setup.module.css";

const ICONS: Record<string, string> = {
  commits: "commit",
  worktrees: "branch",
  sessions: "toolwindow-agents",
  github: "folder-github",
  jira: "list",
  azure: "list",
};

/** Settings pages where a source is connected. */
const SIGN_IN: Record<string, string> = { jira: "vcs.jira", github: "vcs.github", azure: "vcs.azureDevOps" };

const LIVE: readonly SourceState[] = ["waiting", "reading"];

export function foundWord(task: FoundTask): string {
  if (task.state === "toDo") return tx("Not started");
  if (task.state === "started") return tx("Started, not finished");
  if (task.state === "delivered") return tx("Delivered, no check found");
  return task.checks.length === 1
    ? tx("Delivered, 1 check recorded")
    : tx`Delivered, ${task.checks.length} checks recorded`;
}

/** "Reading the history · 5 of 9 sessions", for the status bar. */
export function readingLine(setup: Setup): string {
  const source = setup.sources.find((s) => s.state === "reading");
  if (!source) return tx("Reading the history");
  const place = source.total === null ? String(source.read) : tx`${source.read} of ${source.total}`;
  return tx`Reading the history · ${source.title}, ${place}`;
}

function SourceStatus({ source }: { source: Source }) {
  const tx = useTx();
  if (source.state === "notSignedIn") {
    const page = SIGN_IN[source.id];
    return page ? (
      <Button size="small" onClick={() => void executeAction("file.settings", page)}>
        Sign In…
      </Button>
    ) : (
      <span className={styles.status}>
        <T>Not signed in</T>
      </span>
    );
  }
  if (source.state === "reading")
    return (
      <span className={styles.status}>
        <Spinner size={14} className={styles.running} />
        <T>Running</T>
      </span>
    );
  const [icon, word, tone] = (
    {
      waiting: ["clock", "Next", undefined],
      done: ["check", "Done", styles.ok],
      skipped: ["minus", "Skipped", undefined],
      failed: ["warning", "Could not be read", styles.warn],
    } as const
  )[source.state];
  return (
    <span className={styles.status}>
      <Icon name={icon} size={14} className={tone} />
      {source.state === "waiting" ? t("factory.next") : tx(word)}
    </span>
  );
}

function SourceRow({ source, busy }: { source: Source; busy: boolean }) {
  const tx = useTx();
  const skipped = source.state === "skipped" || source.state === "notSignedIn";
  return (
    <li className={styles.source}>
      <Checkbox
        checked={!skipped}
        disabled={busy || !LIVE.includes(source.state)}
        aria-label={tx`Read ${source.title}`}
        onChange={() => void editSetup({ type: "skip", source: source.id })}
      />
      <Icon name={ICONS[source.id] ?? "document"} size={16} />
      <div>
        <b>{tx(source.title)}</b>
        <span className={styles.muted}>{source.detail}</span>
        {source.state === "reading" && source.total !== null && (
          <div className={styles.meter}>
            <ProgressBar
              value={source.total === 0 ? 0 : source.read / source.total}
              aria-label={tx`${source.read} of ${source.total} read`}
            />
          </div>
        )}
      </div>
      <SourceStatus source={source} />
    </li>
  );
}

/** A folder or file the known sources miss: notes, an export of a tracker. */
function AddSource({ busy }: { busy: boolean }) {
  const tx = useTx();
  const [path, setPath] = useState<string | null>(null);
  const add = async (chosen: string) => {
    if (await editSetup({ type: "addSource", path: chosen.trim() })) setPath(null);
  };
  const browse = async (directory: boolean) => {
    const chosen = await choosePath({ directory, title: tx("Read as Well") });
    if (chosen) setPath(chosen);
  };
  if (path === null)
    return (
      <Button size="small" icon="plus" disabled={busy} onClick={() => setPath("")}>
        Add Source…
      </Button>
    );
  return (
    <form
      className={styles.add}
      onSubmit={(e) => {
        e.preventDefault();
        if (path.trim() && !busy) void add(path);
      }}
      onKeyDown={(e) => e.key === "Escape" && setPath(null)}
    >
      <Input
        autoFocus
        mono
        aria-label="Folder or file"
        value={path}
        placeholder={tx("A folder or file to read as well")}
        onChange={(e) => setPath(e.target.value)}
      />
      <Button size="small" onClick={() => void browse(true)}>
        Folder…
      </Button>
      <Button size="small" onClick={() => void browse(false)}>
        File…
      </Button>
      <Button size="small" type="submit" variant="primary" disabled={busy || !path.trim()}>
        Add
      </Button>
    </form>
  );
}

export function Reading({ setup, onBackground }: { setup: Setup; onBackground: () => void }) {
  const tx = useTx();
  const { busy, stopped } = useSetup();
  const partial = setup.found.filter((t) => t.partial);
  const ready = !setup.reading && !stopped;
  return (
    <>
      <Note tone="info">
        <b>
          <T>Reading only.</T>
        </b>{" "}
        <T>Nothing is written to the project until you approve the review.</T>
      </Note>
      <Head
        title={tx("Enable Factory")}
        text={tx("First the factory reads what has already been done here, so the team starts from your real history.")}
      />
      <div className={styles.read}>
        <div>
          <Section title="What to read">
            <ul className={styles.rows}>
              {setup.sources.map((s) => (
                <SourceRow key={s.id} source={s} busy={busy} />
              ))}
            </ul>
            <div className={styles.line}>
              <AddSource busy={busy} />
            </div>
          </Section>
          <p className={`${styles.muted} ${styles.line}`}>
            <Icon name="undo" size={14} />
            <T>You can cancel at any time. What was read is kept, and Enable Factory continues from there.</T>
          </p>
          {setup.found.length > 0 && (
            <Section title={ready ? "Found" : "Found so far"}>
              <ul className={styles.rows}>
                {setup.found.slice(-6).map((t) => (
                  <li key={t.id}>
                    <span className={`${styles.grow} ${styles.clip}`}>{t.title}</span>
                    <span className={styles.muted}>{foundWord(t)}</span>
                  </li>
                ))}
              </ul>
              <span className={styles.muted}>
                <T>You can correct all of this in the next step.</T>
              </span>
            </Section>
          )}
        </div>
        <div className={styles.side}>
          {setup.untouched.length > 0 && (
            <Section title="Left untouched">
              <p className={styles.muted}>
                <T>These worktrees have uncommitted work. The factory does not move, commit or clean it.</T>
              </p>
              <ul className={styles.rows}>
                {setup.untouched.map((u) => (
                  <li key={u.what}>
                    <Icon name="branch" size={14} />
                    <span className={`${styles.grow} ${styles.clip} ${styles.mono}`}>{u.what}</span>
                    <span className={styles.muted}>
                      {u.bytes === null ? worded(u.why) : `${worded(u.why)}, ${bytes(u.bytes)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {partial.length > 0 && (
            <Section title="Partial history">
              <p className={styles.muted}>
                <T>
                  No transcript was found for these. Only their dates and commits are known, and their cards say so.
                </T>
              </p>
              <ul className={styles.rows}>
                {partial.map((t) => (
                  <li key={t.id}>
                    <Icon name="toolwindow-agents" size={14} />
                    <span className={`${styles.grow} ${styles.clip}`}>{t.title}</span>
                    <span className={styles.muted}>{t.origin}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
      <Foot
        buttons={
          ready ? (
            <Button variant="primary" onClick={() => useSetup.setState({ step: "check" })}>
              Check What Was Found
            </Button>
          ) : stopped ? (
            <Button variant="primary" disabled={busy} onClick={() => void continueReading(setup)}>
              Continue Reading
            </Button>
          ) : (
            <>
              <Button disabled={busy} onClick={() => void cancelReading()}>
                Cancel
              </Button>
              <Button variant="primary" onClick={onBackground}>
                Continue in Background
              </Button>
            </>
          )
        }
      >
        {ready ? (
          <T>The history is read.</T>
        ) : stopped ? (
          <T>Reading stopped. What was read is kept.</T>
        ) : (
          <T>OpenIDEA tells you when the review is ready.</T>
        )}
      </Foot>
    </>
  );
}

const continueReading = (setup: Setup) =>
  startSetup({
    idea: setup.idea,
    kind: setup.kind.id,
    sources: setup.sources.filter((s) => s.state !== "skipped" && s.state !== "notSignedIn").map((s) => s.id),
    host: setup.host.kind === "server" ? setup.host.name : null,
  });
