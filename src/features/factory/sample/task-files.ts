/** Files of Table for Two as the worktrees hold them, for the editor of a plain browser. */
import { docBackend } from "@/editor/core/backend";

/** The folder the plain browser's sample project is in; every sample worktree is this one. */
export const ROOT = "/dev/acme-api";
export const inRoot = (path: string) => `${ROOT}/${path}`;

export const CHECKOUT = "src/checkout/CheckoutPage.tsx";
export const PAY_FOOTER = "src/checkout/PayFooter.tsx";
export const INSET = "src/layout/keyboardInset.ts";
export const DECLINED = "src/checkout/DeclinedMessage.tsx";
export const HOLD = "src/payments/rules/hold.ts";

export const checkoutAt0930 = `import { useState } from "react";
import { OrderSummary } from "./OrderSummary";
import { CardFields, emptyCard } from "./CardFields";
import { DeclinedNotice } from "./DeclinedNotice";
import { PayFooter } from "./PayFooter";
import { usePayment } from "./usePayment";

export function CheckoutPage({ booking }: Props) {
  const [card, setCard] = useState(emptyCard);
  const payment = usePayment(booking.id);

  return (
    <main className="checkout">
      <h1>Confirm and pay</h1>
      <OrderSummary
        items={booking.items}
        total={booking.deposit}
        time={booking.time}
      />
      {payment.declined && <DeclinedNotice heldFor={10} />}
      <CardFields value={card} onChange={setCard} />
      <button
        className="pay"
        disabled={payment.busy}
        onClick={() => payment.submit(card)}
      >
        Pay {formatMoney(booking.deposit)}
      </button>
    </main>
  );
}
`;

export const checkoutAt1026 = `export function CheckoutPage({ booking }: Props) {
  const [card, setCard] = useState(emptyCard);
  const payment = usePayment(booking.id);
  const inset = useKeyboardInset();

  return (
    <main className="checkout">
      <h1>Confirm and pay</h1>
      <OrderSummary
        items={booking.items}
        total={booking.deposit}
        time={booking.time}
      />
      {payment.declined && <DeclinedNotice heldFor={10} />}
      <CardFields value={card} onChange={setCard} />
      <PayButton
        amount={booking.deposit}
        busy={payment.busy}
        clearance={inset.bottom}
        onPay={() => payment.submit(card)}
      />
      <PayFooter phone={booking.phone} />
    </main>
  );
}
`;

// The specifier is spliced in, so that reading this file for its imports does not find one.
export const payFooter = `import styles from "${"./PayFooter.module.css"}";

type Props = { phone: string };

// Contact details and terms, at the bottom of checkout.
export function PayFooter({ phone }: Props) {
  return (
    <footer className={styles.footer}>
      <span>
        Questions? Call <a href={\`tel:\${phone}\`}>{phone}</a>
      </span>
      <a href="/terms">Terms</a>
    </footer>
  );
}
`;

export const insetAt1033 = `// The space the on-screen keyboard takes from the bottom of the page.
// Shared by every page with a form.
export type Inset = { bottom: number };

export function readInset(view: VisualViewport): Inset {
  const covered = window.innerHeight - view.height - view.offsetTop;
  return { bottom: Math.max(0, Math.round(covered)) };
}

export function watchInset(onChange: (inset: Inset) => void) {
  const view = window.visualViewport;
  if (!view) return () => {};

  let last = -1;
  const update = () => {
    const inset = readInset(view);
    if (inset.bottom === last) return;
    last = inset.bottom;
    onChange(inset);
  };

  view.addEventListener("resize", update);
  view.addEventListener("scroll", update);
  update();

  return () => {
    view.removeEventListener("resize", update);
    view.removeEventListener("scroll", update);
  };
}
`;

