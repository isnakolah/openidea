/** Above the diff of a file Sort and Commit leaves out: why it stays out, and what the person can do about it. */
import { t, tx, useTx } from "@/platform/i18n";
import type { LeftFile } from "@/platform/ipc";
import { Button, MotionGroup } from "@/ui";
import { deleteFiles, showRollbackDialog } from "./changeOps";
import { rollbackCandidates } from "./changeTargets";
import type { DiffData } from "./diffInput";
import { LeftOutIcon, whyText } from "./SortCommit";
import styles from "./SortCommit.module.css";
import { afterDiscard, counterIn, holdsSecret, includeShown, leftOutIn, useSorting } from "./sortCommitStore";

const TITLE: Record<LeftFile["reason"], string> = {
  // There is no task and no team here, so nothing is "not part of this task".
  made: "Left out",
  notPartOfTask: "Left out",
  onlySpaces: "Left out",
  generated: "Generated",
  tooLarge: "Too large",
  eitherWay: "Yours to decide",
  yours: "Yours",
  secret: "A secret",
};

const byPerson = (left: LeftFile) => left.decision === "leftOut";

/** Where the secret is and what kind it is. Never the secret, not even its first letters. */
function secretText({ secrets }: LeftFile): string {
  const inside = secrets.filter((s) => s.kind !== "fileName");
  const lines = [...new Set(inside.map((s) => s.line + 1))].sort((a, b) => a - b);
  const [line] = lines;
  if (!line) return tx("Files with this name often hold secrets. It was never in a commit.");
  if (lines.length > 1) return tx`Lines ${lines.join(", ")} hold secrets. They were never in a commit.`;
  if (inside.some((s) => s.kind === "privateKey" || s.kind === "token"))
    return tx`Line ${line} holds a key. It was never in a commit.`;
  if (inside.some((s) => s.kind === "password")) return tx`Line ${line} holds a password. It was never in a commit.`;
  return tx`Line ${line} looks like it holds a secret. It was never in a commit.`;
}

function sentenceFor(left: LeftFile): string {
  if (holdsSecret(left)) return secretText(left);
  if (byPerson(left)) return tx("It stays in the folder.");
  const text = whyText(left.why);
  return !text || /[.!?。！？]$/.test(text) ? text : t("vcs.sort.sentence", { text });
}

/** Rollback, or Delete for a file Git does not know. Both ask first. */
function discard(path: string) {
  const files = rollbackCandidates([path]);
  if (files.length) showRollbackDialog(files, () => void afterDiscard(path));
  else void deleteFiles([path]).then(() => afterDiscard(path));
}

/** What the counter of the diff says while a plan is open; else it counts as always. */
export function usePlanCounter(data: DiffData | null): string | undefined {
  useTx();
  return useSorting((s) => (data ? counterIn(data, s) : undefined));
}

export function LeftOutLine({ data }: { data: DiffData }) {
  const left = useSorting((s) => leftOutIn(data, s));
  return left && <Line left={left} at={data.path} />;
}

function Line({ left, at }: { left: LeftFile; at: string }) {
  const tx = useTx();
  const off = useSorting((s) => s.creating || s.stale);
  const secret = holdsSecret(left);
  const { path } = left.file;
  const title = tx(secret || !byPerson(left) ? TITLE[secret ? "secret" : left.reason] : "You left it out");
  return (
    <div className={styles.lineBox}>
      <div role="group" aria-label={title} className={styles.line}>
        <MotionGroup className={styles.said} when={path} page={path}>
          <LeftOutIcon left={left} />
          <p>
            <strong>{title}</strong> {sentenceFor(left)}
          </p>
        </MotionGroup>
        <div className={styles.acts}>
          <Button size="small" disabled={off} onClick={() => includeShown(path, secret)}>
            {secret ? "Not a Secret" : "Include"}
          </Button>
          {(secret || left.reason !== "yours") && (
            <Button size="small" disabled={off} onClick={() => discard(at)}>
              Discard
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
