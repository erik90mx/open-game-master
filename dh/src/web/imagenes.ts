// Las ilustraciones del motor que no vienen en esta instalación se esconden en cuanto fallan.
let instalado = false;

function imagenDe(evento: Event): HTMLImageElement | null {
  const objetivo = evento.target as HTMLImageElement | null;
  if (!objetivo || objetivo.tagName !== 'IMG') return null;
  const src = objetivo.getAttribute('src') ?? '';
  return src.startsWith('/assets/') ? objetivo : null;
}

export function vigilarImagenes(): void {
  if (instalado || typeof document === 'undefined') return;
  instalado = true;
  document.addEventListener(
    'error',
    (evento) => {
      const img = imagenDe(evento);
      if (img) img.setAttribute('data-rota', '');
    },
    true,
  );
  document.addEventListener(
    'load',
    (evento) => {
      const img = imagenDe(evento);
      if (img) img.removeAttribute('data-rota');
    },
    true,
  );
}