export const declinedMessage = `import { formatTime } from "../time"
import { InlineMessage } from "./InlineMessage"

type Props = {
  reason: DeclineReason
  heldUntil: Date
  onTryAnother: () => void
}

// The wording lives here. What is charged, and when, is decided in src/payments.
const NEXT_STEP: Record<DeclineReason, string> = {
  declined: "Try another card.",
  expired: "This card has expired. Try another card.",
  offline: "We could not reach your bank. Try again.",
}

export function DeclinedMessage({ reason, heldUntil, onTryAnother }: Props) {
  return (
    <InlineMessage kind="error" role="alert">
      <strong>Your card was declined.</strong>
      <p>Your table is held until {formatTime(heldUntil)}.</p>
      <p>{NEXT_STEP[reason]}</p>
      <button onClick={onTryAnother}>Use another card</button>
    </InlineMessage>
  )
}
`;

export const holdRule = `import { authorise, release } from "../card"
import { tables } from "../../tables"

const HOLD_MINUTES = 10

// Holding a table never touches the card.
export async function holdTable(booking: Booking) {
  const hold = await tables.hold(booking.table, HOLD_MINUTES)
  return { hold }
}

// The card is authorised here, when the customer confirms.
export async function confirmBooking(booking: Booking, card: Card) {
  const payment = await authorise(card, booking.deposit)
  if (!payment.ok) return declined(payment.reason)
  return tables.book(booking, payment)
}

export async function holdExpired(booking: Booking) {
  await tables.free(booking.table)
}
`;

export const holdPatch = `diff --git a/src/payments/rules/hold.ts b/src/payments/rules/hold.ts
--- a/src/payments/rules/hold.ts
+++ b/src/payments/rules/hold.ts
@@ -6,5 +6,7 @@
-// Holding a table never touches the card.
-export async function holdTable(booking: Booking) {
+// The card is authorised first. No table is held for a card that fails.
+export async function holdTable(booking: Booking, card: Card) {
+  const payment = await authorise(card, booking.deposit)
+  if (!payment.ok) return declined(payment.reason)
   const hold = await tables.hold(booking.table, HOLD_MINUTES)
-  return { hold }
+  return { hold, payment }
 }
@@ -18,4 +20,5 @@
 
 export async function holdExpired(booking: Booking) {
+  await release(booking.payment)
   await tables.free(booking.table)
 }
`;

export const patchAToB = `diff --git a/src/checkout/CheckoutPage.tsx b/src/checkout/CheckoutPage.tsx
--- a/src/checkout/CheckoutPage.tsx
+++ b/src/checkout/CheckoutPage.tsx
@@ -8,4 +8,5 @@
 export function CheckoutPage({ booking }: Props) {
   const [card, setCard] = useState(emptyCard);
   const payment = usePayment(booking.id);
+  const inset = useKeyboardInset();
 
@@ -21,9 +22,9 @@
       <CardFields value={card} onChange={setCard} />
-      <button
-        className="pay"
-        disabled={payment.busy}
-        onClick={() => payment.submit(card)}
-      >
-        Pay {formatMoney(booking.deposit)}
-      </button>
+      <PayButton
+        amount={booking.deposit}
+        busy={payment.busy}
+        clearance={inset.bottom}
+        onPay={() => payment.submit(card)}
+      />
+      <PayFooter phone={booking.phone} />
     </main>
diff --git a/src/checkout/PayFooter.tsx b/src/checkout/PayFooter.tsx
--- a/src/checkout/PayFooter.tsx
+++ b/src/checkout/PayFooter.tsx
@@ -7,3 +7,3 @@
   return (
-    <footer className={styles.fixed}>
+    <footer className={styles.footer}>
       <span>
diff --git a/src/layout/keyboardInset.ts b/src/layout/keyboardInset.ts
--- a/src/layout/keyboardInset.ts
+++ b/src/layout/keyboardInset.ts
@@ -4,5 +4,6 @@
 export function keyboardInset(): number {
-  const full = window.innerHeight;
-  const seen = document.documentElement.clientHeight;
-  return full - seen;
+  const view = window.visualViewport;
+  if (!view) return 0;
+  const covered = window.innerHeight - view.height - view.offsetTop;
+  return Math.max(0, Math.round(covered));
 }
`;

/** Puts sample files where the editor of a plain browser reads them. */
export function putFiles(files: Record<string, string>): void {
  const backend = docBackend() as { files?: Map<string, string> };
  for (const [path, text] of Object.entries(files)) backend.files?.set(inRoot(path), text);
}
