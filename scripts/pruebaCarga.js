require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const { crearCliente } = require('./lib/supabaseClient');
const { upsertLotes } = require('./lib/upsertLotes');

/* =======================================================
 * PRUEBA DE CARGA CONTRA SUPABASE
 * =======================================================
 *
 * Simula muchos móviles contando a la vez para ver si la base
 * de datos aguanta el día del inventario. Va contra PRODUCCIÓN
 * pero solo con datos de prueba:
 *
 *   - secciones `STRESS…` creadas para la prueba (Inicio);
 *   - matrícula `STRESS<n>` en lo que guarda;
 *   - al acabar (siempre, también si falla) borra de `conteo`
 *     todo lo de `ubicacion like 'STRESS%'` y las secciones,
 *     áreas y ubicaciones `STRESS…`.
 *
 * Cada operario simulado hace lo mismo que la app, con la clave
 * anónima: matrículas de la ubicación (aviso de recuento), por
 * artículo `obtenerMovimiento` + `guardar_movimiento` (a veces
 * una corrección), `finalizar_ubicacion` al acabar, y de vez en
 * cuando el árbol de ubicaciones.
 *
 * Escenarios:
 *   A  repartidos: cada operario en su propia sección
 *   B  misma sección: todos en STRESSX (mide la cola del
 *      `for update` de guardar_movimiento sobre maestroSeccion)
 *
 * Uso:
 *   npm run prueba:carga -- --dry-run
 *   npm run prueba:carga -- --escalones 5 --duracion 30
 *   npm run prueba:carga                       (10,30,60,100 · 120 s · realista · ambos)
 *   npm run prueba:carga -- --modo tope --escenario B
 *   npm run prueba:carga -- --precarga 30000   (llena antes conteo con 30.000 filas STRESS)
 *   npm run prueba:carga -- --limpiar          (solo borra los datos STRESS)
 *
 * Resultado en consola y en informes/prueba-carga-<fecha>.json.
 * Lanzarla fuera de horas de uso.
 * ======================================================= */

const PREFIJO = 'STRESS';
const SECCION_B = `${PREFIJO}X`;
const SECCION_PRECARGA = `${PREFIJO}P`;
const ARTICULOS_POR_UBICACION_PRECARGA = 20;
const AREAS_A = 10;
const SUBZONAS_A = 20;
const AREAS_B = 50;
const SUBZONAS_B = 40;

const CRITERIO = {
  p95GuardarMs: 1000,
  maxMs: 5000,
};

const TIMEOUT_MS = 15000;

/* ---------- Utilidades puras (con tests) ---------- */

function percentil(valores, p) {
  if (!valores.length) return null;
  const ordenados = [...valores].sort((a, b) => a - b);
  const i = Math.min(
    ordenados.length - 1,
    Math.max(0, Math.ceil((p / 100) * ordenados.length) - 1)
  );
  return ordenados[i];
}

const pad = (n, ancho) => String(n).padStart(ancho, '0');

const nombreSeccionA = (i) => `${PREFIJO}${pad(i + 1, 3)}`;

/** Filas de sección, áreas y ubicaciones para una sección de prueba. */
function generarSeccion(seccion, nAreas, nSubzonas) {
  const areas = [];
  const ubicaciones = [];
  for (let a = 1; a <= nAreas; a++) {
    const area = `A${pad(a, 2)}`;
    areas.push({ seccion, area, stat: 'Inicio' });
    for (let z = 1; z <= nSubzonas; z++) {
      const subzona = `Z${pad(z, 2)}`;
      ubicaciones.push({
        seccion,
        area,
        subzona,
        codigo: `${seccion}-${area}-${subzona}`,
        stat: 'Inicio',
      });
    }
  }
  return { seccion: { seccion, stat: 'Inicio' }, areas, ubicaciones };
}

/**
 * Filas de `conteo` para llenar la tabla antes de medir (el día
 * del inventario puede tener ~30.000). Van a una sección aparte
 * (STRESSP) que los operarios simulados no tocan.
 */
