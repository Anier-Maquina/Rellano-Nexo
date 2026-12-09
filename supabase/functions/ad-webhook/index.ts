import Stripe from "npm:stripe@14.25.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getAdPaymentState } from "./payment-state.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("STRIPE_SECRET_KEY");
  const webhookSecret = Deno.env.get("STRIPE_AD_WEBHOOK_SECRET");
  const priceId = Deno.env.get("STRIPE_AD_PRICE_ID");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret?.startsWith("sk_test_") || !webhookSecret || !priceId || !url || !serviceKey) {
    console.error("Configuración del webhook incompleta o no es de prueba.");
    return new Response("Configuration error", { status: 500 });
  }
  const stripe = new Stripe(secret, { apiVersion: "2023-10-16", httpClient: Stripe.createFetchHttpClient() });
  let event: Stripe.Event;
  try {
    const signature = req.headers.get("stripe-signature");
    if (!signature) return new Response("Missing signature", { status: 400 });
    event = await stripe.webhooks.constructEventAsync(await req.text(), signature, webhookSecret, undefined, Stripe.createSubtleCryptoProvider());
    if (event.livemode) return new Response("Live events are not accepted", { status: 400 });
  } catch (error) {
    console.error("Firma de webhook no válida:", error);
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    let subscriptionId: string | null = null;
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id ?? null;
    } else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
      const invoice = event.data.object as Stripe.Invoice;
      subscriptionId = typeof invoice.subscription === "string" ? invoice.subscription : invoice.subscription?.id ?? null;
    } else if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      subscriptionId = (event.data.object as Stripe.Subscription).id;
    } else {
      return new Response("Ignored", { status: 200 });
    }
    if (!subscriptionId) return new Response("Ignored", { status: 200 });

    const checkedAt = new Date().toISOString();
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
    const adId = subscription.metadata.rellano_ad_id;
    if (!adId) return new Response("Ignored", { status: 200 });
    const db = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: ad, error: adError } = await db.from("rellano_ads").select("id").eq("id", adId).maybeSingle();
    if (adError) throw adError;
    if (!ad) throw new Error("El anuncio asociado a la suscripción no existe.");
    const { active, paidUntil } = getAdPaymentState(subscription, priceId);
    const { error } = await db.rpc("rellano_update_ad_subscription", {
      p_ad_id: adId, p_subscription_id: subscription.id, p_active: active,
      p_paid_until: paidUntil, p_checked_at: checkedAt,
    });
    if (error) throw error;
    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("Error al procesar webhook:", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
