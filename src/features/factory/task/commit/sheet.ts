/** The Committer's sheet as a list: which file is where, in what order, and what is said about it. */
import { t, tx } from "@/platform/i18n";
import type { CommitFileState, CommitSheet, LeftFile, SecretFound, SheetFile } from "@/platform/ipc";

export interface SheetRow {
  path: string;
  name: string;
  state: CommitFileState;
  group: "sorting" | "waits" | "commit" | "adding" | "left";
  /** The commit it is in. */
  commit: string | null;
  /** What is known about a file that is in no commit. */
  left: LeftFile | null;
}

type Group = SheetRow["group"];

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const rowOf = (file: SheetFile, group: Group, over: Partial<SheetRow> = {}): SheetRow => ({
  path: file.path,
  name: nameIn(file.path),
  state: file.state,
  group,
  commit: null,
  left: null,
  ...over,
});

/** The file that the sheet's open question is about. */
export function askedFile(sheet: CommitSheet): LeftFile | null {
  if (sheet.decision === null) return null;
  const open = sheet.left.filter((f) => f.decision === null);
  if (sheet.state !== "heldBack") return open.find((f) => f.reason === "eitherWay") ?? null;
  const secret = open.filter((f) => f.reason === "secret");
  // A file that is only named like a secret is never needed, so it holds nothing back.
  return secret.find((f) => f.secrets.some((s) => s.kind !== "fileName")) ?? secret[0] ?? null;
}

function groupOf(file: LeftFile, sheet: CommitSheet, asked: LeftFile | null): Group | null {
  const { decision, reason } = file;
  if (decision === "moved" || decision === "discarded") return null;
  if (decision === "leftOut") return "left";
  if (decision === "included" || sheet.adding.includes(file.file.path)) return "adding";
  return file === asked || reason === "eitherWay" ? "waits" : "left";
}

/** Every file in the order in which it is listed, stepped through and counted. */
/** The folder of a path, `""` at the top. */
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** Each list's rows by folder, then by name; the lists stay in their order. */
function byFolder(rows: SheetRow[]): SheetRow[] {
  const out: SheetRow[] = [];
  for (let at = 0; at < rows.length;) {
    const { group, commit } = rows[at]!;
    let end = at;
    while (end < rows.length && rows[end]!.group === group && rows[end]!.commit === commit) end++;
    const list = rows.slice(at, end);
    list.sort((a, b) => folderOf(a.path).localeCompare(folderOf(b.path)) || a.name.localeCompare(b.name));
    out.push(...list);
    at = end;
  }
  return out;
}

/** `byDirectory`: each list in the order Group by Directory shows it. */
export function rowsOf(sheet: CommitSheet, byDirectory = false): SheetRow[] {
  const rows = listedRows(sheet);
  return byDirectory ? byFolder(rows) : rows;
}

function listedRows(sheet: CommitSheet): SheetRow[] {
  if (sheet.state === "sorting") return sheet.sorting.map((f) => rowOf(f, "sorting"));
  const asked = askedFile(sheet);
  const left = sheet.left.flatMap((f): SheetRow[] => {
    const group = groupOf(f, sheet, asked);
    return group ? [rowOf(f.file, group, { left: f })] : [];
  });
  const of = (group: Group) => left.filter((r) => r.group === group);
  const kept = sheet.commits.flatMap((c) => c.files.map((f) => rowOf(f, "commit", { commit: c.commit })));
  return [...of("waits"), ...kept, ...of("adding"), ...of("left")];
}

/** The file of a row, with its counts and its earlier name. */
export const fileOf = (sheet: CommitSheet, row: SheetRow): SheetFile | undefined =>
  row.left?.file ??
  (row.group === "sorting" ? sheet.sorting : sheet.commits.find((c) => c.commit === row.commit)?.files)?.find(
    (f) => f.path === row.path,
  );

/** How many files the change has: those in its commits, or those that are being sorted. */
export const filesIn = (sheet: CommitSheet): number =>
  sheet.state === "sorting"
    ? sheet.sorting.length
    : new Set(sheet.commits.flatMap((c) => c.files.map((f) => f.path))).size;

/** How many files are left out: those of the list with that name, wherever it is said. */
export const leftOutIn = (sheet: CommitSheet): number => rowsOf(sheet).filter((r) => r.group === "left").length;

/** Where a row stands: "Kept, 1/3 files", "Left out, 1/5 files", else "File 1/8". */
export function counterOf(rows: readonly SheetRow[], index: number): string {
  const group = rows[index]?.group;
  const isKept = (r: SheetRow) => r.group === "commit" || r.group === "adding";
  const among = (is: (r: SheetRow) => boolean) => ({
    at: rows.slice(0, index + 1).filter(is).length,
    count: rows.filter(is).length,
  });
  if (group === "left")
    return t(
      "factory.commit.leftOutAt",
      among((r) => r.group === "left"),
    );
  if (group === "commit" || group === "adding") return t("factory.commit.keptAt", among(isKept));
  return t("factory.commit.fileAt", { at: index + 1, count: rows.length });
}

