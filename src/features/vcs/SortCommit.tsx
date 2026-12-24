/** Sort and Commit in the Commit window: the button above the changes, and the plan in their place. */
import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { t, tx, txTemplate, useTx } from "@/platform/i18n";
import { isImeKey } from "@/platform/ime";
import { formatBinding, hostBinding, registerKeyClaim, strokeOf } from "@/platform/keymap";
import type { CommitFallback, LeftFile, PlannedCommit, SheetFile } from "@/platform/ipc";
import { useWorkflowSettings } from "@/platform/workflowSettings";
import {
  Button,
  CountText,
  Icon,
  IconButton,
  Input,
  MotionGroup,
  T,
  mo,
  showContextMenu,
  tooltipAttrs,
  type MenuItem,
} from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import { maybeEditorService, useCommitCheckProviders, useWorkPlaces } from "@/workbench/contributions";
import { CommitOptionsPopup } from "./CommitOptions";
import { useCommit } from "./commitStore";
import { useCommitTestSelection } from "./commitTests";
import { DIFF_KIND } from "./diffInput";
import { KIND_COLOR, baseName } from "./model";
import styles from "./SortCommit.module.css";
import {
  cancelSorting,
  commitOf,
  createCommits,
  editPlan,
  holdsSecret,
  leftFile,
  planFileAt,
  putInto,
  readAgain,
  sayInstead,
  showFile,
  shownCommits,
  sortChanges,
  toggleFile,
  useSorting,
  useWhereWrong,
  useWhyNot,
} from "./sortCommitStore";
import { useVcs } from "./store";

const HELP = "The Committer groups the files, writes the messages and shows them to you first";
const CREATE = hostBinding("Meta+Enter");
/** Keys the rows and the message take themselves, before the IDE's own shortcuts. */
const OWN_KEYS = new Set(["Escape", "F2", CREATE]);

const windowOf = (el: HTMLElement) => el.closest("[data-toolwindow]");

/** Whether the keyboard is nowhere, or in the window `el` is in: only then is it moved. */
function mayFocus(el: HTMLElement): boolean {
  const active = el.ownerDocument.activeElement;
  return !active || active === el.ownerDocument.body || !!windowOf(el)?.contains(active);
}

