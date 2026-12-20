require('dotenv').config({ quiet: true });
const { crearCliente } = require('./lib/supabaseClient');

/* =======================================================
 * PUBLICAR EL MAESTRO DE ARTÍCULOS COMO FICHERO
 * =======================================================
 *
 * Genera el JSON que los móviles guardan como copia local y lo
 * sube al bucket público `maestro` de Supabase Storage:
 *
 *   articulos-<fecha>.json   el maestro completo (nombre con
 *                            versión: la CDN nunca sirve uno viejo)
 *   ultimo.json              puntero { fichero, generado_at, total }
 *                            (caché de 60 s)
 *
 * Así la descarga del maestro no toca Postgres: aquí la tabla se
 * lee POR PÁGINAS de 1.000 filas (consultas pequeñas) y el JSON
 * se monta en el PC, una sola vez por import.
 *
 * Formato 2: codigos, sic, genericos, descripciones_lista (array
 *   alineado con codigos), unidad_defecto,
 *   unidades (solo las que no son la unidad por defecto)
 * + generado_at y total.
 *
 * Uso:
 *   npm run publicar:maestro
 *   (importArticulos.js lo llama solo al terminar un import)
 *
 * Usa SUPABASE_SERVICE_ROLE_KEY de .env. Migración:
 * supabase/migrations/20261214000000_bucket_maestro.sql
 * ======================================================= */

const BUCKET = 'maestro';
const PUNTERO = 'ultimo.json';
const PAGINA = 1000;
const VERSIONES_A_CONSERVAR = 2;

async function leerArticulos(client, alProgresar) {
  const filas = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await client
      .from('maestroArticulo')
      .select('item, dsca, tipo, unit')
      .order('item', { ascending: true })
      .range(desde, desde + PAGINA - 1);
    if (error) throw error;
    filas.push(...data);
    if (alProgresar) alProgresar(filas.length);
    if (data.length < PAGINA) break;
  }
  return filas;
}

/** Las filas de `maestroArticulo` → el JSON de la copia local. */
function construirMaestro(filas, generadoAt) {
  const codigos = [];
  const sic = [];
  const genericos = [];
  /* Array alineado con `codigos` ('' si no tiene), no un objeto
     { código: descripción }: Hermes (el motor JS del móvil) solo
     admite 196.607 propiedades por objeto y perdía el resto. */
  const descripcionesLista = [];
  const conteoUnidades = new Map();

  for (const fila of filas) {
    codigos.push(fila.item);

    const tipo = String(fila.tipo ?? '').toUpperCase();
    if (tipo === 'SIC') sic.push(fila.item);
    if (tipo === 'GEN' || tipo === 'GENERICO') genericos.push(fila.item);

    descripcionesLista.push(fila.dsca && fila.dsca !== '-' ? fila.dsca : '');

    if (fila.unit != null) {
      conteoUnidades.set(fila.unit, (conteoUnidades.get(fila.unit) ?? 0) + 1);
    }
  }

  /* La unidad más común va aparte; en `unidades` solo las demás
     (así el fichero no crece ~6 MB repitiendo «U»). */
  let unidadDefecto = null;
  let maximo = 0;
  conteoUnidades.forEach((veces, unidad) => {
    if (veces > maximo) {
      maximo = veces;
      unidadDefecto = unidad;
    }
  });

  const unidades = {};
  for (const fila of filas) {
    if (fila.unit !== unidadDefecto) unidades[fila.item] = fila.unit ?? '';
  }

  return {
    formato: 2,
    generado_at: generadoAt,
    total: codigos.length,
    codigos,
    sic,
    genericos,
    descripciones_lista: descripcionesLista,
    unidad_defecto: unidadDefecto,
    unidades,
  };
}

const sello = (fecha) => fecha.replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

async function subir(client, ruta, contenido, cacheControl) {
  const { error } = await client.storage
    .from(BUCKET)
    .upload(ruta, Buffer.from(contenido, 'utf8'), {
      contentType: 'application/json',
      cacheControl,
      upsert: true,
    });
  if (error) throw error;
}

/** Deja solo las `VERSIONES_A_CONSERVAR` más recientes. */
async function limpiarVersiones(client, actual) {
  const { data, error } = await client.storage.from(BUCKET).list('', { limit: 1000 });
  if (error) throw error;

  const viejos = (data ?? [])
    .map((f) => f.name)
    .filter((n) => /^articulos-.*\.json$/.test(n) && n !== actual)
    .sort()
    .reverse()
    .slice(VERSIONES_A_CONSERVAR - 1);

  if (viejos.length) {
    const { error: e } = await client.storage.from(BUCKET).remove(viejos);
    if (e) throw e;
  }
  return viejos;
}

/**
 * Genera y sube el maestro. Devuelve `{ fichero, generado_at, total, bytes }`.
 */
async function publicarMaestro(client, { log = console.log } = {}) {
  const generadoAt = new Date().toISOString();

  log('Leyendo maestroArticulo por páginas…');
  const filas = await leerArticulos(client, (n) =>
    process.stdout.write(`\r  ${n} artículos leídos`)
  );
  process.stdout.write('\n');

  if (filas.length === 0) {
    throw new Error('maestroArticulo está vacío: no se publica nada');
  }

  const maestro = construirMaestro(filas, generadoAt);
  const contenido = JSON.stringify(maestro);
  const fichero = `articulos-${sello(generadoAt)}.json`;

  /* Primero el fichero (caché larga: su nombre ya es único) y
     después el puntero: un móvil nunca ve un puntero que apunte a
     un fichero que aún no existe. */
  await subir(client, fichero, contenido, '31536000');

  const puntero = { fichero, generado_at: generadoAt, total: maestro.total };
  await subir(client, PUNTERO, JSON.stringify(puntero), '60');

  const borrados = await limpiarVersiones(client, fichero);

  log(`Maestro publicado: ${fichero} (${maestro.total} artículos, ${(Buffer.byteLength(contenido) / 1048576).toFixed(1)} MB)`);
  log(`  SIC: ${maestro.sic.length} · genéricos: ${maestro.genericos.length} · con descripción: ${maestro.descripciones_lista.filter(Boolean).length} · unidad por defecto: ${maestro.unidad_defecto} (+${Object.keys(maestro.unidades).length} excepciones)`);
  if (borrados.length) log(`  Versiones antiguas borradas: ${borrados.join(', ')}`);

  return { ...puntero, bytes: Buffer.byteLength(contenido) };
}

module.exports = { publicarMaestro, construirMaestro, BUCKET, PUNTERO };

if (require.main === module) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Hace falta SUPABASE_SERVICE_ROLE_KEY en .env para subir al bucket.');
    process.exit(1);
  }

  publicarMaestro(crearCliente()).catch((err) => {
    console.error('\nERROR:', err.message || err);
    process.exit(1);
  });
}
