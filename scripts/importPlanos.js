require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { crearCliente } = require('./lib/supabaseClient');

/* =======================================================
 * SUBIDA MASIVA DE PLANOS Y CAPTURAS → bucket `planos`
 * =======================================================
 *
 * Sube de una vez una carpeta del PC a las carpetas que les
 * tocan en Supabase Storage (sección › área › ubicación), las
 * mismas que se ven en la app y en el panel.
 *
 * La carpeta de origen puede organizarse de tres formas, y se
 * pueden mezclar:
 *
 *   capturas/
 *   ├── CARP/A00/Z01/foto1.jpg        carpetas como en Supabase
 *   ├── CARP-A00-Z02/foto.png         una carpeta por ubicación (su código)
 *   ├── CARP/plano general.pdf        planos de la sección
 *   └── CARP-A00-Z03 estanteria.jpg   suelta: el código al principio
 *                                     del nombre (sale de ahí la carpeta)
 *
 * Uso:
 *   node scripts/importPlanos.js <carpeta> [--dry-run] [--sobrescribir] [--forzar]
 *   npm run import:planos -- <carpeta> --dry-run
 *
 *   --dry-run       enseña qué subiría y adónde, sin subir nada
 *   --sobrescribir  sustituye los ficheros que ya existan con el mismo
 *                   nombre (por defecto se dejan y se avisa)
 *   --forzar        sube también a secciones / áreas / ubicaciones que no
 *                   están en el maestro (por defecto se omiten y se avisa)
 *
 * - Formatos: PDF, PNG, JPG/JPEG, WEBP. Máximo 50 MB por fichero (lo
 *   que admite el bucket). El resto se ignora y se lista.
 * - Nombres de fichero sin tildes y sin caracteres raros, igual que al
 *   subir desde el panel.
 * - Códigos de carpeta en mayúsculas (como en el maestro).
 * - Usa SUPABASE_SERVICE_ROLE_KEY de .env (el bucket solo deja escribir
 *   a administradores).
 * ======================================================= */

const BUCKET = 'planos';
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_NIVELES = 3;
const EN_PARALELO = 4;

const TIPOS = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const SEGMENTO_VALIDO = /^[A-Z0-9._-]+$/;

/* Código al principio de un nombre suelto: CARP-A00-Z01, CARP-A00 o
   CARP, seguido de espacio, guion bajo, punto o nada. */
const CODIGO_EN_NOMBRE = /^([A-Za-z0-9]+(?:-[A-Za-z0-9]+){0,2})(?=[ _.]|$)/;

/** Igual que `limpiarNombre` del panel (web-admin/src/services/planosApi.js). */
function limpiarNombre(nombre) {
  const limpio = String(nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ._()-]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return limpio.replace(/^\.+/, '') || 'plano';
}

/** `['CARP-A00-Z01']` o `['CARP','A00','Z01']` → `['CARP','A00','Z01']`. */
function segmentosDe(partes) {
  return partes
    .flatMap((parte) => String(parte).split('-'))
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

function recorrer(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = path.join(dir, entrada.name);
    if (entrada.isDirectory()) return recorrer(ruta);
    return entrada.isFile() ? [ruta] : [];
  });
}

/** Decide adónde va cada fichero, o por qué no se sube. */
function planificar(raiz) {
  const planes = [];
  const ignorados = [];

  for (const fichero of recorrer(raiz)) {
    const relativo = path.relative(raiz, fichero);
    const partes = relativo.split(path.sep);
    const nombre = partes.pop();
    const ext = path.extname(nombre).toLowerCase();

    if (nombre.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(nombre)) {
      continue;
    }

    if (!TIPOS[ext]) {
      ignorados.push({ relativo, motivo: 'formato no admitido (PDF, PNG, JPG, WEBP)' });
      continue;
    }

    const bytes = fs.statSync(fichero).size;
    if (bytes > MAX_BYTES) {
      ignorados.push({ relativo, motivo: 'pesa más de 50 MB' });
      continue;
    }

    let segmentos = segmentosDe(partes);

    /* Fichero suelto en la raíz: el código va en el nombre */
    if (segmentos.length === 0) {
      const coincide = nombre.match(CODIGO_EN_NOMBRE);
      const candidato = coincide ? segmentosDe([coincide[1]]) : [];
      /* Un nombre sin guiones (p. ej. "foto.jpg") no se toma por
         una sección: tiene que traer al menos SECCION-AREA. */
      if (candidato.length >= 2) segmentos = candidato;
    }

    if (segmentos.length === 0) {
      ignorados.push({ relativo, motivo: 'no se sabe a qué ubicación va (ponlo en su carpeta o empieza el nombre por el código)' });
      continue;
    }

    if (segmentos.length > MAX_NIVELES) {
      ignorados.push({ relativo, motivo: `demasiados niveles de carpeta (${segmentos.join('/')})` });
      continue;
    }

    const malo = segmentos.find((s) => !SEGMENTO_VALIDO.test(s));
    if (malo) {
      ignorados.push({ relativo, motivo: `nombre de carpeta no válido: «${malo}»` });
      continue;
    }

    const destinoNombre = limpiarNombre(nombre);

    planes.push({
      origen: fichero,
      relativo,
      segmentos,
      ruta: `${segmentos.join('/')}/${destinoNombre}`,
      tipo: TIPOS[ext],
      bytes,
    });
  }

  return { planes, ignorados };
}

