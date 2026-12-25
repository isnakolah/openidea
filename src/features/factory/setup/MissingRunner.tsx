/** Checks nobody could run: what they need, where it is missing, and the ways to finish the proof. */
import { useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { CheckState, FactoryHost, TaskCheck, TaskDetail } from "@/platform/ipc";
import { Button, Dialog, EmptyState, Icon, Input, Spinner, T } from "@/ui";
import type { EditorInput } from "@/workbench/contributions";
import { worded } from "../shared/hostWords";
import { taskName, titleBeside } from "../shared/names";
import { CodeText, FactoryRow, Note, TaskRef } from "../shared/ui";
import { act, loadTask, useFactory } from "../store";
import { FIRST, PageFrame } from "./page/PageFrame";
import { Section } from "./parts";
import styles from "./setup.module.css";

const LOOK: Record<CheckState, { icon: string; word: string; tone?: string }> = {
  passed: { icon: "check", word: "Passed", tone: styles.ok },
  failed: { icon: "error", word: "Failed", tone: styles.error },
  running: { icon: "step-active", word: "Running", tone: styles.running },
  notRun: { icon: "step-pending", word: "Not run" },
  noRunner: { icon: "warning", word: "Not run: no runner", tone: styles.warn },
};

/** "2 and 6", as the task's list numbers its checks. */
export function numbersOf(checks: readonly TaskCheck[]): string {
  const at = checks.flatMap((c, i) => (c.state === "noRunner" ? [String(i + 1)] : []));
  if (at.length < 2) return at[0] ?? "";
  return tx`${at.slice(0, -1).join(", ")} and ${at.at(-1)}`;
}

export const runnerTask = (input: EditorInput): number | null => {
  const task = (input.data as { task?: unknown } | undefined)?.task;
  return typeof task === "number" ? task : null;
};

export function MissingRunner({ input }: { input: EditorInput }) {
  const id = runnerTask(input);
  const detail = useFactory((s) => (id === null ? undefined : s.details.get(id)));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (id !== null) loadTask(id).catch((e: unknown) => setError(worded(e instanceof Error ? e.message : String(e))));
  }, [id]);
  if (!detail)
    return (
      <PageFrame className={styles.tab} moment="reading">
        <EmptyState title={error ?? "Reading the checks…"}>{!error && <Spinner size={14} />}</EmptyState>
      </PageFrame>
    );
  return <Checks detail={detail} />;
}

/** Who can run what: each need on the factory's home, and on this computer beside it. */
export function needsOf(checks: readonly TaskCheck[]): { numbers: string; need: string | null; missing: boolean }[] {
  const groups = new Map<string, { need: string | null; missing: boolean; at: number[] }>();
  checks.forEach((c, i) => {
    const missing = c.state === "noRunner";
    const need = missing ? c.note : null;
    const key = missing ? `missing:${need}` : c.state === "notRun" ? "waiting" : "ran";
    // A check that has not run yet proves nothing about the runner.
    if (key === "waiting") return;
    const group = groups.get(key) ?? { need, missing, at: [] };
    group.at.push(i + 1);
    groups.set(key, group);
  });
  return [...groups.values()].map(({ at, ...g }) => ({ ...g, numbers: at.join(", ") }));
}

