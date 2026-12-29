// Lo que dicen "Cómo jugar", "Ayuda" y "Acerca de". Solo texto: las ventanas y las secciones son del motor.

/** `si`: el renglón solo sale cuando eso existe en este servidor o en esta cuenta. */
export interface RenglonAyuda {
  modo: string;
  texto: string;
  si?: 'voz' | 'microfono' | 'admin';
}
export type BloqueAyuda = string | RenglonAyuda;

export type IconoAyuda =
  | 'que-es'
  | 'empezar'
  | 'dados'
  | 'turno'
  | 'espera'
  | 'corregir'
  | 'cuenta'
  | 'mesa'
  | 'personaje'
  | 'combate'
  | 'descanso'
  | 'voz'
  | 'grupo'
  | 'compartido';

export interface SeccionAyuda {
  id: string;
  titulo: string;
  icono: IconoAyuda;
  bloques: BloqueAyuda[];
}

export const COMO_JUGAR: SeccionAyuda[] = [
  {
    id: 'que-es',
    titulo: 'Qué es esto',
    icono: 'que-es',
    bloques: [
      'Open Game Master es una mesa de rol donde una inteligencia artificial dirige la partida. Tú y tus amigos cuentan qué hacen sus personajes; el DJ narra lo que pasa, da voz a los demás y pide tiradas.',
      'Trae dos juegos con la misma cuenta: 5e y DH, que usa las reglas de Daggerheart™. Se cambia de uno a otro arriba del inicio.',
    ],
  },
  {
    id: 'empezar',
    titulo: 'Para empezar',
    icono: 'empezar',
    bloques: [
      {
        modo: 'Nueva partida',
        texto:
          'Elige una historia y, si quieres, cuenta tu idea. El DJ la prepara en unos minutos: puedes cerrar la página y la campana te avisa cuando esté lista.',
      },
      {
        modo: 'Tu personaje',
        texto:
          'Se crea en seis pasos y en cada uno ya hay algo elegido. "Hazlo por mí" lo llena completo. Queda guardado en Mis personajes.',
      },
      {
        modo: 'Invitar',
        texto:
          'Comparte el código de la partida; quien lo recibe toca "Unirme con un código". También puedes invitar desde Amigos. Caben seis personas, y jugar a solas también funciona.',
      },
    ],
  },
  {
    id: 'dados',
    titulo: 'Cómo se decide todo',
    icono: 'dados',
    bloques: [
      'Cuando algo puede salir mal, tiras dos dados de doce caras: uno de Esperanza y uno de Miedo. Se suman, y el más alto dice de qué lado cayó la suerte.',
      {
        modo: 'Con Esperanza',
        texto: 'Ganas 1 de Esperanza. Sirve para usar tus Experiencias, ayudar a alguien o activar habilidades.',
      },
      {
        modo: 'Con Miedo',
        texto: 'El DJ gana 1 de Miedo y puede complicar las cosas, aunque te haya salido bien.',
      },
      {
        modo: 'Dados iguales',
        texto: 'Es un crítico: sale bien, ganas 1 de Esperanza y te quitas 1 de Estrés.',
      },
      'La aplicación hace las cuentas: daño, Estrés, armadura, descansos y niveles. El DJ narra el resultado; no puede inventar una tirada.',
    ],
  },
  {
    id: 'turno',
    titulo: 'Tu turno',
    icono: 'turno',
    bloques: [
      'No hay orden de turnos: habla quien quiera. Escribe qué hace o qué dice tu personaje y envíalo.',
      {
        modo: 'Sugerencias',
        texto: 'Ideas del DJ, arriba de la caja. Al tocar una se escribe en la caja; puedes cambiarla antes de enviar.',
      },
      {
        modo: 'Tu mano',
        texto: 'Armas, cartas y habilidades, abajo. Toca una para ver qué hace y usarla.',
      },
      {
        modo: 'Entre jugadores',
        texto: 'Con dos o más personas: lo que escribas así solo lo leen ustedes y el DJ no contesta.',
      },
      {
        modo: 'Dictar',
        texto: 'El micrófono de la caja convierte tu voz en texto.',
        si: 'microfono',
      },
    ],
  },
  {
    id: 'espera',
    titulo: 'Una respuesta para todos',
    icono: 'espera',
    bloques: [
      'Cuando el DJ empieza a escribir, lee lo que se dijo hasta ese momento y contesta una sola vez para toda la mesa. Pónganse de acuerdo antes y luego manden una acción cada quien.',
      'Si sales no pierdes nada: la partida queda guardada y la campana te avisa cuando la historia avanza.',
    ],
  },
  {
    id: 'corregir',
    titulo: 'Si algo no cuadra',
    icono: 'corregir',
    bloques: [
      'En "Más acciones", dentro de la partida: "Deshacer" regresa lo último, "Repetir la respuesta del DJ" la vuelve a pedir y "Corregir a mano" cambia vida, Estrés, Esperanza o armadura.',
      'Las reglas completas están en el Libro de reglas, con buscador. En Ayuda, dentro del menú de tu cuenta, se explica cada botón.',
    ],
  },
];

