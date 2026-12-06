/* =======================================================
 * FORMATO DE LOS CSV DE UBICACIÓN
 * =======================================================
 *
 * Una fila por artículo contado:
 *
 *   ubicacion;articulo;cantidad;matricula
 *
 * Separador `;`: es el que espera Excel en español al abrir el
 * fichero exportado (con `,` lo mete todo en una columna).
 *
 * Compatibilidad: los CSV que ya había en los móviles se
 * escribieron con `,`. Se leen igual (cada línea con el
 * separador que traiga) y pasan a `;` la próxima vez que se
 * guarda algo en esa ubicación, porque el fichero se reescribe
 * entero. Ni los códigos de ubicación ni los de artículo llevan
 * `;` ni `,`, así que no hay ambigüedad.
 *
 * Los CSV antiguos de 3 columnas (sin matrícula) también se
 * leen: la matrícula queda vacía.
 *
 * Cantidad con COMA decimal (`2,5`): es lo que espera Excel en
 * español y no choca con el separador `;`. Se lee con coma o con
 * punto. Las líneas antiguas separadas por `,` nunca llevaban
 * decimales, así que no hay ambigüedad.
 * ======================================================= */

import { formatearCantidad } from './cantidadHelper';

export const SEPARADOR = ';';

const SEPARADOR_ANTIGUO = ',';

const separadorDe = (linea) =>
  linea.includes(SEPARADOR) ? SEPARADOR : SEPARADOR_ANTIGUO;

export const parsearCsv = (texto) => {
  if (!texto) return [];

  return texto
    .split('\n')
    .map((linea) => linea.replace(/\r$/, ''))
    .filter((linea) => linea.trim() !== '')
    .map((linea) => {
      const [ubicacion, articulo, cantidad, matricula] =
        linea.split(separadorDe(linea));

      return {
        ubicacion,
        articulo,
        cantidad: Number(String(cantidad ?? '').replace(',', '.')),
        matricula: matricula ?? '',
      };
    });
};

export const serializarCsv = (filas) =>
  filas
    .map((f) =>
      [
        f.ubicacion,
        f.articulo,
        formatearCantidad(f.cantidad),
        f.matricula ?? '',
      ].join(SEPARADOR)
    )
    .join('\n');

export default { SEPARADOR, parsearCsv, serializarCsv };
