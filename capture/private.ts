/** The last look before anything is written: nothing of the computer that runs the capture may be in it. */
import { execFileSync } from "node:child_process";
import os from "node:os";

export interface PrivateWord {
  /** What is said instead of the word. */
  kind: string;
  test: RegExp;
}

const quoted = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const word = (kind: string, text: string | undefined): PrivateWord[] =>
  text && text.trim().length > 2
    ? [{ kind, test: new RegExp(`(?:^|[^a-z0-9])${quoted(text.trim())}(?:$|[^a-z0-9])`, "i") }]
    : [];

/** Names every build machine has; they say nothing about anybody. */
const COMMON = new Set(["root", "runner", "user", "ubuntu", "localhost", "admin", "build"]);

function gitSays(key: string, root: string): string | undefined {
  try {
    return execFileSync("git", ["config", key], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

export interface Computer {
  root: string;
  home: string;
  user: string;
  host: string;
  gitName?: string;
  gitMail?: string;
}

export const thisComputer = (root: string): Computer => ({
  root,
  home: os.homedir(),
  user: os.userInfo().username,
  host: os.hostname(),
  gitName: gitSays("user.name", root),
  gitMail: gitSays("user.email", root),
});

export function privateWords(of: Computer): PrivateWord[] {
  const plain = (text: string) => (COMMON.has(text.toLowerCase()) ? undefined : text);
  return [
    { kind: "the checkout's folder", test: new RegExp(quoted(of.root)) },
    { kind: "the home folder", test: new RegExp(`${quoted(of.home)}(?:[/\\\\"']|$)`) },
    ...word("the user of this computer", plain(of.user)),
    ...word("the name of this computer", plain(of.host.split(".")[0]!)),
    ...word("the name git writes", of.gitName),
    ...word("the address git writes", of.gitMail),
  ];
}

/** What kinds of private words are in a text. Never the words. */
export const privateIn = (text: string, words: readonly PrivateWord[]): string[] =>
  words.filter(({ test }) => test.test(text)).map(({ kind }) => kind);
