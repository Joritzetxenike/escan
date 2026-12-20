/**
 * Artículo especial para marcar una ubicación sin artículos.
 *
 * Se guarda con cantidad 0 sin pedir cantidad y así la ubicación
 * tiene CSV y sigue el flujo normal (Terminar → Exportar). Existe
 * en el maestro por la migración 20261220000000_articulo_vacia.sql.
 * Es exclusivo: no convive con otros artículos en la ubicación.
 */
export const ARTICULO_VACIA = 'VACIA';

export const esArticuloVacia = (codigo) =>
  String(codigo ?? '').trim().toUpperCase() === ARTICULO_VACIA;
