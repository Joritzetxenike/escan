import { KeyboardAvoidingView } from 'react-native';

/* =======================================================
 * APARTAR EL CONTENIDO DE UN MODAL DEL TECLADO
 * =======================================================
 *
 * La app se dibuja de borde a borde en Android
 * (`app.json` → `edgeToEdgeEnabled`), así que el sistema ya no
 * encoge la ventana al sacar el teclado: sin esto, el teclado
 * se queda POR ENCIMA del modal y tapa el campo y los botones.
 * Cada `Modal` es una ventana aparte, de modo que cada uno
 * necesita el suyo.
 *
 * Va justo dentro del `<Modal>`, envolviendo el fondo
 * semitransparente: al salir el teclado, el modal se recoloca
 * en el hueco que queda encima.
 *
 * `behavior="padding"` es el que ya funciona en la pantalla de
 * entrada. Si en algún móvil el modal sube de más o se queda
 * corto, se cambia aquí ("height") y vale para todos.
 * ======================================================= */

export const COMPORTAMIENTO = 'padding';

export default function EvitarTeclado({ children, style }) {
  return (
    <KeyboardAvoidingView
      behavior={COMPORTAMIENTO}
      style={[{ flex: 1 }, style]}
      testID="evitar-teclado"
    >
      {children}
    </KeyboardAvoidingView>
  );
}
