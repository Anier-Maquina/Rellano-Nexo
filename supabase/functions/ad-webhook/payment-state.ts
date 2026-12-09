type BillingSnapshot = {
  status: string;
  latest_invoice: string | null | {
    status: string | null;
    lines: { data: { price: { id: string } | null; period: { end: number } }[] };
  };
};

export function getAdPaymentState(subscription: BillingSnapshot, priceId: string, now = Date.now()) {
  const invoice = typeof subscription.latest_invoice === "object" ? subscription.latest_invoice : null;
  const line = invoice?.lines.data.find((item) => item.price?.id === priceId && item.period?.end);
  const paidUntil = invoice?.status === "paid" && line ? new Date(line.period.end * 1000).toISOString() : null;
  return {
    paidUntil,
    active: subscription.status === "active" && paidUntil !== null && Date.parse(paidUntil) > now,
  };
}
