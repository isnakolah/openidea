/**
 * The styles of a board as text. The browser is only asked which selectors find something: what it writes back itself
 * loses values where a short form with a `var()` is followed by one of its parts (`border`, then `border-left`).
 */

export type Rule = StyleRule | GroupRule;
interface StyleRule {
  selectors: string[];
  /** What stands between the braces. */
  body: string;
}
interface GroupRule {
  /** `@media (max-width: 1240px)` */
  prelude: string;
  rules: Rule[];
}

/** What a drawing uses, as the browser answered. */
export interface Used {
  selectors: ReadonlySet<string>;
  /** Conditions of `@media` that hold at the size of the drawing. */
  media: ReadonlySet<string>;
}

const GROUPS = /^@(?:media|supports|container|layer|scope)\b/;
/** A board has no other state of its own than what its markup says. */
const REDUCED = /^\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/;
const MOVING = /^\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)$/;

export function parseCss(css: string): Rule[] {
  const rules: Rule[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  let from = 0;
  while (from < text.length) {
    const end = scan(text, from, "{;}");
    if (end >= text.length) break;
    const head = text.slice(from, end).trim();
    // `@import …;` and a stray brace: nothing a still drawing needs.
    if (text[end] !== "{") {
      from = end + 1;
      continue;
    }
    const close = blockEnd(text, end);
    const body = text.slice(end + 1, close).trim();
    from = close + 1;
    if (GROUPS.test(head)) rules.push({ prelude: head.replace(/\s+/g, " "), rules: parseCss(body) });
    else if (head && !head.startsWith("@") && body) rules.push({ selectors: selectorsIn(head), body });
    // Left out: motion, since a drawing is still, and fonts, since the book has its own.
  }
  return rules;
}

/** The first of `stops` from `from` on that is in no quotes and no brackets, or the end of the text. */
function scan(text: string, from: number, stops: string): number {
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    const letter = text[at]!;
    if (letter === "\\") at++;
    else if (letter === '"' || letter === "'") at = quoteEnd(text, at);
    else if (depth === 0 && stops.includes(letter)) return at;
    else if (letter === "(" || letter === "[") depth++;
    else if (letter === ")" || letter === "]") depth = Math.max(0, depth - 1);
  }
  return text.length;
}

function quoteEnd(text: string, from: number): number {
  for (let at = from + 1; at < text.length; at++) {
    if (text[at] === "\\") at++;
    else if (text[at] === text[from]) return at;
  }
  return text.length;
}

function blockEnd(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at = scan(text, at + 1, "{}")) {
    depth += text[at] === "{" ? 1 : -1;
    if (depth === 0) return at;
  }
  return text.length;
}

function pieces(text: string, separator: string): string[] {
  const found: string[] = [];
  for (let from = 0; from <= text.length;) {
    const end = scan(text, from, separator);
    const piece = text.slice(from, end).trim();
    if (piece) found.push(piece);
    from = end + 1;
  }
  return found;
}

/** Focus is written the way a still drawing can show it: the cut puts `data-shown` on what has it. */
const selectorsIn = (head: string): string[] =>
  pieces(head.replace(/\s+/g, " "), ",").map((selector) =>
    selector.replace(/:(focus-visible|focus-within|focus)(?![\w-])/g, '[data-shown~="$1"]'),
  );

const isGroup = (rule: Rule): rule is GroupRule => "prelude" in rule;
const mediaOf = (rule: GroupRule): string | null => /^@media\s*(.*)$/.exec(rule.prelude)?.[1] ?? null;

/** Everything the browser has to be asked about some rules. */
export function questionsOf(rules: Rule[]): { selectors: string[]; media: string[] } {
  const selectors = new Set<string>();
  const media = new Set<string>();
  const visit = (list: Rule[]) => {
    for (const rule of list) {
      if (!isGroup(rule)) for (const selector of rule.selectors) selectors.add(selector);
      else {
        const condition = mediaOf(rule);
        if (condition) media.add(condition);
        visit(rule.rules);
      }
    }
  };
  visit(rules);
  return { selectors: [...selectors], media: [...media] };
}

/** The selector without the parts that are never elements: `.a > ::before` asks for `.a > *`. */
export function elementOf(selector: string): string {
  return (
    selector
      .replace(/::[\w-]+(?:\([^()]*\))?|:(?:before|after|first-line|first-letter)(?![\w-])/g, "")
      .replace(/(^|[\s>+~])$/, "$1*")
      .trim() || "*"
  );
}

