// Plugin de Vite/Vitest: cambia las frases del código por _t(…) / _r(…).
import { analiza } from './extrae.mjs';

function esArchivo(id) {
  if (typeof id !== 'string') return false;
  const archivo = id.split('?')[0].split('#')[0].replace(/\\/g, '/');
  if (!/\.(?:ts|tsx)$/i.test(archivo)) return false;
  if (/\.d\.ts$/i.test(archivo)) return false;
  if (/(^|\/)src\/web\/motor\//.test(archivo)) return false;
  if (/(^|\/)vite-motor\.mjs$/.test(archivo)) return false;
  return /(^|\/)src\/(?:web|puertos|engine|shared)\//.test(archivo);
}

export function idiomas() {
  return {
    name: 'idiomas',
    enforce: 'pre',
    transform(codigo, id) {
      if (!esArchivo(id)) return null;
      const resultado = analiza(codigo, id.split('?')[0].split('#')[0]);
      return resultado.codigo === codigo ? null : { code: resultado.codigo, map: null };
    },
  };
}

export default idiomas;
