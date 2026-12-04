# Respaldo cifrado de notas y eventos manuales

Implementación del 4 de diciembre de 2026. Estado: código, pruebas y APK debug preparados; publicación autorizada por el propietario. Activación en el servidor e instalación en los dispositivos pendientes del procedimiento del operador.

## Alcance y recorrido

Historial médico ofrece «Respaldo de notas y eventos». «Guardar respaldo cifrado» toma una copia de los eventos declarados manualmente por el usuario y la cifra antes de enviarla. «Consultar copias guardadas» lista únicamente fechas, tamaños e identificadores técnicos; «Revisar para restaurar» descarga y abre una copia localmente sin escribir eventos. Sólo «Añadir entradas que faltan» confirma su restauración.

Se incluyen los eventos de la cronología con origen userForm, excepto respuestas y registros derivados del cuestionario. No incluye el singleton de antecedentes del formulario antiguo, cuestionarios, perfil, citas, documentos adjuntos, tratamientos, tomas, inventario, recetas o cambios de otras colas. Los eventos con origen médico no se convierten en declaraciones del paciente ni se restauran por esta vía. Las copias son manuales: hay que guardar una nueva tras cambiar las notas.

Cada copia contiene los identificadores, tipos, fuente declarada por el usuario, fechas originales, JSON y etiquetas de sus eventos. Se validan el esquema, los tipos, identificadores, fechas UTC, tamaño y unicidad antes de aceptar el contenido. Máximo 5000 entradas, 64 KiB de JSON por evento y 2 MiB de contenido total; el sobre cifrado admite hasta 3 MiB. No se usa compresión.

## Cifrado y recuperación

Se reutiliza la bóveda recuperable de Documentos. No se exporta su clave: se deriva una clave independiente con HKDF-SHA256, sal aleatoria de 32 bytes y contexto específico de historial, propietario y bóveda. El contenido usa AES-256-GCM y contexto autenticado del formato y versión. Cada copia emplea sal y nonce nuevos. El encabezado contiene sólo formato, versión, propietario técnico, identificador de bóveda, sal y contenido cifrado autenticado; nombres y textos quedan dentro del cifrado. El servidor carece de la clave necesaria para abrirlo.

En otro dispositivo hay que iniciar sesión con la misma cuenta y recuperar la misma bóveda mediante el archivo .kuvrec y las seis palabras, o mediante autorización desde un dispositivo existente. Las claves independientes de las cajas Hive no se exportan; los eventos restaurados se escriben en la caja cifrada propia de la instalación de destino.

## Conservación, conflictos y reintentos

La revisión cuenta entradas idénticas, ausentes y conflictos de identificador con contenido distinto. Sólo se añaden identificadores ausentes; se conserva la versión local en cada conflicto. No se sustituyen ni eliminan eventos locales y repetir la restauración no duplica identificadores. La confirmación comprueba nuevamente la autorización y que ninguno de los identificadores revisados cambió mientras se mostraba la vista previa. Las escrituras usan la cola de acciones del historial y su verificación/vaciado existente.

La consulta y confirmación requieren cuenta desbloqueada, propietario local y sesión coincidentes. Bloquear o cambiar de cuenta descarta la revisión y oculta el contenido. Una operación ya autorizada puede terminar durante el bloqueo, sin publicar su resultado en la pantalla bloqueada.

Antes de subir se persiste sólo el sobre cifrado y un identificador inmutable de reintento en history_backup_pending_v1, separado por propietario técnico. Si se pierde la respuesta, incluso después de reiniciar la app se reutilizan los mismos bytes e identificador. Se comprueban hash y tamaño en la respuesta antes de retirar el pendiente. Una copia pendiente representa el momento anterior de captura; después de confirmarla se necesita otra copia para incluir ediciones posteriores. Si el paciente elimina explícitamente esa copia incierta, también se retira su reintento pendiente. Este almacén no contiene textos ni claves en claro.

## Servidor y límites

La nueva API /history-backups/me exige rol paciente activo y sesión válida; lista, guarda, descarga y elimina exclusivamente copias propias. Guarda bytes opacos en ClinicalHistoryBackup y comparte la vinculación de bóveda DocumentBackupVault. Las copias no pasan por MedicalHistoryNote, por lo que no se mezclan con los snapshots del cuestionario ni se devuelven como notas clínicas en claro.

Se conservan hasta 10 copias, con cuota de 30 MiB cifrados por cuenta. Los límites configurables pueden reducirse, sin superar esos máximos. Las escrituras toman el bloqueo transaccional de la cuenta antes de comprobar vinculación de bóveda y cuotas. Repetir el mismo identificador y bytes devuelve la misma copia; otro contenido con ese identificador se rechaza. No se eliminan versiones automáticamente. El borrado requiere confirmación del usuario e If-Match con el hash revisado; conserva eventos locales y la vinculación de bóveda. Las copias históricas de PostgreSQL/NAS pueden seguir reteniendo los bytes eliminados según su retención existente.

## Activación pendiente

El esquema nuevo es aditivo y se probó en bases temporales aisladas. Hay que publicar los cambios, aplicar la migración mediante el operador de base de datos, preparar una versión inmutable y activarla con el procedimiento de runtime existente. No se cambiarán claves JWT, credenciales ni datos clínicos existentes. La aplicación nueva se instalará después de activar la ruta, conservando sus datos.

Aceptación propuesta: crear una nota sintética en el teléfono, guardar una copia, recuperar la bóveda en el emulador, consultar/revisar la copia y confirmar sólo la nota ausente; repetir para comprobar que no se duplica. No se borra la nota del teléfono para probar. Comprobar también bloqueo durante la revisión y conservación de una entrada local con el mismo identificador y contenido distinto mediante pruebas sintéticas.

## Validación automatizada

Paciente: 182 pruebas aprobadas (166 generales y 16 de recuperación en ejecución separada), incluidas 10 regresiones de este servicio e interfaz. Core: 75 pruebas aprobadas (71 generales y 4 de archivo de recuperación aparte), incluidas 5 de cifrado y transporte del historial. Se cubren ida y vuelta exacta, recuperación de la bóveda, manipulación de contenido/contexto, límites, conflictos, revisión obsoleta, bloqueo/cancelación, respuestas perdidas con reintento después de recrear el servicio, borrado de una copia incierta sin perder eventos locales, esquema inválido y texto al 200 %. Análisis dirigido sin observaciones y APK debug compilada.

Backend: 52 pruebas generales, 5 del nuevo respaldo (incluido su contenedor de subpruebas), 9 de documentos, 8 de permisos y 6 de las herramientas de respaldo aprobadas. Las pruebas de base de datos se ejecutaron exclusivamente en bases nuevas aisladas con datos sintéticos, incluidas la migración y la matriz de permisos. Compilación y typecheck aprobados. No se aplicó la migración en la base activa ni se cambió el runtime. Las comprobaciones operativas confirmaron servicio activo y salud HTTP 200.

## Publicación autorizada — 4 de diciembre de 2026

El propietario autorizó commit y push de ambos repositorios y la preparación del despliegue. Se publican exclusivamente código, migración, pruebas y documentación de este respaldo. Se preservan los archivos Docker ajenos sin seguimiento. Tras publicar se generará una copia cifrada previa, se aplicará la migración aditiva con su política explícita de permisos y se preparará el runtime inmutable. La activación administrativa con sudo se mantiene como paso manual del operador.
