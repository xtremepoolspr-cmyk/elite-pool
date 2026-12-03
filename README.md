# Elite Pool Service PR — PWA para Android

Misma app (7 pestañas) como **aplicación web instalable**: sin Play Store, sin compilar, sin dependencias. Son archivos estáticos.

## Instalar en tu Android (5 minutos)

Una PWA solo se puede instalar desde una dirección **HTTPS**. La forma más fácil es subir esta carpeta a un hosting estático gratuito:

- **Netlify Drop:** entra a `app.netlify.com/drop`, arrastra la carpeta `elite-pool-pwa` completa y te da un enlace `https://…netlify.app`.
- **Cloudflare Pages** o **GitHub Pages:** también sirven (sube los archivos tal cual).

Luego, en el teléfono:
1. Abre el enlace en **Chrome**.
2. Menú ⋮ → **Instalar app** (o «Añadir a la pantalla principal»).
3. Ábrela desde el ícono: se ve a pantalla completa y funciona **sin internet** después de la primera carga. También aparece un botón **📲 Instalar** dentro de la app.

Probar en tu computadora: `python3 -m http.server 8080` dentro de la carpeta y abre `http://localhost:8080` (localhost sí funciona sin HTTPS).

## Qué hace mejor que la versión nativa

- **El sello de las fotos (ANTES/DESPUÉS · fecha · hora · GPS) queda impreso dentro de la imagen.**
- **Los PDF se generan en el teléfono** (informes con fotos y facturas) y se envían con la hoja de compartir de Android: eliges WhatsApp o Gmail y el PDF va adjunto.
- Botón «atrás» de Android cierra hojas y detalles en vez de salir de la app.

## Días de servicio (por propiedad)

Los días de servicio se asignan **a cada propiedad**, no al cliente: un cliente con 3 propiedades puede tener Lunes en una, Miércoles en otra y Viernes en la tercera. Se marcan al crear la propiedad, con «Editar», o con los botones de días en la tarjeta de cada propiedad dentro de la ficha del cliente. En **Rutas** eliges el día y «Crear ruta» arma esa ruta solo con las propiedades de ese día; si cambias los días después aparece «Añadir propiedades programadas que faltan». Los avisos masivos por día de semana llegan a los clientes que tengan al menos una propiedad ese día. Al actualizar desde una versión anterior, los días que tenía el cliente se copian a todas sus propiedades una sola vez (luego los ajustas por propiedad).

## Personalizar PDF y logo

En **Mensajes → Personalizar PDF y logo** (o desde cualquier factura):
- **Sube tu logo** (se guarda en el teléfono y sale en la factura; en el informe se activa con su propio interruptor).
- Datos del negocio: nombre, lema, dirección, teléfono, correo, registro.
- **Nombre del negocio junto al logo:** si tu logo ya trae el nombre de la compañía, apaga ese interruptor (en Factura y en Informe) y el PDF muestra solo el logo, más grande.
- **Interruptores** para añadir o quitar secciones de la factura (número, fechas, tipo, subtotales, método de pago, términos, sello PAGADA/VENCIDA…) y del informe (lecturas, rango ideal, visita anterior, resumen, químicos aplicados, equipos, trabajo realizado, observaciones, piezas, fotos…).
- **Enlace de ATH Móvil Business editable** (y número opcional): sale como enlace clicable en el PDF, en el texto de WhatsApp y en la pantalla de la factura.
- Botones de **vista previa** (descarga el PDF para revisarlo).
- En cada parada hay un campo **Observaciones para el cliente** que sale en el informe.

## GPS al crear un cliente

Al crear un cliente (o editar su propiedad) toca **📍 Usar mi ubicación actual** estando frente a la casa: guarda latitud y longitud exactas, muestra la precisión en metros y, si hay internet, propone la dirección y el municipio (si esos campos están vacíos). Hay que dar permiso de ubicación a Chrome la primera vez y tener el GPS encendido; al aire libre la precisión suele ser de 5 a 15 m. La dirección sugerida viene de OpenStreetMap y puede ser aproximada: revísala.

## Cobro mensual o por servicio

