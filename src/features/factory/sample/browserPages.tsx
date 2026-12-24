/** The browser's pages in a plain browser: one small page of Table for Two that stands for the native one. */
import { useEffect, useRef } from "react";
import type { BrowserPagesService, EmbeddedPageProps, EmbeddedPageState } from "@/workbench/contributions";

const dish = (name: string, price: string) =>
  `<li><i></i><div><b>${name}</b><small>${price}</small></div><em>+</em></li>`;

/** The design's own page: the shop after closing. */
const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><style>
*{box-sizing:border-box}
body{display:flex;flex-direction:column;height:100vh;margin:0;font:13px/18px Inter,system-ui,sans-serif;color:#1f2328;background:#fffdf9}
b,small{display:block;font-weight:600}small{font-size:12px;font-weight:400;color:#6b6f76}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 10px}h1{margin:0;font-size:16px;font-weight:600}
.closed{margin:0 12px 6px;padding:10px 12px;border:1px solid #f3c9a5;border-radius:10px;background:#fff1e6;color:#9a3412}
.closed small{color:#7a4a2b}
ul{flex:1;min-height:0;margin:0;padding:0 16px;overflow:hidden;list-style:none}
li{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid #efe9df;opacity:.45}
li div{flex:1}i{width:44px;height:44px;border-radius:8px;background:#f0e6d6}
em{width:26px;height:26px;border:1px solid #d9d2c5;border-radius:13px;font-style:normal;line-height:24px;text-align:center;color:#6b6f76}
footer{padding:10px 12px 14px}
button{width:100%;height:40px;border:0;border-radius:10px;background:#c2410c;color:#fff;font:inherit;font-weight:600}
</style><header><h1>Trattoria Nove</h1><small>Pickup</small></header>
<div class="closed"><b>Closed now</b><small>Opens tomorrow at 11:00</small></div>
<ul>${dish("Margherita", "€ 9")}${dish("Cacio e pepe", "€ 12")}${dish("Tiramisù", "€ 6")}${dish("Espresso", "€ 2")}</ul>
<footer><button>Order for tomorrow</button></footer>`;

function SamplePage({ size, className, onWidth }: EmbeddedPageProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el || !onWidth) return;
    const observer = new ResizeObserver(() => onWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [onWidth]);
  return (
    <div
      data-sample-page
      style={{
        display: "grid",
        gridTemplate: "minmax(0, 1fr) / minmax(0, 1fr)",
        placeItems: "center",
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        padding: 24,
        background: "var(--bg-frame)",
      }}
    >
      <iframe
        ref={frame}
        title="Trattoria Nove"
        srcDoc={PAGE}
        className={className}
        style={{ width: size.width, maxWidth: "100%", height: size.height, maxHeight: "100%", border: 0 }}
      />
    </div>
  );
}

const fresh = (url: string, over: Partial<EmbeddedPageState> = {}): EmbeddedPageState => ({
  address: url.replace(/^https?:\/\//, ""),
  url,
  loading: false,
  canGoBack: false,
  canGoForward: false,
  unavailable: null,
  errors: 0,
  requests: 14,
  refused: [],
  testClock: null,
  session: null,
  doing: null,
  tookOver: false,
  focused: false,
  ...over,
});

/** `driven`: the page the agent session works in. */
export function samplePages(driven?: { session: string; url: string }): BrowserPagesService {
  let pages: ReadonlyMap<string, EmbeddedPageState> = new Map(
    driven
      ? [
          [
            "driven",
            fresh(driven.url, {
              session: driven.session,
              canGoBack: true,
              canGoForward: true,
              refused: [409],
              testClock: "22:30",
            }),
          ],
        ]
      : [],
  );
  const listeners = new Set<() => void>();
  const change = (page: string, over: Partial<EmbeddedPageState>) => {
    const state = pages.get(page);
    if (!state) return;
    pages = new Map(pages).set(page, { ...state, ...over });
    listeners.forEach((l) => l());
  };
  return {
    pageOf: (session) => [...pages].find(([, state]) => state.session === session)?.[0] ?? null,
    open: (url) => {
      if (!pages.has(url)) pages = new Map(pages).set(url, fresh(url));
      return url;
    },
    count: () => pages.size,
    get: (page) => pages.get(page) ?? null,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => pages,
    navigate: (page, address) => {
      if (!address.trim() || address.includes(" ")) return false;
      change(page, { address, url: `http://${address}`, canGoBack: true });
      return true;
    },
    history: (page, op) => {
      if (op !== "reload") change(page, { canGoBack: op === "forward", canGoForward: op === "back" });
    },
    drive: (page, who) => change(page, { tookOver: who === "person" }),
    show: async () => {},
    inspect: () => {},
    Page: SamplePage,
  };
}
