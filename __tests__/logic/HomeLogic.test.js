import React from 'react';
import { create, act } from 'react-test-renderer';
import { Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { useHomeLogic } from '../../src/logic/HomeLogic';
import InventoryService from '../../src/services/InventoryService';
import ubicacionActivaService from '../../src/services/ubicacionActivaService';

jest.mock('react-native', () => ({
  Alert: {
    alert: jest.fn(),
  },
}));

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
}));

jest.mock('../../src/services/InventoryService', () => ({
  cargarUbicacion: jest.fn(),
  validarArticulo: jest.fn(),
  validarUbicacion: jest.fn(),
  cargarUbicacion: jest.fn(),
  validarArticulo: jest.fn(),
  validarUbicacion: jest.fn(),
  crearMovimiento: jest.fn(),
  guardarMovimiento: jest.fn(),
  obtenerCantidadGuardada: jest.fn(),
  estaUbicacionFinalizada: jest.fn(),
  tieneArticulosContados: jest.fn(),
  otrosOperariosEnUbicacion: jest.fn(),
  estaMarcadaVacia: jest.fn(),
  consultarArticulo: jest.fn(),
  estaOnline: jest.fn(),
  sincronizarPendientes: jest.fn(),
  sugerirArticulos: jest.fn(() => []),
  sugerirUbicaciones: jest.fn(() => []),
  sugerirArticulosConDetalle: jest.fn(() => []),
  obtenerDetalleArticulo: jest.fn(() => ({
    descripcion: '',
    unidad: '',
  })),
}));

// Estado de conexión que devuelve el hook
let mockEstadoConexion = { online: true };

jest.mock('../../src/logic/useConectividad', () => ({
  __esModule: true,
  default: () => mockEstadoConexion,
}));

jest.mock('../../src/services/ubicacionActivaService', () => ({
  obtener: jest.fn(),
  guardar: jest.fn(),
  limpiar: jest.fn(),
  limpiarSiCoincide: jest.fn(),
}));

jest.mock('../../src/services/maestrosService', () => ({
  estaHabilitadaImportacionEmergencia: jest.fn(() => false),
  puedeHabilitarImportacionEmergencia: jest.fn(() => false),
  habilitarImportacionEmergencia: jest.fn(),
  deshabilitarImportacionEmergencia: jest.fn(),
}));

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///data/user/0/com.test/files/',
  getInfoAsync: jest.fn().mockResolvedValue({ exists: false }),
  writeAsStringAsync: jest.fn().mockResolvedValue(null),
  readAsStringAsync: jest.fn().mockResolvedValue(''),
}));

jest.mock('../../src/helpers/operariosHelper', () => ({
  actualizarOperarios: jest.fn().mockResolvedValue(false),
  buscarOperario: jest.fn().mockResolvedValue(null),
}));

jest.mock('../../src/context/AuthContext', () => ({
  useAuth: jest.fn(() => ({
    matricula: '00123',
    nombre: 'Usuario Test',
    esAdminEmergencia: false,
    identificado: true,
    identificar: jest.fn(),
    cerrarSesion: jest.fn(),
  })),
}));

// Harness: ejecuta el hook y expone su resultado en `current`.
let current = null;

function Harness({ navigation }) {
  current = useHomeLogic(navigation);
  return null;
}

