/** Carpeta del sitio donde vive el juego, junto a Open Game Master. La usan servidor, web y Vite. */
export const RUTA_BASE = '/dh';

/** Donde este servidor contesta a los paneles de Open Game Master con sus mismas rutas y formas. */
export const RUTA_MOTOR = `${RUTA_BASE}/api/motor`;

/** Nombre del juego. «DH» es como lo abrevia su comunidad: la licencia del SRD no deja usar «Daggerheart» en títulos, solo como texto descriptivo. */
export const NOMBRE_JUEGO = 'Mesa DH';
