// Written by `pnpm gen:capture` from capture/. Change it there.
(() => {
/**
 * What the capture and the converter do inside a page: wait until it stands still, cut a part of it out as one
 * still drawing, and read its styles.
 *
 * No imports: `inpageScript` in `inpage-script.ts` puts this file into any page as it is.
 */

                             
                                                                                                
               
                 
 

                             
                                   
               
                         
 

                          
                                                            
               
                                  
              
 

                           
                                                                                                
                 
              
                         
 

                             
                                                        
                                          
                                                                                   
                   
     
                                                                                                                  
                                                                                                            
     
                  
 

/** How far outside its scrolled box, or the frame, a thing may be and still be drawn. */
const REACH = 200;
const SVG = "http://www.w3.org/2000/svg";
/** Styles the capture itself puts in the page. They are never part of a drawing. */
const OURS = "data-capture";

// ---------------------------------------------------------------------------------------------
// Standing still

const SPINS = 2000;
/** How long an unseen page waits for a frame, in milliseconds. */
const FRAME = 50;
const SPINNERS = '[aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), [data-spinner]';

/**
 * Waits for the fonts, for spinners that leave, and for two frames without a change to the page. A spinner that
 * is still there after two seconds belongs to the screen, and is answered so somebody can look whether it does.
 * With `loading` nobody waits for spinners at all. A page `unseen` may get no frames: a timer stands in for them.
 */
async function settle({ most = 5000, loading = false, unseen = false } = {})                         {
  const began = performance.now();
  const until = began + most;
  let changed = true;
  let last = "";
  const watch = new MutationObserver((seen) => {
    const first = seen.find((one) => !(one.target           ).closest?.("[aria-live]"));
    if (!first) return;
    changed = true;
    last = nameOf(first.target);
  });
  watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const frame = () =>
    new Promise((done) => {
      requestAnimationFrame(done);
      if (unseen) setTimeout(done, FRAME);
    });
  try {
    await (unseen ? Promise.race([document.fonts?.ready, pause(most)]) : document.fonts?.ready);
    for (let still = 0; still < 2;) {
      changed = false;
      // oxlint-disable-next-line no-await-in-loop -- counts one still frame after the other
      await frame();
      // oxlint-disable-next-line no-await-in-loop -- the frame’s own changes first
      await Promise.resolve();
      const waits = !loading && performance.now() - began < SPINS && shownSpinner() !== undefined;
      still = changed || waits ? 0 : still + 1;
      if (still < 2 && performance.now() > until) {
        throw new Error(`it does not stand still: ${last || "the page"} keeps changing`);
      }
    }
    const spinner = shownSpinner();
    return spinner ? nameOf(spinner) : null;
  } finally {
    watch.disconnect();
  }
}

const pause = (ms        ) => new Promise((done) => setTimeout(done, ms));

const shownSpinner = () => [...document.querySelectorAll(SPINNERS)].find(isShown);

function nameOf(node      )         {
  const el = node instanceof Element ? node : node.parentElement;
  if (!el) return "the page";
  const cls = el.getAttribute("class")?.split(" ")[0];
  return `<${el.localName}${cls ? ` class="${cls}"` : ""}>`;
}

// ---------------------------------------------------------------------------------------------
// Rules

                     
                      
                             
 

const isOurs = (sheet               ) => (sheet.ownerNode                  )?.hasAttribute?.(OURS) ?? false;

function sheets()                  {
  return [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])].filter((sheet) => !isOurs(sheet));
}

/** A sheet of another address does not say its rules. */
function rulesOf(from                           )            {
  try {
    return [...from.cssRules];
  } catch {
    return [];
  }
}

function styleRules(from           , out              = [])              {
  for (const rule of from) {
    if ("selectorText" in rule) {
      const { selectorText, style } = rule                ;
      out.push({ selectors: splitTop(selectorText, ","), style });
    }
    if ("cssRules" in rule && !("name" in rule && "appendRule" in rule)) {
      styleRules(rulesOf(rule                   ), out);
    }
  }
  return out;
}

/** Splits at any character of `at` outside brackets and quotes: `:is(a, b), c` is two selectors. */
function splitTop(text        , at        )           {
  const parts           = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ;
    if (c === "\\") i++;
    else if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && at.includes(c)) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

