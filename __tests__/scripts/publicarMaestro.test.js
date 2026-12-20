const { construirMaestro } = require('../../scripts/publicarMaestro');

describe('publicarMaestro · construirMaestro', () => {

  const FILAS = [
    { item: 'A1', dsca: 'TUBO', tipo: 'MRP', unit: 'U' },
    { item: 'A2', dsca: '-', tipo: 'SIC', unit: 'U' },
    { item: 'A3', dsca: 'CABLE', tipo: 'GEN', unit: 'M' },
    { item: 'A4', dsca: '', tipo: 'MRP', unit: null },
    { item: 'A5', dsca: 'CHAPA', tipo: 'MRP', unit: 'U' },
  ];

  const maestro = construirMaestro(FILAS, '2026-12-14T10:00:00.000Z');

  test('formato 2: claves del fichero', () => {
    expect(Object.keys(maestro).sort()).toEqual([
      'codigos', 'descripciones_lista', 'formato', 'generado_at', 'genericos', 'sic', 'total', 'unidad_defecto', 'unidades',
    ]);
    expect(maestro.formato).toBe(2);
    expect(maestro.generado_at).toBe('2026-12-14T10:00:00.000Z');
    expect(maestro.total).toBe(5);
    expect(maestro.codigos).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
  });

  test('SIC y genéricos', () => {
    expect(maestro.sic).toEqual(['A2']);
    expect(maestro.genericos).toEqual(['A3']);
  });

  test('descripciones en un array alineado con codigos, sin las vacías ni «-»', () => {
    expect(maestro.descripciones_lista).toEqual(['TUBO', '', 'CABLE', '', 'CHAPA']);
  });

  test('con más de 196.607 artículos no hay ningún objeto gigante (límite de Hermes)', () => {
    const muchas = Array.from({ length: 200000 }, (_, i) => ({
      item: `C${i}`, dsca: `D${i}`, tipo: 'MRP', unit: 'U',
    }));
    const grande = construirMaestro(muchas, '2026-12-20T00:00:00.000Z');
    expect(grande.descripciones_lista).toHaveLength(200000);
    expect(grande.descripciones_lista[199999]).toBe('D199999');
    expect(grande.descripciones).toBeUndefined();
  });

  test('unidad más común aparte y solo las excepciones', () => {
    expect(maestro.unidad_defecto).toBe('U');
    expect(maestro.unidades).toEqual({ A3: 'M', A4: '' });
  });

});
