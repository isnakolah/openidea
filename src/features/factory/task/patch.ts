/** A unified diff as files, hunks and numbered lines. */
export interface PatchLine {
  kind: "same" | "added" | "removed";
  text: string;
  /** 1-based line in the old and the new file. */
  before: number | null;
  after: number | null;
}

export interface PatchHunk {
  lines: PatchLine[];
  /** Unchanged lines left out before this part. */
  skipped: number;
}

export interface PatchFile {
  path: string;
  /** Its earlier name, when it moved. */
  from: string | null;
  state: "changed" | "added" | "deleted";
  binary: boolean;
  added: number;
  removed: number;
  hunks: PatchHunk[];
  /** Only its name is here: it is too large to compare. */
  unread?: true;
}

/** Git quotes a path with unusual characters: `"a/na\303\257ve.ts"`. */
function unquote(path: string): string {
  if (!path.startsWith('"')) return path.replace(/\t.*$/, "");
  const bytes: number[] = [];
  const body = path.slice(1, path.lastIndexOf('"'));
  const plain: Record<string, string> = { n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\" };
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== "\\") bytes.push(...new TextEncoder().encode(body[i]!));
    else if (/^[0-7]{3}/.test(body.slice(i + 1))) {
      bytes.push(Number.parseInt(body.slice(i + 1, i + 4), 8));
      i += 3;
    } else bytes.push(...new TextEncoder().encode(plain[body[++i]!] ?? body[i]!));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** From nothing to an empty file, or back. */
const EMPTY = /^index (?:0+\.\.e69de29[0-9a-f]*|e69de29[0-9a-f]*\.\.0+)/;

const named = (header: string): string | null => {
  const path = unquote(header);
  return path === "/dev/null" ? null : path.replace(/^[ab]\//, "");
};

export function parsePatch(patch: string): PatchFile[] {
  const files: PatchFile[] = [];
  let file: PatchFile | undefined;
  let hunk: PatchHunk | undefined;
  // Lines the open hunk still has, by its header: a removed "-- x" is no file header.
  let left = { before: 0, after: 0 };
  let at = { before: 0, after: 0 };
  let old: string | null = null;
  /** Files of which the header says what happened to them: `true` when their contents differ. */
  const compared = new Map<PatchFile, boolean>();
  const begin = (path: string) => {
    file = { path, from: null, state: "changed", binary: false, added: 0, removed: 0, hunks: [] };
    files.push(file);
    hunk = undefined;
    left = { before: 0, after: 0 };
    at = { before: 0, after: 0 };
  };
  for (const line of patch.split("\n")) {
    if (hunk && file && (left.before > 0 || left.after > 0)) {
      const sign = line[0] ?? " ";
      if (sign === "\\") continue;
      const text = line.slice(1).replace(/\r$/, "");
      if (sign === "+") {
        hunk.lines.push({ kind: "added", text, before: null, after: at.after++ });
        file.added++;
        left.after--;
      } else if (sign === "-") {
        hunk.lines.push({ kind: "removed", text, before: at.before++, after: null });
        file.removed++;
        left.before--;
      } else {
        hunk.lines.push({ kind: "same", text, before: at.before++, after: at.after++ });
        left.before--;
        left.after--;
      }
      continue;
    }
    const start = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (start && file) {
      const before = Number(start[1]);
      const skipped = Math.max(0, before - (at.before || 1));
      left = { before: Number(start[2] ?? 1), after: Number(start[4] ?? 1) };
      at = { before, after: Number(start[3]) };
      hunk = { lines: [], skipped };
      file.hunks.push(hunk);
    } else if (line.startsWith("diff --git ")) {
      const both = / b\/(.+)$/.exec(line)?.[1] ?? /"b\/(.+)"$/.exec(line)?.[1] ?? "";
      begin(both);
      old = null;
    } else if (line.startsWith("--- ")) {
      old = named(line.slice(4));
      // A plain patch has no "diff --git" line before each file.
      if (!file || file.hunks.length) begin(old ?? "");
      if (old === null) file!.state = "added";
    } else if (line.startsWith("+++ ") && file) {
      const path = named(line.slice(4));
      if (path === null) file.state = "deleted";
      else file.path = path;
      if (old !== null && path !== null && old !== path) file.from = old;
    } else if (file && line.startsWith("rename from ")) file.from = unquote(line.slice(12));
    else if (file && line.startsWith("rename to ")) file.path = unquote(line.slice(10));
    else if (file && line.startsWith("new file")) file.state = "added";
    else if (file && line.startsWith("deleted file")) file.state = "deleted";
    else if (file && (line.startsWith("Binary files ") || line === "GIT binary patch")) file.binary = true;
    else if (file && line.startsWith("index ")) compared.set(file, !EMPTY.test(line));
    else if (file && /^(?:similarity index|old mode|new mode) /.test(line)) compared.set(file, false);
  }
  for (const f of files) {
    if (f.binary || f.hunks.length) continue;
    // A sheet's patch has no "Binary files differ" line: contents that differ without a line of text are no text.
    if (compared.get(f)) f.binary = true;
    else if (!compared.has(f)) f.unread = true;
  }
  return files;
}
