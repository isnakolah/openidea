/** Titles that stand beside the name of what they are the title of. */

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `title` without the name that already stands beside it: "CRT-733: Refuse orders",
 * "Refuse orders (CRT-733)". Empty when the title is the name alone.
 */
export function withoutName(name: string, title: string): string {
  // "#1" can be the first word of a title.
  if (!name || name.startsWith("#") || !title.toLowerCase().includes(name.toLowerCase())) return title;
  const it = escaped(name);
  return title
    .replace(new RegExp(`^\\s*(?:\\[${it}\\]|\\(${it}\\)|${it}(?=$|[\\s:–—]))[\\s:–—-]*`, "i"), "")
    .replace(new RegExp(`\\s*(?:\\[${it}\\]|\\(${it}\\))\\s*$`, "i"), "");
}