function generarPrecarga(total, articulos) {
  const unicos = [...new Set(articulos)];
  const porUbicacion = Math.min(ARTICULOS_POR_UBICACION_PRECARGA, unicos.length);
  const nUbicaciones = Math.ceil(total / porUbicacion);
  const nSubzonas = 50;
  const nAreas = Math.ceil(nUbicaciones / nSubzonas);
  const seccion = generarSeccion(SECCION_PRECARGA, nAreas, nSubzonas);
  const ahora = Date.now();
  const filas = [];
  for (let u = 0; u < nUbicaciones && filas.length < total; u++) {
    const ub = seccion.ubicaciones[u];
    for (let k = 0; k < porUbicacion && filas.length < total; k++) {
      filas.push({
        ubicacion: ub.codigo,
        item: unicos[(u * 7 + k) % unicos.length],
        cant: 1 + ((u + k) % 50),
        matricula: `${PREFIJO}0`,
        updated_at: new Date(ahora - (total - filas.length) * 1000).toISOString(),
      });
    }
  }
  return { seccion, filas };
}

/** Plan de datos de prueba para los escenarios pedidos. */
function generarPlan({ maxOperarios, escenarios }) {
  const secciones = [];
  if (escenarios.includes('A')) {
    for (let i = 0; i < maxOperarios; i++) {
      secciones.push(generarSeccion(nombreSeccionA(i), AREAS_A, SUBZONAS_A));
    }
  }
  if (escenarios.includes('B')) {
    secciones.push(generarSeccion(SECCION_B, AREAS_B, SUBZONAS_B));
  }
  return secciones;
}

/**
 * Reparto de ubicaciones sin repetir: cada `tomar(clave)` saca
 * la siguiente libre de esa cola (en B todos comparten una).
 */
function crearRepartidor(colas) {
  const pendientes = new Map(
    Object.entries(colas).map(([clave, lista]) => [clave, [...lista]])
  );
  return {
    tomar(clave) {
      const cola = pendientes.get(clave);
      return cola && cola.length ? cola.shift() : null;
    },
    quedan(clave) {
      return pendientes.get(clave)?.length ?? 0;
    },
  };
}

/** Resumen de un escalón y si cumple el criterio. */
function resumirEscalon(muestras, errores, segundos) {
  const porOperacion = {};
  let total = 0;
  let maximo = 0;
  for (const [op, lista] of Object.entries(muestras)) {
    total += lista.length;
    const max = lista.length ? Math.max(...lista) : 0;
    maximo = Math.max(maximo, max);
    porOperacion[op] = {
      n: lista.length,
      p50: percentil(lista, 50),
      p95: percentil(lista, 95),
      p99: percentil(lista, 99),
      max,
    };
  }
  const nErrores = Object.values(errores).reduce((s, n) => s + n, 0);
  const p95Guardar = porOperacion.guardar_movimiento?.p95 ?? null;
  const motivos = [];
  if (p95Guardar != null && p95Guardar >= CRITERIO.p95GuardarMs) {
    motivos.push(`p95 guardar_movimiento ${p95Guardar} ms ≥ ${CRITERIO.p95GuardarMs}`);
  }
  if (nErrores > 0) motivos.push(`${nErrores} errores`);
  if (maximo > CRITERIO.maxMs) motivos.push(`petición de ${maximo} ms > ${CRITERIO.maxMs}`);
  return {
    porOperacion,
    errores,
    peticiones: total,
    porSegundo: segundos > 0 ? Math.round((total / segundos) * 10) / 10 : 0,
    aprobado: motivos.length === 0,
    motivos,
  };
}

function leerOpciones(argv) {
  const valor = (nombre, defecto) => {
    const i = argv.indexOf(nombre);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : defecto;
  };
  const escenario = valor('--escenario', 'ambos').toUpperCase();
  return {
    escalones: valor('--escalones', '10,30,60,100')
      .split(',').map((n) => parseInt(n, 10)).filter((n) => n > 0),
    duracion: parseInt(valor('--duracion', '120'), 10),
    modo: valor('--modo', 'realista') === 'tope' ? 'tope' : 'realista',
    escenarios: escenario === 'AMBOS' ? ['A', 'B'] : [escenario].filter((e) => e === 'A' || e === 'B'),
    precarga: parseInt(valor('--precarga', '0'), 10) || 0,
    limpiar: argv.includes('--limpiar'),
    dryRun: argv.includes('--dry-run'),
  };
}

