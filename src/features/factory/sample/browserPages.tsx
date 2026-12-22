/** The browser's pages in a plain browser: one small page of Table for Two that stands for the native one. */
import type { BrowserPagesService, EmbeddedPageProps, EmbeddedPageState } from "@/workbench/contributions";

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><style>
body{margin:0;padding:24px 20px;font:15px/1.5 system-ui;color:#2b2622;background:#fbf8f4}
h1{margin:0 0 4px;font-size:22px}p{margin:0 0 16px;color:#6d6259}
.closed{padding:10px 12px;border-radius:8px;background:#f3e3d8;color:#7c3d1b}
li{display:flex;justify-content:space-between;padding:10px 0;border-top:1px solid #e8e0d7}ul{margin:16px 0;padding:0}
button{width:100%;padding:12px;border:0;border-radius:8px;background:#7c3d1b;color:#fff;font:inherit}
</style><h1>Trattoria Nove</h1><p>Your order for pick-up</p><div class="closed"><b>Closed now.</b> We open at 11:30.</div>
<ul><li>Tagliatelle al ragù<span>€ 14</span></li><li>Insalata verde<span>€ 6</span></li></ul>
<button>Order for tomorrow</button>`;

function SamplePage({ size }: EmbeddedPageProps) {
  return (
    <div
      data-sample-page
      style={{
        display: "grid",
        gridTemplate: "minmax(0, 1fr) / minmax(0, 1fr)",
        placeItems: "center",
        flex: 1,
        minWidth: 0,
        padding: 24,
        background: "var(--bg-frame)",
      }}
    >
      <iframe
        title="Trattoria Nove"
        srcDoc={PAGE}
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
  session: null,
  doing: null,
  tookOver: false,
  focused: false,
  ...over,
});

/** `driven`: the page the agent session works in. */
export function samplePages(driven?: { session: string; url: string }): BrowserPagesService {
  let pages: ReadonlyMap<string, EmbeddedPageState> = new Map(
    driven ? [["driven", fresh(driven.url, { session: driven.session, canGoBack: true, refused: [409] })]] : [],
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
