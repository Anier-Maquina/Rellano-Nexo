import Stripe from "npm:stripe@14.25.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const origin = "https://rellano-nexo.netlify.app";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);
  try {
    const secret = Deno.env.get("STRIPE_SECRET_KEY");
    const priceId = Deno.env.get("STRIPE_AD_PRICE_ID");
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!secret || !secret.startsWith("sk_test_") || !priceId || !url || !serviceKey) {
      throw new Error("Configuración de Stripe o Supabase incompleta o no es de prueba.");
    }
    const db = createClient(url, serviceKey, { auth: { persistSession: false } });
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Inicia sesión para publicar." }, 401);
    const { data: userData, error: userError } = await db.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Sesión no válida." }, 401);

    const body = await req.json();
    const { id, title, description, imagePath } = body;
    if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
      || typeof title !== "string" || !title.trim() || title.trim().length > 80
      || typeof description !== "string" || !description.trim() || description.trim().length > 1000
      || typeof imagePath !== "string" || !new RegExp(`^${userData.user.id}/${id}\\.(jpg|png|webp)$`).test(imagePath)) {
      return json({ error: "Datos del anuncio no válidos." }, 400);
    }
    const stripe = new Stripe(secret, { apiVersion: "2023-10-16", httpClient: Stripe.createFetchHttpClient() });
    const price = await stripe.prices.retrieve(priceId);
    if (price.livemode || !price.active || price.currency !== "eur" || price.unit_amount !== 1500
      || price.recurring?.interval !== "month" || price.recurring.interval_count !== 1
      || price.tax_behavior !== "inclusive") {
      throw new Error("El precio debe ser de prueba, activo, EUR 15 mensuales e impuestos incluidos.");
    }
    const fileName = imagePath.split("/")[1];
    const { data: images, error: imageError } = await db.storage.from("rellano-ad-images")
      .list(userData.user.id, { search: fileName, limit: 10 });
    if (imageError) throw imageError;
    if (!images.some((image) => image.name === fileName)) return json({ error: "No se encontró la imagen del anuncio." }, 400);

    const record = { id, owner_id: userData.user.id, title: title.trim(), description: description.trim(), image_path: imagePath };
    const { error: insertError } = await db.from("rellano_ads").upsert(record, { onConflict: "id", ignoreDuplicates: true });
    if (insertError) throw insertError;
    const { data: ad, error: readError } = await db.from("rellano_ads").select("*").eq("id", id).single();
    if (readError) throw readError;
    if (ad.owner_id !== record.owner_id || ad.title !== record.title || ad.description !== record.description
      || ad.image_path !== record.image_path) return json({ error: "El borrador no coincide con la solicitud." }, 409);

    if (ad.stripe_checkout_id) {
      const existing = await stripe.checkout.sessions.retrieve(ad.stripe_checkout_id);
      if (existing.status !== "open" || !existing.url) return json({ error: "Esta sesión de pago ya no está disponible." }, 409);
      return json({ url: existing.url });
    }
    if (Date.now() - Date.parse(ad.created_at) > 20 * 60 * 60 * 1000) {
      return json({ error: "El borrador ha caducado. Crea un anuncio nuevo." }, 409);
    }
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: userData.user.email,
      success_url: `${origin}/?ad_checkout=returned`,
      cancel_url: `${origin}/?ad_checkout=cancelled`,
      client_reference_id: id,
      subscription_data: { metadata: { rellano_ad_id: id } },
    }, { idempotencyKey: `rellano-ad-${id}` });
    if (!session.url) throw new Error("Stripe no devolvió una URL de Checkout.");
    const { error: updateError } = await db.from("rellano_ads").update({ stripe_checkout_id: session.id }).eq("id", id);
    if (updateError) throw updateError;
    return json({ url: session.url });
  } catch (error) {
    console.error("Error al crear Checkout:", error);
    return json({ error: "No se pudo preparar el pago. Comprueba la configuración e inténtalo de nuevo." }, 500);
  }
});
