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
 * ======================================================= */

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
        cantidad: Number(cantidad),
        matricula: matricula ?? '',
      };
    });
};

export const serializarCsv = (filas) =>
  filas
    .map((f) =>
      [f.ubicacion, f.articulo, f.cantidad, f.matricula ?? ''].join(SEPARADOR)
    )
    .join('\n');

export default { SEPARADOR, parsearCsv, serializarCsv };
