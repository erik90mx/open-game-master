// Una pestaña abierta desde antes de instalar una versión nueva pide pedazos que ya no existen.
// Se recarga sola, como mucho una vez por minuto: si vuelve a fallar, el problema es otro.
const CLAVE = 'mesa-dh.recarga';
const ESPERA_MS = 60_000;

export function vigilarVersion(): void {
  window.addEventListener('vite:preloadError', (evento) => {
    try {
      const ahora = Date.now();
      if (ahora - Number(sessionStorage.getItem(CLAVE)) < ESPERA_MS) return;
      sessionStorage.setItem(CLAVE, String(ahora));
    } catch {
      return; // Sin dónde anotarlo podría recargar sin fin.
    }
    evento.preventDefault();
    location.reload();
  });
}
