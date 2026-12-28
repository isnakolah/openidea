/**
 * Looks for what may not enter a public book: section 9 of the plan. It runs on the raw drawings, before anything is
 * written into the book. A finding says what kind of thing it is and where, never the thing itself.
 *
 * `crates/ide-design/src/private.rs` decides, because `take` asks it. This file must follow its lists and patterns:
 * change them there first. Only the checks called "a host" are extra, for addresses the Rust side does not look at.
 */
import { existsSync, readFileSync } from "node:fs";
import { decodeEntities } from "./board.ts";

export interface Finding {
  kind: string;
  /** The element it stands in, by its tag and class. */
  place: string;
}

/** `SAMPLES` of private.rs. The book's own come on top, and `sorted.json` can add some for a topic. */
const SAMPLES = ["ORD", "Acme", "Contoso", "Orders"];
/** `NORMS`: they look like tickets and are not. */
const NORMS = new Set("AES CP CVE CWE ECMA GPT HTTP IEC IEEE ISO JEP JSR PEP RFC RSA SHA TLS UTF WCAG".split(" "));
/** `LICENCES`: like a ticket when a version of one or two digits follows. */
const LICENCES = new Set(["AGPL", "BSD", "CC", "GPL", "LGPL", "MPL"]);
/** `SAMPLE_GUIDS`, and `PUBLIC_GUID`: what Azure DevOps is called in every tenant. */
const FINE_GUID = /^(?:a0000000-|00000000-|499b84ac-1321-427f-aa17-267ca6975798$)/i;
/** `ENDINGS`: `logo@2x.png` is a file. */
const FILE = /\.(?:png|jpg|jpeg|webp|gif|svg|css|js|ts|html)$/i;
/** `VENDOR`: hosts of the vendor itself. */
const VENDOR = new Set(["code", "marketplace"]);
/** Services everyone calls by the same address. */
const PUBLIC_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "www.w3.org",
  "dev.azure.com",
  "management.azure.com",
  "graph.microsoft.com",
  "login.microsoftonline.com",
  "learn.microsoft.com",
  "github.com",
  "api.github.com",
]);
/** `SAMPLE_HOSTS`: domains kept for examples and tests, which nobody can own. */
const EXAMPLE_HOST = /(?:^|\.)(?:example\.(?:com|org|net)|example|test|invalid|localhost)$/i;
/** The name in front of these belongs to somebody. */
const RENTED_HOST = new RegExp(
  String.raw`(?<![\w.-])([\w-]+(?:\.[\w-]+)*?)\.(?:${[
    "azurewebsites.net",
    "azurecontainerapps.io",
    "azurecr.io",
    "azconfig.io",
    "azurefd.net",
    "vault.azure.net",
    "documents.azure.com",
    "cloudapp.azure.com",
    "openai.azure.com",
    "postgres.database.azure.com",
    "database.windows.net",
    "servicebus.windows.net",
    "redis.cache.windows.net",
    "search.windows.net",
    "(?:blob|file|queue|table|dfs|web).core.windows.net",
    "onmicrosoft.com",
    "sharepoint.com",
    "ghe.com",
    "amazonaws.com",
    "(?:corp|internal|intranet|lan|local)",
  ]
    .join("|")
    .replaceAll(".", String.raw`\.`)})(?![\w-]|\.\w)`,
  "gi",
);

/** Hosts named after an organisation. Those are looked at as organisations. */
const ORGANISATION_HOST = /\.(?:visualstudio\.com|atlassian\.net)$/i;

type IsSample = (name: string) => boolean;
type Check = [
  kind: string,
  pattern: RegExp,
  /** `carriesSample`: one of the words of a longer name, as in `psql-orders-dev`, is a sample. */
  isFine: (found: RegExpExecArray, isSample: IsSample, carriesSample: IsSample) => boolean,
];

/** The characters beside what was found, "" at an end. */
const beside = ({ 0: whole, index, input }: RegExpExecArray): [before: string, after: string] => [
  input[index - 1] ?? "",
  input[index + whole.length] ?? "",
];