function FailureNote() {
  const failure = useSorting((s) => s.failure);
  const step = useSorting((s) => s.step);
  if (!failure) return null;
  return (
    <div className={styles.failure} role="alert">
      <div className={styles.failureHead}>
        <strong>
          <T>{step === "plan" && !failure.reading ? "Nothing was committed." : "The changes could not be sorted."}</T>
        </strong>
        <IconButton icon="close" size="small" title="Close" onClick={() => useSorting.setState({ failure: null })} />
      </div>
      <span className={styles.failureText}>{failure.text}</span>
      {failure.again && (
        <Button size="small" className={styles.again} onClick={readAgain}>
          Read Again
        </Button>
      )}
      {failure.output && (
        <pre className={styles.output} tabIndex={0} aria-label={tx("Output")}>
          {failure.output}
        </pre>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The button

/** Above the changes, in a project with a factory. */
export function SortButton() {
  const factory = useWorkPlaces((s) => s.factory);
  const git = useVcs((s) => s.available && s.roots.some((root) => (s.kinds[root] ?? "git") === "git"));
  return factory && git ? <SortRow /> : null;
}

function SortRow() {
  const tx = useTx();
  const whyNot = useWhyNot();
  const reading = useSorting((s) => s.step === "reading");
  const count = useSorting((s) => s.count);
  const arrived = useSorting((s) => s.arrived);
  const row = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const why = reading ? null : whyNot;

  useLayoutEffect(() => {
    if (!arrived || !button.current) return;
    useSorting.setState({ arrived: false });
    if (mayFocus(button.current)) button.current.focus();
  }, [arrived]);

  // Escape in the list or here cancels; the IDE would go to the editor with it.
  useEffect(() => {
    if (!reading) return;
    const panel = row.current?.parentElement;
    return registerKeyClaim((e, stroke) => stroke === "Escape" && !!panel?.contains(e.target as Node));
  }, [reading]);

  return (
    <div ref={row} className={styles.start}>
      <div className={styles.startRow}>
        <button
          ref={button}
          type="button"
          className={styles.sort}
          aria-disabled={reading || !!why || undefined}
          data-autofocus={reading ? "" : undefined}
          onClick={() => {
            if (!reading && !why) sortChanges();
          }}
          {...tooltipAttrs(reading ? undefined : tx(why ?? HELP), undefined, true)}
        >
          <RoleFace role="committer" size={18} />
          <span className={styles.sortText} aria-live="polite">
            {reading ? t("vcs.sort.reading", { count }) : tx("Sort and Commit…")}
          </span>
          {reading && <Icon name="hourglass" size={14} className={styles.waits} label={tx("Not done yet")} />}
        </button>
        {reading && (
          <Button {...tooltipAttrs("Cancel", formatBinding("Escape"))} onClick={cancelSorting}>
            Cancel
          </Button>
        )}
      </div>
      <FailureNote />
    </div>
  );
}

/** Escape among the changes while they are read. What is open in the list goes first. */
export function cancelReadingKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || isImeKey(e.nativeEvent)) return;
  if (useSorting.getState().step !== "reading") return;
  e.preventDefault();
  e.stopPropagation();
  cancelSorting();
}

// ---------------------------------------------------------------------------
// The plan

const LEFT_ICON: Record<LeftFile["reason"], { icon: string; look?: string }> = {
  made: { icon: "toolwindow-agents" },
  generated: { icon: "settings" },
  notPartOfTask: { icon: "swap-panels" },
  onlySpaces: { icon: "swap-panels" },
  tooLarge: { icon: "swap-panels" },
  eitherWay: { icon: "swap-panels" },
  yours: { icon: "role-person", look: styles.yours },
  secret: { icon: "lock", look: styles.secret },
};

export function LeftOutIcon({ left }: { left: LeftFile }) {
  const byPerson = left.decision === "leftOut";
  const { icon, look } = LEFT_ICON[holdsSecret(left) ? "secret" : byPerson ? "notPartOfTask" : left.reason];
  return <Icon name={icon} size={14} className={look ?? styles.dim} />;
}

/** Sizes stand in the middle of the sentence, so these two are messages with a place for them. */
export function whyText(why: string): string {
  const built = /^Build output, (.+)$/.exec(why);
  if (built) return t("vcs.sort.buildOutput", { size: built[1]! });
  const large = /^(.+), larger than (.+)$/.exec(why);
  if (large) return t("vcs.sort.largerThan", { size: large[1]!, limit: large[2]! });
  return tx(why);
}

const lineCount = ({ added, removed }: SheetFile) =>
  [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ");

function rowOf(root: HTMLElement | null, path: string | null): HTMLElement | undefined {
  return [...(root?.querySelectorAll<HTMLElement>("[data-file]") ?? [])].find((el) => el.dataset.file === path);
}

export function SortPlan() {
  const tx = useTx();
  const { edit, repo, creating, stale, selected, editing, arrived, answered } = useSorting();
  const wrong = useWhereWrong(repo);
  const root = useRef<HTMLElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  /** The row that has the keyboard is drawn anew in another list. */
  const follow = useRef(false);

  useLayoutEffect(() => {
    if (!arrived || !create.current) return;
    useSorting.setState({ arrived: false });
    const { selected: first } = useSorting.getState();
    if (!mayFocus(create.current)) return;
    create.current.focus();
    if (first) void showFile(first, "keys");
  }, [arrived]);

  useLayoutEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    if (editing) return;
    rowOf(root.current, useSorting.getState().selected)?.focus();
  }, [edit, editing]);

  useLayoutEffect(() => {
    if (!answered) return;
    useSorting.setState({ answered: false });
    rowOf(root.current, useSorting.getState().selected)?.focus();
  }, [answered]);

  useEffect(
    () => registerKeyClaim((e, stroke) => OWN_KEYS.has(stroke) && !!root.current?.contains(e.target as Node)),
    [],
  );

  // Going on to the next file in the diff goes on here too.
  useEffect(
    () =>
      maybeEditorService()?.onActiveInputChange?.((input) => {
        const path = input?.kind === DIFF_KIND && input.path ? planFileAt(input.path) : null;
        if (path && path !== useSorting.getState().selected) useSorting.setState({ selected: path });
      }),
    [],
  );

  if (!edit) return null;
  const { plan } = edit;
  const commits = shownCommits(plan);
  const files = [...commits.flatMap((c) => c.files), ...plan.left.map((l) => l.file)];
  const lead = files.some((f) => f.path === selected) ? selected : (files[0]?.path ?? null);
  const off = stale
    ? "The files changed since they were read."
    : (wrong ?? (commits.length ? null : "No file is in a commit"));
  const createLabel = t("vcs.sort.create", { count: commits.length });
  const shape = [...commits.map((c) => `${c.id}:${c.files.map((f) => f.path).join(":")}`), plan.left.length].join("|");

  const change = (run: () => void) => {
    follow.current = true;
    run();
  };
  const toggle = (path: string) => {
    if (creating || holdsSecret(leftFile(plan, path))) return;
    useSorting.setState({ selected: path });
    change(() => toggleFile(path));
  };
  const say = (id: string) => {
    if (!creating) useSorting.setState({ editing: id });
  };
  const openMenu = (path: string, at: { x: number; y: number }) => {
    const left = leftFile(plan, path);
    const own = commitOf(plan, path);
    const secret = holdsSecret(left);
    const others = secret ? [] : commits.filter((c) => c !== own);
    const items: MenuItem[] = [
      { label: "Show Diff", run: () => void showFile(path, "open") },
      { kind: "separator" },
      {
        label: own ? "Leave Out" : "Include",
        shortcut: formatBinding("Space"),
        disabled: secret || creating,
        hint: secret ? SECRET_STAYS : undefined,
        run: () => toggle(path),
      },
      ...others.map((c): MenuItem => ({
        label: tx`Move to “${c.subject}”`,
        verbatim: true,
        disabled: creating,
        run: () => change(() => editPlan((e) => putInto(e, path, c.id))),
      })),
      ...(own
        ? [{ label: "Edit Message", shortcut: formatBinding("F2"), disabled: creating, run: () => say(own.id) }]
        : []),
    ];
    showContextMenu(at, items);
  };

  const onRowKey = (e: KeyboardEvent<HTMLElement>, path: string) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    const at = files.findIndex((f) => f.path === path);
    const moves: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: files.length - 1 };
    const to = moves[e.key];
    const next = to === undefined ? undefined : files[Math.min(Math.max(to, 0), files.length - 1)];
    const own = commitOf(plan, path);
    if (next) {
      rowOf(root.current, next.path)?.focus();
      if (next.path !== path) void showFile(next.path, "keys");
    } else if (e.key === " ") toggle(path);
    else if (e.key === "Enter") void showFile(path, "open");
    else if (e.key === "F2" && own) say(own.id);
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      const box = e.currentTarget.getBoundingClientRect();
      openMenu(path, { x: box.left + 24, y: box.bottom });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const row = (file: SheetFile, left?: LeftFile) => (
    <FileRow
      key={file.path}
      file={file}
      left={left}
      list={left ? "left" : (commitOf(plan, file.path)?.id ?? "")}
      lead={file.path === lead}
      selected={file.path === selected}
      busy={creating}
      onToggle={() => toggle(file.path)}
      onMenu={(at) => {
        useSorting.setState({ selected: file.path });
        openMenu(file.path, at);
      }}
      onKeyDown={(e) => onRowKey(e, file.path)}
    />
  );

  return (
    <section
      ref={root}
      className={styles.plan}
      aria-label={tx("Sort and Commit")}
      onKeyDown={(e) => {
        // The commit options are a popup of their own: their keys are not the plan's.
        if (!e.currentTarget.contains(e.target as Node)) return;
        if (e.defaultPrevented || isImeKey(e.nativeEvent)) return;
        const stroke = strokeOf(e.nativeEvent);
        if (stroke !== "Escape" && stroke !== CREATE) return;
        e.preventDefault();
        e.stopPropagation();
        if (stroke === "Escape") cancelSorting();
        else if (!e.repeat && !off) void createCommits();
      }}
    >
      {stale && (
        <div className={styles.stale} role="status">
          <Icon name="warning" size={14} />
          <span className={styles.staleText}>
            <T>The files changed since they were read.</T>
          </span>
          <Button size="small" onClick={readAgain}>
            Read Again
          </Button>
        </div>
      )}
      {!stale && wrong && (
        <div className={styles.stale} role="status">
          <Icon name="warning" size={14} />
          <span className={styles.staleText}>{tx(wrong)}</span>
        </div>
      )}
      {!stale && plan.fallback && (
        <div className={clsx(styles.stale, styles.unsorted)} role="status">
          <Icon name="info" size={14} />
          <span className={styles.staleText}>{tx(UNSORTED[plan.fallback])}</span>
          {plan.fallback !== "notInstalled" && (
            <Button size="small" disabled={creating} onClick={readAgain}>
              Read Again
            </Button>
          )}
        </div>
      )}
      <FailureNote />
      <MotionGroup when={shape} className={styles.lists}>
        <Head title="Commits" count={commits.length} />
        <div role="listbox" aria-label={tx("Commits")}>
          {commits.map((commit) => (
            <div key={commit.id} role="group" aria-label={commit.subject} className={styles.commit}>
              <CommitMessage
                commit={commit}
                editing={editing === commit.id}
                busy={creating}
                onEdit={() => say(commit.id)}
                onDone={(said) => {
                  if (useSorting.getState().editing !== commit.id) return;
                  follow.current = said.focus;
                  if (said.text) {
                    const { subject, body } = said.text;
                    editPlan((e) => sayInstead(e, commit.id, subject, body));
                  }
                  useSorting.setState({ editing: null });
                }}
              />
              {commit.files.map((file) => row(file))}
            </div>
          ))}
        </div>
        {plan.left.length > 0 && (
          <div {...mo("sort:left", "fade")} className={styles.left}>
            <Head title="Left out" count={plan.left.length} />
            <div role="listbox" aria-label={tx("Left out")}>
              {plan.left.map((left) => row(left.file, left))}
            </div>
          </div>
        )}
        {plan.note && <p className={styles.note}>{txTemplate(plan.note)}</p>}
      </MotionGroup>
      <WhatRuns busy={creating} />
      <footer className={styles.foot}>
        <Button
          ref={create}
          variant="primary"
          className={styles.create}
          data-autofocus=""
          aria-disabled={creating || !!off || undefined}
          onClick={() => {
            if (!off) void createCommits();
          }}
          {...tooltipAttrs(off ? tx(off) : createLabel, off ? undefined : formatBinding(CREATE), true)}
        >
          <CountText value={createLabel} />
        </Button>
        <Button onClick={cancelSorting} {...tooltipAttrs("Cancel", formatBinding("Escape"))}>
          Cancel
        </Button>
        <span className={styles.pushed} role="status">
          {creating && <Icon name="hourglass" size={14} className={styles.waits} />}
          <span className={styles.pushedText}>
            <T>{creating ? "Creating the commits" : "Not pushed"}</T>
          </span>
        </span>
      </footer>
    </section>
  );
}

