/** What the one field of Welcome and the project dropdown was given: a name, a URL, a path or a wish. */
import { tx } from "@/platform/i18n";
import type { IconName } from "@/ui";

export type Typed =
  | { kind: "empty" }
  /** A repository's address, ready to clone. */
  | { kind: "url"; url: string }
  /** An absolute path, with `~` written out where the home folder is known. */
  | { kind: "path"; path: string }
  /** Enough words to say what to build. */
  | { kind: "sentence"; text: string }
  /** A name, or part of one. */
  | { kind: "name"; text: string };

const SCHEME_URL = /^(?:https?|ssh|git|svn(?:\+ssh)?):\/\/[^\s/]\S*$/i;
/** `git@example.test:orders/api.git` */
const SCP_URL = /^[\w.-]+@[\w.-]+:(?!\/\/)\S+$/;
/** An address copied without its scheme; only of hosts whose paths are repositories. */
const BARE_URL = /^(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^\s/]+\/[^\s/]+\S*$/i;
const WINDOWS_PATH = /^(?:[a-z]:[\\/]|\\\\[^\s\\])/i;
/** Chinese and Japanese are written without spaces: about two characters make a word. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const SENTENCE_WORDS = 3;

function wordCount(text: string): number {
  const unspaced = text.match(UNSPACED)?.length ?? 0;
  const spaced = text.replace(UNSPACED, " ").match(/[\p{L}\p{N}][^\s]*/gu)?.length ?? 0;
  return spaced + Math.floor(unspaced / 2);
}

function unquoted(text: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(text);
  return quoted ? quoted[2]!.trim() : text;
}

function readPath(text: string, home: string | null): string | null {
  if (/^file:\/\/\//i.test(text)) {
    const path = text.slice("file://".length);
    try {
      const decoded = decodeURIComponent(path);
      return /^\/[a-z]:/i.test(decoded) ? decoded.slice(1) : decoded;
    } catch {
      return path;
    }
  }
  if (/^~(?:[\\/]|$)/.test(text)) return home ? home + text.slice(1) : text;
  return text.startsWith("/") || WINDOWS_PATH.test(text) ? text : null;
}

export function readField(raw: string, home: string | null = null): Typed {
  const text = raw.trim();
  if (!text) return { kind: "empty" };
  const bare = unquoted(text);
  if (SCHEME_URL.test(bare) || SCP_URL.test(bare)) return { kind: "url", url: bare };
  if (BARE_URL.test(bare)) return { kind: "url", url: `https://${bare}` };
  const path = readPath(bare, home);
  if (path !== null) return { kind: "path", path };
  return wordCount(text) >= SENTENCE_WORDS ? { kind: "sentence", text } : { kind: "name", text };
}

export type OfferId = "clone" | "folder" | "file" | "factory" | "new" | "remote";

/** What the field offers to do besides opening one of the listed projects. */
export interface Offer {
  id: OfferId;
  title: string;
  detail: string;
  icon: IconName;
  /** The action it runs, with what was typed; `null` opens the folder at `arg`. */
  action: string | null;
  arg?: unknown;
}

/** Commands also found by the first letters of a word of theirs: "cl", "remote". */
const COMMANDS: { id: OfferId; words: string; action: string }[] = [
  { id: "clone", words: "clone repository git", action: "vcs.clone" },
  { id: "folder", words: "open folder", action: "file.openProject" },
  { id: "factory", words: "factory", action: "factory.setup.new" },
  { id: "new", words: "new project template", action: "file.newProject" },
  { id: "remote", words: "remote development ssh", action: "remote.connect" },
];

function commandOffer(id: OfferId, action: string): Offer {
  switch (id) {
    case "clone":
      return { id, action, icon: "branch", title: tx("Clone Repository"), detail: tx("From its URL") };
    case "factory":
      return { id, action, icon: "hot-reload", title: tx("New Factory Project"), detail: tx(TEAM_BUILDS) };
    case "remote":
      return {
        id,
        action,
        icon: "remote",
        title: tx("Remote Development"),
        detail: tx("A folder on another machine, or in a dev container"),
      };
    case "new":
      return { id, action, icon: "plus", title: tx("New Project"), detail: tx("Empty, or from a template") };
    default:
      return { id, action, icon: "folder-open", title: tx("Open Folder"), detail: tx("Choose it on this computer") };
  }
}

export const TEAM_BUILDS = "A team of agents plans, builds and tests it.";

const startsWord = (text: string, typed: string) =>
  text
    .toLowerCase()
    .split(/\s+/)
    .some((word) => word.startsWith(typed));

/**
 * What to offer for `typed`. `found`: what is at a typed path, `null` while it is looked up or when nothing is
 * there. `has`: whether an action exists in this window.
 */
export function offersFor(typed: Typed, found: "dir" | "file" | null, has: (action: string) => boolean): Offer[] {
  switch (typed.kind) {
    case "empty":
      return [];
    case "url":
      return has("vcs.clone")
        ? [{ ...commandOffer("clone", "vcs.clone"), detail: typed.url, arg: typed.url }]
        : [];
    case "path":
      if (found === "dir")
        return [{ ...commandOffer("folder", ""), detail: typed.path, action: null, arg: typed.path }];
      if (found === "file")
        return [
          {
            id: "file",
            icon: "file",
            title: tx("Open File"),
            detail: typed.path,
            action: "file.openPaths",
            arg: [typed.path],
          },
        ];
      return [];
    case "sentence":
      return has("factory.setup.new")
        ? [{ ...commandOffer("factory", "factory.setup.new"), detail: typed.text, arg: { idea: typed.text } }]
        : [];
    case "name": {
      const text = typed.text.toLowerCase();
      if (text.length < 2) return [];
      return COMMANDS.filter((c) => has(c.action))
        .map((c) => ({ command: c, offer: commandOffer(c.id, c.action) }))
        .filter(({ command, offer }) => startsWord(command.words, text) || startsWord(offer.title, text))
        .map(({ offer }) => offer);
    }
  }
}
