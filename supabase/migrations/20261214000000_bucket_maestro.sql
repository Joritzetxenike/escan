/* =======================================================
 * BUCKET `maestro`: el maestro de artículos como fichero
 * =======================================================
 *
 * Hasta ahora cada móvil que pulsaba Actualizar llamaba a la RPC
 * `descargar_maestro_articulos()`, que recorría los ~279.000
 * artículos y montaba DENTRO de Postgres un JSON de ~15 MB
 * (4-5 s por llamada). Varios móviles a la vez disparaban la
 * memoria del servidor.
 *
 * Ahora el JSON se genera UNA vez, al importar el maestro
 * (`scripts/publicarMaestro.js`, que lee la tabla por páginas
 * desde el PC), y se deja aquí como fichero:
 *
 *   maestro/ultimo.json                 puntero pequeño
 *                                        { fichero, generado_at, total }
 *   maestro/articulos-<fecha>.json      el maestro completo
 *
 * Los móviles se bajan el fichero como cualquier estático,
 * servido y cacheado por la CDN: la base de datos no interviene.
 *
 * PÚBLICO para lectura (así lo sirve la CDN). No expone nada
 * nuevo: los artículos ya se leen con la clave del APK. Escribir
 * solo con `service_role` (no hay políticas de escritura).
 * ======================================================= */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'maestro',
  'maestro',
  true,
  104857600,
  array['application/json']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
