/** What the factory made of the history: every card with its evidence, and corrections with both sides. */
import { useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { Correction, CorrectionKind, FoundTask, Setup, TaskPriority, TaskSize } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, Input, Select, T } from "@/ui";
import { worded } from "../shared/hostWords";
import { SizeTag, Tag } from "../shared/ui";
import { Facts, Foot, Head, LinkButton, Section } from "./parts";
import { foundWord } from "./Reading";
import { delivered, editSetup, isOpen, openCorrections, planned, useSetup } from "./store";
import styles from "./setup.module.css";

const APPLY: Record<CorrectionKind, string> = {
  merge: "Merge",
  split: "Split in Two",
  who: "Correct Who",
  attach: "Attach",
  drop: "Leave Out",
};

const show = (id: string) => useSetup.setState({ shown: id });

const answer = (correction: Correction, apply: boolean | null) =>
  editSetup({ type: "correct", correction: correction.id, apply });

const leaveToLead = (correction: Correction) => editSetup({ type: "unsure", correction: correction.id });

const settledWord = (c: Correction) =>
  c.unsure ? tx("Left to the Lead") : c.answer ? tx("Applied") : tx("Kept as it is");

const names = (setup: Setup, c: Correction) =>
  c.tasks.map((id) => setup.found.find((t) => t.id === id)?.title ?? id).join(", ");

/** "For: it changes the menu folder" → a labelled row; other evidence keeps its text. */
export function evidenceRows(evidence: readonly string[]): [string | null, string][] {
  return evidence.map((line) => {
    const m = /^(\p{Lu}[\p{L} ]{1,19}): (.+)$/u.exec(line);
    return m ? [m[1]!, m[2]!] : [null, line];
  });
}

export function Findings({ setup }: { setup: Setup }) {
  const tx = useTx();
  const { shown, busy } = useSetup();
  const needed = openCorrections(setup).filter((c) => c.required);
  const suggested = openCorrections(setup).filter((c) => !c.required);
  const settled = setup.corrections.filter((c) => !isOpen(c));
  const out = setup.found.filter((t) => !t.accepted);
  const first = needed[0]?.id ?? suggested[0]?.id ?? setup.found[0]?.id ?? null;
  const current = [...setup.corrections, ...setup.found].some((x) => x.id === shown) ? shown : first;
  const read = setup.sources.filter((s) => s.state === "done").map((s) => (s.detail || s.title).replace(/\.$/, ""));

  const correction = (c: Correction, end: ReactNode) => (
    <div key={c.id} className={styles.fix} data-shown={current === c.id || undefined}>
      <button type="button" className={styles.fixText} aria-current={current === c.id} onClick={() => show(c.id)}>
        <b>{names(setup, c)}</b>
        <span>{worded(c.question)}</span>
      </button>
      {end}
    </div>
  );

  return (
    <>
      <Head
        title={tx("What the factory worked out from your history")}
        text={
          read.length
            ? tx`${setup.found.length} cards, from: ${read.join("; ")}. Everything is accepted unless you change it.`
            : tx`${setup.found.length} cards. Everything is accepted unless you change it.`
        }
      />
      <div className={styles.found}>
        <section className={styles.list} aria-label={tx("Proposed cards")}>
          {needed.length > 0 && <Group title="Needs your answer" note={String(needed.length)} />}
          {needed.map((c) =>
            correction(
              c,
              <span className={clsx(styles.status, styles.statusTiny, styles.warn)}>
                <Icon name="info" size={12} />
                <T>Uncertain match</T>
              </span>,
            ),
          )}
          {suggested.length > 0 && (
            <Group
              title="Suggested corrections"
              note={tx`${suggested.length} · without an answer they stay as they are`}
            />
          )}
          {suggested.map((c) =>
            correction(
              c,
              <Button size="small" disabled={busy} onClick={() => void answer(c, true)}>
                {APPLY[c.kind]}
              </Button>,
            ),
          )}
          {settled.length > 0 && <Group title="Settled by you" note={String(settled.length)} />}
          {settled.map((c) =>
            correction(
              c,
              <>
                <span className={styles.tiny}>{settledWord(c)}</span>
                <Button size="small" variant="ghost" disabled={busy} onClick={() => void answer(c, null)}>
                  Undo
                </Button>
              </>,
            ),
          )}
          <Cards title="Still to do" tasks={planned(setup)} current={current} />
          <Cards title="Already delivered" tasks={delivered(setup)} current={current} />
          {out.length > 0 && <Cards title="Left out" tasks={out} current={current} />}
          {setup.found.length === 0 && (
            <p className={styles.muted} style={{ padding: "10px 12px" }}>
              <T>No earlier work was found. The plan starts from your goal.</T>
            </p>
          )}
        </section>
        <Evidence setup={setup} id={current} />
      </div>
      <Foot
        buttons={
          <>
            <Button onClick={() => void executeAction("factory.setup.later")}>Save and Decide Later</Button>
            <Button variant="primary" onClick={() => useSetup.setState({ step: "review" })}>
              Continue to the Review
            </Button>
          </>
        }
      >
        <span className={styles.strong}>
          <T>Verified</T>
        </span>{" "}
        <T>means a recorded check passed.</T>{" "}
        <span className={styles.strong}>
          <T>Delivered, not verified</T>
        </span>{" "}
        <T>means the change was merged, but no check was found.</T>
      </Foot>
    </>
  );
}

