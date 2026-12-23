/** The pages of Table for Two, drawn as the design files of the sample book. */

const STYLE = `*{box-sizing:border-box}body{margin:0;background:#fff;color:#1c1c1c;font:400 12px/1.4 Inter,system-ui,sans-serif}
.hh{height:38px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid #ececec;font-weight:600;color:#1f4e55}
.hh .mu{font-weight:400}.bb{padding:10px 12px;display:flex;flex-direction:column;gap:8px}.bare{padding:0}
.h1{font-size:15px;font-weight:600}.big{font-size:19px;line-height:24px}.mu{color:#666}
.bx{border:1px solid #e3e3e3;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:4px}
.rw{display:flex;justify-content:space-between;gap:8px}.tt{font-weight:600;border-top:1px solid #ececec;padding-top:4px;margin-top:2px}
.in{height:30px;border:1px solid #cfcfcf;border-radius:6px;display:flex;align-items:center;padding:0 8px;color:#666}
.two{display:flex;gap:8px}.two>*{flex:1}
.pay{height:36px;border-radius:8px;background:#1f4e55;color:#fff;font-weight:600;display:flex;align-items:center;justify-content:center}.alt{background:#2f7f86}
.ft{background:#f3f1ec;border-top:1px solid #e3ded2;padding:8px 12px;display:flex;justify-content:space-between;color:#555;font-size:11px}
.over{position:absolute;left:0;right:0;bottom:0;height:54px;align-items:center}
.er{background:#fdecec;border:1px solid #f1b9b9;color:#8d2323;border-radius:6px;padding:6px 8px}
.im{background:linear-gradient(160deg,#d9d2c2,#a9b9b4);border-radius:8px;color:#3c4a48;font-size:11px;display:flex;align-items:flex-end;padding:6px 8px}
.lg{font-weight:600;font-size:15px;color:#1f4e55}
.bk{display:grid;grid-template-columns:48px 1fr auto 64px;gap:10px;align-items:center;height:34px;border-top:1px solid #ececec}.bk:first-child{border-top:0}
.nx{background:#e6f0f1;margin:0 -8px;padding:0 8px;border-radius:6px;border-top-color:transparent}
.tg{display:grid;grid-template-columns:58px repeat(10,1fr);grid-auto-rows:34px;align-items:center}.ho{grid-column:span 2;font-size:11px;color:#666}
.bl{height:26px;border-radius:5px;background:#e6f0f1;color:#1f4e55;font-size:11px;font-weight:600;padding:0 7px;display:flex;align-items:center;white-space:nowrap;overflow:hidden}
.nw{background:#1f4e55;color:#fff}.fr{height:26px;border-radius:5px;border:1px dashed #cfcfcf}`;

