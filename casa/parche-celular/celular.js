/* Una sola clave para la mano en las dos pestañas: la app relee
   odm:hand-collapsed al recibir odm-hand-store. Este archivo guarda el estado
   de la pestaña que se deja y pone el de la que llega: Mesa recuerda en
   memoria (recogida al cargar) y Combate en odm:hand-collapsed-battle. Las
   animaciones de 1 ms del CSS solo avisan de dónde quedó la mano. */
(function () {
  "use strict";

  try {
    var raiz = typeof globalThis !== "undefined" ? globalThis : window;
    if (!raiz) return;

    // Sin CSS anidado ni :has el parche no puede aplicar: no se toca nada.
    var soporta = false;
    try {
      soporta = Boolean(
        window.CSS &&
          window.CSS.supports &&
          window.CSS.supports("selector(&)") &&
          window.CSS.supports("selector(:has(a))"),
      );
    } catch (error) {
      soporta = false;
    }
    if (!soporta) return;

    if (raiz.__odmCelular) return;
    raiz.__odmCelular = true;

    var CLAVE = "odm:hand-collapsed";
    var CLAVE_COMBATE = "odm:hand-collapsed-battle";
    var EVENTO = "odm-hand-store";
    var ANCHO = 639;
    var ESPERA_JUGADA = 1300;

    var mesaRecogida = true;
    var combateRecogida = false;
    var actual = null;
    var turno = null;
    var propio = false;

    var dentro = function () {
      try {
        return window.matchMedia("(max-width: " + ANCHO + "px)").matches;
      } catch (error) {
        return window.innerWidth <= ANCHO;
      }
    };

    var leer = function (clave) {
      try {
        var valor = window.localStorage.getItem(clave);
        if (valor === null) return null;
        return valor === "1";
      } catch (error) {
        return null;
      }
    };

    // Combate se recuerda entre recargas; si no hay nada guardado, abierta.
    var guardadoCombate = leer(CLAVE_COMBATE);
    if (guardadoCombate !== null) combateRecogida = guardadoCombate;

    var escribir = function (clave, recogida) {
      try {
        window.localStorage.setItem(clave, recogida ? "1" : "0");
      } catch (error) {
        // Sin almacenamiento, la app usa su valor por defecto.
      }
    };

    var avisar = function () {
      try {
        propio = true;
        window.dispatchEvent(new Event(EVENTO));
      } catch (error) {
        // Un navegador sin Event no llega aquí.
      } finally {
        propio = false;
      }
    };

    var aplicar = function (recogida) {
      escribir(CLAVE, recogida);
      avisar();
    };

    var ubicacion = function () {
      try {
        var host = document.querySelector(
          ".session-compose-hand > .session-hand-host, .board-hand-dock > .session-hand-host",
        );
        if (!host) return null;
        if (host.closest(".board-hand-dock")) return "combate";
        if (host.closest(".session-compose-hand")) return "mesa";
      } catch (error) {
        // Sin mano no hay nada que decidir.
      }
      return null;
    };

    var guardar = function (lugar, recogida) {
      if (lugar === "mesa") {
        mesaRecogida = recogida;
      } else if (lugar === "combate") {
        combateRecogida = recogida;
        escribir(CLAVE_COMBATE, recogida);
      }
    };

    // La app ya escribió la clave al tocar la mano; en el cambio de pestaña
    // todavía es el estado de la que se deja.
    var estadoDeLaApp = function () {
      return leer(CLAVE);
    };

    var cambiar = function (nombre) {
      if (!dentro()) return;
      var nuevo = nombre === "odm-mano-combate" ? "combate" : nombre === "odm-mano-mesa" ? "mesa" : null;
      if (!nuevo) return;

      if (actual === nuevo) return;
      if (actual) {
        var dejado = estadoDeLaApp();
        if (dejado !== null) guardar(actual, dejado);
      }
      actual = nuevo;
      aplicar(nuevo === "mesa" ? mesaRecogida : combateRecogida);
    };

    var alJugar = function () {
      if (!dentro()) return;
      if (turno !== null) window.clearTimeout(turno);
      turno = window.setTimeout(function () {
        turno = null;
        try {
          if (!dentro() || actual !== "mesa") return;
          var mano = document.querySelector(".session-compose-hand > .session-hand-host > .hand");
          if (!mano || mano.hasAttribute("data-aim") || mano.querySelector(".hand-aim")) return;
          var plegar = mano.querySelector(".hand-fold");
          if (!plegar || plegar.getAttribute("aria-expanded") !== "true") return;
          plegar.click();
        } catch (error) {
          // Si la mesa cambió, no se toca nada.
        }
      }, ESPERA_JUGADA);
    };

    var alAnimar = function (evento) {
      try {
        var nombre = evento && evento.animationName;
        if (nombre === "odm-mano-mesa" || nombre === "odm-mano-combate") cambiar(nombre);
        else if (nombre === "hand-commit-play" || nombre === "odm-mano-jugada") alJugar();
      } catch (error) {
        // Nunca romper la mesa por una animación.
      }
    };

    document.addEventListener("animationstart", alAnimar, true);

    // Cuando la app guarda por su cuenta (tocar la franja, jugar una carta),
    // se copia el estado a la pestaña actual para que Combate lo recuerde.
    var alGuardar = function () {
      if (propio || !dentro()) return;
      try {
        var lugar = ubicacion();
        if (!lugar || (actual && lugar !== actual)) return;
        var ahora = leer(CLAVE);
        if (ahora !== null) guardar(lugar, ahora);
      } catch (error) {
        // Si la mesa cambió, no se guarda nada.
      }
    };
    window.addEventListener(EVENTO, alGuardar);

    // Al salir del ancho de celular, la clave queda con el valor de Combate;
    // al volver, se recupera el estado de la pestaña que esté delante.
    var consulta = null;
    var dentroAntes = false;
    try {
      consulta = window.matchMedia("(max-width: " + ANCHO + "px)");
      dentroAntes = consulta.matches;
    } catch (error) {
      dentroAntes = dentro();
    }
    var alAncho = function () {
      try {
        if (!consulta) return;
        var ahora = consulta.matches;
        if (ahora === dentroAntes) return;
        if (dentroAntes && !ahora) {
          var lugar = actual || ubicacion();
          var dejado = estadoDeLaApp();
          if (lugar && dejado !== null) guardar(lugar, dejado);
          aplicar(combateRecogida);
        } else if (!dentroAntes && ahora) {
          actual = ubicacion();
          if (actual) aplicar(actual === "mesa" ? mesaRecogida : combateRecogida);
        }
        dentroAntes = ahora;
      } catch (error) {
        // Un cambio de ancho no puede romper nada.
      }
    };
    if (consulta) {
      if (consulta.addEventListener) consulta.addEventListener("change", alAncho);
      else if (consulta.addListener) consulta.addListener(alAncho);
    }

    // Mesa arranca recogida; la animación de la mano confirmará el lugar.
    if (dentro()) aplicar(true);
  } catch (error) {
    // El juego sigue sin este parche.
  }
})();
