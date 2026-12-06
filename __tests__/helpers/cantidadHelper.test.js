import {
  admiteDecimales,
  formatearCantidad,
  leerCantidad,
  parsearCantidad,
  sumarCantidades,
  validarCantidad,
} from '../../src/helpers/cantidadHelper';

describe('cantidadHelper', () => {

  describe('parsearCantidad', () => {

    test('acepta coma y punto', () => {
      expect(parsearCantidad('2,5')).toBe(2.5);
      expect(parsearCantidad('2.5')).toBe(2.5);
      expect(parsearCantidad(' 12 ')).toBe(12);
    });

    test('rechaza lo que no es una cantidad', () => {
      ['', '  ', 'abc', '1e3', '-2', '2,5,1', ',5', '5,', '1 000'].forEach((texto) => {
        expect(parsearCantidad(texto)).toBeNull();
      });
      expect(parsearCantidad(null)).toBeNull();
    });

  });

  describe('admiteDecimales', () => {

    test('solo si hay unidad y no es U', () => {
      expect(admiteDecimales('K')).toBe(true);
      expect(admiteDecimales('m2')).toBe(true);
      expect(admiteDecimales('U')).toBe(false);
      expect(admiteDecimales('u')).toBe(false);
      expect(admiteDecimales('')).toBe(false);
      expect(admiteDecimales(null)).toBe(false);
    });

  });

  describe('validarCantidad', () => {

    test('en un artículo por unidades exige entero', () => {
      expect(validarCantidad(12, 'U').ok).toBe(true);
      expect(validarCantidad(2.5, 'U')).toEqual({
        ok: false,
        mensaje: 'Este artículo va por unidades: escribe un número entero',
      });
    });

    test('sin unidad conocida también exige entero', () => {
      expect(validarCantidad(2.5, '').ok).toBe(false);
    });

    test('en un artículo por peso o medida admite hasta 2 decimales', () => {
      expect(validarCantidad(2.5, 'K').ok).toBe(true);
      expect(validarCantidad(2.55, 'M2').ok).toBe(true);
      expect(validarCantidad(2.555, 'K')).toEqual({
        ok: false,
        mensaje: 'Como mucho 2 decimales (por ejemplo 2,55)',
      });
    });

    test('mayor que cero y dentro del máximo', () => {
      expect(validarCantidad(0, 'K').ok).toBe(false);
      expect(validarCantidad(9999999999.99, 'K').ok).toBe(true);
      expect(validarCantidad(10000000000, 'U').ok).toBe(false);
      expect(validarCantidad(40000, 'U').ok).toBe(true);
      expect(validarCantidad(null, 'U').ok).toBe(false);
    });

  });

  test('leerCantidad junta parseo y validación', () => {
    expect(leerCantidad('2,5', 'K')).toEqual({ ok: true, valor: 2.5 });
    expect(leerCantidad('2,5', 'U').ok).toBe(false);
    expect(leerCantidad('abc', 'K').ok).toBe(false);
  });

  test('sumar redondea a 2 decimales', () => {
    expect(sumarCantidades(0.1, 0.2)).toBe(0.3);
    expect(sumarCantidades(8, 4)).toBe(12);
    expect(sumarCantidades(1.25, 1.1)).toBe(2.35);
  });

  test('formatear con coma decimal', () => {
    expect(formatearCantidad(2.5)).toBe('2,5');
    expect(formatearCantidad(12)).toBe('12');
    expect(formatearCantidad(0.30000000000000004)).toBe('0,3');
    expect(formatearCantidad('3.75')).toBe('3,75');
    expect(formatearCantidad(null)).toBe('');
  });

});
