import { useState, useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import InventoryService from '../services/InventoryService';
import ubicacionActivaService from '../services/ubicacionActivaService';
// import maestrosService from '../services/maestrosService'; // COMENTADO - emergencia
import useConectividad from './useConectividad';
import { esUbicacionTerminada } from '../helpers/redHelper';
import { sumarCantidades, validarCantidad } from '../helpers/cantidadHelper';
import { ARTICULO_VACIA, esArticuloVacia } from '../helpers/articuloVacia';

export function useHomeLogic(navigation) {

  /* =====================================================
   * ESTADO
   * ===================================================== */

  const [ubicacion, setUbicacion] = useState(null);

  /* Ubicación que este dispositivo tiene abierta. Se guarda en
     disco para que un reinicio no permita escanear otra. */

  const [ubicacionActiva, setUbicacionActiva] =
    useState(null);

  const [cargandoUbicacionActiva, setCargandoUbicacionActiva] =
    useState(true);

  const [ubicacionFinalizada, setUbicacionFinalizada] =
    useState(false);

/* ---------- Sin conexión ---------- */

  /* La ubicación se escaneó sin poder validarla contra el
     maestro: se comprueba al sincronizar */

  const [ubicacionSinValidar, setUbicacionSinValidar] =
    useState(false);

  /* El artículo se aceptó sin poder validarlo contra
     el maestro: se comprueba al sincronizar */

  const [articuloSinValidar, setArticuloSinValidar] =
    useState(false);

  const [articuloTemp, setArticuloTemp] = useState(null);

  const [detalleArticulo, setDetalleArticulo] =
    useState(null);

  const [mostrarCantidad, setMostrarCantidad] = useState(false);

  const [ultimosArticulos, setUltimosArticulos] = useState([]);

  /* Cantidad ya contada de `articuloTemp` en la ubicación,
     leída del CSV al validarlo; `null` si es nuevo. */

  const [cantidadExistente, setCantidadExistente] =
    useState(null);

  /* Cómo se guarda la próxima cantidad: `normal` (artículo
     nuevo), `sumar` (existente + tecleado) o `sobrescribir`
     (lo tecleado reemplaza lo que había). */

  const [modoGuardar, setModoGuardar] = useState('normal');

  /* Modal propio que pregunta qué hacer con un artículo que ya
     estaba contado: sumar, sobrescribir o cancelar. */

  const [mostrarExistente, setMostrarExistente] = useState(false);

  const [mostrarManual, setMostrarManual] = useState(false);

  const [codigoManual, setCodigoManual] = useState('');

  const [mostrarManualUbicacion, setMostrarManualUbicacion] =
    useState(false);

  const [mostrarImportEmergencia, setMostrarImportEmergencia] =
    useState(false);

  /* Planos de la sección (y área) de la ubicación actual */
  const [mostrarPlanos, setMostrarPlanos] = useState(false);

  /* Consulta de un artículo sin contarlo: resultado de
     `InventoryService.consultarArticulo`, o null */
  const [consulta, setConsulta] = useState(null);

  const [mostrarManualConsulta, setMostrarManualConsulta] =
    useState(false);

// const [importResult, setImportResult] = useState(null); // COMENTADO - emergencia

  const conectividad = useConectividad();


  /* =====================================================
   * RESTAURAR UBICACIÓN ACTIVA DEL DISPOSITIVO
   * =====================================================
   *
   * El código se guarda localmente, pero su estado real se
   * consulta a la nube: si ya está en `Fin`, el dispositivo
   * queda libre para escanear otra ubicación. Sin conexión,
   * `InventoryService` usa la cola de finalizaciones.
   * ===================================================== */

  useEffect(() => {

    let montado = true;

    (async () => {

      try {

        const guardada =
          await ubicacionActivaService.obtener();

        if (!montado || !guardada) return;

        let finalizada = false;

        try {

          finalizada =
            await InventoryService.estaUbicacionFinalizada(
              guardada
            );

        } catch (e) {

          /* Ante la duda se conserva el bloqueo: liberar una
             ubicación sin confirmar que está cerrada permitiría
             abrir otra por error. */

          console.error(
            'No se pudo comprobar la ubicación activa:',
            e
          );

        }

        if (!montado) return;

        if (finalizada) {

          try {

            await ubicacionActivaService.limpiarSiCoincide(
              guardada
            );

          } catch (e) {

            console.error(
              'No se pudo limpiar la ubicación activa:',
              e
            );

          }

          return;

        }

        setUbicacion(guardada);
        setUbicacionActiva(guardada);
        setUbicacionFinalizada(false);

      } catch (e) {

        console.error(
          'Error restaurando la ubicación activa:',
          e
        );

      } finally {

        if (montado) {
          setCargandoUbicacionActiva(false);
        }

      }

    })();

    return () => {
      montado = false;
    };

  }, []);


  /* =====================================================
   * NAVEGACIÓN AL SCANNER
   * ===================================================== */

  const avisoUbicacionActiva = () => {

    Alert.alert(
      'Ubicación activa',
      `La ubicación ${ubicacionActiva} sigue abierta. Termínala para poder escanear otra.`
    );

  };


  const avisoCargandoUbicacionActiva = () => {

    Alert.alert(
      'Espera',
      'Todavía se está comprobando la ubicación activa.'
    );

  };


  const abrirScannerUbicacion = () => {

    if (cargandoUbicacionActiva) {
      avisoCargandoUbicacionActiva();
      return;
    }

    navigation.navigate('Scanner', {

      tipo: 'ubicacion',

      onScan: ({ codigo }) => {
        procesarEscaneo('ubicacion', codigo);
      },

    });

  };


  const avisoSinUbicacion = () => {

    Alert.alert(
      'Error',
      'Primero escanea una ubicación'
    );

  };


  /* Se avisa al intentar meter un artículo, no después de
     escanearlo/teclearlo: la ubicación terminada no admite
     más artículos, así que no tiene sentido abrir la cámara ni
     el modal para luego rechazarlo. */
  const avisoUbicacionTerminada = () => {

    Alert.alert(
      'Ubicación terminada',
      `La ubicación ${ubicacion} está terminada y no admite más artículos`
    );

  };


  const abrirScannerArticulo = () => {

    if (!ubicacion) {
      avisoSinUbicacion();
      return;
    }

    if (ubicacionFinalizada) {
      avisoUbicacionTerminada();
      return;
    }

    navigation.navigate('Scanner', {

      tipo: 'articulo',

      onScan: ({ codigo }) => {
        procesarEscaneo('articulo', codigo);
      },

    });

  };


  /* =====================================================
 * ENTRADA MANUAL
 * =====================================================
 *
 * Antes esto estaba bloqueado sin conexión porque el código se
 * validaba contra el maestro, que solo era accesible en red.
 * Con la copia local del maestro ya no hace falta: la
 * validación es local y si no hay copia sale el aviso de
 * "Sin copia de maestros", que es lo mismo que ve el operario
 * al escanear.
 * ===================================================== */

  const abrirModalManual = () => {

    if (!ubicacion) {
      avisoSinUbicacion();
      return;
    }

    if (ubicacionFinalizada) {
      avisoUbicacionTerminada();
      return;
    }

    setMostrarManual(true);

  };


  const abrirModalManualUbicacion = () => {

    if (cargandoUbicacionActiva) {
      avisoCargandoUbicacionActiva();
      return;
    }

    /* No se exige ubicación previa: la ubicación es
       precisamente lo que se está introduciendo. */

    setMostrarManualUbicacion(true);

  };

  /* =====================================================
   * PLANOS
   * =====================================================
   *
   * El navegador de planos empieza en la carpeta de la
   * ubicación actual (`SECCION/AREA/SUBZONA`) y desde ahí se
   * sube al área o a la sección. Solo consulta y con conexión:
   * el aviso de "sin conexión" lo da el propio modal.
   * ===================================================== */

  const planosInicio = ubicacion
    ? ubicacion.split('-').filter(Boolean).slice(0, 3)
    : [];

  const abrirPlanos = () => {

    if (!ubicacion) {
      avisoSinUbicacion();
      return;
    }

    setMostrarPlanos(true);

  };

  const cerrarPlanos = () => setMostrarPlanos(false);

  /* =====================================================
   * CONSULTAR UN ARTÍCULO (sin contarlo)
   * =====================================================
   *
   * Muestra código, descripción, unidad, tipo y si se puede
   * contar. No exige ubicación, no pasa por el bloqueo de
   * ubicación activa y no toca nada del conteo en curso
   * (artículo, cantidades, CSV, cola). Funciona sin conexión:
   * sale de la copia local del maestro.
   * ===================================================== */

  /** `true` si se ha podido consultar (aunque no sea contable). */
  const consultarArticulo = async (codigo) => {

    try {

      const resultado =
        await InventoryService.consultarArticulo(
          String(codigo ?? '').trim()
        );

      if (!resultado?.ok) {
        Alert.alert(
          resultado?.titulo ?? 'Error',
          resultado?.mensaje ?? 'No se pudo consultar el artículo'
        );
        return false;
      }

      setConsulta(resultado);
      return true;

    } catch (e) {

      console.error('Error consultando artículo:', e);
      Alert.alert('Error', 'No se pudo consultar el artículo');
      return false;

    }

  };

  const abrirScannerConsulta = () => {

    navigation.navigate('Scanner', {

      tipo: 'consulta',

      onScan: ({ codigo }) => {
        consultarArticulo(codigo);
      },

    });

  };

  const abrirModalManualConsulta = () => {
    setMostrarManualConsulta(true);
  };

  /* El modal manual se cierra si se ha podido consultar; si no
     (sin copia del maestro) se queda abierto con lo tecleado. */
  const onManualConsulta = async (codigo) => {
    const consultado = await consultarArticulo(codigo);
    if (consultado) setMostrarManualConsulta(false);
    return consultado;
  };

  const cerrarConsulta = () => setConsulta(null);

  const consultarOtro = () => {
    setConsulta(null);
    abrirScannerConsulta();
  };

  /* =====================================================
   * IMPORTACIÓN DE EMERGENCIA DESDE LA NUBE
   * =====================================================
   *
   * Solo se habilita si la bandera está activa y hay una
   * ubicación seleccionada. Sobrescribe el CSV local con los
   * datos de Supabase.
   */

  /*
  const importarDesdeNube = async () => {

    if (!ubicacion) {
      avisoSinUbicacion();
      return;
    }

    const confirmar = await new Promise((resolve) => {
      Alert.alert(
        'Importación de emergencia',
        `¿Sobreescribir el conteo local de "${ubicacion}" con los datos de la nube? Esta acción borrará el conteo actual del dispositivo.`,
        [
          { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Sí, sobrescribir', onPress: () => resolve(true) },
        ]
      );
    });

    if (!confirmar) return;

    try {

      const resultado =
        await InventoryService.importarUbicacionDesdeNube(ubicacion);

      setImportResult({
        ...resultado,
        ubicacion,
      });

      setMostrarImportEmergencia(true);

    } catch (e) {

      console.error('Error importando desde nube:', e);

      Alert.alert(
        'Error',
        e.message || 'No se pudo importar desde la nube'
      );

    }

  };
  */

  /* =====================================================
   * UBICACIÓN
   * =====================================================
   *
   * La normalización vive aquí y no en el modal porque este es
   * el único punto por el que pasan tanto el escáner como la
   * entrada manual: así no puede quedar en el estado una
   * ubicación en minúsculas y otra en mayúsculas. Sobre el
   * escaneo es un no-op, las etiquetas ya vienen en mayúsculas.
   */

  const normalizarUbicacion = (codigo) =>
    String(codigo ?? '').trim().toUpperCase();


  const liberarUbicacionActiva = async (codigo) => {

    try {

      await ubicacionActivaService.limpiarSiCoincide(
        codigo
      );

    } catch (e) {

      console.error(
        'No se pudo limpiar la ubicación activa:',
        e
      );

    }

    setUbicacionActiva((actual) =>
      actual === codigo ? null : actual
    );

  };


  /**
   * Devuelve `false` si hay otra ubicación abierta en el
   * dispositivo. Antes de bloquear se reconsulta su estado:
   * si ya está en `Fin`, se libera y se permite la nueva.
   */
  const comprobarBloqueoUbicacion = async (
    codigoNormalizado
  ) => {

    if (!ubicacionActiva) return true;

    if (codigoNormalizado === ubicacionActiva) {
      return true;
    }

    /* ---------- Ubicación activa sin nada contado ----------
       Si en este dispositivo no se ha contado ningún artículo en
       la ubicación activa (su CSV está vacío), no hay nada que
       terminar: se libera y se deja cargar la nueva. Es local,
       así que funciona sin conexión. Ante un error, se mantiene
       el bloqueo. */

    let tieneContados = true;

    try {

      tieneContados =
        await InventoryService.tieneArticulosContados(
          ubicacionActiva
        );

    } catch (e) {

      console.error(
        'No se pudo comprobar si la ubicación activa tiene artículos:',
        e
      );

    }

    if (!tieneContados) {

      await liberarUbicacionActiva(ubicacionActiva);

      return true;

    }

    let finalizada = false;

    try {

      finalizada =
        await InventoryService.estaUbicacionFinalizada(
          ubicacionActiva
        );

    } catch (e) {

      console.error(
        'No se pudo comprobar la ubicación activa:',
        e
      );

    }

    if (!finalizada) {

      avisoUbicacionActiva();

      return false;
    }

    await liberarUbicacionActiva(ubicacionActiva);

    setUbicacionFinalizada(true);

    return true;

  };


  /* ---------- UBICACIÓN EN RECUENTO ----------
     Aviso (no bloqueo) si otra matrícula ya tiene algo guardado
     en la ubicación. Se mira al cambiar de ubicación y al escanear
     su primer artículo. Las matrículas aceptadas con «Contar
     igualmente» no se vuelven a avisar en esa ubicación.

     Devuelve false si el operario cancela. */

  const recuentoAceptado = useRef({ ubicacion: null, matriculas: [] });

  const confirmarRecuento = async (codigoUbicacion) => {

    if (recuentoAceptado.current.ubicacion !== codigoUbicacion) {
      recuentoAceptado.current = { ubicacion: codigoUbicacion, matriculas: [] };
    }

    const otras =
      await InventoryService.otrosOperariosEnUbicacion(codigoUbicacion);

    const nuevas = (otras ?? []).filter(
      (m) => !recuentoAceptado.current.matriculas.includes(m)
    );

    if (nuevas.length === 0) return true;

    const quien = nuevas.length === 1
      ? `la matrícula ${nuevas[0]}`
      : `las matrículas ${nuevas.join(', ')}`;

    const contar = await new Promise((resolve) => {
      Alert.alert(
        'Ubicación en recuento',
        `${codigoUbicacion} ya la está contando ${quien}. ¿Seguro que quieres contarla?`,
        [
          { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Contar igualmente', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) }
      );
    });

    if (contar) {
      recuentoAceptado.current.matriculas.push(...nuevas);
    }

    return contar;
  };


  const cargarUbicacion = async (codigo) => {

    if (cargandoUbicacionActiva) {

      avisoCargandoUbicacionActiva();

      return false;

    }

    const codigoNormalizado =
      normalizarUbicacion(codigo);

    const puedeCargar =
      await comprobarBloqueoUbicacion(
        codigoNormalizado
      );

    if (!puedeCargar) return false;

    try {

      const resultado =
        await InventoryService.validarUbicacion(
          codigoNormalizado
        );

      if (!resultado.ok) {

        Alert.alert(
          resultado.titulo,
          resultado.mensaje
        );

        return false;
      }

      /* ---------- ¿La está contando otro? ----------
         Solo al cambiar de ubicación: volver a escanear la activa
         no avisa. Si cancela, el modal de entrada se cierra (no
         hay nada que corregir en lo tecleado). */

      if (codigoNormalizado !== ubicacionActiva) {

        const seguir = await confirmarRecuento(codigoNormalizado);

        if (!seguir) return true;

      }

      const finalizada =
        resultado.ubicacion?.stat === 'Fin';

      setUbicacion(codigoNormalizado);

      setUbicacionFinalizada(finalizada);

      setUbicacionSinValidar(
        resultado.ubicacionProvisional === true
      );

      if (finalizada) {

        await liberarUbicacionActiva(
          codigoNormalizado
        );

      } else {

        try {

          await ubicacionActivaService.guardar(
            codigoNormalizado
          );

        } catch (e) {

          console.error(
            'No se pudo guardar la ubicación activa:',
            e
          );

        }

        setUbicacionActiva(codigoNormalizado);

      }

      await InventoryService.cargarUbicacion(
        codigoNormalizado
      );

      return true;

    } catch (e) {

      console.error(
        'Error cargando ubicación:',
        e
      );

      throw e;
    }

  };


  /* =====================================================
   * ARTÍCULO
   * ===================================================== */
/**
   * Devuelve `false` solo cuando el código tecleado no es
   * válido y hay que corregirlo, para que el modal pueda
   * quedarse abierto con el texto puesto. En el resto de
   * casos devuelve `true`, incluso con la ubicación cerrada:
   * ahí no hay nada que corregir en lo tecleado y el modal
   * debe cerrarse.
   */
  const procesarArticulo = async (codigo) => {

    /* ---------- UBICACIÓN TERMINADA ---------- */

    if (ubicacionFinalizada) {

      avisoUbicacionTerminada();

      return true;
    }

    /* VACIA se acepta tecleado en minúsculas. */
    const esVacia = esArticuloVacia(codigo);

    if (esVacia) codigo = ARTICULO_VACIA;

    const resultado =
      await InventoryService.validarArticulo(
        codigo,
        ubicacion
      );


    /* ---------- ARTÍCULO NO VÁLIDO ---------- */

    if (!resultado.ok) {

      Alert.alert(
        resultado.titulo,
        resultado.mensaje
      );

      return false;
    }


    /* ---------- PRIMER ARTÍCULO: ¿LA ESTÁ CONTANDO OTRO? ----------
       Se vuelve a mirar al empezar a contar, por si otro operario
       ha empezado desde que se escaneó la ubicación. */

    let primerArticulo = false;

    try {

      primerArticulo =
        !(await InventoryService.tieneArticulosContados(ubicacion));

    } catch (e) {

      console.error('No se pudo comprobar si la ubicación tiene artículos:', e);

    }

    /* ---------- VACIA: EXCLUSIVO ----------
       VACIA solo en una ubicación sin nada contado, y nada más
       en una ubicación marcada como vacía. */

    if (!primerArticulo) {

      let marcadaVacia = false;

      try {

        marcadaVacia =
          await InventoryService.estaMarcadaVacia(ubicacion);

      } catch (e) {

        console.error('No se pudo comprobar si la ubicación está marcada como vacía:', e);

      }

      if (esVacia) {

        Alert.alert(
          marcadaVacia
            ? 'Ya está marcada como vacía'
            : 'Ubicación con artículos',
          marcadaVacia
            ? `${ubicacion} ya tiene VACIA. Termínala desde Lista de escaneos.`
            : `${ubicacion} ya tiene artículos contados: no se puede marcar como vacía.`
        );

        return true;

      }

      if (marcadaVacia) {

        Alert.alert(
          'Ubicación marcada como vacía',
          `${ubicacion} está marcada como vacía. Para contar artículos, borra antes VACIA desde Lista de escaneos.`
        );

        return true;

      }

    }

    if (primerArticulo) {

      const seguir = await confirmarRecuento(ubicacion);

      if (!seguir) return true;

    }


    /* ---------- VACIA: SE GUARDA CON 0, SIN PEDIR CANTIDAD ---------- */

    if (esVacia) {

      await guardarCantidad({
        codigo: ARTICULO_VACIA,
        cantidad: 0,
        detalle: {
          descripcion: resultado.descripcion ?? '',
          unidad: resultado.unidad ?? '',
        },
        provisional: resultado.provisional === true,
      });

      return true;

    }


    /* ---------- ARTÍCULO VÁLIDO ---------- */

    setArticuloSinValidar(
      resultado.provisional === true
    );

    setArticuloTemp(codigo);

    setDetalleArticulo({
      descripcion: resultado.descripcion ?? '',
      unidad: resultado.unidad ?? '',
    });


    /* ---------- ¿YA CONTADO EN EL CSV? ---------- */

    /* La verdad de lo contado es el CSV de la ubicación. Si el
       artículo ya está, no se puede dar por nuevo: se avisa y
       se deja elegir entre sumar la cantidad nueva, reemplazar
       la que había o cancelar. */

    const existente =
      await InventoryService.obtenerCantidadGuardada(
        ubicacion,
        codigo
      );

    if (existente != null) {

      setCantidadExistente(existente);

      /* En vez de un Alert nativo que no se puede maquetar, se
         abre el modal propio. La elección (sumar/sobrescribir/
         cancelar) la resuelven `elegirSumar`, `elegirSobrescribir`
         y `cancelarExistente`. */

      setMostrarExistente(true);

      return true;

    }


    setModoGuardar('normal');

    setMostrarCantidad(true);

    return true;

  };


  /* =====================================================
   * PROCESAR RESULTADO DEL SCANNER
   * ===================================================== */

  const procesarEscaneo = async (
    tipo,
    codigo
  ) => {

    try {

      console.log(
        'Procesando escaneo:',
        tipo,
        codigo
      );
/* ---------- UBICACIÓN ---------- */

      if (tipo === 'ubicacion') {

        return await cargarUbicacion(codigo);

      }


      /* ---------- ARTÍCULO ---------- */

      if (tipo === 'articulo') {

        return await procesarArticulo(codigo);

      }


      /* ---------- TIPO DESCONOCIDO ---------- */

      console.warn(
        'Tipo de escaneo desconocido:',
        tipo
      );

      return false;

    } catch (e) {

      console.error(e);

      Alert.alert(
        'Error',
        'Error procesando el código'
      );

      return false;

    }

  };


  /* =====================================================
   * REVALIDAR UBICACIÓN AL VOLVER A HOME
   * ===================================================== */

  useFocusEffect(
    useCallback(() => {

      if (!ubicacion) return;

      let activo = true;

      (async () => {
        try {
          const finalizada =
            await InventoryService.estaUbicacionFinalizada(
              ubicacion
            );

          if (activo) {
            setUbicacionFinalizada(finalizada);
          }

          if (finalizada) {

            try {

              await ubicacionActivaService.limpiarSiCoincide(
                ubicacion
              );

            } catch (e) {

              console.error(
                'No se pudo limpiar la ubicación activa:',
                e
              );

            }

            if (activo) {
              setUbicacionActiva((actual) =>
                actual === ubicacion ? null : actual
              );
            }

          }
        } catch (e) {
          console.error(
            'Error revalidando ubicación:',
            e
          );
        }
      })();

      return () => {
        activo = false;
      };

    }, [ubicacion])
  );


  /* =====================================================
   * CÓDIGO MANUAL
   * ===================================================== */

  /**
   * Devuelve `true` si el artículo se ha aceptado, para que el
   * modal pueda cerrarse. Si el código no existe devuelve
   * `false` y el modal se queda abierto con el texto puesto:
   * un artículo tecleado a mano se equivoca fácil.
   */
  const onManualCode = (codigo) =>
    procesarEscaneo('articulo', codigo);


  /**
   * Sugerencias de la copia local para la entrada manual de
   * artículos. Referencia estable para que el `useEffect` del
   * modal no se dispare en cada render.
   */
  const sugerirArticulos = useCallback(
    (texto) =>
      InventoryService.sugerirArticulosConDetalle(texto),
    []
  );

  /* Lo mismo para teclear la ubicación a mano. */
  const sugerirUbicaciones = useCallback(
    (texto) =>
      InventoryService.sugerirUbicaciones(texto),
    []
  );

  const obtenerDetalleArticulo = useCallback(
    (codigo) =>
      InventoryService.obtenerDetalleArticulo(codigo),
    []
  );


  /**
   * Devuelve `true` si la ubicación es válida, para que el
   * modal pueda seguir abierto cuando el código tecleado no
   * existe: con tres partes es fácil equivocarse y obligar a
   * volver a pulsarlo sería un fastidio.
   */
  const onManualUbicacion = (codigo) =>
    procesarEscaneo('ubicacion', codigo);


  /* =====================================================
   * LIMPIAR ARTÍCULO
   * ===================================================== */

  const limpiarArticulo = () => {

    setArticuloTemp(null);

    setArticuloSinValidar(false);

    setDetalleArticulo(null);

    setCantidadExistente(null);

    setModoGuardar('normal');

    setMostrarExistente(false);

    setCodigoManual('');

    setMostrarManual(false);

    setMostrarCantidad(false);

  };


  /* =====================================================
   * DESCARTAR ARTÍCULO
   * =====================================================
   *
   * Al cancelar el modal de cantidad no se toca el CSV (aún
   * no se ha guardado nada), así que basta con limpiar el
   * artículo en curso. Si ya estaba contado, la próxima
   * lectura vuelve a leer su cantidad del CSV.
   */

  const descartarArticulo = () => {

    limpiarArticulo();

  };


  /* =====================================================
   * ARTÍCULO YA CONTADO
   * =====================================================
   *
   * Acciones del modal propio. Sumar y sobrescribir solo
   * fijan `modoGuardar` y abren el modal de cantidad; la
   * cantidad final la calcula `confirmarCantidad`. Cancelar
   * descarta el artículo en curso sin tocar el CSV.
   */

  const elegirSumar = () => {

    setModoGuardar('sumar');

    setMostrarExistente(false);

    setMostrarCantidad(true);

  };


  const elegirSobrescribir = () => {

    setModoGuardar('sobrescribir');

    setMostrarExistente(false);

    setMostrarCantidad(true);

  };


  const cancelarExistente = () => {

    limpiarArticulo();

  };


  /* =====================================================
   * CONFIRMAR CANTIDAD
   * ===================================================== */

  const confirmarCantidad = async (
    cantidad
  ) => {

    try {

      /* Al sumar, lo tecleado se añade a lo que ya había en el
         CSV; en cualquier otro caso, es la cantidad a guardar. */

      /* `sumarCantidades` redondea a 2 decimales: con decimales,
         0,1 + 0,2 daría 0,30000000000000004. */
      const cantidadFinal =
        modoGuardar === 'sumar' &&
        cantidadExistente != null
          ? sumarCantidades(cantidadExistente, cantidad)
          : cantidad;

      /* El modal ya validó lo tecleado; al sumar se valida
         también el total (p. ej. que no pase del máximo). */
      const totalValido = validarCantidad(
        cantidadFinal,
        detalleArticulo?.unidad
      );

      if (!totalValido.ok) {
        Alert.alert('Cantidad no válida', totalValido.mensaje);
        return;
      }

      await guardarCantidad({
        codigo: articuloTemp,
        cantidad: cantidadFinal,
        detalle: detalleArticulo,
        provisional: articuloSinValidar,
      });

    } catch (e) {

      console.error(e);

      Alert.alert(
        'Error',
        'No se pudo guardar el registro'
      );

    }

  };


  /* Guarda un artículo ya validado (CSV + servidor o cola) y lo
     pone en últimos. La usan `confirmarCantidad` y VACIA, que se
     guarda con 0 sin pasar por el modal de cantidad. */
  const guardarCantidad = async ({
    codigo,
    cantidad,
    detalle,
    provisional,
  }) => {

    try {

      const movimiento =
InventoryService.crearMovimiento(
          ubicacion,
          codigo,
          cantidad
        );


      const resultado =
        await InventoryService.guardarMovimiento(
          movimiento,
          {
            provisionalArticulo: provisional,
            ubicacionProvisional: ubicacionSinValidar,
          }
        );


      /* ---------- ACTUALIZAR ÚLTIMOS ---------- */

      setUltimosArticulos(
        prev => [
          {
            ...movimiento,
            descripcion: detalle?.descripcion ?? '',
            unidad: detalle?.unidad ?? '',
            pendiente: resultado?.pendiente === true,
          },
          ...prev,
        ].slice(0, 5)
      );


      /* ---------- LIMPIAR ---------- */

      limpiarArticulo();

    } catch (e) {

      console.error(e);

      /* La ubicación se cerró en el servidor (otro dispositivo o
         el web-admin) después de abrirla aquí: se bloquea también
         en local para no seguir contando en ella. */

      if (esUbicacionTerminada(e)) {

        setUbicacionFinalizada(true);

        limpiarArticulo();

        Alert.alert(
          'Ubicación terminada',
          `La ubicación ${ubicacion} se ha terminado desde otro dispositivo y ya no admite más artículos.`
        );

        return;

      }

      Alert.alert(
        'Error',
        'No se pudo guardar el registro'
      );

    }

  };


  /* =====================================================
   * RETURN
   * ===================================================== */

  return {

    /* ---------- ESTADO ---------- */

    ubicacion,

    ubicacionActiva,

    cargandoUbicacionActiva,

    ubicacionFinalizada,

    ubicacionSinValidar,

    articuloTemp,

    articuloSinValidar,

    detalleArticulo,

    mostrarCantidad,

    ultimosArticulos,


    /* ---------- CONECTIVIDAD ---------- */

    conectividad,


    /* ---------- SCANNER ---------- */

    abrirScannerUbicacion,

    abrirScannerArticulo,


    /* ---------- PROCESAMIENTO ---------- */

    procesarEscaneo,

    onManualCode,

    sugerirArticulos,

    obtenerDetalleArticulo,

    onManualUbicacion,

    sugerirUbicaciones,


    /* ---------- CANTIDAD ---------- */

    confirmarCantidad,

    descartarArticulo,

    setMostrarCantidad,


    /* ---------- ARTÍCULO YA CONTADO ---------- */

    mostrarExistente,

    cantidadExistente,

    modoGuardar,

    elegirSumar,

    elegirSobrescribir,

    cancelarExistente,


    /* ---------- MODAL MANUAL ---------- */

    mostrarManual,

    abrirModalManual,

    setMostrarManual,

    codigoManual,

    setCodigoManual,


    /* ---------- MODAL MANUAL DE UBICACIÓN ---------- */

    mostrarManualUbicacion,

    abrirModalManualUbicacion,

    setMostrarManualUbicacion,


    /* ---------- CONSULTAR ARTÍCULO ---------- */

    consulta,

    mostrarManualConsulta,

    setMostrarManualConsulta,

    abrirScannerConsulta,

    abrirModalManualConsulta,

    onManualConsulta,

    cerrarConsulta,

    consultarOtro,


    /* ---------- PLANOS ---------- */

    mostrarPlanos,

    planosInicio,

    abrirPlanos,

    cerrarPlanos,


    /* ---------- IMPORTACIÓN DE EMERGENCIA — COMENTADO ---------- */

    // puedeImportarEmergencia:
    //   maestrosService.estaHabilitadaImportacionEmergencia(),

    // importarDesdeNube,

    // mostrarImportEmergencia,

    // importResult,

    // setMostrarImportEmergencia,

  };

}