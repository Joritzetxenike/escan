import React from 'react';
import { create, act } from 'react-test-renderer';
import { Text, TouchableOpacity, Alert } from 'react-native';

import ListaScreen from '../../src/screens/ListaScreen';
import ManualCodeModal from '../../src/components/ManualCodeModal';
import InventoryService from '../../src/services/InventoryService';
import ubicacionActivaService from '../../src/services/ubicacionActivaService';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useFocusEffect, useNavigation } from '@react-navigation/native';


// =====================================================
// MOCKS
// =====================================================

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///test/',
  readDirectoryAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  shareAsync: jest.fn(),
}));

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  useNavigation: jest.fn(),
}));

jest.mock('@expo/vector-icons', () => ({
  MaterialIcons: () => null,
}));

jest.mock('../../src/components/EstadoBanner', () => () => null);

/* La pantalla real abre el CSV desde el modal: aquí el modal
   solo expone botones que llaman a los handlers con su
   `titulo` (el nombre del CSV), que es lo que se prueba. */

jest.mock('../../src/components/ArticulosModal', () => {
  const React = require('react');
  const { TouchableOpacity } = require('react-native');

  return ({
    onTerminar,
    onExportar,
    onBorrar,
    titulo,
    onIniciarEdicion,
    onChangeValor,
    onGuardarEdicion,
  }) => (
    <>
      {onTerminar && (
        <TouchableOpacity
          testID="terminar-ubicacion"
          onPress={() => onTerminar(titulo)}
        />
      )}
      {onExportar && (
        <TouchableOpacity
          testID="exportar-csv"
          onPress={() => onExportar(titulo)}
        />
      )}
      {onBorrar && (
        <TouchableOpacity
          testID="borrar-csv"
          onPress={() => onBorrar(titulo)}
        />
      )}
      {onIniciarEdicion && (
        <TouchableOpacity
          testID="editar-0"
          onPress={() => onIniciarEdicion(0)}
        />
      )}
      {onChangeValor && (
        <TouchableOpacity
          testID="cambiar-valor-9"
          onPress={() => onChangeValor('9')}
        />
      )}
      {onChangeValor && (
        <TouchableOpacity
          testID="cambiar-valor-invalido"
          onPress={() => onChangeValor('abc')}
        />
      )}
      {onGuardarEdicion && (
        <TouchableOpacity
          testID="guardar-0"
          onPress={() => onGuardarEdicion(0)}
        />
      )}
    </>
  );
});

jest.mock('../../src/services/InventoryService', () => ({
  estaUbicacionFinalizada: jest.fn(),
  finalizarUbicacion: jest.fn(),
  eliminarMovimiento: jest.fn(),
  actualizarMovimiento: jest.fn(),
  completarDetalle: jest.fn((articulos) => articulos),
  sugerirUbicaciones: jest.fn(() => []),
}));

jest.mock('../../src/services/ubicacionActivaService', () => ({
  limpiarSiCoincide: jest.fn(),
}));


// =====================================================
// TEST
// =====================================================

