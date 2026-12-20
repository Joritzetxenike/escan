import InventoryService from '../../src/services/InventoryService';
import DataProvider from '../../src/providers/DataProvider';
import conectividadService from '../../src/services/conectividadService';
import pendientesService from '../../src/services/pendientesService';
import maestrosService from '../../src/services/maestrosService';
import authService from '../../src/services/authService';
import * as FileSystem from 'expo-file-system/legacy';

// Mockeamos el proveedor y la conectividad para NO tocar
// ni la base de datos ni Supabase durante los tests.
jest.mock('../../src/providers/DataProvider', () => ({
  obtenerArticulosUbicacion: jest.fn(),
  guardarMovimiento: jest.fn(),
  actualizarMovimiento: jest.fn(),
  obtenerMovimiento: jest.fn(),
  obtenerArticulo: jest.fn(),
  obtenerUbicacion: jest.fn(),
  eliminarMovimiento: jest.fn(),
  finalizarUbicacion: jest.fn(),
  obtenerMatriculasUbicacion: jest.fn(),
}));

jest.mock('../../src/services/conectividadService', () => ({
  estaOnline: jest.fn(),
  marcarConexion: jest.fn(),
  marcarSinConexion: jest.fn(),
  sincronizar: jest.fn(),
  refrescarPendientes: jest.fn(),
}));

jest.mock('../../src/services/pendientesService', () => ({
  TIPOS: {
    GUARDAR: 'guardar',
    ACTUALIZAR: 'actualizar',
    ELIMINAR: 'eliminar',
    FINALIZAR: 'finalizar',
  },
  encolar: jest.fn(),
  quitar: jest.fn(),
  contar: jest.fn(),
  listar: jest.fn(),
  registrarFallo: jest.fn(),
  tieneFinalizacionPendiente: jest.fn(),
  vaciar: jest.fn(),
}));

// La validación ya no consulta Supabase: va contra la copia
// local del maestro.
jest.mock('../../src/services/authService', () => ({
  obtenerMatricula: jest.fn(() => '1234'),
}));

jest.mock('../../src/services/maestrosService', () => ({
  DIAS_PELIGROSO: 7,
  SIN_CONEXION: 'Sin conexión',
  asegurarListo: jest.fn(),
  existeArticulo: jest.fn(),
  esSIC: jest.fn(),
  esGenerico: jest.fn(),
  obtenerDetalleArticulo: jest.fn(),
  sugerirArticulos: jest.fn(() => []),
  existeUbicacion: jest.fn(),
  obtenerEstado: jest.fn(() => ({ error: null })),
}));

// Sistema de ficheros en memoria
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
}));

