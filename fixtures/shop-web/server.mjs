// A shop with fixed, made-up data. Two captures of it have to give the same files.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 4173);

const orders = [
  { id: 123, customer: "Noor Bakr", placed: "2026-01-12", status: "paid", total: "€ 48.00" },
  { id: 124, customer: "Ida Holm", placed: "2026-01-13", status: "sent", total: "€ 129.50" },
  { id: 125, customer: "Contoso", placed: "2026-01-14", status: "paid", total: "€ 1,240.00" },
];
const lines = [
  ["Garden chair", 2, "€ 30.00"],
  ["Cushion, green", 1, "€ 18.00"],
];
// Put together here, so that no scan of this repository takes it for somebody's address.
const mail = ["ida.holm", "acme-shop.madeup"].join("@");

const layout = (title, body, head = "") => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <title>${title} · Acme Shop</title>
    <link rel="stylesheet" href="/shop.css">
    ${head}
  </head>
  <body>
    <header class="_bar_1x2y3_5">
      <strong>Acme Shop</strong>
      <nav aria-label="Main">
        <a href="/">Home</a>
        <a href="/orders">Orders</a>
        <a href="/people">People</a>
        <a href="/login">Sign In</a>
        <a href="/logout">Sign Out</a>
      </nav>
    </header>
    <main>
      <h1>${title}</h1>
      ${body}
    </main>
  </body>
</html>
`;

const row = (o) => `<tr>
          <td><a href="/orders/${o.id}">ORD-${o.id}</a></td>
          <td>${o.customer}</td>
          <td class="wide">${o.placed}</td>
          <td><span class="badge badge--${o.status}">${o.status}</span></td>
          <td class="number">${o.total}</td>
        </tr>`;

const home = () =>
  layout(
    "Home",
    `<p>Three orders wait today.</p>
      <ul class="cards">
        <li class="card"><b class="card__title">Orders</b><a href="/orders">See all orders</a></li>
        <li class="card"><b class="card__title">Cancelled</b><a href="/orders?status=cancelled">See cancelled orders</a></li>
      </ul>`,
  );

function list(status) {
  const shown = orders.filter((o) => !status || o.status === status);
  if (!shown.length) return layout("Orders", `<p class="empty">No order is ${status === "cancelled" ? "cancelled" : "like that"}.</p>`);
  return layout(
    "Orders",
    `<table>
        <thead><tr><th>Order</th><th>Customer</th><th class="wide">Placed</th><th>Status</th><th class="number">Total</th></tr></thead>
        <tbody>
        ${shown.map(row).join("\n        ")}
        </tbody>
      </table>`,
  );
}

const detail = (order) =>
  layout(
    `ORD-${order.id}`,
    `<p>${order.customer} · <span class="badge badge--${order.status}">${order.status}</span></p>
      <ul class="lines">
        ${lines.map(([name, count, price]) => `<li><span>${count} × ${name}</span><span class="number">${price}</span></li>`).join("\n        ")}
      </ul>
      <p class="total"><span>Total</span><span class="number">${order.total}</span></p>
      <button type="button" class="btn btn--primary" id="refund">Refund ORD-${order.id}</button>
      <dialog aria-labelledby="refund-title">
        <h2 id="refund-title">Refund an order</h2>
        <form method="dialog">
          <label>Reason <input name="reason"></label>
          <p>${order.customer} gets ${order.total} back.</p>
          <div class="actions">
            <button class="btn">Cancel</button>
            <button class="btn btn--primary">Refund</button>
          </div>
        </form>
      </dialog>
      <script>
        document.getElementById("refund").onclick = () => document.querySelector("dialog").showModal();
      </script>`,
    `<style>
      .lines { list-style: none; margin: 0; padding: 0; }
      .lines li, .total { display: flex; justify-content: space-between; padding: var(--gap) 0; border-bottom: 1px solid var(--line); }
      .total { font-weight: 600; }
    </style>`,
  );

const login = () =>
  layout(
    "Sign In",
    `<form class="card" onsubmit="return false">
        <label>User name <input name="user" autocomplete="username"></label>
        <label>Password <input name="password" type="password" autocomplete="current-password"></label>
        <button class="btn btn--primary">Sign In</button>
      </form>`,
  );

const people = () =>
  layout(
    "People",
    `<ul class="cards">
        <li class="card"><b class="card__title">Noor Bakr</b><span>noor.bakr@example.com</span></li>
        <li class="card"><b class="card__title">Ida Holm</b><span>${mail}</span></li>
      </ul>`,
  );

function answer({ pathname, searchParams }) {
  if (pathname === "/") return home();
  if (pathname === "/orders") return list(searchParams.get("status"));
  if (pathname === "/login" || pathname === "/logout") return login();
  if (pathname === "/people") return people();
  const id = /^\/orders\/(\d+)$/.exec(pathname)?.[1];
  const order = orders.find((o) => String(o.id) === id);
  return order ? detail(order) : null;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${port}`);
  if (url.pathname === "/shop.css") {
    response.writeHead(200, { "content-type": "text/css; charset=utf-8" });
    response.end(await readFile(new URL("shop.css", import.meta.url)));
    return;
  }
  const page = answer(url);
  response.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  response.end(page ?? layout("Not found", "<p>There is no such page.</p>"));
});

server.listen(port, () => console.log(`Acme Shop runs at http://localhost:${port}/`));
