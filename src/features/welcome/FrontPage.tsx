/** The front page of the highlighted project: what waits for the person, where they left off, what changed. */
import { useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { useActions } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { IpcError } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, fileIconName, Icon, IconButton, Menu, Spinner, T } from "@/ui";
import { refreshProjectFactories, useFactorySource } from "@/workbench/contributions";
import { RemoteKindTag } from "@/workbench/ProjectBadge";
import { FactoryStatus } from "./FactoryStatus";
import { useFront, useTrusted } from "./front";
import {
  actOnProjectFactory,
  type FrontFactory,
  type FrontFile,
  type FrontProblem,
  type FrontQuestion,
  type ProjectFactoryAct,
  type ProjectFront,
} from "./frontClient";
import { openAndRun, openAtFile } from "./openAt";
import styles from "./panes.module.css";
import { askRemoveRecent, ProjectBadge, recentMenu } from "./projectMenu";
import { openRecent, useRecent } from "./recent";
import type { ProjectEntry } from "./rows";

export function FrontPage({ entry }: { entry: ProjectEntry }) {
  const { m, factory } = entry;
  const { project } = m;
  const version = factory ? `${factory.paused}:${factory.running}:${factory.needsYou}` : "";
  const { status, front, retry, setFactory } = useFront(project, version);
  const trusted = useTrusted(project.path, !!front?.factory && (!!front.factory.question || front.factory.paused));
  return (
    <>
      <Header entry={entry} gone={status === "missing"} />
      <div className={styles.body} aria-busy={status === "loading" || undefined}>
        {status === "loading" && <Skeleton />}
        {status === "failed" && (
          <Notice text={<T>What is in this project could not be read. You can still open it.</T>}>
            <Button size="small" onClick={retry}>
              Try Again
            </Button>
          </Notice>
        )}
        {status === "missing" && (
          <Notice text={<T>The folder of this project is gone. It was moved, renamed or deleted.</T>}>
            {entry.recent && (
              <Button size="small" onClick={() => void askRemoveRecent(project)}>
                Remove from Recent Projects
              </Button>
            )}
          </Notice>
        )}
        {status === "ready" && front && (
          <Content entry={entry} front={front} trusted={trusted} setFactory={setFactory} reread={retry} />
        )}
      </div>
    </>
  );
}

function Header({ entry, gone }: { entry: ProjectEntry; gone: boolean }) {
  const { m } = entry;
  const { project } = m;
  const busy = useRecent((s) => s.opening !== null);
  const opening = useProject((s) => s.opening);
  const [menuOpen, setMenuOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  return (
    <header className={styles.head}>
      <ProjectBadge name={project.name} path={project.path} missing={gone} className={styles.bigBadge} />
      <div className={styles.headText}>
        <h2 className={styles.title}>
          <span className={styles.cut}>{project.name}</span>
          {m.remote && <RemoteKindTag kind={m.remote.kind} label={m.remote.kindLabel} />}
        </h2>
        <div className={styles.where} title={project.path}>
          <span className={styles.cut}>{m.displayPath}</span>
          {project.branch && (
            <>
              <Icon name="branch" size={12} />
              <span className={clsx(styles.cut, styles.branch)}>{project.branch}</span>
            </>
          )}
        </div>
      </div>
      {!gone && (
        <IconButton
          icon="external-link"
          title="Open in New Window"
          disabled={busy || opening}
          onClick={() => void openRecent(project, "new")}
        />
      )}
      <IconButton
        ref={more}
        icon="more"
        title="Project actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((v) => !v)}
      />
      <Menu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchor={more}
        items={recentMenu(project, undefined, undefined, entry.recent)}
        placement="bottom-end"
        aria-label="Project actions"
      />
      {!gone && (
        <Button variant="primary" disabled={busy || opening} onClick={() => void openRecent(project)}>
          <T>Open</T>
          <span className={styles.enter} aria-hidden="true">
            ↩
          </span>
        </Button>
      )}
    </header>
  );
}

function Notice({ text, children }: { text: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.notice} role="status">
      <p>{text}</p>
      {children}
    </div>
  );
}