function Group({ title, note }: { title: string; note: string }) {
  return (
    <h2 className={styles.group}>
      <T>{title}</T>
      <span>{note}</span>
    </h2>
  );
}

const FEW = 4;

function Cards({ title, tasks, current }: { title: string; tasks: FoundTask[]; current: string | null }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  if (tasks.length === 0) return null;
  // One row is never hidden behind a "1 more".
  const visible = all || tasks.length <= FEW + 1 ? tasks : tasks.slice(0, FEW);
  return (
    <>
      <Group title={title} note={title === "Left out" ? String(tasks.length) : tx`${tasks.length} · accepted`} />
      {visible.map((t) => (
        <button
          key={t.id}
          type="button"
          className={clsx(styles.item, !t.accepted && styles.leftOut)}
          data-shown={current === t.id || undefined}
          aria-current={current === t.id}
          onClick={() => show(t.id)}
        >
          <span className={styles.clip}>{t.title}</span>
          <span className={styles.clip}>{t.origin}</span>
          {(t.state === "delivered" || t.state === "verified") && <Proven task={t} />}
        </button>
      ))}
      {visible.length < tasks.length && (
        <LinkButton onClick={() => setAll(true)}>{tx`${tasks.length - visible.length} more`}</LinkButton>
      )}
    </>
  );
}

function Proven({ task }: { task: FoundTask }) {
  const verified = task.state === "verified";
  return (
    <span className={clsx(styles.status, styles.statusTiny, verified && styles.ok)}>
      <Icon name={verified ? "check" : "commit"} size={12} />
      <T>{verified ? "Verified" : "Delivered, not verified"}</T>
    </span>
  );
}

function Evidence({ setup, id }: { setup: Setup; id: string | null }) {
  const tx = useTx();
  const correction = setup.corrections.find((c) => c.id === id);
  const about = setup.found.filter((t) => (correction ? correction.tasks.includes(t.id) : t.id === id));
  const onKeyDown = (e: KeyboardEvent) => {
    if (!correction || !isOpen(correction) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement) return;
    const at = ["1", "2", "3"].indexOf(e.key);
    if (at < 0) return;
    e.preventDefault();
    void (at === 2 ? leaveToLead(correction) : answer(correction, at === 0));
  };
  return (
    <section
      className={styles.evidence}
      aria-label={about[0] ? tx`${about[0].title}: evidence` : tx("Evidence")}
      onKeyDown={onKeyDown}
    >
      {about.map((t, i) => (
        <FoundCard key={t.id} task={t} setup={setup} about={correction?.id ?? null}>
          {i === 0 && correction && <Ask setup={setup} correction={correction} />}
        </FoundCard>
      ))}
    </section>
  );
}

