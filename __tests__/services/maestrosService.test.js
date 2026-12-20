/* =======================================================
 * COPIA LOCAL DE LOS MAESTROS
 * ======================================================= */

const mockArchivos = {};

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///test/',
  getInfoAsync: jest.fn(async (path) => ({
    exists: Object.prototype.hasOwnProperty.call(
      mockArchivos,
      path
    ),
  })),
  readAsStringAsync: jest.fn(
    async (path) => mockArchivos[path] ?? ''
  ),
  writeAsStringAsync: jest.fn(async (path, contenido) => {
    mockArchivos[path] = contenido;
  }),
  /* El renombrado copia y borra el origen */
  moveAsync: jest.fn(async ({ from, to }) => {
    mockArchivos[to] = mockArchivos[from];
    delete mockArchivos[from];
  }),
  deleteAsync: jest.fn(async (path) => {
    delete mockArchivos[path];
  }),
}));

jest.mock('../../src/providers/DataProvider', () => ({
  obtenerEstadoUbicaciones: jest.fn(),
  obtenerMaestroArticulos: jest.fn(),
  obtenerVersionMaestro: jest.fn(),
}));

jest.mock('../../src/services/conectividadService', () => ({
  estaOnline: jest.fn(),
  marcarConexion: jest.fn(),
  marcarSinConexion: jest.fn(),
  suscribir: jest.fn(() => () => {}),
}));

/* ---------- Rutas ---------- */

const ARTICULOS =
  'file:///test/maestro-articulos.json';

const UBICACIONES =
  'file:///test/maestro-ubicaciones.json';

const META = 'file:///test/maestros-meta.json';

/* ---------- Datos de prueba ---------- */

const ARBOL = [
  {
    seccion: 'LIN2',
    maestroArea: [
      {
        area: 'A01',
        maestroUbicacion: [
          { subzona: 'Z01' },
          { subzona: 'Z02' },
        ],
      },
    ],
  },
];

const MAESTRO = {
  codigos: [
    '123456',
    '123999',
    '789012',
    '555555',
    '-BXC05.4010',
    '-BXC05.4010 -SUB',
  ],
  sic: ['789012'],
  genericos: ['555555'],
  descripciones: {
    '123456': 'Tornillo hexagonal',
    '123999': 'Arandela',
  },
  unidades: {
    '123456': 'UD',
    '123999': 'KG',
  },
};

const escribirArticulos = (actualizadoAt) => {
  mockArchivos[ARTICULOS] = JSON.stringify({
    version: 1,
    actualizado_at: actualizadoAt,
    total: MAESTRO.codigos.length,
    codigos: MAESTRO.codigos,
    sic: MAESTRO.sic,
    genericos: MAESTRO.genericos,
    descripciones: MAESTRO.descripciones,
    unidades: MAESTRO.unidades,
  });
};

const escribirUbicaciones = () => {
  mockArchivos[UBICACIONES] = JSON.stringify({
    version: 1,
    actualizado_at: new Date().toISOString(),
    ubicaciones: ['LIN2-A01-Z01', 'LIN2-A01-Z02'],
  });
};

const haceHoras = (horas) =>
  new Date(Date.now() - horas * 3600 * 1000).toISOString();

/* ---------- Mocks ---------- */

let maestrosService;
let DataProvider;
let conectividadService;
let FileSystem;

