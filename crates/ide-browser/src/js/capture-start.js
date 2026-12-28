// Written by `pnpm gen:capture` from capture/. Change it there.
/** Makes a page come out the same each time: no chance, no clock of its own. */

/** 2026-01-15 10:00 UTC, the moment every screen is drawn at. */
const NOW = Date.UTC(2026, 0, 15, 10);

/** A number made of a screen's id. */
function seedOf(id        )         {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * Runs in the page before anything else: what is random starts from `seed`. It must not use anything outside
 * itself, because only its own text goes to the page.
 */
function plantSeed(seed        )       {
  let state = seed >>> 0;
  // Mulberry32: small, and good enough for ids and made-up values.
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const fill =                                   (into   )    => {
    if (into) {
      const bytes = new Uint8Array(into.buffer, into.byteOffset, into.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(next() * 256);
    }
    return into;
  };
  const uuid = () => {
    // The book takes only ids that begin like this: they are samples for certain.
    const hex = [..."a0000000", ...Array.from({ length: 24 }, () => Math.floor(next() * 16).toString(16))];
    hex[12] = "4";
    hex[16] = "89ab"[Math.floor(next() * 4)] ;
    const text = hex.join("");
    return [text.slice(0, 8), text.slice(8, 12), text.slice(12, 16), text.slice(16, 20), text.slice(20)].join("-");
  };
  Math.random = next;
  Object.defineProperty(crypto, "getRandomValues", { configurable: true, value: fill });
  Object.defineProperty(crypto, "randomUUID", { configurable: true, value: uuid });
}

/**
 * Runs in the page before anything else: its clock says `start` now, and runs on, so what the page counts or waits
 * for still ends. A time the page names itself (`new Date("2026-02-03")`) stays. Like `plantSeed` it stands alone.
 */
function plantClock(start        )       {
  const Real = Date;
  const ahead = start - Real.now();
  const now = () => Real.now() + ahead;
  const planted = new Proxy(Real, {
    apply: () => new Real(now()).toString(),
    construct: (_, given, made) => Reflect.construct(Real, given.length ? given : [now()], made)          ,
    get: (of, name, asked) => (name === "now" ? now : (Reflect.get(of, name, asked)           )),
  });
  // `date.constructor` is the way around it that libraries take.
  Real.prototype.constructor = planted;
  globalThis.Date = planted;
}