export const AYUDA: SeccionAyuda[] = [
  {
    id: 'cuenta',
    titulo: 'La cabecera',
    icono: 'cuenta',
    bloques: [
      { modo: 'Campana', texto: 'Novedades de tus mesas, de 5e y de DH juntas. Toca una para ir a donde pasó.' },
      { modo: 'Cómo jugar', texto: 'Qué es esta aplicación y cómo funciona una mesa.' },
      { modo: 'Apariencia', texto: 'Tamaño de letra, movimiento y letra de lectura. Se guarda en este aparato y vale para los dos juegos.' },
      { modo: 'Ajustes', texto: 'Foto, contraseña, dados, jugadores bloqueados y borrar la cuenta.' },
      { modo: 'Amigos', texto: 'Agrega gente de este servidor e invítala a tus partidas.' },
      { modo: 'Panel', texto: 'Inteligencia artificial, voz, cuentas y respaldos. Lo que cambies aquí vale para 5e y para DH.', si: 'admin' },
    ],
  },
  {
    id: 'mesa',
    titulo: 'Las pestañas de la mesa',
    icono: 'mesa',
    bloques: [
      { modo: 'Mesa', texto: 'La historia y la caja para escribir.' },
      { modo: 'Grupo', texto: 'Personajes, salud y vínculos de todos.' },
      { modo: 'Combate', texto: 'Sale solo cuando hay adversarios: el tablero y cómo va cada quien.' },
      { modo: 'Mapa', texto: 'La región y los lugares que el grupo conoce.' },
      { modo: 'Historia', texto: 'Capítulos, códice, misiones, cronología, hechos y cuentas. Se llena solo con lo que pasa.' },
      { modo: 'Notas', texto: 'Apuntes de la partida. Quien la creó aprueba los que se comparten.' },
      { modo: 'Chat', texto: 'Plática entre jugadores; el DJ no la ve. Sale con dos personas o más.' },
    ],
  },
  {
    id: 'personaje',
    titulo: 'Tu personaje',
    icono: 'personaje',
    bloques: [
      { modo: 'La franja', texto: 'Vida, Estrés, Esperanza y armadura, sobre la caja. Tócala para abrir la hoja completa.' },
      { modo: 'Equipo', texto: 'Lo que llevas y dónde lo traes puesto. Toca un lugar del cuerpo para empuñar, guardar o ponerte algo.' },
      { modo: 'Retrato', texto: 'Toca tu retrato, en la hoja, para subir una imagen o elegir una del juego.' },
      { modo: 'Nivel', texto: 'Sube cuando la historia lo merece: el DJ o quien creó la partida lo concede y tú eliges tus mejoras.' },
      { modo: 'Otra partida', texto: 'Un personaje juega en una partida a la vez. Para llevarlo también a otra, toca "Usar una copia" al elegir personaje: cada copia avanza por su cuenta.' },
      { modo: 'Dejarlo libre', texto: '"Sacar", en "Más acciones" o en Mis personajes, lo regresa a tu lista con su nivel y su equipo. La partida sigue guardada, aunque juegues a solas.' },
      { modo: 'Si cae inconsciente', texto: 'Despierta si alguien le cura 1 PV o con un descanso largo. Si no queda nadie en pie, la mesa te ofrece ese descanso.' },
      { modo: 'Si muere', texto: 'Su historia queda en la crónica y la mesa te deja traer a otro, que entra al mismo nivel.' },
    ],
  },
  {
    id: 'dados',
    titulo: 'Tirar',
    icono: 'dados',
    bloques: [
      'Cuando el DJ pide una tirada, aparece qué se tira y contra qué número. Toca "Tirar" y los dados deciden.',
      { modo: 'Experiencias', texto: 'Si una viene al caso, márcala antes de tirar: gasta 1 de Esperanza y suma su valor.' },
      { modo: 'Ayudar', texto: 'Otra persona puede gastar 1 de Esperanza y darte un dado de seis.' },
      { modo: 'Dados 3D', texto: 'Se apagan en "Más acciones"; el resultado sale igual.' },
    ],
  },
  {
    id: 'combate',
    titulo: 'Pelear',
    icono: 'combate',
    bloques: [
      'No hay iniciativa. Actúan hasta que una tirada sale con Miedo o falla; entonces le toca al DJ.',
      { modo: 'Moverte', texto: 'Toca una casilla del tablero para ver el camino; tócala otra vez para caminar.' },
      { modo: 'Atacar', texto: 'Toca tu arma y elige a quién, o descríbelo en la caja.' },
      { modo: 'Recibir daño', texto: 'Tú decides si gastas armadura para reducirlo.' },
    ],
  },
  {
    id: 'descanso',
    titulo: 'Descansar',
    icono: 'descanso',
    bloques: [
      'En "Más acciones". Un descanso corto o largo deja elegir dos cosas: curar heridas, liberar Estrés, reparar armadura o prepararse. El DJ también gana Miedo.',
    ],
  },
  {
    id: 'voz',
    titulo: 'Voz',
    icono: 'voz',
    bloques: [
      { modo: 'Escuchar', texto: 'El DJ puede leer en voz alta. Se enciende y se apaga en "Más acciones".', si: 'voz' },
      { modo: 'Dictar', texto: 'El micrófono de la caja escribe lo que dices. Revisa el texto antes de enviarlo.', si: 'microfono' },
      'Quien administra el servidor elige la voz y el dictado en el Panel.',
    ],
  },
  {
    id: 'grupo',
    titulo: 'Quien creó la partida',
    icono: 'grupo',
    bloques: [
      'Puede cambiar el título, quitar a alguien, conceder un nivel y aprobar notas. Deshacer y repetir una respuesta lo puede hacer cualquiera.',
      { modo: 'Terminar', texto: 'Cierra la historia. Queda para leerla, ya nadie puede jugarla y los personajes salen libres con lo que ganaron.' },
      { modo: 'Borrar', texto: 'Quita la partida para todos, con su historia y sus mensajes. Los personajes quedan libres.' },
    ],
  },
  {
    id: 'compartido',
    titulo: 'Qué comparte con 5e',
    icono: 'compartido',
    bloques: [
      { modo: 'Lo mismo', texto: 'Cuenta, amigos, novedades, bloqueos, tamaño de letra y la configuración del servidor: inteligencia artificial, voz y permisos.' },
      { modo: 'Aparte', texto: 'Partidas, personajes y tema de color. Cada juego guarda los suyos.' },
    ],
  },
];

export const ACERCA = {
  parrafos: [
    'Open Game Master es un proyecto libre, con licencia MIT. Mesa DH es un módulo que reutiliza su motor para jugar con otras reglas.',
    'Mesa DH no es un producto oficial. El crédito de las reglas está en la última página del Libro de reglas.',
  ],
  motor: 'https://github.com/Lebbitheplow/open-game-master',
};