/** Whether Git hooks run, and the checks turned on in the commit options that only the Commit button runs. */
function WhatRuns({ busy }: { busy: boolean }) {
  const tx = useTx();
  const hooks = useCommit((s) => s.runHooks);
  const options = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const c = useWorkflowSettings((s) => s.vcs.commit);
  const tests = useCommitTestSelection();
  const contributed = useCommitCheckProviders((s) => s.providers).flatMap((p) => p.checks());
  const names = [
    c.reformat && tx("Reformat code"),
    c.optimizeImports && tx("Optimize imports"),
    c.cleanup && tx("Cleanup"),
    c.fixOnCommit && tx("Fix Ruff safe lint issues"),
    c.analyzeCode && tx("Analyze code"),
    c.checkTodo && tx("Check TODO"),
    c.nonModal && tests?.enabled && tx("Run Tests"),
    ...contributed.filter((k) => !c.disabledPluginChecks.includes(k.key)).map((k) => k.title),
  ].filter((name) => !!name);
  return (
    <div className={styles.runs}>
      <p>
        {tx(hooks ? "Git hooks run with each commit." : "Git hooks do not run.")}
        {names.length > 0 && ` ${t("vcs.sort.notRun", { names: names.join(", "), count: names.length })}`}
      </p>
      <IconButton
        ref={options}
        icon="settings"
        title="Commit Options"
        size="small"
        disabled={busy}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {open && <CommitOptionsPopup anchor={options} onClose={() => setOpen(false)} />}
    </div>
  );
}

