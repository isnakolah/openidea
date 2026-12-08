// OpenIDEA's built-in browser: reports the page's console, fetch/XHR requests and navigation to
// the IDE (the pane's Console and Network drawer, and Claude's browser_console/browser_network).
// Runs in the page's own world at document start. A same-origin request without a
// `traceparent` gets one, so its server log lines can be matched to it.
(() => {
  if (window.__openideaObserved) return;
  Object.defineProperty(window, "__openideaObserved", { value: true });
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.openideaBrowser;
  if (!handler) return;
  const post = (message) => {
    try {
      handler.postMessage(JSON.stringify(message));
    } catch (_) {
      /* the view is closing */
    }
  };
  const format = (value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack || String(value);
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  };

  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const original = console[level];
    if (typeof original !== "function") continue;
    console[level] = function (...args) {
      post({ kind: "console", level, text: args.map(format).join(" ").slice(0, 4000) });
      return original.apply(this, args);
    };
  }
  window.addEventListener("error", (e) =>
    post({
      kind: "console",
      level: "error",
      text: (e.message || "Error") + (e.filename ? " (" + e.filename + ":" + e.lineno + ")" : ""),
    }),
  );
  window.addEventListener("unhandledrejection", (e) =>
    post({ kind: "console", level: "error", text: "Unhandled promise rejection: " + format(e.reason) }),
  );

  const hex = (bytes) =>
    Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
  const traceOf = (value) => {
    const m = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i.exec(String(value || "").trim());
    return m && !/^0+$/.test(m[1]) ? m[1].toLowerCase() : null;
  };
  const sameOrigin = (url) => {
    try {
      return new URL(url, location.href).origin === location.origin;
    } catch (_) {
      return false;
    }
  };
  let seq = 0;

  const nativeFetch = window.fetch;
  if (typeof nativeFetch === "function") {
    window.fetch = function (input, init) {
      const request = typeof Request !== "undefined" && input instanceof Request ? input : null;
      let url, method, headers;
      try {
        url = new URL(request ? request.url : String(input), location.href).href;
        method = String((init && init.method) || (request && request.method) || "GET").toUpperCase();
        headers = new Headers((init && init.headers) || (request ? request.headers : undefined));
      } catch (_) {
        return nativeFetch.apply(this, arguments);
      }
      let trace = traceOf(headers.get("traceparent"));
      let args = arguments;
      if (!trace && sameOrigin(url)) {
        trace = hex(16);
        headers.set("traceparent", "00-" + trace + "-" + hex(8) + "-01");
        args = request && !init ? [new Request(request, { headers })] : [input, Object.assign({}, init, { headers })];
      }
      const id = "f" + ++seq;
      const started = performance.now();
      post({ kind: "request", id, method, url, traceId: trace, via: "fetch" });
      return nativeFetch.apply(this, args).then(
        (response) => {
          post({ kind: "response", id, status: response.status, ms: performance.now() - started });
          return response;
        },
        (error) => {
          post({
            kind: "response",
            id,
            status: null,
            ms: performance.now() - started,
            error: String((error && error.message) || error),
          });
          throw error;
        },
      );
    };
  }

  const xhrs = new WeakMap();
  const proto = XMLHttpRequest.prototype;
  const open = proto.open;
  const send = proto.send;
  const setRequestHeader = proto.setRequestHeader;
  proto.open = function (method, url) {
    try {
      xhrs.set(this, {
        id: "x" + ++seq,
        method: String(method).toUpperCase(),
        url: new URL(url, location.href).href,
        trace: null,
      });
    } catch (_) {
      xhrs.delete(this);
    }
    return open.apply(this, arguments);
  };
  proto.setRequestHeader = function (name, value) {
    const meta = xhrs.get(this);
    if (meta && String(name).toLowerCase() === "traceparent") meta.trace = traceOf(value);
    return setRequestHeader.apply(this, arguments);
  };
  proto.send = function () {
    const meta = xhrs.get(this);
    if (meta) {
      if (!meta.trace && sameOrigin(meta.url)) {
        const trace = hex(16);
        try {
          setRequestHeader.call(this, "traceparent", "00-" + trace + "-" + hex(8) + "-01");
          meta.trace = trace;
        } catch (_) {
          /* not opened */
        }
      }
      const started = performance.now();
      post({ kind: "request", id: meta.id, method: meta.method, url: meta.url, traceId: meta.trace, via: "xhr" });
      this.addEventListener(
        "loadend",
        () =>
          post({
            kind: "response",
            id: meta.id,
            status: this.status || null,
            ms: performance.now() - started,
            error: this.status ? undefined : "The request failed",
          }),
        { once: true },
      );
    }
    return send.apply(this, arguments);
  };

  let shown = { url: "", title: "" };
  const nav = () => {
    if (location.href === shown.url && document.title === shown.title) return;
    shown = { url: location.href, title: document.title };
    post({ kind: "nav", url: shown.url, title: shown.title });
  };
  for (const name of ["pushState", "replaceState"]) {
    const original = history[name];
    history[name] = function () {
      const result = original.apply(this, arguments);
      nav();
      return result;
    };
  }
  window.addEventListener("popstate", nav);
  window.addEventListener("hashchange", nav);
  document.addEventListener("DOMContentLoaded", () => {
    nav();
    if (document.head)
      new MutationObserver(nav).observe(document.head, { childList: true, characterData: true, subtree: true });
  });
})();
