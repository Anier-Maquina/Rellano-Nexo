Rellano Nexo

Al tocar el logo o el nombre se abre el selector nativo para compartir la app.
Si el navegador no lo admite, se ofrece el mensaje y el enlace para copiarlos;
el panel alternativo se puede cerrar con «Volver».

La barra del inicio permite seleccionar «Tu comunidad» o «Público». «Público»
consulta las publicaciones abiertas de cualquier comunidad y permite solicitar
amistad con sus autores; el botón de grupos lleva al catálogo compartido. Se
muestran las 50 publicaciones más recientes. «Tu comunidad» carga y publica en
Supabase según la comunidad verificada; los likes y comentarios son persistentes
y visibles solo donde la publicación es accesible. Las conversaciones de grupo
permiten escoger vecinos o contactos directos.

La página carga el script de Google AdSense al abrirse, también antes de iniciar
sesión. Antes de publicar, revisa la configuración de privacidad y los requisitos
de consentimiento aplicables; la aplicación todavía no incluye un gestor de
consentimiento para publicidad.

Sirve `index.html` junto con las carpetas `src/`, `img/` y `legal/`, el
manifiesto y `sw.js`; por ejemplo, con `python -m http.server`. El acceso y el registro
utilizan Supabase Auth con correo y contraseña o Google; se necesita conexión para
verificar la sesión. La clave publicable identifica el proyecto y no debe
sustituirse por una clave secreta o `service_role`. Para activar Google, crea
un cliente OAuth web en Google Cloud, configura la pantalla de consentimiento y
añade como URI de redirección autorizada la URL de callback indicada en el
proveedor Google de Supabase. Introduce el ID y el secreto del cliente solo en
la configuración del proveedor en Supabase, nunca en el código. Añade el origen
de la aplicación en Google y sus URL de retorno exactas en Auth > URL
Configuration de Supabase. El acceso con Google solicita como retorno la URL de la propia aplicación (origen y ruta, o `https://rellano-nexo.netlify.app/` fuera de http/https). Añádelo a
**Authentication > URL Configuration > Redirect URLs** en el proyecto compartido:
si no está permitido, Supabase puede utilizar la URL predeterminada de Nexo. No
cambies la Site URL compartida sin comprobar antes su efecto sobre Nexo. Consulta
la [guía de Supabase para Google](https://supabase.com/docs/guides/auth/social-login/auth-google).
El registro solo pide correo y contraseña (con confirmación de contraseña y verificación por correo) o `Crear cuenta con Google`; al verificar el correo o volver de Google el usuario entra directamente en el panel principal. Nombre, foto y domicilio se completan en Ajustes > Perfil. Para que Google y correo/contraseña lleguen a la misma cuenta, activa en Supabase la vinculación automática de identidades por correo verificado.

## Arquitectura y trabajo en equipo

La reorganización sigue estas fases:

1. **Base y autenticación:** `src/core/app.js` mantiene el estado compartido,
   navegación y arranque; `src/core/i18n.js` gestiona idiomas.
   `src/auth/authentication.js` gestiona sesión, registro y perfil de Google;
   sus puntos de entrada incluyen `initAuth`, `verifySession` y `logoutUser`.
2. **Social, mensajes y comunidad:** `src/social/feed.js` gestiona el muro
   comunitario persistente y el feed público; `src/social/community-state.js`
   mantiene estado, utilidades y arranque; `src/social/social.js` gestiona
   moderación, perfiles, amistades y grupos. `src/messaging/chat-ui.js`
   contiene la interfaz; `src/messaging/direct-messages.js` sincroniza y envía mediante
   Supabase. Los mensajes se consultan cada seis segundos: no hay una
   suscripción Supabase Realtime. `src/community/board.js` administra tablón y
   documentos, y `src/community/residence.js` las direcciones, invitaciones y
   votaciones; sus entradas son `initCommunity` y `refreshResidence`.
3. **Monetización y trastero:** `src/monetization/nexo-services.js` muestra
   los servicios de ejemplo de Nexo; `carousel.js` controla el desplazamiento;
   `business-ads.js` prepara anuncios de pago y su Checkout; y
   `shared-storage.js` gestiona préstamos y ventas. `amazon-shopping.js` abre y
   cierra el diálogo de compras, cuyo contenido sigue en `index.html`: son
   enlaces a Amazon, no un carrito integrado. Las funciones de Stripe permanecen
   en `supabase/functions/ad-checkout` y `supabase/functions/ad-webhook`, como
   requiere su despliegue. No hay portal de suscripciones de autoservicio.

Los archivos del navegador son **scripts clásicos**, no módulos ES: comparten
estado y funciones globales, y `index.html` determina el orden de carga.
Conserva las funciones llamadas desde atributos HTML y carga todos los scripts
antes de `DOMContentLoaded`. No cambies nombres públicos o el orden sin
actualizar consumidores, pruebas y la lista `APP_SHELL` de `sw.js`; incrementa
su versión de caché al cambiar recursos. Las rutas de `src/` deben publicarse
completas. La separación facilita el trabajo por áreas, pero todavía no elimina
el acoplamiento al estado global.

Usa nombres descriptivos en inglés para archivos, funciones y datos; respeta
los nombres públicos existentes mientras tengan consumidores. Documenta con
JSDoc los tipos y parámetros de los datos compartidos y manténlos alineados
con las tablas y RPC de Supabase. JSDoc ayuda al editor, pero no sustituye la
validación de entradas ni constituye una comprobación completa de tipos.
Evita incluir secretos en código o pruebas. Ejecuta `node --test tests/*.test.js`
y, para las pruebas de PostgreSQL, configura `PGLITE_MODULE` como se indica
abajo. Prueba los cambios de interfaz también en un navegador.

## Dirección y administración vecinal

Ejecuta [`comunidades_vecinales_supabase.sql`](comunidades_vecinales_supabase.sql)
una sola vez en Supabase después de `comunidad_supabase.sql`, antes de publicar
la interfaz. La migración no asigna ni modifica los contenidos existentes.
El domicilio se introduce en Ajustes > Perfil, no en el registro; las cuentas con un borrador anterior en los metadatos lo siguen precargando.

La coincidencia exige calle y número, localidad, código postal y país iguales,
ignorando mayúsculas y espacios repetidos. No corrige abreviaturas ni verifica
que el usuario resida en el edificio. Si no existe comunidad, el usuario puede
crearla y se convierte en administrador. Si ya hay vecinos, necesita el código
vigente para enviar una solicitud; los miembros reciben el aviso en Ajustes y
solo el administrador puede aceptarla o rechazarla. La aceptación añade al
vecino y activa su acceso a «Tu comunidad». Cada miembro tiene un código
individual, pero solo el del administrador está activo; los demás se desactivan
al crear la comunidad o cambiar la administración. El código y la dirección no
demuestran la identidad ni la residencia.

Ejecuta [`comunidad_vecinal_gobernanza_migracion.sql`](comunidad_vecinal_gobernanza_migracion.sql)
después de `comunidades_vecinales_supabase.sql` y `feed_dual_supabase.sql`, tanto
en instalaciones nuevas como existentes. El administrador puede aceptar o
rechazar solicitudes. Si no registra actividad en las publicaciones o
documentos de «Tu comunidad» durante 30 días, se abre una votación al consultar
la gestión vecinal; un vecino propone a otro y este asume automáticamente al
recibir votos favorables de al menos el 90 % de todos los miembros. La
administración y el código activo se transfieren en la misma operación. La
actividad del ámbito Público no reinicia el plazo. Una votación abierta se
cancela si entra o sale un miembro, o si el administrador vuelve a tener
actividad. Al instalar esta migración se inicia el contador de 30 días porque
no hay un historial de actividad anterior; también se cancelan votaciones
abiertas con las reglas anteriores. El administrador debe transferir su cargo antes de salir si quedan
otros miembros. La eliminación de una cuenta administradora requiere salir
previamente de su comunidad. Las votaciones y las cuentas no verifican
residencia; antes de utilizar esta funcionalidad en producción hay que validar
el despliegue, las operaciones concurrentes y la gestión de cuentas en Supabase.
Las pruebas de base de datos `tests/residence-db.test.js` usan PGlite en memoria;
para ejecutarlas, instala `@electric-sql/pglite` fuera del proyecto y establece
`PGLITE_MODULE` a la ruta de ese módulo antes de ejecutar `node --test`.

Esta migración añade la pertenencia y la administración, pero **no filtra ni
protege todavía los contenidos antiguos por comunidad**; el aviso anterior sobre
la visibilidad global del tablón y el trastero sigue aplicándose.

## Base de datos del feed dual

Ejecuta [`feed_dual_supabase.sql`](feed_dual_supabase.sql) una sola vez después
de `comunidad_supabase.sql` y `comunidades_vecinales_supabase.sql`; después
ejecuta [`feed_interacciones_migracion.sql`](feed_interacciones_migracion.sql).
Crea la tabla social `rellano_feed_posts`, independiente del tablón anterior,
y añade categorías, imágenes JPEG privadas (hasta 1 MB) y fondos al compositor
de «Tu comunidad». Las imágenes se suben al bucket `rellano-feed-media` y se
leen mediante enlaces firmados temporales; la política de inserción exige que
la imagen exista y pertenezca al autor. Las
publicaciones del muro se guardan en Supabase y aparecen en orden de fecha e ID
descendentes. Likes y comentarios se guardan en tablas propias y RLS solo permite
consultarlos para publicaciones visibles al usuario. Los comentarios aparecen
plegados hasta pulsar «Comentar»; la migración requiere instalarse en Supabase
antes de usar el nuevo compositor.

Las publicaciones `public` son visibles, con sesión, para todos los usuarios,
independientemente de la comunidad; los bloqueos siguen excluyendo el contenido
de los usuarios bloqueados. Este ámbito sirve para publicaciones externas y
para conectar con amistades fuera de la comunidad vecinal.
Las solicitudes pendientes no cuentan. Las publicaciones `community` solo son
visibles a miembros de la comunidad activa indicada en `community_id`: al
cambiar de comunidad se pierde el acceso a las publicaciones privadas de la
anterior, incluso si se es autor. Sin comunidad solo se puede publicar en modo
público. La residencia no se verifica. Si está instalada la moderación, los
bloqueos se aplican también a autores y conexiones intermedias.

El cliente puede consultar cada modo con `visibility = 'public'` o
`visibility = 'community'`, ordenando por `created_at desc, id desc`; RLS aplica
los permisos incluso si se omite el filtro. Para publicar se insertan `body`,
`visibility`, `category` y los datos de imagen/fondo; para el modo privado se
usa el identificador de comunidad devuelto por `rellano_feed_current_community()`.
El autor se asigna a partir de la sesión. Solo el autor puede editar el texto o
eliminar su publicación; el ámbito y la comunidad no se pueden cambiar mediante
UPDATE. Los índices cubren las dos direcciones de amistad y las consultas de
cada feed.
`tests/feed-db.test.js` usa la misma configuración opcional de PGlite indicada
arriba; conviene validar también el plan y el rendimiento con datos reales.

Para el registro por correo, habilita la confirmación de correo en Supabase Auth
y permite en Auth > URL Configuration la URL de retorno de cada entorno con
`?rellano_confirm=signup`. Tras confirmar el correo se muestra el formulario de
inicio de sesión y se cierra únicamente la sesión creada en ese dispositivo.
Comprueba también que la plantilla de confirmación utilice `{{ .ConfirmationURL }}`.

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
trastero ya aplicado). Después ejecuta una sola vez
[`comunidad_documentos_migracion.sql`](comunidad_documentos_migracion.sql)
antes de publicar la nueva interfaz, también en instalaciones existentes.
Para los grupos de interés ejecuta además
[`grupos_interes_supabase.sql`](grupos_interes_supabase.sql). Los grupos son
visibles a los usuarios autenticados y su creador administra las solicitudes;
solo él puede aceptarlas o rechazarlas. Para adjuntar una foto al crear un grupo
ejecuta después
[`grupos_interes_foto_migracion.sql`](grupos_interes_foto_migracion.sql); la foto se
reduce en el navegador a una miniatura JPEG de 128 px. Para grupos privados o
públicos y para publicar en ellos ejecuta
[`grupos_interes_publicaciones_migracion.sql`](grupos_interes_publicaciones_migracion.sql):
el administrador cambia la privacidad, los grupos privados solo muestran su
contenido a miembros aprobados y solo ellos pueden publicar. Los grupos de interés de demostración
anteriores eran locales y no se migran. Los grupos de chat siguen siendo locales.
Cada usuario aparece en Social tras iniciar sesión una vez. Los mensajes reales
se consultan cada 6 s y admiten documentos de comunidad. El selector muestra los contactos aceptados con el mismo avatar
que sus chats (por ahora, el avatar genérico). Un documento sin contactos es
público para usuarios con sesión; si se seleccionan contactos, solo ellos y el
autor pueden verlo y se envía a sus chats. El tablón reúne las publicaciones y
documentos visibles para cada usuario: las incidencias y certificados solo los
ven su autor y los destinatarios elegidos. Solo el autor puede retirar un
documento del tablón y de la lista; los documentos enviados siguen disponibles
en los chats y se conservan en el almacenamiento. El administrador de una
comunidad gestiona su código y las votaciones descritas arriba; el administrador
de un grupo solo gestiona sus solicitudes.
Para enviar fotos, vídeos, documentos, ubicaciones, contactos y notas de voz por mensaje ejecuta
[`mensajes_adjuntos_efimeros_migracion.sql`](mensajes_adjuntos_efimeros_migracion.sql)
(después de las migraciones de comunidad, documentos y moderación). El archivo
se guarda en un bucket privado; cuando el destinatario abre una foto, vídeo o documento se descarga en su
dispositivo, se borra del almacenamiento y la burbuja muestra el aviso «Por
seguridad, esto se descargó en su móvil y no existe registro en la web.». El botón del micrófono graba
la nota de voz, la sube y la envía al chat; el destinatario la escucha desde el servidor sin borrarla.
Las fotos y vídeos sin abrir y las notas de voz caducan a los 7 días: la app los borra al abrirse y,
para que ocurra también con la app cerrada, ejecuta
[`mensajes_caducidad_servidor_migracion.sql`](mensajes_caducidad_servidor_migracion.sql) (antes guarda en Vault
los secretos `rellano_project_url` y `rellano_service_role_key`, como indica el archivo): una tarea de
pg_cron cada 30 minutos pide a la API de Storage que borre los archivos. Los adjuntos solo funcionan en
chats reales.
Para que el nombre y la foto de perfil se guarden y se conserven, ejecuta
[`perfil_usuario_migracion.sql`](perfil_usuario_migracion.sql) (después de `comunidad_supabase.sql`):
la foto se reduce a 256 px y va a un bucket público `rellano-avatars`, y el perfil guarda su ruta;
al iniciar sesión se carga lo guardado. El domicilio ya se conserva con la migración de gobernanza vecinal.
Para invitar vecinos y conservar la preferencia de notificaciones, ejecuta después
[`comunidad_invitaciones_vecinos_migracion.sql`](comunidad_invitaciones_vecinos_migracion.sql)
(tras la de gobernanza y la de perfil): al comprobar una dirección con comunidad, la persona se registra como
candidata; el administrador ve la lista en «Tu comunidad» (bajo «Publicar circular») y con el botón «Invitar»
junto a «Salir de la comunidad» en Ajustes, y al invitarla la persona recibe el código al volver a comprobar su dirección.
Las historias siguen siendo de demostración y no se conservan.
El trastero
añade categoría, filtros y estado (disponible, reservado, vendido); contactar
con el vendedor abre el chat interno.

