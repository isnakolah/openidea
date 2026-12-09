/**
 * "Changes to push": everything the branch would bring to its base (`origin/main` by default):
 * the files changed since the merge base, committed or not, beside one scrolling unified diff of
 * them with old and new line numbers. The file list folds per folder (with counts), collapses as
 * a whole (⊟) and hides (⇤).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import type { ChangedFile } from "@/bindings";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, onIdeEvent } from "@/platform/ipc";
import { Icon, IconButton, Spinner, T, fileIconName } from "@/ui";
import type { EditorInput } from "@/workbench/contributions";
import { CombinedDiffView, type CombinedDiffHandle, type CombinedDiffItem } from "./CombinedDiff";
import { groupByFolder, nameOf, pushDiffData, shortDir, type ChangesToPushData } from "./changesToPushModel";
import { KIND_COLOR } from "./model";
import { requestChangesToPush, underRoot, useChangesToPushRequests } from "./changesToPushRequest";
import styles from "./ChangesToPush.module.css";

interface Loaded {
  base: string;
  mergeBase: string;
  files: ChangedFile[];
  commits: number;
  /** Added and deleted lines by path; untracked files have none. */
  lines: ReadonlyMap<string, { added: number; removed: number }>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function load(root: string, base: string): Promise<Loaded> {
  const mergeBase = await call(commands.vcsMergeBase(root, base, "HEAD"));
  if (!mergeBase) throw new Error(tx`The branch has no common history with ${base}`);
  const [files, stats, log] = await Promise.all([
    call(commands.vcsDiffWithWorktree(root, mergeBase)),
    call(commands.vcsNumstatWithWorktree(root, mergeBase)).catch(() => []),
    call(
      commands.vcsLog(root, {
        branch: null,
        path: null,
        author: null,
        text: null,
        skip: 0,
        limit: 500,
        range: `${mergeBase}..HEAD`,
      }),
    ).catch(() => []),
  ]);
  const lines = new Map(stats.map((s) => [s.path, { added: s.added, removed: s.removed }]));
  return { base, mergeBase, files: files.filter((f) => f.kind !== "ignored"), commits: log.length, lines };
}

/** `+12 −3` after a file's name. */
function LineStats({ added, removed }: { added: number; removed: number }) {
  return (
    <span className={styles.lineStats}>
      <span className={styles.lineAdded} aria-label={added === 1 ? tx`${added} line added` : tx`${added} lines added`}>
        +{added}
      </span>
      <span
        className={styles.lineRemoved}
        aria-label={removed === 1 ? tx`${removed} line deleted` : tx`${removed} lines deleted`}
      >
        −{removed}
      </span>
    </span>
  );
}

