/**
 * What the quick documentation hover card shows above the documentation: the
 * symbol's kind, the namespace or type that contains it, its signature and its
 * parameters, read from the language server's hover Markdown. Servers differ in
 * how they word a hover, so every part is optional and the card hides what it
 * can't find.
 */
import type { BlameLine } from "@/platform/ipc";

export interface HoverParts {
  /** The first fenced code block: the declaration as the server prints it. */
  signature: string | null;
  /** Its fence's info string (`csharp`, `rust`…), for highlighting. */
  signatureLanguage: string | null;
  /** The Markdown after the signature (summary, remarks, examples). */
  body: string;
}

const FENCE = /^( {0,3})(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n {0,3}\2[ \t]*(?:\n|$)/m;

/** Splits a hover into its signature (the first code block) and the documentation after it. */
export function splitHover(markdown: string): HoverParts {
  const m = FENCE.exec(markdown);
  if (!m) return { signature: null, signatureLanguage: null, body: markdown.trim() };
  const before = markdown.slice(0, m.index).trim();
  const after = markdown.slice(m.index + m[0].length);
  const body = [before, after]
    .map((s) => s.replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, "").trim())
    .filter(Boolean)
    .join("\n\n");
  return { signature: m[4]!.trim() || null, signatureLanguage: m[3]!.trim() || null, body };
}

/** Declaration keywords, the label shown for each. Earlier entries win when a signature has several. */
const KINDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\brecord\s+struct\b/, "record struct"],
  [/\brecord\b/, "record"],
  [/\binterface\b/, "interface"],
  [/\benum\b/, "enum"],
  [/\bstruct\b/, "struct"],
  [/\btrait\b/, "trait"],
  [/\bclass\b/, "class"],
  [/\bdelegate\b/, "delegate"],
  [/\bnamespace\b/, "namespace"],
  [/\b(?:module|mod)\b/, "module"],
  [/\bpackage\b/, "package"],
  [/^\s*type\b/, "type"],
  [/\b(?:fn|func|function|def)\b/, "function"],
  [/\b(?:const|static\s+readonly)\b/, "constant"],
  [/\b(?:let|var|val)\b/, "variable"],
];

/** The kind of the symbol a signature declares, or null when it can't be told. */
export function kindOf(signature: string | null): string | null {
  if (!signature) return null;
  const head = signature.split("\n")[0]!.replace(/\([^)]*\)/g, "()");
  const hit = KINDS.map(([re, label]) => ({ i: head.search(re), label }))
    .filter((k) => k.i >= 0)
    .sort((a, b) => a.i - b.i)[0];
  if (hit) return hit.label;
  return /[A-Za-z_]\w*\s*(?:<[^>]*>)?\s*\(/.test(head) ? "method" : null;
}

const QUALIFIED = /[A-Za-z_][\w]*(?:(?:\.|::)[A-Za-z_][\w]*)+/g;

