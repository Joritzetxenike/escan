import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { styles, colors } from '../styles/styles';

/* =======================================================
 * CONSULTA DE UN ARTÍCULO (sin contarlo)
 * =======================================================
 *
 * Ficha del artículo escaneado o tecleado con «Consultar
 * artículo»: código, descripción, unidad, tipo y, sobre todo,
 * si se puede contar o no, en una franja de color que se lee de
 * un vistazo:
 *
 *   verde  Contable                     (MRP)
 *   ámbar  Contable · SIC: compruébalo   (SIC)
 *   rojo   No contable · genérico / no está en el maestro
 *
 * `consulta` = resultado de `InventoryService.consultarArticulo`.
 * No guarda nada.
 * ======================================================= */

const NOMBRE_TIPO = {
  MRP: 'MRP',
  SIC: 'SIC',
  GEN: 'Genérico',
};

const franjaDe = (consulta) => {
  if (!consulta.contable) {
    return {
      fondo: '#FEE2E2',
      color: colors.danger,
      icono: 'block',
      titulo: 'No contable',
      detalle: consulta.motivo,
    };
  }

  if (consulta.tipo === 'SIC') {
    return {
      fondo: colors.warningBg,
      color: colors.warning,
      icono: 'warning',
      titulo: 'Contable',
      detalle: consulta.motivo,
    };
  }

  return {
    fondo: colors.successBg,
    color: colors.success,
    icono: 'check-circle',
    titulo: 'Contable',
    detalle: null,
  };
};

export default function ConsultaArticuloModal({
  consulta,
  onConsultarOtro,
  onCerrar,
}) {

  const visible = Boolean(consulta?.ok);

  const franja = visible ? franjaDe(consulta) : null;

  return (

    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCerrar}
    >

      <View style={styles.modalOverlay}>

        {visible && (

          <View style={styles.modalBox} testID="consulta-articulo">

            <Text style={styles.modalTitulo}>
              Consulta de artículo
            </Text>

            {/* ---------- ¿SE CUENTA? ---------- */}

            <View
              style={[estilos.franja, { backgroundColor: franja.fondo }]}
              testID={consulta.contable ? 'consulta-contable' : 'consulta-no-contable'}
            >
              <MaterialIcons name={franja.icono} size={30} color={franja.color} />
              <View style={{ flex: 1 }}>
                <Text style={[estilos.franjaTitulo, { color: franja.color }]}>
                  {franja.titulo}
                </Text>
                {franja.detalle && (
                  <Text style={[estilos.franjaDetalle, { color: franja.color }]}>
                    {franja.detalle}
                  </Text>
                )}
              </View>
            </View>

            {/* ---------- DATOS ---------- */}

            <View style={estilos.datos}>
              <Text style={estilos.etiqueta}>Código</Text>
              <Text style={estilos.codigo} selectable>{consulta.codigo}</Text>

              <Text style={estilos.etiqueta}>Descripción</Text>
              <Text style={estilos.valor}>{consulta.descripcion || '—'}</Text>

              <View style={estilos.fila}>
                <View style={{ flex: 1 }}>
                  <Text style={estilos.etiqueta}>Unidad</Text>
                  <Text style={estilos.valor}>{consulta.unidad || '—'}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={estilos.etiqueta}>Tipo</Text>
                  <Text style={estilos.valor}>{NOMBRE_TIPO[consulta.tipo] ?? '—'}</Text>
                </View>
              </View>
            </View>

            {/* ---------- ACCIONES ---------- */}

            <View style={styles.modalAcciones}>

              <TouchableOpacity
                style={[styles.customButton, styles.modalBotonPrimario]}
                onPress={onConsultarOtro}
                testID="btn-consultar-otro"
              >
                <Text style={styles.buttonText}>Consultar otro</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.customButton, styles.modalBotonSecundario]}
                onPress={onCerrar}
                testID="btn-cerrar-consulta"
              >
                <Text style={styles.modalTextoSecundario}>Cerrar</Text>
              </TouchableOpacity>

            </View>

          </View>

        )}

      </View>

    </Modal>

  );

}

const estilos = StyleSheet.create({
  franja: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 8,
    marginBottom: 14,
  },
  franjaTitulo: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  franjaDetalle: {
    fontSize: 14,
    marginTop: 2,
  },
  datos: {
    width: '100%',
  },
  fila: {
    flexDirection: 'row',
    gap: 12,
  },
  etiqueta: {
    fontSize: 12,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginTop: 8,
  },
  codigo: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.text,
  },
  valor: {
    fontSize: 16,
    color: colors.text,
  },
});