export function ChangesToPushTab({ input }: { input: EditorInput }) {
  const t = useTx();
  const data = input.data as ChangesToPushData;
  const base = data.base ?? "origin/main";
  const [state, setState] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [listShown, setListShown] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const diff = useRef<CombinedDiffHandle>(null);
  const request = useChangesToPushRequests((s) => s.byRoot.get(data.root));
  const requestOnly = request?.only;
  const only = useMemo(
    () => (requestOnly ? new Set(requestOnly.flatMap((p) => underRoot(data.root, p) ?? [])) : null),
    [requestOnly, data.root],
  );

  const refresh = useCallback(() => {
    let live = true;
    load(data.root, base).then(
      (s) => {
        if (!live) return;
        setState(s);
        setError(null);
      },
      (e: unknown) => live && setError(message(e)),
    );
    return () => {
      live = false;
    };
  }, [data.root, base]);

  useEffect(() => {
    const stop = refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onIdeEvent("vcsChanged", () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 500);
    });
    return () => {
      stop();
      off();
      clearTimeout(timer);
    };
  }, [refresh]);

  const shown = useMemo(() => (state?.files ?? []).filter((f) => !only || only.has(f.path)), [state, only]);

  const revealSeq = request?.seq;
  const reveal = request?.reveal;
  const revealed = useRef<number | null>(null);
  useEffect(() => {
    const path = reveal ? underRoot(data.root, reveal) : null;
    if (!path || revealed.current === revealSeq || !state?.files.some((f) => f.path === path)) return;
    // After the diff drew the request's files.
    const timer = setTimeout(() => {
      revealed.current = revealSeq ?? null;
      setSelected(path);
      diff.current?.reveal(path);
    }, 0);
    return () => clearTimeout(timer);
  }, [revealSeq, reveal, state, data.root]);

  const items: CombinedDiffItem[] = useMemo(
    () =>
      shown.map((f) => ({
        key: f.path,
        data: pushDiffData(data.root, state!.mergeBase, base, f),
      })),
    [shown, state, data.root, base],
  );
  const groups = useMemo(() => groupByFolder(shown), [shown]);
  const allFolded = groups.length > 0 && groups.every((g) => folded.has(g.dir));
  const toggle = (dir: string) =>
    setFolded((s) => {
      const next = new Set(s);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });

  const count = shown.length;
  const total = state?.files.length ?? 0;
  const commits = state?.commits ?? 0;
  const summary = state
    ? [
        total === 1 ? t("1 file") : tx`${total} files`,
        tx`vs ${base}`,
        commits === 1 ? t("1 commit") : tx`${commits} commits`,
      ].join(" · ")
    : null;

  const list = (
    <div className={styles.list} role="tree" aria-label={tx("Files to push")}>
      <div className={styles.listHead}>
        <span className={styles.listTitle}>{t("Files")}</span>
        <span className={styles.muted}>{count}</span>
        <span className={styles.grow} />
        <IconButton
          icon={allFolded ? "expand-all" : "collapse-all"}
          title={allFolded ? "Expand All Folders" : "Collapse All Folders"}
          size="small"
          onClick={() => setFolded(allFolded ? new Set() : new Set(groups.map((g) => g.dir)))}
        />
        <IconButton icon="chevron-left" title="Hide File List" size="small" onClick={() => setListShown(false)} />
      </div>
      {only && (
        <div className={styles.only}>
          <span className={styles.name} title={request?.label ?? undefined}>
            {request?.label ? tx`Only ${request.label}` : t("Only some files")}
          </span>
          <button
            type="button"
            className={styles.showAll}
            onClick={() => requestChangesToPush(data.root, { only: null, label: null, reveal: null })}
          >
            {t("Show all files")}
          </button>
        </div>
      )}
      <div className={styles.rows}>
        {groups.map((g) => {
          const open = !folded.has(g.dir);
          return (
            <div key={g.dir} role="group">
              <button
                type="button"
                role="treeitem"
                aria-expanded={open}
                className={styles.folder}
                title={g.dir || tx("Repository root")}
                onClick={() => toggle(g.dir)}
              >
                <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
                <Icon name="folder" size={14} />
                <span className={styles.name}>{g.dir ? shortDir(g.dir) : t("Repository root")}</span>
                <span className={styles.muted}>{g.files.length}</span>
              </button>
              {open &&
                g.files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    role="treeitem"
                    aria-selected={selected === f.path}
                    className={clsx(styles.file, selected === f.path && styles.selected)}
                    title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                    onClick={() => {
                      setSelected(f.path);
                      diff.current?.reveal(f.path);
                    }}
                  >
                    <Icon name={fileIconName(nameOf(f.path), f.path)} size={14} />
                    <span className={styles.name} style={{ color: KIND_COLOR[f.kind as keyof typeof KIND_COLOR] }}>
                      {nameOf(f.path)}
                    </span>
                    {state?.lines.get(f.path) && <LineStats {...state.lines.get(f.path)!} />}
                  </button>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <section className={styles.root} aria-label={tx("Changes to push")}>
      <CombinedDiffView
        items={items}
        tabKey={input.key}
        handle={diff}
        defaultMode="unified"
        empty={
          error ? (
            <span className={styles.error} role="alert">
              {error}
            </span>
          ) : state === null ? (
            <Spinner />
          ) : (
            <T>Nothing to push</T>
          )
        }
        toolbarStart={
          <>
            {!listShown && (
              <IconButton icon="chevron-right" title="Show File List" size="small" onClick={() => setListShown(true)} />
            )}
            <span className={styles.title}>{t("Changes to push")}</span>
            {summary && <span className={styles.muted}>{summary}</span>}
          </>
        }
        toolbarEnd={<IconButton icon="refresh" title="Refresh" size="small" onClick={() => refresh()} />}
        files={
          listShown
            ? { content: list, label: tx("Resize the file list"), storageKey: "openidea.vcs.changesToPush.files" }
            : undefined
        }
      />
    </section>
  );
}