/** What the reader looks at once the file at `index` has gone elsewhere: the next one of its list. */
export function nextOf(rows: readonly SheetRow[], index: number): SheetRow | undefined {
  const { group } = rows[index]!;
  return [rows[index + 1], rows[index - 1]].find((r) => r?.group === group);
}

/** The sheet in a line for the task's details. `open` is the file that waits for the person, if one does. */
export function sheetLine(sheet: CommitSheet | null | undefined): { text: string; open: string | null } | null {
  if (!sheet) return null;
  const rows = rowsOf(sheet);
  const part = (group: Group, say: (count: number) => string) => {
    const of = rows.filter((r) => r.group === group);
    return of.length ? [say(of.length)] : [];
  };
  const held = sheet.state === "heldBack";
  const parts = [
    ...part("sorting", (count) => t("factory.commit.sortingFiles", { count })),
    ...part("commit", () => t("factory.commit.commits", { count: sheet.commits.length })),
    ...part("waits", (count) => t(held ? "factory.commit.heldBack" : "factory.commit.toDecide", { count })),
    ...part("left", (count) => t("factory.commit.leftOut", { count })),
    ...part("adding", (count) => t("factory.commit.beingAdded", { count })),
  ];
  const open = rows.find((r) => r.group === "waits")?.path ?? null;
  return parts.length ? { text: parts.join(", "), open } : null;
}

/** The host counts lines from 0; the page shows them from 1. Each line once, in order. */
export const secretLines = (secrets: readonly SecretFound[]): number[] =>
  [...new Set(secrets.filter((s) => s.kind !== "fileName").map((s) => s.line + 1))].sort((a, b) => a - b);

/** A file with a secret stays in the folder, whatever the host allows: it may hold the only copy of the value. */
export const mayDiscard = (left: LeftFile | null): boolean =>
  !!left?.canDiscard && left.reason !== "secret" && left.secrets.length === 0;

/** Where a file holds a secret and what kind it is. Never the secret, not even its first letters. */
export function secretText({ secrets }: LeftFile): string {
  const lines = secretLines(secrets);
  if (!lines.length) return tx("Files with this name often hold secrets. It was never in a commit.");
  if (lines.length > 1) return tx`Lines ${lines.join(", ")} hold secrets. They were never in a commit.`;
  const [line] = lines;
  const kinds = new Set(secrets.filter((s) => s.kind !== "fileName").map((s) => s.kind));
  if (kinds.has("privateKey") || kinds.has("token")) return tx`Line ${line} holds a key. It was never in a commit.`;
  if (kinds.has("password")) return tx`Line ${line} holds a password. It was never in a commit.`;
  return tx`Line ${line} looks like it holds a secret. It was never in a commit.`;
}

/** A file the person took out of its commit while the Committer still writes the commits anew. */
export interface Leaving {
  path: string;
  /** The commits and the note as they were then: new ones say how it ended. */
  since: string;
}

export const sinceOf = (sheet: CommitSheet) => JSON.stringify([sheet.commits.map((c) => c.commit), sheet.note]);

/** The files that are still on their way out of a commit. */
export function leavingOf(sheet: CommitSheet, leaving: readonly Leaving[]): string[] {
  if (!leaving.length) return [];
  const since = sinceOf(sheet);
  const inCommit = new Set(sheet.commits.flatMap((c) => c.files.map((f) => f.path)));
  return leaving.filter((l) => l.since === since && inCommit.has(l.path)).map((l) => l.path);
}

/** The sheet as it will be once `paths` are out of their commits. */
export function withoutLeaving(sheet: CommitSheet, paths: readonly string[]): CommitSheet {
  if (!paths.length) return sheet;
  const files = new Map(sheet.commits.flatMap((c) => c.files).map((f) => [f.path, f]));
  const out = paths.map((path): LeftFile => ({
    file: files.get(path)!,
    reason: "notPartOfTask",
    why: "",
    by: "You",
    secrets: [],
    decision: "leftOut",
    canDiscard: false,
    movedTo: null,
  }));
  return {
    ...sheet,
    commits: sheet.commits
      .map((c) => ({ ...c, files: c.files.filter((f) => !paths.includes(f.path)) }))
      .filter((c) => c.files.length > 0),
    left: [...out, ...sheet.left.filter((f) => !paths.includes(f.file.path))],
  };
}
