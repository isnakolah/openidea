/**
 * A rendered doc comment's parts as elements: what the reader must know, the description, then
 * the details on one grid. The rules are in `renderedDocs.ts`.
 */
import { tx } from "@/platform/i18n";
import { iconMarkupOrFallback } from "@/ui/icons";
import type { DocAlert, RenderedDoc } from "./docRender";

type Section = RenderedDoc["sections"][number];
type Row = Section["rows"][number];

const CLASS = "cm-openidea-renderedDoc";

/** In the order they are shown. */
const ALERTS: Record<DocAlert["kind"], { tone: string; icon: string; label: () => string }> = {
  deprecated: { tone: "warn", icon: "warning", label: () => tx("Deprecated") },
  warning: { tone: "bad", icon: "error", label: () => tx("Warning") },
  experimental: { tone: "info", icon: "info", label: () => tx("Experimental") },
};
const ALERT_ORDER = Object.keys(ALERTS) as Array<DocAlert["kind"]>;

const LABEL_TONES: Record<string, string> = { Returns: "good", Throws: "bad" };
const NAME_SECTIONS = new Set(["Params", "Type params", "Properties"]);

function element(tag: string, className: string, html?: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (html !== undefined) el.innerHTML = html;
  return el;
}

/** Takes the Markdown alerts (`> [!WARNING]`) out of `root`: warnings go first, notes among the details. */
function liftAlerts(root: HTMLElement, alerts: DocAlert[], notes: string[]) {
  for (const quote of root.querySelectorAll<HTMLElement>(":scope > blockquote")) {
    const first = quote.querySelector("p");
    const text = first?.firstChild;
    const marker = /^\s*\[!(WARNING|CAUTION|NOTE)\]\s*/i.exec(text?.nodeValue ?? "");
    if (!first || !text || !marker) continue;
    text.nodeValue = text.nodeValue!.slice(marker[0].length);
    if (!first.textContent!.trim()) first.remove();
    if (marker[1]!.toUpperCase() === "NOTE") notes.push(quote.innerHTML);
    else alerts.push({ kind: "warning", html: quote.innerHTML });
    quote.remove();
  }
}

/** Where the first sentence of `text` ends, or -1. */
function sentenceEnd(text: string): number {
  for (const m of text.matchAll(/[.!?]+(?=\s+[^\sa-z]|\s*$)|[。！？]/g)) {
    if (!/\b(?:e\.g|i\.e|etc|vs)$/i.test(text.slice(0, m.index))) return m.index + m[0].length;
  }
  return -1;
}

/** Wraps the first sentence of `body`; a sentence ends in its text, never inside code or a link. */
function markFirstSentence(body: HTMLElement) {
  const block = body.firstElementChild?.localName === "p" ? body.firstElementChild : body;
  const first = element("span", `${CLASS}First`);
  for (const node of [...block.childNodes]) {
    if (node instanceof Element && /^(?:p|ul|ol|pre|table|blockquote|div)$/.test(node.localName)) break;
    const end = node.nodeType === Node.TEXT_NODE ? sentenceEnd(node.nodeValue ?? "") : -1;
    if (end >= 0) (node as Text).splitText(end);
    first.append(node);
    if (end >= 0) break;
  }
  if (first.hasChildNodes()) block.prepend(first);
}

function alertBlock({ kind, html }: DocAlert): HTMLElement {
  const { tone, label } = ALERTS[kind];
  const block = element("div", `${CLASS}Must ${CLASS}Must-${tone}`);
  block.dataset.kind = kind;
  const body = element("div", `${CLASS}MustBody`);
  const title = element("div", `${CLASS}Kind ${CLASS}-${tone}`);
  title.textContent = label();
  const text = element("div", `${CLASS}Text`, html);
  markFirstSentence(text);
  body.append(title, text);
  block.append(body);
  return block;
}

/** Draws the icons, which are not part of the content a plugin may translate. */
export function addAlertIcons(root: ParentNode) {
  for (const block of root.querySelectorAll<HTMLElement>(`.${CLASS}Must[data-kind]`)) {
    const alert = ALERTS[block.dataset.kind as DocAlert["kind"]];
    if (alert && !block.querySelector(":scope > svg"))
      block.insertAdjacentHTML("afterbegin", iconMarkupOrFallback(alert.icon));
  }
}

