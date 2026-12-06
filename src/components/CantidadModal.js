import React, { useState, useEffect } from 'react';
import { Text, TextInput, Alert } from 'react-native';

import ModalFormulario from './ModalFormulario';

import { styles, colors } from '../styles/styles';
import {
  admiteDecimales,
  formatearCantidad,
  leerCantidad,
  parsearCantidad,
  sumarCantidades,
} from '../helpers/cantidadHelper';

/* =======================================================
 * CANTIDAD A GUARDAR
 * =======================================================
 *
 * - Decimales (coma o punto, máx. 2) solo si el artículo no va
 *   por unidades (`U`); si no, número entero. La regla vive en
 *   `helpers/cantidadHelper.js`.
 * - Si el artículo ya estaba contado (`modo` sumar o
 *   sobrescribir), enseña mientras se teclea qué cantidad va a
 *   quedar, para que un Sobrescribir por error se vea antes de
 *   confirmar.
 *
 * `onConfirm` recibe lo TECLEADO (número); el total al sumar lo
 * calcula `HomeLogic.confirmarCantidad`.
 * ======================================================= */

export default function CantidadModal({
  visible,
  onConfirm,
  onCancel,
  articulo,
  ubicacion,
  descripcion = '',
  unidad = '',
  modo = 'normal',
  cantidadExistente = null,
}) {
  const [cantidad, setCantidad] = useState('');

  useEffect(() => {
    if (!visible) setCantidad(''); // limpiar al cerrar
  }, [visible]);

  const conDecimales = admiteDecimales(unidad);

  /* ---------- Lo que quedará ---------- */

  const tecleada = parsearCantidad(cantidad);
  const hayExistente = cantidadExistente != null && modo !== 'normal';

  let quedara = null;

  if (hayExistente && tecleada != null && tecleada > 0) {
    quedara =
      modo === 'sumar'
        ? `Quedará: ${formatearCantidad(sumarCantidades(cantidadExistente, tecleada))} (${formatearCantidad(cantidadExistente)} + ${formatearCantidad(tecleada)})`
        : `Quedará: ${formatearCantidad(tecleada)} (antes ${formatearCantidad(cantidadExistente)})`;
  }

  const handleConfirm = () => {
    const resultado = leerCantidad(cantidad, unidad);

    if (!resultado.ok) {
      /* `alert` global no existe en React Native: con una
         cantidad inválida reventaba la app. */
      Alert.alert('Cantidad no válida', resultado.mensaje);
      return;
    }

    onConfirm(resultado.valor);
    setCantidad('');
  };

  return (
    <ModalFormulario
      visible={visible}
      titulo="Introduce cantidad"
      onConfirm={handleConfirm}
      onCancel={onCancel}
    >
      <Text style={styles.modalFila}>
        Ubicación: {ubicacion}
      </Text>

      <Text style={styles.modalFila}>
        Artículo: {articulo}
      </Text>

      <Text style={styles.modalFila}>
        Descripción: {descripcion || '—'}
      </Text>

      <Text style={styles.modalFila}>
        Unidad: {unidad || '—'}
      </Text>

      {hayExistente && (
        <Text style={styles.modalFila} testID="cantidad-modo">
          {modo === 'sumar'
            ? `Sumar a lo que ya había (${formatearCantidad(cantidadExistente)})`
            : `Sustituir lo que había (${formatearCantidad(cantidadExistente)})`}
        </Text>
      )}

      <TextInput
        style={styles.input}
        keyboardType={conDecimales ? 'decimal-pad' : 'number-pad'}
        placeholder={conDecimales ? 'Cantidad (p. ej. 2,5)' : 'Cantidad'}
        value={cantidad}
        onChangeText={setCantidad}
        autoFocus
        testID="input-cantidad"
      />

      {quedara && (
        <Text
          style={{ fontSize: 16, fontWeight: 'bold', color: colors.primary, marginTop: 4 }}
          testID="cantidad-quedara"
        >
          {quedara}
        </Text>
      )}
    </ModalFormulario>
  );
}