function Ask({ setup, correction: c }: { setup: Setup; correction: Correction }) {
  const tx = useTx();
  const busy = useSetup((s) => s.busy);
  const rows = evidenceRows(c.evidence);
  return (
    <section className={clsx(styles.ask, !c.required && styles.suggest)}>
      {c.required && isOpen(c) && (
        <span className={styles.asking}>
          <T>Needs your answer</T>
        </span>
      )}
      <h3>{worded(c.question)}</h3>
      {rows.every(([label]) => label !== null) ? (
        <Facts rows={rows.map(([label, text]) => [label!, text])} />
      ) : (
        <ul>
          {rows.map(([label, text]) => (
            <li key={text}>{label ? `${label}: ${text}` : worded(text)}</li>
          ))}
        </ul>
      )}
      {isOpen(c) ? (
        <div className={styles.answers}>
          <Button size="small" variant="primary" disabled={busy} onClick={() => void answer(c, true)}>
            {c.required ? "Yes" : APPLY[c.kind]}
            <kbd className={styles.key}>1</kbd>
          </Button>
          <Button size="small" disabled={busy} onClick={() => void answer(c, false)}>
            {c.required ? "No" : "Keep as It Is"}
            <kbd className={styles.key}>2</kbd>
          </Button>
          <Button size="small" disabled={busy} onClick={() => void leaveToLead(c)}>
            Not Sure
            <kbd className={styles.key}>3</kbd>
          </Button>
          <span className={styles.tiny}>
            <T>Not sure leaves it to the Lead, to find out after the start.</T>
          </span>
        </div>
      ) : (
        <div className={styles.answers}>
          <span className={styles.muted}>
            {c.unsure
              ? tx("The Lead finds out after the start.")
              : c.answer
                ? tx`Applied to ${names(setup, c)}.`
                : tx("Kept as it is.")}
          </span>
          <Button size="small" variant="ghost" disabled={busy} onClick={() => void answer(c, null)}>
            Undo
          </Button>
        </div>
      )}
    </section>
  );
}

const SIZES: { value: TaskSize; label: string }[] = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];
const PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];

const PROVIDER_ICONS: Record<string, string> = {
  github: "folder-github",
  session: "toolwindow-agents",
  worktree: "branch",
  commits: "commit",
};

type OwnKind = "merge" | "split" | "who" | "attach";

const OWN: { kind: OwnKind; label: string }[] = [
  { kind: "merge", label: "Merge With…" },
  { kind: "split", label: "Split…" },
  { kind: "who", label: "Change Who…" },
  { kind: "attach", label: "Attach…" },
];

interface OwnCorrectionProps {
  kind: OwnKind;
  task: FoundTask;
  setup: Setup;
  onClose: () => void;
}

