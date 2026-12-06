/* =======================================================
 * CANTIDADES
 * =======================================================
 *
 * Una sola regla para toda la app (contar en Home, corregir en
 * Lista y en Estado):
 *
 *   - Se teclea con coma o con punto: `2,5` y `2.5` valen.
 *   - Como mucho 2 decimales (lo que guarda la BD,
 *     `conteo.cant numeric(12,2)`).
 *   - Decimales SOLO en artículos que no van por unidades: con
 *     unidad `U`, o si no se conoce la unidad (copia del maestro
 *     sin actualizar), la cantidad tiene que ser entera. Así un
 *     `2,5` tecleado por error en un artículo por unidades no
 *     pasa.
 *   - Mayor que cero y como mucho 9.999.999.999,99.
 *
 * Para mostrar, coma decimal: `2,5`.
 * ======================================================= */

export const MAX_DECIMALES = 2;

export const MAXIMO = 9999999999.99;

const FORMATO = /^\d+([.,]\d+)?$/;

/** Número a partir de lo tecleado, o `null` si no es un número válido. */
export function parsearCantidad(texto) {
  const limpio = String(texto ?? '').trim();

  if (!FORMATO.test(limpio)) return null;

  const valor = Number(limpio.replace(',', '.'));

  return Number.isFinite(valor) ? valor : null;
}

/** ¿Se pueden contar decimales en un artículo con esta unidad? */
export function admiteDecimales(unidad) {
  const u = String(unidad ?? '').trim().toUpperCase();
  return u !== '' && u !== 'U';
}

const decimalesDe = (valor) => {
  const [, decimales = ''] = String(valor).split('.');
  return decimales.length;
};

/** `{ ok: true }` o `{ ok: false, mensaje }`. */
export function validarCantidad(valor, unidad) {
  if (valor == null || !Number.isFinite(valor)) {
    return { ok: false, mensaje: 'Escribe una cantidad válida, por ejemplo 12 o 2,5' };
  }

  if (valor <= 0) {
    return { ok: false, mensaje: 'La cantidad tiene que ser mayor que cero' };
  }

  if (!admiteDecimales(unidad) && !Number.isInteger(valor)) {
    return {
      ok: false,
      mensaje: 'Este artículo va por unidades: escribe un número entero',
    };
  }

  if (decimalesDe(valor) > MAX_DECIMALES) {
    return { ok: false, mensaje: 'Como mucho 2 decimales (por ejemplo 2,55)' };
  }

  if (valor > MAXIMO) {
    return { ok: false, mensaje: 'La cantidad es demasiado grande' };
  }

  return { ok: true };
}

/** Lo tecleado → `{ ok, valor }` o `{ ok: false, mensaje }`. */
export function leerCantidad(texto, unidad) {
  const valor = parsearCantidad(texto);
  const resultado = validarCantidad(valor, unidad);
  return resultado.ok ? { ok: true, valor } : resultado;
}

/** Suma sin arrastrar errores de coma flotante (0,1 + 0,2 = 0,3). */
export function sumarCantidades(a, b) {
  return Math.round((Number(a) + Number(b)) * 100) / 100;
}

/** `2.5` → `2,5`; los enteros, tal cual. */
export function formatearCantidad(valor) {
  if (valor == null || valor === '') return '';
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return String(valor);
  return String(Math.round(numero * 100) / 100).replace('.', ',');
}

export default {
  MAX_DECIMALES,
  MAXIMO,
  parsearCantidad,
  admiteDecimales,
  validarCantidad,
  leerCantidad,
  sumarCantidades,
  formatearCantidad,
};
