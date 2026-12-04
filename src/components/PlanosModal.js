import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { colors } from '../styles/styles';
import { listarCarpeta, urlPlano } from '../services/planosService';

/* =======================================================
 * NAVEGADOR DE PLANOS POR CARPETAS
 * =======================================================
 *
 * Carpetas = niveles del código de ubicación:
 *
 *   Planos › CARP › A01 › Z05
 *            sección  área  ubicación
 *
 * - Empieza en `inicio` (p. ej. la carpeta de la ubicación
 *   actual) y enseña SOLO esa carpeta: primero sus subcarpetas,
 *   luego sus ficheros.
 * - La ruta de arriba sube a cualquier nivel con un toque.
 * - PDF    → se abre fuera de la app (navegador o visor de PDF).
 * - Imagen → se ve aquí mismo, con «Abrir en el navegador» para
 *            hacer zoom.
 *
 * Solo consulta y con conexión: los planos se suben desde el
 * panel web.
 * ======================================================= */

const NIVELES = ['Sección', 'Área', 'Ubicación'];

const formatearTamano = (bytes) => {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const describirCarpeta = (segmentos) =>
  segmentos.length === 0
    ? 'Todas las secciones'
    : `${NIVELES[segmentos.length - 1]} ${segmentos.join('-')}`;

export default function PlanosModal({ visible, inicio = [], onCerrar }) {
  const [ruta, setRuta] = useState(inicio);
  const [contenido, setContenido] = useState({ carpetas: [], planos: [] });
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);

  const [abriendo, setAbriendo] = useState(null);
  const [imagen, setImagen] = useState(null);

  const claveInicio = inicio.join('/');

  /* Cada vez que se abre, vuelve a la carpeta de inicio */
  useEffect(() => {
    if (visible) {
      setRuta(claveInicio ? claveInicio.split('/') : []);
    } else {
      setContenido({ carpetas: [], planos: [] });
      setError(null);
      setImagen(null);
      setAbriendo(null);
    }
  }, [visible, claveInicio]);

  const cargar = useCallback(async (segmentos) => {
    setCargando(true);
    setError(null);

    try {
      setContenido(await listarCarpeta(segmentos));
    } catch (e) {
      setContenido({ carpetas: [], planos: [] });
      setError(e.message || 'No se pudieron cargar los planos');
    } finally {
      setCargando(false);
    }
  }, []);

  const claveRuta = ruta.join('/');

  useEffect(() => {
    if (visible) {
      cargar(claveRuta ? claveRuta.split('/') : []);
    }
  }, [visible, claveRuta, cargar]);

  const abrir = async (plano) => {
    setAbriendo(plano.ruta);
    setError(null);

    try {
      const url = await urlPlano(plano.ruta);

      if (plano.tipo === 'imagen') {
        setImagen({ nombre: plano.nombre, url });
      } else {
        await Linking.openURL(url);
      }
    } catch (e) {
      setError(e.message || 'No se pudo abrir el plano');
    } finally {
      setAbriendo(null);
    }
  };

  const vacia =
    !cargando && !error &&
    contenido.carpetas.length === 0 &&
    contenido.planos.length === 0;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={imagen ? () => setImagen(null) : onCerrar}
    >
      <View style={estilos.overlay}>
        <View style={estilos.modal}>

          {imagen ? (
            /* ---------- Imagen a pantalla ---------- */
            <>
              <Text style={estilos.titulo} numberOfLines={2}>{imagen.nombre}</Text>

              <View style={estilos.marcoImagen}>
                <Image
                  source={{ uri: imagen.url }}
                  style={estilos.imagen}
                  resizeMode="contain"
                  accessibilityLabel={`Plano ${imagen.nombre}`}
                  testID="plano-imagen"
                />
              </View>

              <TouchableOpacity
                style={[estilos.boton, estilos.botonSecundario]}
                onPress={() => Linking.openURL(imagen.url)}
                testID="btn-abrir-navegador"
              >
                <MaterialIcons name="open-in-new" size={20} color={colors.primary} />
                <Text style={estilos.botonSecundarioTexto}>Abrir en el navegador (zoom)</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={estilos.boton}
                onPress={() => setImagen(null)}
                testID="btn-volver-planos"
              >
                <Text style={estilos.botonTexto}>Volver a la carpeta</Text>
              </TouchableOpacity>
            </>
          ) : (
            /* ---------- Carpeta ---------- */
            <>
              <Text style={estilos.eyebrow}>Planos</Text>
              <Text style={estilos.titulo}>{describirCarpeta(ruta)}</Text>

              {/* Ruta: cada nivel anterior sube con un toque */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={estilos.migas}
                contentContainerStyle={estilos.migasContenido}
              >
                {[{ nombre: 'Planos', segmentos: [] },
                  ...ruta.map((nombre, i) => ({ nombre, segmentos: ruta.slice(0, i + 1) })),
                ].map((miga, i, todas) => {
                  const actual = i === todas.length - 1;
                  return (
                    <View key={miga.segmentos.join('/') || 'raiz'} style={estilos.miga}>
                      {i > 0 && <Text style={estilos.separador}>›</Text>}
                      <TouchableOpacity
                        disabled={actual}
                        onPress={() => setRuta(miga.segmentos)}
                        testID={`miga-${miga.segmentos.join('/') || 'raiz'}`}
                      >
                        <Text style={actual ? estilos.migaActual : estilos.migaEnlace}>
                          {miga.nombre}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </ScrollView>

              {error && (
                <View style={estilos.error} testID="planos-error">
                  <Text style={estilos.errorTexto}>{error}</Text>
                  <TouchableOpacity onPress={() => cargar(ruta)} testID="btn-reintentar-planos">
                    <Text style={estilos.enlace}>Reintentar</Text>
                  </TouchableOpacity>
                </View>
              )}

              {cargando ? (
                <ActivityIndicator style={{ marginVertical: 30 }} color={colors.primary} />
              ) : (
                <ScrollView style={estilos.lista}>
                  {vacia && (
                    <Text style={estilos.vacio}>
                      {ruta.length > 0
                        ? 'No hay planos en esta carpeta. Toca la ruta de arriba para ver los del área o la sección.'
                        : 'Todavía no hay planos.'}
                    </Text>
                  )}

                  {contenido.carpetas.map((carpeta) => (
                    <TouchableOpacity
                      key={carpeta.nombre}
                      style={estilos.item}
                      onPress={() => setRuta(carpeta.segmentos)}
                      accessibilityRole="button"
                      testID={`carpeta-${carpeta.segmentos.join('/')}`}
                    >
                      <MaterialIcons name="folder" size={26} color={colors.primary} />
                      <View style={{ flex: 1 }}>
                        <Text style={estilos.itemNombre}>{carpeta.nombre}</Text>
                        <Text style={estilos.itemDetalle}>
                          {NIVELES[carpeta.segmentos.length - 1]}
                        </Text>
                      </View>
                      <MaterialIcons name="chevron-right" size={22} color={colors.textSecondary} />
                    </TouchableOpacity>
                  ))}

                  {contenido.planos.map((plano) => (
                    <TouchableOpacity
                      key={plano.ruta}
                      style={estilos.item}
                      onPress={() => abrir(plano)}
                      disabled={abriendo !== null}
                      accessibilityRole="button"
                      testID={`plano-${plano.ruta}`}
                    >
                      <MaterialIcons
                        name={plano.tipo === 'pdf' ? 'picture-as-pdf' : 'image'}
                        size={26}
                        color={colors.primary}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={estilos.itemNombre}>{plano.nombre}</Text>
                        <Text style={estilos.itemDetalle}>
                          {[plano.tipo === 'pdf' ? 'PDF' : 'Imagen', formatearTamano(plano.bytes)]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      {abriendo === plano.ruta ? (
                        <ActivityIndicator color={colors.primary} />
                      ) : (
                        <MaterialIcons
                          name={plano.tipo === 'pdf' ? 'open-in-new' : 'visibility'}
                          size={22}
                          color={colors.textSecondary}
                        />
                      )}
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <TouchableOpacity style={estilos.boton} onPress={onCerrar} testID="btn-cerrar-planos">
                <Text style={estilos.botonTexto}>Cerrar</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 20,
  },
  modal: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 15,
    maxHeight: '92%',
  },
  eyebrow: {
    fontSize: 12,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  titulo: {
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  migas: {
    flexGrow: 0,
    marginBottom: 10,
  },
  migasContenido: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  miga: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  separador: {
    marginHorizontal: 6,
    color: colors.textSecondary,
    fontSize: 16,
  },
  migaEnlace: {
    color: colors.primary,
    fontWeight: 'bold',
    fontSize: 15,
    paddingVertical: 4,
  },
  migaActual: {
    color: colors.text,
    fontWeight: 'bold',
    fontSize: 15,
    paddingVertical: 4,
  },
  lista: {
    flexGrow: 0,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemNombre: {
    fontSize: 15,
    color: colors.text,
  },
  itemDetalle: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  vacio: {
    textAlign: 'center',
    color: colors.textSecondary,
    marginVertical: 20,
  },
  error: {
    backgroundColor: '#FEF2F2',
    borderRadius: 6,
    padding: 10,
    marginBottom: 10,
    alignItems: 'center',
    gap: 6,
  },
  errorTexto: {
    color: colors.danger,
    textAlign: 'center',
  },
  enlace: {
    color: colors.primary,
    fontWeight: 'bold',
  },
  marcoImagen: {
    height: 420,
    maxHeight: '70%',
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
  },
  imagen: {
    width: '100%',
    height: '100%',
  },
  boton: {
    backgroundColor: colors.primary,
    padding: 12,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 12,
  },
  botonTexto: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  botonSecundario: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.primary,
  },
  botonSecundarioTexto: {
    color: colors.primary,
    fontWeight: 'bold',
    fontSize: 15,
  },
});
