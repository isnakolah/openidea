/** What was changed, or is read by the Reviewer, with its notes under their lines. */
import { useMemo } from "react";
import type { Member } from "@/platform/ipc";
import { memberWord } from "../../shared/mentions";
import { RoleFace } from "../../shared/RoleFace";
import { parsePatch, type PatchFile, type PatchHunk } from "../../task/patch";
import { PatchView } from "../../task/PatchView";
import type { StepBody, StepNote } from "../types";
import styles from "../follow.module.css";

type Part = { file: PatchFile } | { note: StepNote };

/** The file cut under each line that has a note. A note on a line that is not here stands at the end. */
export function withNotes(file: PatchFile, notes: readonly StepNote[]): Part[] {
  const parts: Part[] = [];
  const left = new Set(notes);
  let hunks: PatchHunk[] = [];
  const close = () => {
    if (hunks.length > 0) parts.push({ file: { ...file, hunks } });
    hunks = [];
  };
  for (const hunk of file.hunks) {
    let lines: PatchHunk["lines"] = [];
    let { skipped } = hunk;
    for (const line of hunk.lines) {
      lines.push(line);
      const here = [...left].filter((n) => n.line !== null && n.line + 1 === line.after);
      if (here.length === 0) continue;
      hunks.push({ lines, skipped });
      close();
      for (const note of here) {
        left.delete(note);
        parts.push({ note });
      }
      lines = [];
      skipped = 0;
    }
    if (lines.length > 0) hunks.push({ lines, skipped });
  }
  close();
  return [...parts, ...[...left].map((note) => ({ note }))];
}

function Note({ note, by }: { note: StepNote; by: Pick<Member, "label" | "role"> }) {
  const name = note.path.slice(note.path.lastIndexOf("/") + 1);
  const at = note.line === null ? name : `${name}:${note.line + 1}`;
  return (
    <div className={styles.note} data-follow-note="">
      <RoleFace role={by.role} />
      <div>
        <div className={styles.noteHead}>
          <b>{memberWord(by.label)}</b>
          <span className={styles.mono}>{at}</span>
        </div>
        <p>{note.text}</p>
      </div>
    </div>
  );
}

export function Lines({ body, by }: { body: StepBody; by: Pick<Member, "label" | "role"> }) {
  const files = useMemo(() => parsePatch(body.diff ?? ""), [body.diff]);
  const known = new Set(files.map((f) => f.path));
  return (
    <>
      {files.map((file) => (
        <div key={file.path} className={styles.lines}>
          {files.length > 1 && <div className={styles.fileHead}>{file.path}</div>}
          {withNotes(
            file,
            body.notes.filter((n) => n.path === file.path),
          ).map((part, i) =>
            "note" in part ? (
              <Note key={`${part.note.line}:${part.note.text}`} note={part.note} by={by} />
            ) : (
              // oxlint-disable-next-line react/no-array-index-key -- position in the file is the identity
              <PatchView key={i} file={part.file} />
            ),
          )}
        </div>
      ))}
      {body.notes
        .filter((n) => !known.has(n.path))
        .map((note) => (
          <Note key={`${note.path}:${note.line}:${note.text}`} note={note} by={by} />
        ))}
    </>
  );
}