/* ---------- Maestro: qué secciones/áreas/ubicaciones existen ---------- */

async function cargarMaestro(client) {
  const secciones = new Set();
  const areas = new Set();
  const ubicaciones = new Set();

  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await client
      .from('maestroUbicacion')
      .select('seccion, area, subzona')
      .range(desde, desde + 999);
    if (error) throw error;

    data.forEach(({ seccion, area, subzona }) => {
      secciones.add(seccion);
      areas.add(`${seccion}/${area}`);
      ubicaciones.add(`${seccion}/${area}/${subzona}`);
    });

    if (data.length < 1000) break;
  }

  return (segmentos) => {
    const clave = segmentos.join('/');
    if (segmentos.length === 1) return secciones.has(clave);
    if (segmentos.length === 2) return areas.has(clave);
    return ubicaciones.has(clave);
  };
}

const formatearTamano = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function main() {
  const args = process.argv.slice(2);
  const flags = args.filter((a) => a.startsWith('--'));
  const posicionales = args.filter((a) => !a.startsWith('--'));

  const dryRun = flags.includes('--dry-run');
  const sobrescribir = flags.includes('--sobrescribir');
  const forzar = flags.includes('--forzar');

  if (!posicionales[0]) {
    console.error('Uso: node scripts/importPlanos.js <carpeta> [--dry-run] [--sobrescribir] [--forzar]');
    process.exit(1);
  }

  const raiz = path.resolve(process.cwd(), posicionales[0]);

  if (!fs.existsSync(raiz) || !fs.statSync(raiz).isDirectory()) {
    console.error(`No existe la carpeta: ${raiz}`);
    process.exit(1);
  }

  const { planes, ignorados } = planificar(raiz);

  const client = crearCliente();

  /* ---------- Contra el maestro ---------- */

  const existe = await cargarMaestro(client);
  const desconocidos = planes.filter((p) => !existe(p.segmentos));
  const aSubir = forzar ? planes : planes.filter((p) => existe(p.segmentos));

  /* ---------- Resumen ---------- */

  console.log(`\n=== ${raiz} ===`);
  console.log(`Ficheros a subir: ${aSubir.length}${dryRun ? ' (DRY RUN: no se sube nada)' : ''}`);

  const porCarpeta = new Map();
  aSubir.forEach((p) => {
    const carpeta = p.segmentos.join('/');
    porCarpeta.set(carpeta, [...(porCarpeta.get(carpeta) ?? []), p]);
  });

  [...porCarpeta.keys()].sort().forEach((carpeta) => {
    const lista = porCarpeta.get(carpeta);
    console.log(`  ${carpeta}/  (${lista.length})`);
    lista.forEach((p) =>
      console.log(`      ${path.basename(p.ruta)}  ${formatearTamano(p.bytes)}  ← ${p.relativo}`)
    );
  });

  if (desconocidos.length) {
    console.log(`\n${forzar ? 'Se suben igualmente (--forzar)' : 'Omitidos'}: ${desconocidos.length} a carpetas que no están en el maestro`);
    desconocidos.forEach((p) => console.log(`  ${p.segmentos.join('-')}  ← ${p.relativo}`));
  }

  if (ignorados.length) {
    console.log(`\nIgnorados: ${ignorados.length}`);
    ignorados.forEach((i) => console.log(`  ${i.relativo}: ${i.motivo}`));
  }

  if (dryRun || aSubir.length === 0) {
    if (dryRun) console.log('\nDRY RUN: no se ha subido nada.');
    return;
  }

  /* ---------- Subida (de EN_PARALELO en EN_PARALELO) ---------- */

  console.log('');
  const resultado = { subidos: 0, sustituidos: 0, yaExistian: [], errores: [] };
  let hechos = 0;

  const subirUno = async (p) => {
    const { error } = await client.storage
      .from(BUCKET)
      .upload(p.ruta, fs.readFileSync(p.origen), {
        contentType: p.tipo,
        upsert: sobrescribir,
        cacheControl: '60',
      });

    if (!error) {
      resultado[sobrescribir ? 'sustituidos' : 'subidos'] += 1;
    } else if (String(error.statusCode) === '409' || /exists|duplicate/i.test(error.message ?? '')) {
      resultado.yaExistian.push(p.ruta);
    } else {
      resultado.errores.push(`${p.ruta}: ${error.message}`);
    }

    hechos += 1;
    process.stdout.write(`\r  ${hechos}/${aSubir.length}`);
  };

  for (let i = 0; i < aSubir.length; i += EN_PARALELO) {
    await Promise.all(aSubir.slice(i, i + EN_PARALELO).map(subirUno));
  }

  console.log('\n');
  console.log(sobrescribir
    ? `Subidos o sustituidos: ${resultado.sustituidos}`
    : `Subidos: ${resultado.subidos}`);

  if (resultado.yaExistian.length) {
    console.log(`Ya existían (no se tocan; usa --sobrescribir para sustituirlos): ${resultado.yaExistian.length}`);
    resultado.yaExistian.forEach((r) => console.log(`  ${r}`));
  }

  if (resultado.errores.length) {
    console.log(`Errores: ${resultado.errores.length}`);
    resultado.errores.forEach((e) => console.log(`  ${e}`));
    process.exit(1);
  }

  console.log('\nListo. Se ven al momento en la app y en el panel (botón Planos).');
}

main().catch((err) => {
  console.error('\nERROR:', err.message || err);
  process.exit(1);
});
