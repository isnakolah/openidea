// OpenIDEA's built-in browser: reports the page's console, fetch/XHR requests (headers, text
// bodies up to 256 KB), the document's own load and navigation to the IDE (the Console and
// Network tool windows, and Claude's browser_console/browser_network). Runs in the page's own
// world at document start. A same-origin request without a `traceparent` gets one, so its server
// log lines can be matched to it. What it captures stays in the IDE's memory.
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

  const MAX_BODY = 256 * 1024;
  const MAX_DOCUMENT = 5 * 1024 * 1024;
  const TEXT_TYPE = /^(?:text\/|application\/(?:[\w.+-]*\+)?(?:json|xml|javascript|x-www-form-urlencoded|graphql)\b)/i;
  const isText = (type) => !!type && TEXT_TYPE.test(type) && !/event-stream/i.test(type);
  const isJson = (type) => /^application\/(?:[\w.+-]*\+)?json\b/i.test(type || "");
  const headerList = (headers) => {
    const out = [];
    try {
      headers.forEach((value, name) => out.push([name, value]));
    } catch (_) {
      /* not iterable */
    }
    return out;
  };
  const sizeOf = (length, text) => {
    const n = Number(length);
    if (length !== null && length !== undefined && length !== "" && Number.isFinite(n)) return n;
    if (typeof text !== "string") return undefined;
    try {
      return new TextEncoder().encode(text).length;
    } catch (_) {
      return text.length;
    }
  };
  /** A request body as text, when it is text (forms and blobs are named, not read). */
  const bodyText = (body) => {
    if (body === undefined || body === null) return undefined;
    if (typeof body === "string") return body.slice(0, MAX_BODY);
    if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return body.toString();
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      const parts = [];
      body.forEach((value, name) => parts.push(name + "=" + (typeof value === "string" ? value : "[file]")));
      return parts.join("&").slice(0, MAX_BODY);
    }
    return undefined;
  };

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
      post({
        kind: "request",
        id,
        method,
        url,
        traceId: trace,
        via: "fetch",
        headers: headerList(headers),
        body: bodyText(init && init.body),
      });
      return nativeFetch.apply(this, args).then(
        (response) => {
          const type = response.headers.get("content-type") || "";
          const length = response.headers.get("content-length");
          post({
            kind: "response",
            id,
            status: response.status,
            ms: performance.now() - started,
            headers: headerList(response.headers),
            contentType: type,
            size: sizeOf(length),
          });
          if (isText(type) && response.type !== "opaque" && !(Number(length) > 4 * MAX_BODY)) {
            try {
              response
                .clone()
                .text()
                .then(
                  (text) => post({ kind: "body", id, text: text.slice(0, MAX_BODY), size: sizeOf(length, text) }),
                  () => {},
                );
            } catch (_) {
              /* the body was already used */
            }
          }
          return response;
        },
        (error) => {
          post({
            kind: "response",
            id,
            status: null,
            ms: performance.now() - started,
            error: String((error && error.message) || error),
            aborted: !!error && error.name === "AbortError",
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
        headers: [],
      });
    } catch (_) {
      xhrs.delete(this);
    }
    return open.apply(this, arguments);
  };
  proto.setRequestHeader = function (name, value) {
    const meta = xhrs.get(this);
    if (meta) {
      meta.headers.push([String(name), String(value)]);
      if (String(name).toLowerCase() === "traceparent") meta.trace = traceOf(value);
    }
    return setRequestHeader.apply(this, arguments);
  };
  const xhrHeaders = (xhr) =>
    String(xhr.getAllResponseHeaders() || "")
      .split(/\r?\n/)
      .map((line) => {
        const at = line.indexOf(":");
        return at > 0 ? [line.slice(0, at).trim(), line.slice(at + 1).trim()] : null;
      })
      .filter(Boolean);
  const xhrText = (xhr) => {
    try {
      if (xhr.responseType === "" || xhr.responseType === "text") return xhr.responseText;
      if (xhr.responseType === "json") return JSON.stringify(xhr.response);
    } catch (_) {
      /* not readable */
    }
    return undefined;
  };
  proto.send = function (body) {
    const meta = xhrs.get(this);
    if (meta) {
      if (!meta.trace && sameOrigin(meta.url)) {
        const trace = hex(16);
        const header = "00-" + trace + "-" + hex(8) + "-01";
        try {
          setRequestHeader.call(this, "traceparent", header);
          meta.trace = trace;
          meta.headers.push(["traceparent", header]);
        } catch (_) {
          /* not opened */
        }
      }
      const started = performance.now();
      let aborted = false;
      this.addEventListener("abort", () => (aborted = true), { once: true });
      post({
        kind: "request",
        id: meta.id,
        method: meta.method,
        url: meta.url,
        traceId: meta.trace,
        via: "xhr",
        headers: meta.headers,
        body: bodyText(body),
      });
      this.addEventListener(
        "loadend",
        () => {
          const type = this.getResponseHeader("content-type") || "";
          const length = this.getResponseHeader("content-length");
          const text = this.status && isText(type) ? xhrText(this) : undefined;
          post({
            kind: "response",
            id: meta.id,
            status: this.status || null,
            ms: performance.now() - started,
            error: this.status ? undefined : "The request failed",
            aborted,
            headers: this.status ? xhrHeaders(this) : [],
            contentType: type,
            size: sizeOf(length, text),
          });
          if (typeof text === "string") post({ kind: "body", id: meta.id, text: text.slice(0, MAX_BODY) });
        },
        { once: true },
      );
    }
    return send.apply(this, arguments);
  };

  // Connections that stay open: the page is ready without waiting for them.
  for (const name of ["EventSource", "WebSocket"]) {
    const Native = window[name];
    if (typeof Native !== "function") continue;
    window[name] = new Proxy(Native, {
      construct(target, args, made) {
        const stream = Reflect.construct(target, args, made);
        const id = "s" + ++seq;
        const closed = () => post({ kind: "stream", id, open: false });
        post({ kind: "stream", id, open: true });
        stream.addEventListener("close", closed);
        stream.addEventListener("error", () => stream.readyState === 2 && closed());
        return stream;
      },
    });
  }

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
  // The document itself: what the page knows of its own load, and a JSON document's text for the
  // viewer (the native view adds the status and headers it can't read).
  const loaded = () => {
    if (window.top !== window) return;
    let timing = null;
    try {
      timing = performance.getEntriesByType("navigation")[0] || null;
    } catch (_) {
      timing = null;
    }
    const type = document.contentType || "";
    let text;
    if (isJson(type) && document.body) text = String(document.body.innerText || "").slice(0, MAX_DOCUMENT);
    post({
      kind: "document",
      url: location.href,
      contentType: type,
      status: timing && timing.responseStatus ? timing.responseStatus : undefined,
      ms: timing ? timing.responseEnd - timing.startTime : undefined,
      size: timing && timing.encodedBodySize ? timing.encodedBodySize : undefined,
      text,
    });
  };
  document.addEventListener("DOMContentLoaded", () => {
    loaded();
    nav();
    if (document.head)
      new MutationObserver(nav).observe(document.head, { childList: true, characterData: true, subtree: true });
  });
})();
