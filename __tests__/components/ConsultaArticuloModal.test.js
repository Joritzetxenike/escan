import React from 'react';
import { create, act } from 'react-test-renderer';
import { Text } from 'react-native';

import ConsultaArticuloModal from '../../src/components/ConsultaArticuloModal';

jest.mock('@expo/vector-icons', () => ({
  MaterialIcons: (props) => {
    const React = require('react');
    const { Text } = require('react-native');
    return React.createElement(Text, null, props.name);
  },
}));

const consulta = (extra = {}) => ({
  ok: true,
  codigo: '0800715004',
  existe: true,
  tipo: 'MRP',
  descripcion: 'TUBO 1/4X600',
  unidad: 'U',
  contable: true,
  motivo: null,
  ...extra,
});

describe('ConsultaArticuloModal', () => {

  let renderer;

  const textos = () =>
    renderer.root.findAllByType(Text).map((t) => {
      const c = t.props.children;
      return Array.isArray(c) ? c.join('') : c;
    });

  const existeTestID = (testID) =>
    renderer.root.findAllByProps({ testID }).length > 0;

  const montar = (props) => {
    act(() => {
      renderer = create(
        <ConsultaArticuloModal onConsultarOtro={jest.fn()} onCerrar={jest.fn()} {...props} />
      );
    });
  };

  afterEach(() => {
    act(() => {
      renderer.unmount();
    });
  });

  test('sin consulta no enseña nada', () => {
    montar({ consulta: null });

    expect(existeTestID('consulta-articulo')).toBe(false);
  });

  test('un MRP: contable, con código, descripción, unidad y tipo', () => {
    montar({ consulta: consulta() });

    expect(existeTestID('consulta-contable')).toBe(true);
    const t = textos();
    expect(t).toEqual(expect.arrayContaining([
      'Contable', '0800715004', 'TUBO 1/4X600', 'U', 'MRP',
    ]));
  });

  test('un SIC: contable, con el aviso', () => {
    montar({ consulta: consulta({ tipo: 'SIC', motivo: 'SIC: comprueba que es el artículo correcto' }) });

    expect(existeTestID('consulta-contable')).toBe(true);
    expect(textos()).toEqual(expect.arrayContaining([
      'Contable', 'SIC', 'SIC: comprueba que es el artículo correcto',
    ]));
  });

  test('un genérico: no contable y el motivo', () => {
    montar({ consulta: consulta({ tipo: 'GEN', contable: false, motivo: 'Artículo genérico: no se cuenta' }) });

    expect(existeTestID('consulta-no-contable')).toBe(true);
    expect(textos()).toEqual(expect.arrayContaining([
      'No contable', 'Artículo genérico: no se cuenta', 'Genérico',
    ]));
  });

  test('no está en el maestro: no contable, con guiones en lo que falta', () => {
    montar({
      consulta: consulta({
        codigo: 'XYZ', existe: false, tipo: null, descripcion: '', unidad: '',
        contable: false, motivo: 'No está en el maestro',
      }),
    });

    expect(existeTestID('consulta-no-contable')).toBe(true);
    const t = textos();
    expect(t).toEqual(expect.arrayContaining(['No contable', 'No está en el maestro', 'XYZ']));
    expect(t.filter((x) => x === '—')).toHaveLength(3);
  });

  test('los botones llaman a consultar otro y a cerrar', () => {
    const onConsultarOtro = jest.fn();
    const onCerrar = jest.fn();
    montar({ consulta: consulta(), onConsultarOtro, onCerrar });

    act(() => {
      renderer.root.findByProps({ testID: 'btn-consultar-otro' }).props.onPress();
      renderer.root.findByProps({ testID: 'btn-cerrar-consulta' }).props.onPress();
    });

    expect(onConsultarOtro).toHaveBeenCalled();
    expect(onCerrar).toHaveBeenCalled();
  });

});