Cada cliente tiene **Tipo de cobro**: *Mensual* (cuota fija) o *Por servicio* (monto por visita). Se elige al crear o editar el cliente, o con el selector en su ficha. Al facturar, un cliente mensual lleva su cuota; uno por servicio lleva una línea con las **visitas completadas que aún no se han facturado** (cantidad × monto, con las fechas). Cada visita se factura una sola vez; si borras un borrador, sus visitas vuelven a quedar pendientes.

## Cotizaciones

En **Facturas → Cotizaciones**: crea cotizaciones para un cliente existente o para un **prospecto** (nombre y teléfono, sin crearlo como cliente). Añade servicios del **catálogo** (tus servicios y precios, editable) o líneas libres, con cantidad, descuento, notas y vigencia. Sale en PDF (con tu logo y plantilla) y se envía por WhatsApp/correo. Estados: Borrador, Enviada, Aprobada, Rechazada (y Vencida cuando pasa la vigencia). Al aprobarla puedes **crear la orden de trabajo** (con el total y los servicios como lista de tareas; se cobra en la factura al completarla) o **guardar el prospecto como cliente**. Las condiciones, vigencia por defecto y la línea de firma se ajustan en Ajustes.

## Plantillas de factura

En Ajustes → «Plantilla de factura y cotización» eliges entre **Clásica, Moderna, Minimalista y Elegante** y un color de acento. Se aplica a facturas y cotizaciones. «👁 Factura» muestra cómo queda.

## Airbnb / fechas específicas (calendario del mes)

Además de los días fijos de la semana, cada propiedad tiene el botón **📅 Airbnb / fechas específicas** (en su tarjeta, dentro de la ficha del cliente). Abre el calendario del mes: toca los días en que se le da servicio (toca otra vez para quitarlo), cambia de mes con ‹ ›, y pon la **hora** de cada fecha (o una hora para todas las fechas nuevas). Las fechas específicas se suman a los días de la semana: en **Rutas**, ese día aparece la propiedad y la tarjeta de la parada muestra «Servicio a las 2:30 p. m.». Las fechas también salen en el Excel de respaldo.

## Horas de llegada y salida

Las horas de entrada y salida de cada parada siempre se guardan en tu registro. En la ficha de cada cliente, «Informe al cliente», puedes decidir si salen o no en el PDF y el texto que le envías. (El interruptor general «Hora de entrada y salida» en Ajustes → Informe las quita para todos.)

## Clave de acceso

En **Mensajes → Clave de acceso** puedes crear una clave de 4 a 6 números. La app se bloquea al abrirla y después de salir de ella por 1, 5 o 15 minutos (o solo al abrir), y hay un botón «Bloquear ahora». Tras 5 intentos fallidos hay que esperar (30 s, que se duplica con cada 5 fallos más, hasta 15 min). La clave se guarda solo como huella (hash), nunca en texto. **No se puede recuperar**: si la olvidas, borra los datos del sitio en Chrome y restaura tu respaldo. Es una protección contra curiosos; los datos no se cifran.

## Respaldo de datos

En **Mensajes → Respaldo de datos**:
- **Guardar respaldo en el teléfono:** archivo `.json` completo (clientes, historial, fotos, logo, ajustes) en Descargas.
- **Enviar / guardar en Drive o WhatsApp:** abre la hoja de compartir con el mismo archivo.
- **Exportar a Excel (.xlsx):** hojas de Clientes, Facturas y Lecturas químicas para consultar o imprimir (no sirve para restaurar).
- **Restaurar desde un respaldo (.json):** reemplaza los datos actuales por los del archivo (por ejemplo en un teléfono nuevo).
La app muestra la fecha del último respaldo y lo marca en naranja si pasaron más de 7 días.

## Envío en 1 toque

Lee el canal y el formato guardados en la ficha del cliente:

| Canal | Texto | PDF |
|---|---|---|
| WhatsApp | abre `wa.me/1787…` con el mensaje listo | hoja de compartir con el PDF (eliges el chat) |
| Email | correo con el texto | hoja de compartir con el PDF adjunto (eliges Gmail) |

Con «Ambos» quedan los pasos siguientes listos con un toque cada uno. Se puede cambiar canal/formato solo para ese envío.

## Límites (léelos antes de usarla con clientes)