describe('ListaScreen', () => {

  const CSV = '50100-111-Z101.csv';
  const UBICACION = '50100-111-Z101';

  const navegar = jest.fn();

  let renderer;

  beforeEach(() => {

    jest.clearAllMocks();

    /* Por defecto se acepta la confirmación de Terminar
       ubicación; el resto de avisos no pulsan nada. */
    jest.spyOn(Alert, 'alert').mockImplementation((titulo, mensaje, botones) => {
      botones?.find((boton) => boton.text === 'Terminar')?.onPress?.();
    });

    jest.spyOn(console, 'error').mockImplementation(() => {});

    useNavigation.mockReturnValue({ navigate: navegar });

    FileSystem.readDirectoryAsync.mockResolvedValue([CSV]);

    FileSystem.getInfoAsync.mockResolvedValue({ exists: true });

    FileSystem.readAsStringAsync.mockResolvedValue(`${UBICACION},123456,5`);

    Sharing.shareAsync.mockResolvedValue(undefined);

    InventoryService.finalizarUbicacion.mockResolvedValue({
      pendiente: false,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const montar = async () => {

    await act(async () => {
      renderer = create(<ListaScreen />);
    });

    /* Los CSV se cargan al enfocar la pantalla */

    const alEnfocar = useFocusEffect.mock.calls.at(-1)[0];

    await act(async () => {
      await alEnfocar();
    });
  };

  /* Abre el CSV tocando su nombre en la lista. */

  const abrirPorNombre = async () => {
    await act(async () => {
      const textos = renderer.root.findAllByType(Text);
      const match = textos.find((t) => t.props.children === CSV);

      let nodo = match.parent;
      while (nodo && typeof nodo.props?.onPress !== 'function') {
        nodo = nodo.parent;
      }

      await nodo.props.onPress();
    });
  };

  const presionar = async (testID) => {
    await act(async () => {
      await renderer.root.findByProps({ testID }).props.onPress();
    });
  };

  const onScan = () => {
    const llamada = navegar.mock.calls.find((c) => c[0] === 'Scanner');
    return llamada[1].onScan;
  };


  // =====================================================
  // TERMINAR UBICACIÓN
  // =====================================================

  /* El mock del modal guarda lo que devuelve onTerminar */
  const terminar = async () => {
    let devuelto;
    await act(async () => {
      devuelto = await renderer.root
        .findByProps({ testID: 'terminar-ubicacion' })
        .props.onPress();
    });
    return devuelto;
  };

  it('pide confirmación, termina la ubicación y no comparte', async () => {

    await montar();
    await abrirPorNombre();
    const devuelto = await terminar();

    expect(Alert.alert).toHaveBeenCalledWith(
      `¿Terminar ${UBICACION}?`,
      expect.stringContaining('Ya no se podrán añadir ni corregir'),
      expect.arrayContaining([
        expect.objectContaining({ text: 'Cancelar' }),
        expect.objectContaining({ text: 'Terminar' }),
      ]),
      expect.objectContaining({ cancelable: true })
    );

    expect(InventoryService.finalizarUbicacion)
      .toHaveBeenCalledWith(UBICACION);
    expect(ubicacionActivaService.limpiarSiCoincide)
      .toHaveBeenCalledWith(UBICACION);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Ubicación terminada',
      expect.stringContaining(UBICACION)
    );
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
    expect(devuelto).toBe(true);
  });

  it('si se cancela la confirmación, no termina', async () => {

    Alert.alert.mockImplementation((titulo, mensaje, botones) => {
      botones?.find((boton) => boton.text === 'Cancelar')?.onPress?.();
    });

    await montar();
    await abrirPorNombre();
    const devuelto = await terminar();

    expect(InventoryService.finalizarUbicacion).not.toHaveBeenCalled();
    expect(ubicacionActivaService.limpiarSiCoincide).not.toHaveBeenCalled();
    expect(devuelto).toBe(false);
  });

  it('sin conexión queda pendiente y cuenta como terminada', async () => {

    InventoryService.finalizarUbicacion
      .mockResolvedValue({ pendiente: true });

    await montar();
    await abrirPorNombre();
    const devuelto = await terminar();

    expect(Alert.alert).toHaveBeenCalledWith(
      'Sin conexión',
      expect.stringContaining(UBICACION)
    );
    expect(ubicacionActivaService.limpiarSiCoincide)
      .toHaveBeenCalledWith(UBICACION);
    expect(devuelto).toBe(true);
  });

  it('si no se puede terminar, avisa y no libera la ubicación activa', async () => {

    InventoryService.finalizarUbicacion
      .mockRejectedValue(new Error('fallo'));

    await montar();
    await abrirPorNombre();
    const devuelto = await terminar();

    expect(Alert.alert).toHaveBeenCalledWith(
      'Aviso',
      expect.any(String)
    );
    expect(ubicacionActivaService.limpiarSiCoincide).not.toHaveBeenCalled();
    expect(devuelto).toBe(false);
  });


  // =====================================================
  // EXPORTAR: SOLO COMPARTE
  // =====================================================

  it('exportar solo comparte el CSV, sin terminar nada', async () => {

    await montar();
    await abrirPorNombre();
    await presionar('exportar-csv');

    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      `file:///test/${CSV}`,
      expect.objectContaining({ mimeType: 'text/csv' })
    );
    expect(InventoryService.finalizarUbicacion).not.toHaveBeenCalled();
    expect(InventoryService.estaUbicacionFinalizada).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('avisa si no se puede compartir', async () => {

    Sharing.shareAsync.mockRejectedValue(new Error('sin app'));

    await montar();
    await abrirPorNombre();
    await presionar('exportar-csv');

    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'No se pudo exportar el CSV'
    );
  });


  // =====================================================
  // ESCANEAR UBICACIÓN
  // =====================================================

  it('navega al escáner de ubicación y abre el CSV escaneado', async () => {

    await montar();

    await presionar('btn-escanear-ubicacion-lista');

    expect(navegar).toHaveBeenCalledWith(
      'Scanner',
      expect.objectContaining({ tipo: 'ubicacion' })
    );

    await act(async () => {
      await onScan()({ codigo: UBICACION });
    });

    expect(FileSystem.readAsStringAsync).toHaveBeenCalledWith(
      `file:///test/${CSV}`
    );

    expect(Alert.alert).not.toHaveBeenCalledWith(
      'Sin registros',
      expect.any(String)
    );
  });


  // =====================================================
  // UBICACIÓN SIN CSV
  // =====================================================

  it('avisa si la ubicación escaneada no tiene CSV', async () => {

    FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

    await montar();

    await presionar('btn-escanear-ubicacion-lista');

    await act(async () => {
      await onScan()({ codigo: UBICACION });
    });

    expect(Alert.alert).toHaveBeenCalledWith(
      'Sin registros',
      expect.stringContaining(UBICACION)
    );

    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });


  // =====================================================
  // EDITAR CANTIDAD DESDE EL CSV
  // =====================================================

  it('edita la cantidad y la guarda en el CSV y en la base de datos', async () => {

    InventoryService.estaUbicacionFinalizada
      .mockResolvedValue(false);
    InventoryService.actualizarMovimiento
      .mockResolvedValue({ pendiente: false });

    await montar();
    await abrirPorNombre();

    await presionar('editar-0');
    await presionar('cambiar-valor-9');
    await presionar('guardar-0');

    expect(InventoryService.actualizarMovimiento)
      .toHaveBeenCalledWith({
        ubicacion: UBICACION,
        articulo: '123456',
        cantidad: 9,
      });
  });


  it('avisa y no guarda si la cantidad no es válida', async () => {

    InventoryService.estaUbicacionFinalizada
      .mockResolvedValue(false);

    await montar();
    await abrirPorNombre();

    await presionar('editar-0');
    await presionar('cambiar-valor-invalido');
    await presionar('guardar-0');

    expect(Alert.alert).toHaveBeenCalledWith(
      'Cantidad no válida',
      expect.any(String)
    );

    expect(InventoryService.actualizarMovimiento)
      .not.toHaveBeenCalled();
  });


  it('avisa y no guarda si la ubicación está terminada', async () => {

    InventoryService.estaUbicacionFinalizada
      .mockResolvedValue(true);

    await montar();
    await abrirPorNombre();

    await presionar('editar-0');
    await presionar('cambiar-valor-9');
    await presionar('guardar-0');

    expect(Alert.alert).toHaveBeenCalledWith(
      'Ubicación terminada',
      expect.stringContaining(UBICACION)
    );

    expect(InventoryService.actualizarMovimiento)
      .not.toHaveBeenCalled();
  });

  test('el modal de ubicación manual sugiere ubicaciones de la copia local', async () => {
    InventoryService.sugerirUbicaciones.mockReturnValue(['LIN2-A01-Z01']);

    await montar();

    const modal = renderer.root
      .findAllByType(ManualCodeModal)
      .find((m) => m.props.testID === 'input-ubicacion-manual-lista');

    expect(modal.props.sugerencias('LIN2')).toEqual(['LIN2-A01-Z01']);
    expect(InventoryService.sugerirUbicaciones).toHaveBeenCalledWith('LIN2');
  });

});
