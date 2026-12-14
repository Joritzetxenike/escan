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

  test('mismo formato que esperaba la app de la RPC', () => {
    expect(Object.keys(maestro).sort()).toEqual([
      'codigos', 'descripciones', 'generado_at', 'genericos', 'sic', 'total', 'unidad_defecto', 'unidades',
    ]);
    expect(maestro.generado_at).toBe('2026-12-14T10:00:00.000Z');
    expect(maestro.total).toBe(5);
    expect(maestro.codigos).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
  });

  test('SIC y genéricos', () => {
    expect(maestro.sic).toEqual(['A2']);
    expect(maestro.genericos).toEqual(['A3']);
  });

  test('descripciones sin las vacías ni «-»', () => {
    expect(maestro.descripciones).toEqual({ A1: 'TUBO', A3: 'CABLE', A5: 'CHAPA' });
  });

  test('unidad más común aparte y solo las excepciones', () => {
    expect(maestro.unidad_defecto).toBe('U');
    expect(maestro.unidades).toEqual({ A3: 'M', A4: '' });
  });

});
