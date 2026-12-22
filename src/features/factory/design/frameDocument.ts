/**
 * The document of a design frame. Agents write these files, so a frame can only draw: the
 * sandbox runs no script and gives it no origin, its own policy loads nothing from anywhere, and
 * whatever could leave the page (links, forms, refreshes, nested pages) is taken out first.
 */

/** Every permission withheld: no scripts, forms, popups, navigation of the window or origin. */
export const FRAME_SANDBOX = "";

export const FRAME_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";

const REMOVED = "script, iframe, frame, object, embed, portal, base, link, meta[http-equiv], noscript, template";
const LINKS = ["href", "xlink:href", "src", "action", "formaction", "ping", "srcset", "poster", "data", "background"];

const stays = (name: string, value: string) =>
  name === "href" || name === "xlink:href"
    ? value.startsWith("#") || value.startsWith("data:image/")
    : name === "src" || name === "poster" || name === "background"
      ? value.startsWith("data:")
      : false;

export function frameDocument(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of doc.querySelectorAll(REMOVED)) el.remove();
  for (const el of doc.querySelectorAll("*"))
    for (const { name, value } of [...el.attributes])
      if (name.startsWith("on") || (LINKS.includes(name) && !stays(name, value.trim()))) el.removeAttribute(name);
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = FRAME_POLICY;
  doc.head.prepend(policy);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

/** A picture kept as a file, drawn as an image: an SVG drawn this way runs nothing either. */
export function pictureUrl(file: { mime: string; text: string | null; base64: string | null }): string | null {
  if (file.base64 !== null && file.mime.startsWith("image/")) return `data:${file.mime};base64,${file.base64}`;
  const text = file.text?.trimStart() ?? "";
  if (file.mime === "image/svg+xml" || /^(<\?xml[^>]*>\s*)?<svg[\s>]/.test(text))
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  return null;
}
