// OpenIDEA's built-in browser: Claude's view of the page. Runs in an isolated script world, so
// the page's scripts can neither see nor change it; the DOM itself is shared. Each element keeps
// its ref (`e12`) for the document's life, as long as the native side runs every call in the same
// world: this state lives in the world's global object. Results are JSON strings.
if (!globalThis.__openidea) {
  const MAX_ELEMENTS = 600;
  // ref → { el: WeakRef, tag, role, name }: what the element was, to find it again when re-rendered.
  const refs = new Map();
  const ids = new WeakMap();
  let next = 1;
  const refOf = (el, role, name) => {
    let ref = ids.get(el);
    if (!ref) {
      ref = "e" + next++;
      ids.set(el, ref);
    }
    refs.set(ref, { el: new WeakRef(el), tag: el.tagName.toLowerCase(), role, name });
    return ref;
  };
  const lookup = (ref) => {
    const entry = refs.get(ref);
    if (!entry) return null;
    const el = entry.el.deref();
    if (el && el.isConnected) return el;
    // A framework replaced the node with an equal one: only a single, named match counts.
    if (!entry.name) return null;
    const twins = Array.from(document.getElementsByTagName(entry.tag)).filter(
      (c) => rendered(c) && roleOf(c) === entry.role && nameOf(c, entry.role) === entry.name,
    );
    if (twins.length !== 1) return null;
    const twin = twins[0];
    entry.el = new WeakRef(twin);
    if (!ids.has(twin)) ids.set(twin, ref);
    return twin;
  };
  const clip = (text, max) => {
    const t = String(text || "")
      .replace(/\s+/g, " ")
      .trim();
    return t.length > max ? t.slice(0, max - 1) + "…" : t;
  };
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK"]);
  const INPUT_ROLES = {
    button: "button",
    submit: "button",
    reset: "button",
    image: "button",
    file: "button",
    checkbox: "checkbox",
    radio: "radio",
    range: "slider",
    number: "spinbutton",
    search: "searchbox",
    hidden: null,
  };
  const TEXT_TAGS = new Set([
    "P",
    "LI",
    "TD",
    "TH",
    "DT",
    "DD",
    "LABEL",
    "PRE",
    "BLOCKQUOTE",
    "FIGCAPTION",
    "CAPTION",
    "SPAN",
    "DIV",
    "CODE",
    "STRONG",
    "EM",
    "SMALL",
  ]);
  const INTERACTIVE = new Set([
    "button",
    "link",
    "checkbox",
    "radio",
    "switch",
    "tab",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "combobox",
    "textbox",
    "searchbox",
    "slider",
    "spinbutton",
    "listbox",
    "treeitem",
  ]);
  const isSecret = (el) => {
    const type = (el.getAttribute("type") || "").toLowerCase();
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
    return (
      type === "password" ||
      ac.includes("current-password") ||
      ac.includes("new-password") ||
      ac.includes("one-time-code")
    );
  };
  const roleOf = (el) => {
    const explicit = (el.getAttribute("role") || "").trim().split(/\s+/)[0];
    if (explicit && explicit !== "presentation" && explicit !== "none" && explicit !== "generic") return explicit;
    switch (el.tagName) {
      case "A":
        return el.hasAttribute("href") ? "link" : null;
      case "BUTTON":
      case "SUMMARY":
        return "button";
      case "SELECT":
        return el.multiple || el.size > 1 ? "listbox" : "combobox";
      case "TEXTAREA":
        return "textbox";
      case "OPTION":
        return "option";
      case "IMG":
        return el.getAttribute("alt") ? "img" : null;
      case "H1":
      case "H2":
      case "H3":
      case "H4":
      case "H5":
      case "H6":
        return "heading";
      case "INPUT": {
        const type = (el.getAttribute("type") || "text").toLowerCase();
        return type in INPUT_ROLES ? INPUT_ROLES[type] : "textbox";
      }
      case "DIALOG":
        return "dialog";
      default:
        if (el.isContentEditable && el.hasAttribute("contenteditable")) return "textbox";
        return TEXT_TAGS.has(el.tagName) ? "text" : null;
    }
  };
  const ownText = (el) => {
    for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    return false;
  };
  const nameOf = (el, role) => {
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return clip(aria, 120);
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const text = by
        .split(/\s+/)
        .map((id) => (document.getElementById(id) || {}).innerText || "")
        .join(" ");
      if (text.trim()) return clip(text, 120);
    }
    if (el.labels && el.labels.length) {
      const text = Array.from(el.labels, (l) => l.innerText).join(" ");
      if (text.trim()) return clip(text, 120);
    }
    if (el.tagName === "INPUT" && /^(button|submit|reset)$/i.test(el.type)) return clip(el.value, 120);
    if (el.tagName === "IMG") return clip(el.getAttribute("alt"), 120);
    if (
      role === "textbox" ||
      role === "searchbox" ||
      role === "combobox" ||
      role === "spinbutton" ||
      role === "slider"
    ) {
      return clip(el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "", 120);
    }
    const text = clip(el.innerText || el.textContent, role === "text" ? 300 : 120);
    return text || clip(el.getAttribute("title") || "", 120);
  };
  const valueOf = (el, role) => {
    if (el.tagName === "SELECT") return clip(Array.from(el.selectedOptions, (o) => o.text).join(", "), 200);
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      if (/^(button|submit|reset|checkbox|radio|image|file)$/i.test(el.type || "")) return null;
      if (isSecret(el)) return el.value ? "••••" : "";
      return clip(el.value, 200);
    }
    if (role === "textbox" && el.isContentEditable) return clip(el.innerText, 200);
    return null;
  };
  const rendered = (el) => {
    const rects = el.getClientRects();
    for (const r of rects) if (r.width > 0 && r.height > 0) return true;
    return false;
  };

  const read = () => {
    const out = [];
    let truncated = false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visit = (root, inText, inControl) => {
      for (let el = root.firstElementChild; el; el = el.nextElementSibling) {
        if (out.length >= MAX_ELEMENTS) {
          truncated = true;
          return;
        }
        if (SKIP.has(el.tagName) || el.getAttribute("aria-hidden") === "true" || el.hidden) continue;
        const display = el.getClientRects().length ? null : getComputedStyle(el).display;
        if (display !== null && display !== "contents") continue;
        let role = roleOf(el);
        const interactive = !!role && INTERACTIVE.has(role);
        if (role === "text" && (inText || inControl || !ownText(el))) role = null;
        let emitted = false;
        if (role && display === null && rendered(el) && getComputedStyle(el).visibility !== "hidden") {
          const name = nameOf(el, role);
          if (name || interactive) {
            const r = el.getBoundingClientRect();
            const item = {
              ref: refOf(el, role, name),
              role,
              name,
              inView: r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw,
            };
            const value = valueOf(el, role);
            if (value !== null) item.value = value;
            if (role === "heading")
              item.level = Number(el.getAttribute("aria-level") || el.tagName.slice(1)) || undefined;
            if (role === "checkbox" || role === "radio" || role === "switch") {
              item.checked = el.checked !== undefined ? !!el.checked : el.getAttribute("aria-checked") === "true";
            }
            if (el.disabled || el.getAttribute("aria-disabled") === "true") item.disabled = true;
            if (role === "link") item.href = clip(el.href, 200);
            out.push(item);
            emitted = true;
          }
        }
        const childInText = inText || (emitted && role === "text");
        const childInControl = inControl || (emitted && interactive && role !== "dialog");
        if (el.shadowRoot) visit(el.shadowRoot, childInText, childInControl);
        visit(el, childInText, childInControl);
      }
    };
    if (document.body) visit(document.body, false, false);
    return { url: location.href, title: document.title, elements: out, truncated };
  };

  // Two frames for the scroll to land; a hidden page (an IDE popup covers it, or the window is in
  // the background) draws no frames, so a timer stands in.
  const frame = () =>
    new Promise((resolve) => {
      setTimeout(resolve, 100);
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  const describe = (el) => {
    const role = roleOf(el) || el.tagName.toLowerCase();
    const name = nameOf(el, role);
    return name ? role + ' "' + name + '"' : role;
  };

  const resolve = async (ref, scroll) => {
    const el = lookup(ref);
    if (!el) return { ok: false, error: "stale" };
    if (scroll) {
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      await frame();
    }
    const r = el.getBoundingClientRect();
    const role = roleOf(el) || "";
    let coveredBy = null;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit && hit !== el && !el.contains(hit) && !(hit.contains(el) && hit.tagName === "LABEL")) {
      const label = hit.closest("label");
      if (!(label && (label.control === el || label.contains(el)))) coveredBy = describe(hit);
    }
    return {
      ok: true,
      rect: { x: r.left, y: r.top, width: r.width, height: r.height },
      tag: el.tagName.toLowerCase(),
      inputType: el.getAttribute("type"),
      autocomplete: el.getAttribute("autocomplete"),
      role,
      name: nameOf(el, role),
      disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
      editable:
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        (el.tagName === "INPUT" &&
          !/^(button|submit|reset|checkbox|radio|image|file|range|color|hidden)$/i.test(el.type || "")) ||
        el.isContentEditable,
      coveredBy,
    };
  };

  const type = (ref, text) => {
    const el = lookup(ref);
    if (!el) return { ok: false, error: "stale" };
    if (isSecret(el)) return { ok: false, error: "secret" };
    if (el.tagName === "SELECT") {
      const want = String(text).trim().toLowerCase();
      const option = Array.from(el.options).find(
        (o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want,
      );
      if (!option)
        return {
          ok: false,
          error:
            'No option is called "' +
            text +
            '": options are ' +
            Array.from(el.options, (o) => o.text.trim()).join(", "),
        };
      el.value = option.value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true };
    }
    const field = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
    if (!field && !el.isContentEditable) return { ok: false, error: "notEditable" };
    el.focus({ preventScroll: true });
    if (field) el.select();
    else {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch (_) {
      inserted = false;
    }
    const now = field ? el.value : el.innerText;
    if (!inserted || (text && !String(now).includes(text))) {
      if (field) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
        if (setter && setter.set) setter.set.call(el, text);
        else el.value = text;
      } else el.textContent = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return { ok: true };
  };

  Object.defineProperty(globalThis, "__openidea", {
    value: Object.freeze({
      read: () => JSON.stringify(read()),
      resolve: async (ref, scroll) => JSON.stringify(await resolve(ref, scroll)),
      type: (ref, text) => JSON.stringify(type(ref, text)),
    }),
  });
}
