/**
 * What the hover card's problem slot shows of a diagnostic's message: the quoted
 * code in it as code, and for a type mismatch the two types as labelled blocks
 * (From / To, Expected / Found) with the type arguments one lacks marked. Servers
 * word messages differently, so anything unrecognised stays plain text.
 */

export type MessagePart = { kind: "text"; text: string } | { kind: "code"; text: string };

export interface TypeMismatch {
  /** The sentence without the types: "Cannot implicitly convert type". */
  title: string;
  from: { label: string; type: string };
  to: { label: string; type: string };
}

/** C# (CS0029, CS0266), TypeScript (TS2322, TS2345) and Rust (E0308) wordings. */
const MISMATCHES: ReadonlyArray<{ re: RegExp; title: (m: RegExpExecArray) => string; labels: [string, string] }> = [
  {
    re: /^(Cannot implicitly convert type) '(.+)' to '(.+?)'(?:\.|\. .*)?$/s,
    title: (m) => m[1]!,
    labels: ["From", "To"],
  },
  {
    re: /^(Argument of type) '(.+)' is not assignable to parameter of type '(.+?)'\.?$/s,
    title: () => "Argument is not assignable to parameter",
    labels: ["Argument", "Parameter"],
  },
  {
    re: /^(Type) '(.+)' is not assignable to type '(.+?)'\.?$/s,
    title: () => "Type is not assignable",
    labels: ["From", "To"],
  },
  {
    re: /^(mismatched types)?[^`]*expected `(.+?)`, found `(.+?)`/s,
    title: (m) => m[1] ?? "Mismatched types",
    labels: ["Expected", "Found"],
  },
];

export function typeMismatch(message: string): TypeMismatch | null {
  // rust-analyzer puts "expected …, found …" on the line under "mismatched types".
  const first = message.trim().replace(/\s*\n\s*/g, " ");
  for (const { re, title, labels } of MISMATCHES) {
    const m = re.exec(first);
    if (m) return { title: title(m), from: { label: labels[0], type: m[2]! }, to: { label: labels[1], type: m[3]! } };
  }
  return null;
}

/** Splits a message into prose and the code it quotes ('x', `x`, or "x" around code-like text). */
export function messageParts(message: string): MessagePart[] {
  const parts: MessagePart[] = [];
  const re = /'([^'\n]+)'|`([^`\n]+)`/g;
  let at = 0;
  for (let m = re.exec(message); m; m = re.exec(message)) {
    const code = (m[1] ?? m[2])!;
    // An apostrophe in prose ("can't … isn't") is not a quote.
    if (m[1] !== undefined && /\w/.test(message[m.index - 1] ?? "")) continue;
    if (m.index > at) parts.push({ kind: "text", text: message.slice(at, m.index) });
    parts.push({ kind: "code", text: code });
    at = m.index + m[0].length;
  }
  if (at < message.length) parts.push({ kind: "text", text: message.slice(at) });
  return parts;
}

const QUALIFIED = /\b(?:[A-Za-z_][\w]*(?:\.|::))+([A-Za-z_][\w]*)/g;

/** `VerticalSlice.Kernel.Errors<VerticalSlice.Api.X>` → `Errors<X>`: each qualified name's last segment. */
export function shortTypeNames(type: string): string {
  return type.replace(QUALIFIED, (_, last: string) => last);
}

/** The qualified names in a type, by their short name, for the full name on hover. */
export function qualifiedNames(type: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of type.matchAll(QUALIFIED)) if (!out.has(m[1]!)) out.set(m[1]!, m[0]);
  return out;
}

/** The top-level generic arguments of `Name<A, B<C>>?` (`["A", "B<C>"]`), or `[]`. */
export function typeArguments(type: string): string[] {
  const open = type.indexOf("<");
  const close = type.lastIndexOf(">");
  if (open < 0 || close < open) return [];
  const inner = type.slice(open + 1, close);
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "<" || c === "(" || c === "[") depth++;
    else if (c === ">" || c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(inner.slice(start).trim());
  return out.filter(Boolean);
}

/** The arguments of `to` that `from` lacks, compared by short name. */
export function missingArguments(from: string, to: string): Set<string> {
  const have = new Set(typeArguments(from).map(shortTypeNames));
  return new Set(
    typeArguments(to)
      .map(shortTypeNames)
      .filter((a) => !have.has(a)),
  );
}

/**
 * A type laid out for reading: on one line when it fits in `width` characters, else its
 * top-level generic arguments one per line, indented, never broken inside a name.
 */
export function layoutType(type: string, width = 56): string {
  const args = typeArguments(type);
  if (type.length <= width || args.length < 2) return type;
  const open = type.indexOf("<");
  const close = type.lastIndexOf(">");
  return `${type.slice(0, open + 1)}\n${args.map((a) => `    ${a}`).join(",\n")}\n${type.slice(close)}`;
}

/**
 * Where a diagnostic code is documented: the server's own link first, else the
 * known rule catalogues by producer. Null when there is no page to open.
 */
export function ruleDocUrl(source: string | null, code: string | null, href?: string | null): string | null {
  if (href) return href;
  if (!code) return null;
  const c = code.trim();
  const src = (source ?? "").toLowerCase();
  if (/^CS\d{4}$/i.test(c)) return `https://learn.microsoft.com/dotnet/csharp/misc/${c.toLowerCase()}`;
  if (/^IDE\d{4}$/i.test(c))
    return `https://learn.microsoft.com/dotnet/fundamentals/code-analysis/style-rules/${c.toLowerCase()}`;
  if (/^CA\d{4}$/i.test(c))
    return `https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/${c.toLowerCase()}`;
  if (/^E\d{4}$/.test(c) && (src.includes("rust") || !src)) return `https://doc.rust-lang.org/error_codes/${c}.html`;
  if (src.includes("clippy") || /^clippy::/.test(c))
    return `https://rust-lang.github.io/rust-clippy/master/index.html#${c.replace(/^clippy::/, "")}`;
  if (src === "eslint" && /^[\w-]+$/.test(c)) return `https://eslint.org/docs/latest/rules/${c}`;
  if (src === "ruff" && /^[A-Z]+\d+$/.test(c)) return `https://docs.astral.sh/ruff/rules/#${c}`;
  if (src.includes("pyright") && /^report\w+$/.test(c))
    return `https://microsoft.github.io/pyright/#/configuration?id=${c.toLowerCase()}`;
  return null;
}
