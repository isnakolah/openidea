/** A reason that ends in the path of a folder: the path has its own line and gives way in its middle. */
import { withNames } from "../shared/names";
import { worded } from "../shared/hostWords";
import { keyTip } from "./rowKeys";
import page from "./Usage.module.css";

/** "…: /data/recovered" as its words and its path; `null` when no path ends it. */
export function splitPath(text: string): { words: string; path: string } | null {
  const found = /^([^\n]+?[:：])\s*((?:[A-Za-z]:[\\/]|\\\\|~?\/)[^\n]+)$/.exec(text);
  return found ? { words: found[1]!, path: found[2]! } : null;
}

/** The last two names of a path stay in sight: they tell the folder. */
function ends(path: string): [start: string, end: string] {
  const at = /[\\/][^\\/]+[\\/][^\\/]+[\\/]?$/.exec(path)?.index ?? 0;
  return [path.slice(0, at), path.slice(at)];
}

function PathText({ path }: { path: string }) {
  const [start, end] = ends(path);
  return (
    <code
      className={page.path}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- its tooltip shows on the keyboard's focus
      tabIndex={0}
      {...keyTip(path)}
    >
      {/* The tooltip has all of the path, not only the cut part. */}
      <span data-no-tooltip="">{start}</span>
      <span data-no-tooltip="">{end}</span>
    </code>
  );
}

export function Reason({ children }: { children: string }) {
  const text = worded(children);
  const split = splitPath(text);
  if (!split) return withNames(text);
  return (
    <>
      {withNames(split.words)} <PathText path={split.path} />
    </>
  );
}
