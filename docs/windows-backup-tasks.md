# Tareas de respaldo de Windows sin terminal — 28 de noviembre de 2026

El propietario reportó ventanas de terminal que aparecían y desaparecían una o dos veces por hora. La frecuencia coincidía con las tareas Kuvi-DatabaseBackup-Pull (minuto 32) y Kuvi-DatabaseBackup-Watch (minuto 45), configuradas para iniciar PowerShell directamente con WindowStyle Hidden. Las tareas conservaban resultados satisfactorios. La transferencia directa Ubuntu al NAS no depende de esas tareas.

## Corrección aplicada

Las dos acciones activas ahora ejecutan `KuviBackupTask.exe pull` y `KuviBackupTask.exe watch` desde el directorio privado `.kuvi-backup`. El lanzador se compila desde `ops/windows/KuviBackupTask.cs` como un ejecutable GUI de Windows. No crea ventanas ni asigna una consola al iniciar. Inicia Windows PowerShell 5.1 con UseShellExecute=false, CreateNoWindow=true y entrada/salida redirigidas, conservando el código de salida para el Programador de tareas.

Los tres wrappers PowerShell utilizan `Invoke-KuviBackupNode.ps1` para iniciar Node también con CreateNoWindow=true y sin consola. Los módulos Node existentes ya ocultan las ventanas de sus procesos SSH/SCP. La salida de las herramientas no se registra en el lanzador; sus archivos `task-runner-pull.json` y `task-runner-watch.json` guardan únicamente tarea, fechas y código de salida. Los estados de transferencia y monitor se conservan por separado como antes.

`Register-KuviBackupTasks.ps1 -MigrateExisting` acepta únicamente las acciones PowerShell anteriores esperadas, guarda XML privado de cada tarea y sustituye solo su acción. Conserva sus horarios, usuario, privilegios limitados y condiciones. `-VerifyOnly` comprueba el resultado sin modificarlo. La tarea Windows de transferencia al NAS permanece deshabilitada, porque la copia principal se ejecuta en Ubuntu cada doce horas.

La acción de copia adicional al PC deja además de depender de una ruta versionada del PowerShell incluido en otra aplicación. El lanzador utiliza Windows PowerShell del sistema para mantener la API WinRT de notificaciones existente. No se modificaron las preferencias de Windows ni el comportamiento de los avisos de problema/recuperación.

## Instalación reproducible

Copiar los scripts, el fuente C# y los módulos de respaldo al directorio privado del operador. Los scripts PowerShell se guardan en UTF-8 con BOM para Windows PowerShell 5.1. Ejecutar:

```powershell
& "$env:USERPROFILE\.kuvi-backup\Build-KuviBackupTaskRunner.ps1"
& "$env:USERPROFILE\.kuvi-backup\Register-KuviBackupTasks.ps1" -MigrateExisting
& "$env:USERPROFILE\.kuvi-backup\Register-KuviBackupTasks.ps1" -VerifyOnly
```

La compilación utiliza el compilador .NET Framework de Windows, sin descargar paquetes ni requerir permisos administrativos. Genera el EXE exclusivamente en el directorio privado; el binario, las configuraciones reales y las copias XML de tareas no se añaden a Git. Una compilación fallida no sustituye el ejecutable existente. Si está en uso, Windows puede impedir su sustitución: esperar a que la tarea finalice antes de volver a compilar.

Para una prueba manual sin consola, iniciar directamente el ejecutable GUI con el argumento permitido `watch`, `pull` o `test-notification`. Las tareas de copia y monitor conservan sus límites de ejecución y el lanzador añade un límite inferior propio. Un argumento desconocido devuelve 64 sin ejecutar herramientas. Una ausencia de script devuelve 78. El lanzador no acepta comandos o rutas arbitrarios.

## Evidencia

- Sintaxis de los scripts PowerShell validada y compilación C# correcta.
- Inspección del encabezado PE: subsistema Windows GUI (2), no subsistema consola.
- Pruebas del lanzador: argumento inválido devuelve 64; `watch` y `pull` terminan con 0.
- Migración y verificación de las dos tareas activas completadas; XML anterior conservado en la carpeta privada.
- Ejecución explícita de ambas mediante el Programador de tareas: registros del lanzador con código 0; copia adicional verificó siete respaldos sin duplicados; monitor directo NAS correcto.
- El propietario confirmó que no apareció ninguna terminal durante esa prueba.

Las credenciales NAS, cifrado, cuotas, archivos de respaldo y cron de Ubuntu no se modificaron. No hubo cambios de Flutter ni despliegue de API. Herramientas y documentación incluidas en el checkpoint de tareas silenciosas autorizado por el propietario. La aceptación inicial utilizó el inicio explícito de las tareas reales; la revisión del 1 de diciembre confirmó funcionamiento posterior del monitor y conserva los horarios originales.

Cambio posterior solicitado por el propietario: Kuvi-DatabaseBackup-Pull quedó deshabilitada. Kuvi-DatabaseBackup-Watch permanece activa y la tarea Windows al NAS sigue deshabilitada. Las copias existentes del PC se conservan; los respaldos diarios y la transferencia directa Ubuntu-NAS cada doce horas no se modifican. Se guardó XML privado de la tarea anterior y enablePcPull=false en la configuración privada; el registro de tareas respeta esa preferencia en reinstalaciones.

Revisión del 1 de diciembre: el monitor registró inaccesibilidad temporal del servidor al iniciar la sesión. Una nueva comprobación recuperó el estado correcto sin cambios de datos o configuración NAS. Se conservan esos eventos como fallos de conectividad, sin atribuirles una causa de red específica no comprobada.