/** What `code` is, by the colour of its text. */
function codeKind(text: string, names: ReadonlySet<string>): string | null {
  if (names.has(text)) return "name";
  if (/^(?:null|true|false|None|undefined|nil)$/.test(text)) return "keyword";
  if (/^[-+]?(?:0x[\da-f_]+|\d[\d_]*(?:\.\d+)?(?:e[-+]?\d+)?[a-z%]{0,3})$/i.test(text)) return "number";
  return /^(["'`])[^]*\1$/.test(text) && text.length > 1 ? "string" : null;
}

function colourCode(root: HTMLElement, names: ReadonlySet<string>) {
  for (const code of root.querySelectorAll("code")) {
    if (code.className || code.closest("pre, a")) continue;
    const kind = codeKind((code.textContent ?? "").trim(), names);
    if (kind) code.className = `${CLASS}-${kind}`;
  }
}

function nameKind(title: string, name: string): string {
  if (NAME_SECTIONS.has(title)) return "name";
  if (title === "Throws") return "number";
  if (title === "Responses") return ({ 2: "good", 4: "warn", 5: "bad" } as Record<string, string>)[name[0]!] ?? "plain";
  return "plain";
}

function valueOf(row: Row): HTMLElement {
  const value = element("dd", `${CLASS}Text`, row.html);
  if (row.type !== null) {
    const type = element("code", "cm-openidea-docType");
    type.textContent = row.type;
    const block = value.firstElementChild?.localName === "p" ? value.firstElementChild : value;
    block.prepend(type, " ");
  }
  return value;
}

/** Short references go on one line, separated by commas; null when one of them is a sentence. */
function referenceLine(rows: Row[]): HTMLElement | null {
  const values = rows.map(valueOf);
  if (values.some((v) => v.childElementCount > 1 || /[.!?。]\s*$/.test(v.textContent ?? ""))) return null;
  const line = element("dd", `${CLASS}Text ${CLASS}Wide`);
  values.forEach((value, i) => {
    if (i) line.append(", ");
    const only = value.firstElementChild;
    line.append(...(only?.localName === "p" ? only : value).childNodes);
  });
  return line;
}

function facts(section: Section): HTMLElement {
  const grid = element("dl", `${CLASS}Facts`);
  const tone = section.translate ? LABEL_TONES[section.title] : undefined;
  const label = element("dt", `${CLASS}Label${tone ? ` ${CLASS}-${tone}` : ""}`);
  // Translated, unless it is a tag as written (`@hide`).
  label.textContent = section.translate ? tx(section.title) : section.title;
  grid.append(label);
  const line = section.title === "See also" && section.rows.length > 1 ? referenceLine(section.rows) : null;
  if (line) {
    grid.append(line);
    return grid;
  }
  for (const row of section.rows) {
    const value = valueOf(row);
    if (row.name === null) value.classList.add(`${CLASS}Wide`);
    else {
      const name = element("dt", `${CLASS}Name`);
      const code = element("code", `${CLASS}-${nameKind(section.title, row.name)}`);
      code.textContent = row.name;
      const href = row.href;
      if (href) {
        const link = document.createElement("a");
        link.setAttribute("href", href);
        link.append(code);
        name.append(link);
      } else name.append(code);
      grid.append(name);
    }
    grid.append(value);
  }
  return grid;
}

/** Gives each table its own surface, and drops a header row with nothing in it. */
function frameTables(root: HTMLElement) {
  for (const table of root.querySelectorAll("table")) {
    const head = table.tHead;
    if (head && !head.textContent!.trim()) head.remove();
    const sheet = element("div", `${CLASS}Sheet`);
    table.replaceWith(sheet);
    sheet.append(table);
  }
}

export function docContent(doc: RenderedDoc): HTMLElement {
  const content = document.createElement("div");
  const alerts = [...(doc.alerts ?? [])];
  const notes: string[] = [];
  const title = doc.summary ? element("div", `${CLASS}Summary`, doc.summary) : null;
  const body = element("div", `${CLASS}Body`, doc.description);
  const remarks = element("div", `${CLASS}Body`, doc.remarks ?? "");
  for (const part of [title, body, remarks]) if (part) liftAlerts(part, alerts, notes);

  if (title?.hasChildNodes()) content.append(title);
  if (alerts.length) {
    const know = element("div", `${CLASS}Know`);
    alerts.sort((a, b) => ALERT_ORDER.indexOf(a.kind) - ALERT_ORDER.indexOf(b.kind));
    know.append(...alerts.map(alertBlock));
    content.append(know);
  }
  if (body.textContent!.trim()) content.append(body);
  if (remarks.textContent!.trim()) {
    const heading = element("div", `${CLASS}Heading`);
    heading.textContent = tx("Remarks");
    content.append(heading, remarks);
  }

  const sections = [...doc.sections];
  if (notes.length) {
    const rows = notes.map((html) => ({ name: null, type: null, html }));
    const at = sections.findIndex((s) => s.translate && s.title === "Note");
    if (at >= 0) sections[at] = { ...sections[at]!, rows: [...rows, ...sections[at]!.rows] };
    else {
      const after = sections.findIndex((s) => !s.translate || ["Since", "See also"].includes(s.title));
      sections.splice(after < 0 ? sections.length : after, 0, { title: "Note", translate: true, rows });
    }
  }
  content.append(...sections.map(facts));

  // `[limit=10]` is how JSDoc writes an optional `limit`.
  const names = new Set(doc.names);
  for (const section of sections)
    if (NAME_SECTIONS.has(section.title))
      for (const { name } of section.rows) if (name) names.add(name.replace(/^\[([^\]=]+).*$/, "$1"));
  colourCode(content, names);
  for (const heading of content.querySelectorAll("h1, h2, h3, h4, h5, h6")) heading.classList.add(`${CLASS}Heading`);
  frameTables(content);
  return content;
}
