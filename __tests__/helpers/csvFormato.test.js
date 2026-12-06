import { SEPARADOR, parsearCsv, serializarCsv } from '../../src/helpers/csvFormato';

describe('csvFormato', () => {

  test('escribe con punto y coma', () => {
    expect(SEPARADOR).toBe(';');
    expect(
      serializarCsv([
        { ubicacion: 'LIN2-A01-Z01', articulo: '-BXC05.4010 -SUB', cantidad: 12, matricula: '25' },
        { ubicacion: 'LIN2-A01-Z01', articulo: '0800715004', cantidad: 3 },
      ])
    ).toBe('LIN2-A01-Z01;-BXC05.4010 -SUB;12;25\nLIN2-A01-Z01;0800715004;3;');
  });

  test('lee el formato nuevo con punto y coma', () => {
    expect(parsearCsv('LIN2-A01-Z01;-BXC05.4010 -SUB;12;25')).toEqual([
      { ubicacion: 'LIN2-A01-Z01', articulo: '-BXC05.4010 -SUB', cantidad: 12, matricula: '25' },
    ]);
  });

  test('sigue leyendo los CSV antiguos con coma', () => {
    expect(parsearCsv('A1,123456,5,1234\nA1,999999,10')).toEqual([
      { ubicacion: 'A1', articulo: '123456', cantidad: 5, matricula: '1234' },
      { ubicacion: 'A1', articulo: '999999', cantidad: 10, matricula: '' },
    ]);
  });

  test('cada línea con su separador si el fichero está mezclado', () => {
    expect(parsearCsv('A1,111,1,9\nA1;222;2;9')).toEqual([
      { ubicacion: 'A1', articulo: '111', cantidad: 1, matricula: '9' },
      { ubicacion: 'A1', articulo: '222', cantidad: 2, matricula: '9' },
    ]);
  });

  test('ignora líneas vacías y saltos de línea de Windows', () => {
    expect(parsearCsv('A1;111;1;9\r\n\r\nA1;222;2;\r\n')).toEqual([
      { ubicacion: 'A1', articulo: '111', cantidad: 1, matricula: '9' },
      { ubicacion: 'A1', articulo: '222', cantidad: 2, matricula: '' },
    ]);
  });

  test('un CSV antiguo leído y vuelto a guardar queda con punto y coma', () => {
    expect(serializarCsv(parsearCsv('A1,123456,5\nA1,999999,10,5678')))
      .toBe('A1;123456;5;\nA1;999999;10;5678');
  });

  test('las cantidades con decimales se escriben con coma', () => {
    expect(
      serializarCsv([{ ubicacion: 'A1', articulo: 'K1', cantidad: 2.5, matricula: '9' }])
    ).toBe('A1;K1;2,5;9');
  });

  test('lee cantidades con coma o punto decimal', () => {
    expect(parsearCsv('A1;K1;2,5;9\nA1;K2;3.75;9\nA1;U1;12;9').map((f) => f.cantidad))
      .toEqual([2.5, 3.75, 12]);
  });

  test('vacío → sin filas', () => {
    expect(parsearCsv('')).toEqual([]);
    expect(parsearCsv(null)).toEqual([]);
  });

});
