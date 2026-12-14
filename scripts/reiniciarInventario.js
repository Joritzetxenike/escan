require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { crearCliente } = require('./lib/supabaseClient');

/* =======================================================
 * REINICIAR EL INVENTARIO EN SUPABASE
 * =======================================================
 *
 * Deja Supabase listo para un inventario nuevo:
 *
 *   1. Borra TODAS las filas de `conteo` (lo contado).
 *   2. Pone en `Inicio` todas las ubicaciones, áreas y secciones
 *      (maestroUbicacion, maestroArea, maestroSeccion).
 *
 * NO toca: el maestro de artículos, las ubicaciones en sí, los
 * operarios ni los planos.
 *
 * Uso:
 *   node scripts/reiniciarInventario.js              → solo enseña lo que haría
 *   node scripts/reiniciarInventario.js --ejecutar   → copia de seguridad,
 *                                                      pide escribir REINICIAR
 *                                                      y lo hace
 *   npm run reiniciar:inventario -- --ejecutar
 *
 * Copia de seguridad (antes de borrar nada) en backups/:
 *   conteo-<fecha>.csv     ubicacion;item;cant;matricula;updated_at
 *   estados-<fecha>.json   estado de cada sección, área y ubicación
 *
 * Usa SUPABASE_SERVICE_ROLE_KEY de .env.
 *
 * IMPORTANTE, en los móviles: lo que tengan guardado del
 * inventario anterior (CSV en Lista y cambios pendientes de
 * enviar) sigue ahí. Antes de reiniciar, que cada móvil
 * sincronice (sin «cambios pendientes») y después borre sus CSV
 * en Lista; si no, una operación pendiente del inventario
 * anterior volvería a subir al conectarse.
 * ======================================================= */

const TABLAS_ESTADO = ['maestroUbicacion', 'maestroArea', 'maestroSeccion'];

const FRASE = 'REINICIAR';

const LOTE = 1000;

async function leerTodo(client, tabla, columnas) {
  const filas = [];
  for (let desde = 0; ; desde += LOTE) {
    const { data, error } = await client
      .from(tabla)
      .select(columnas)
      .range(desde, desde + LOTE - 1);
    if (error) throw error;
    filas.push(...data);
    if (data.length < LOTE) break;
  }
  return filas;
}

async function contar(client, tabla, filtro) {
  let consulta = client.from(tabla).select('*', { count: 'exact', head: true });
  if (filtro) consulta = filtro(consulta);
  const { count, error } = await consulta;
  if (error) throw error;
  return count ?? 0;
}

const noEnInicio = (consulta) => consulta.or('stat.is.null,stat.neq.Inicio');

function sello() {
  const d = new Date();
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;
}

function preguntar(texto) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolver) => {
    rl.question(texto, (respuesta) => {
      rl.close();
      resolver(respuesta.trim());
    });
  });
}

async function main() {
  const ejecutar = process.argv.includes('--ejecutar');

  const client = crearCliente();

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Hace falta SUPABASE_SERVICE_ROLE_KEY en .env (con la clave pública no se puede borrar ni cambiar estados).');
    process.exit(1);
  }

  /* ---------- Situación actual ---------- */

  const filasConteo = await contar(client, 'conteo');
  const pendientes = {};
  for (const tabla of TABLAS_ESTADO) {
    pendientes[tabla] = await contar(client, tabla, noEnInicio);
  }

  console.log('\n=== Reiniciar inventario en Supabase ===');
  console.log(`conteo:            ${filasConteo} filas se borrarán`);
  console.log(`maestroUbicacion:  ${pendientes.maestroUbicacion} pasarán a Inicio`);
  console.log(`maestroArea:       ${pendientes.maestroArea} pasarán a Inicio`);
  console.log(`maestroSeccion:    ${pendientes.maestroSeccion} pasarán a Inicio`);
  console.log('No se tocan: artículos, ubicaciones, operarios ni planos.');

  if (!ejecutar) {
    console.log('\nNo se ha cambiado nada. Para hacerlo: --ejecutar');
    return;
  }

  if (filasConteo === 0 && Object.values(pendientes).every((n) => n === 0)) {
    console.log('\nYa está todo reiniciado: no hay nada que hacer.');
    return;
  }

  /* ---------- Copia de seguridad ---------- */

  const carpeta = path.resolve(__dirname, '..', 'backups');
  fs.mkdirSync(carpeta, { recursive: true });
  const marca = sello();

  const conteo = await leerTodo(client, 'conteo', 'ubicacion, item, cant, matricula, updated_at');
  const ficheroConteo = path.join(carpeta, `conteo-${marca}.csv`);
  fs.writeFileSync(
    ficheroConteo,
    ['ubicacion;item;cant;matricula;updated_at']
      .concat(conteo.map((f) =>
        [f.ubicacion, f.item, String(f.cant ?? '').replace('.', ','), f.matricula ?? '', f.updated_at ?? ''].join(';')
      ))
      .join('\n'),
    'utf8'
  );

  const estados = {
    maestroSeccion: await leerTodo(client, 'maestroSeccion', 'seccion, stat'),
    maestroArea: await leerTodo(client, 'maestroArea', 'seccion, area, stat'),
    maestroUbicacion: await leerTodo(client, 'maestroUbicacion', 'seccion, area, subzona, stat'),
  };
  const ficheroEstados = path.join(carpeta, `estados-${marca}.json`);
  fs.writeFileSync(ficheroEstados, JSON.stringify(estados, null, 2), 'utf8');

  if (conteo.length !== filasConteo) {
    console.error(`\nLa copia tiene ${conteo.length} filas de conteo y había ${filasConteo}. No se borra nada.`);
    process.exit(1);
  }

  console.log('\nCopia de seguridad hecha:');
  console.log(`  ${ficheroConteo}  (${conteo.length} filas)`);
  console.log(`  ${ficheroEstados}`);

  /* ---------- Confirmación ---------- */

  const respuesta = await preguntar(`\nEsto BORRA el conteo y no se puede deshacer desde la app. Escribe ${FRASE} para continuar: `);

  if (respuesta !== FRASE) {
    console.log('Cancelado: no se ha cambiado nada (la copia de seguridad se queda en backups/).');
    return;
  }

  /* ---------- 1. Borrar el conteo ---------- */

  const borrado = await client.from('conteo').delete().not('item', 'is', null);
  if (borrado.error) throw borrado.error;

  /* ---------- 2. Todo a Inicio ---------- */

  for (const tabla of TABLAS_ESTADO) {
    const { error } = await noEnInicio(client.from(tabla).update({ stat: 'Inicio' }));
    if (error) throw error;
  }

  /* ---------- Comprobación ---------- */

  const quedanConteo = await contar(client, 'conteo');
  const quedan = {};
  for (const tabla of TABLAS_ESTADO) {
    quedan[tabla] = await contar(client, tabla, noEnInicio);
  }

  console.log('\nResultado:');
  console.log(`  conteo: ${quedanConteo} filas`);
  TABLAS_ESTADO.forEach((tabla) => console.log(`  ${tabla}: ${quedan[tabla]} fuera de Inicio`));

  if (quedanConteo !== 0 || Object.values(quedan).some((n) => n !== 0)) {
    console.error('\nNo ha quedado todo reiniciado: revisa los números de arriba.');
    process.exit(1);
  }

  console.log('\nInventario reiniciado.');
  console.log('En los móviles: que sincronicen y borren sus CSV en Lista antes de empezar el nuevo inventario.');
}

main().catch((err) => {
  console.error('\nERROR:', err.message || err);
  process.exit(1);
});
