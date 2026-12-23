const {
  percentil,
  generarSeccion,
  generarPlan,
  generarPrecarga,
  crearRepartidor,
  resumirEscalon,
  leerOpciones,
  SECCION_B,
} = require('../../scripts/pruebaCarga');

describe('pruebaCarga', () => {

  test('percentil', () => {
    const v = [5, 1, 4, 2, 3, 6, 7, 8, 9, 10];
    expect(percentil(v, 50)).toBe(5);
    expect(percentil(v, 95)).toBe(10);
    expect(percentil([], 95)).toBeNull();
  });

  test('genera una sección STRESS con áreas y ubicaciones en Inicio', () => {
    const s = generarSeccion('STRESS001', 2, 3);
    expect(s.seccion).toEqual({ seccion: 'STRESS001', stat: 'Inicio' });
    expect(s.areas).toHaveLength(2);
    expect(s.ubicaciones).toHaveLength(6);
    expect(s.ubicaciones[0]).toEqual({
      seccion: 'STRESS001', area: 'A01', subzona: 'Z01', codigo: 'STRESS001-A01-Z01', stat: 'Inicio',
    });
    expect(s.ubicaciones.every((u) => u.codigo.startsWith('STRESS'))).toBe(true);
  });

  test('el plan crea una sección por operario en A y una compartida en B', () => {
    const plan = generarPlan({ maxOperarios: 3, escenarios: ['A', 'B'] });
    const nombres = plan.map((s) => s.seccion.seccion);
    expect(nombres).toEqual(['STRESS001', 'STRESS002', 'STRESS003', SECCION_B]);
    expect(nombres.every((n) => !n.includes('-'))).toBe(true);
  });

  test('el repartidor no repite ubicaciones y avisa al acabarse', () => {
    const r = crearRepartidor({ X: ['a', 'b'] });
    expect([r.tomar('X'), r.tomar('X')]).toEqual(['a', 'b']);
    expect(r.tomar('X')).toBeNull();
    expect(r.tomar('otra')).toBeNull();
  });

  test('criterio de aprobado', () => {
    const bien = resumirEscalon({ guardar_movimiento: [100, 200, 300] }, {}, 10);
    expect(bien.aprobado).toBe(true);
    expect(bien.porSegundo).toBe(0.3);

    const lento = resumirEscalon({ guardar_movimiento: Array(20).fill(1200) }, {}, 10);
    expect(lento.aprobado).toBe(false);

    const errores = resumirEscalon({ guardar_movimiento: [100] }, { 'guardar_movimiento: timeout': 1 }, 10);
    expect(errores.aprobado).toBe(false);

    const pico = resumirEscalon({ guardar_movimiento: Array(100).fill(100), finalizar_ubicacion: [6000] }, {}, 10);
    expect(pico.aprobado).toBe(false);
  });

  test('opciones por defecto y personalizadas', () => {
    expect(leerOpciones([])).toMatchObject({
      escalones: [10, 30, 60, 100], duracion: 120, modo: 'realista', escenarios: ['A', 'B'],
    });
    expect(leerOpciones(['--escalones', '5', '--duracion', '30', '--modo', 'tope', '--escenario', 'b']))
      .toMatchObject({ escalones: [5], duracion: 30, modo: 'tope', escenarios: ['B'] });
  });

  test('la precarga genera N filas únicas en la sección STRESSP', () => {
    const articulos = Array.from({ length: 100 }, (_, i) => `ART${i}`);
    const { seccion, filas } = generarPrecarga(1000, articulos);
    expect(filas).toHaveLength(1000);
    expect(seccion.seccion.seccion).toBe('STRESSP');
    const claves = new Set(filas.map((f) => `${f.ubicacion}|${f.item}`));
    expect(claves.size).toBe(1000);
    const ubicaciones = new Set(seccion.ubicaciones.map((u) => u.codigo));
    expect(filas.every((f) => ubicaciones.has(f.ubicacion))).toBe(true);
  });

});
