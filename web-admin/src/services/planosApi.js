import { getSupabase } from '../lib/supabase';

/* =======================================================
 * PLANOS (Supabase Storage, bucket privado `planos`)
 * =======================================================
 *
 * Una carpeta por nivel, igual que el código de ubicación:
 *
 *   CARP/                planos de la sección
 *   CARP/A01/            planos del área
 *   CARP/A01/Z05/        imágenes de la ubicación CARP-A01-Z05
 *
 * El panel navega por carpetas y sube a la carpeta en la que se
 * está. Ver supabase/migrations/20261118000200_planos_storage.sql
 * (solo administradores escriben) y 20261121000000_planos_lectura_movil.sql
 * (la app móvil solo lee).
 * ======================================================= */

export const BUCKET = 'planos';

export const MAX_BYTES = 50 * 1024 * 1024;

/* sección / área / ubicación */
export const MAX_NIVELES = 3;

export const NIVELES = ['Sección', 'Área', 'Ubicación'];

/* Lo que el navegador muestra sin plugins */
export const TIPOS_PERMITIDOS = {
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

/* Las URLs firmadas caducan: si alguien copia el enlace, deja
   de funcionar. Una hora da para consultar con calma. */
const SEGUNDOS_URL = 60 * 60;

/* Cada segmento es un nombre de carpeta: sin barras ni nada que
   permita salirse de ella. */
const SEGMENTO_VALIDO = /^[A-Za-z0-9._-]+$/;

/** `['CARP','A01']` → `CARP/A01`; sin segmentos, la raíz. */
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

export function describirCarpeta(segmentos = []) {
  return segmentos.length === 0
    ? 'Todas las secciones'
    : `${NIVELES[segmentos.length - 1]} ${segmentos.join('-')}`;
}

export function tipoDePlano(nombre, mimetype) {
  if (mimetype && TIPOS_PERMITIDOS[mimetype]) {
    return TIPOS_PERMITIDOS[mimetype];
  }
  const extension = String(nombre).split('.').pop()?.toLowerCase();
  return EXTENSIONES[extension] ?? 'otro';
}

/**
 * Nombre seguro para Storage, que rechaza tildes y algunos
 * símbolos en las claves: sin tildes (criterio del proyecto),
 * espacios conservados y el resto de caracteres raros → `_`.
 */
export function limpiarNombre(nombre) {
  const limpio = String(nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ._()-]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  return limpio.replace(/^\.+/, '') || 'plano';
}

/**
 * Contenido de una carpeta: subcarpetas (si aún se puede bajar)
 * y ficheros, por nombre. Una carpeta que no existe se ve vacía.
 */
export async function listarCarpeta(segmentos = []) {
  const carpeta = carpetaDe(segmentos);
  const client = getSupabase();

  const { data, error } = await client.storage
    .from(BUCKET)
    .list(carpeta, { limit: 500, sortBy: { column: 'name', order: 'asc' } });

  if (error) {
    throw error;
  }

  const items = (data || []).filter((item) => !item.name.startsWith('.'));

  return {
    carpetas:
      segmentos.length < MAX_NIVELES
        ? items
            .filter((item) => item.id === null)
            .map((item) => ({ nombre: item.name, segmentos: [...segmentos, item.name] }))
        : [],
    planos: items
      .filter((item) => item.id !== null)
      .map((item) => ({
        nombre: item.name,
        ruta: carpeta ? `${carpeta}/${item.name}` : item.name,
        tipo: tipoDePlano(item.name, item.metadata?.mimetype),
        bytes: item.metadata?.size ?? null,
        actualizado: item.updated_at ?? null,
      })),
  };
}

/** URL temporal para ver (o descargar) un plano. */
export async function urlPlano(ruta, { descargar = false } = {}) {
  const client = getSupabase();
  const nombre = ruta.split('/').pop();

  const { data, error } = await client.storage
    .from(BUCKET)
    .createSignedUrl(
      ruta,
      SEGUNDOS_URL,
      descargar ? { download: nombre } : undefined,
    );

  if (error) {
    throw error;
  }

  return data.signedUrl;
}

const esDuplicado = (error) =>
  String(error?.statusCode) === '409' ||
  /exists|duplicate/i.test(error?.message ?? '');

/**
 * Sube un plano a la carpeta indicada (sección, área o
 * ubicación; nunca a la raíz). Si ya existe uno con el mismo
 * nombre y no se pide `sobrescribir`, lanza un error con
 * `duplicado = true` para que la pantalla pregunte.
 */
export async function subirPlano({ segmentos, fichero, sobrescribir = false }) {
  if (!segmentos?.length) {
    throw new Error('Entra en una sección, área o ubicación para subir el plano');
  }

  if (!fichero) {
    throw new Error('Elige un fichero');
  }

  if (tipoDePlano(fichero.name, fichero.type) === 'otro') {
    throw new Error('Formato no admitido: solo PDF, PNG, JPG o WEBP');
  }

  if (fichero.size > MAX_BYTES) {
    throw new Error('El fichero supera los 50 MB');
  }

  const carpeta = carpetaDe(segmentos);
  const nombre = limpiarNombre(fichero.name);
  const ruta = `${carpeta}/${nombre}`;

  const client = getSupabase();

  const { error } = await client.storage.from(BUCKET).upload(ruta, fichero, {
    upsert: sobrescribir,
    contentType: fichero.type || undefined,
    /* Al sustituir un plano, que no se quede el anterior en
       caché más de un minuto. */
    cacheControl: '60',
  });

  if (error) {
    if (esDuplicado(error)) {
      const duplicado = new Error(`Ya existe un plano llamado «${nombre}»`);
      duplicado.duplicado = true;
      throw duplicado;
    }
    throw error;
  }

  return { ruta, nombre };
}

export async function borrarPlano(ruta) {
  const client = getSupabase();

  const { error } = await client.storage.from(BUCKET).remove([ruta]);

  if (error) {
    throw error;
  }

  return true;
}