- **Los datos viven solo en ese teléfono** (IndexedDB). Si borras los datos de Chrome/del sitio o desinstalas, se pierden. Cada teléfono tiene sus propios datos: no hay cuenta ni login.
- **La sincronización está simulada** (`API_URL = null` en `js/app.js`). La cola offline funciona y se vacía al volver la señal, pero no sube nada a ningún servidor hasta que tengas un backend: `POST {API_URL}/sync` con `{ ops }` que responda `{ acked: [ids] }`. Para tener los mismos datos en varios teléfonos se necesita ese backend.
- **No es envío automático silencioso.** Android exige que toques «enviar» en WhatsApp/Gmail. Con el PDF, WhatsApp pide elegir el chat (no se puede preseleccionar el número).
- **Dosis químicas = estimados de campo** (fórmulas en `js/lib.js`). Verifica la etiqueta del producto y vuelve a medir.
- **Mapa:** usa mosaicos públicos de OpenStreetMap (requiere internet; los mosaicos ya vistos quedan guardados y se ven sin conexión). Sin internet se muestran solo los marcadores numerados con un aviso. Es para uso ligero: si la app crece a muchos usuarios, cambia a un proveedor de mapas con llave propia (MapTiler, Mapbox). La navegación real abre Google Maps.
- **ATH Móvil:** se muestra el enlace y/o número que configures en «Personalizar PDF» (por defecto 939-405-7458); no hay QR de cobro ni confirmación automática. Stripe/tarjeta son solo una etiqueta (sin integración). Las facturas no calculan IVU.
- Es una app de ruta personal, no un sistema multiusuario.
- La app arranca **vacía** (sin clientes de ejemplo). Crea tus clientes reales desde Clientes. Al actualizar desde una versión anterior, los clientes de ejemplo se eliminan solos una vez; tus clientes reales no se tocan.

## Actualizar la app

Sube los archivos nuevos al hosting y **sube el número de `CACHE` en `sw.js` (ahora `elite-pool-v65`, la próxima vez pasa a `v66`)** en `sw.js`; en el teléfono se actualiza al abrir la app dos veces.

## Estructura

```
index.html · styles.css · manifest.webmanifest · sw.js   (shell PWA + modo offline)
icons/                       íconos 192/512 + maskable
js/lib.js                    dosis, facturas, rutas, generador de PDF, envío, fotos con sello
js/data.js                   datos de ejemplo de Puerto Rico
js/app.js                    estado (IndexedDB), cola de sincronización y las 7 pestañas
```

## Precio por propiedad (v18)
Cada propiedad puede tener su propio precio (campo «Precio de ESTA propiedad» al crear/editar). Si lo dejas vacío usa el precio del cliente. En la factura mensual sale una línea por propiedad; en cobro por servicio, una línea por propiedad con sus visitas × su precio. Si ninguna propiedad tiene precio propio, todo funciona como antes.

## Calculadora de dosis y productos químicos (v20)
- **Químicos → 🧮 Calculadora de dosis:** escribes galones, lecturas actuales y los valores META (a dónde quieres llevarlos). Te dice cuánto echarle, con el producto que uses.
- **Ajustes → Productos químicos que uso:** desinfectante (cloro líquido 12.5/10/6%, hipoclorito de calcio, tricloro, dicloro, bromo, generador de sal), ácido para bajar pH/alcalinidad (muriático o ácido seco) y cloruro de calcio. También las metas predeterminadas.
- **Cada propiedad:** botón 🧪 Productos para usar otros distintos a los predeterminados.
- Las lecturas dentro de la parada usan los productos de la propiedad. Todo son estimados de guía: verifica la etiqueta.

## GPS más preciso y ruta desde tu ubicación (v21)
- El botón «Usar mi ubicación actual» ahora escucha el GPS hasta 30 s y se queda con la lectura MÁS precisa (se detiene al llegar a ±8 m). Muestra la precisión en vivo. Para mejor resultado: sal al aire libre, activa «Ubicación precisa» en el teléfono y espera a que baje de 10 m.
- **↕ Optimizar ruta** toma tu ubicación actual como punto de partida, ordena las paradas pendientes (vecino más cercano + mejora 2-opt) y avisa los km aproximados. Si no hay GPS usa la última ubicación conocida o la última parada hecha.