const CHECKS: Check[] = [
  [
    "a mail address",
    /([a-z0-9._%+-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi,
    ([, user, host], isSample) => EXAMPLE_HOST.test(host!) || isSample(host!) || user === "git" || FILE.test(host!),
  ],
  [
    "an id of a tenant or a resource",
    /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,
    ([id], isSample) => FINE_GUID.test(id) || isSample(id),
  ],
  [
    "a folder of somebody's computer",
    /(?:\/Users\/|\/home\/|[A-Za-z]:[\\/]+[Uu][Ss][Ee][Rr][Ss][\\/]+)([^/\\\s"'<>&:;,)]+)/g,
    // `example.com/home/start` is a web address.
    (found, isSample) => /[\p{L}\p{N}]/u.test(beside(found)[0]) || isSample(found[1]!),
  ],
  [
    "an address in a private network",
    /(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})/g,
    (found) => beside(found).some((character) => /[\p{L}\p{N}.]/u.test(character)),
  ],
  [
    "an organisation in an address",
    /(?:dev\.azure\.com\/|ssh\.dev\.azure\.com:v3\/|github\.com[/:])([\w.-]+)|([\w-]+)\.(?:visualstudio\.com|atlassian\.net)/gi,
    ([, name, host], isSample) =>
      isSample((name ?? host)!.replace(/\.+$/, "")) ||
      VENDOR.has((name ?? host)!.toLowerCase()) ||
      (host?.split(/[-_]/).some(isSample) ?? false),
  ],
  ["a host", RENTED_HOST, ([, name], _, carriesSample) => carriesSample(name!)],
  [
    "a host",
    /\b(?:https?|wss?|ssh|ftp|postgres(?:ql)?|redis|amqps?|jdbc:\w+):\/\/(?:[^\s/@"'<>]*@)?([\w-]+(?:\.[\w-]+)+)/gi,
    // A rented one was looked at above.
    ([, host], _, carriesSample) =>
      PUBLIC_HOSTS.has(host!.toLowerCase()) ||
      EXAMPLE_HOST.test(host!) ||
      ORGANISATION_HOST.test(host!) ||
      carriesSample(host!) ||
      [...host!.matchAll(RENTED_HOST)].length > 0,
  ],
  [
    "a ticket key",
    /([A-Z][A-Z0-9]{1,9})-(\d{1,6})/g,
    (found, isSample) => {
      const [, prefix, number] = found;
      const [before, after] = beside(found);
      // `U+FB01-02` is a range of letters and `x-AB-1` the end of something longer.
      if (/[\p{L}\p{N}_+#-]/u.test(before) || /[\p{L}\p{N}_]/u.test(after)) return true;
      return (LICENCES.has(prefix!) && number!.length <= 2) || NORMS.has(prefix!) || isSample(prefix!);
    },
  ],
];

export interface PrivacyOptions {
  samples?: string[];
  /** Words of the private list. The samples do not overrule them: see `wordsBeside`. */
  words?: string[];
}

/** Outlines of icons are full of numbers that look like addresses. */
const OUTLINES = /[^\S\n](?:d|points|transform|viewBox)="[^"\n]*"/g;

export function findPrivate(raw: string, options: PrivacyOptions = {}): Finding[] {
  const samples = new Set([...SAMPLES, ...(options.samples ?? [])].map((sample) => sample.toLowerCase()));
  const isSample: IsSample = (name) => samples.has(name.toLowerCase());
  const carriesSample: IsSample = (name) => name.split(/[^A-Za-z0-9]+/).some(isSample);
  const text = decodeEntities(raw.replace(OUTLINES, " "));
  const found = new Map<string, Finding>();
  const add = (kind: string, at: number) => {
    const place = placeOf(text, at);
    found.set(`${kind} ${place}`, { kind, place });
  };
  for (const [kind, pattern, isFine] of CHECKS) {
    for (const match of text.matchAll(pattern)) if (!isFine(match, isSample, carriesSample)) add(kind, match.index);
  }
  for (const word of options.words ?? []) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped(word)}(?![\\p{L}\\p{N}])`, "giu");
    for (const match of text.matchAll(pattern)) add("a word of the private list", match.index);
  }
  return [...found.values()];
}

/** The last tag that opened before a place in some markup. In a style sheet, or in plain text, there is none. */
function placeOf(text: string, at: number): string {
  let open = text.lastIndexOf("<", at - 1);
  while (open >= 0 && !/[a-z]/i.test(text[open + 1] ?? "")) open = text.lastIndexOf("<", open - 1);
  const tag = open < 0 ? null : /^<([a-z][\w-]*)([^>]*)/i.exec(text.slice(open, open + 500));
  if (!tag) return "its text";
  const name = /\sclass="([^"]*)"/.exec(tag[2]!)?.[1];
  return name ? `<${tag[1]} class="${name}">` : `<${tag[1]}>`;
}

const escaped = (word: string): string => word.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** The private list is a file outside the repository: one word or phrase on a line, `#` before a remark. */
export function readPrivateWords(file: string | undefined): string[] {
  if (!file) return [];
  if (!existsSync(file)) throw new Error("OPENIDEA_PRIVATE_WORDS names a file that is not there");
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

/** The private list without the words the book itself says are made up. */
export function wordsBeside(words: string[], bookSamples: string[]): string[] {
  const made = new Set(bookSamples.map((sample) => sample.toLowerCase()));
  return words.filter((word) => !made.has(word.toLowerCase()));
}