const SECRET_STAYS = "Show its diff first. “Not a Secret” above it puts the file in";

/** Why the changes are one commit that nobody sorted, and what to do about it. */
const UNSORTED: Record<CommitFallback, string> = {
  notInstalled: "Not sorted: Claude is not installed. Edit the plan by hand.",
  notSignedIn: "Not sorted: Claude is not signed in. Sign in and read again, or edit the plan by hand.",
  noAnswer: "Not sorted: Claude gave no usable answer. Read again, or edit the plan by hand.",
};

function Head({ title, count }: { title: string; count: number }) {
  return (
    <h3 className={styles.head}>
      <T>{title}</T>
      <CountText value={count} className={styles.count} />
    </h3>
  );
}

function CommitMessage({
  commit,
  editing,
  busy,
  onEdit,
  onDone,
}: {
  commit: PlannedCommit;
  editing: boolean;
  busy: boolean;
  onEdit: () => void;
  onDone: (said: { text: { subject: string; body: string | null } | null; focus: boolean }) => void;
}) {
  const tx = useTx();
  if (editing) return <MessageFields commit={commit} onDone={onDone} />;
  return (
    <div
      className={styles.message}
      onDoubleClick={busy ? undefined : onEdit}
      {...mo(`sort:commit:${commit.id}`, "row")}
      {...tooltipAttrs(commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject, undefined, true)}
    >
      <Icon name="commit" size={14} className={styles.dim} />
      <span className={styles.subject}>{commit.subject}</span>
      <IconButton
        icon="edit"
        size="small"
        iconSize={14}
        className={styles.onHover}
        tabIndex={-1}
        disabled={busy}
        title="Edit Message"
        shortcut={formatBinding("F2")}
        aria-label={tx`Edit the message of “${commit.subject}”`}
        onClick={onEdit}
      />
    </div>
  );
}