/* ---------- Supabase ---------- */

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const azar = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function fetchConTimeout(url, opciones = {}) {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), TIMEOUT_MS);
  return fetch(url, { ...opciones, signal: control.signal }).finally(() => clearTimeout(t));
}

function clienteAnonimo() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) throw new Error('Faltan EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_KEY');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchConTimeout },
  });
}

async function contarStress(admin) {
  const conteo = await admin.from('conteo').select('*', { count: 'exact', head: true }).like('ubicacion', `${PREFIJO}%`);
  const secciones = await admin.from('maestroSeccion').select('*', { count: 'exact', head: true }).like('seccion', `${PREFIJO}%`);
  const ubicaciones = await admin.from('maestroUbicacion').select('*', { count: 'exact', head: true }).like('seccion', `${PREFIJO}%`);
  for (const r of [conteo, secciones, ubicaciones]) if (r.error) throw r.error;
  return { conteo: conteo.count, secciones: secciones.count, ubicaciones: ubicaciones.count };
}

async function contarConteoReal(admin) {
  const { count, error } = await admin.from('conteo').select('*', { count: 'exact', head: true }).not('ubicacion', 'like', `${PREFIJO}%`);
  if (error) throw error;
  return count;
}

async function limpiar(admin) {
  console.log('\nLimpiando datos STRESS…');
  const pasos = [
    ['conteo', 'ubicacion'],
    ['maestroUbicacion', 'seccion'],
    ['maestroArea', 'seccion'],
    ['maestroSeccion', 'seccion'],
  ];
  for (const [tabla, columna] of pasos) {
    const { error } = await admin.from(tabla).delete().like(columna, `${PREFIJO}%`);
    if (error) throw new Error(`No se pudo limpiar ${tabla}: ${error.message}`);
  }
  const quedan = await contarStress(admin);
  const limpio = quedan.conteo === 0 && quedan.secciones === 0 && quedan.ubicaciones === 0;
  console.log(limpio ? 'Limpio: no queda nada STRESS.' : `OJO, quedan datos STRESS: ${JSON.stringify(quedan)}`);
  return limpio;
}

async function preparar(admin, plan) {
  const secciones = plan.map((s) => s.seccion);
  const areas = plan.flatMap((s) => s.areas);
  const ubicaciones = plan.flatMap((s) => s.ubicaciones);
  console.log(`Creando ${secciones.length} secciones, ${areas.length} áreas y ${ubicaciones.length} ubicaciones STRESS…`);
  await upsertLotes(admin, 'maestroSeccion', secciones, 'seccion');
  await upsertLotes(admin, 'maestroArea', areas, 'seccion,area');
  /* `codigo` solo lo usa el script: la tabla no tiene esa columna. */
  await upsertLotes(
    admin,
    'maestroUbicacion',
    ubicaciones.map(({ seccion, area, subzona, stat }) => ({ seccion, area, subzona, stat })),
    'seccion,area,subzona'
  );
}

/** Códigos reales contables (ni SIC ni GEN) del maestro publicado. */
async function leerArticulos(anon) {
  const { data } = anon.storage.from('maestro').getPublicUrl('ultimo.json');
  const puntero = await (await fetch(`${data.publicUrl}?v=${Date.now()}`)).json();
  const { data: url } = anon.storage.from('maestro').getPublicUrl(puntero.fichero);
  const maestro = await (await fetch(url.publicUrl)).json();
  const excluir = new Set([...(maestro.sic ?? []), ...(maestro.genericos ?? []), 'VACIA']);
  const codigos = maestro.codigos.filter((c) => !excluir.has(c));
  const muestra = [];
  for (let i = 0; i < 2000; i++) muestra.push(codigos[Math.floor(Math.random() * codigos.length)]);
  return muestra;
}

/* ---------- Operario simulado ---------- */