const file = (body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body>${body}</body></html>`;
const head = (right: string) => `<div class="hh"><span>Table for Two</span><span class="mu">${right}</span></div>`;
const row = (a: string, b: string, c = "") => `<div class="rw ${c}"><span>${a}</span><span>${b}</span></div>`;
const field = (t: string) => `<div class="in">${t}</div>`;
const two = (a: string, b: string) => `<div class="two">${field(a)}${field(b)}</div>`;
const picture = (t: string, height: number) => `<div class="im" style="height:${height}px">${t}</div>`;
const pay = (t: string, c = "") => `<div class="pay ${c}">${t}</div>`;
const foot = `<div class="ft"><span>Questions? Call 555 0142</span></div>`;
const page = (right: string, body: string) => file(`${head(right)}<div class="bb">${body}</div>${foot}`);
const part = (body: string) => file(`<div class="bb bare">${body}</div>`);

const box = `<div class="bx">${row("Sat 9 Jan, 19:30", "2 guests")}${row("Window table", "Table 7", "mu")}${row("Deposit", "$20.00")}${row("To pay now", "$20.00", "tt")}</div>`;

/** The checkout: as it is, with the footer over Pay (`covered`), or after a declined card. */
export function checkout(how: "now" | "covered" | "declined" = "now"): string {
  const error =
    how === "declined"
      ? `<div class="er"><b>Your card was declined.</b> Your table is held for 10 minutes. Try another card.</div>`
      : "";
  const end = `<div class="ft ${how === "covered" ? "over" : ""}"><span>Questions? Call 555 0142</span><span>Terms</span></div>`;
  return file(
    `${head("Step 3 of 3")}<div class="bb"><span class="h1">Confirm and pay</span>${box}${error}${field("Card number")}${two("MM / YY", "CVC")}${pay("Pay $20.00")}</div>${end}`,
  );
}

export const home = page(
  "Menu",
  `${picture("Photo", 120)}<span class="h1 big">A quiet table by the river</span><span class="mu">Dinner, Tuesday to Sunday.</span>${pay("Book a table")}`,
);
export const menu = page(
  "Menu",
  `<span class="h1">Tonight</span>${picture("Photo", 64)}${row("Beetroot and goat cheese", "$9")}${row("River trout, dill", "$21")}${row("Mushroom risotto", "$17")}${row("Lemon tart", "$8")}${pay("Book a table", "alt")}`,
);
export const hours = page(
  "Hours",
  `<span class="h1">Opening hours</span><div class="bx">${row("Tuesday to Thursday", "17 to 22")}${row("Friday, Saturday", "17 to 23")}${row("Sunday", "12 to 21")}${row("Monday", "Closed", "mu")}</div>${pay("Book a table")}`,
);
export const contact = page(
  "Contact",
  `<span class="h1">Find us</span>${picture("Map", 96)}<span>12 Quay Street</span><span class="mu">Parking behind the house.</span>${pay("Call 555 0142")}`,
);
export const booking = page(
  "Step 1 of 3",
  `<span class="h1">Book a table</span>${two("Sat 9 Jan", "19:30")}${two("2 guests", "Window table")}${field("Your name")}${field("Email")}${pay("Hold my table")}`,
);

const guests = (table: string) => `<div class="bx">${row("Guests", "2")}${row("Window table", table)}</div>`;
export const email = (table = "Table 7", date = "h1 big") =>
  file(
    `${head("Email")}<div class="bb"><span>Your table is booked</span><span class="${date}">Sat 9 Jan, 19:30</span>${guests(table)}<span class="mu">Need to change something? Call 555&nbsp;0142.</span></div>`,
  );

export const parts = {
  header: file(head("Email")),
  summary: file(`<div class="bb">${guests("Table 7")}</div>`),
  order: part(box),
  card: part(`${field("Card number")}${two("MM / YY", "CVC")}`),
  pay: part(pay("Pay $20.00")),
  button: part(pay("Book a table")),
  field: part(field("Your name")),
  box: part(
    `<div class="bx"><div class="rw"><b>Card</b><span>2 guests</span></div>${row("Window table", "Table 7", "mu")}</div>`,
  ),
  footer: file(foot),
  error: part(`<div class="er"><b>Your card was declined.</b> Try another card.</div>`),
  logo: part(`<span class="lg">Table for Two</span>`),
};
export const photo = (name: string) => part(picture(name, 56));

const BOOKINGS: readonly [string, string, number, number][] = [
  ["18:30", "Okafor", 4, 4],
  ["18:30", "Lind", 2, 1],
  ["19:00", "Silva", 2, 3],
  ["19:00", "Chen", 6, 5],
  ["19:30", "Novak", 2, 7],
  ["20:00", "Haddad", 3, 2],
  ["20:30", "Moreau", 2, 1],
  ["20:30", "Ito", 4, 4],
];
const evening = head("Sat 9 Jan · 8 bookings");

export const byTime = file(
  `${evening}<div class="bb"><span class="h1">Next to arrive</span><div>${BOOKINGS.map(
    ([time, name, count, table], i) =>
      `<div class="bk ${i < 2 ? "nx" : ""}"><b>${time}</b><span>${name}</span><span class="mu">${count} guests</span><span>Table ${table}</span></div>`,
  ).join("")}</div></div>`,
);

/** Half hours from 18:00: free before, then who sits there. */
const TABLES: readonly (readonly [number, string][])[] = [
  [
    [1, ""],
    [4, "*Lind · 2"],
    [4, "Moreau · 2"],
    [1, ""],
  ],
  [
    [4, ""],
    [4, "Haddad · 3"],
    [2, ""],
  ],
  [
    [2, ""],
    [4, "Silva · 2"],
    [4, ""],
  ],
  [
    [1, ""],
    [4, "*Okafor · 4"],
    [4, "Ito · 4"],
    [1, ""],
  ],
  [
    [2, ""],
    [5, "Chen · 6"],
    [3, ""],
  ],
  [[10, ""]],
  [
    [3, ""],
    [4, "Novak · 2"],
    [3, ""],
  ],
  [[10, ""]],
];
export const byTable = file(
  `${evening}<div class="bb"><span class="h1">Tables tonight</span><div class="tg"><span></span>${[18, 19, 20, 21, 22]
    .map((h) => `<span class="ho">${h}</span>`)
    .join("")}${TABLES.map(
    (blocks, i) =>
      `<b>Table ${i + 1}</b>${blocks
        .map(
          ([width, who]) =>
            `<span class="${!who ? "fr" : who.startsWith("*") ? "bl nw" : "bl"}" style="grid-column:span ${width}">${who.replace("*", "")}</span>`,
        )
        .join("")}`,
  ).join("")}</div></div>`,
);

// ---------------------------------------------------------------------------
// Trattoria Nove: what a guest sees when the kitchen is closed

const SHOP = `*{box-sizing:border-box}html,body{height:100%}body{margin:0;display:flex;flex-direction:column;background:#fffdf9;color:#1f2328;font:400 13px/18px Inter,system-ui,sans-serif}
.top{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 10px}.top b{font-size:16px}.gr{color:#6b6f76;font-size:12px}
.note{margin:0 12px 6px;padding:10px 12px;border-radius:10px;background:#fff1e6;border:1px solid #f3c9a5;color:#7a4a2b;font-size:12px}.note b{display:block;font-size:13px;color:#9a3412}
.dishes{flex:1;padding:0 16px;overflow:hidden}.dish{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid #efe9df}.off{opacity:.45}
.dish i{flex:none;width:44px;height:44px;border-radius:8px;background:#f0e6d6}.dish span{flex:1}.dish b,.dish small{display:block}.dish small{color:#6b6f76;font-size:12px}
.dish u{flex:none;width:26px;height:26px;border:1px solid #d9d2c5;border-radius:13px;color:#6b6f76;line-height:24px;text-align:center;text-decoration:none}
.end{padding:10px 12px 14px}.act{height:40px;border-radius:10px;background:#c2410c;color:#fff;font-weight:600;line-height:40px;text-align:center}
.line{border:1px solid #d9d2c5;background:none;color:inherit;line-height:38px}
.mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:0 24px;text-align:center}.mid b{font-size:16px}.mid .gr{font-size:13px}
.mid i{width:56px;height:56px;border-radius:28px;background:#fff1e6;border:1px solid #f3c9a5}.mid .go{color:#c2410c;font-size:13px;font-weight:600}
.ghost{border:1px dashed #b9b2a6;background:none;color:#6b6f76;font-weight:400}.bar{flex:1;height:10px;border-radius:3px;background:#ece5d8}`;

const shop = (body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${SHOP}</style></head><body>${body}</body></html>`;
const shopTop = `<div class="top"><b>Trattoria Nove</b><span class="gr">Pickup</span></div>`;
const DISHES = [
  ["Margherita", "€ 9"],
  ["Cacio e pepe", "€ 12"],
  ["Tiramisù", "€ 6"],
  ["Espresso", "€ 2"],
] as const;
const dishes = (off: string) =>
  `<div class="dishes">${DISHES.map(([name, price]) => `<div class="dish ${off}"><i></i><span><b>${name}</b><small>${price}</small></span><u>+</u></div>`).join("")}</div>`;
const end = (words: string, how = "") => `<div class="end"><div class="act ${how}">${words}</div></div>`;

export const closedBanner = shop(
  `${shopTop}<div class="note"><b>Closed now</b>Opens tomorrow at 11:00</div>${dishes("off")}${end("Order for tomorrow")}`,
);
export const closedPage = shop(
  `${shopTop}<div class="mid"><i></i><b>The kitchen is closed</b><span class="gr">We open again tomorrow at 11:00.</span><span class="go">See the menu</span></div>${end("Tell me when it opens", "line")}`,
);
export const closedSketch = shop(
  `<div class="top"><span class="bar" style="flex:none;width:120px"></span></div><div class="note ghost">Say it is closed, and when it opens</div><div class="dishes">${DISHES.map(() => `<div class="dish"><i></i><span class="bar"></span></div>`).join("")}</div>${end("What can the guest still do?", "ghost")}`,
);
export const photoMenu = shop(`${shopTop}${dishes("")}${end("Order")}`);
export const tablePlan = shop(
  `${shopTop}<div class="mid"><b>Tables tonight</b><span class="gr">Drag a booking onto a table.</span></div>${end("Save the plan")}`,
);

/** What the Tester's phone showed: the banner over the menu, with a button as wide as `button`, 224 x 400. */
export const closedShot = (button = 200) => {
  const words = (x: number, y: number, text: string, over: string) => `<text x="${x}" y="${y}" ${over}>${text}</text>`;
  const list = DISHES.map(([name, price], i) => {
    const y = 107 + i * 65;
    return `<g opacity=".45"><path d="M16 ${y}h192" stroke="#efe9df"/><rect x="16" y="${y + 10}" width="44" height="44" rx="8" fill="#f0e6d6"/>${words(70, y + 29, name, 'font-size="13" font-weight="600"')}${words(70, y + 46, price, 'font-size="12" fill="#6b6f76"')}<circle cx="195" cy="${y + 32}" r="13" fill="none" stroke="#d9d2c5"/>${words(195, y + 36, "+", 'font-size="13" text-anchor="middle" fill="#6b6f76"')}</g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="400" viewBox="0 0 224 400" font-family="Inter, system-ui, sans-serif" fill="#1f2328"><path d="M0 0h224v400H0z" fill="#fffdf9"/>${words(16, 29, "Trattoria Nove", 'font-size="16" font-weight="600"')}${words(208, 28, "Pickup", 'font-size="12" text-anchor="end" fill="#6b6f76"')}<rect x="12.5" y="42.5" width="199" height="57" rx="10" fill="#fff1e6" stroke="#f3c9a5"/>${words(25, 66, "Closed now", 'font-size="13" font-weight="600" fill="#9a3412"')}${words(25, 85, "Opens tomorrow at 11:00", 'font-size="12" fill="#7a4a2b"')}${list}<path d="M0 336h224v64H0z" fill="#fffdf9"/><rect x="${(224 - button) / 2}" y="346" width="${button}" height="40" rx="10" fill="#c2410c"/>${words(112, 371, "Order for tomorrow", 'font-size="13" font-weight="600" text-anchor="middle" fill="#fff"')}</svg>`;
};