/** Which of the questions a drawing answers with yes. Runs in the page. */
export function answersOf(
  questions: { selectors: string[]; media: string[] },
  drawing: Document,
  holds: (condition: string) => boolean,
): { selectors: string[]; media: string[] } {
  const finds = (selector: string) => {
    try {
      return drawing.querySelector(elementOf(selector)) !== null;
    } catch {
      // Another browser's own (`::-moz-…`), or a mistake: this browser would not have used it either.
      return false;
    }
  };
  return { selectors: questions.selectors.filter(finds), media: questions.media.filter(holds) };
}

/** Only what is used, with lists of selectors cut to those that are. */
export function cutRules(rules: Rule[], used: Used): Rule[] {
  return rules.flatMap((rule): Rule[] => {
    if (!isGroup(rule)) {
      const selectors = rule.selectors.filter((selector) => used.selectors.has(selector));
      return selectors.length ? [{ ...rule, selectors }] : [];
    }
    const condition = mediaOf(rule);
    if (condition && (MOVING.test(condition) || !(REDUCED.test(condition) || used.media.has(condition)))) return [];
    const inner = cutRules(rule.rules, used);
    // Still for everybody, whatever the reader's own computer prefers.
    if (condition && REDUCED.test(condition)) return inner;
    return inner.length ? [{ ...rule, rules: inner }] : [];
  });
}

/**
 * Shares out the styles of a page: what all its drawings start with goes to the page, the rest to each drawing. Only a
 * common start can move, since a rule that comes earlier than it did could lose against one it used to beat.
 */
export function shareStyles(drawings: { rules: Rule[]; used: Used }[]): { page: string; own: string[] } {
  const anyone: Used = {
    selectors: new Set(drawings.flatMap(({ used }) => [...used.selectors])),
    media: new Set(drawings.flatMap(({ used }) => [...used.media])),
  };
  const all = drawings.map(({ rules }) => withoutTwins(cutRules(rules, anyone)));
  const texts = all.map((rules) => rules.map((rule) => writeRules([rule])));
  let common = 0;
  // One drawing alone shares nothing, yet its page file is the better place: that is what a Builder reads.
  while (texts.length && texts.every((text) => common < text.length && text[common] === texts[0]![common])) common++;
  return {
    page: writeRules(all[0]?.slice(0, common) ?? []),
    own: all.map((rules, index) => writeRules(cutRules(rules.slice(common), drawings[index]!.used))),
  };
}

/** Boards inside boards bring the same sheet again. Of two equal rules only the later one counts. */
function withoutTwins(rules: Rule[]): Rule[] {
  const last = new Map(rules.map((rule, index) => [writeRules([rule]), index]));
  return rules.filter((rule, index) => last.get(writeRules([rule])) === index);
}

export function writeRules(rules: Rule[], indent = ""): string {
  return rules
    .map((rule) => {
      const inside = isGroup(rule)
        ? writeRules(rule.rules, `${indent}  `)
        : declarationsOf(rule.body)
            .map((declaration) => `${indent}  ${declaration};\n`)
            .join("");
      return `${indent}${isGroup(rule) ? rule.prelude : rule.selectors.join(`,\n${indent}`)} {\n${inside}${indent}}\n`;
    })
    .join("");
}

const declarationsOf = (body: string): string[] =>
  pieces(body, ";").map((declaration) => {
    const colon = declaration.indexOf(":");
    if (colon < 0) return declaration;
    const [property, value] = [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()];
    return `${property}: ${NAMES_FONTS.test(property) ? fontsOf(value) : value}`;
  });

/** Families also stand in custom properties: `--mono`. */
const NAMES_FONTS = /^(?:font|font-family|--[\w-]+)$/;
const FAMILIES: Record<string, string> = {
  Inter: "Inter Variable",
  "JetBrains Mono": "JetBrains Mono Variable",
  "Source Serif": "Georgia",
};

/** The families of the web by the names the book has for them. Without quotes, so it fits in an attribute too. */
export function fontsOf(value: string): string {
  return value.replace(
    /("|'|&quot;|&#39;|)(?<![\w-])(Inter|JetBrains Mono|Source Serif)(?: 4| Pro)?(?![\w-]| \w)\1/g,
    (_, _quote: string, family: string) => FAMILIES[family]!,
  );
}

/** The same for what stands in the markup itself. */
export const fontsInMarkup = (html: string): string =>
  html
    .replace(/(\sfont-family=")([^"]*)/g, (_, before: string, value: string) => before + fontsOf(value))
    .replace(/\sstyle="[^"]*"/g, (style) =>
      style.replace(/(?<![\w-])(?:font|font-family|--[\w-]+)\s*:(?:&#?\w+;|[^;&])*/g, fontsOf),
    );