function Places({ detail, host }: { detail: TaskDetail; host: FactoryHost }) {
  const tx = useTx();
  const away = host.kind === "server";
  return (
    <Section title="Who can run what">
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{tx("Checks")}</th>
            <th>{away ? host.name : tx("This computer")}</th>
            {away && <th>{tx("This computer")}</th>}
          </tr>
        </thead>
        <tbody>
          {needsOf(detail.checks).map((n) => (
            <tr key={n.numbers}>
              <td>
                {n.numbers}
                {n.need && (
                  <span className={styles.stack}>
                    <span className={styles.tiny}>
                      <CodeText>{n.need}</CodeText>
                    </span>
                  </span>
                )}
              </td>
              <td className={n.missing ? styles.warn : styles.ok}>{n.missing ? tx("Missing") : tx("Ready")}</td>
              {away && (
                <td className={styles.muted}>
                  {n.missing ? tx("If it has the runner, while the IDE is open") : tx("Not needed")}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

/** A command the person who tried the check wrote down, as `code`. */
export const commandIn = (notes: readonly (string | null)[]): string =>
  notes.map((n) => /`([^`\n]+)`/.exec(n ?? "")?.[1]).find((c) => c !== undefined) ?? "";

/** Shows what will run before it runs; it runs in a terminal the person can watch and answer. */
function InstallDialog({
  checks,
  place,
  onClose,
}: {
  checks: readonly TaskCheck[];
  place: string;
  onClose: () => void;
}) {
  const tx = useTx();
  const notes = [...new Set(checks.map((c) => c.note).filter((n) => n !== null))];
  const [command, setCommand] = useState(() => commandIn(notes));
  const known = command !== "" && command === commandIn(notes);
  const run = async () => {
    await executeAction("terminal.runLines", { lines: [command.trim()], name: tx("Install the runner") });
    onClose();
  };
  return (
    <Dialog
      open
      title={tx`Install the runner on ${place}`}
      width={560}
      onClose={onClose}
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: tx`Run It on ${place}`, role: "default", disabled: !command.trim(), onClick: () => void run() },
      ]}
    >
      <div className={styles.dialog}>
        <div className={styles.field}>
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <label htmlFor="factory-runner-command">
            <T>This command runs in a terminal, once</T>
          </label>
          <Input
            id="factory-runner-command"
            mono
            data-autofocus
            value={command}
            onChange={(e) => setCommand(e.target.value)}
          />
          <span className={styles.muted}>
            {known ? (
              <T>This was named by who tried it. Read it before you run it.</T>
            ) : (
              <T>No command is known, so nothing is filled in. Type the one that installs what is missing.</T>
            )}
          </span>
        </div>
      </div>
    </Dialog>
  );
}

function Checks({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const host = useFactory((s) => s.factory?.host);
  const [asked, setAsked] = useState(false);
  const [installing, setInstalling] = useState(false);
  const { card, checks } = detail;
  const open = checks.filter((c) => c.state === "noRunner");
  const passed = checks.filter((c) => c.state === "passed").length;
  const numbers = numbersOf(checks);
  const place = host?.kind === "server" ? host.name : tx("this computer");
  const ask = async (text: string) => {
    const sent = await act({ type: "post", task: card.id, text, replyTo: null, proof: [], pin: null });
    if (sent) setAsked(true);
  };
  return (
    <PageFrame className={styles.tab} moment="checks">
      <FactoryRow left={<TaskRef id={card.id} title={titleBeside(card)} />} />
      {open.length > 0 ? (
        <Note tone="warning">
          {open.length === 1
            ? tx`Check ${numbers} has not run. ${place} lacks what it needs.`
            : tx`Checks ${numbers} have not run. ${place} lacks what they need.`}
        </Note>
      ) : (
        <Note tone="success">
          <T>Every check has a place to run.</T>
        </Note>
      )}
      <div className={styles.read}>
        <div>
          <Section title={card.candidate ? tx`Checks on candidate ${card.candidate}` : "Checks"}>
            <ul className={styles.rows}>
              {checks.map((c) => (
                <li key={c.id}>
                  <Icon name={LOOK[c.state].icon} size={14} className={LOOK[c.state].tone} />
                  <span className={styles.stack}>
                    <span>
                      <CodeText>{c.text}</CodeText>
                    </span>
                    {c.state === "noRunner" && c.note && (
                      <span className={styles.tiny}>
                        <CodeText>{c.note}</CodeText>
                      </span>
                    )}
                  </span>
                  <span className={styles.muted}>{tx(LOOK[c.state].word)}</span>
                </li>
              ))}
            </ul>
            {open.length > 0 && (
              <p className={styles.muted}>
                <span className={styles.warn}>{tx`Proof pending: ${passed} of ${checks.length}.`}</span>{" "}
                {tx`A check that did not run is never counted as passed. ${taskName(card.id)} stays in Testing.`}
              </p>
            )}
          </Section>
          {host && <Places detail={detail} host={host} />}
        </div>
        {open.length > 0 && (
          <div className={styles.side}>
            <Section title="Ways to finish the proof">
              {host?.kind === "server" && (
                <>
                  <p className={styles.muted}>
                    {tx`Run them here: they are tried on this computer, and you keep the IDE open until they end. ${place} records the result.`}
                  </p>
                  <div className={styles.answers}>
                    <Button
                      size="small"
                      variant="primary"
                      {...FIRST}
                      disabled={asked}
                      onClick={() => void ask(tx`Please run checks ${numbers} on my computer. I keep the IDE open.`)}
                    >
                      {open.length === 1 ? "Run It on This Computer" : tx`Run These ${open.length} on This Computer`}
                    </Button>
                  </div>
                </>
              )}
              <p className={styles.muted}>
                {tx`Install what is missing on ${place}, once. Later checks then run with the IDE closed.`}
              </p>
              <div className={styles.answers}>
                <Button size="small" {...FIRST} onClick={() => setInstalling(true)}>
                  {tx`Install the Runner on ${place}…`}
                </Button>
                <Button
                  size="small"
                  disabled={asked}
                  onClick={() => void ask(tx`The missing runner is installed. Please run checks ${numbers} again.`)}
                >
                  It Is Installed, Run Again
                </Button>
              </div>
              {asked && (
                <span className={styles.muted} role="status">
                  <T>Asked in the task's conversation. The answer appears there.</T>
                </span>
              )}
            </Section>
          </div>
        )}
      </div>
      {installing && <InstallDialog checks={open} place={place} onClose={() => setInstalling(false)} />}
    </PageFrame>
  );
}
