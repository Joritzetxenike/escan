/**
 * Interfaz de acceso a datos.
 *
 * Todos los proveedores (CSV, API, etc.) deben implementar
 * exactamente estos métodos.
 */

const InventoryDataProvider = {
  /* =======================================================
   * UBICACIONES
   * ======================================================= */

  /**
   * Devuelve las secciones (nivel 1 del árbol de ubicaciones).
   */
  async obtenerSecciones() {
    throw new Error('obtenerSecciones() no implementado');
  },

  /**
   * Devuelve las áreas de una sección (nivel 2 del árbol de ubicaciones).
   */
  async obtenerAreas(seccion) {
    throw new Error('obtenerAreas() no implementado');
  },

  /**
   * Devuelve las ubicaciones de un área (nivel 3 del árbol de ubicaciones).
   */
  async obtenerUbicacionesArea(seccion, area) {
    throw new Error('obtenerUbicacionesArea() no implementado');
  },

  /**
   * Marca una ubicación como terminada ('Fin') y propaga el estado
   * a su área/sección si todas sus hijas también están en 'Fin'.
   */
  async finalizarUbicacion(ubicacion) {
    throw new Error('finalizarUbicacion() no implementado');
  },

  /**
   * Devuelve el estado de todas las ubicaciones.
   */
  async obtenerEstadoUbicaciones() {
    throw new Error('obtenerEstadoUbicaciones() no implementado');
  },

  /**
   * Devuelve todos los artículos de una ubicación.
   */
  async obtenerArticulosUbicacion(ubicacion) {
    throw new Error('obtenerArticulosUbicacion() no implementado');
  },

  /**
   * Devuelve la fila `{ ubicacion, articulo, cantidad }` de un
   * artículo en la ubicación, o `null` si no está contado.
   */
  async obtenerRegistroUbicacion(ubicacion, articulo) {
    throw new Error('obtenerRegistroUbicacion() no implementado');
  },

  /* =======================================================
   * ARTÍCULOS
   * ======================================================= */

  /**
   * Comprueba si un artículo existe.
   */
  async existeArticulo(codigoArticulo) {
    throw new Error('existeArticulo() no implementado');
  },

  /**
   * Obtiene la información de un artículo.
   */
  async obtenerArticulo(codigoArticulo) {
    throw new Error('obtenerArticulo() no implementado');
  },

  /**
   * Descarga el maestro de artículos completo para la copia
   * local offline: `{ codigos: string[], sic: string[], genericos: string[] }`.
   *
   * Opcionalmente puede incluir `descripciones` y `unidades`,
   * mapas código → valor. Si faltan se guardan vacíos.
   *
   * Se pide en una sola llamada porque son ~211.000 filas y
   * PostgREST devuelve 1.000 por petición.
   */
  async obtenerMaestroArticulos() {
    throw new Error(
      'obtenerMaestroArticulos() no implementado'
    );
  },

  /* =======================================================
   * MOVIMIENTOS
   * ======================================================= */

  /**
   * Guarda un movimiento. `matricula` es opcional y solo la
   * usa el proveedor CSV para dejar constancia del operario.
   */
  async guardarMovimiento(movimiento) {
    throw new Error('guardarMovimiento() no implementado');
  },

  /**
   * Actualiza un movimiento existente.
   */
  async actualizarMovimiento(movimiento) {
    throw new Error('actualizarMovimiento() no implementado');
  },

  /**
   * Elimina un movimiento.
   */
  async eliminarMovimiento(ubicacion, articulo) {
    throw new Error('eliminarMovimiento() no implementado');
  },

  /**
   * Devuelve los últimos movimientos.
   */
  async obtenerUltimosMovimientos(limite = 20) {
    throw new Error('obtenerUltimosMovimientos() no implementado');
  },

  /**
   * Matrículas (sin repetir) que tienen algo guardado en la
   * ubicación: sirve para avisar si otro operario la está contando.
   */
  async obtenerMatriculasUbicacion(ubicacion) {
    throw new Error('obtenerMatriculasUbicacion() no implementado');
  },


  /* =======================================================
   * SINCRONIZACIÓN
   * ======================================================= */

  /**
   * Indica si el proveedor tiene conexión.
   */
  async estaDisponible() {
    throw new Error('estaDisponible() no implementado');
  },

  /**
   * Sincroniza los datos pendientes.
   */
  async sincronizar() {
    throw new Error('sincronizar() no implementado');
  },
};

export default InventoryDataProvider; 