describe('InventoryService', () => {

  beforeEach(() => {
    jest.clearAllMocks();

    Object.keys(mockArchivos).forEach(
      (key) => delete mockArchivos[key]
    );

    conectividadService.estaOnline.mockResolvedValue(true);

    pendientesService.encolar.mockResolvedValue({
      operation_id: 'op-1',
    });

    pendientesService.tieneFinalizacionPendiente
      .mockResolvedValue(false);

    maestrosService.asegurarListo.mockResolvedValue(true);
    maestrosService.existeArticulo.mockReturnValue(true);
    maestrosService.esSIC.mockReturnValue(false);
    maestrosService.esGenerico.mockReturnValue(false);
    maestrosService.obtenerDetalleArticulo.mockReturnValue({
      descripcion: '',
      unidad: '',
    });
    maestrosService.existeUbicacion.mockReturnValue(true);
  });


  // =====================================================
  // cargarUbicacion
  // =====================================================

  describe('cargarUbicacion', () => {

    test('debe obtener los artículos de una ubicación', async () => {

      const articulos = [
        {
          ubicacion: 'A1',
          articulo: '123456',
          cantidad: 5,
        },
      ];

      DataProvider.obtenerArticulosUbicacion.mockResolvedValue(articulos);

      const resultado =
        await InventoryService.cargarUbicacion('A1');

      expect(
        DataProvider.obtenerArticulosUbicacion
      ).toHaveBeenCalledWith('A1');

      expect(conectividadService.marcarConexion)
        .toHaveBeenCalled();

      expect(resultado).toEqual([
        {
          ...articulos[0],
          dsca: '',
          unidad: '',
        },
      ]);
    });

    test('sin conexión lee los artículos del CSV local', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      mockArchivos['file:///test/A1.csv'] =
        'A1,123456,5\nA1,999999,10';

      const resultado =
        await InventoryService.cargarUbicacion('A1');

      expect(
        DataProvider.obtenerArticulosUbicacion
      ).not.toHaveBeenCalled();

      expect(resultado).toEqual([
        { ubicacion: 'A1', articulo: '123456', cantidad: 5, matricula: '', dsca: '', unidad: '' },
        { ubicacion: 'A1', articulo: '999999', cantidad: 10, matricula: '', dsca: '', unidad: '' },
      ]);
    });

    test('cae al CSV si la petición falla por red', async () => {

      mockArchivos['file:///test/A1.csv'] = 'A1,123456,5';

      DataProvider.obtenerArticulosUbicacion
        .mockRejectedValue(
          new TypeError('Network request failed')
        );

      const resultado =
        await InventoryService.cargarUbicacion('A1');

      expect(conectividadService.marcarSinConexion)
        .toHaveBeenCalled();

      expect(resultado).toEqual([
        { ubicacion: 'A1', articulo: '123456', cantidad: 5, matricula: '', dsca: '', unidad: '' },
      ]);
    });

    test('completa descripción y unidad desde el maestro', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      mockArchivos['file:///test/A1.csv'] =
        'A1,123456,5';

      maestrosService.obtenerDetalleArticulo.mockReturnValue({
        descripcion: 'Tornillo hexagonal',
        unidad: 'UD',
      });

      const resultado =
        await InventoryService.cargarUbicacion('A1');

      expect(resultado[0].dsca).toBe(
        'Tornillo hexagonal'
      );
      expect(resultado[0].unidad).toBe('UD');
    });

    test('conserva la descripción que ya llega de Supabase', async () => {

      DataProvider.obtenerArticulosUbicacion
        .mockResolvedValue([
          {
            ubicacion: 'A1',
            articulo: '123456',
            cantidad: 5,
            dsca: 'Descripción remota',
            unidad: 'CA',
          },
        ]);

      maestrosService.obtenerDetalleArticulo.mockReturnValue({
        descripcion: 'Descripción local',
        unidad: 'UD',
      });

      const resultado =
        await InventoryService.cargarUbicacion('A1');

      expect(resultado[0].dsca).toBe(
        'Descripción remota'
      );
      expect(resultado[0].unidad).toBe('CA');
    });

  });


  // =====================================================
  // guardarMovimiento
  // =====================================================

  describe('guardarMovimiento', () => {

    const movimiento = {
      ubicacion: 'A1',
      articulo: '123456',
      cantidad: 10,
    };

    test('con conexión guarda en el CSV y en Supabase', async () => {

      DataProvider.guardarMovimiento.mockResolvedValue(true);

      const resultado =
        await InventoryService.guardarMovimiento(movimiento);

      expect(
        DataProvider.guardarMovimiento
      ).toHaveBeenCalledWith({
        ...movimiento,
        matricula: '1234',
      });

      expect(
        FileSystem.writeAsStringAsync
      ).toHaveBeenCalledWith(
        'file:///test/A1.csv',
        'A1;123456;10;1234'
      );

      expect(pendientesService.encolar).not.toHaveBeenCalled();

      expect(resultado).toEqual({
        pendiente: false,
        resultado: true,
      });
    });

    test('sin conexión guarda en el CSV y encola sin llamar a Supabase', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      const resultado =
        await InventoryService.guardarMovimiento(movimiento);

      expect(
        FileSystem.writeAsStringAsync
      ).toHaveBeenCalledWith(
        'file:///test/A1.csv',
        'A1;123456;10;1234'
      );

      expect(
        DataProvider.guardarMovimiento
      ).not.toHaveBeenCalled();

      expect(pendientesService.encolar).toHaveBeenCalledWith({
        tipo: 'guardar',
        ubicacion: 'A1',
        articulo: '123456',
        cantidad: 10,
        matricula: '1234',
        provisional: false,
        ubicacionProvisional: false,
      });

      expect(resultado).toEqual({ pendiente: true });
    });

    test('si la petición falla por red encola la operación', async () => {

      DataProvider.guardarMovimiento.mockRejectedValue(
        new TypeError('Network request failed')
      );

      const resultado =
        await InventoryService.guardarMovimiento(movimiento);

      expect(conectividadService.marcarSinConexion)
        .toHaveBeenCalled();

      expect(pendientesService.encolar).toHaveBeenCalled();

      expect(resultado).toEqual({ pendiente: true });
    });

    test('propaga los errores que no son de red', async () => {

      DataProvider.guardarMovimiento.mockRejectedValue(
        new Error('violates foreign key constraint')
      );

      await expect(
        InventoryService.guardarMovimiento(movimiento)
      ).rejects.toThrow('violates foreign key constraint');

      expect(pendientesService.encolar).not.toHaveBeenCalled();
    });

    test('marca el artículo como provisional si se escaneó sin validar', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      await InventoryService.guardarMovimiento(movimiento, {
        provisionalArticulo: true,
        ubicacionProvisional: true,
      });

      expect(pendientesService.encolar).toHaveBeenCalledWith(
        expect.objectContaining({
          provisional: true,
          ubicacionProvisional: true,
        })
      );
    });

  });


  // =====================================================
  // actualizarMovimiento
  // =====================================================

  describe('actualizarMovimiento', () => {

    const movimiento = {
      ubicacion: 'A1',
      articulo: '123456',
      cantidad: 3,
    };

    test('con conexión actualiza en Supabase y en el CSV', async () => {

      DataProvider.actualizarMovimiento.mockResolvedValue(true);

      const resultado =
        await InventoryService.actualizarMovimiento(movimiento);

      expect(
        DataProvider.actualizarMovimiento
      ).toHaveBeenCalledWith({ ...movimiento, matricula: '1234' });

      expect(
        FileSystem.writeAsStringAsync
      ).toHaveBeenCalledWith(
        'file:///test/A1.csv',
        'A1;123456;3;1234'
      );

      expect(resultado.pendiente).toBe(false);
    });

    test('sin conexión encola la actualización', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      const resultado =
        await InventoryService.actualizarMovimiento(movimiento);

      expect(
        DataProvider.actualizarMovimiento
      ).not.toHaveBeenCalled();

      expect(pendientesService.encolar).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo: 'actualizar',
          cantidad: 3,
        })
      );

      expect(resultado).toEqual({ pendiente: true });
    });

  });


  // =====================================================
  // obtenerCantidadGuardada
  // =====================================================

  describe('consultarArticulo', () => {

    test('un MRP es contable', async () => {
      maestrosService.obtenerDetalleArticulo.mockReturnValue({ descripcion: 'TUBO', unidad: 'U' });

      expect(await InventoryService.consultarArticulo('0800715004')).toEqual({
        ok: true,
        codigo: '0800715004',
        existe: true,
        tipo: 'MRP',
        descripcion: 'TUBO',
        unidad: 'U',
        contable: true,
        motivo: null,
      });
    });

    test('un SIC no es contable', async () => {
      maestrosService.esSIC.mockReturnValue(true);

      const r = await InventoryService.consultarArticulo('SIC1');

      expect(r.tipo).toBe('SIC');
      expect(r.contable).toBe(false);
      expect(r.motivo).toBe('Artículo SIC: no se cuenta');
    });

    test('un genérico no es contable', async () => {
      maestrosService.esGenerico.mockReturnValue(true);

      const r = await InventoryService.consultarArticulo('GEN1');

      expect(r.tipo).toBe('GEN');
      expect(r.contable).toBe(false);
      expect(r.motivo).toBe('Artículo genérico: no se cuenta');
    });

    test('un código que no está en el maestro no es contable', async () => {
      maestrosService.existeArticulo.mockReturnValue(false);

      const r = await InventoryService.consultarArticulo('NOEXISTE');

      expect(r).toEqual(expect.objectContaining({
        ok: true, existe: false, tipo: null, contable: false,
        motivo: 'No está en el maestro', descripcion: '', unidad: '',
      }));
    });

    test('sin copia del maestro avisa', async () => {
      maestrosService.asegurarListo.mockResolvedValue(false);

      const r = await InventoryService.consultarArticulo('X');

      expect(r.ok).toBe(false);
      expect(r.titulo).toBe('Sin copia de maestros');
    });

    test('no escribe nada', async () => {
      await InventoryService.consultarArticulo('0800715004');

      expect(FileSystem.writeAsStringAsync).not.toHaveBeenCalled();
      expect(pendientesService.encolar).not.toHaveBeenCalled();
      expect(DataProvider.guardarMovimiento).not.toHaveBeenCalled();
    });

  });

  describe('otrosOperariosEnUbicacion', () => {

    test('devuelve las matrículas de otros, sin la propia', async () => {
      DataProvider.obtenerMatriculasUbicacion
        .mockResolvedValue(['1234', '27', '31']);

      expect(await InventoryService.otrosOperariosEnUbicacion('A1'))
        .toEqual(['27', '31']);
      expect(DataProvider.obtenerMatriculasUbicacion)
        .toHaveBeenCalledWith('A1');
    });

    test('sin conexión no consulta y devuelve []', async () => {
      conectividadService.estaOnline.mockResolvedValue(false);

      expect(await InventoryService.otrosOperariosEnUbicacion('A1'))
        .toEqual([]);
      expect(DataProvider.obtenerMatriculasUbicacion)
        .not.toHaveBeenCalled();
    });

    test('ante un error no bloquea: devuelve []', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      DataProvider.obtenerMatriculasUbicacion
        .mockRejectedValue(new Error('permiso denegado'));

      expect(await InventoryService.otrosOperariosEnUbicacion('A1'))
        .toEqual([]);

      console.error.mockRestore();
    });

  });

  describe('tieneArticulosContados', () => {

    test('true si el CSV de la ubicación tiene filas', async () => {
      mockArchivos['file:///test/A1.csv'] = 'A1,123456,5';

      expect(await InventoryService.tieneArticulosContados('A1')).toBe(true);
    });

    test('false si no hay CSV o está vacío', async () => {
      expect(await InventoryService.tieneArticulosContados('A1')).toBe(false);

      mockArchivos['file:///test/A1.csv'] = '';
      expect(await InventoryService.tieneArticulosContados('A1')).toBe(false);
    });

  });

  describe('estaMarcadaVacia', () => {

    test('true si el CSV de la ubicación tiene VACIA', async () => {
      mockArchivos['file:///test/A1.csv'] = 'A1,VACIA,0';

      expect(await InventoryService.estaMarcadaVacia('A1')).toBe(true);
    });

    test('false sin CSV o con otros artículos', async () => {
      expect(await InventoryService.estaMarcadaVacia('A1')).toBe(false);

      mockArchivos['file:///test/A1.csv'] = 'A1,123456,5';
      expect(await InventoryService.estaMarcadaVacia('A1')).toBe(false);
    });

  });

  describe('obtenerCantidadGuardada', () => {

    test('devuelve la cantidad del artículo ya contado en el CSV', async () => {

      mockArchivos['file:///test/A1.csv'] =
        'A1,123456,5\nA1,999999,10';

      const resultado =
        await InventoryService.obtenerCantidadGuardada(
          'A1',
          '123456'
        );

      expect(resultado).toBe(5);

    });

    test('devuelve null si el artículo no está en el CSV', async () => {

      mockArchivos['file:///test/A1.csv'] = 'A1,123456,5';

      const resultado =
        await InventoryService.obtenerCantidadGuardada(
          'A1',
          '999999'
        );

      expect(resultado).toBeNull();

    });

    test('si no está en el CSV, consulta el servidor (A5)', async () => {

      DataProvider.obtenerMovimiento.mockResolvedValue({
        ubicacion: 'A1', articulo: '123456', cantidad: 10,
      });

      const resultado =
        await InventoryService.obtenerCantidadGuardada('A1', '123456');

      expect(DataProvider.obtenerMovimiento)
        .toHaveBeenCalledWith('A1', '123456');
      expect(resultado).toBe(10);
    });

    test('el CSV manda sobre el servidor', async () => {

      mockArchivos['file:///test/A1.csv'] = 'A1,123456,5';

      DataProvider.obtenerMovimiento.mockResolvedValue({ cantidad: 10 });

      expect(
        await InventoryService.obtenerCantidadGuardada('A1', '123456')
      ).toBe(5);

      expect(DataProvider.obtenerMovimiento).not.toHaveBeenCalled();
    });

    test('con operaciones del artículo en la cola no consulta el servidor', async () => {

      pendientesService.listar.mockResolvedValue([
        { tipo: 'eliminar', ubicacion: 'A1', articulo: '123456' },
      ]);

      expect(
        await InventoryService.obtenerCantidadGuardada('A1', '123456')
      ).toBeNull();

      expect(DataProvider.obtenerMovimiento).not.toHaveBeenCalled();
    });

    test('sin conexión no consulta el servidor', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      expect(
        await InventoryService.obtenerCantidadGuardada('A1', '123456')
      ).toBeNull();

      expect(DataProvider.obtenerMovimiento).not.toHaveBeenCalled();
    });

    test('un error del servidor no bloquea el conteo', async () => {

      DataProvider.obtenerMovimiento.mockRejectedValue(
        Object.assign(new Error('permission denied'), { code: '42501' })
      );

      expect(
        await InventoryService.obtenerCantidadGuardada('A1', '123456')
      ).toBeNull();
    });

    test('devuelve null si no hay CSV de la ubicación', async () => {

      const resultado =
        await InventoryService.obtenerCantidadGuardada(
          'A1',
          '123456'
        );

      expect(resultado).toBeNull();

    });

  });


  // =====================================================
  // validarArticulo
  // =====================================================

  describe('validarArticulo', () => {

    test('debe rechazar un artículo si no hay ubicación', async () => {
      const resultado =
        await InventoryService.validarArticulo(
          '123456',
          null
        );

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Error');
      expect(resultado.mensaje).toBe(
        'Primero escanea una ubicación'
      );

      expect(DataProvider.obtenerArticulo).not.toHaveBeenCalled();
    });

    test('debe rechazar un artículo que no está en la copia local', async () => {
      maestrosService.existeArticulo.mockReturnValue(false);

      const resultado =
        await InventoryService.validarArticulo(
          '999999',
          'A1'
        );

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Artículo no encontrado');
      expect(resultado.mensaje).toContain(
        'El código 999999 no existe en el maestro'
      );
    });

    test('debe aceptar un artículo válido', async () => {
      const resultado =
        await InventoryService.validarArticulo(
          '123456',
          'A1'
        );

      expect(resultado.ok).toBe(true);
      expect(resultado.provisional).toBe(false);
    });

    test('debe rechazar un artículo SIC', async () => {
      maestrosService.esSIC.mockReturnValue(true);

      const resultado =
        await InventoryService.validarArticulo(
          '123456',
          'A1'
        );

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Artículo SIC');
    });

    test('NUNCA consulta Supabase para validar', async () => {
      await InventoryService.validarArticulo(
        '123456',
        'A1',
        []
      );

      expect(
        DataProvider.obtenerArticulo
      ).not.toHaveBeenCalled();
    });

    test('rechaza si no hay copia del maestro', async () => {
      maestrosService.asegurarListo.mockResolvedValue(false);

      const resultado =
        await InventoryService.validarArticulo(
          '123456',
          'A1'
        );

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Sin copia de maestros');
    });

  });


  // =====================================================
  // validarUbicacion
  // =====================================================

  describe('validarUbicacion', () => {

    test('debe rechazar un código de ubicación vacío', async () => {
      const resultado =
        await InventoryService.validarUbicacion('');

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Error');
      expect(resultado.mensaje).toBe(
        'El código de ubicación es inválido'
      );

      expect(DataProvider.obtenerUbicacion).not.toHaveBeenCalled();
    });

    test('debe rechazar una ubicación que no está en la copia local', async () => {
      maestrosService.existeUbicacion.mockReturnValue(false);

      const resultado =
        await InventoryService.validarUbicacion('LIN2-A99-Z99');

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Ubicación no encontrada');
      expect(resultado.mensaje).toContain(
        'El código LIN2-A99-Z99 no está en la copia local del maestro'
      );
    });

    test('debe aceptar una ubicación válida', async () => {
      const resultado =
        await InventoryService.validarUbicacion('LIN2-A01-Z01');

      expect(resultado.ok).toBe(true);
      expect(resultado.ubicacion).toEqual({
        ubicacion: 'LIN2-A01-Z01',
        stat: null,
      });
      expect(resultado.ubicacionProvisional).toBe(false);
    });

    test('si falta la copia de ubicaciones, rechaza', async () => {
      /* `null` = "no se sabe si el código existe". No se
         acepta por formato como antes: al poder teclear
         ubicaciones, eso dejaría pasar códigos inventados. */
      maestrosService.existeUbicacion.mockReturnValue(null);

      const resultado =
        await InventoryService.validarUbicacion('LIN2-A01-Z01');

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe(
        'Sin copia de ubicaciones'
      );
    });

    test('NUNCA consulta Supabase para validar', async () => {
      await InventoryService.validarUbicacion('LIN2-A01-Z01');

      expect(
        DataProvider.obtenerUbicacion
      ).not.toHaveBeenCalled();
    });

    test('rechaza un formato inválido sin tocar la copia', async () => {
      const resultado =
        await InventoryService.validarUbicacion('LIN2');

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Ubicación inválida');

      expect(
        maestrosService.asegurarListo
      ).not.toHaveBeenCalled();
    });

    test('rechaza si no hay copia del maestro', async () => {
      maestrosService.asegurarListo.mockResolvedValue(false);

      const resultado =
        await InventoryService.validarUbicacion('LIN2-A01-Z01');

      expect(resultado.ok).toBe(false);
      expect(resultado.titulo).toBe('Sin copia de maestros');
    });

  });


  // =====================================================
  // eliminarMovimiento
  // =====================================================

  describe('eliminarMovimiento', () => {

    test('debe eliminar en la BD y en el CSV', async () => {

      DataProvider.eliminarMovimiento.mockResolvedValue(true);

      mockArchivos['file:///test/A1.csv'] =
        'A1,123456,5\nA1,999999,10';

      const resultado =
        await InventoryService.eliminarMovimiento(
          'A1',
          '123456'
        );

      expect(
        DataProvider.eliminarMovimiento
      ).toHaveBeenCalledWith('A1', '123456');

      expect(
        FileSystem.writeAsStringAsync
      ).toHaveBeenCalledWith(
        'file:///test/A1.csv',
        'A1;999999;10;'
      );

      expect(resultado).toEqual({
        pendiente: false,
        resultado: true,
      });
    });

    test('sin conexión borra del CSV y encola el borrado', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      mockArchivos['file:///test/A1.csv'] =
        'A1,123456,5\nA1,999999,10';

      const resultado =
        await InventoryService.eliminarMovimiento(
          'A1',
          '123456'
        );

      expect(
        DataProvider.eliminarMovimiento
      ).not.toHaveBeenCalled();

      expect(
        FileSystem.writeAsStringAsync
      ).toHaveBeenCalledWith(
        'file:///test/A1.csv',
        'A1;999999;10;'
      );

      expect(pendientesService.encolar).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo: 'eliminar',
          ubicacion: 'A1',
          articulo: '123456',
        })
      );

      expect(resultado).toEqual({ pendiente: true });
    });

  });


  // =====================================================
  // finalizarUbicacion
  // =====================================================

  describe('finalizarUbicacion', () => {

    test('debe delegar la finalización al DataProvider', async () => {

      DataProvider.finalizarUbicacion.mockResolvedValue(true);

      const resultado =
        await InventoryService.finalizarUbicacion(
          'LIN2-A01-Z01'
        );

      expect(DataProvider.finalizarUbicacion)
        .toHaveBeenCalledWith('LIN2-A01-Z01');

      expect(pendientesService.encolar).not.toHaveBeenCalled();

      expect(resultado).toEqual({
        pendiente: false,
        resultado: true,
      });
    });

    test('sin conexión encola la finalización', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      const resultado =
        await InventoryService.finalizarUbicacion(
          'LIN2-A01-Z01'
        );

      expect(
        DataProvider.finalizarUbicacion
      ).not.toHaveBeenCalled();

      expect(pendientesService.encolar).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo: 'finalizar',
          ubicacion: 'LIN2-A01-Z01',
        })
      );

      expect(resultado).toEqual({ pendiente: true });
    });

  });


  // =====================================================
  // estaUbicacionFinalizada
  // =====================================================

  describe('estaUbicacionFinalizada', () => {

    test('debe devolver true si la ubicación está en Fin', async () => {

      DataProvider.obtenerUbicacion.mockResolvedValue({
        seccion: 'LIN2',
        area: '111',
        subzona: 'Z101',
        stat: 'Fin',
      });

      const resultado =
        await InventoryService.estaUbicacionFinalizada(
          'LIN2-A01-Z01'
        );

      expect(DataProvider.obtenerUbicacion)
        .toHaveBeenCalledWith('LIN2-A01-Z01');

      expect(resultado).toBe(true);
    });

    test('debe devolver false si la ubicación no está en Fin', async () => {

      DataProvider.obtenerUbicacion.mockResolvedValue({
        seccion: 'LIN2',
        area: '111',
        subzona: 'Z101',
        stat: 'Inicio',
      });

      const resultado =
        await InventoryService.estaUbicacionFinalizada(
          'LIN2-A01-Z01'
        );

      expect(resultado).toBe(false);
    });

    test('sin conexión consulta la cola de pendientes', async () => {

      conectividadService.estaOnline.mockResolvedValue(false);

      pendientesService.tieneFinalizacionPendiente
        .mockResolvedValue(true);

      const resultado =
        await InventoryService.estaUbicacionFinalizada(
          'LIN2-A01-Z01'
        );

      expect(
        pendientesService.tieneFinalizacionPendiente
      ).toHaveBeenCalledWith('LIN2-A01-Z01');

      expect(DataProvider.obtenerUbicacion)
        .not.toHaveBeenCalled();

      expect(resultado).toBe(true);
    });

  });


  // =====================================================
  // crearMovimiento
  // =====================================================

  describe('crearMovimiento', () => {

    test('debe crear correctamente un movimiento', () => {

      const resultado =
        InventoryService.crearMovimiento(
          'A1',
          '123456',
          10
        );

      expect(resultado).toEqual({
        ubicacion: 'A1',
        articulo: '123456',
        cantidad: 10,
      });
    });

  });


  // =====================================================
  // SUGERENCIAS
  // =====================================================

  describe('sugerirArticulos', () => {

    test('delega en la copia local del maestro', () => {

      maestrosService.sugerirArticulos.mockReturnValue([
        '123456',
        '123999',
      ]);

      const resultado =
        InventoryService.sugerirArticulos('123');

      expect(
        maestrosService.sugerirArticulos
      ).toHaveBeenCalledWith('123', undefined);

      expect(resultado).toEqual(['123456', '123999']);
    });

    test('añade descripción y unidad a las sugerencias', () => {

      maestrosService.sugerirArticulos.mockReturnValue([
        '123456',
      ]);

      maestrosService.obtenerDetalleArticulo.mockReturnValue({
        descripcion: 'Tornillo hexagonal',
        unidad: 'UD',
      });

      const resultado =
        InventoryService.sugerirArticulosConDetalle('123');

      expect(resultado).toEqual([
        {
          codigo: '123456',
          descripcion: 'Tornillo hexagonal',
          unidad: 'UD',
        },
      ]);
    });

  });


  // =====================================================
  // CONECTIVIDAD
  // =====================================================

  describe('sincronizarPendientes', () => {

    test('delega en el servicio de conectividad', async () => {

      const resumen = { aplicadas: 2, fallidas: 0 };

      conectividadService.sincronizar.mockResolvedValue(
        resumen
      );

      const resultado =
        await InventoryService.sincronizarPendientes();

      expect(resultado).toEqual(resumen);
    });

  });


  // =====================================================
  // ORDEN CON COLA PENDIENTE (A3)
  // =====================================================

  describe('con conexión y cola pendiente', () => {

    test('encola detrás en vez de enviar directo, y sincroniza', async () => {

      pendientesService.contar.mockResolvedValue(2);

      const resultado = await InventoryService.guardarMovimiento({
        ubicacion: 'A1', articulo: '123456', cantidad: 5,
      });

      expect(resultado).toEqual({ pendiente: true });
      expect(DataProvider.guardarMovimiento).not.toHaveBeenCalled();
      expect(pendientesService.encolar).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo: 'guardar',
          ubicacion: 'A1',
          articulo: '123456',
          cantidad: 5,
          matricula: '1234',
        })
      );
      expect(conectividadService.sincronizar).toHaveBeenCalled();

      /* Hay conexión: no se debe marcar la app como offline */
      expect(conectividadService.marcarSinConexion).not.toHaveBeenCalled();
    });

    test('con la cola vacía envía directo', async () => {

      pendientesService.contar.mockResolvedValue(0);
      DataProvider.guardarMovimiento.mockResolvedValue({});

      const resultado = await InventoryService.guardarMovimiento({
        ubicacion: 'A1', articulo: '123456', cantidad: 5,
      });

      expect(resultado.pendiente).toBe(false);
      expect(DataProvider.guardarMovimiento).toHaveBeenCalled();
      expect(pendientesService.encolar).not.toHaveBeenCalled();
    });

  });

});