function crearMedidor() {
  const muestras = {};
  const errores = {};
  return {
    muestras,
    errores,
    async medir(op, fn) {
      const t0 = Date.now();
      try {
        const r = await fn();
        if (r && r.error) throw r.error;
        (muestras[op] ??= []).push(Date.now() - t0);
        return r;
      } catch (e) {
        (muestras[op] ??= []).push(Date.now() - t0);
        const tipo = e?.name === 'AbortError' || /abort/i.test(e?.message ?? '')
          ? 'timeout'
          : e?.code || e?.status || e?.name || 'desconocido';
        const clave = `${op}: ${tipo}`;
        errores[clave] = (errores[clave] ?? 0) + 1;
        return null;
      }
    },
  };
}

async function operario({ id, anon, medidor, repartidor, cola, articulos, modo, hasta, sinUbicaciones }) {
  const matricula = `${PREFIJO}${id}`;
  const pausa = () => (modo === 'tope' ? Promise.resolve() : esperar(azar(3000, 8000)));
  let ciclos = 0;

  while (Date.now() < hasta) {
    const ub = repartidor.tomar(cola);
    if (!ub) {
      sinUbicaciones.add(cola);
      return;
    }

    await medidor.medir('matriculas_ubicacion', () =>
      anon.from('conteo').select('matricula').eq('ubicacion', ub.codigo));

    if (ciclos % 3 === 0) {
      await medidor.medir('arbol_ubicaciones', () =>
        anon.from('maestroSeccion').select('seccion, maestroArea(area, maestroUbicacion(subzona))'));
    }

    const nArticulos = azar(10, 30);
    for (let k = 0; k < nArticulos && Date.now() < hasta; k++) {
      const articulo = articulos[(id * 31 + ciclos * 7 + k) % articulos.length];
      await medidor.medir('obtener_movimiento', () =>
        anon.from('conteo').select('ubicacion, item, cant').eq('ubicacion', ub.codigo).eq('item', articulo).maybeSingle());

      const guardar = () => anon.rpc('guardar_movimiento', {
        p_ubicacion: ub.codigo,
        p_articulo: articulo,
        p_cantidad: azar(1, 50),
        p_matricula: matricula,
      });
      await medidor.medir('guardar_movimiento', guardar);
      if (Math.random() < 0.1) await medidor.medir('guardar_movimiento', guardar);

      await pausa();
    }

    await medidor.medir('finalizar_ubicacion', () =>
      anon.rpc('finalizar_ubicacion', { p_seccion: ub.seccion, p_area: ub.area, p_subzona: ub.subzona }));
    ciclos++;
  }
}

async function escalon({ n, escenario, anon, repartidor, articulos, opciones }) {
  const medidor = crearMedidor();
  const sinUbicaciones = new Set();
  const inicio = Date.now();
  const hasta = inicio + opciones.duracion * 1000;
  await Promise.all(
    Array.from({ length: n }, (_, i) =>
      operario({
        id: i + 1,
        anon,
        medidor,
        repartidor,
        cola: escenario === 'A' ? nombreSeccionA(i) : SECCION_B,
        articulos,
        modo: opciones.modo,
        hasta,
        sinUbicaciones,
      }))
  );
  const segundos = (Date.now() - inicio) / 1000;
  return { ...resumirEscalon(medidor.muestras, medidor.errores, segundos), sinUbicaciones: [...sinUbicaciones] };
}

function imprimir(escenario, n, r) {
  console.log(`\n[${escenario}] ${n} operarios · ${r.peticiones} peticiones · ${r.porSegundo}/s · ${r.aprobado ? 'APROBADO' : 'NO APROBADO'}`);
  for (const [op, m] of Object.entries(r.porOperacion)) {
    console.log(`  ${op.padEnd(22)} n=${String(m.n).padStart(6)}  p50=${m.p50}ms  p95=${m.p95}ms  p99=${m.p99}ms  max=${m.max}ms`);
  }
  for (const [e, c] of Object.entries(r.errores)) console.log(`  ERROR ${e}: ${c}`);
  if (r.motivos.length) console.log(`  Motivos: ${r.motivos.join('; ')}`);
  if (r.sinUbicaciones.length) console.log(`  Aviso: se acabaron las ubicaciones de prueba en ${r.sinUbicaciones.length} colas (sube AREAS/SUBZONAS)`);
}

/* ---------- Principal ---------- */

