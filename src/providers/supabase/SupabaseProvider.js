// Ajusta la ruta si tu archivo del cliente está en otro lugar
import supabase from './supabaseClient';

/**
 * NOTAS / SUPUESTOS sobre el esquema recibido:
 *
 * 1. No existe una tabla "movimientos" en el esquema. Se usa la tabla
 *    `conteo` (ubicacion, item, cant) como el equivalente a "movimiento".
 *
 * 2. `conteo.ubicacion` es un varchar que codifica toda la fila de
 *    `maestroUbicacion` en un solo valor, con formato
 *    "seccion-area-subzona" (p.ej. "xx-yy-zz"). Esto coincide con lo
 *    que ya hace CsvProvider (un archivo por ubicación, mismo string).
 *
 * 3. Hacia afuera, esta clase usa los mismos nombres de campo que
 *    CsvProvider: `ubicacion`, `articulo`, `cantidad` — aunque en la
 *    tabla `conteo` las columnas reales se llamen `item` y `cant`.
 *    Así ambos providers son intercambiables sin tocar el resto de la app.
 *
 * 4. `conteo` tiene columna `updated_at timestamp default now()`.
 *    `obtenerUltimosMovimientos` ordena por ella para obtener el
 *    orden cronológico real de los movimientos.
 */

// ---------- Maestro publicado como fichero (Storage) ----------
// Ver scripts/publicarMaestro.js y la migración 20261214000000_bucket_maestro.sql

const BUCKET_MAESTRO = 'maestro';

const PUNTERO_MAESTRO = 'ultimo.json';

// ---------- Helpers de formato de ubicación ----------

function buildUbicacionId(seccion, area, subzona) {
  return `${seccion}-${area}-${subzona}`;
}

function parseUbicacionId(ubicacionId) {
  const [seccion, area, subzona] = ubicacionId.split('-');
  return { seccion, area, subzona };
}

