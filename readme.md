Rellano Nexo

Abre `index.html` con `i18n.js` y `storage.js` en la misma carpeta. El acceso y el registro
utilizan Supabase Auth con correo y contraseña; se necesita conexión para
verificar la sesión. La clave publicable identifica el proyecto y no debe
sustituirse por una clave secreta o `service_role`.

El protector solo controla la interfaz del navegador. La pertenencia a una
comunidad no se verifica; por ello, el trastero compartido es visible para
todos los usuarios autenticados. Las demás publicaciones y perfiles siguen
siendo una demostración local y se pierden al recargar.

Para activar el trastero compartido, ejecuta una sola vez
[`trastero_supabase.sql`](trastero_supabase.sql) en el editor SQL del proyecto
Supabase. Crea la tabla, el bucket privado y las políticas RLS necesarias;
solo el autor puede cambiar la disponibilidad de su préstamo. Las ventas
requieren descripción, precio e imagen JPEG, PNG o WebP de hasta 5 MB.
Cada publicación aparece en el muro y en las notificaciones de los usuarios
que las tienen activadas. La aplicación comprueba cambios cada 15 segundos
mientras está visible; las notificaciones leídas se recuerdan solo durante
la sesión. Las herramientas de ejemplo siguen siendo locales.

Para activar Social, Comunidad y la compraventa con chat, ejecuta después
[`comunidad_supabase.sql`](comunidad_supabase.sql) (requiere el SQL del
trastero ya aplicado). Cada usuario aparece en Social tras iniciar sesión una
vez. Los mensajes son reales pero solo de texto (se consultan cada 6 s); los
grupos siguen siendo locales. No existe rol de administrador: el tablón y los
documentos son abiertos a usuarios con sesión, mientras que las incidencias y
certificados solo los ven su autor y los destinatarios elegidos. El trastero
añade categoría, filtros y estado (disponible, reservado, vendido); contactar
con el vendedor abre el chat interno.

Los enlaces de compras abren búsquedas en Amazon, no un catálogo en tiempo
real.

## Publicidad con Stripe en pruebas

El carrusel conserva ejemplos ficticios y permite preparar anuncios mediante
Checkout alojado de Stripe. La suscripción es de 15 €/mes con impuestos
incluidos. El regreso desde Checkout no activa el anuncio: el webhook verifica
la firma y consulta Stripe; solo se muestran anuncios de suscripciones activas
con una factura pagada y dentro de su periodo pagado. Los eventos de renovación,
impago y cancelación vuelven a consultar el estado actual. Si falla la carga,
los anuncios de pago se ocultan hasta poder comprobarlos de nuevo.

Esta integración **no está desplegada ni verificada con Stripe**. Para habilitarla:

1. Ejecuta una sola vez [`publicidad_supabase.sql`](publicidad_supabase.sql)
   en el editor SQL de Supabase. Configura primero el proyecto correcto.
2. Despliega `ad-checkout` y `ad-webhook` desde `supabase/functions`. La función
   `ad-webhook` debe desplegarse con `--no-verify-jwt`: Stripe no usa JWT de
   Supabase y la función verifica la firma de Stripe. `ad-checkout` requiere un
   usuario de Supabase autenticado.
3. Configura como secretos de las funciones `STRIPE_SECRET_KEY` (clave de prueba),
   `STRIPE_AD_PRICE_ID` y `STRIPE_AD_WEBHOOK_SECRET` (firma del endpoint).
   No incluyas secretos en los archivos ni en el navegador. Supabase proporciona
   `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` a las funciones.
4. Comprueba en Stripe que el precio facilitado
   `price_1UkkeFFjMpdPrxthfKobgLg9` esté activo en modo prueba, sea EUR 15,00
   mensual y tenga `tax_behavior` inclusivo. La función rechaza precios que no
   cumplan esas condiciones. La integración no calcula impuestos adicionales.
5. Registra el endpoint `https://mwppfinuptvtkrvdplqd.supabase.co/functions/v1/ad-webhook`
   en Stripe en modo prueba y selecciona `checkout.session.completed`,
   `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` y
   `customer.subscription.deleted`. Configura su secreto de firma y comprueba
   en los registros de Stripe que las entregas se procesan correctamente.
6. Publica también `ads.js` junto a `index.html`. Prueba pago, cancelación de
   Checkout, renovación, impago y cancelación de suscripción con Stripe en modo
   prueba. La gestión de suscripciones se realiza por ahora desde Stripe; la app
   no incluye un portal de autoservicio. Los borradores e imágenes sin pago
   requieren limpieza administrativa.

La URL de retorno y el origen permitido son `https://rellano-nexo.netlify.app`.
El sistema acepta una imagen JPEG, PNG o WebP de hasta 5 MB por anuncio.
Las imágenes y los anuncios activos son visibles para los usuarios autenticados.

En Ajustes se puede buscar entre las opciones disponibles y elegir español,
inglés, francés, italiano, alemán o portugués. La preferencia de idioma se
guarda en el navegador cuando el almacenamiento está disponible. Las
traducciones de interfaz están en `i18n.js`; todavía hay textos dinámicos y
contenidos de demostración sin traducir. Las publicaciones y mensajes de los
usuarios no se traducen ni se envían a ningún servicio de traducción.
