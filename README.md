# Il Calcio Tunuyán · Reservas por WhatsApp

Prototipo local con agenda SQLite y simulador de cliente y encargado. Usar solo datos ficticios. Los roles son simulados. No hay envío real por Meta, autenticación de producción ni procesamiento de pagos.

## Probar sin instalar

Descargá [la demo v3](entregas/Il-Calcio-Demo-v3.html) y abrila en un navegador de escritorio. Los datos se reinician al recargar. También está la [calculadora de costos](entregas/Il-Calcio-Costos-Free.html).

## Ejecutar con persistencia

Con Node.js 24, ejecutá **Iniciar.cmd** en Windows o **node app.cjs** desde la raíz. La base queda en data/, excluida de Git. No publiques el servidor en internet.

- [Simulador](http://127.0.0.1:38752/) con reservas por botones y registro de cobros.
- [Agenda diaria](http://127.0.0.1:38752/admin) con CSV, caja y ocupación.
- [Turnos fijos](http://127.0.0.1:38752/admin/fijos) con cambios por fecha.
- [Historial de clientes](http://127.0.0.1:38752/admin/clientes) por número.

El simulador solicita asistencia a las 12:00 de Mendoza y libera a las 13:30 las reservas elegibles sin respuesta. El servidor debe seguir encendido. Para simular ambos horarios usá la demo portátil con un turno de mañana a las 21:00.

## Desarrollo y Supabase

Ejecutá **node --test** y **node demo/build.cjs** desde la raíz. La demo y el servidor local no necesitan claves.

En una instancia nueva de Supabase, el orden de referencia es cloud/migrations/ por fecha y luego cloud/shared.sql. No repetir estas migraciones en la instancia existente. cloud/verify.sql prueba reservas dentro de una transacción revertida. cloud/agenda.cjs es un adaptador para un servidor autenticado, pendiente de integración. El respaldo cloud/backup.ps1 cubre el esquema il_calcio, sin las cuentas Auth. Falta validar la restauración.

## Historial

La copia de GitHub incluye historial.bundle con los commits originales de desarrollo. Para recuperarlos desde una copia descargada, ejecutá **git clone historial.bundle il-calcio-local**.
