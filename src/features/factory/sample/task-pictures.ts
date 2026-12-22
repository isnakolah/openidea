/** Pictures the sample's Testers recorded: the product, drawn as SVG. */

const INK = "#1f2430";
const DIM = "#6b7280";
const LINE = "#c9ccd6";

const text = (x: number, y: number, words: string, over = "") => {
  // An attribute may stand only once in an element.
  const size = over.includes("font-size") ? "" : ' font-size="12"';
  const fill = over.includes("fill=") ? "" : ` fill="${INK}"`;
  return `<text x="${x}" y="${y}"${size}${fill} ${over}>${words}</text>`;
};
const box = (x: number, y: number, w: number, h: number) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff" stroke="${LINE}"/>`;
const frame = (w: number, h: number, inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="system-ui, sans-serif"><rect width="${w}" height="${h}" rx="12" fill="#fff"/>${inside}</svg>`;

const note = (x: number, y: number, n: number, words: string) =>
  `<rect x="${x}" y="${y}" width="118" height="22" rx="4" fill="#fff4d6" stroke="#d9a400"/><circle cx="${x + 11}" cy="${y + 11}" r="7" fill="#d9a400"/><text x="${x + 11}" y="${y + 14.5}" font-size="10" text-anchor="middle" fill="#fff">${n}</text><text x="${x + 22}" y="${y + 15}" font-size="10" fill="${INK}">${words}</text>`;

/** The checkout page at 375 px: A with the footer over Pay, B fixed, or the Designer's layout. */
export function checkoutPicture(of: "A" | "B" | "layout"): string {
  const pay = of === "A" ? 402 : 366;
  const footer =
    of === "A"
      ? `<rect x="0" y="388" width="300" height="54" fill="#e9ebf2"/><rect x="1" y="389" width="298" height="52" fill="none" stroke="#d1343b" stroke-width="2"/>${text(16, 419, "Questions? Call 555 0142", 'font-size="11"')}${text(250, 419, "Terms", 'font-size="11"')}`
      : `<line x1="0" x2="300" y1="420" y2="420" stroke="${LINE}"/>${text(16, 440, "Questions? Call 555 0142", `font-size="11" fill="${DIM}"`)}${text(250, 440, "Terms", `font-size="11" fill="${DIM}"`)}`;
  return frame(
    300,
    of === "A" ? 442 : 456,
    text(16, 28, "Table for Two", 'font-weight="600"') +
      text(222, 28, "Step 3 of 3", `fill="${DIM}"`) +
      `<line x1="0" x2="300" y1="42" y2="42" stroke="${LINE}"/>` +
      text(16, 70, "Confirm and pay", 'font-size="17" font-weight="600"') +
      box(16, 84, 268, 92) +
      text(28, 106, "Sat 9 Jan, 19:30", 'font-weight="600"') +
      text(222, 106, "2 guests") +
      text(28, 128, "Window table", `fill="${DIM}"`) +
      text(228, 128, "Table 7", `fill="${DIM}"`) +
      text(28, 160, "Deposit", 'font-weight="600"') +
      text(236, 160, "$20.00", 'font-weight="600"') +
      box(16, 190, 268, 34) +
      text(28, 211, "Card number", `fill="${DIM}"`) +
      box(16, 234, 128, 34) +
      text(28, 255, "Expiry", `fill="${DIM}"`) +
      box(156, 234, 128, 34) +
      text(168, 255, "Code", `fill="${DIM}"`) +
      box(16, 278, 268, 34) +
      text(28, 299, "Name on card", `fill="${DIM}"`) +
      text(16, 340, "You can cancel until Friday 18:00.", `fill="${DIM}" font-size="11"`) +
      `<rect x="16" y="${pay}" width="268" height="38" rx="8" fill="#2d6cdf"/><text x="150" y="${pay + 24}" font-size="13" font-weight="600" fill="#fff" text-anchor="middle">Pay $20.00</text>` +
      footer +
      (of === "layout" ? note(172, 346, 1, "Pay, not fixed") + note(172, 400, 2, "Footer scrolls") : ""),
  );
}

export const bookingPicture = () =>
  frame(
    300,
    420,
    text(16, 28, "Table for Two", 'font-weight="600"') +
      text(222, 28, "Step 1 of 3", `fill="${DIM}"`) +
      `<line x1="0" x2="300" y1="42" y2="42" stroke="${LINE}"/>` +
      text(16, 72, "Book a table", 'font-size="17" font-weight="600"') +
      [
        ["Sat 9 Jan", 16, 88, 130],
        ["19:30", 154, 88, 130],
        ["2 guests", 16, 132, 130],
        ["Window table", 154, 132, 130],
        ["Your name", 16, 176, 268],
        ["Email", 16, 220, 268],
      ]
        .map(([t, x, y, w]) => box(+x!, +y!, +w!, 34) + text(+x! + 12, +y! + 21, String(t)))
        .join("") +
      box(16, 266, 268, 52) +
      text(28, 288, "Table 7 is free at 19:30") +
      text(28, 306, "Held for 10 minutes while you book", `fill="${DIM}" font-size="11"`) +
      `<rect x="16" y="332" width="268" height="38" rx="8" fill="#2d6cdf"/><text x="150" y="356" font-size="13" font-weight="600" fill="#fff" text-anchor="middle">Hold my table</text>` +
      text(16, 402, "Questions? Call 555 0142", `font-size="11" fill="${DIM}"`) +
      text(250, 402, "Terms", `font-size="11" fill="${DIM}"`),
  );

export const emailPicture = () =>
  frame(
    260,
    210,
    text(14, 26, "Table for Two", 'font-weight="600"') +
      text(214, 26, "Email", `fill="${DIM}"`) +
      `<line x1="0" x2="260" y1="38" y2="38" stroke="${LINE}"/>` +
      text(14, 66, "Your table is booked", 'font-size="16" font-weight="600"') +
      box(14, 80, 232, 62) +
      text(26, 104, "Sat 9 Jan, 19:30", 'font-weight="600"') +
      text(188, 104, "2 guests") +
      text(26, 128, "Window table", `fill="${DIM}"`) +
      text(192, 128, "Table 7", `fill="${DIM}"`) +
      text(14, 168, "Need to change something?", `fill="${DIM}"`) +
      text(14, 186, "Call 555 0142.", `fill="${DIM}"`),
  );

export const floorPicture = () => {
  const table = (x: number, y: number, w: number, n: number, dash = "") =>
    `<rect x="${x}" y="${y}" width="${w}" height="40" rx="6" fill="#fff" stroke="${INK}" ${dash && 'stroke-dasharray="4 3"'}/><text x="${x + w / 2}" y="${y + 25}" text-anchor="middle" font-size="13" font-weight="600" fill="${INK}">${n}</text>`;
  return frame(
    560,
    236,
    text(12, 24, "Floor plan", 'font-weight="600"') +
      text(450, 24, "Saturday evening") +
      box(12, 38, 536, 186) +
      table(44, 60, 54, 1) +
      table(44, 142, 54, 2) +
      table(172, 60, 88, 4) +
      table(172, 142, 54, 5) +
      table(438, 60, 54, 7, "dash") +
      table(336, 134, 54, 7) +
      text(462, 212, "Window side", `fill="${DIM}"`),
  );
};

export const tablePlanPicture = () => {
  const t = (x: number, y: number, w: number, h: number, n: string, over = `stroke="${INK}"`) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fff" ${over}/><text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle" font-size="13" font-weight="600" fill="${INK}">${n}</text>`;
  return frame(
    480,
    440,
    t(40, 40, 80, 80, "1") +
      t(160, 40, 80, 80, "2") +
      t(280, 40, 80, 80, "3") +
      t(400, 40, 40, 80, "6") +
      t(40, 200, 80, 40, "8") +
      t(40, 320, 160, 80, "4") +
      t(360, 320, 80, 80, "5") +
      t(200, 200, 80, 40, "", 'stroke="#2d6cdf" stroke-width="2" stroke-dasharray="5 4"') +
      t(240, 200, 80, 40, "7", 'stroke="#d1343b" stroke-width="2"'),
  );
};
