/* =======================================================
 * BORRAR LA RPC descargar_maestro_articulos()
 * =======================================================
 *
 * Montaba dentro de Postgres el JSON del maestro (~15 MB,
 * 4-5 s y mucha memoria por llamada). Desde
 * 20261214000000_bucket_maestro.sql los móviles se bajan el
 * maestro como FICHERO del bucket `maestro` (lo genera
 * `scripts/publicarMaestro.js` al importar), así que ya no se
 * usa. Borrarla evita que nadie pueda volver a lanzar la
 * consulta pesada.
 *
 * Ojo: una instalación NUEVA del APK 1.0.5 arranca la primera
 * vez con el código que lleva dentro (anterior a la OTA), que
 * llamaba a esta RPC: ese primer arranque no podrá bajar el
 * maestro y lo avisará en la franja. Al cerrar y volver a abrir
 * la app ya tiene la OTA y lo baja del fichero. El próximo APK
 * que se compile ya no tiene este problema.
 * ======================================================= */

drop function if exists public.descargar_maestro_articulos();