## Pasar paradas a otro día + limpieza de rutas (v23)
- **↪ Otro día** en cada parada pendiente, y **↪ Pasar pendientes a otro día** para todas: eliges mañana, pasado, en 3 días, el próximo día de servicio o una fecha. Solo cambia ese día.
- **Aviso en la ruta de hoy** si quedaron paradas pendientes de días anteriores: Pasarlas a hoy / Otro día / Descartar.
- **Quitar de esta ruta** dentro de la parada.
- Si cambias los días de servicio o las fechas de una propiedad, sus paradas pendientes (de hoy en adelante) en días que ya no le tocan se quitan solas de las rutas. No se tocan las hechas, las en progreso ni las que moviste o añadiste a mano.

## Pagos adelantados, abonos y saldo anterior (v25)
- En la ficha del cliente: **Pagos y saldo** (saldo a favor + por cobrar) y botón **+ Pago adelantado** (monto, fecha, método, nota).
- Al crear la factura siguiente el saldo a favor se descuenta solo («Pago adelantado aplicado») y lo que sobre queda para después.
- Facturas sin pagar (o con abonos parciales) pasan como línea **Saldo anterior** a la factura nueva; la vieja queda como «Pasada a factura nueva» y no se cuenta dos veces.
- En cada factura: **💵 Registrar pago / abono** (balance pendiente en el PDF y en el texto). Si pagan de más, el sobrante queda como saldo a favor.
- Quitar un pago (✕) o eliminar un borrador devuelve todo a su estado anterior. Excel: hoja nueva **Pagos**.

## ATH Móvil personal (v26)
Método «ATH Personal» en facturas y pagos (distinto de ATH Móvil Business), con su propio número en Ajustes → Cobro. Los pagos registrados guardan a cuál cuenta entró el dinero (sale en el Excel, hoja Pagos).

## Condiciones de pago y distribución (v27)
- Ajustes → Distribución de la factura: 3 distribuciones (Estándar, Dos columnas, Compacta) que se combinan con las 4 plantillas y los colores.
- Condiciones de pago: Vence a la entrega, Neto 7/10/15/30/45/60 días, Fin de mes. Default en Ajustes; se cambia en cada factura (recalcula el vencimiento).

## Factura «Estilo recibo» (v32)
Nueva distribución en Ajustes → Distribución de la factura: logo grande con tus datos debajo, datos del documento y «Facturar a» a la derecha, tabla, y abajo «Información de pago» (izquierda) + totales con SALDO PENDIENTE (derecha).

## Recibo de pago (v33)
Al marcar una factura pagada o registrar un pago/abono/adelanto, la app abre el envío con el recibo listo (PDF o texto según la preferencia del cliente); solo tocas Enviar. Ajustes → Recibo de pago: interruptor y mensaje final. Cada pago tiene un botón 🧾 para reenviar el recibo. El recibo dice «Abono recibido» y el balance si el pago es parcial. (También se separó el código de condiciones de pago a `invoice.termsCode`.)

## v34 · Rutas automáticas y pausa de servicio
- Las rutas se arman solas, semana tras semana, según los días de servicio de cada propiedad (hasta 60 días adelante). Ya no hay que tocar «Crear ruta».
- Si quitas o pasas a otro día una parada, esa propiedad no vuelve a aparecer ese día.
- «⏸ Pausar servicio» en el cliente (todas sus propiedades) o en cada propiedad: fecha «Desde», fecha exacta en que «Reanuda» (o hasta nuevo aviso) y motivo. Al llegar la fecha vuelve sola a las rutas.

## v35 · Enlace ATH en el PDF
- El enlace de pago ya no se muestra como URL larga partida en varias líneas: sale una sola línea «TOQUE AQUÍ PARA PAGAR AHORA» que es clicable completa.

## v36 · QR de pago
- Las facturas con ATH Móvil Business (sin pagar) traen un código QR y el enlace completo escrito, para quien abra el PDF en computadora o con un lector que falle. Código QR generado dentro de la app, sin internet.

## v37 · Plantillas nuevas, «Quién me debe», facturas mensuales automáticas y aviso de respaldo
- Plantillas: se mantiene Clásica y se añaden Franja lateral, Recuadro y Título grande. Distribuciones: se mantiene Dos columnas y se añaden Total arriba, Limpia y Pago y totales. Las opciones viejas de los ajustes guardados pasan solas a Clásica / Dos columnas.
- Facturación → «💸 Quién me debe»: clientes con facturas vencidas, días de atraso y botón «Recordar» con el mensaje listo (incluye el enlace/teléfono de pago).
- Al abrir la app el primer día de cada mes se crean como borrador las facturas de cuota mensual (clientes no pausados ni «por servicio»). Se apaga en Ajustes → Factura.
- Aviso de respaldo en Rutas cuando pasan 7 días sin respaldar (botón «Respaldar ahora»).

