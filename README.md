# holamundo

Mi página para organizar el día a día: trabajo como residente de traumatología, ocio, ahorro y tareas.

- **Hoy**: el mes entero en grande (con Google Calendar, turnos y planes), tareas de hoy, planes y balance del mes.
- **Trabajo**: calendario de turnos (el saliente se calcula solo) y libro quirúrgico.
- **Ocio**: planes y próximos fines de semana sin guardia.
- **Ahorro**: ingresos, gastos y objetivos.
- **Día a día**: tareas y lista de la compra.

Es una web estática, sin dependencias: basta con abrir `index.html`. La página de prueba original está en `hola.html`.

## Datos

Todo se guarda en el `localStorage` del navegador y no sale de él. No hay sincronización entre dispositivos: para eso están «Descargar copia» y «Restaurar copia».

### Google Calendar

La página puede leer (nunca modificar) Google Calendar. Hace falta un ID de cliente OAuth de tipo «Aplicación web», con `https://jorgesanchezcot-gif.github.io` como origen autorizado de JavaScript, en `GOOGLE_CLIENTE` (`google.js`). El color de cada evento sale de su nombre (`clasificar`). Los eventos van de Google al navegador y se guardan solo ahí; no entran en las copias. El permiso dura alrededor de una hora: después hay que pulsar «Volver a conectar».

Este repositorio es público, así que no subas aquí las copias. No registres datos de pacientes.