/** A correction nobody suggested. It is listed under "Settled by you", where it can be undone. */
function OwnCorrection({ kind, task, setup, onClose }: OwnCorrectionProps) {
  const tx = useTx();
  const busy = useSetup((s) => s.busy);
  const others = setup.found.filter((t) => t.id !== task.id && t.accepted);
  const [other, setOther] = useState(others[0]?.id ?? "");
  const [note, setNote] = useState("");
  const pieces = note.split("\n").filter((l) => l.trim()).length;
  const ready = kind === "merge" ? other !== "" : kind === "split" ? pieces > 0 : note.trim() !== "";
  const save = async () => {
    const tasks = kind === "merge" ? [task.id, other] : [task.id];
    if (await editSetup({ type: "propose", kind, tasks, note: kind === "merge" ? "" : note.trim() })) onClose();
  };
  return (
    <form
      className={styles.own}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void save();
      }}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      {kind === "merge" ? (
        others.length > 0 ? (
          <Select
            aria-label={tx("Merge with")}
            value={other}
            options={others.map((t) => ({ value: t.id, label: t.title }))}
            onChange={setOther}
          />
        ) : (
          <T>There is no other card.</T>
        )
      ) : kind === "split" ? (
        <textarea
          className={styles.idea}
          style={{ minHeight: 60 }}
          autoFocus
          rows={3}
          aria-label={tx("New cards, one on each line")}
          placeholder={tx("Name each new card on its own line")}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      ) : (
        <Input
          autoFocus
          aria-label={kind === "who" ? "Who did it" : "Commit or ticket"}
          placeholder={kind === "who" ? task.who : tx("A commit or a ticket that was read, such as 7c2e1d0 or #12")}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      <div className={styles.answers}>
        <Button size="small" type="submit" disabled={busy || !ready}>
          {kind === "merge" ? "Merge" : kind === "split" ? "Split" : kind === "attach" ? "Attach" : "Save"}
        </Button>
        <Button size="small" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface FoundCardProps {
  task: FoundTask;
  setup: Setup;
  /** The correction already on show. */
  about: string | null;
  children: ReactNode;
}

function FoundCard({ task, setup, about, children }: FoundCardProps) {
  const tx = useTx();
  const busy = useSetup((s) => s.busy);
  const [title, setTitle] = useState<string | null>(null);
  const [own, setOwn] = useState<OwnKind | null>(null);
  const edit = (change: Partial<Pick<FoundTask, "title" | "size" | "priority">>) =>
    editSetup({
      type: "editTask",
      task: task.id,
      title: task.title,
      size: task.size,
      priority: task.priority,
      ...change,
    });
  const rename = async () => {
    const next = title?.trim();
    if (!next || next === task.title || (await edit({ title: next }))) setTitle(null);
  };
  const missing = [
    task.partial && tx("No transcript was found. Only dates and commits are known."),
    task.checks.length === 0 && tx("No check was ever recorded."),
  ].filter((x) => x !== false);
  const others = openCorrections(setup).filter((c) => c.id !== about && c.tasks.includes(task.id));
  return (
    <>
      <div className={styles.title}>
        <h2>{task.title}</h2>
        <Tag tone="quiet">
          {!task.accepted
            ? tx("Left out")
            : task.state === "toDo" || task.state === "started"
              ? tx("Still to do")
              : tx("Already delivered")}
        </Tag>
        <SizeTag size={task.size} />
        <span className={styles.muted}>{foundWord(task)}</span>
      </div>
      {children}
      <Section title="Where this card came from">
        <ul className={styles.rows}>
          {task.sources.map((s) => (
            <li key={`${s.provider}:${s.label}`}>
              <Icon name={PROVIDER_ICONS[s.provider] ?? "document"} size={14} />
              <span className={styles.stack}>
                <span>{s.label}</span>
                {s.state && <span className={styles.tiny}>{s.state}</span>}
              </span>
              {s.url && <LinkButton onClick={() => void openExternalUrl(s.url!)}>{tx("Open")}</LinkButton>}
            </li>
          ))}
          {task.commits.length > 0 && (
            <li>
              <Icon name="commit" size={14} />
              <span className={styles.stack}>
                <span>{task.commits.length === 1 ? tx("1 commit") : tx`${task.commits.length} commits`}</span>
                <span className={`${styles.tiny} ${styles.mono}`}>
                  {task.commits
                    .slice(0, 4)
                    .map((c) => c.slice(0, 7))
                    .join(", ")}
                </span>
              </span>
              <LinkButton onClick={() => void executeAction("vcs.showCommit", task.commits[0])}>
                {tx("Show Commits")}
              </LinkButton>
            </li>
          )}
          {task.checks.map((c) => (
            <li key={c}>
              <Icon name="check" size={14} className={styles.ok} />
              <span className={styles.grow}>{c}</span>
            </li>
          ))}
          {task.sources.length + task.commits.length === 0 && task.origin && (
            <li>
              <Icon name="document" size={14} />
              <span className={styles.grow}>{task.origin}</span>
            </li>
          )}
          {task.who && (
            <li className={styles.dim}>
              <Icon name="api-person" size={14} />
              <span className={styles.grow}>{tx`Written by ${task.who}`}</span>
            </li>
          )}
        </ul>
      </Section>
      {missing.length > 0 && (
        <Section title="What is missing">
          <p className={styles.muted}>{missing.join(" ")}</p>
        </Section>
      )}
      <Section title="Correct this card">
        {own ? (
          <OwnCorrection key={own} kind={own} task={task} setup={setup} onClose={() => setOwn(null)} />
        ) : title === null ? (
          <div className={styles.answers}>
            <Button size="small" disabled={busy} onClick={() => setTitle(task.title)}>
              Rename…
            </Button>
            <Select
              variant="chip"
              aria-label={tx("Size")}
              value={task.size}
              options={SIZES}
              disabled={busy}
              onChange={(size) => void edit({ size })}
            />
            <Select
              variant="chip"
              aria-label={tx("Priority")}
              value={task.priority}
              options={PRIORITIES}
              disabled={busy}
              onChange={(priority) => void edit({ priority })}
            />
            {OWN.map(({ kind, label }) => (
              <Button key={kind} size="small" disabled={busy} onClick={() => setOwn(kind)}>
                {label}
              </Button>
            ))}
            {others.map((c) => (
              <Button key={c.id} size="small" onClick={() => show(c.id)}>
                {`${tx(APPLY[c.kind])}…`}
              </Button>
            ))}
            <Button
              size="small"
              variant="ghost"
              disabled={busy}
              onClick={() => void editSetup({ type: "accept", task: task.id, accepted: !task.accepted })}
            >
              {task.accepted ? "Leave Out" : "Take In"}
            </Button>
          </div>
        ) : (
          <form
            className={styles.answers}
            onSubmit={(e) => {
              e.preventDefault();
              void rename();
            }}
          >
            <Input
              autoFocus
              aria-label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setTitle(null)}
            />
            <Button size="small" type="submit" disabled={busy || !title.trim()}>
              Save
            </Button>
          </form>
        )}
      </Section>
    </>
  );
}