## Bloqueos y denuncias (pendiente de validación)

La migración `moderacion_supabase.sql` y los menús de moderación son
experimentales. Se han probado operaciones secuenciales en PostgreSQL aislado,
pero faltan pruebas de concurrencia, despliegue y validación integral en
Supabase; no deben considerarse una protección lista para producción. La
migración requiere haber ejecutado primero los SQL de trastero, comunidad,
documentos y grupos. Si se usa publicidad, instálala antes de esta migración.

Las denuncias se guardan en `rellano_moderation_reports` sin acceso para
usuarios normales. Su revisión y cambio de estado requieren acceso administrativo
restringido a Supabase; la aplicación todavía no incluye un panel de revisión.
Los perfiles y publicaciones ficticios del inicio no tienen identificación real
y no admiten denuncias. Las URL firmadas ya emitidas pueden seguir funcionando
hasta su caducidad; bloquear no las revoca inmediatamente.

Los enlaces de compras abren búsquedas en Amazon, no un catálogo en tiempo
real.

## Publicidad con Stripe en pruebas

El carrusel inferior conserva ejemplos ficticios. Después de cada tres
publicaciones visibles en el inicio aparece una sección de patrocinios con
ejemplos y anuncios de pago activos; desde ella se puede preparar un anuncio mediante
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
6. Publica también `src/monetization/business-ads.js` junto con el resto de
   `src/`. Prueba pago, cancelación de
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
traducciones de interfaz están en `src/core/i18n.js`; todavía hay textos dinámicos y
contenidos de demostración sin traducir. Las publicaciones y mensajes de los
usuarios no se traducen ni se envían a ningún servicio de traducción.

## Información legal

Las cuatro páginas de `legal/` están enlazadas al final de Ajustes y se pueden
publicar como HTML accesible sin cuenta. Son **borradores**, no una garantía de
conformidad. Antes de usarlas en Google Play, el responsable debe validar su
contenido y los proveedores, ubicaciones, transferencias y plazos reales;
publicar y comprobar la URL pública de privacidad y la de eliminación; y
rellenar las declaraciones de Seguridad de los datos y clasificación IARC.
También debe establecer y verificar el procedimiento real de eliminación de
cuentas y datos, incluidas las copias y proveedores, y las medidas de
moderación, denuncias y bloqueo de usuarios. El correo indicado recibe
solicitudes, pero el código no automatiza su tramitación.
