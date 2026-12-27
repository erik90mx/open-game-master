// Teclado blando: el hook de useSoftKeyboard.ts + soft-keyboard-logic.ts, sin
// tipos ni imports, para inyectarlo al principio de un trozo ya compilado.
// Define globalThis.odmTeclado(React, field) y devuelve si el teclado está
// arriba para ese campo.
(function () {
  "use strict";

  // Un teclado de teléfono ocupa de 250 a 330 px, mientras que la barra de
  // direcciones que vuelve ocupa unos 56: una bajada de al menos 150 es el
  // teclado.
  const KEYBOARD_ROOM = 150;

  // Una pulsación enfoca antes de llegar a su botón, así que la página no debe
  // moverse todavía. Al cerrar el teclado la ventana cambia de tamaño antes que
  // esto; la lectura tardía cubre una ventana que perdió altura de otra forma,
  // donde no llega ningún cambio de tamaño y las barras se quedarían fuera.
  const BLUR_READ_MS = 400;

  // Cualquier campo cuenta: el teclado de otro campo sigue arriba cuando el
  // escritor llega a la caja, y esa ventana corta no es la página.
  const WRITING = "input, textarea, [contenteditable]";

  // La página en reposo: sin escritura, o al girar el teléfono, es la ventana
  // tal como está ahora; mientras se escribe, la altura mayor a este ancho es
  // aquella de la que el teclado tomó su sitio.
  const pageAtRest = (rest, now, writing) => {
    if (!writing || rest.width !== now.width) {
      return now;
    }
    return { width: now.width, height: Math.max(rest.height, now.height) };
  };

  const keyboardTookRoom = (rest, height) => rest.height - height >= KEYBOARD_ROOM;

  // Si el teclado está arriba para este campo se lee de la altura de la
  // ventana. layout.tsx pide "resizes-content", que Safari sigue desde 27.3
  // (uno anterior conserva la altura de la página, así que nada cambia), y la
  // app de Android encoge su página igual. El teclado de otro campo no es el de
  // este: el campo de Ask está entre lo que se aparta para el compositor.
  globalThis.odmTeclado = (React, field) => {
    const [keyboardUp, setKeyboardUp] = React.useState(false);
    React.useEffect(() => {
      const element = field.current;
      let rest = { width: window.innerWidth, height: window.innerHeight };
      let timer = null;
      const read = () => {
        const now = { width: window.innerWidth, height: window.innerHeight };
        const writing = Boolean(document.activeElement?.matches(WRITING));
        rest = pageAtRest(rest, now, writing);
        setKeyboardUp(element === document.activeElement && keyboardTookRoom(rest, now.height));
      };
      const clearTimer = () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
      };
      const focused = () => {
        clearTimer();
        read();
      };
      const blurred = () => {
        clearTimer();
        timer = window.setTimeout(() => {
          timer = null;
          read();
        }, BLUR_READ_MS);
      };
      window.addEventListener("resize", read);
      element?.addEventListener("focus", focused);
      element?.addEventListener("blur", blurred);
      return () => {
        clearTimer();
        window.removeEventListener("resize", read);
        element?.removeEventListener("focus", focused);
        element?.removeEventListener("blur", blurred);
      };
    }, [field]);
    return keyboardUp;
  };
})();
