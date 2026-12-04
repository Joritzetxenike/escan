import React from 'react';
import { create, act } from 'react-test-renderer';
import { Image, Linking, Text } from 'react-native';

import PlanosModal from '../../src/components/PlanosModal';
import { listarCarpeta, urlPlano } from '../../src/services/planosService';

jest.mock('../../src/services/planosService', () => ({
  listarCarpeta: jest.fn(),
  urlPlano: jest.fn(),
}));

jest.mock('@expo/vector-icons', () => ({
  MaterialIcons: (props) => {
    const React = require('react');
    const { Text } = require('react-native');
    return React.createElement(Text, null, props.name);
  },
}));

/* Árbol de prueba del bucket */
const ARBOL = {
  '': { carpetas: ['CARP'], planos: [] },
  CARP: {
    carpetas: ['A01'],
    planos: [{ nombre: 'general.pdf', ruta: 'CARP/general.pdf', tipo: 'pdf', bytes: 108915 }],
  },
  'CARP/A01': { carpetas: ['Z05'], planos: [] },
  'CARP/A01/Z05': {
    carpetas: [],
    planos: [{ nombre: 'foto.png', ruta: 'CARP/A01/Z05/foto.png', tipo: 'imagen', bytes: 21480 }],
  },
};

const listarDesdeArbol = async (segmentos) => {
  const clave = segmentos.join('/');
  const nodo = ARBOL[clave] ?? { carpetas: [], planos: [] };
  return {
    carpetas: nodo.carpetas.map((nombre) => ({ nombre, segmentos: [...segmentos, nombre] })),
    planos: nodo.planos,
  };
};

describe('PlanosModal (navegador de carpetas)', () => {

  let renderer;

  const textoDe = (nodo) => {
    const c = nodo.props.children;
    return Array.isArray(c) ? c.join('') : c;
  };

  const existeTexto = (texto) =>
    renderer.root.findAllByType(Text).some((t) => String(textoDe(t)) === texto);

  const existeTestID = (testID) =>
    renderer.root.findAllByProps({ testID }).length > 0;

  const pulsar = async (testID) => {
    await act(async () => {
      renderer.root.findByProps({ testID }).props.onPress();
      await Promise.resolve();
    });
  };

  const montar = async (props = {}) => {
    await act(async () => {
      renderer = create(
        <PlanosModal visible inicio={['CARP', 'A01', 'Z05']} onCerrar={jest.fn()} {...props} />
      );
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    listarCarpeta.mockImplementation(listarDesdeArbol);
    urlPlano.mockImplementation(async (ruta) => `https://firmada/${ruta}`);
  });

  afterEach(() => {
    Linking.openURL.mockRestore();
    act(() => {
      renderer.unmount();
    });
  });

  test('empieza en la carpeta de inicio y solo enseña esa carpeta', async () => {
    await montar();

    expect(listarCarpeta).toHaveBeenCalledTimes(1);
    expect(listarCarpeta).toHaveBeenCalledWith(['CARP', 'A01', 'Z05']);
    expect(existeTexto('Ubicación CARP-A01-Z05')).toBe(true);
    expect(existeTexto('foto.png')).toBe(true);
    expect(existeTexto('general.pdf')).toBe(false);
  });

  test('la ruta de arriba sube de nivel y se baja tocando carpetas', async () => {
    await montar();

    await pulsar('miga-CARP');
    expect(existeTexto('Sección CARP')).toBe(true);
    expect(existeTexto('general.pdf')).toBe(true);
    expect(existeTestID('carpeta-CARP/A01')).toBe(true);
    expect(existeTexto('foto.png')).toBe(false);

    await pulsar('carpeta-CARP/A01');
    expect(existeTexto('Área CARP-A01')).toBe(true);

    await pulsar('carpeta-CARP/A01/Z05');
    expect(existeTexto('foto.png')).toBe(true);

    await pulsar('miga-raiz');
    expect(existeTexto('Todas las secciones')).toBe(true);
    expect(existeTestID('carpeta-CARP')).toBe(true);
  });

  test('un PDF se abre fuera de la app', async () => {
    await montar({ inicio: ['CARP'] });

    await pulsar('plano-CARP/general.pdf');

    expect(urlPlano).toHaveBeenCalledWith('CARP/general.pdf');
    expect(Linking.openURL).toHaveBeenCalledWith('https://firmada/CARP/general.pdf');
  });

  test('una imagen se ve dentro y se vuelve a la misma carpeta', async () => {
    await montar();

    await pulsar('plano-CARP/A01/Z05/foto.png');

    const imagen = renderer.root.findByType(Image);
    expect(imagen.props.source).toEqual({ uri: 'https://firmada/CARP/A01/Z05/foto.png' });

    await pulsar('btn-abrir-navegador');
    expect(Linking.openURL).toHaveBeenCalledWith('https://firmada/CARP/A01/Z05/foto.png');

    await pulsar('btn-volver-planos');
    expect(existeTestID('plano-imagen')).toBe(false);
    expect(existeTexto('Ubicación CARP-A01-Z05')).toBe(true);
  });

  test('carpeta sin planos lo dice', async () => {
    await montar({ inicio: ['CARP', 'A01', 'Z99'] });

    expect(existeTexto(
      'No hay planos en esta carpeta. Toca la ruta de arriba para ver los del área o la sección.'
    )).toBe(true);
  });

  test('sin conexión avisa y deja reintentar', async () => {
    listarCarpeta.mockRejectedValueOnce(new Error('Necesitas conexión para ver los planos'));

    await montar();

    expect(existeTexto('Necesitas conexión para ver los planos')).toBe(true);

    await pulsar('btn-reintentar-planos');

    expect(existeTexto('foto.png')).toBe(true);
    expect(existeTestID('planos-error')).toBe(false);
  });

  test('al volver a abrir empieza otra vez en la carpeta de inicio', async () => {
    const onCerrar = jest.fn();
    await montar({ onCerrar });

    await pulsar('miga-CARP');
    expect(existeTexto('Sección CARP')).toBe(true);

    await act(async () => {
      renderer.update(<PlanosModal visible={false} inicio={['CARP', 'A01', 'Z05']} onCerrar={onCerrar} />);
    });
    await act(async () => {
      renderer.update(<PlanosModal visible inicio={['CARP', 'A01', 'Z05']} onCerrar={onCerrar} />);
      await Promise.resolve();
    });

    expect(existeTexto('Ubicación CARP-A01-Z05')).toBe(true);
  });

  test('cerrar llama a onCerrar', async () => {
    const onCerrar = jest.fn();
    await montar({ onCerrar });

    await pulsar('btn-cerrar-planos');

    expect(onCerrar).toHaveBeenCalled();
  });

});