describe('maestrosService', () => {

  beforeEach(() => {
    /* El servicio es un singleton con caché en memoria: hay
       que recargarlo en cada test. */
    jest.resetModules();
    jest.clearAllMocks();

    Object.keys(mockArchivos).forEach(
      (key) => delete mockArchivos[key]
    );

    DataProvider =
      require('../../src/providers/DataProvider');

    conectividadService =
      require('../../src/services/conectividadService');

    FileSystem = require('expo-file-system/legacy');

    maestrosService =
      require('../../src/services/maestrosService').default;

    conectividadService.estaOnline.mockResolvedValue(true);

    DataProvider.obtenerEstadoUbicaciones
      .mockResolvedValue(ARBOL);

    DataProvider.obtenerMaestroArticulos
      .mockResolvedValue(MAESTRO);
  });


  // =====================================================
  // CONSULTA
  // =====================================================

  describe('sin copia en disco', () => {

    test('no dice nada si no se ha cargado', () => {
      expect(
        maestrosService.existeArticulo('123456')
      ).toBeNull();

      expect(
        maestrosService.existeUbicacion('LIN2-A01-Z01')
      ).toBeNull();
    });

  });

  describe('tras cargar la copia', () => {

    beforeEach(async () => {
      escribirArticulos(new Date().toISOString());
      escribirUbicaciones();

      await maestrosService.asegurarListo();
    });

    test('reconoce los artículos de la copia', () => {
      expect(
        maestrosService.existeArticulo('123456')
      ).toBe(true);

      expect(
        maestrosService.existeArticulo('000000')
      ).toBe(false);
    });

    test('distingue los SIC', () => {
      expect(maestrosService.esSIC('789012')).toBe(true);
      expect(maestrosService.esSIC('123456')).toBe(false);
      expect(maestrosService.esSIC('000000')).toBe(false);
    });

    test('distingue los genéricos', () => {
      expect(maestrosService.esGenerico('555555')).toBe(true);
      expect(maestrosService.esGenerico('123456')).toBe(false);
      expect(maestrosService.esGenerico('000000')).toBe(false);
    });

    test('devuelve descripción y unidad por código', () => {
      expect(
        maestrosService.obtenerDetalleArticulo('123456')
      ).toEqual({
        descripcion: 'Tornillo hexagonal',
        unidad: 'UD',
      });
    });

    test('deja descripción y unidad vacías si no existen', () => {
      expect(
        maestrosService.obtenerDetalleArticulo('000000')
      ).toEqual({
        descripcion: '',
        unidad: '',
      });
    });

    test('sugiere los códigos que empiezan por lo tecleado', () => {
      expect(
        maestrosService.sugerirArticulos('123')
      ).toEqual(['123456', '123999']);
    });

    test('ignora mayúsculas/minúsculas al buscar', () => {
      expect(
        maestrosService.sugerirArticulos('-bxc05')
      ).toEqual(['-BXC05.4010', '-BXC05.4010 -SUB']);
    });

    test('devuelve los códigos reales, no lo tecleado', () => {
      const resultado =
        maestrosService.sugerirArticulos('-bxc');

      expect(resultado).toContain('-BXC05.4010');
    });

    test('no sugiere con menos de 2 caracteres', () => {
      expect(maestrosService.sugerirArticulos('1')).toEqual([]);
      expect(maestrosService.sugerirArticulos('')).toEqual([]);
      expect(
        maestrosService.sugerirArticulos(undefined)
      ).toEqual([]);
    });

    test('respeta el límite de sugerencias', () => {
      expect(
        maestrosService.sugerirArticulos('12', 1)
      ).toHaveLength(1);
    });

    test('devuelve una lista ordenada', () => {
      const resultado =
        maestrosService.sugerirArticulos('123', 8);

      expect(resultado).toEqual([...resultado].sort());
    });

    test('no sugiere nada si no hay copia', () => {
      /* Se recarga el módulo sin cargar la copia. */
      jest.resetModules();

      const suelto =
        require('../../src/services/maestrosService').default;

      expect(
        suelto.sugerirArticulos('123')
      ).toEqual([]);
      expect(suelto.sugerirUbicaciones('LIN2')).toEqual([]);
    });

    test('sugiere ubicaciones que empiezan por lo tecleado, sin distinguir mayúsculas', () => {
      expect(maestrosService.sugerirUbicaciones('lin2-a01'))
        .toEqual(['LIN2-A01-Z01', 'LIN2-A01-Z02']);
      expect(maestrosService.sugerirUbicaciones('LIN2-A01-Z02'))
        .toEqual(['LIN2-A01-Z02']);
      expect(maestrosService.sugerirUbicaciones('CARP')).toEqual([]);
    });

    test('ubicaciones: mínimo 2 caracteres y límite', () => {
      expect(maestrosService.sugerirUbicaciones('L')).toEqual([]);
      expect(maestrosService.sugerirUbicaciones(undefined)).toEqual([]);
      expect(maestrosService.sugerirUbicaciones('LI', 1))
        .toEqual(['LIN2-A01-Z01']);
    });

    test('reconoce las ubicaciones de la copia', () => {
      expect(
        maestrosService.existeUbicacion('LIN2-A01-Z01')
      ).toBe(true);

      expect(
        maestrosService.existeUbicacion('99999-999-Z999')
      ).toBe(false);
    });

    test('marca la copia como disponible', () => {
      expect(
        maestrosService.obtenerEstado().hayCopia
      ).toBe(true);
    });

    test('un maestro antiguo sin detalle sigue siendo válido', async () => {

      mockArchivos[ARTICULOS] = JSON.stringify({
        version: 1,
        actualizado_at: new Date().toISOString(),
        total: 1,
        codigos: ['123456'],
        sic: [],
        genericos: [],
      });

      jest.resetModules();

      const suelto =
        require('../../src/services/maestrosService').default;

      await suelto.asegurarListo();

      expect(suelto.existeArticulo('123456')).toBe(true);

      expect(
        suelto.obtenerDetalleArticulo('123456')
      ).toEqual({
        descripcion: '',
        unidad: '',
      });
    });

    test('lee una copia en disco con descripciones_lista', async () => {

      mockArchivos[ARTICULOS] = JSON.stringify({
        version: 1,
        actualizado_at: new Date().toISOString(),
        total: 2,
        codigos: ['VACIA', '123456'],
        sic: [],
        genericos: [],
        descripciones_lista: ['UBICACION VACIA', 'Tornillo'],
        unidad_defecto: 'U',
      });

      jest.resetModules();

      const suelto =
        require('../../src/services/maestrosService').default;

      await suelto.asegurarListo();

      expect(suelto.obtenerDetalleArticulo('VACIA').descripcion)
        .toBe('UBICACION VACIA');
      expect(suelto.obtenerDetalleArticulo('123456').descripcion)
        .toBe('Tornillo');
    });

    test('no vuelve a pedir la copia a Supabase', async () => {
      await maestrosService.asegurarListo();

      expect(
        DataProvider.obtenerMaestroArticulos
      ).not.toHaveBeenCalled();
    });

  });


  // =====================================================
  // DESCARGA
  // =====================================================

  describe('descargar', () => {

    test('guarda ambos ficheros y aparta la copia', async () => {

      const ok = await maestrosService.descargar();

      expect(ok).toBe(true);

      const articulos = JSON.parse(mockArchivos[ARTICULOS]);
      const ubicaciones = JSON.parse(
        mockArchivos[UBICACIONES]
      );

      expect(articulos.codigos).toEqual(MAESTRO.codigos);
      expect(articulos.sic).toEqual(MAESTRO.sic);
      expect(articulos.genericos).toEqual(MAESTRO.genericos);
      /* En disco, array alineado con codigos (no un objeto:
         límite de Hermes). */
      expect(articulos.descripciones).toBeUndefined();
      expect(articulos.descripciones_lista).toEqual([
        'Tornillo hexagonal', 'Arandela', '', '', '', '',
      ]);
      expect(articulos.unidades).toEqual(MAESTRO.unidades);
      expect(articulos.total).toBe(MAESTRO.codigos.length);

      /* El árbol se aplana a códigos seccion-area-subzona */
      expect(ubicaciones.ubicaciones).toEqual([
        'LIN2-A01-Z01',
        'LIN2-A01-Z02',
      ]);

      expect(
        maestrosService.existeArticulo('123456')
      ).toBe(true);

      expect(
        maestrosService.esSIC('789012')
      ).toBe(true);
    });

    test('guarda descripciones y unidades vacías si no vienen', async () => {

      DataProvider.obtenerMaestroArticulos
        .mockResolvedValue({
          codigos: MAESTRO.codigos,
          sic: MAESTRO.sic,
          genericos: MAESTRO.genericos,
        });

      await maestrosService.descargar();

      const articulos = JSON.parse(mockArchivos[ARTICULOS]);

      expect(articulos.descripciones_lista).toEqual(
        MAESTRO.codigos.map(() => '')
      );
      expect(articulos.unidades).toEqual({});
    });

    test('formato 2: descripciones en lista alineada con codigos', async () => {

      DataProvider.obtenerMaestroArticulos
        .mockResolvedValue({
          codigos: ['VACIA', 'A1', 'A2'],
          sic: [],
          genericos: [],
          descripcionesLista: ['UBICACION VACIA', '', 'TUBO'],
          unidades: {},
          unidadDefecto: 'U',
        });

      await maestrosService.descargar();

      expect(maestrosService.obtenerDetalleArticulo('VACIA'))
        .toEqual({ descripcion: 'UBICACION VACIA', unidad: 'U' });
      expect(maestrosService.obtenerDetalleArticulo('A1').descripcion).toBe('');
      expect(maestrosService.obtenerDetalleArticulo('A2').descripcion).toBe('TUBO');

      const articulos = JSON.parse(mockArchivos[ARTICULOS]);
      expect(articulos.descripciones_lista)
        .toEqual(['UBICACION VACIA', '', 'TUBO']);
    });

    test('escribe de forma atómica (tmp + renombrado)', async () => {

      await maestrosService.descargar();

      const escritos = FileSystem.writeAsStringAsync
        .mock.calls.map(([path]) => path);

      /* Nunca se escribe en el destino final */
      expect(escritos).not.toContain(ARTICULOS);
      expect(escritos).not.toContain(UBICACIONES);

      expect(escritos).toContain(`${ARTICULOS}.tmp`);
      expect(escritos).toContain(`${UBICACIONES}.tmp`);

      const movidos = FileSystem.moveAsync.mock.calls
        .map(([{ from, to }]) => to);

      expect(movidos).toContain(ARTICULOS);
      expect(movidos).toContain(UBICACIONES);
    });

    test('avisa a la conectividad de que hay red', async () => {

      await maestrosService.descargar();

      expect(
        conectividadService.marcarConexion
      ).toHaveBeenCalled();
    });

    test('no hace nada si ya se está descargando', async () => {

      const primera = maestrosService.descargar();

      const segunda = await maestrosService.descargar();

      await primera;

      /* La segunda llamada no vuelve a pedir el maestro */
      expect(segunda).toBe(false);

      expect(
        DataProvider.obtenerMaestroArticulos
      ).toHaveBeenCalledTimes(1);
    });

  });


  // =====================================================
  // PRIMERA COPIA: ES OBLIGATORIA
  // =====================================================

  describe('sin copia previa', () => {

    test('asegurarListo la descarga si hay red', async () => {
      const listo = await maestrosService.asegurarListo();

      expect(listo).toBe(true);

      expect(
        DataProvider.obtenerMaestroArticulos
      ).toHaveBeenCalled();
    });

    test('sin red no puede validar', async () => {
      conectividadService.estaOnline.mockResolvedValue(false);

      const listo = await maestrosService.asegurarListo();

      expect(listo).toBe(false);

      expect(
        DataProvider.obtenerMaestroArticulos
      ).not.toHaveBeenCalled();

      expect(
        maestrosService.obtenerEstado().error
      ).toBe(maestrosService.SIN_CONEXION);
    });

    test('el aviso es obligatorio: no se puede aplazar', async () => {
      await maestrosService.asegurarListo();

      const estado = maestrosService.obtenerEstado();

      /* Ya se descargó, así que no pide nada */
      expect(estado.pideActualizar).toBe(false);
      expect(estado.hayCopia).toBe(true);
    });

  });


  // =====================================================
  // REFRESCO: LO DECIDE EL OPERARIO
  // =====================================================

  describe('refresco de una copia existente', () => {

    test('una copia al día no molesta', async () => {
      escribirArticulos(new Date().toISOString());
      escribirUbicaciones();

      await maestrosService.evaluarRefresco();

      const estado = maestrosService.obtenerEstado();

      expect(estado.pideActualizar).toBe(false);

      expect(
        DataProvider.obtenerMaestroArticulos
      ).not.toHaveBeenCalled();
    });

    test('una copia vieja NO se descarga sola: solo avisa', async () => {
      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();
      await maestrosService.evaluarRefresco();

      expect(
        maestrosService.obtenerEstado().pideActualizar
      ).toBe(true);

      expect(
        DataProvider.obtenerMaestroArticulos
      ).not.toHaveBeenCalled();
    });

    test('tras "ahora no" no se vuelve a preguntar en 12 h', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      await maestrosService.rechazarRefresco();

      const estado = maestrosService.obtenerEstado();

      expect(estado.pideActualizar).toBe(false);

      /* El aplazamiento queda en disco, así que tampoco se
         pregunta en el siguiente arranque */
      expect(
        JSON.parse(mockArchivos[META]).rechazada_hasta
      ).toEqual(expect.any(String));

      await maestrosService.evaluarRefresco();

      expect(
        maestrosService.obtenerEstado().pideActualizar
      ).toBe(false);
    });

    test('pasadas 12 h vuelve a preguntar', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();
      await maestrosService.rechazarRefresco();

      /* Se adelanta el reloj: el aplazamiento ya venció */
      mockArchivos[META] = JSON.stringify({
        rechazada_hasta: new Date(
          Date.now() - 1000
        ).toISOString(),
      });

      await maestrosService.evaluarRefresco();

      expect(
        maestrosService.obtenerEstado().pideActualizar
      ).toBe(true);
    });

    test('el botón de actualizar sí descarga contra la opinion', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();
      await maestrosService.rechazarRefresco();

      const ok = await maestrosService.descargar();

      expect(ok).toBe(true);

      const estado = maestrosService.obtenerEstado();

      expect(estado.pideActualizar).toBe(false);
      expect(estado.rechazadaHasta).toBeNull();
    });

  });


  // =====================================================
  // ANTIGÜEDAD
  // =====================================================

  describe('antigüedad', () => {

    test('una copia de 30 h se considera vieja', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      expect(
        maestrosService.estaViejo()
      ).toBe(true);

      expect(
        maestrosService.antiguedadHoras()
      ).toBeGreaterThan(29);
    });

    test('una copia de 1 h no se considera vieja', async () => {

      escribirArticulos(haceHoras(1));
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      expect(maestrosService.estaViejo()).toBe(false);
    });

    test('sin copia se considera vieja', () => {
      expect(maestrosService.estaViejo()).toBe(true);
    });

  });


  // =====================================================
  // ROBUSTEZ
  // =====================================================

  describe('fallos y corrupciones', () => {

    test('un fallo de descarga conserva la copia anterior', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      DataProvider.obtenerMaestroArticulos
        .mockRejectedValue(new Error('boom'));

      const ok = await maestrosService.descargar();

      /* Sigue pudiendo validar con la copia buena */
      expect(ok).toBe(true);

      expect(
        maestrosService.existeArticulo('123456')
      ).toBe(true);

      expect(
        maestrosService.obtenerEstado().error
      ).toBe('boom');
    });

    test('un fallo de red marca la app como sin conexión', async () => {

      DataProvider.obtenerMaestroArticulos
        .mockRejectedValue(
          new TypeError('Network request failed')
        );

      await maestrosService.descargar();

      expect(
        conectividadService.marcarSinConexion
      ).toHaveBeenCalled();
    });

    test('un maestro corrupto se reconstruye descargando', async () => {

      mockArchivos[ARTICULOS] = '{ esto no es json';

      const listo = await maestrosService.asegurarListo();

      expect(listo).toBe(true);

      expect(
        maestrosService.existeArticulo('123456')
      ).toBe(true);
    });

    test('si falta el fichero de ubicaciones, lo recupera solo', async () => {

      /* Artículos en buen estado, ubicaciones sin leer: la app
         se autorrepara bajando solo las 199 ubicaciones, sin
         obligar a rebajar los 3 MB del maestro de artículos. */

      escribirArticulos(new Date().toISOString());

      await maestrosService.asegurarListo();

      expect(
        DataProvider.obtenerEstadoUbicaciones
      ).toHaveBeenCalled();

      expect(
        maestrosService.existeUbicacion('LIN2-A01-Z01')
      ).toBe(true);

      /* El maestro de artículos no se volvió a bajar */
      expect(
        DataProvider.obtenerMaestroArticulos
      ).not.toHaveBeenCalled();

      expect(
        JSON.parse(mockArchivos[UBICACIONES]).ubicaciones
      ).toEqual(['LIN2-A01-Z01', 'LIN2-A01-Z02']);
    });

    test('si la reparación de ubicaciones falla, lo dice', async () => {

      escribirArticulos(new Date().toISOString());

      DataProvider.obtenerEstadoUbicaciones
        .mockRejectedValue(new Error('boom'));

      await maestrosService.asegurarListo();

      /* Sin copia de ubicaciones no se sabe si el código
         existe: `null`, que el validador interpreta como
         "falta la copia" */
      expect(
        maestrosService.existeUbicacion('LIN2-A01-Z01')
      ).toBeNull();

      expect(
        maestrosService.obtenerEstado().error
      ).toBe('boom');
    });

    test('descargarUbicaciones solo baja el árbol de ubicaciones', async () => {

      const codigos = await maestrosService
        .descargarUbicaciones();

      expect(codigos.has('LIN2-A01-Z01')).toBe(true);
      expect(codigos.has('CARR-A14-Z07')).toBe(false);

      expect(
        DataProvider.obtenerEstadoUbicaciones
      ).toHaveBeenCalled();

      /* No toca el maestro de artículos */
      expect(
        DataProvider.obtenerMaestroArticulos
      ).not.toHaveBeenCalled();

      expect(
        maestrosService.obtenerEstado().descargando
      ).toBe(false);
    });

    test('descargarUbicaciones con el árbol vacío no escribe', async () => {

      escribirArticulos(new Date().toISOString());
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      DataProvider.obtenerEstadoUbicaciones
        .mockResolvedValue([]);

      const codigos =
        await maestrosService.descargarUbicaciones();

      expect(codigos).toBeNull();

      /* La copia buena sigue siendo la que se usa */
      expect(
        maestrosService.existeUbicacion('LIN2-A01-Z01')
      ).toBe(true);

      expect(
        JSON.parse(mockArchivos[UBICACIONES]).ubicaciones
      ).toEqual(['LIN2-A01-Z01', 'LIN2-A01-Z02']);
    });

    test('sin maestro de artículos no puede validar', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      escribirUbicaciones();

      const listo = await maestrosService.asegurarListo();

      expect(listo).toBe(false);
    });

    test('un maestro vacío no pisa la copia buena', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      /* La RPC devuelve un array vacío: es un fallo, no un
         almacén sin artículos */

      DataProvider.obtenerMaestroArticulos
        .mockResolvedValue({ codigos: [], sic: [] });

      const ok = await maestrosService.descargar();

      expect(ok).toBe(true);

      expect(
        maestrosService.existeArticulo('123456')
      ).toBe(true);

      expect(
        maestrosService.obtenerEstado().error
      ).toContain('vacía');
    });

    test('un árbol de ubicaciones vacío no se guarda', async () => {

      escribirArticulos(haceHoras(30));
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      DataProvider.obtenerEstadoUbicaciones
        .mockResolvedValue([]);

      await maestrosService.descargar();

      /* La copia de ubicaciones sigue siendo la buena */

      expect(
        maestrosService.existeUbicacion('LIN2-A01-Z01')
      ).toBe(true);
    });

  });


  // =====================================================
  // SUSCRIPTORES
  // =====================================================

  describe('suscribir', () => {

    test('avisa del estado actual al suscribirse', async () => {

      const fn = jest.fn();

      maestrosService.suscribir(fn);

      expect(fn).toHaveBeenCalledWith(
        maestrosService.obtenerEstado()
      );
    });

    test('avisa de cada cambio', async () => {

      const fn = jest.fn();

      maestrosService.suscribir(fn);

      await maestrosService.descargar();

      expect(
        fn.mock.calls.some(([estado]) => estado.hayCopia)
      ).toBe(true);
    });

  });


  // =====================================================
  // UNIDAD POR DEFECTO
  // =====================================================

  describe('unidad por defecto + excepciones', () => {

    beforeEach(() => {
      DataProvider.obtenerMaestroArticulos.mockResolvedValue({
        ...MAESTRO,
        unidades: { '123999': 'KG' },
        unidadDefecto: 'U',
      });
    });

    test('un artículo sin excepción usa la unidad por defecto', async () => {
      await maestrosService.descargar();

      expect(maestrosService.obtenerDetalleArticulo('789012').unidad).toBe('U');
    });

    test('la excepción manda sobre la unidad por defecto', async () => {
      await maestrosService.descargar();

      expect(maestrosService.obtenerDetalleArticulo('123999').unidad).toBe('KG');
    });

    test('un código que no existe no recibe unidad', async () => {
      await maestrosService.descargar();

      expect(maestrosService.obtenerDetalleArticulo('000000').unidad).toBe('');
    });

    test('se guarda en disco y se recupera al arrancar', async () => {
      await maestrosService.descargar();

      expect(JSON.parse(mockArchivos[ARTICULOS]).unidad_defecto).toBe('U');

      jest.resetModules();
      const otro = require('../../src/services/maestrosService').default;
      await otro.asegurarListo();

      expect(otro.obtenerDetalleArticulo('789012').unidad).toBe('U');
    });

    test('una copia antigua sin unidad_defecto sigue funcionando', async () => {
      escribirArticulos(new Date().toISOString());
      escribirUbicaciones();

      await maestrosService.asegurarListo();

      expect(maestrosService.obtenerDetalleArticulo('123456').unidad).toBe('UD');
      expect(maestrosService.obtenerDetalleArticulo('789012').unidad).toBe('');
    });

  });


  // =====================================================
  // VERSIÓN PUBLICADA: NO DESCARGAR SI YA ES LA ÚLTIMA
  // =====================================================

  describe('versión publicada', () => {

    const GENERADO = '2026-12-14T10:00:00.000Z';

    beforeEach(() => {
      DataProvider.obtenerMaestroArticulos.mockResolvedValue({ ...MAESTRO, generadoAt: GENERADO });
    });

    test('la primera descarga guarda la versión', async () => {
      await maestrosService.descargar();

      expect(JSON.parse(mockArchivos[ARTICULOS]).generado_at).toBe(GENERADO);
    });

    test('si ya tengo la última versión no vuelvo a bajar el maestro', async () => {
      await maestrosService.descargar();
      expect(DataProvider.obtenerMaestroArticulos).toHaveBeenCalledTimes(1);

      DataProvider.obtenerVersionMaestro.mockResolvedValue({ fichero: 'x.json', generado_at: GENERADO });

      const ok = await maestrosService.descargar();

      expect(ok).toBe(true);
      expect(DataProvider.obtenerMaestroArticulos).toHaveBeenCalledTimes(1);
      expect(maestrosService.existeArticulo('123456')).toBe(true);
      expect(maestrosService.obtenerEstado().pideActualizar).toBe(false);
      expect(JSON.parse(mockArchivos[META]).articulos_revisado_at).toEqual(expect.any(String));
    });

    test('si hay una versión nueva, la baja', async () => {
      await maestrosService.descargar();

      DataProvider.obtenerVersionMaestro.mockResolvedValue({ fichero: 'y.json', generado_at: '2026-12-15T09:00:00.000Z' });
      DataProvider.obtenerMaestroArticulos.mockResolvedValue({ ...MAESTRO, generadoAt: '2026-12-15T09:00:00.000Z' });

      await maestrosService.descargar();

      expect(DataProvider.obtenerMaestroArticulos).toHaveBeenCalledTimes(2);
      expect(JSON.parse(mockArchivos[ARTICULOS]).generado_at).toBe('2026-12-15T09:00:00.000Z');
    });

    test('la revisión cuenta como copia al día al volver a arrancar', async () => {
      escribirArticulos(haceHoras(48));
      escribirUbicaciones();
      mockArchivos[META] = JSON.stringify({ articulos_revisado_at: new Date().toISOString() });

      await maestrosService.asegurarListo();

      expect(maestrosService.estaViejo()).toBe(false);
    });

  });

});