/** Enter keeps the subject, Escape drops it, leaving keeps it. A longer message has its own field. */
function MessageFields({
  commit,
  onDone,
}: {
  commit: PlannedCommit;
  onDone: (said: { text: { subject: string; body: string | null } | null; focus: boolean }) => void;
}) {
  const tx = useTx();
  const [subject, setSubject] = useState(commit.subject);
  const [body, setBody] = useState(commit.body);
  const first = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => first.current?.select(), []);
  return (
    <div
      className={styles.fields}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onDone({ text: { subject, body }, focus: false });
      }}
      onKeyDown={(e) => {
        if (isImeKey(e.nativeEvent)) return;
        const stroke = strokeOf(e.nativeEvent);
        if (stroke === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onDone({ text: null, focus: true });
        } else if (stroke === CREATE) {
          // The commits are made right after, with what is written here.
          onDone({ text: { subject, body }, focus: true });
        } else if (stroke === "Enter" && e.target === first.current) {
          e.preventDefault();
          e.stopPropagation();
          onDone({ text: { subject, body }, focus: true });
        }
      }}
    >
      <Input
        ref={first}
        autoFocus
        className={styles.field}
        aria-label={tx("Commit message")}
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
      />
      {body !== null && (
        <textarea
          className={styles.body}
          rows={3}
          aria-label={tx("Rest of the message")}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      )}
    </div>
  );
}

function FileRow({
  file,
  left,
  list,
  lead,
  selected,
  busy,
  onToggle,
  onMenu,
  onKeyDown,
}: {
  file: SheetFile;
  left?: LeftFile;
  list: string;
  lead: boolean;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onMenu: (at: { x: number; y: number }) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}) {
  const tx = useTx();
  const name = baseName(file.path);
  const why = left ? whyText(left.why) : null;
  const secret = holdsSecret(left);
  const lines = lineCount(file);
  return (
    <div
      role="option"
      tabIndex={lead ? 0 : -1}
      aria-selected={selected}
      aria-label={[name, why, lines].filter(Boolean).join(", ")}
      data-file={file.path}
      data-tooltip-focus=""
      className={clsx(styles.file, selected && styles.selected, !secret && styles.movable)}
      onClick={(e) => {
        e.currentTarget.focus();
        void showFile(file.path);
      }}
      onDoubleClick={() => void showFile(file.path, "open")}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      onKeyDown={onKeyDown}
      {...mo(`sort:file:${file.path}`, "row", { list })}
      {...tooltipAttrs(
        [file.from ? `${file.from} → ${file.path}` : file.path, why].filter(Boolean).join(": "),
        undefined,
        true,
      )}
    >
      <span className={styles.mark}>{left && <LeftOutIcon left={left} />}</span>
      <span className={styles.name} style={{ color: KIND_COLOR[file.state] }}>
        {name}
      </span>
      <span className={styles.why}>{why}</span>
      {!left && lines && <span className={styles.lines}>{lines}</span>}
      {!secret && (
        <IconButton
          icon={left ? "plus" : "minus"}
          size="small"
          iconSize={14}
          className={styles.onHover}
          tabIndex={-1}
          disabled={busy}
          title={left ? "Include" : "Leave Out"}
          aria-label={left ? tx`Include ${name}` : tx`Leave out ${name}`}
          shortcut={formatBinding("Space")}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      )}
    </div>
  );
}