describe('useHomeLogic', () => {

  const navigation = {
    navigate: jest.fn(),
    goBack: jest.fn(),
  };

  let renderer;

  const remontar = async () => {
    act(() => {
      renderer.unmount();
    });

    await act(async () => {
      renderer = create(<Harness navigation={navigation} />);
    });
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    mockEstadoConexion = { online: true };

    InventoryService.estaOnline.mockResolvedValue(true);

    // Por defecto el artículo no está contado: solo los tests
    // del flujo de "ya contado" fuerzan una cantidad.
    InventoryService.obtenerCantidadGuardada
      .mockResolvedValue(null);

    // Por defecto la ubicación activa ya tiene algo contado: el
    // cambio libre solo se prueba en sus tests.
    InventoryService.tieneArticulosContados
      .mockResolvedValue(true);

    // Por defecto nadie más cuenta la ubicación
    InventoryService.otrosOperariosEnUbicacion
      .mockResolvedValue([]);

    // Por defecto la ubicación no está marcada como vacía
    InventoryService.estaMarcadaVacia
      .mockResolvedValue(false);

    ubicacionActivaService.obtener
      .mockResolvedValue(null);
    ubicacionActivaService.guardar
      .mockImplementation(async (codigo) => codigo);
    ubicacionActivaService.limpiarSiCoincide
      .mockResolvedValue(null);

    await act(async () => {
      renderer = create(<Harness navigation={navigation} />);
    });
  });

  afterEach(() => {
    act(() => {
      renderer.unmount();
    });
    current = null;
  });

  // =====================================================
  // abrirScannerUbicacion / abrirScannerArticulo
  // =====================================================

  describe('abrirScannerUbicacion', () => {

    test('navega al scanner de tipo ubicacion', () => {
      act(() => {
        current.abrirScannerUbicacion();
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        'Scanner',
        expect.objectContaining({
          tipo: 'ubicacion',
          onScan: expect.any(Function),
        })
      );
    });

  });

  describe('abrirScannerArticulo', () => {

    test('avisa si aún no hay ubicación y no navega', () => {
      act(() => {
        current.abrirScannerArticulo();
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Error',
        'Primero escanea una ubicación'
      );

      expect(navigation.navigate).not.toHaveBeenCalled();
    });

    test('navega al scanner de tipo articulo si hay ubicación', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      act(() => {
        current.abrirScannerArticulo();
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        'Scanner',
        expect.objectContaining({
          tipo: 'articulo',
          onScan: expect.any(Function),
        })
      );
    });

    test('avisa si la ubicación está terminada y no navega', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Fin' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      act(() => {
        current.abrirScannerArticulo();
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación terminada',
        expect.stringContaining('A1')
      );

      expect(navigation.navigate).not.toHaveBeenCalled();
    });

  });

  // =====================================================
  // sugerirArticulos
  // =====================================================

  describe('sugerirArticulos', () => {

    test('delega en el servicio de inventario', () => {

      const sugerencias = [
        {
          codigo: '123456',
          descripcion: 'Tornillo hexagonal',
          unidad: 'UD',
        },
      ];

      InventoryService.sugerirArticulosConDetalle
        .mockReturnValue(sugerencias);

      const resultado = current.sugerirArticulos('123');

      expect(
        InventoryService.sugerirArticulosConDetalle
      ).toHaveBeenCalledWith('123');

      expect(resultado).toEqual(sugerencias);
    });

    test('sugiere ubicaciones delegando en el servicio', () => {

      InventoryService.sugerirUbicaciones
        .mockReturnValue(['LIN2-A01-Z01']);

      expect(current.sugerirUbicaciones('LIN2'))
        .toEqual(['LIN2-A01-Z01']);
      expect(InventoryService.sugerirUbicaciones)
        .toHaveBeenCalledWith('LIN2');
    });

    test('expone el detalle de un código', () => {

      InventoryService.obtenerDetalleArticulo
        .mockReturnValue({
          descripcion: 'Tornillo hexagonal',
          unidad: 'UD',
        });

      expect(
        current.obtenerDetalleArticulo('123456')
      ).toEqual({
        descripcion: 'Tornillo hexagonal',
        unidad: 'UD',
      });
    });

  });


  // =====================================================
  // abrirModalManual
  // =====================================================

  describe('abrirModalManual', () => {

    test('avisa si aún no hay ubicación y no abre el modal', async () => {
      await act(async () => {
        await current.abrirModalManual();
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Error',
        'Primero escanea una ubicación'
      );

      expect(current.mostrarManual).toBe(false);
    });

    test('abre el modal de código manual si hay ubicación', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      await act(async () => {
        await current.abrirModalManual();
      });

      expect(current.mostrarManual).toBe(true);
    });

    test('sin conexión también deja meter códigos a mano', async () => {
      /* Con la copia local del maestro la validación ya no
         necesita red, así que el bloqueo se levantó */
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      InventoryService.estaOnline.mockResolvedValue(false);

      await act(async () => {
        await current.abrirModalManual();
      });

      expect(current.mostrarManual).toBe(true);

      expect(Alert.alert).not.toHaveBeenCalledWith(
        'Sin conexión',
        expect.anything()
      );
    });

    test('avisa si la ubicación está terminada y no abre el modal', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Fin' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      await act(async () => {
        await current.abrirModalManual();
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación terminada',
        expect.stringContaining('A1')
      );

      expect(current.mostrarManual).toBe(false);
    });

  });

  // =====================================================
  // cargarUbicacion
  // =====================================================

  describe('consultar artículo', () => {

    const RESULTADO = {
      ok: true, codigo: '0800715004', existe: true, tipo: 'MRP',
      descripcion: 'TUBO', unidad: 'U', contable: true, motivo: null,
    };

    test('abre el escáner en modo consulta aunque no haya ubicación', async () => {
      InventoryService.consultarArticulo.mockResolvedValue(RESULTADO);

      expect(current.ubicacion).toBeNull();

      act(() => {
        current.abrirScannerConsulta();
      });

      expect(navigation.navigate).toHaveBeenCalledWith(
        'Scanner',
        expect.objectContaining({ tipo: 'consulta', onScan: expect.any(Function) })
      );

      const { onScan } = navigation.navigate.mock.calls[0][1];

      await act(async () => {
        await onScan({ codigo: '0800715004' });
      });

      expect(InventoryService.consultarArticulo).toHaveBeenCalledWith('0800715004');
      expect(current.consulta).toEqual(RESULTADO);
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    test('no toca nada del conteo', async () => {
      InventoryService.consultarArticulo.mockResolvedValue(RESULTADO);

      await act(async () => {
        await current.onManualConsulta('0800715004');
      });

      expect(InventoryService.guardarMovimiento).not.toHaveBeenCalled();
      expect(current.articuloTemp).toBeNull();
      expect(current.mostrarCantidad).toBe(false);
      expect(current.ultimosArticulos).toEqual([]);
    });

    test('a mano: se cierra si se ha consultado; sin copia se queda abierto', async () => {
      act(() => {
        current.abrirModalManualConsulta();
      });
      expect(current.mostrarManualConsulta).toBe(true);

      InventoryService.consultarArticulo.mockResolvedValueOnce({
        ok: false, titulo: 'Sin copia de maestros', mensaje: 'Conéctate…',
      });

      let resultado;
      await act(async () => {
        resultado = await current.onManualConsulta('X');
      });

      expect(resultado).toBe(false);
      expect(current.mostrarManualConsulta).toBe(true);
      expect(Alert.alert).toHaveBeenCalledWith('Sin copia de maestros', 'Conéctate…');

      InventoryService.consultarArticulo.mockResolvedValueOnce(RESULTADO);

      await act(async () => {
        resultado = await current.onManualConsulta('0800715004');
      });

      expect(resultado).toBe(true);
      expect(current.mostrarManualConsulta).toBe(false);
      expect(current.consulta).toEqual(RESULTADO);
    });

    test('consultar otro cierra la ficha y vuelve al escáner; cerrar la quita', async () => {
      InventoryService.consultarArticulo.mockResolvedValue(RESULTADO);

      await act(async () => {
        await current.onManualConsulta('0800715004');
      });

      act(() => {
        current.consultarOtro();
      });

      expect(current.consulta).toBeNull();
      expect(navigation.navigate).toHaveBeenCalledWith(
        'Scanner',
        expect.objectContaining({ tipo: 'consulta' })
      );

      await act(async () => {
        await current.onManualConsulta('0800715004');
      });
      act(() => {
        current.cerrarConsulta();
      });
      expect(current.consulta).toBeNull();
    });

  });

  describe('planos', () => {

    test('sin ubicación avisa y no abre los planos', () => {
      act(() => {
        current.abrirPlanos();
      });

      expect(Alert.alert).toHaveBeenCalledWith('Error', 'Primero escanea una ubicación');
      expect(current.mostrarPlanos).toBe(false);
      expect(current.planosInicio).toEqual([]);
    });

    test('con ubicación abre los planos en la carpeta de la ubicación', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { ubicacion: 'CARP-A01-Z05', stat: null },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'CARP-A01-Z05');
      });

      expect(current.planosInicio).toEqual(['CARP', 'A01', 'Z05']);

      act(() => {
        current.abrirPlanos();
      });
      expect(current.mostrarPlanos).toBe(true);

      act(() => {
        current.cerrarPlanos();
      });
      expect(current.mostrarPlanos).toBe(false);
    });

  });

  describe('cargarUbicacion', () => {

    test('guarda la ubicación y devuelve sus artículos si es válida', async () => {
      const articulos = [
        { ubicacion: 'A1', articulo: '123456', cantidad: 5 },
      ];

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue(articulos);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      expect(current.ubicacion).toBe('A1');
      expect(InventoryService.validarUbicacion)
        .toHaveBeenCalledWith('A1');
      expect(InventoryService.cargarUbicacion)
        .toHaveBeenCalledWith('A1');
    });

    test('no carga la ubicación y avisa si no existe en el maestro', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: false,
        titulo: 'Ubicación no encontrada',
        mensaje: 'El código LIN2-A99-Z99 no existe en el maestro',
      });

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          'LIN2-A99-Z99'
        );
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación no encontrada',
        'El código LIN2-A99-Z99 no existe en el maestro'
      );

      expect(current.ubicacion).toBeNull();
      expect(InventoryService.cargarUbicacion).not.toHaveBeenCalled();
    });

    test('normaliza el código antes de validar y de guardarlo', async () => {

      /* Al teclearlo es fácil dejar espacios o escribirlo en
         minúsculas, y los códigos del maestro son siempre
         `SECCION-AREA-SUBZONA` en mayúsculas. */

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'LIN2', area: 'A01', subzona: 'Z01' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          '  lin2-a01-z01  '
        );
      });

      expect(InventoryService.validarUbicacion)
        .toHaveBeenCalledWith('LIN2-A01-Z01');

      expect(InventoryService.cargarUbicacion)
        .toHaveBeenCalledWith('LIN2-A01-Z01');

      /* Lo que se muestra y se guarda también va normalizado */
      expect(current.ubicacion).toBe('LIN2-A01-Z01');
    });

    test('no deja dos formas del mismo código en el estado', async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'LIN2', area: 'A01', subzona: 'Z01' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          'LIN2-A01-Z01'
        );
      });

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          'lin2-a01-z01'
        );
      });

      expect(current.ubicacion).toBe('LIN2-A01-Z01');
    });

  });


  // =====================================================
  // Entrada manual de ubicación
  // =====================================================

  describe('onManualUbicacion', () => {

    beforeEach(() => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'LIN2', area: 'A01', subzona: 'Z01' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);
    });

    test('abre el modal sin exigir ubicación previa', async () => {

      expect(current.ubicacion).toBeNull();

      await act(async () => {
        await current.abrirModalManualUbicacion();
      });

      expect(current.mostrarManualUbicacion).toBe(true);
    });

    test('acepta el código tecleado y devuelve true', async () => {

      await act(async () => {
        await current.abrirModalManualUbicacion();
      });

      let valida;

      await act(async () => {
        valida = await current.onManualUbicacion(
          'LIN2-A01-Z01'
        );
      });

      expect(valida).toBe(true);
      expect(current.ubicacion).toBe('LIN2-A01-Z01');
    });

    test('normaliza el código tecleado', async () => {

      await act(async () => {
        await current.onManualUbicacion(
          ' lin2-a01-z01 '
        );
      });

      expect(InventoryService.validarUbicacion)
        .toHaveBeenCalledWith('LIN2-A01-Z01');

      expect(current.ubicacion).toBe('LIN2-A01-Z01');
    });

    test('devuelve false y avisa si el código no existe', async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: false,
        titulo: 'Ubicación no encontrada',
        mensaje: 'El código LIN2-A99-Z99 no está en la copia local del maestro',
      });

      let valida;

      await act(async () => {
        valida = await current.onManualUbicacion(
          'LIN2-A99-Z99'
        );
      });

      /* `false` es lo que mantiene el modal abierto */
      expect(valida).toBe(false);

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación no encontrada',
        expect.stringContaining('LIN2-A99-Z99')
      );

      expect(current.ubicacion).toBeNull();
    });

    test('bloquea otra ubicación y conserva la anterior', async () => {

      await act(async () => {
        await current.onManualUbicacion(
          'LIN2-A01-Z01'
        );
      });

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(false);

      let valida;

      await act(async () => {
        valida = await current.onManualUbicacion(
          'LIN2-A99-Z99'
        );
      });

      expect(valida).toBe(false);

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación activa',
        expect.stringContaining('LIN2-A01-Z01')
      );

      /* La que estaba sigue puesta */
      expect(current.ubicacion).toBe('LIN2-A01-Z01');
      expect(current.ubicacionActiva).toBe('LIN2-A01-Z01');
    });

    test('funciona sin conexión', async () => {

      InventoryService.estaOnline.mockResolvedValue(false);

      await act(async () => {
        await current.abrirModalManualUbicacion();
      });

      expect(current.mostrarManualUbicacion).toBe(true);
    });

  });

  // =====================================================
  // Ubicación activa del dispositivo
  // =====================================================

  describe('ubicación activa del dispositivo', () => {

    const ACTIVA = 'LIN2-A01-Z01';

    test('restaura la activa y bloquea otra si la nube la mantiene abierta', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(false);

      await remontar();

      expect(current.ubicacion).toBe(ACTIVA);
      expect(current.ubicacionActiva).toBe(ACTIVA);
      expect(current.cargandoUbicacionActiva).toBe(false);

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: {
          seccion: 'LIN2',
          area: 'A02',
          subzona: 'Z02',
        },
      });

      let valida;

      await act(async () => {
        valida = await current.procesarEscaneo(
          'ubicacion',
          'LIN2-A02-Z02'
        );
      });

      expect(valida).toBe(false);

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación activa',
        expect.stringContaining(ACTIVA)
      );

      /* No se valida ni se guarda la nueva */
      expect(InventoryService.validarUbicacion)
        .not.toHaveBeenCalled();
      expect(ubicacionActivaService.guardar)
        .not.toHaveBeenCalled();

      expect(current.ubicacion).toBe(ACTIVA);
      expect(current.ubicacionActiva).toBe(ACTIVA);

    });

    test('deja cambiar de ubicación si en la activa no se ha contado nada', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(false);

      await remontar();

      InventoryService.tieneArticulosContados
        .mockResolvedValue(false);

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { ubicacion: 'LIN2-A02-Z02', stat: null },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);

      let valida;

      await act(async () => {
        valida = await current.procesarEscaneo('ubicacion', 'LIN2-A02-Z02');
      });

      expect(valida).toBe(true);
      expect(InventoryService.tieneArticulosContados)
        .toHaveBeenCalledWith(ACTIVA);
      expect(Alert.alert).not.toHaveBeenCalledWith(
        'Ubicación activa',
        expect.anything()
      );
      expect(ubicacionActivaService.limpiarSiCoincide)
        .toHaveBeenCalledWith(ACTIVA);
      expect(ubicacionActivaService.guardar)
        .toHaveBeenCalledWith('LIN2-A02-Z02');
      expect(current.ubicacion).toBe('LIN2-A02-Z02');
      expect(current.ubicacionActiva).toBe('LIN2-A02-Z02');

    });

    test('si no se puede leer el CSV de la activa, mantiene el bloqueo', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(false);

      await remontar();

      InventoryService.tieneArticulosContados
        .mockRejectedValue(new Error('disco'));

      let valida;

      await act(async () => {
        valida = await current.procesarEscaneo('ubicacion', 'LIN2-A02-Z02');
      });

      expect(valida).toBe(false);
      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación activa',
        expect.stringContaining(ACTIVA)
      );
      expect(current.ubicacionActiva).toBe(ACTIVA);

    });

    test('libera la activa si la nube ya la da por terminada', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(true);

      await remontar();

      expect(current.ubicacion).toBeNull();
      expect(current.ubicacionActiva).toBeNull();
      expect(ubicacionActivaService.limpiarSiCoincide)
        .toHaveBeenCalledWith(ACTIVA);

    });

    test('mantiene el bloqueo si no se puede consultar el estado', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockRejectedValue(new Error('fallo'));

      await remontar();

      expect(current.ubicacion).toBe(ACTIVA);
      expect(current.ubicacionActiva).toBe(ACTIVA);
      expect(ubicacionActivaService.limpiarSiCoincide)
        .not.toHaveBeenCalled();

    });

    test('permite volver a cargar la misma ubicación activa', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(false);

      await remontar();

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: {
          seccion: 'LIN2',
          area: 'A01',
          subzona: 'Z01',
        },
      });

      InventoryService.cargarUbicacion
        .mockResolvedValue([]);

      let valida;

      await act(async () => {
        valida = await current.procesarEscaneo(
          'ubicacion',
          ACTIVA
        );
      });

      expect(valida).toBe(true);
      expect(InventoryService.validarUbicacion)
        .toHaveBeenCalledWith(ACTIVA);
      expect(current.ubicacion).toBe(ACTIVA);
      expect(current.ubicacionActiva).toBe(ACTIVA);

    });

    test('permite otra ubicación si la activa pasó a Fin', async () => {

      ubicacionActivaService.obtener
        .mockResolvedValue(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);

      await remontar();

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: {
          seccion: 'LIN2',
          area: 'A02',
          subzona: 'Z02',
        },
      });

      InventoryService.cargarUbicacion
        .mockResolvedValue([]);

      let valida;

      await act(async () => {
        valida = await current.procesarEscaneo(
          'ubicacion',
          'LIN2-A02-Z02'
        );
      });

      expect(valida).toBe(true);
      expect(ubicacionActivaService.limpiarSiCoincide)
        .toHaveBeenCalledWith(ACTIVA);
      expect(current.ubicacion).toBe('LIN2-A02-Z02');
      expect(current.ubicacionActiva).toBe('LIN2-A02-Z02');

    });

    test('guarda una ubicación nueva como activa', async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: {
          seccion: 'LIN2',
          area: 'A01',
          subzona: 'Z01',
        },
      });

      InventoryService.cargarUbicacion
        .mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          ACTIVA
        );
      });

      expect(ubicacionActivaService.guardar)
        .toHaveBeenCalledWith(ACTIVA);
      expect(current.ubicacionActiva).toBe(ACTIVA);

    });

    test('no guarda una ubicación que ya está en Fin', async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: {
          seccion: 'LIN2',
          area: 'A01',
          subzona: 'Z01',
          stat: 'Fin',
        },
      });

      InventoryService.cargarUbicacion
        .mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          ACTIVA
        );
      });

      expect(ubicacionActivaService.guardar)
        .not.toHaveBeenCalled();
      expect(ubicacionActivaService.limpiarSiCoincide)
        .toHaveBeenCalledWith(ACTIVA);
      expect(current.ubicacionActiva).toBeNull();
      expect(current.ubicacionFinalizada).toBe(true);

    });

    test('libera la activa al revalidar en foco si ya está cerrada', async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: {
          seccion: 'LIN2',
          area: 'A01',
          subzona: 'Z01',
        },
      });

      InventoryService.cargarUbicacion
        .mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo(
          'ubicacion',
          ACTIVA
        );
      });

      expect(current.ubicacionActiva).toBe(ACTIVA);

      InventoryService.estaUbicacionFinalizada
        .mockResolvedValue(true);

      const alEnfocar =
        useFocusEffect.mock.calls.at(-1)[0];

      await act(async () => {
        await alEnfocar();
      });

      expect(ubicacionActivaService.limpiarSiCoincide)
        .toHaveBeenCalledWith(ACTIVA);
      expect(current.ubicacionActiva).toBeNull();
      expect(current.ubicacionFinalizada).toBe(true);

    });

  });

  // =====================================================
  // ubicacionFinalizada
  // =====================================================

  describe('ubicacionFinalizada', () => {

    test('marca la ubicación como no finalizada si está en Inicio', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Inicio' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      expect(current.ubicacionFinalizada).toBe(false);
    });

    test('marca la ubicación como finalizada si escanea una en estado Fin', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Fin' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      expect(current.ubicacionFinalizada).toBe(true);
    });

    test('bloquea artículos si la ubicación escaneada ya está terminada', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Fin' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
      });

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación terminada',
        expect.stringContaining('A1')
      );

      expect(InventoryService.validarArticulo).not.toHaveBeenCalled();
      expect(current.articuloTemp).toBeNull();
    });

    test('revalida al volver a Home y bloquea si la ubicación pasó a Fin', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Inicio' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
      });
      InventoryService.estaUbicacionFinalizada.mockResolvedValue(true);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });
      expect(current.ubicacionFinalizada).toBe(false);

      const alEnfocar = useFocusEffect.mock.calls.at(-1)[0];
      await act(async () => {
        await alEnfocar();
      });

      expect(InventoryService.estaUbicacionFinalizada)
        .toHaveBeenCalledWith('A1');
      expect(current.ubicacionFinalizada).toBe(true);

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Ubicación terminada',
        expect.stringContaining('A1')
      );

      expect(InventoryService.validarArticulo).not.toHaveBeenCalled();
    });

  });

  // =====================================================
  // procesarArticulo (via procesarEscaneo / onManualCode)
  // =====================================================

  describe('procesarArticulo', () => {

    test('muestra alerta si el artículo no es válido', async () => {
      InventoryService.validarArticulo.mockResolvedValue({
        ok: false,
        titulo: 'Artículo no encontrado',
        mensaje: 'El código 999999 no existe en el maestro',
      });

      await act(async () => {
        await current.onManualCode('999999');
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Artículo no encontrado',
        'El código 999999 no existe en el maestro'
      );

      expect(current.articuloTemp).toBeNull();
    });

    test('rechaza un artículo genérico y no pide cantidad', async () => {
      InventoryService.validarArticulo.mockResolvedValue({
        ok: false,
        titulo: 'Artículo genérico',
        mensaje:
          'El código 555555 es un artículo genérico y no se puede contar.',
      });

      await act(async () => {
        await current.onManualCode('555555');
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Artículo genérico',
        expect.stringContaining('555555')
      );

      expect(current.articuloTemp).toBeNull();
      expect(current.mostrarCantidad).toBe(false);
    });

    test('rechaza un artículo SIC y no pide cantidad', async () => {
      InventoryService.validarArticulo.mockResolvedValue({
        ok: false,
        titulo: 'Artículo SIC',
        mensaje:
          'El código 123456 es un artículo SIC y no se puede contar.',
      });

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(Alert.alert).toHaveBeenCalledWith(
        'Artículo SIC',
        expect.stringContaining('123456')
      );

      expect(current.articuloTemp).toBeNull();
      expect(current.mostrarCantidad).toBe(false);
    });

    test('acepta un artículo válido y pide la cantidad', async () => {
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
        descripcion: 'Tornillo hexagonal',
        unidad: 'UD',
      });

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(current.articuloTemp).toBe('123456');
      expect(current.mostrarCantidad).toBe(true);
      expect(current.detalleArticulo).toEqual({
        descripcion: 'Tornillo hexagonal',
        unidad: 'UD',
      });
    });

    test('devuelve false si el artículo no existe, para que el modal siga abierto', async () => {

      InventoryService.validarArticulo.mockResolvedValue({
        ok: false,
        titulo: 'Artículo no encontrado',
        mensaje: 'El código 999999 no existe en el maestro',
      });

      let aceptado;

      await act(async () => {
        aceptado = await current.onManualCode('999999');
      });

      expect(aceptado).toBe(false);
    });

    test('devuelve true si el artículo se acepta', async () => {

      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
      });

      let aceptado;

      await act(async () => {
        aceptado = await current.onManualCode('123456');
      });

      expect(aceptado).toBe(true);
    });

    test('devuelve true con la ubicación terminada, porque no hay nada que corregir', async () => {

      /* Con la ubicación cerrada no se puede añadir nada. El
         código tecleado puede estar bien, así que el modal
         debe cerrarse en lugar de quedarse abierto pidiendo
         una corrección que no serviría. */

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1', stat: 'Fin' },
      });

      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      expect(current.ubicacionFinalizada).toBe(true);

      let aceptado;

      await act(async () => {
        aceptado = await current.onManualCode('123456');
      });

      expect(aceptado).toBe(true);
    });

  });

  // =====================================================
  // confirmarCantidad
  // =====================================================

  describe('confirmarCantidad', () => {

    test('al sumar con decimales redondea el total', async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { ubicacion: 'A1', stat: null },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        descripcion: 'CABLE',
        unidad: 'M',
      });
      InventoryService.obtenerCantidadGuardada.mockResolvedValue(0.1);
      InventoryService.crearMovimiento.mockImplementation((ubicacion, articulo, cantidad) => ({
        ubicacion, articulo, cantidad,
      }));
      InventoryService.guardarMovimiento.mockResolvedValue({ pendiente: false });

      await act(async () => {
        await current.procesarEscaneo('articulo', 'CAB1');
      });
      act(() => {
        current.elegirSumar();
      });
      await act(async () => {
        await current.confirmarCantidad(0.2);
      });

      expect(InventoryService.crearMovimiento)
        .toHaveBeenCalledWith('A1', 'CAB1', 0.3);
    });


    test('guarda el movimiento, actualiza últimos y limpia', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
      });
      InventoryService.crearMovimiento.mockImplementation(
        (ubicacion, articulo, cantidad) => ({
          ubicacion,
          articulo,
          cantidad,
        })
      );
      InventoryService.guardarMovimiento.mockResolvedValue({
        pendiente: false,
      });

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      await act(async () => {
        await current.procesarEscaneo('articulo', '123456');
      });

      await act(async () => {
        await current.confirmarCantidad(5);
      });

      expect(InventoryService.guardarMovimiento)
        .toHaveBeenCalledWith(
          {
            ubicacion: 'A1',
            articulo: '123456',
            cantidad: 5,
          },
          {
            provisionalArticulo: false,
            ubicacionProvisional: false,
          }
        );

      expect(current.ultimosArticulos).toEqual([
        {
          ubicacion: 'A1',
          articulo: '123456',
          cantidad: 5,
          descripcion: '',
          unidad: '',
          pendiente: false,
        },
      ]);

      expect(current.articuloTemp).toBeNull();
      expect(current.mostrarCantidad).toBe(false);
    });

    test('marca el artículo como pendiente si no se pudo sincronizar', async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        provisional: true,
        articulo: null,
      });
      InventoryService.crearMovimiento.mockImplementation(
        (ubicacion, articulo, cantidad) => ({
          ubicacion,
          articulo,
          cantidad,
        })
      );
      InventoryService.guardarMovimiento.mockResolvedValue({
        pendiente: true,
      });

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      await act(async () => {
        await current.procesarEscaneo('articulo', '123456');
      });

      expect(current.articuloSinValidar).toBe(true);

      await act(async () => {
        await current.confirmarCantidad(2);
      });

      expect(InventoryService.guardarMovimiento)
        .toHaveBeenCalledWith(
          expect.anything(),
          {
            provisionalArticulo: true,
            ubicacionProvisional: false,
          }
        );

      expect(current.ultimosArticulos).toEqual([
        {
          ubicacion: 'A1',
          articulo: '123456',
          cantidad: 2,
          descripcion: '',
          unidad: '',
          pendiente: true,
        },
      ]);
    });

  });


  // =====================================================
  // descartarArticulo
  // =====================================================

  describe('descartarArticulo', () => {

    const prepararArticulo = async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
      });

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

      await act(async () => {
        await current.procesarEscaneo('articulo', '123456');
      });

    };

    test('cierra el modal y limpia el artículo pendiente', async () => {

      await prepararArticulo();

      expect(current.mostrarCantidad).toBe(true);
      expect(current.articuloTemp).toBe('123456');

      await act(async () => {
        current.descartarArticulo();
      });

      expect(current.mostrarCantidad).toBe(false);
      expect(current.articuloTemp).toBeNull();

    });

    test('volver a escanear el mismo código lo admite de nuevo', async () => {

      await prepararArticulo();

      await act(async () => {
        current.descartarArticulo();
      });

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(current.articuloTemp).toBe('123456');
      expect(current.mostrarCantidad).toBe(true);

    });

  });


  // =====================================================
  // ARTÍCULO YA CONTADO (SUMAR / SOBRESCRIBIR / CANCELAR)
  // =====================================================

  describe('artículo ya contado', () => {

    const prepararUbicacion = async () => {

      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { seccion: 'A', area: '1', subzona: '1' },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        articulo: { item: '123456', tipo: 'Normal' },
      });
      InventoryService.crearMovimiento.mockImplementation(
        (ubicacion, articulo, cantidad) => ({
          ubicacion,
          articulo,
          cantidad,
        })
      );
      InventoryService.guardarMovimiento.mockResolvedValue({
        pendiente: false,
      });

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'A1');
      });

    };

    /* El aviso ya no es un Alert nativo: abre el modal propio
       (`mostrarExistente`), así que las opciones se eligen
       llamando a las acciones del hook. */

    test('avisa con el modal y guarda la cantidad existente', async () => {

      await prepararUbicacion();
      InventoryService.obtenerCantidadGuardada
        .mockResolvedValue(5);

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(current.mostrarExistente).toBe(true);
      expect(current.cantidadExistente).toBe(5);

      /* No es un Alert ni pide cantidad todavía */
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(current.mostrarCantidad).toBe(false);

    });

    test('sumar abre el modal de cantidad y suma a lo existente', async () => {

      await prepararUbicacion();
      InventoryService.obtenerCantidadGuardada
        .mockResolvedValue(5);

      await act(async () => {
        await current.onManualCode('123456');
      });

      act(() => {
        current.elegirSumar();
      });

      expect(current.mostrarExistente).toBe(false);
      expect(current.mostrarCantidad).toBe(true);

      await act(async () => {
        await current.confirmarCantidad(3);
      });

      expect(InventoryService.guardarMovimiento)
        .toHaveBeenCalledWith(
          {
            ubicacion: 'A1',
            articulo: '123456',
            cantidad: 8,
          },
          expect.any(Object)
        );

    });

    test('sobrescribir guarda solo la cantidad tecleada', async () => {

      await prepararUbicacion();
      InventoryService.obtenerCantidadGuardada
        .mockResolvedValue(5);

      await act(async () => {
        await current.onManualCode('123456');
      });

      act(() => {
        current.elegirSobrescribir();
      });

      await act(async () => {
        await current.confirmarCantidad(3);
      });

      expect(InventoryService.guardarMovimiento)
        .toHaveBeenCalledWith(
          {
            ubicacion: 'A1',
            articulo: '123456',
            cantidad: 3,
          },
          expect.any(Object)
        );

    });

    test('cancelar cierra el modal y no guarda nada', async () => {

      await prepararUbicacion();
      InventoryService.obtenerCantidadGuardada
        .mockResolvedValue(5);

      await act(async () => {
        await current.onManualCode('123456');
      });

      act(() => {
        current.cancelarExistente();
      });

      expect(current.mostrarExistente).toBe(false);
      expect(current.mostrarCantidad).toBe(false);
      expect(current.articuloTemp).toBeNull();

      expect(
        InventoryService.guardarMovimiento
      ).not.toHaveBeenCalled();

    });

    test('un artículo nuevo no avisa y abre el modal directamente', async () => {

      await prepararUbicacion();
      InventoryService.obtenerCantidadGuardada
        .mockResolvedValue(null);

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(current.mostrarExistente).toBe(false);
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(current.mostrarCantidad).toBe(true);

    });

  });


  // =====================================================
  // UBICACIÓN EN RECUENTO
  // =====================================================

  describe('ubicación en recuento', () => {

    const pulsar = (texto) => {
      Alert.alert.mockImplementation((titulo, mensaje, botones) => {
        botones?.find((b) => b.text === texto)?.onPress?.();
      });
    };

    const avisoRecuento = () =>
      Alert.alert.mock.calls.filter((c) => c[0] === 'Ubicación en recuento');

    beforeEach(() => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { ubicacion: 'LIN2-A01-Z01', stat: null },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        descripcion: '',
        unidad: 'U',
      });
    });

    test('al escanear una ubicación que cuenta otra matrícula, avisa con su número', async () => {
      InventoryService.otrosOperariosEnUbicacion.mockResolvedValue(['27']);
      pulsar('Contar igualmente');

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      expect(avisoRecuento()).toHaveLength(1);
      expect(avisoRecuento()[0][1]).toBe(
        'LIN2-A01-Z01 ya la está contando la matrícula 27. ¿Seguro que quieres contarla?'
      );
      expect(current.ubicacion).toBe('LIN2-A01-Z01');
    });

    test('con varias matrículas las enumera', async () => {
      InventoryService.otrosOperariosEnUbicacion.mockResolvedValue(['27', '31']);
      pulsar('Contar igualmente');

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      expect(avisoRecuento()[0][1]).toContain('las matrículas 27, 31');
    });

    test('si cancela no carga la ubicación y cierra la entrada manual', async () => {
      InventoryService.otrosOperariosEnUbicacion.mockResolvedValue(['27']);
      pulsar('Cancelar');

      let devuelto;
      await act(async () => {
        devuelto = await current.onManualUbicacion('LIN2-A01-Z01');
      });

      expect(devuelto).toBe(true);
      expect(current.ubicacion).toBeNull();
      expect(ubicacionActivaService.guardar).not.toHaveBeenCalled();
      expect(InventoryService.cargarUbicacion).not.toHaveBeenCalled();
    });

    test('sin otras matrículas no avisa', async () => {
      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      expect(InventoryService.otrosOperariosEnUbicacion)
        .toHaveBeenCalledWith('LIN2-A01-Z01');
      expect(avisoRecuento()).toHaveLength(0);
      expect(current.ubicacion).toBe('LIN2-A01-Z01');
    });

    test('volver a escanear la ubicación activa no consulta', async () => {
      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      InventoryService.otrosOperariosEnUbicacion.mockClear();

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      expect(InventoryService.otrosOperariosEnUbicacion).not.toHaveBeenCalled();
    });

    test('en el primer artículo avisa si ha aparecido otra matrícula', async () => {
      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      InventoryService.tieneArticulosContados.mockResolvedValue(false);
      InventoryService.otrosOperariosEnUbicacion.mockResolvedValue(['27']);
      pulsar('Contar igualmente');

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(avisoRecuento()).toHaveLength(1);
      expect(current.mostrarCantidad).toBe(true);
    });

    test('en el primer artículo no repite la matrícula ya aceptada', async () => {
      InventoryService.otrosOperariosEnUbicacion.mockResolvedValue(['27']);
      pulsar('Contar igualmente');

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      InventoryService.tieneArticulosContados.mockResolvedValue(false);

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(avisoRecuento()).toHaveLength(1);
      expect(current.mostrarCantidad).toBe(true);
    });

    test('si cancela en el primer artículo no pide la cantidad', async () => {
      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      InventoryService.tieneArticulosContados.mockResolvedValue(false);
      InventoryService.otrosOperariosEnUbicacion.mockResolvedValue(['27']);
      pulsar('Cancelar');

      let devuelto;
      await act(async () => {
        devuelto = await current.onManualCode('123456');
      });

      expect(devuelto).toBe(true);
      expect(current.mostrarCantidad).toBe(false);
      expect(current.articuloTemp).toBeNull();
    });

    test('con artículos ya contados no consulta al escanear un artículo', async () => {
      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });

      InventoryService.otrosOperariosEnUbicacion.mockClear();

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(InventoryService.otrosOperariosEnUbicacion).not.toHaveBeenCalled();
    });

  });

  describe('artículo VACIA', () => {

    const titulos = () => Alert.alert.mock.calls.map((c) => c[0]);

    beforeEach(async () => {
      InventoryService.validarUbicacion.mockResolvedValue({
        ok: true,
        ubicacion: { ubicacion: 'LIN2-A01-Z01', stat: null },
      });
      InventoryService.cargarUbicacion.mockResolvedValue([]);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        descripcion: 'UBICACION VACIA',
        unidad: 'U',
      });
      InventoryService.crearMovimiento.mockImplementation(
        (ubicacion, articulo, cantidad) => ({ ubicacion, articulo, cantidad })
      );
      InventoryService.guardarMovimiento.mockResolvedValue({ pendiente: false });

      await act(async () => {
        await current.procesarEscaneo('ubicacion', 'LIN2-A01-Z01');
      });
      Alert.alert.mockClear();
    });

    test('en una ubicación sin nada se guarda con 0 sin pedir cantidad', async () => {
      InventoryService.tieneArticulosContados.mockResolvedValue(false);

      await act(async () => {
        await current.onManualCode('VACIA');
      });

      expect(current.mostrarCantidad).toBe(false);
      expect(InventoryService.guardarMovimiento).toHaveBeenCalledWith(
        { ubicacion: 'LIN2-A01-Z01', articulo: 'VACIA', cantidad: 0 },
        expect.anything()
      );
      expect(current.ultimosArticulos[0]).toMatchObject({
        articulo: 'VACIA',
        cantidad: 0,
      });
    });

    test('en minúsculas se trata igual', async () => {
      InventoryService.tieneArticulosContados.mockResolvedValue(false);

      await act(async () => {
        await current.onManualCode(' vacia ');
      });

      expect(InventoryService.validarArticulo)
        .toHaveBeenCalledWith('VACIA', 'LIN2-A01-Z01');
      expect(InventoryService.guardarMovimiento).toHaveBeenCalledWith(
        expect.objectContaining({ articulo: 'VACIA', cantidad: 0 }),
        expect.anything()
      );
    });

    test('con artículos ya contados avisa y no guarda', async () => {
      InventoryService.tieneArticulosContados.mockResolvedValue(true);

      await act(async () => {
        await current.onManualCode('VACIA');
      });

      expect(titulos()).toContain('Ubicación con artículos');
      expect(InventoryService.guardarMovimiento).not.toHaveBeenCalled();
      expect(current.mostrarCantidad).toBe(false);
    });

    test('repetido avisa de que ya está marcada y no guarda', async () => {
      InventoryService.tieneArticulosContados.mockResolvedValue(true);
      InventoryService.estaMarcadaVacia.mockResolvedValue(true);

      await act(async () => {
        await current.onManualCode('VACIA');
      });

      expect(titulos()).toContain('Ya está marcada como vacía');
      expect(InventoryService.guardarMovimiento).not.toHaveBeenCalled();
      expect(current.mostrarExistente).toBe(false);
    });

    test('otro artículo en una ubicación marcada como vacía avisa y no pide cantidad', async () => {
      InventoryService.tieneArticulosContados.mockResolvedValue(true);
      InventoryService.estaMarcadaVacia.mockResolvedValue(true);
      InventoryService.validarArticulo.mockResolvedValue({
        ok: true,
        descripcion: 'TORNILLO',
        unidad: 'U',
      });

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(titulos()).toContain('Ubicación marcada como vacía');
      expect(current.mostrarCantidad).toBe(false);
      expect(InventoryService.guardarMovimiento).not.toHaveBeenCalled();
    });

    test('un artículo normal en una ubicación con artículos sigue pidiendo cantidad', async () => {
      InventoryService.tieneArticulosContados.mockResolvedValue(true);

      await act(async () => {
        await current.onManualCode('123456');
      });

      expect(current.mostrarCantidad).toBe(true);
    });

  });

});
