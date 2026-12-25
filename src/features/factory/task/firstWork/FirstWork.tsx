/** The first work in a repository, asked once on the page of the task that waits for it. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useT, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, IconButton, Input, tooltipAttrs } from "@/ui";
import { isFixed } from "../../board/model";
import { worded } from "../../shared/hostWords";
import { repositoriesOf } from "../../shared/repository";
import { dropDraft, setDraft, useFactory } from "../../store";
import { code } from "../historyLines";
import { Marked } from "../HistoryWords";
import { RepositoryStrip } from "../Trouble";
import { takeFolder } from "./choose";
import { approveWork, refuseWork, useLanding } from "./client";
import {
  commandNote,
  copyOf,
  noLanding,
  reviewWords,
  teamWords,
  termsWith,
  withinWords,
  type CommandField,
  type FirstWorkAsk,
  type Note,
} from "./model";
import { takeAskedFor, useAskedFor } from "./open";
import styles from "./FirstWork.module.css";

/** Unsent words are kept by project, and so are these. */
const place = (repository: string, field: CommandField) => `firstWork:${repository}:${field}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function How({ id, note }: { id: string; note: Note }) {
  return (
    <span id={id} className={styles.note} data-mark={note.mark} {...tooltipAttrs(note.tip, undefined, true)}>
      {note.mark !== "none" && <Icon name={note.mark === "ok" ? "check" : "problems"} size={12} />}
      <span>{note.text}</span>
    </span>
  );
}

export function FirstWork({ ask, factory }: { ask: FirstWorkAsk; factory: FactorySnapshot }) {
  const t = useT();
  const tx = useTx();
  const { repository, task, waiting } = ask;
  const { id, name, terms, tried, trouble } = repository;
  const ids = useId();
  const drafts = useFactory((s) => s.drafts);
  const [landing, lookAgain] = useLanding(factory.projectId, repository);
  /** Kept on the page while it looks again, for the keyboard is on it. */
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState<"approve" | "refuse" | "folder" | null>(null);
  const section = useRef<HTMLElement>(null);
  const fixed = isFixed(factory);

  const wanted = useAskedFor((s) => s?.task === task);
  useEffect(() => {
    if (!wanted) return;
    // After the page itself, which takes the keyboard as it opens.
    const frame = requestAnimationFrame(() => {
      if (!takeAskedFor(task)) return;
      section.current?.scrollIntoView({ block: "nearest" });
      // The question, not an answer: a key still held must not approve.
      section.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted, task]);

  useEffect(() => {
    if (!again || landing.state === "looking") return;
    // oxlint-disable-next-line react/set-state-in-effect -- the look has ended, and the focus follows what the page shows then
    setAgain(false);
    // The button that looked again is gone with its answer.
    if (landing.state !== "failed" && document.activeElement === document.body)
      section.current?.focus({ preventScroll: true });
  }, [again, landing.state]);

  const written = (field: CommandField) => drafts[place(id, field)] ?? terms[field] ?? "";
  const during = async (what: NonNullable<typeof busy>, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(what);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  };
  const forget = () => (["build", "tests"] as const).forEach((field) => dropDraft(place(id, field)));
  const approve = () =>
    during("approve", async () => {
      if (await approveWork(repository, termsWith(terms, written("build"), written("tests")))) forget();
    });
  const refuse = () => during("refuse", () => refuseWork(ask));

  const command = (field: CommandField, label: string) => {
    const note = commandNote(field, written(field), tried);
    const how = `${ids}:${field}`;
    return (
      <>
        <Input
          mono
          className={styles.input}
          aria-label={label}
          aria-describedby={how}
          value={written(field)}
          readOnly={fixed || busy !== null}
          onChange={(e) => setDraft(place(id, field), e.target.value)}
        />
        <How id={how} note={note} />
      </>
    );
  };

  const home = repositoriesOf(factory).find((r) => r.home);
  const copy = copyOf(repository, home?.root);
  const reviews = reviewWords(repository.reviewers);
  const title = tx`First work in ${name}`;
  const off = fixed || busy !== null;
  const nowhere = landing.state === "closed" ? landing.why : noLanding(repository);
  // A look that failed says nothing against it, and the host does not refuse then.
  const blocked = nowhere !== null || landing.state === "looking";
  const failed = !nowhere && (landing.state === "failed" || (again && landing.state === "looking"));
  const beside = () => {
    if (nowhere) return worded(nowhere);
    if (landing.state === "looking") return tx("Checking whether finished work can land there…");
    if (landing.state === "failed") return tx("It could not be checked whether finished work can land there.");
    return waiting.length > 1
      ? tx`${waiting.length} tasks wait for this.`
      : tx("Nobody there sees anything before the pull request.");
  };
  return (
    <>
      {/* The host keeps a missing way to land here too; it is said beside Approve. */}
      {trouble && !nowhere && (
        <RepositoryStrip name={name} why={worded(trouble)} off={off || blocked} onAgain={approve} />
      )}
      <section ref={section} className={styles.ask} aria-labelledby={`${ids}:title`} data-first-work={id} tabIndex={-1}>
        <header>
          <Icon name="bell" size={14} />
          <h2 id={`${ids}:title`}>{title}</h2>
          <span>{tx("Asked once. After this, work there starts by itself.")}</span>
        </header>
        <dl>
          <Field label={t("factory.firstWork.copy")}>
            <code className={styles.path} {...tooltipAttrs(copy.path, undefined, true)}>
              {copy.path}
            </code>
            {!repository.root && (
              <IconButton
                icon="folder"
                iconSize={14}
                size="small"
                title={tx`Use a Folder of ${name} You Have…`}
                disabled={fixed}
                aria-disabled={busy !== null || undefined}
                onClick={() => void during("folder", () => takeFolder(repository))}
              />
            )}
            <span className={styles.quiet}>{copy.note}</span>
          </Field>
          <Field label={tx("Build")}>{command("build", tx("Build command"))}</Field>
          <Field label={tx("Tests")}>{command("tests", tx("Test command"))}</Field>
          <Field label={tx("Team")}>
            <span>{teamWords(terms)}</span>
            <span className={styles.quiet}>{withinWords(factory.limits.builders)}</span>
          </Field>
          <Field label={tx("Lands")}>
            {nowhere ? (
              <span className={styles.note} data-mark="wrong">
                <Icon name="problems" size={12} />
                <span>{tx("Nowhere yet")}</span>
              </span>
            ) : (
              <>
                <span className={styles.lands}>
                  <Marked
                    text={
                      terms.landing.type === "merge"
                        ? tx`Merged into ${code(terms.branch)}`
                        : tx`Pull request to ${code(terms.branch)}`
                    }
                  />
                </span>
                {reviews && <span className={styles.quiet}>{reviews}</span>}
              </>
            )}
          </Field>
        </dl>
        <footer>
          <Button
            variant="primary"
            disabled={off || blocked}
            aria-describedby={blocked || failed ? `${ids}:beside` : undefined}
            aria-busy={busy === "approve" || undefined}
            onClick={() => void approve()}
          >
            {tx("Approve")}
          </Button>
          <Button disabled={off} onClick={() => void refuse()}>
            {tx`Not in ${name}`}
          </Button>
          <span id={`${ids}:beside`} className={styles.beside} role="status">
            {beside()}
          </span>
          {failed && (
            <IconButton
              icon="refresh"
              iconSize={14}
              size="small"
              title="Check Again"
              disabled={fixed}
              aria-disabled={landing.state === "looking" || undefined}
              onClick={() => {
                if (landing.state !== "failed") return;
                setAgain(true);
                lookAgain();
              }}
            />
          )}
        </footer>
      </section>
    </>
  );
}