## v38 · Propuestas comerciales
- Cotizaciones con plantillas (Mantenimiento de piscina comercial, Limpieza y recuperación inicial, Reparación o mejora de equipo): título, introducción, «Qué incluye», frecuencia, químicos incluidos/aparte y «Por qué elegirnos» (editable en Ajustes → Cotizaciones). Todo editable por cotización.

## v39 · Catálogo de equipos y precio por galones
- Ajustes → «Catálogo de equipos»: 50 modelos de partida (bombas, calentadores, luces, sal, filtros, automatización, otros) sin precios. Tú pones el costo del suplidor y la app calcula el precio de venta con tu % de ganancia (general 30%, o uno propio por producto). Puedes añadir, editar o quitar productos.
- Cotizaciones: sección «Equipos y materiales»: categoría → producto, se añade con tu precio de venta.
- Ajustes → «Precio por galones»: tabla editable de rangos; en cada propiedad aparece el precio sugerido (por servicio, o mensual según las visitas) con botón «Aplicar».

## v40 · Protección de datos
- Si el teléfono no logra leer los datos guardados, la app NO guarda nada (no pisa tus datos) y muestra un aviso.
- Copia interna diaria (las últimas 7) + copia antes de restaurar. Ajustes → «Copias internas de seguridad». Si la app arranca sin datos pero hay copias, ofrece recuperarlas.
- Importante: las copias internas viven en el navegador; si se borran los datos del sitio, también se van. El respaldo externo (correo/Drive/WhatsApp) sigue siendo el seguro real.

## v41 · Gastos y lectura de recibos
- Facturas → «💸 Gastos»: foto del recibo → lectura automática (comercio, fecha, renglones, subtotal, IVU, total) → pantalla de revisión → guardar. También gasto a mano.
- Clasificación automática (cloro, algicida, pH/ácido, alcalinidad, estabilizador, sal, equipos, piezas, herramientas, combustible…) y resumen de compras por producto: unidades, libras/galones y dinero. Resumen por mes/año/todo, cobrado − gastos, Excel con hojas Gastos y Compras por producto.
- El lector de texto (Tesseract.js 5.1.1) se descarga de internet la primera vez; si no hay internet, se llena a mano y la foto queda guardada.

## v42 · Facturar en el último servicio del mes
- Clientes de **cuota mensual**: la factura (borrador) se crea sola el **último día de servicio del mes** (último martes, último viernes…), no al empezar el mes. Si la app se abre después, se crea igual. Airbnb: la última fecha programada del mes. Respeta pausas.
- Clientes **por servicio**: nuevo campo "cuándo facturar": *acumulado (a fin de mes)* o *cada servicio, el mismo día* (al completar la parada pregunta si crear la factura de esa visita; permite varias facturas al mes).

## v43 · Facturación acumulada, la generas tú
- Cada cliente muestra "Por facturar": servicios hechos sin facturar y monto. Botón "Generar factura ahora" (a cualquier momento) → abre la factura → "Enviar" va al WhatsApp del cliente.
- Cliente por servicio: puede tener varias facturas en el mes. La factura automática queda desactivada.

## v44 · Numeración de facturas
- Ajustes → Factura: "próximo número" (ej. 1000) y prefijo opcional; sigue sumando de 1 en 1. Cada factura tiene botón "Cambiar número".

## v45 · Fotos en la ficha del cliente
- En cada cliente: galería "Fotos de servicios" (antes/después, más recientes primero); tocar una la agranda y permite abrir la visita.

## v46
- Las fotos del cliente ahora están en una barra desplegable ("Fotos de servicios"): cerrada por defecto, se abre al tocarla.

## v47 · Respaldo protegido
- Copia interna del día se refresca cada ~20 min de uso (antes: una vez al día).
- Aviso de respaldo a los 2 días (antes 7) y al terminar todas las paradas de hoy.

## v48 · Rutas de días pasados
- Botón "Ayer" en Rutas; en fecha pasada se puede crear la ruta y completar paradas: quedan con esa fecha (horas selladas con ese día).