/** Where a declaration stops naming its symbol: base types, constraints, accessors, a value. */
const AFTER_NAME = /\s(?:where|extends|implements)\s|:\s|[{=]/;

/** The signature up to its parameters, without generics: `bool Dictionary.TryGetValue`. */
function declaredName(signature: string): string {
  let s = signature.replace(/^\([a-z][a-z, ]*\)\s+/, "");
  for (let before = ""; before !== s;) {
    before = s;
    s = s.replace(/<[^<>]*>/g, "");
  }
  const params = s.indexOf("(");
  if (params > 0) s = s.slice(0, params);
  const end = s.search(AFTER_NAME);
  return end > 0 ? s.slice(0, end) : s;
}

/**
 * The containers of the declared symbol, outermost first (`["App", "Features", "Users"]`
 * for `App.Features.Users.CreateUser`): the longest qualified name in what the signature
 * declares, else the documentation's first line when it only says that (`in record App.Users.CreateUser`).
 */
export function containerOf(signature: string | null, body = ""): string[] {
  const pick = (text: string) => {
    const names = (text.match(QUALIFIED) ?? []).map((n) => n.split(/\.|::/));
    return names.sort((a, b) => b.length - a.length)[0] ?? null;
  };
  const first = /^(?:in (?:[a-z]+ ){0,2})?[`*_]*([\w.:]+)[`*_]*$/.exec((body.split("\n")[0] ?? "").trim())?.[1] ?? "";
  const parts = (signature && pick(declaredName(signature))) ?? pick(first);
  return parts ? parts.slice(0, -1) : [];
}

export interface HoverParameter {
  name: string;
  type: string | null;
  /** The default value, as written. */
  value: string | null;
}

/** `->` and `=>` are arrows, not closing generics. */
const isArrow = (s: string, i: number) => s[i - 1] === "-" || s[i - 1] === "=";

/** Splits at top-level commas, ignoring those inside brackets and strings. */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("([{<".includes(c)) depth++;
    else if (")]}".includes(c) || (c === ">" && !isArrow(s, i))) depth--;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

/** The text between the first `(` and its matching `)`, or null. */
function parameterList(signature: string): string | null {
  const open = signature.indexOf("(");
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < signature.length; i++) {
    if (signature[i] === "(") depth++;
    else if (signature[i] === ")" && --depth === 0) return signature.slice(open + 1, i);
  }
  return null;
}

/**
 * The parameters of a signature, in both common shapes: `Type name` (C#, Java, C)
 * and `name: Type` (TypeScript, Rust, Kotlin, Python, Swift). Modifiers before a C#
 * or Java parameter (`this`, `ref`, `final`, attributes) stay part of its type.
 */
export function parametersOf(signature: string | null): HoverParameter[] {
  const list = signature && parameterList(signature);
  if (!list) return [];
  return splitTopLevel(list).flatMap((raw): HoverParameter[] => {
    const eq = splitAt(raw, "=");
    const decl = eq[0]!.trim();
    const value = eq[1]?.trim() || null;
    if (decl === "self" || decl === "&self" || decl === "&mut self" || decl === "this") return [];
    const colon = splitAt(decl, ":");
    if (colon.length === 2 && /^[A-Za-z_$][\w$]*[?!]?$/.test(colon[0]!.trim().replace(/^(?:mut|vararg|\.\.\.)\s*/, "")))
      return [{ name: colon[0]!.trim(), type: colon[1]!.trim() || null, value }];
    const m = /^(.*?)([A-Za-z_$][\w$]*)$/.exec(decl);
    if (!m) return [{ name: decl, type: null, value }];
    return [{ name: m[2]!, type: m[1]!.trim() || null, value }];
  });
}

/** Splits at the first top-level `sep` (outside brackets and generics). */
function splitAt(s: string, sep: string): string[] {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if ("([{<".includes(c)) depth++;
    else if (")]}".includes(c) || (c === ">" && !isArrow(s, i))) depth--;
    else if (c === sep && depth === 0 && s[i + 1] !== sep && s[i - 1] !== sep && s[i + 1] !== ">")
      return [s.slice(0, i), s.slice(i + 1)];
  }
  return [s];
}

export interface HoverCommit {
  commit: string;
  summary: string;
  author: string;
  /** Epoch ms; 0 when unknown. */
  timeMs: number;
}

/** The commits that last touched 0-based lines `from..=to`, latest first, at most `max`. */
export function commitsOf(blame: readonly BlameLine[], from: number, to: number, max = 5): HoverCommit[] {
  const seen = new Map<string, HoverCommit>();
  for (let i = Math.max(0, from); i <= to && i < blame.length; i++) {
    const l = blame[i]!;
    if (/^0+$/.test(l.commit) || seen.has(l.commit)) continue;
    seen.set(l.commit, { commit: l.commit, summary: l.summary, author: l.author, timeMs: l.timeMs ?? 0 });
  }
  return [...seen.values()].sort((a, b) => b.timeMs - a.timeMs).slice(0, max);
}
