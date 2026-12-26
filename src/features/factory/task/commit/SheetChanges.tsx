/** What a hand-over changed, as the Committer sorted it: the files in groups beside the diff of the one that is shown. */
import { Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import {
  isTauri,
  type Candidate,
  type CommitSheet,
  type Decision,
  type SheetCommit,
  type SheetFile,
  type TaskDetail,
} from "@/platform/ipc";
import { basename, useProject } from "@/platform/project";
import { hasInvokeRoute } from "@/platform/tauriCore";
import { usePaneShown } from "@/ui/paneShown";
import { useDiffViewer, type DiffData, type DiffSide } from "@/workbench/contributions";
import { isFixed } from "../../board/model";
import { factoryClient } from "../../client";
import { useSaySeen } from "../../place/seen";
import { inOrder } from "../../shared/decide";
import { LinkedText } from "../../shared/ui";
import { inOneVoice } from "../../shared/voice";
import { withNames } from "../../shared/names";
import { useFactory } from "../../store";
import { CHANGES_CONTEXT, type ChangesContext } from "../changesDiff";
import { fileNamed } from "../changesThreads";
import { useChangesView, type ChangesPlace } from "../changesView";
import { parsePatch, type PatchFile } from "../patch";
import { PatchView } from "../PatchView";
import { currentCandidate } from "../places";
import { useRead, type Loaded } from "../proof";
import { diffOf, ItemsDiff, Reading, useNarrow, type Side } from "./FilesDiff";
import * as moves from "./moves";
import { ReasonBar, type BarAct } from "./ReasonBar";
import { longWhy, reasonOf, titleOf, tooLargeText } from "./reasons";
import {
  askedFile,
  counterOf,
  fileOf,
  leavingOf,
  mayDiscard,
  nextOf,
  rowsOf,
  withoutLeaving,
  type SheetRow,
} from "./sheet";
import { SheetList } from "./SheetList";
import { useShownFile } from "./shownFile";
import { mayReadBefore, textsOf, type Texts } from "./texts";
import { useTops } from "./tops";
import { useWalk } from "./walk";
import styles from "./sheet.module.css";

/** The diff viewer compares these as pictures; an SVG file is text. */
const isPicture = (path: string) => /\.(?:png|jpe?g|webp)$/i.test(path);

interface Uncommitted {
  file: PatchFile;
  texts: Texts;
}

/**
 * The last data stays while newer is read, so that the diff on screen is not taken away. `isOld`: newer is on
 * its way.
 */
function useKept<T>(key: string | null, read: () => Promise<T>): { read: Loaded<T>; isOld: boolean } {
  const now = useRead(key, read);
  const [kept, setKept] = useState<Loaded<T> | null>(null);
  if (now.state === "ready" && now !== kept) setKept(now);
  const isOld = now.state === "loading" && kept !== null;
  return { read: isOld ? kept : now, isOld };
}

/** The same object as long as `key` is the same. */
function useSame<T>(value: T, key: string): T {
  const [kept, setKept] = useState({ key, value });
  if (kept.key === key) return kept.value;
  setKept({ key, value });
  return value;
}

/**
 * The files that are in no commit, as the host shows them: with every secret masked. The file before the
 * change fills what the patch leaves out, except where a secret was found.
 */
async function readUncommitted(
  task: number,
  root: string | null,
  before: readonly string[],
  secret: ReadonlySet<string>,
): Promise<ReadonlyMap<string, Uncommitted>> {
  const readSide = useDiffViewer.getState().viewer?.readSide;
  const files = parsePatch(await factoryClient().sheetDiff(task, null));
  const read = async (file: PatchFile): Promise<[string, Uncommitted]> => {
    const plain = textsOf(file);
    if (root && mayReadBefore(file) && !secret.has(file.path)) {
      const path = `${root}/${file.from ?? file.path}`;
      for (const rev of before) {
        // oxlint-disable-next-line no-await-in-loop -- the nearest earlier revision that differs wins; later ones are not read
        const texts = textsOf(file, (await readSide?.(path, { type: "rev", rev, path }).catch(() => null)) ?? null);
        if (texts.right !== plain.right) return [file.path, { file, texts }];
      }
    }
    return [file.path, { file, texts: plain }];
  };
  return new Map(await Promise.all(files.map(read)));
}

interface CommitRevs {
  sheet: CommitSheet;
  /** The commit the work started from, and the one with all of it. */
  base: Side;
  tip: Side;
}

/** The two commits between which `row` changed: the whole change, unless another commit has the file too. */
function sidesOf({ sheet, base, tip }: CommitRevs, row: SheetRow): { from: Side; to: Side; isTip: boolean } {
  const having = sheet.commits.filter((c) => c.files.some((f) => f.path === row.path));
  const at = having.findIndex((c) => c.commit === row.commit);
  const isTip = at === having.length - 1;
  const side = (c: SheetCommit): Side => ({ commit: c.commit, label: c.subject });
  return { from: at > 0 ? side(having[at - 1]!) : base, to: isTip ? tip : side(having[at]!), isTip };
}

const asPatchFile = ({ path, from, state, added, removed }: SheetFile): PatchFile => ({
  path,
  from,
  state: state === "added" || state === "deleted" ? state : "changed",
  binary: false,
  added,
  removed,
  hunks: [],
});

interface SheetChangesProps {
  detail: TaskDetail;
  sheet: CommitSheet;
  place: ChangesPlace;
  go: (to: Partial<ChangesPlace>) => void;
  /** Added to the diff's toolbar. */
  options: ReactNode;
}

export function SheetChanges({ detail, sheet: newest, place, go, options }: SheetChangesProps) {
  const tx = useTx();
  const task = detail.card.id;
  const project = useProject((s) => s.project?.root) ?? null;
  const factory = useFactory((s) => s.factory);
  const [view, narrow] = useNarrow();
  const onScreen = usePaneShown();
  const [editing, setEditing] = useState<string | null>(null);
  const [refocus, setRefocus] = useState(0);
  const [busy, setBusy] = useState(false);
  const moving = useRef(false);

  const leaving = leavingOf(newest, moves.useLeavingOf(task));
  const sheetNow = withoutLeaving(newest, leaving);
  const sheet = useSame(sheetNow, JSON.stringify(sheetNow));
  const byDirectory = useChangesView((s) => s.byDirectory);
  const rows = useMemo(() => rowsOf(sheet, byDirectory), [sheet, byDirectory]);

  const names = useMemo(() => rows.map((r) => r.path), [rows]);
  const named = place.path ? fileNamed(place.path, names) : null;
  const inCommit = rows.findIndex((r) => r.path === named && r.commit === place.commit);
  const index = named === null ? 0 : inCommit >= 0 ? inCommit : names.indexOf(named);
  const row = rows[index];
  useSaySeen(`task:${task}:changes`, row ? tx`Changes, ${basename(row.path)}` : null);

  const locked = !factory || isFixed(factory) || sheet.state === "sorting";
  const isStill = (r: SheetRow) => !locked && !leaving.includes(r.path);
  const isPushed = (r: SheetRow) => sheet.pushed || sheet.commits.some((c) => c.commit === r.commit && c.pushed);
  const canLeaveOut = (r: SheetRow) => (r.group === "commit" || r.group === "adding") && isStill(r) && !isPushed(r);
  const canInclude = (r: SheetRow) => r.group === "left" && isStill(r) && r.left?.reason !== "secret";
  const canMoveToTask = (r: SheetRow) =>
    (r.group === "waits" || r.group === "left") && isStill(r) && !isPushed(r) && r.left?.reason !== "secret";
  const canDiscard = (r: SheetRow) => r.group === "left" && isStill(r) && !isPushed(r) && mayDiscard(r.left);
  const canSayNotSecret = (r: SheetRow) =>
    (r.group === "waits" || r.group === "left") && isStill(r) && r.left?.reason === "secret";
  const canEdit = (c: SheetCommit) => !locked && !sheet.pushed && !c.pushed;

  const show = useCallback(
    (to: SheetRow | undefined, reveal?: DiffData["reveal"]) => {
      if (to) go({ path: to.path, commit: to.commit, reveal });
    },
    [go],
  );

  // The list and the bar follow every key; the diff only where the keys rest.
  const [drawn, step] = useWalk({ rows, index, place, isNamed: named !== null });

  /** Runs one move. The next file of the same list is shown then, and has the keyboard if this one had it. */
  const move = async (at: number, run: (row: SheetRow) => Promise<boolean>) => {
    if (moving.current) return;
    moving.current = true;
    setBusy(true);
    const [from, next] = [rows[at]!, nextOf(rows, at)];
    try {
      if (!(await run(from))) return;
      if (at === index) show(next ?? { ...from, commit: null });
      setRefocus((n) => n + 1);
    } finally {
      moving.current = false;
      setBusy(false);
    }
  };
  const leaveOut = (at: number) => void move(at, (r) => moves.leaveOut(task, r));
  const include = (at: number) => void move(at, (r) => moves.include(task, r));

  const edit = (commit: string | null, byKey = true) => {
    const asked = sheet.commits.find((c) => c.commit === commit);
    if (asked && !canEdit(asked)) return moves.sayPushed();
    setEditing(commit);
    if (commit === null && byKey) setRefocus((n) => n + 1);
  };

  const isAsked = askedFile(sheet)?.file.path === row?.path;
  const question = isAsked
    ? [...(factory?.decisions ?? []), ...detail.decisions].find((d) => d.id === sheet.decision && d.state === "waiting")
    : undefined;
  const shownCommit = sheet.commits.find((c) => c.commit === row?.commit);
  useShownFile(
    onScreen && row
      ? {
          leaveOut: canLeaveOut(row) ? () => leaveOut(index) : undefined,
          include: canInclude(row) ? () => include(index) : undefined,
          // A question has its own answers.
          moveToTask:
            !question && canMoveToTask(row) ? () => void move(index, (r) => moves.moveToTask(task, r)) : undefined,
          discard: !question && canDiscard(row) ? () => void move(index, (r) => moves.discard(detail, r)) : undefined,
          notASecret:
            !question && canSayNotSecret(row)
              ? () => void move(index, (r) => moves.notSecret(task, r.left!))
              : undefined,
          editMessage: shownCommit && !locked ? () => edit(shownCommit.commit) : undefined,
        }
      : null,
  );

  if (!row) return null;
  return (
    <div className={styles.wrap}>
      {sheet.note && (
        <p className={styles.note} role="status">
          <LinkedText names>{sheet.note}</LinkedText>
        </p>
      )}
      <div className={styles.inner}>
        <SheetList
          sheet={sheet}
          rows={rows}
          byDirectory={byDirectory}
          current={index}
          onShow={(to) => {
            if (to !== index) step();
            show(rows[to]);
          }}
          canLeaveOut={canLeaveOut}
          canInclude={canInclude}
          onLeaveOut={leaveOut}
          onInclude={include}
          canEdit={canEdit}
          editing={editing}
          onEdit={edit}
          onMessage={(commit, subject) => void moves.editMessage(task, commit, subject)}
          refocus={refocus}
        />
        <div ref={view} className={styles.view}>
          <Why
            detail={detail}
            row={row}
            question={question}
            canMove={isStill(row)}
            pushed={isPushed(row)}
            busy={busy}
            onMove={(run) => void move(index, run)}
          />
          <Shown
            detail={detail}
            sheet={sheet}
            rows={drawn.rows}
            index={drawn.index}
            project={project}
            // A line belongs to the file it was asked for with.
            place={drawn.isNamed ? drawn.place : { ...drawn.place, line: undefined }}
            onShow={(to, reveal) => show(drawn.rows[to], reveal)}
            narrow={narrow}
            options={options}
          />
        </div>
      </div>
    </div>
  );
}

interface WhyProps {
  detail: TaskDetail;
  row: SheetRow;
  /** The question that is open about the file. */
  question: Decision | undefined;
  canMove: boolean;
  pushed: boolean;
  busy: boolean;
  onMove: (run: (row: SheetRow) => Promise<boolean>) => void;
}

/** The bar above the diff. A file in a commit needs none, nor does one that is not sorted yet. */
function Why({ detail, row, question, canMove, pushed, busy, onMove }: WhyProps) {
  const tx = useTx();
  const reason = reasonOf(row);
  const { left, group } = row;
  if (!reason || !left) return null;
  const task = detail.card.id;
  const waits = group === "waits";

  const act = (label: string, run: (row: SheetRow) => Promise<boolean>): BarAct => ({ label, run: () => onMove(run) });
  const acts: BarAct[] = [];
  if (canMove && question)
    acts.push(
      ...inOrder(question.options).map(({ id, label, detail: more }) => ({
        ...act(withNames(label), (r) => moves.answer(task, r, question, id)),
        detail: more,
      })),
    );
  else if (canMove && group === "adding") {
    if (!pushed) acts.push(act(tx("Leave Out"), (r) => moves.leaveOut(task, r)));
  } else if (canMove) {
    const isSecret = left.reason === "secret";
    if (waits && !pushed) acts.push(act(tx("Leave It Out"), (r) => moves.leaveOut(task, r)));
    if (isSecret) acts.push(act(tx("Not a Secret"), () => moves.notSecret(task, left)));
    else acts.push(act(waits ? tx("Include It") : tx("Include"), (r) => moves.include(task, r)));
    if (!pushed && !isSecret) acts.push(act(tx("Move to Its Own Task"), (r) => moves.moveToTask(task, r)));
    if (!pushed && !waits && mayDiscard(left)) acts.push(act(tx("Discard"), (r) => moves.discard(detail, r)));
  }
  return (
    <ReasonBar
      of={`${group}:${row.path}:${question?.id ?? ""}`}
      reason={reason}
      title={question ? <LinkedText>{question.question}</LinkedText> : titleOf(row, reason)}
      name={question ? withNames(inOneVoice(question.question)) : titleOf(row, reason)}
      acts={acts}
      waits={waits}
      busy={busy}
    >
      {question ? question.why && <LinkedText>{question.why}</LinkedText> : longWhy(row)}
    </ReasonBar>
  );
}

interface ShownProps {
  detail: TaskDetail;
  sheet: CommitSheet;
  rows: readonly SheetRow[];
  index: number;
  /** The folder of the open project. */
  project: string | null;
  place: ChangesPlace;
  onShow: (index: number, reveal: DiffData["reveal"]) => void;
  narrow: boolean;
  options: ReactNode;
}

const candidateIn = (detail: TaskDetail, sheet: CommitSheet): Candidate | undefined =>
  detail.candidates.find((c) => c.letter === sheet.candidate) ?? currentCandidate(detail);

/** The change of the shown file: in the IDE's diff viewer, or in words where there is nothing to lay out. */
function Shown({ detail, sheet, rows, index, project, place, onShow, narrow, options }: ShownProps) {
  const tx = useTx();
  const { card, workspace } = detail;
  const task = card.id;
  const row = rows[index]!;
  const candidate = candidateIn(detail, sheet);
  const { root, checkout } = useTops(detail, project);
  // Without the text of whole files the patch alone is shown.
  const whole = root !== null && (isTauri() || hasInvokeRoute());

  const loose = rows.filter((r) => r.group !== "commit");
  const secret = loose.filter((r) => r.left?.secrets.length || r.left?.reason === "secret").map((r) => r.path);
  const before = [candidate?.commit, candidate?.base].filter((rev): rev is string => !!rev);
  const { read: uncommitted, isOld } = useKept(
    loose.length ? JSON.stringify([task, whole && root, before, sheet.atMs, loose.map((r) => r.path), secret]) : null,
    () => readUncommitted(task, whole ? root : null, before, new Set(secret)),
  );
  const patch = useRead(!whole && row.commit ? `${task}:${row.commit}` : null, async () =>
    parsePatch(await factoryClient().sheetDiff(task, row.commit)),
  );

  const inCommits = useMemo(() => [...new Set(rows.filter((r) => r.group === "commit").map((r) => r.path))], [rows]);
  const letter = candidate?.letter ?? "";
  const first = sheet.commits[0]?.commit;
  const baseCommit = candidate?.base || (first ? `${first}^` : "");
  const tipCommit = candidate?.commit || (sheet.commits.at(-1)?.commit ?? "");
  const baseLabel = card.pullRequest?.target ?? tx("Where it started");
  const tipLabel = candidate?.branch || workspace.branch || tx`Try ${letter}`;
  const badge = checkout ? tx("worktree") : undefined;
  const notIn = tx("not in a commit");
  const lists = useSame(
    { waits: tx("Waits for you"), kept: tx("In the commits"), left: tx("Left out"), sorting: tx("Sorting") },
    tx("In the commits"),
  );
  const known = uncommitted.state === "ready" ? uncommitted.data : null;

  const items = useMemo(() => {
    if (!whole) return [];
    const base: Side = { commit: baseCommit, label: baseLabel };
    const tip: Side = { commit: tipCommit, label: tipLabel, badge };
    return rows.map((r): DiffData => {
      const path = `${root}/${r.path}`;
      const file = fileOf(sheet, r)!;
      const { group } = r;
      const list = group === "waits" || group === "left" || group === "sorting" ? lists[group] : lists.kept;
      const context: ChangesContext = { kind: CHANGES_CONTEXT, task, letter, path: r.path, files: inCommits, checkout };
      const common = {
        ...(checkout ? { source: `${checkout}/${r.path}` } : {}),
        tag: { group: "changes" as const, list },
        embedded: true,
        namesFile: true,
        pictures: true,
      };
      if (group === "commit") {
        const { from, to, isTip } = sidesOf({ sheet, base, tip }, r);
        // What was said and measured is about the lines of the whole change.
        return { ...diffOf(asPatchFile(file), from, to, root), ...common, ...(isTip && { context }) };
      }
      // It is still in the commits while they are written anew without it.
      if (known && !known.has(r.path)) return { ...diffOf(asPatchFile(file), base, tip, root), ...common, context };
      const texts = known?.get(r.path)?.texts;
      const side = (text: string, label: string, absent: boolean, labelDetail?: string): DiffSide =>
        absent ? { type: "text", text: "", label, absent } : { type: "text", text, label, labelDetail };
      const [added, deleted] = [file.state === "added", file.state === "deleted"];
      const whatIs = `${path.split("/").pop()} (${baseLabel} ↔ ${tipLabel})`;
      const said = { path, title: whatIs, stat: { added: file.added, removed: file.removed }, ...common, context };
      if (checkout && isPicture(r.path) && !deleted)
        return {
          ...said,
          left: added
            ? side("", baseLabel, true)
            : { type: "rev", rev: baseCommit || tipCommit, label: baseLabel, path: `${root}/${file.from ?? r.path}` },
          right: { type: "file", path: `${checkout}/${r.path}`, label: tipLabel },
        };
      return {
        ...said,
        left: side(texts?.left ?? "", baseLabel, added),
        right: side(texts?.right ?? "", tipLabel, deleted, notIn),
      };
    });
  }, [
    whole,
    rows,
    sheet,
    root,
    task,
    letter,
    checkout,
    inCommits,
    baseCommit,
    tipCommit,
    baseLabel,
    tipLabel,
    badge,
    notIn,
    lists,
    known,
  ]);

  const failed = (why: string) => <p className={styles.nothing}>{tx`Can't read the changes: ${why}`}</p>;
  if (row.commit === null) {
    if (uncommitted.state === "loading") return <Reading />;
    if (uncommitted.state === "failed") return failed(uncommitted.why);
    const file = uncommitted.data.get(row.path)?.file;
    if (!file && (isOld || !whole)) return isOld ? <Reading /> : <Nothing />;
    if (file?.unread) return <p className={styles.nothing}>{tooLargeText(row.left)}</p>;
    const isDrawn = isPicture(row.path) && checkout !== null && row.state !== "deleted";
    const isLaidOut = !file || file.hunks.length > 0 || (!file.binary && file.state !== "changed");
    if (file && (!whole || !(isDrawn || isLaidOut))) return <Patch file={file} />;
  } else if (!whole) {
    if (patch.state === "loading") return <Reading />;
    if (patch.state === "failed") return failed(patch.why);
    const file = patch.data.find((f) => f.path === row.path);
    return file ? <Patch file={file} /> : <Nothing />;
  }
  return (
    <Suspense fallback={<Reading />}>
      <ItemsDiff
        detail={detail}
        letter={letter}
        items={items}
        index={index}
        files={inCommits}
        file={row.path}
        checkout={checkout}
        place={place}
        onShow={onShow}
        narrow={narrow}
        options={options}
        counter={counterOf(rows, index)}
      />
    </Suspense>
  );
}

function Nothing() {
  const tx = useTx();
  return <p className={styles.nothing}>{tx("Nothing changed between them.")}</p>;
}

const Patch = ({ file }: { file: PatchFile }) => (
  <div key={file.path} className={styles.patch}>
    <PatchView file={file} />
  </div>
);