/** Takes the places of the content, so nothing jumps when it arrives. */
function Skeleton() {
  const tx = useTx();
  return (
    <div className={styles.grid} role="status" aria-label={tx("Loading…")}>
      {[0, 1, 2, 3].map((part) => (
        <div key={part} className={styles.bones} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}

function Section({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  const tx = useTx();
  return (
    <section aria-label={tx(title)} className={styles.section}>
      <div className={styles.sectionHead}>
        <h3>{tx(title)}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

function Files({ files, open, changed }: { files: FrontFile[]; open: (file: FrontFile) => void; changed?: boolean }) {
  return files.map((file) => {
    const at = file.relPath.lastIndexOf("/");
    const name = file.relPath.slice(at + 1);
    return (
      <button key={file.path} type="button" className={styles.item} title={file.relPath} onClick={() => open(file)}>
        <Icon name={fileIconName(name, file.path)} size={16} />
        <span className={clsx(styles.itemName, changed && styles.changed, file.status === "deleted" && styles.deleted)}>
          {name}
        </span>
        <span className={styles.itemPlace}>{at < 0 ? "" : file.relPath.slice(0, at)}</span>
      </button>
    );
  });
}

function Content({
  entry,
  front,
  trusted,
  setFactory,
  reread,
}: {
  entry: ProjectEntry;
  front: ProjectFront;
  trusted: boolean | null;
  setFactory: (factory: FrontFactory) => void;
  reread: () => void;
}) {
  const tx = useTx();
  const { project } = entry.m;
  const { files, changes, commits, factory } = front;
  const problem = (part: FrontProblem["part"]) => front.problems.find((p) => p.part === part);
  const canFactory = useFactorySource((s) => s.source !== null);
  const openCommit = () => void openAndRun(project, "toolwindow.commit");
  return (
    <>
      {factory && (
        <Asking project={project} factory={factory} trusted={trusted} setFactory={setFactory} reread={reread} />
      )}
      <div className={styles.grid}>
        {files.length > 0 && (
          <Section title="Where you left off">
            <Files files={files} open={(f) => void openAtFile(project, f.path)} />
          </Section>
        )}
        {factory ? (
          <Work project={project} factory={factory} trusted={trusted} setFactory={setFactory} />
        ) : problem("factory") ? (
          <Section title="Factory" extra={entry.factory && <FactoryStatus factory={entry.factory} />}>
            <Unread problem={problem("factory")!} />
          </Section>
        ) : (
          canFactory &&
          !entry.factory && (
            <Section title="Factory">
              <p className={styles.quiet}>
                <T>Not in the factory. A team of agents could plan, build and test work here.</T>
              </p>
              <div className={styles.buttons}>
                <Button icon="hot-reload" onClick={() => void openAndRun(project, "factory.setup.enable")}>
                  Make It a Factory
                </Button>
              </div>
            </Section>
          )
        )}
        {changes && (
          <Section
            title="Uncommitted changes"
            extra={changes.total > 0 && <span className={styles.quietCount}>{changes.total}</span>}
          >
            {changes.total === 0 && (
              <p className={styles.quiet}>
                <T>Nothing to commit.</T>
              </p>
            )}
            <Files
              changed
              files={changes.files}
              open={(f) => (f.status === "deleted" ? openCommit() : void openAtFile(project, f.path))}
            />
            {changes.total > changes.files.length && changes.files.length > 0 && (
              <button type="button" className={styles.item} onClick={openCommit}>
                <span className={styles.itemPlace}>{tx`${changes.total - changes.files.length} more`}</span>
              </button>
            )}
          </Section>
        )}
        {!changes && problem("changes") && (
          <Section title="Uncommitted changes">
            {problem("changes")!.reason === "tooSlow" ? (
              <p className={styles.quiet}>
                <T>Too many files to check quickly. Open the project to see what changed.</T>
              </p>
            ) : (
              <Unread problem={problem("changes")!} />
            )}
          </Section>
        )}
        {commits.length === 0 && problem("commits") && (
          <Section title="Last commits">
            <Unread problem={problem("commits")!} />
          </Section>
        )}
        {commits.length > 0 && (
          <Section title="Last commits">
            {commits.map((c) => (
              <button
                key={c.hash}
                type="button"
                className={styles.item}
                title={c.subject}
                onClick={() => void openAndRun(project, "vcs.showCommit", c.hash)}
              >
                <code className={styles.hash}>{c.shortHash.slice(0, 7)}</code>
                <span className={styles.itemTitle}>{c.subject}</span>
              </button>
            ))}
          </Section>
        )}
      </div>
    </>
  );
}

function Unread({ problem: { reason } }: { problem: FrontProblem }) {
  return (
    <p className={styles.quiet}>
      {reason === "newer" ? (
        <T>A newer OpenIDEA ran this factory last. Update OpenIDEA to see it.</T>
      ) : reason === "tooSlow" ? (
        <T>Reading it takes too long. Open the project to see it.</T>
      ) : reason === "notAllowed" ? (
        <T>OpenIDEA is not allowed to read it.</T>
      ) : (
        <T>It could not be read. Open the project to see it.</T>
      )}
    </p>
  );
}

type Named = ProjectEntry["m"]["project"];

type Outcome = "done" | "stale" | "untrusted" | "failed";

/** Sends one word to a factory whose project is not open. */
function useAct(project: Named, setFactory: (factory: FrontFactory) => void) {
  const [busy, setBusy] = useState(false);
  const act = async (what: ProjectFactoryAct): Promise<Outcome> => {
    setBusy(true);
    try {
      setFactory(await actOnProjectFactory(project.path, what));
      void refreshProjectFactories();
      return "done";
    } catch (e) {
      const kind = e instanceof IpcError ? e.kind : null;
      // Changed, settled elsewhere, or gone with its question.
      if (kind === "outOfSync" || kind === "invalidInput" || kind === "notFound") return "stale";
      return kind === "permissionDenied" ? "untrusted" : "failed";
    } finally {
      setBusy(false);
    }
  };
  return { busy, act };
}

function Asking({
  project,
  factory,
  trusted,
  setFactory,
  reread,
}: {
  project: Named;
  factory: FrontFactory;
  trusted: boolean | null;
  setFactory: (factory: FrontFactory) => void;
  reread: () => void;
}) {
  const { busy, act } = useAct(project, setFactory);
  const [said, setSaid] = useState<string | null>(null);
  const [wrong, setWrong] = useState<Outcome | null>(null);
  const { question } = factory;
  const answer = async (asked: FrontQuestion, option: string, label: string) => {
    setWrong(null);
    const outcome = await act({ type: "decide", decision: asked.id, revision: asked.revision, option });
    if (outcome === "done") return setSaid(label);
    setWrong(outcome);
    if (outcome === "stale") reread();
  };
  if (!question && !said && !wrong) return null;
  return (
    <div aria-live="polite" className={styles.asking}>
      {said && (
        <p className={styles.said}>
          <Icon name="check" size={16} />
          <span>{said}</span>
        </p>
      )}
      {question && <Question project={project} question={question} trusted={trusted} busy={busy} answer={answer} />}
      {wrong && (
        <p className={styles.wrong} role="alert">
          {wrong === "stale" ? (
            <T>The question changed before your answer arrived. Nothing was decided.</T>
          ) : wrong === "untrusted" ? (
            <T>You have not trusted this project yet. Open it and answer there.</T>
          ) : (
            <T>Your answer was not recorded. Open the project and answer it there.</T>
          )}
        </p>
      )}
    </div>
  );
}

function Question({
  project,
  question,
  trusted,
  busy,
  answer,
}: {
  project: Named;
  question: FrontQuestion;
  trusted: boolean | null;
  busy: boolean;
  answer: (question: FrontQuestion, option: string, label: string) => Promise<void>;
}) {
  const tx = useTx();
  const source = useFactorySource((s) => s.source);
  const { task } = question;
  const openTask = () =>
    void (task === null
      ? openAndRun(project, "factory.lead.open")
      : openAndRun(project, "factory.task.open", { task }));
  return (
    <section className={styles.question} aria-label={tx("Needs you")}>
      <div className={styles.from}>
        <T>Needs you</T> · {question.by}
      </div>
      <div className={styles.asked}>{question.question}</div>
      <div className={styles.answers}>
        {trusted === false ? (
          // Read only: the team takes no answer from a project the person has not trusted.
          <Button
            className={styles.answer}
            title="You have not trusted this project yet. Opening it asks for that."
            onClick={openTask}
          >
            Open to Answer
          </Button>
        ) : (
          source?.answers(question.options).map((option) => {
            const inWindow = question.inWindow.includes(option.id);
            return (
              <Button
                key={option.id}
                title={inWindow ? "Opens the project at this question" : (option.detail ?? undefined)}
                className={styles.answer}
                disabled={busy || trusted === null}
                onClick={() => (inWindow ? openTask() : void answer(question, option.id, option.label))}
              >
                <>{option.label}</>
              </Button>
            );
          })
        )}
        {busy && <Spinner size={14} />}
        <span className={styles.gap} />
        <button type="button" className={styles.link} onClick={openTask}>
          {task === null ? <T>Open the Lead</T> : <T>Show the Task</T>}
        </button>
      </div>
    </section>
  );
}

function Work({
  project,
  factory,
  trusted,
  setFactory,
}: {
  project: Named;
  factory: FrontFactory;
  trusted: boolean | null;
  setFactory: (factory: FrontFactory) => void;
}) {
  const tx = useTx();
  const source = useFactorySource((s) => s.source);
  const canOpen = useActions((s) => s.actions.has("factory.board.open"));
  const { busy, act } = useAct(project, setFactory);
  const [failed, setFailed] = useState(false);
  return (
    <Section title="Factory" extra={<FactoryStatus factory={factory} />}>
      {factory.work.map((w) => (
        <button
          key={w.id}
          type="button"
          className={styles.item}
          title={w.title}
          onClick={() => void openAndRun(project, "factory.task.open", { task: w.id })}
        >
          <span className={styles.taskName}>{w.name}</span>
          <span className={styles.itemTitle}>{w.title}</span>
          <span className={styles.state}>{source ? tx(source.stateWord(w.state)) : null}</span>
        </button>
      ))}
      <div className={styles.buttons}>
        {canOpen && <Button onClick={() => void openAndRun(project, "factory.board.open")}>Open Work</Button>}
        {factory.paused && trusted && (
          <Button
            icon="resume"
            title="The team goes on working, also while the project is closed"
            disabled={busy}
            onClick={() => void act({ type: "resume" }).then((outcome) => setFailed(outcome !== "done"))}
          >
            Resume
          </Button>
        )}
      </div>
      {failed && (
        <p className={styles.wrong} role="alert">
          <T>The factory could not go on from here. Open the project and resume it there.</T>
        </p>
      )}
    </Section>
  );
}
