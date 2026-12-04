import supabase from '../providers/supabase/supabaseClient';
import conectividadService from './conectividadService';
import { esErrorDeRed } from '../helpers/redHelper';

/* =======================================================
 * PLANOS (solo lectura, con conexión)
 * =======================================================
 *
 * Bucket `planos` de Supabase Storage, el mismo que gestiona el
 * panel web (web-admin/src/services/planosApi.js). Una carpeta
 * por nivel, igual que el código de ubicación:
 *
 *   CARP/                   planos de la sección
 *   CARP/A01/               planos del área
 *   CARP/A01/Z05/           imágenes de la ubicación CARP-A01-Z05
 *
 * La app navega por carpetas: lista las subcarpetas y los
 * ficheros de una carpeta, y pide una URL firmada para verlos.
 * Subir y borrar se hace desde el panel (o con un script).
 *
 * No hay copia local: los planos se consultan con conexión.
 * ======================================================= */

export const BUCKET = 'planos';

export const SIN_CONEXION = 'Necesitas conexión para ver los planos';

/* sección / área / ubicación */
export const MAX_NIVELES = 3;

const SEGUNDOS_URL = 60 * 60;

/* Cada segmento es un nombre de carpeta: sin barras ni nada que
   permita salirse de ella. */
const SEGMENTO_VALIDO = /^[A-Za-z0-9._-]+$/;

const TIPOS_MIME = {
  'application/pdf': 'pdf',
  'image/png': 'imagen',
  'image/jpeg': 'imagen',
  'image/webp': 'imagen',
};

const EXTENSIONES = {
  pdf: 'pdf',
  png: 'imagen',
  jpg: 'imagen',
  jpeg: 'imagen',
  webp: 'imagen',
};

/**
 * Ruta de carpeta a partir de sus segmentos (`['CARP','A01']` →
 * `CARP/A01`). Sin segmentos es la raíz del bucket.
 */
export function carpetaDe(segmentos = []) {
  if (segmentos.length > MAX_NIVELES) {
    throw new Error('Demasiados niveles de carpeta');
  }
  segmentos.forEach((segmento) => {
    if (!segmento || !SEGMENTO_VALIDO.test(segmento) || /^\.+$/.test(segmento)) {
      throw new Error(`Carpeta no válida: ${segmento}`);
    }
  });
  return segmentos.join('/');
}

/** Segmentos de un código `SECCION-AREA-SUBZONA` (los que haya). */
export function segmentosDeUbicacion(ubicacion) {
  return String(ubicacion ?? '')
    .split('-')
    .filter(Boolean)
    .slice(0, MAX_NIVELES);
}

export function tipoDePlano(nombre, mimetype) {
  if (mimetype && TIPOS_MIME[mimetype]) {
    return TIPOS_MIME[mimetype];
  }
  const extension = String(nombre ?? '').split('.').pop()?.toLowerCase();
  return EXTENSIONES[extension] ?? 'otro';
}

/* Antes de cada petición: sin conexión no se intenta (no hay
   copia local que enseñar). Un fallo de red marca la app como
   sin conexión, igual que el resto de servicios. */

const conConexion = async (peticion) => {
  if (!(await conectividadService.estaOnline())) {
    throw new Error(SIN_CONEXION);
  }

  try {
    const resultado = await peticion();
    conectividadService.marcarConexion();
    return resultado;
  } catch (e) {
    if (esErrorDeRed(e)) {
      conectividadService.marcarSinConexion(e);
      throw new Error(SIN_CONEXION);
    }
    throw e;
  }
};

/**
 * Contenido de una carpeta: sus subcarpetas (solo si aún se
 * puede bajar un nivel) y sus ficheros, ordenados por nombre.
 * Una carpeta que no existe se ve vacía (Storage no distingue).
 */
export async function listarCarpeta(segmentos = []) {
  const carpeta = carpetaDe(segmentos);

  return conConexion(async () => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .list(carpeta, { limit: 500, sortBy: { column: 'name', order: 'asc' } });

    if (error) throw error;

    const items = (data || []).filter((item) => !item.name.startsWith('.'));

    return {
      carpetas:
        segmentos.length < MAX_NIVELES
          ? items
              .filter((item) => item.id === null)
              .map((item) => ({
                nombre: item.name,
                segmentos: [...segmentos, item.name],
              }))
          : [],
      planos: items
        .filter((item) => item.id !== null)
        .map((item) => ({
          nombre: item.name,
          ruta: carpeta ? `${carpeta}/${item.name}` : item.name,
          tipo: tipoDePlano(item.name, item.metadata?.mimetype),
          bytes: item.metadata?.size ?? null,
        })),
    };
  });
}

/** URL temporal (1 h) para ver un plano. */
export async function urlPlano(ruta) {
  return conConexion(async () => {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(ruta, SEGUNDOS_URL);

    if (error) throw error;

    return data.signedUrl;
  });
}

export default {
  BUCKET,
  SIN_CONEXION,
  MAX_NIVELES,
  carpetaDe,
  segmentosDeUbicacion,
  tipoDePlano,
  listarCarpeta,
  urlPlano,
};