## v49 · Aviso diario y más
- Aviso diario a la hora elegida (solo APK): programa 14 días con las direcciones; "Probar ahora".
- "Enviarme la ruta" (WhatsApp), botón "En camino" al cliente, "Reabrir" servicio completado.
- Al terminar la ruta: copia interna + archivo en el teléfono (APK, carpeta EliteBackups).

## v50 · Ajustes en pestañas, reportes y recibos
- Ajustes (antes "Mensajes") con pestañas: Negocio, Facturas, Cotizaciones, Informes, Químicos, Mensajes, Avisos, Respaldo, Sistema.
- Facturación → Reportes: ganancia por cliente, millaje y químicos aplicados por piscina.
- Cotizaciones: lista "Dar seguimiento" (enviadas hace 3+ días) con WhatsApp.
- Cliente: "Estado de cuenta" (PDF/WhatsApp).
- Recibos: en el APK usa el lector de Android (ML Kit); en el navegador, el lector de internet.

## v51
- Botón atrás del APK: hoja → detalle → pestaña → Rutas → minimiza (usa @capacitor/app, no el historial).
- Ajustes → Sistema muestra la versión/build del APK.

## v52
- Factura individual por propiedad: en el cliente, "Si tiene varias propiedades: facturar → Una factura por propiedad". Cada propiedad genera su propia factura (con su número, sus visitas/cuota, piezas y órdenes) y su dirección en el encabezado.
- Más métodos de pago (PayPal, Zelle, Cheque, Efectivo) y varios métodos en la misma factura; datos configurables en Ajustes → Cobros.

## v53
- Icono de la app con el logo de Elite Pools (icons/icon-192, icon-512, icon-maskable-512).

## v54
- Otros servicios: clientes "Solo trabajos" (sin ruta ni cuota) y tipos de orden Lavado a Presión, Pintura, Mantenimiento de Áreas / Facilidades y Otro servicio.
- Tipos de trabajo propios: en Nueva orden se escribe el tipo y queda guardado en la lista.
- Servicio recurrente de otro tipo: campo "Servicio que se le hace" en el cliente (con días y tarifa por visita) y precio por pie cuadrado en las órdenes.
- Fotos Antes/Después: tantas como quieras, tomar o elegir varias de la galería; las paradas de otros servicios ocultan los químicos.

## v55
- Tareas personalizadas: grupos (un interruptor marca todo el grupo), tareas con pregunta y motivo (supercloración), añadir tareas a paradas y órdenes; se editan en Ajustes → Tareas.

## v56
- Icono con el logo nuevo (fondo blanco).

## v57
- Pantalla de clave rehecha: las teclas responden al instante (ya no se redibuja en cada toque), vibración, animación al fallar y diseño nuevo.

## v58
- Otros servicios: "Solo trabajos" = sin química ni fosfato en la parada; botón "+ Añadir cliente" a cualquier ruta.
- Parada: prueba de fosfato (ppb), registro de problemas (causa / acción), aviso de problema repetido.
- Productos para aprobación del cliente (WhatsApp → Aprobó / Rechazó → Compras → factura). Todo sale en el informe.
- Respaldo en Google Drive (ver GUIA-GOOGLE-DRIVE.md).

## v59
- Arreglo de pantalla: las filas de botones se ajustan al ancho (ya no se sale de la pantalla).

## v61
- Google Drive: el inicio de sesión ahora es por redirección (la ventana emergente se quedaba trabada en el teléfono). Hay que registrar la «Dirección de retorno» en Google.

## v62
- Icono rehecho: logo en blanco/azul claro sobre fondo azul marino (se lee mejor a tamaño pequeño).

## v63
- Entrar con huella dactilar (solo APK): complemento nativo EpBio (androidx.biometric) + interruptor en Ajustes → Clave. La clave siempre queda como respaldo.

## v64
- Al enviar un informe de servicio por WhatsApp · Texto con fotos, se abre la hoja de compartir con las fotos reales (antes/después) y el texto. Eliges WhatsApp y el contacto. Si el teléfono no lo permite, se usa el enlace de texto de siempre.

## v65
- En cada factura, interruptor «📷 Añadir fotos de las visitas» (aparece solo si las visitas facturadas tienen fotos). Si se activa, las fotos van en el PDF y, por WhatsApp · Texto, se comparten como imágenes.
