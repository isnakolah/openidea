/**
 * Reads one canvas board (`*.dc.html`) as text. Nothing is run here, so Node can plan the states of a board
 * before a browser draws them.
 */

/** One entry of `data-props`. Only those with options, and plain yes or no ones, make states. */
export interface Switch {
  editor?: string | null;
  options?: unknown[];
  default?: unknown;
}

export interface Board {
  name: string;
  title: string;
  /** The style sheets of the `<helmet>`, in order. */
  css: string[];
  template: string;
  logic: string;
  switches: Record<string, Switch>;
  /** `$preview`: the size the board asks for. */
  size: { width: number; height: number } | null;
}

const EXTENSION = ".dc.html";

export const boardName = (file: string): string => file.slice(0, -EXTENSION.length);
export const boardFile = (name: string): string => name + EXTENSION;
export const isBoardFile = (file: string): boolean => file.endsWith(EXTENSION);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, decimal?: string, name?: string) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (decimal) return String.fromCodePoint(Number(decimal));
    return ENTITIES[name ?? ""] ?? all;
  });
}

export function readBoard(name: string, source: string): Board {
  const open = source.indexOf("<x-dc>");
  const close = source.lastIndexOf("</x-dc>");
  if (open < 0 || close < open) throw new Error(`${name}: there is no <x-dc> block, so this is not a board`);

  let template = source.slice(open + "<x-dc>".length, close);
  const css: string[] = [];
  const takeStyles = (markup: string): string =>
    markup.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_, text: string) => {
      css.push(text);
      return "";
    });
  // What else stands in the helmet are links to fonts, which the book has itself.
  template = template.replace(/<helmet>([\s\S]*?)<\/helmet>/, (_, helmet: string) => {
    takeStyles(helmet);
    return "";
  });
  template = takeStyles(template);

  const script = /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/i.exec(source.slice(close));
  const { $preview, ...switches } = readProps(name, script?.[1] ?? "");
  return {
    name,
    title: decodeEntities(/<title>([\s\S]*?)<\/title>/i.exec(source.slice(0, open))?.[1] ?? "").trim(),
    css,
    template: template.trim(),
    logic: script?.[2] ?? "",
    switches: switches as Record<string, Switch>,
    size: sizeOf($preview),
  };
}

function readProps(name: string, attributes: string): Record<string, unknown> {
  const found = /\bdata-props=(?:'([^']*)'|"([^"]*)")/.exec(attributes);
  if (!found) return {};
  try {
    return JSON.parse(decodeEntities(found[1] ?? found[2] ?? "")) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`${name}: its data-props can't be read`, { cause: error });
  }
}

function sizeOf(preview: unknown): Board["size"] {
  const { width, height } = (preview ?? {}) as { width?: unknown; height?: unknown };
  return typeof width === "number" && typeof height === "number" ? { width, height } : null;
}

/** The boards a board places inside itself. */
export function importsOf(board: Board): string[] {
  return [...board.template.matchAll(/<dc-import\b[^>]*?\sname="([^"{]+)"/g)].map((found) => found[1]!);
}

/**
 * A board that only shows another one: its name, and the values it gives as plain text. Null for any other board.
 * What it passes on from its own switches (`theme="{{theme}}"`) is not among them.
 */
export function wrappedBoard(board: Board): { name: string; props: Record<string, string> } | null {
  const tags = [...board.template.matchAll(/<dc-import\b((?:[^>"]|"[^"]*")*)>/g)];
  const text = board.template.replace(/<[^>]*>/g, "").trim();
  if (tags.length !== 1 || text) return null;
  const props: Record<string, string> = {};
  let name = "";
  for (const [, key, value] of tags[0]![1]!.matchAll(/([\w-]+)="([^"]*)"/g)) {
    if (key === "name") name = value!;
    else if (!key!.startsWith("hint-") && !value!.includes("{{")) props[key!] = decodeEntities(value!);
  }
  return name ? { name, props } : null;
}