async function main() {
  const opciones = leerOpciones(process.argv.slice(2));
  const admin = crearCliente();

  if (opciones.limpiar) {
    const ok = await limpiar(admin);
    process.exit(ok ? 0 : 1);
  }

  if (!opciones.escalones.length || !opciones.escenarios.length || !(opciones.duracion > 0)) {
    throw new Error('Opciones no válidas. Ej.: --escalones 10,30 --duracion 60 --modo realista --escenario A');
  }

  const maxOperarios = Math.max(...opciones.escalones);
  const plan = generarPlan({ maxOperarios, escenarios: opciones.escenarios });
  const totalUbicaciones = plan.reduce((s, x) => s + x.ubicaciones.length, 0);

  console.log('=== PRUEBA DE CARGA ===');
  console.log(`Escalones: ${opciones.escalones.join(', ')} operarios · ${opciones.duracion} s cada uno · modo ${opciones.modo} · escenarios ${opciones.escenarios.join(', ')}`);
  console.log(`Datos de prueba: ${plan.length} secciones STRESS, ${totalUbicaciones} ubicaciones`);
  console.log(`Duración aproximada: ${Math.round((opciones.escalones.length * opciones.escenarios.length * opciones.duracion) / 60)} min`);

  if (opciones.dryRun) {
    console.log('\n--dry-run: no se ha tocado nada.');
    return;
  }

  const previo = await contarStress(admin);
  if (previo.secciones > 0 || previo.conteo > 0) {
    throw new Error(`Ya hay datos STRESS (${JSON.stringify(previo)}). Lanza primero: npm run prueba:carga -- --limpiar`);
  }

  const conteoRealAntes = await contarConteoReal(admin);
  console.log(`Filas reales en conteo antes: ${conteoRealAntes}`);

  const anon = clienteAnonimo();
  const resultados = [];
  let limpio = false;

  try {
    const articulos = await leerArticulos(anon);

    if (opciones.precarga > 0) {
      const { seccion, filas } = generarPrecarga(opciones.precarga, articulos);
      plan.push(seccion);
      await preparar(admin, plan);
      console.log(`Llenando conteo con ${filas.length} filas de prueba (${SECCION_PRECARGA})…`);
      await upsertLotes(admin, 'conteo', filas, 'ubicacion,item', { actualizar: true });
      console.log(`Filas STRESS en conteo: ${(await contarStress(admin)).conteo}`);
    } else {
      await preparar(admin, plan);
    }

    const colas = {};
    for (const s of plan) colas[s.seccion.seccion] = s.ubicaciones;
    const repartidor = crearRepartidor(colas);

    for (const escenario of opciones.escenarios) {
      for (const n of opciones.escalones) {
        const r = await escalon({ n, escenario, anon, repartidor, articulos, opciones });
        imprimir(escenario, n, r);
        resultados.push({ escenario, operarios: n, ...r });
      }
    }
  } finally {
    limpio = await limpiar(admin);
    const conteoRealDespues = await contarConteoReal(admin);
    console.log(`Filas reales en conteo después: ${conteoRealDespues} (${conteoRealDespues === conteoRealAntes ? 'igual' : 'CAMBIÓ'})`);

    const fecha = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    const dir = path.join(__dirname, '..', 'informes');
    fs.mkdirSync(dir, { recursive: true });
    const fichero = path.join(dir, `prueba-carga-${fecha}.json`);
    fs.writeFileSync(fichero, JSON.stringify({ opciones, criterio: CRITERIO, resultados, limpio, conteoRealAntes, conteoRealDespues }, null, 2));
    console.log(`Informe: ${fichero}`);
  }

  for (const escenario of opciones.escenarios) {
    const primero = resultados.find((r) => r.escenario === escenario && !r.aprobado);
    console.log(primero
      ? `Escenario ${escenario}: falla a partir de ${primero.operarios} operarios`
      : `Escenario ${escenario}: aprueba todos los escalones`);
  }
}

module.exports = {
  percentil,
  generarSeccion,
  generarPlan,
  generarPrecarga,
  crearRepartidor,
  resumirEscalon,
  leerOpciones,
  nombreSeccionA,
  PREFIJO,
  SECCION_B,
  CRITERIO,
};

if (require.main === module) {
  main().catch((e) => {
    console.error(`\nERROR: ${e.message}`);
    process.exit(1);
  });
}
