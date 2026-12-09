import { getAdPaymentState } from "./payment-state.ts";

Deno.test("only an active subscription with a paid, unexpired matching invoice is shown", () => {
  const now = 1_700_000_000_000;
  const invoice = { status: "paid", lines: { data: [{ price: { id: "price" }, period: { end: now / 1000 + 60 } }] } };
  const cases = [
    { status: "active", invoice, price: "price", expected: true },
    { status: "canceled", invoice, price: "price", expected: false },
    { status: "past_due", invoice, price: "price", expected: false },
    { status: "active", invoice: { ...invoice, status: "open" }, price: "price", expected: false },
    { status: "active", invoice, price: "other", expected: false },
    { status: "active", invoice: { ...invoice, lines: { data: [{ price: { id: "price" }, period: { end: now / 1000 } }] } }, price: "price", expected: false },
    { status: "active", invoice: null, price: "price", expected: false },
  ];
  for (const test of cases) {
    const result = getAdPaymentState({ status: test.status, latest_invoice: test.invoice }, test.price, now);
    if (result.active !== test.expected) throw new Error(`Unexpected state for ${test.status}, ${test.price}`);
  }
});