const SupabaseProvider = {
  /* =======================================================
   * UBICACIONES
   * ======================================================= */

  async obtenerSecciones() {
    const { data, error } = await supabase
      .from('maestroSeccion')
      .select('seccion, stat')
      .order('seccion', { ascending: true });

    if (error) {
      console.error('Error obteniendo secciones:', error);
      throw error;
    }

    return data || [];
  },

  async obtenerAreas(seccion) {
    const { data, error } = await supabase
      .from('maestroArea')
      .select('area, stat')
      .eq('seccion', seccion)
      .order('area', { ascending: true });

    if (error) throw error;

    return data || [];
  },

  async obtenerUbicacionesArea(seccion, area) {
    const { data, error } = await supabase
      .from('maestroUbicacion')
      .select('subzona, stat')
      .eq('seccion', seccion)
      .eq('area', area)
      .order('subzona', { ascending: true });

    if (error) throw error;

    return (data || []).map((ubicacion) => ({
      subzona: ubicacion.subzona,
      stat: ubicacion.stat,
      ubicacion:
        `${seccion}-${area}-${ubicacion.subzona}`,
    }));
  },

  async finalizarUbicacion(ubicacion) {
    const [seccion, area, subzona] = ubicacion.split('-');

    if (!seccion || !area || !subzona) {
      throw new Error('Código de ubicación inválido');
    }

    const { data, error } = await supabase.rpc(
      'finalizar_ubicacion',
      {
        p_seccion: seccion,
        p_area: area,
        p_subzona: subzona,
      }
    );

    if (error) throw error;

    return {
      seccion: data?.seccion ?? seccion,
      area: data?.area ?? area,
      subzona: data?.subzona ?? subzona,
      stat: data?.stat ?? 'Fin',
    };
  },

  async obtenerEstadoUbicaciones() {
  const { data, error } = await supabase
    .from('maestroSeccion')
    .select(`
      seccion,
      stat,
      maestroArea (
        area,
        stat,
        maestroUbicacion (
          subzona,
          stat
        )
      )
    `);

  if (error) throw error;

  return data;
},

  async obtenerUbicacion(codigoUbicacion) {
    const { seccion, area, subzona } =
      parseUbicacionId(codigoUbicacion);

    if (!seccion || !area || !subzona) {
      return null;
    }

    const { data, error } = await supabase
      .from('maestroUbicacion')
      .select('seccion, area, subzona, stat')
      .eq('seccion', seccion)
      .eq('area', area)
      .eq('subzona', subzona)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  async obtenerArticulosUbicacion(ubicacion) {
    const { data, error } = await supabase
      .from('conteo')
      .select(
        `
        item,
        cant,
        ubicacion,
        maestroArticulo (
          dsca,
          tipo,
          unit
        )
      `
      )
      .eq('ubicacion', ubicacion);

    if (error) throw error;

    return (data || []).map((row) => ({
      ubicacion: row.ubicacion,
      articulo: row.item,
      cantidad: row.cant,
      dsca: row.maestroArticulo?.dsca ?? null,
      tipo: row.maestroArticulo?.tipo ?? null,
      unidad: row.maestroArticulo?.unit ?? null,
    }));
  },

  /* =======================================================
   * ARTÍCULOS
   * ======================================================= */

  async existeArticulo(codigoArticulo) {
    const { data, error } = await supabase
      .from('maestroArticulo')
      .select('item')
      .eq('item', codigoArticulo)
      .maybeSingle();

    if (error) throw error;
    return data !== null;
  },

  async obtenerArticulo(codigoArticulo) {
    const { data, error } = await supabase
      .from('maestroArticulo')
      .select('item, dsca, tipo')
      .eq('item', codigoArticulo)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /* =======================================================
   * MAESTRO COMPLETO (copia local offline)
   * ======================================================= */

  /**
   * Versión publicada del maestro: el puntero `ultimo.json` del
   * bucket público `maestro` → `{ fichero, generado_at, total }`, o
   * `null` si aún no se ha publicado ninguno. Es un fichero de
   * unos bytes: sirve para saber si hace falta descargar.
   *
   * Lo genera `scripts/publicarMaestro.js` al importar el maestro.
   */
  async obtenerVersionMaestro() {

    const { data } = supabase.storage
      .from(BUCKET_MAESTRO)
      .getPublicUrl(PUNTERO_MAESTRO);

    /* `?v=` evita que una caché intermedia devuelva un puntero
       viejo: es pequeño, no importa saltarse la CDN. */
    const respuesta = await fetch(`${data.publicUrl}?v=${Date.now()}`);

    if (respuesta.status === 404 || respuesta.status === 400) {
      return null;
    }

    if (!respuesta.ok) {
      throw new Error(`No se pudo leer la versión del maestro (HTTP ${respuesta.status})`);
    }

    const puntero = await respuesta.json();

    return puntero?.fichero ? puntero : null;
  },

  /**
   * Descarga TODO el maestro de artículos (~279.000).
   *
   * Desde un FICHERO publicado en Storage (bucket `maestro`), no
   * desde la base de datos: antes la RPC
   * `descargar_maestro_articulos()` montaba los ~15 MB dentro de
   * Postgres en cada descarga (4-5 s y mucha memoria del
   * servidor). Ahora el JSON se genera una vez al importar y los
   * móviles se lo bajan como un fichero estático (CDN).
   *
   * La RPC antigua ya no existe
   * (20261215000000_borrar_rpc_descargar_maestro.sql): si no hay
   * fichero publicado, se avisa con un mensaje claro.
   *
   * Devuelve `{ codigos, sic, genericos, descripcionesLista,
   * descripciones, unidades,
   * unidadDefecto, generadoAt }`.
   */
  async obtenerMaestroArticulos() {

    const puntero = await SupabaseProvider.obtenerVersionMaestro();

    if (!puntero) {
      throw new Error(
        'No hay maestro publicado en el servidor. Avisa a la oficina (npm run publicar:maestro).'
      );
    }

    const { data: url } = supabase.storage
      .from(BUCKET_MAESTRO)
      .getPublicUrl(puntero.fichero);

    const respuesta = await fetch(url.publicUrl);

    if (!respuesta.ok) {
      throw new Error(`No se pudo descargar el maestro (HTTP ${respuesta.status})`);
    }

    const data = await respuesta.json();

    return {
      codigos: data?.codigos ?? [],
      sic: data?.sic ?? [],
      genericos: data?.genericos ?? [],
      /* Ficheros nuevos: array alineado con `codigos`. Los
         antiguos traían un objeto { código: descripción }. */
      descripcionesLista: Array.isArray(data?.descripciones_lista)
        ? data.descripciones_lista
        : null,
      descripciones: data?.descripciones ?? {},
      /* Solo las excepciones; el resto usa `unidadDefecto`. */
      unidades: data?.unidades ?? {},
      unidadDefecto: data?.unidad_defecto ?? null,
      generadoAt: data?.generado_at ?? puntero?.generado_at ?? null,
    };
  },

  /* =======================================================
   * MOVIMIENTOS (tabla `conteo`)
   * ======================================================= */

  async guardarMovimiento({ ubicacion, articulo, cantidad, matricula }) {

    const { data, error } = await supabase.rpc(
      'guardar_movimiento',
      {
        p_ubicacion: ubicacion,
        p_articulo: articulo,
        p_cantidad: cantidad,
        p_matricula: matricula ?? null,
      }
    );

    if (error) throw error;

    return {
      ubicacion: data?.ubicacion ?? ubicacion,
      articulo: data?.articulo ?? articulo,
      cantidad: data?.cantidad ?? cantidad,
      matricula: data?.matricula ?? matricula ?? null,
    };
  },

  /**
   * Editar una cantidad es lo mismo que guardarla: un upsert por
   * (ubicacion, item). Antes era un `UPDATE ... .single()`, que
   * fallaba si la fila no existía todavía en el servidor (p. ej.
   * guardar + editar sin conexión, que la cola fusiona) y
   * bloqueaba la ubicación en la sincronización. Con la RPC
   * funciona exista o no la fila, deja la matrícula de quien
   * corrige y actualiza `updated_at`.
   */
  async actualizarMovimiento({ ubicacion, articulo, cantidad, matricula }) {
    return await SupabaseProvider.guardarMovimiento({
      ubicacion,
      articulo,
      cantidad,
      matricula,
    });
  },

  /**
   * Fila de `conteo` de un artículo en una ubicación, o `null`.
   * Sirve para detectar un artículo ya contado aunque no esté
   * en el CSV local.
   */
  async obtenerMovimiento(ubicacion, articulo) {
    const { data, error } = await supabase
      .from('conteo')
      .select('ubicacion, item, cant')
      .eq('ubicacion', ubicacion)
      .eq('item', articulo)
      .maybeSingle();

    if (error) throw error;

    if (!data) return null;

    return {
      ubicacion: data.ubicacion,
      articulo: data.item,
      cantidad: data.cant,
    };
  },

  /* =======================================================
   * OPERARIOS
   * ======================================================= */

  /**
   * Lista de operarios (`matricula`, `nombre`, `activo`) para la
   * copia local del login. Ver
   * `supabase/migrations/20261117000100_rpc_descargar_operarios.sql`.
   */
  async obtenerOperarios() {
    const { data, error } = await supabase.rpc('descargar_operarios');

    if (error) throw error;

    return Array.isArray(data) ? data : [];
  },

  async eliminarMovimiento(ubicacion, articulo) {
    const { error } = await supabase
      .from('conteo')
      .delete()
      .eq('ubicacion', ubicacion)
      .eq('item', articulo);

    if (error) throw error;
    return true;
  },

  async obtenerMatriculasUbicacion(ubicacion) {
    const { data, error } = await supabase
      .from('conteo')
      .select('matricula')
      .eq('ubicacion', ubicacion);

    if (error) throw error;

    const matriculas = (data || [])
      .map((row) => (row.matricula == null ? '' : String(row.matricula).trim()))
      .filter(Boolean);

    return [...new Set(matriculas)];
  },

  async obtenerUltimosMovimientos(limite = 20) {
    const { data, error } = await supabase
      .from('conteo')
      .select(
        `
        ubicacion,
        item,
        cant,
        matricula,
        updated_at,
        maestroArticulo (
          dsca,
          tipo,
          unit
        )
      `
      )
      .order('updated_at', { ascending: false })
      .limit(limite);

    if (error) throw error;

    return (data || []).map((row) => ({
      ubicacion: row.ubicacion,
      articulo: row.item,
      cantidad: row.cant,
      matricula: row.matricula ?? null,
      updated_at: row.updated_at ?? null,
      dsca: row.maestroArticulo?.dsca ?? null,
      tipo: row.maestroArticulo?.tipo ?? null,
      unidad: row.maestroArticulo?.unit ?? null,
    }));
  },

  /* =======================================================
   * IMPORTACIÓN DE EMERGENCIA — COMENTADO
   * =======================================================
   *
   * Lee todo el conteo de una ubicación desde la nube para
   * sobrescribir el CSV local. Solo se usa en situaciones
   * específicas: el administrador debe habilitarla primero.
   * TODO: Reactivar cuando sea necesario.
   */

/*
  async obtenerConteoUbicacion(ubicacion) {
    const { data, error } = await supabase
      .from('conteo')
      .select(
        `
        ubicacion,
        item,
        cant,
        matricula,
        updated_at
      `
      )
      .eq('ubicacion', ubicacion);

    if (error) throw error;

    return (data || []).map((row) => ({
      ubicacion: row.ubicacion,
      articulo: row.item,
      cantidad: row.cant,
      matricula: row.matricula ?? null,
      updated_at: row.updated_at ?? null,
    }));
  },
*/

  /* =======================================================
   * SINCRONIZACIÓN
   * ======================================================= */

  async estaDisponible() {
    // Consulta ligera para comprobar conectividad con Supabase
    const { error } = await supabase
      .from('maestroSeccion')
      .select('seccion', { count: 'exact', head: true });

    return !error;
  },

  async sincronizar() {
    // Supabase trabaja en tiempo real (no hay cola local que sincronizar
    // en este provider). Se deja como no-op para cumplir la interfaz.
    // Si en el futuro añades una cola offline (p.ej. AsyncStorage),
    // implementa aquí el envío de los movimientos pendientes.
    return true;
  },
};

export default SupabaseProvider;