/** A selector the browser of the day cannot ask for matches nothing. */
function matches(el         , selector        )          {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

/** Attributes some selector asks for. The others say nothing about how a thing looks. */
function askedAttributes(rules             )              {
  const asked = new Set        ();
  for (const { selectors } of rules)
    for (const selector of selectors)
      for (const [, name] of selector.matchAll(/\[\s*([a-zA-Z][\w-]*)/g)) asked.add(name .toLowerCase());
  return asked;
}

function askedIds(rules             )              {
  const asked = new Set        ();
  for (const { selectors } of rules)
    for (const selector of selectors)
      for (const [, id] of selector.replace(/\[[^\]]*\]/g, "").matchAll(/#([\w-]+)/g)) asked.add(id );
  return asked;
}

// ---------------------------------------------------------------------------------------------
// The editor's own classes

const EDITOR_CLASS = /ͼ[\w]+/g;

/** 24 bits of FNV-1a, as six hex digits. */
function hash6(text        )         {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return ((h ^ (h >>> 24)) & 0xffffff).toString(16).padStart(6, "0");
}

/**
 * CodeMirror's own three classes, each by a rule it always has. Parts of an app add rules to them as they load, so
 * their rules are not the same from one time to the next.
 */
const EDITOR_BASE                                 = [
  ["cm__base", /^\.ͼ \.cm-scroller \{[^}]*align-items: flex-start !important/],
  ["cm__light", /^\.ͼ \.cm-content \{ caret-color: black/],
  ["cm__dark", /^\.ͼ \.cm-content \{ caret-color: white/],
];

/**
 * The editor numbers its classes in the order it made them, so `ͼ1` is another one next time. A class is
 * called after its rules instead.
 */
function editorNames()                      {
  const said = new Map                  ();
  for (const sheet of sheets()) {
    for (const rule of rulesOf(sheet)) {
      if (!rule.cssText.includes("ͼ")) continue;
      const plain = rule.cssText.replace(EDITOR_CLASS, "ͼ");
      for (const name of new Set(rule.cssText.match(EDITOR_CLASS))) {
        const others = said.get(name);
        if (others) others.push(plain);
        else said.set(name, [plain]);
      }
    }
  }
  const taken = new Map                ();
  const names = new Map                ();
  for (const [name, rules] of said) {
    const base = EDITOR_BASE.find(([, own]) => rules.some((rule) => own.test(rule)));
    if (base) {
      names.set(name, base[0]);
      continue;
    }
    const text = rules.join("\n");
    let hex = hash6(text);
    for (let more = 1; taken.has(hex) && taken.get(hex) !== text; more++) hex = hash6(`${text}${more}`);
    taken.set(hex, text);
    names.set(name, `cm__${hex}`);
  }
  return names;
}

const renamed = (text        , names                     ) =>
  text.replace(EDITOR_CLASS, (name) => names.get(name) ?? name);

// ---------------------------------------------------------------------------------------------
// Pictures

const ENDINGS                         = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

function picture(type        , base64        )                    {
  const ending = ENDINGS[type.split(";")[0] .trim().toLowerCase()];
  if (!ending || !base64) return null;
  return { name: `${hash6(base64)}${hash6(`${base64.length}${base64}`)}.${ending}`, base64 };
}

function fromData(address        )                    {
  const [, type = "", encoded, body = ""] = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(address) ?? [];
  if (encoded) return picture(type, body.trim());
  const bytes = new TextEncoder().encode(decodeURIComponent(body));
  return picture(type, btoa(String.fromCharCode(...bytes)));
}

/** A picture of the page itself. One of another address is not taken: nothing outside enters a drawing. */
function read(address        , base = document.baseURI)                    {
  if (address.startsWith("data:")) return fromData(address);
  const answer = load(address, base);
  return answer && picture(answer.type, btoa(answer.bytes));
}

/** What the page's own address answers, one character per byte. The cut is made in one go, so nothing can change meanwhile. */
function load(address        , base = document.baseURI)                                         {
  try {
    const { href, origin } = new URL(address, base);
    if (!address.startsWith("blob:") && origin !== location.origin) return null;
    const ask = new XMLHttpRequest();
    ask.open("GET", href, false);
    ask.overrideMimeType("text/plain; charset=x-user-defined");
    ask.send();
    // A blob answers 200 as well, and an old one of a page 0.
    if (ask.status >= 400) return null;
    let bytes = "";
    for (let i = 0; i < ask.responseText.length; i++)
      bytes += String.fromCharCode(ask.responseText.charCodeAt(i) & 0xff);
    return { type: ask.getResponseHeader("content-type") ?? "", bytes };
  } catch {
    // No address, or the server is gone.
    return null;
  }
}

const ADDRESS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/g;

/** `url()`s of a style become pictures of the book. Those inside the drawing (`url(#a)`) and fonts stay. */
function withPictures(css        , pictures                         , base         )         {
  return css.replace(ADDRESS, (whole, a         , b         , c         ) => {
    const address = a ?? b ?? c ?? "";
    if (/^(?:#|book:)|\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)|^data:(?:application|font)/.test(address)) return whole;
    const taken = address && read(address, base);
    if (!taken) return "none";
    pictures.set(taken.name, taken);
    return `url(book:pictures/${taken.name})`;
  });
}

// ---------------------------------------------------------------------------------------------
// What is shown

const styleOf = (el         , pseudo         ) => getComputedStyle(el, pseudo);

function isShown(el         )          {
  const style = styleOf(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

const hasGenerated = (el         ) =>
  ["::before", "::after"].some((at) => {
    const { content, display } = styleOf(el, at);
    return !!content && content !== "none" && content !== "normal" && display !== "none";
  });

/** Elements that draw nothing themselves and are still needed. */
const ALWAYS = new Set(["br", "wbr", "option", "optgroup", "col", "colgroup", "source"]);
const NEVER = new Set(["script", "noscript", "link", "meta", "style", "template", "object", "embed"]);

const isGrid = (display        ) => display.includes("grid") || display.includes("table");
const outOfFlow = (style                     ) => style.position === "absolute" || style.position === "fixed";

/** The caret of the code editor changes between two names of its blinking each time it moves. */
const BLINK = /\s*animation-name:\s*cm-blink2?\s*;?/;

/** What has a size and is not drawn: a tab kept behind the shown one, and the measure of a list's widest row. */
const isUnseen = (el         , style                     ) =>
  style.getPropertyValue("content-visibility") === "hidden" ||
  el.hasAttribute("data-kept-hidden") ||
  el.hasAttribute("data-content-width");

function isNothing(el         , style                     , parent                            )          {
  if (style.display === "none") return true;
  if (style.display === "contents" || ALWAYS.has(el.localName)) return false;
  if (outOfFlow(style) && isUnseen(el, style)) return true;
  const box = el.getBoundingClientRect();
  const hidden = style.visibility === "hidden" && ![...el.querySelectorAll("*")].some(isShown);
  // A hidden thing still keeps its place among the others.
  if (hidden) return outOfFlow(style) || (box.width === 0 && box.height === 0);
  if (el.closest("[aria-live]") === el && box.width <= 1 && box.height <= 1) return true;
  if (box.width > 0 && box.height > 0) return false;
  if ([...el.querySelectorAll("*")].some(isShown) || hasGenerated(el)) return false;
  if (outOfFlow(style)) return true;
  const gap = parent && (parseFloat(parent.columnGap) > 0 || parseFloat(parent.rowGap) > 0);
  const margin = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style[`margin${side}`               ]));
  const spacer = parseFloat(style.flexGrow) > 0 || box.width > 0 || box.height > 0;
  return !gap && !margin && !spacer && !(parent && isGrid(parent.display));
}

               
               
              
                
                 
 

/** Coordinates inside a drawing are its own, so nothing in it counts as far. */
const EVERYWHERE      = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };

const isFar = (box         , view     ) =>
  box.bottom < view.top - REACH ||
  box.top > view.bottom + REACH ||
  box.right < view.left - REACH ||
  box.left > view.right + REACH;

function inside(view     , box         )      {
  return {
    left: Math.max(view.left, box.left),
    top: Math.max(view.top, box.top),
    right: Math.min(view.right, box.right),
    bottom: Math.min(view.bottom, box.bottom),
  };
}

// ---------------------------------------------------------------------------------------------
// Cutting

/** What says "that element" by its id. */
const POINTERS = [
  "for",
  "headers",
  "list",
  "form",
  "popovertarget",
  "aria-labelledby",
  "aria-describedby",
  "aria-controls",
  "aria-owns",
  "aria-activedescendant",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
];
/** Says how a thing behaves, not how it looks. */
const BEHAVIOUR = new Set([
  "tabindex",
  "spellcheck",
  "autocomplete",
  "autocorrect",
  "autocapitalize",
  "autofocus",
  "draggable",
  "contenteditable",
  "enterkeyhint",
  "inputmode",
  "nonce",
  "target",
  "rel",
  "ping",
  "download",
  "srcset",
  "sizes",
  "loading",
  "referrerpolicy",
  "crossorigin",
  "action",
  "method",
  "formaction",
  "srcdoc",
  "part",
]);
/** Where the capture leaves the picture of a frame. */
const FRAME_PICTURE = "data-capture-picture";
/** A picture of a part of the window, in its pixels. */
                               
               
               
              
                
                 
 

/** States a drawing cannot have by itself; `take` writes a second selector for the ones it names. */
const SHOWN = ["focus-visible", "focus-within", "focus", "hover", "active"]         ;

/** Sizes that may be a part of the window. A drawing stands in a smaller one. */
const SIZES = ["width", "height", "min-width", "min-height", "max-width", "max-height"];
const OF_WINDOW = /\d(?:[dls]?v(?:w|h|i|b|min|max))\b/;
const sizesOfWindow = (style                     ) =>
  SIZES.filter((name) => OF_WINDOW.test(style.getPropertyValue(name)));

               
                     
                                                                                   
                                                    
                          
                   
                             
                   
                                    
                                                                 
                             
                                                
                                
 

/** Numbers of a style as whole pixels, so a drawing is the same on the next run. Small ones say more than a pixel. */
function wholePixels(style        )         {
  return style.replace(/(-?\d*\.\d+)px/g, (whole, number        ) =>
    Math.abs(Number(number)) < 1 ? whole : `${Math.round(Number(number))}px`,
  );
}

const iconPart = (el         ) =>
  el.localName === "svg" && /^[a-z0-9][a-z0-9-]*$/i.test(el.getAttribute("data-icon") ?? "");

/** An icon is drawn at 16 by its name. The larger drawing some of them have is another one. */
function iconName(svg         )         {
  const width = Number(svg.getAttribute("viewBox")?.split(/[\s,]+/)[2] ?? 16);
  const name = svg.getAttribute("data-icon") ;
  return width === 16 ? name : `${name}@${width}`;
}

/** The drawings of the icons below `root`, each once. */
function iconsOf(root         )            {
  const found = new Map                 ();
  for (const svg of [root, ...root.querySelectorAll("svg[data-icon]")]) {
    if (!iconPart(svg)) continue;
    const name = iconName(svg);
    if (found.has(name)) continue;
    const copy = svg.cloneNode(true)           ;
    for (const group of copy.querySelectorAll("g")) {
      const variant = group.getAttribute("class") ?? "";
      if (/(?:^|[\s_])light(?:$|\s)/.test(variant)) group.remove();
      else if (/(?:^|[\s_])dark(?:$|\s)/.test(variant)) group.replaceWith(...group.childNodes);
    }
    renumber(copy, `${name.replace("@", "-")}-`);
    // `fill` on the outer element is inherited, and the book keeps only the inside.
    const fill = svg.getAttribute("fill");
    const inside = fill ? `<g fill="${fill}">${copy.innerHTML}</g>` : copy.innerHTML;
    const box = svg.getAttribute("viewBox") ?? "0 0 16 16";
    const line = `<svg data-icon="${name}" viewBox="${box}">${inside}</svg>`;
    found.set(name, { name, svg: line.replace(/ xmlns="[^"]*"/g, "").replace(/\s*\n\s*/g, " ") });
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** Gives the ids below `root` names that come out the same each time, with what points to them. */
function renumber(root         , start        ) {
  const ids = new Map                ();
  for (const el of root.querySelectorAll("[id]")) {
    ids.set(el.id, `${start}${ids.size + 1}`);
    el.id = ids.get(el.id) ;
  }
  if (!ids.size) return;
  for (const el of root.querySelectorAll("*"))
    for (const { name, value } of el.attributes) if (name !== "id") el.setAttribute(name, pointed(value, ids));
}

function pointed(value        , ids                     )         {
  return value
    .replace(/url\(\s*["']?#([^"')]+)["']?\s*\)/g, (whole, id        ) =>
      ids.has(id) ? `url(#${ids.get(id)})` : whole,
    )
    .replace(/^#(.+)$/, (whole, id        ) => (ids.has(id) ? `#${ids.get(id)}` : whole));
}

/**
 * One still drawing of `root`, as it looks now. The page is left as it is. Styles are not in it: the classes
 * say which sheets it needs, and what it inherits from outside is written on its outer element.
 */
function cutOut(root         , options            )             {
  const rules = styleRules(sheets().flatMap(rulesOf));
  const cut      = {
    rules,
    ofWindow: rules.flatMap(({ selectors, style }) => {
      const names = sizesOfWindow(style);
      return names.length ? [{ selector: selectors.join(","), names }] : [];
    }),
    attributes: askedAttributes(rules),
    ids: askedIds(rules),
    names: editorNames(),
    keepIds: options.keepIds,
    pictures: new Map(),
    inner: new Map(),
    copies: new Map(),
  };
  const at = root.getBoundingClientRect();
  const view      = {
    left: at.left,
    top: at.top,
    right: at.left + options.size.width,
    bottom: at.top + options.size.height,
  };
  const copy = copyOf(root, cut, view, null) ?? emptyLike(root);
  markShown(cut);
  fitOuter(root, copy, options, cut);
  nameChoices(copy);
  const outer = withShells(root, copy, cut, options.window !== undefined);
  if (options.window !== undefined) outer.setAttribute("data-window", String(Math.round(options.window)));
  return { html: outer.outerHTML, pictures: [...cut.pictures.values()] };
}

/** React numbers the names of radio buttons by what else was drawn before. They get names that come out the same. */
function nameChoices(root         ) {
  const names = new Map                ();
  for (const el of root.querySelectorAll("[name]")) {
    const name = el.getAttribute("name") ;
    if (!/^(?:_r_\w+_|«r\w+»|:r\w+:)$/.test(name)) continue;
    if (!names.has(name)) names.set(name, `choice-${names.size + 1}`);
    el.setAttribute("name", names.get(name) );
  }
}

/** Lines of the editor and of a terminal: a blank in them shows whatever their styles say. */
const LINES = "pre, textarea, .cm-line, .xterm-rows > *";

/**
 * Whether white space inside `el` shows. The book writes one element per line, and leaves what has `data-keep`
 * alone. Two inline elements that touch would get a blank between them that way, and so would a text and a button.
 */
function keepsSpace(el         , style                     )          {
  if (/^(?:pre|break-spaces)/.test(style.whiteSpace) || el.matches(LINES)) return true;
  if (style.display.includes("flex") || isGrid(style.display)) return false;
  const inline = (node             ) => node instanceof Element && styleOf(node).display.startsWith("inline");
  const solid = (node             , side        ) => node instanceof Text && side.test(node.data);
  // The book itself sees to a text against these.
  const isMark = (child         ) => /^(?:span|b|i|em|strong|code|a|small|br|svg)$/.test(child.localName);
  const marks = [...el.children].every((child) => isMark(child) && ![...child.children].some((one) => !isMark(one)));
  return [...el.children].some(
    (child) =>
      inline(child) &&
      (inline(child.nextSibling) ||
        (!marks && (solid(child.previousSibling, /\S$/) || solid(child.nextSibling, /^\S/)))),
  );
}

/** A drawing goes into the page of another document, which has a body of its own. */
const isPage = (el         ) => el === document.body || el === document.documentElement;

function emptyLike(el         )          {
  if (!isPage(el)) return document.createElement(el.localName);
  const copy = document.createElement("div");
  copy.setAttribute("data-page", el.localName);
  return copy;
}

function copyOf(el         , cut     , view     , parent                            )                 {
  if (NEVER.has(el.localName) || el.hasAttribute(OURS)) return null;
  if (el.namespaceURI === SVG) return copyDrawn(el, cut);
  const style = styleOf(el);
  if (parent && isNothing(el, style, parent)) return null;
  if (el.localName === "canvas") return canvasPicture(el                     , cut);

  const copy = el.localName === "iframe" ? document.createElement("div") : emptyLike(el);
  cut.copies.set(el, copy);
  copyAttributes(el, copy, cut);
  keepSizes(el, copy, style, cut);
  if (keepsSpace(el, style)) copy.setAttribute("data-keep", "");
  if (el.localName === "iframe") {
    const { offsetWidth: width, offsetHeight: height } = el               ;
    // Rules for `iframe` do not find what stands in for it.
    const { display, transformOrigin, transform } = style;
    addStyle(copy, `display:${display};box-sizing:border-box;width:${width}px;height:${height}px`);
    if (transform && transform !== "none") addStyle(copy, `transform-origin:${wholePixels(transformOrigin)}`);
    const shown = framePicture(el, cut);
    if (shown) addStyle(copy, shown);
    return copy;
  }
  if (el.localName === "img") {
    const image = el                    ;
    const from = image.currentSrc || image.src;
    const address = from && inBook(from, cut);
    if (address) copy.setAttribute("src", address);
    return copy;
  }
  formValues(el, copy);
  if (el.localName === "textarea") return copy;
  copyChildren(el, copy, style, cut, view);
  return copy;
}

/** Writes a size that is a part of the window as it is now. */
function keepSizes(el         , copy         , style                     , cut     ) {
  const names = new Set(el instanceof HTMLElement ? sizesOfWindow(el.style) : []);
  for (const rule of cut.ofWindow) if (matches(el, rule.selector)) for (const name of rule.names) names.add(name);
  const kept = [...names].flatMap((name) => {
    const value = style.getPropertyValue(name);
    return /^[\d.]+px$/.test(value) ? [`${name}:${wholePixels(value)}`] : [];
  });
  if (kept.length) addStyle(copy, kept.join(";"));
}

/** What a frame shows is another document, so the capture leaves a picture of its visible part on it. */
function framePicture(frame         , cut     )                {
  const said = frame.getAttribute(FRAME_PICTURE);
  if (!said) return null;
  const { data, left, top, width, height } = JSON.parse(said)                ;
  const taken = fromData(data);
  if (!taken) return null;
  cut.pictures.set(taken.name, taken);
  const box = frame.getBoundingClientRect();
  const scale = box.width / (frame               ).offsetWidth || 1;
  const px = (value        ) => `${Math.round(value / scale)}px`;
  const place = `${px(left - box.left)} ${px(top - box.top)}/${px(width)} ${px(height)}`;
  return `background:url(book:pictures/${taken.name}) ${place} no-repeat`;
}

/** The address of a picture in the book, or null for one that is not taken. */
function inBook(address        , cut     )                {
  if (address.startsWith("book:pictures/")) return address;
  const taken = read(address);
  if (!taken) return null;
  cut.pictures.set(taken.name, taken);
  return `book:pictures/${taken.name}`;
}

function copyAttributes(el         , copy         , cut     ) {
  for (const { name, value } of el.attributes) {
    // A picture's address is written once the picture is taken.
    if (name.startsWith("on") || name.includes(":") || name === "src" || name === "poster") continue;
    if (name === "class") copy.setAttribute(name, renamed(value, cut.names).split(/\s+/).filter(Boolean).join(" "));
    else if (name === "style") addStyle(copy, wholePixels(withPictures(value.replace(BLINK, ""), cut.pictures)));
    else if (name === "id") {
      if (cut.keepIds || cut.ids.has(value)) copy.id = value;
    } else if (POINTERS.includes(name)) {
      if (cut.keepIds) copy.setAttribute(name, value);
    } else if (name === "href") copy.setAttribute(name, "#");
    else if (name.startsWith("data-")) {
      if (name === "data-keep" || cut.attributes.has(name)) copy.setAttribute(name, value);
    } else if (name === "tabindex" && value === "-1" && !matches(el, ":focus")) {
      // The IDE leaves it on whatever once had the focus.
      continue;
    } else if (name !== "contenteditable" && (!BEHAVIOUR.has(name) || cut.attributes.has(name))) {
      copy.setAttribute(name, value);
    }
  }
  if (!copy.getAttribute("class")) copy.removeAttribute("class");
}

function formValues(el         , copy         ) {
  const set = (name        , on         ) => (on ? copy.setAttribute(name, "") : copy.removeAttribute(name));
  if (el.localName === "input") {
    const input = el                    ;
    if (input.type === "checkbox" || input.type === "radio") set("checked", input.checked);
    else if (input.type !== "file" && input.value) copy.setAttribute("value", input.value);
    else copy.removeAttribute("value");
  } else if (el.localName === "option") set("selected", (el                     ).selected);
  else if (el.localName === "textarea") copy.textContent = (el                       ).value;
  else if (el.localName === "details") set("open", (el                      ).open);
}

const SCROLLS = /auto|scroll|hidden|clip/;

function copyChildren(el         , copy         , style                     , cut     , view     ) {
  const clips = SCROLLS.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`);
  const mine = clips ? inside(view, el.getBoundingClientRect()) : view;
  const stacks = style.display === "block" || style.display === "flow-root" || style.display === "list-item";
  const column = style.display.includes("flex") && style.flexDirection === "column";
  let run            = [];
  const left = () => {
    if (run.length) copy.append(standIn(run, el));
    run = [];
  };
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (child.nodeValue?.trim()) left();
      copy.append(child.nodeValue ?? "");
      continue;
    }
    if (!(child instanceof Element)) continue;
    if (isFar(child.getBoundingClientRect(), mine) && isBoxed(child)) {
      const how = styleOf(child);
      if (outOfFlow(how)) continue;
      // Others keep their place only when everything before them is there.
      if (
        (stacks || column) &&
        how.display !== "inline" &&
        how.position !== "sticky" &&
        !/left|right/.test(how.float)
      ) {
        run.push(child);
        continue;
      }
    }
    left();
    const taken = copyOf(child, cut, mine, style);
    if (taken) copy.append(taken);
  }
  left();
  if (el.scrollTop || el.scrollLeft) scrolled(el, copy, style, cut);
  if (/auto|scroll/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) addStyle(copy, "overflow:hidden");
}

/** A thing without a box of its own (`display: contents`) says nothing about where its children are. */
const isBoxed = (el         ) => {
  const box = el.getBoundingClientRect();
  return box.width > 0 || box.height > 0;
};

/** One empty element as high as the ones it stands for. */
function standIn(run           , parent         )          {
  const first = run[0] ;
  const last = run.at(-1) ;
  const height = Math.round(last.getBoundingClientRect().bottom - first.getBoundingClientRect().top);
  const spacer = document.createElement(/^(?:ul|ol)$/.test(parent.localName) ? "li" : "div");
  const above = parseFloat(styleOf(first).marginTop) || 0;
  const below = parseFloat(styleOf(last).marginBottom) || 0;
  const margin = above || below ? `margin:${Math.round(above)}px 0 ${Math.round(below)}px;` : "";
  spacer.setAttribute("style", `${margin}flex:none;height:${height}px;list-style:none`);
  return spacer;
}

/** The still copy of a scrolled box: its content is moved, and nothing scrolls. */
function scrolled(el         , copy         , style                     , cut     ) {
  const down = Math.round(el.scrollTop);
  const right = Math.round(el.scrollLeft);
  const originals = new Map([...cut.copies].map(([from, to]) => [to, from]));
  const children = [...copy.children];
  const free = (child         ) => {
    const from = originals.get(child);
    return !!from && outOfFlow(styleOf(from));
  };
  const move = (child         , x        , y        ) => addStyle(child, `translate:${-x}px ${-y}px`);
  if (isGrid(style.display) || right) {
    for (const child of children) move(child, right, down);
    return;
  }
  for (const child of children.filter(free)) move(child, 0, down);
  const first = children.find((child) => !free(child));
  const from = first && originals.get(first);
  const isBlock = first && (!from || styleOf(from).display !== "inline");
  if (first && isBlock && first === copy.firstElementChild && !copy.firstChild?.nodeValue?.trim()) {
    const own = from
      ? parseFloat(styleOf(from).marginTop) || 0
      : parseFloat((first               ).style.marginTop) || 0;
    addStyle(first, `margin-top:${Math.round(own - down)}px`);
  } else if (copy.childNodes.length > children.filter(free).length) {
    const lift = document.createElement("div");
    lift.setAttribute("style", `flex:none;height:0;margin-top:${-down}px`);
    copy.prepend(lift);
  }
}

function addStyle(el         , css        ) {
  const before = el.getAttribute("style")?.trim().replace(/;?$/, ";") ?? "";
  el.setAttribute("style", `${before}${css}`.replace(/^;/, ""));
}

function canvasPicture(canvas                   , cut     )          {
  const image = document.createElement("img");
  cut.copies.set(canvas, image);
  copyAttributes(canvas, image, cut);
  const box = canvas.getBoundingClientRect();
  image.setAttribute("alt", canvas.getAttribute("aria-label") ?? "");
  image.setAttribute("width", String(Math.round(box.width)));
  image.setAttribute("height", String(Math.round(box.height)));
  let data = "";
  try {
    data = canvas.toDataURL("image/png");
  } catch {
    // A canvas that has drawn a picture of another address does not give its content.
  }
  const taken = data ? fromData(data) : null;
  if (taken) {
    cut.pictures.set(taken.name, taken);
    image.setAttribute("src", `book:pictures/${taken.name}`);
  }
  return image;
}

/** An icon becomes its name. Any other drawing stays, without what is hidden in it. */
function copyDrawn(svg         , cut     )                 {
  if (styleOf(svg).display === "none") return null;
  const copy = document.createElementNS(SVG, svg.localName);
  cut.copies.set(svg, copy);
  copyAttributes(svg, copy, cut);
  if (iconPart(svg)) {
    for (const name of ["viewBox", "fill", "focusable"]) copy.removeAttribute(name);
    copy.setAttribute("data-icon", iconName(svg));
    return copy;
  }
  const inner = (from         , to         ) => {
    for (const child of from.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) to.append(child.nodeValue ?? "");
      if (!(child instanceof Element) || NEVER.has(child.localName) || styleOf(child).display === "none") continue;
      const made = document.createElementNS(SVG, child.localName);
      copyAttributes(child, made, cut);
      const link = child.getAttribute("href") ?? child.getAttribute("xlink:href");
      if (link?.startsWith("#")) made.setAttribute("href", link);
      if (child.localName === "image") {
        const address = link && inBook(link, cut);
        if (!address) continue;
        made.setAttribute("href", address);
      }
      if (child.localName === "foreignObject") {
        for (const part of child.children) made.append(copyOf(part, cut, EVERYWHERE, null) ?? "");
        to.append(made);
        continue;
      }
      if (child.id) made.id = child.id;
      inner(child, made);
      to.append(made);
    }
  };
  inner(svg, copy);
  renumberDrawn(copy, cut);
  return copy;
}

function renumberDrawn(svg         , cut     ) {
  if (cut.keepIds) return;
  const pointedAt = new Set        ();
  for (const el of [svg, ...svg.querySelectorAll("*")])
    for (const { name, value } of el.attributes)
      if (name !== "id")
        for (const [, a, b] of value.matchAll(/url\(\s*["']?#([^"')]+)|^#(.+)$/g)) pointedAt.add((a ?? b) );
  for (const el of svg.querySelectorAll("[id]")) {
    if (!pointedAt.has(el.id)) {
      el.removeAttribute("id");
      continue;
    }
    if (!cut.inner.has(el.id)) cut.inner.set(el.id, `s${cut.inner.size + 1}`);
    el.id = cut.inner.get(el.id) ;
  }
  for (const el of [svg, ...svg.querySelectorAll("*")])
    for (const { name, value } of el.attributes) if (name !== "id") el.setAttribute(name, pointed(value, cut.inner));
}

/** Notes on a copy which of its states the page is in, when a rule asks for it. */
function markShown(cut     ) {
  const inState = [...cut.copies].filter(([el]) => SHOWN.some((state) => matches(el, `:${state}`)));
  if (!inState.length) return;
  for (const { selectors } of cut.rules)
    for (const selector of selectors) {
      if (!SHOWN.some((state) => selector.includes(`:${state}`))) continue;
      for (const compound of compounds(selector)) {
        const states = SHOWN.filter((state) => new RegExp(`:${state}(?![\\w-])`).test(compound));
        if (!states.length || compound.includes(":not(")) continue;
        for (const [el, copy] of inState) {
          if (!matches(el, compound)) continue;
          // `:is(:hover, :focus-visible)` is asked of one that has only the focus.
          const own = states.filter((state) => matches(el, `:${state}`));
          const all = new Set([...(copy.getAttribute("data-shown")?.split(" ") ?? []), ...own]);
          copy.setAttribute("data-shown", [...all].sort().join(" "));
        }
      }
    }
}

/** The parts of a selector between its combinators. */
function compounds(selector        )           {
  return splitTop(selector, " >+~\n")
    .map((part) => part.replace(/::[\w-]+(?:\([^)]*\))?/g, ""))
    .filter(Boolean);
}

/** What a text or a line takes from its parents without a rule of its own. */
const INHERITED = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant-ligatures",
  "font-variant-numeric",
  "font-feature-settings",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-align",
  "text-indent",
  "text-transform",
  "white-space",
  "word-break",
  "overflow-wrap",
  "tab-size",
  "list-style-type",
  "direction",
];

/** What a document without any styles has of them. */
const INITIAL                         = {
  color: "rgb(0, 0, 0)",
  "font-size": "16px",
  "font-weight": "400",
  "text-align": "start",
  "text-indent": "0px",
  "text-transform": "none",
  "word-spacing": "0px",
  "tab-size": "8",
  "list-style-type": "disc",
  direction: "ltr",
};

const isClear = (color        ) =>
  !color || color === "transparent" || /^rgba\(.*,\s*0(?:\.0+)?\)$|\/\s*0(?:\.0+)?%?\)$/.test(color);

/** Whether the page is drawn in the browser's dark colours. */
function isDark()          {
  const scheme = styleOf(document.documentElement).colorScheme ?? "";
  if (!scheme.includes("dark")) return false;
  return !scheme.includes("light") || !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/** The colour behind an element that has none itself: that of what it stands in, at last the browser's own. */
function behind(root         )                {
  const own = styleOf(root);
  if (!isClear(own.backgroundColor) || (own.backgroundImage && own.backgroundImage !== "none")) return null;
  for (let at = root.parentElement; at; at = at.parentElement) {
    const { backgroundColor } = styleOf(at);
    if (!isClear(backgroundColor)) return backgroundColor;
  }
  return isDark() ? "#1e1e1e" : "#ffffff";
}

/** The outer element stands by itself: its size, its place, and what it had from outside. */
function fitOuter(root         , copy         , { size, window: wide }            , cut     ) {
  const style = styleOf(root);
  const parent = root.parentElement;
  const add           = [];
  const ofPage = wide !== undefined;
  if (parent && (ofPage || parent !== document.documentElement)) {
    const around = styleOf(parent);
    const usual = styleOf(document.body);
    const outside = (name        ) => (ofPage ? (INITIAL[name] ?? "normal") : usual.getPropertyValue(name));
    for (const name of INHERITED) {
      const value = around.getPropertyValue(name);
      if (value && value !== outside(name) && value === style.getPropertyValue(name)) {
        add.push(`${name}:${wholePixels(value)}`);
      }
    }
    for (const name of ownProperties(parent, cut.rules, ofPage)) {
      const value = around.getPropertyValue(name).trim();
      const everywhere = styleOf(document.documentElement).getPropertyValue(name).trim();
      if (value && value !== everywhere && value === style.getPropertyValue(name).trim()) add.push(`${name}:${value}`);
    }
  }
  const color = behind(root);
  const page = styleOf(document.body).backgroundColor;
  // The book draws our own parts on the page's colour already.
  if (!ofPage && color && !isClear(page) && color !== page) add.push(`background-color:${color}`);
  if (ofPage) {
    if (color) add.push(`background-color:${color}`);
    if ((style.colorScheme || "normal") !== "normal") add.push(`color-scheme:${isDark() ? "dark" : "light"}`);
  }
  if (root === document.body) {
    // Its margin is where the page's own background shows, so it stays as room inside.
    const sides = (["Top", "Right", "Bottom", "Left"]         ).map((side) => ({
      margin: parseFloat(style[`margin${side}`]) || 0,
      padding: parseFloat(style[`padding${side}`]) || 0,
    }));
    if (sides.some(({ margin }) => margin)) {
      add.push(`padding:${sides.map(({ margin, padding }) => `${Math.round(margin + padding)}px`).join(" ")}`);
    }
  }
  if (style.position !== "static") add.push("position:relative", "inset:auto");
  if (style.transform && style.transform !== "none") add.push("transform:none");
  if (style.translate && style.translate !== "none") add.push("translate:none");
  if (style.display === "inline" || style.display === "contents") add.push("display:block");
  if (parseFloat(style.marginTop) || parseFloat(style.marginLeft)) add.push("margin:0");
  if (/\d/.test(`${style.maxWidth}${style.maxHeight}`)) add.push("max-width:none", "max-height:none");
  add.push("box-sizing:border-box", `width:${Math.round(size.width)}px`, `height:${Math.round(size.height)}px`);
  addStyle(copy, add.join(";"));
}

/** Custom properties that something between `el` and the page's body sets, or the body too. */
function ownProperties(el         , rules             , withBody         )              {
  const names = new Set        ();
  const from = (style                     ) => {
    for (let i = 0; i < style.length; i++) if (style[i] .startsWith("--")) names.add(style[i] );
  };
  const setting = rules.filter(({ style }) => /(?:^|[;\s])--/.test(style.cssText));
  const isOver = (at         ) => at === document.documentElement || (at === document.body && !withBody);
  for (let at                 = el; at && !isOver(at); at = at.parentElement) {
    from((at               ).style);
    for (const { selectors, style } of setting) if (selectors.some((s) => matches(at , s))) from(style);
  }
  return names;
}

/**
 * A rule such as `.board .card` needs its `.board`. Each parent that a rule for something in the drawing asks
 * for goes around it as an element without a box. With `ofPage` so do the page's own two, when a rule can ask for them.
 */
function withShells(root         , copy         , cut     , ofPage         )          {
  const parents            = [];
  for (let at = root.parentElement; at && (ofPage || !isPage(at)); at = at.parentElement) parents.push(at);
  if (!parents.length) return copy;
  const needed = new Map                      ();
  for (const { selectors } of cut.rules)
    for (const selector of selectors) {
      const parts = compounds(selector);
      if (parts.length < 2) continue;
      const asked = parts.slice(0, -1).filter((part) => parents.some((parent) => matches(parent, part)));
      if (!asked.length || !reaches(root, selector)) continue;
      for (const part of asked)
        for (const parent of parents) {
          if (!matches(parent, part)) continue;
          const wants = needed.get(parent) ?? new Set();
          // oxlint-disable-next-line no-control-regex -- every letter beyond ASCII may be in a class
          for (const [, name] of part.matchAll(/\.((?:[\w-]|[^\x00-\x7f])+)/g)) wants.add(`.${name}`);
          for (const [, name] of part.matchAll(/\[\s*([\w-]+)/g)) wants.add(name );
          if (wants.size) needed.set(parent, wants);
          else if (isPage(parent)) needed.set(parent, wants);
        }
    }
  // `.dark\:bg-black:is(.dark *)` asks for its parent inside brackets.
  if (ofPage) for (const parent of parents.filter(isPage)) askedOfPage(parent, cut, needed);
  let outer = copy;
  for (const parent of parents) {
    const wants = needed.get(parent);
    if (!wants) continue;
    const shell = isPage(parent) ? emptyLike(parent) : document.createElement("div");
    const classes = [...parent.classList].filter((name) => wants.has(`.${name}`));
    if (classes.length) shell.className = renamed(classes.join(" "), cut.names);
    for (const name of wants) {
      if (!name.startsWith(".") && (!ofPage || parent.hasAttribute(name)))
        shell.setAttribute(name, parent.getAttribute(name) ?? "");
    }
    shell.setAttribute("style", "display:contents");
    shell.append(outer);
    outer = shell;
  }
  return outer;
}

/** What any rule asks of the page's outer elements: `class="dark"`, `data-theme="dark"`. */
function askedOfPage(parent         , cut     , needed                           ) {
  const all = cut.rules.flatMap(({ selectors }) => selectors).join("\n");
  const wants = needed.get(parent) ?? new Set();
  for (const name of parent.classList) {
    if (all.includes(`.${name.replace(/[^\w-]/g, "\\$&")}`)) wants.add(`.${name}`);
  }
  for (const { name } of parent.attributes) {
    if (name !== "class" && name !== "style" && name !== "id" && cut.attributes.has(name)) wants.add(name);
  }
  if (wants.size) needed.set(parent, wants);
}

function reaches(root         , selector        )          {
  const plain = selector
    .replace(/::[\w-]+(?:\([^)]*\))?/g, "")
    .replace(/:(?:hover|focus(?:-visible|-within)?|active)(?![\w-])/g, "");
  try {
    return root.matches(plain) || root.querySelector(plain) !== null;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Sheets

/**
 * Every sheet of the page in the order it applies, one selector and one declaration per line. With `ofPage`, for any
 * product: one that is switched off is left out, one for some media says so, and a file is taken as it was written.
 */
async function sheetsOf({ ofPage = false } = {})                      {
  const names = editorNames();
  const found             = [];
  let editor = "";
  const ofEditor = new Map                    ();
  // It puts its sheets before the product's, whose rules of the same weight win over its own.
  let place = 0;
  for (const sheet of sheets()) {
    if (ofPage && sheet.disabled) continue;
    const owner = sheet.ownerNode                  ;
    const pictures = new Map                    ();
    const media = ofPage ? sheet.media?.mediaText || owner?.getAttribute?.("media") : "";
    const text = textOf(sheet, ofPage);
    const whole = media && media !== "all" && text.trim() ? `@media ${media} {\n${text}\n}` : text;
    const css = withPictures(formatted(renamed(whole, names)), pictures, sheet.href ?? undefined);
    if (!css) continue;
    const source = owner?.getAttribute?.("data-vite-dev-id") ?? sheet.href ?? "";
    // The editor makes a sheet per window and adds to it as it runs.
    if (!source && (css.includes(".cm-") || css.includes(".cm__"))) {
      if (!editor) place = found.length;
      editor += css;
      for (const [name, picture] of pictures) ofEditor.set(name, picture);
    } else found.push({ source, css, pictures: [...pictures.values()] });
  }
  if (editor) found.splice(place, 0, { source: "editor", css: editor, pictures: [...ofEditor.values()] });
  return found;
}

/**
 * What was written, where it can be had. The browser's own words for a rule lose something: of
 * `border: 1px solid var(--line); border-left: 0` it says that the other three sides are empty.
 */
function textOf(sheet               , ofPage         )         {
  const owner = sheet.ownerNode                  ;
  let text = owner?.localName === "style" ? owner.textContent : "";
  if (ofPage && sheet.href && rulesOf(sheet).length) {
    const file = load(sheet.href);
    // What it brings with `@import` is known to the browser only.
    if (file?.type.includes("css"))
      text = new TextDecoder().decode(Uint8Array.from(file.bytes, (c) => c.charCodeAt(0)));
  }
  if (ofPage && /@import\b/.test(text ?? "")) return imported(sheet);
  return text?.trim()
    ? text
    : rulesOf(sheet)
        .map((rule) => rule.cssText)
        .join("\n");
}

/** A sheet with those it imports in their places. */
function imported(sheet               )         {
  return rulesOf(sheet)
    .map((rule) => {
      const inner = "styleSheet" in rule ? (rule                 ).styleSheet : null;
      if (!inner) return "styleSheet" in rule ? "" : rule.cssText;
      const { mediaText } = (rule                 ).media;
      const text = imported(inner);
      return mediaText && mediaText !== "all" ? `@media ${mediaText} {\n${text}\n}` : text;
    })
    .join("\n");
}

const QUOTED = /("(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*')/.source;
const COMMENT = new RegExp(`${QUOTED}|/\\*[^]*?\\*/`, "g");
const SPACE = new RegExp(`${QUOTED}|\\s+`, "g");

/** A stylesheet in the form of the book, without comments and empty rules. */
function formatted(text        )         {
  const css = text.replace(COMMENT, (_, quoted         ) => quoted ?? "");
  const oneLine = (part        ) => part.replace(SPACE, (_, quoted         ) => quoted ?? " ").trim();
  let at = 0;
  const block = (deep        )         => {
    const pad = "  ".repeat(deep);
    let out = "";
    let start = at;
    let brackets = 0;
    let quote = "";
    const line = () => {
      const said = oneLine(css.slice(start, at));
      if (said && !/^@(?:import|charset)\b/.test(said)) out += `${pad}${said};\n`;
    };
    for (; at < css.length; at++) {
      const c = css[at] ;
      if (c === "\\") at++;
      else if (quote) quote = c === quote ? "" : quote;
      else if (c === '"' || c === "'") quote = c;
      else if (c === "(" || c === "[") brackets++;
      else if (c === ")" || c === "]") brackets--;
      else if (brackets > 0) continue;
      else if (c === ";") {
        line();
        start = at + 1;
      } else if (c === "{") {
        const head = oneLine(css.slice(start, at));
        at++;
        const inside = block(deep + 1);
        const heads = head.startsWith("@") ? head : splitTop(head, ",").join(`,\n${pad}`);
        if (inside) out += `${pad}${heads} {\n${inside}${pad}}\n`;
        start = at + 1;
      } else if (c === "}") break;
    }
    line();
    return out;
  };
  return block(0);
}

/** The custom properties of the page's outer element with the values they have now. */
function tokensOf(names          )                         {
  const style = styleOf(document.documentElement);
  const values                         = {};
  for (const name of names) {
    const value = style.getPropertyValue(name).trim();
    if (value) values[name] = value;
  }
  return values;
}

// ---------------------------------------------------------------------------------------------
// A page of any product

/** Things that move by themselves stand at their end, and no caret blinks. */
function holdStill()       {
  if (document.querySelector(`style[${OURS}]`)) return;
  const style = document.createElement("style");
  style.setAttribute(OURS, "");
  style.textContent =
    "*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }";
  document.head.append(style);
}

/** What the capture draws: the whole page, at most `most` high, or one element of it. */
function sizeOf(root         , window        , height               , most = 4000)                     {
  if (root !== document.body) {
    const box = root.getBoundingClientRect();
    return { width: Math.ceil(box.width - 0.01), height: Math.ceil(box.height - 0.01) };
  }
  const whole = Math.max(document.documentElement.scrollHeight, root.scrollHeight);
  return { width: window, height: height ?? Math.min(Math.max(whole, 1), most) };
}

                        
                                                      
              
                      
                                                     
                    
 

/** The fonts of the page's own address that it has loaded: 300 KB at most each, 2 MB together. */
function fontsOf({ each = 300 << 10, all = 2 << 20 } = {})        {
  const loaded = new Set(performance.getEntriesByType("resource").map(({ name }) => name));
  const fonts = new Map                    ();
  const rules           = [];
  const taken = new Set        ();
  const missed = new Set        ();
  let left = all;
  const visit = (from           , base        ) => {
    for (const rule of from) {
      if ("styleSheet" in rule) {
        const { styleSheet } = rule                 ;
        if (styleSheet) visit(rulesOf(styleSheet), styleSheet.href ?? base);
        continue;
      }
      if (!rule.cssText.trimStart().startsWith("@font-face")) {
        if ("cssRules" in rule) visit(rulesOf(rule                   ), base);
        continue;
      }
      const { style } = rule                   ;
      const family = style.getPropertyValue("font-family").replace(/^["']|["']$/g, "");
      const src = style.getPropertyValue("src") || (/\bsrc:\s*([^;}]+)/.exec(rule.cssText)?.[1] ?? "");
      const addresses = [...src.matchAll(ADDRESS)].map(
        (found) => new URL(found[1] ?? found[2] ?? found[3] ?? "", base).href,
      );
      const used = addresses.find((address) => loaded.has(address));
      if (!used) continue;
      let font = fonts.get(used);
      if (!font && new URL(used).pathname.endsWith(".woff2")) {
        const bytes = load(used)?.bytes ?? "";
        if (bytes && bytes.length <= each && bytes.length <= left) {
          const stem = new URL(used).pathname
            .split("/")
            .at(-1) 
            .replace(/\.woff2$/, "");
          const base64 = btoa(bytes);
          font = { name: `${stem.replace(/[^\w-]+/g, "-").slice(0, 60)}-${hash6(base64)}.woff2`, base64 };
          fonts.set(used, font);
          left -= bytes.length;
        }
      }
      if (!font) {
        missed.add(family);
        continue;
      }
      taken.add(family);
      const lines = ["font-style", "font-weight", "font-stretch", "unicode-range"]
        .map((name) => [name, style.getPropertyValue(name)])
        .filter(([, value]) => value)
        .map(([name, value]) => `  ${name}: ${value};\n`);
      rules.push(
        `@font-face {\n  font-family: "${family}";\n${lines.join("")}  src: url("${font.name}") format("woff2");\n}\n`,
      );
    }
  };
  for (const sheet of sheets()) visit(rulesOf(sheet), sheet.href ?? document.baseURI);
  return {
    css: [...new Set(rules)].join(""),
    fonts: [...fonts.values()],
    missing: [...missed].filter((family) => !taken.has(family)).sort(),
  };
}

function urlOf(address        )             {
  try {
    return new URL(address, document.baseURI);
  } catch {
    return null;
  }
}

                           
                        
                  
               
 

/** Where the page's links lead on its own address, in their order. */
function linksOf()             {
  const found = new Map                  ();
  for (const link of document.querySelectorAll                   ("a[href]")) {
    if (link.hasAttribute("download") || /^(?:mailto|tel|javascript):/i.test(link.getAttribute("href") )) continue;
    const to = urlOf(link.href);
    if (to?.origin !== location.origin) continue;
    const address = to.pathname + to.search;
    const name = (link.getAttribute("aria-label") || link.textContent || link.title || "").replace(/\s+/g, " ").trim();
    // A logo and a menu entry may lead to the same page: the one with words names it.
    if (!found.get(address)?.name) found.set(address, { address, name });
  }
  return [...found.values()];
}

/** The hosts whose sheets do not say their rules, and those whose pictures are left out. Never a whole address. */
function unread(root          = document.body)                                           {
  const hosts = (addresses          ) =>
    [
      ...new Set(
        addresses.flatMap((address) => {
          const url = urlOf(address);
          return url && /^https?:$/.test(url.protocol) && url.origin !== location.origin ? [url.host] : [];
        }),
      ),
    ].sort();
  const closed = sheets().filter((sheet) => {
    try {
      return !sheet.cssRules;
    } catch {
      return true;
    }
  });
  const images = [...root.querySelectorAll("img")].filter(isShown).map((image) => image.currentSrc || image.src);
  return { sheets: hosts(closed.map((sheet) => sheet.href ?? "")), pictures: hosts(images) };
}

// ---------------------------------------------------------------------------------------------
// Steps

                         
               
               
                                              
                      
 

                  
                              
                                           
                                
                              

/** How the IDE reads a page for Claude (`dom.js`): a step names things as that does. */
                         
                 
                                                         
                                          
 

                
              
               
               
 

                 
                                                                
              
               
                    
                           
 

const LOOK = 100;
const said = ({ role, name }                               ) => `${role} \u201c${name}\u201d`;

/** How much two names have in common, 0 to 1. */
function likeness(a        , b        )         {
  const words = (text        ) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const [mine, theirs] = [words(a), words(b)];
  const both = [...mine].filter((word) => theirs.has(word)).length;
  return both / Math.max(mine.size, theirs.size, 1);
}

function notFound(target        , all        )         {
  const near = all
    .filter((one) => one.name && one.role !== "text")
    .map((one) => ({ one, like: likeness(one.name, target.name) + (one.role === target.role ? 0.3 : 0) }))
    .filter(({ like }) => like > 0)
    .sort((a, b) => b.like - a.like)
    .slice(0, 3)
    .map(({ one }) => said({ role: one.role, name: one.name.length > 60 ? `${one.name.slice(0, 59)}…` : one.name }));
  return `No ${said(target)}.${near.length ? ` Closest: ${near.join(", ")}` : ""}`;
}

/** The thing of a step, waited for: a page often draws it a moment later. */
async function find(target        , reader        , most        )                {
  const until = performance.now() + most;
  for (;;) {
    const all = (JSON.parse(reader.read())                        ).elements;
    const same = all.filter((one) => one.role === target.role && one.name === target.name);
    const nth = target.nth ?? null;
    const found = nth === null ? same[0] : same[nth - 1];
    if (found && nth === null && same.length > 1)
      throw new Error(`There are ${same.length} of ${said(target)}: say which with nth`);
    if (found) return found;
    if (performance.now() > until)
      throw new Error(
        same.length ? `There are only ${same.length} of ${said(target)}, not ${nth}` : notFound(target, all),
      );
    // oxlint-disable-next-line no-await-in-loop -- looks again until it is there
    await pause(LOOK);
  }
}

async function placed(seen      , reader        , scroll         )                 {
  const answer = JSON.parse(await reader.resolve(seen.ref, scroll))                                          ;
  if (!answer.ok) throw new Error(`${said(seen)} was gone again`);
  return answer;
}

/** The element at a place `dom.js` told. */
function elementAt({ rect, tag, role }       )                 {
  const near = (a        , b        ) => Math.abs(a - b) < 0.5;
  const same = deep(document).filter((el) => {
    if (el.localName !== tag) return false;
    const box = el.getBoundingClientRect();
    return (
      near(box.left, rect.x) && near(box.top, rect.y) && near(box.width, rect.width) && near(box.height, rect.height)
    );
  });
  return same.find((el) => el.getAttribute("role") === role) ?? same.at(-1) ?? null;
}

/** Everything in the page, also in what a component keeps to itself. */
const deep = (root                       )            =>
  [...root.querySelectorAll("*")].flatMap((el) => (el.shadowRoot ? [el, ...deep(el.shadowRoot)] : [el]));

/** The one element a screen draws, or the page's body. */
async function partOf(target               , reader        , { most = 3000 } = {})                   {
  if (!target) return document.body;
  const found = elementAt(await placed(await find(target, reader, most), reader, false));
  if (!found) throw new Error(notFound(target, []));
  return found;
}

const FOCUSABLE = "a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]";

function click(el         ) {
  const box = el.getBoundingClientRect();
  const [clientX, clientY] = [box.left + box.width / 2, box.top + box.height / 2];
  const all = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX,
    clientY,
    view: document.defaultView,
    detail: 1,
  };
  const pointer = { ...all, pointerId: 1, pointerType: "mouse", isPrimary: true };
  const send = (name        , buttons        ) => {
    const Kind = name.startsWith("pointer") && typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
    return el.dispatchEvent(new Kind(name, { ...pointer, buttons }));
  };
  for (const name of ["pointerover", "mouseover", "pointermove", "mousemove"]) send(name, 0);
  send("pointerdown", 1);
  // A page that keeps the focus where it was says so by stopping this one.
  if (send("mousedown", 1)) (el.closest(FOCUSABLE)                      )?.focus({ preventScroll: true });
  send("pointerup", 0);
  send("mouseup", 0);
  // `click()` also does what the browser does: it sends a form, turns a checkbox, follows a link.
  if ("click" in el) (el               ).click();
  else send("click", 0);
}

const MODIFIERS                                                                = {
  control: "ctrlKey",
  ctrl: "ctrlKey",
  shift: "shiftKey",
  alt: "altKey",
  option: "altKey",
  meta: "metaKey",
  cmd: "metaKey",
  command: "metaKey",
};

/** `Escape`, `Enter`, `Control+k`. */
function press(keys        ) {
  const parts = keys === "+" ? ["+"] : keys.split("+").map((part) => part.trim());
  const name = parts.pop() || "+";
  const held                                                                          = {};
  for (const part of parts) {
    const which = MODIFIERS[part.toLowerCase()];
    if (!which) throw new Error(`No key is called ${part}`);
    held[which] = true;
  }
  const key = name === "Space" ? " " : name;
  const letter = /^[a-z]$/i.test(key);
  const code = letter ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key === " " ? "Space" : key;
  let el          = document.activeElement ?? document.body;
  while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  const event = { key, code, bubbles: true, cancelable: true, composed: true, ...held };
  const goesOn = el.dispatchEvent(new KeyboardEvent("keydown", event));
  // A made event does nothing by itself, so what the browser would do on it is done here.
  if (goesOn && !Object.keys(held).length) {
    if (key === "Enter" && el instanceof HTMLInputElement) el.form?.requestSubmit();
    else if (key === "Enter" && el.matches("a[href], button, summary")) (el               ).click();
    else if (key === " " && el.matches("button, summary, input[type=checkbox], input[type=radio]"))
      (el               ).click();
    else if (key === "Escape") el.closest("dialog")?.close();
  }
  el.dispatchEvent(new KeyboardEvent("keyup", event));
}

/** One step towards a state. It throws a sentence that says what was in the way. */
async function step(wanted      , reader        , { most = 3000 } = {})                {
  if (wanted.do === "press") return press(wanted.key);
  // Something that is waited for may need an answer of the product's server.
  const seen = await find(wanted, reader, wanted.do === "wait" ? most * 3 : most);
  if (wanted.do === "wait") return;
  const place = await placed(seen, reader, true);
  if (place.disabled) throw new Error(`${said(wanted)} is off`);
  if (wanted.do === "fill") {
    const answer = JSON.parse(reader.type(seen.ref, wanted.text))                                   ;
    if (answer.ok) {
      // Some pages look at a field only once it is left.
      elementAt(await placed(seen, reader, false))?.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    if (answer.error === "secret")
      throw new Error(`${said(wanted)} is for a password or a code: a capture never fills those`);
    if (answer.error === "notEditable") throw new Error(`${said(wanted)} takes no text`);
    throw new Error(answer.error === "stale" || !answer.error ? `${said(wanted)} was gone again` : answer.error);
  }
  if (place.coveredBy) throw new Error(`${said(wanted)} is behind ${place.coveredBy}`);
  const el = elementAt(place);
  if (!el) throw new Error(`${said(wanted)} was gone again`);
  click(el);
}

window.inpage = { settle, splitTop, editorNames, wholePixels, iconName, iconsOf, cutOut, compounds, sheetsOf, tokensOf, holdStill, sizeOf, fontsOf, linksOf, unread, partOf, step };
})();
