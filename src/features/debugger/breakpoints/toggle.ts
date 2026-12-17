/**
 * Toggle Line Breakpoint as IDEA does it: in Java, a method declaration line gets a
 * method breakpoint and a field declaration a field watchpoint; any other line (and
 * every other language) a line breakpoint. An existing breakpoint of any kind is removed.
 *
 * In C#, Roslyn says where the breakpoint goes first, as in Visual Studio and Rider: on the line
 * a statement starts (a click on the second line of a call spread over several moves up to it),
 * and nowhere on a line with no code to stop at (a signature, a lone brace, a field without an
 * initializer). When Roslyn can't tell soon enough (still loading the solution), the line is kept.
 */
import { call, commands } from "@/platform/ipc";
import { removeSpecial, specialAt, toggleFieldAt, toggleMethodAt } from "./special";
import { breakpointsOf, toggleBreakpoint } from "./store";
import { fieldAt, methodAt } from "./symbols";

/** How long a new C# breakpoint waits for Roslyn before it stays on the line clicked. */
const PLACE_WAIT_MS = 1500;

/**
 * The line Roslyn would stop at for a breakpoint on `line` of document `doc`; `null` when nothing
 * there can break, and `line` itself when Roslyn doesn't answer in time or can't tell.
 */
export function breakableLine(doc: number, text: string, line: number, waitMs = PLACE_WAIT_MS): Promise<number | null> {
  const col = text.split("\n")[line]?.replace(/\r$/, "").length ?? 0;
  const range = { start: { line, col: 0 }, end: { line, col } };
  const answer = call(commands.lspBreakableRange(doc, range)).then(
    (r) => (r ? r.start.line : null),
    () => line,
  );
  const late = new Promise<number>((resolve) => setTimeout(() => resolve(line), waitMs));
  return Promise.race([answer, late]);
}

/** Where a new breakpoint is placed, and what to do when its line has no code to stop at. */
export interface PlaceOptions {
  /** The open document, for asking its language server (C#). */
  doc?: number;
  onNoCode?: () => void;
}

export function toggleBreakpointSmart(
  path: string,
  line: number,
  language: string,
  text: string,
  place: PlaceOptions = {},
) {
  const special = specialAt(path).find((b) => b.line === line);
  if (special) {
    removeSpecial(special.id);
    return;
  }
  if (language === "java" && !breakpointsOf(path).some((b) => b.line === line)) {
    const field = fieldAt(language, text, line);
    if (field) {
      toggleFieldAt(path, line, field);
      return;
    }
    const method = methodAt(language, text, line);
    if (method) {
      toggleMethodAt(path, line, method.name);
      return;
    }
  }
  if (language === "csharp" && place.doc !== undefined && !breakpointsOf(path).some((b) => b.line === line)) {
    const doc = place.doc;
    void breakableLine(doc, text, line).then((target) => {
      if (target === null) place.onNoCode?.();
      else if (!breakpointsOf(path).some((b) => b.line === target)) toggleBreakpoint(path, target);
    });
    return;
  }
  toggleBreakpoint(path, line);
}
