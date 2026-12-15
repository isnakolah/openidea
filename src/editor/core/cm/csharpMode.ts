/** The C# mode, with the words that are keywords only in places read as names where they are names. */
import type { StreamParser } from "@codemirror/language";
import { csharp } from "@codemirror/legacy-modes/mode/clike";

/** Words of queries and accessors: `string? group = null` names a parameter. */
const CONTEXTUAL = new Set(
  "add alias ascending descending from get global group into join let orderby partial remove select set value".split(
    " ",
  ),
);

export const csharpMode: StreamParser<unknown> = {
  ...csharp,
  token(stream, state) {
    const style = csharp.token(stream, state);
    if (style !== "keyword" || !CONTEXTUAL.has(stream.current())) return style;
    // What follows a name, and never one of these as a keyword; `get => x` is one.
    return stream.match(/^\s*(?:[,)]|=(?![=>]))/, false) ? "variable" : style;
  },
};
