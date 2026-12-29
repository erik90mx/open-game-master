import type { ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server';

/** Como renderToStaticMarkup, pero espera a las páginas perezosas. */
export async function pinta(elemento: ReactNode): Promise<string> {
  const salida = await renderToReadableStream(elemento);
  await salida.allReady;
  return new Response(salida).text();
}
