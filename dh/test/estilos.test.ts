import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const web = fileURLToPath(new URL('../src/web', import.meta.url));

/** Los colores con número viven solo en styles/; lo demás los pide por su nombre (design-system/MASTER.md). */
test('ningún estilo fuera de styles/ trae un color suelto', () => {
  const sueltos = readdirSync(web, { recursive: true, encoding: 'utf8' })
    .filter((ruta) => ruta.endsWith('.css') && !/^(styles|motor)[\\/]/.test(ruta))
    .flatMap((ruta) => {
      const css = readFileSync(join(web, ruta), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      return (css.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map((color) => `${ruta}: ${color}`);
    });
  expect(sueltos).toEqual([]);
});

/** --panel, --tablon y compañía son pintura (velo y veta), no un color: borrarles la imagen, o pedirlos como color, deja la pieza transparente. */
test('ningún fondo pintado se borra a sí mismo', () => {
  const sinNotas = (ruta: string) => readFileSync(join(web, ruta), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const pinturas = [...sinNotas('styles/tokens.css').matchAll(/(--[\w-]+):\s*[^;]*(?:gradient|url)\(/g)].map((ficha) => ficha[1]!);
  expect(pinturas).toContain('--panel');
  const pintura = `var\\((?:${[...new Set(pinturas)].join('|')})\\)`;
  const borrada = new RegExp(`background-color:\\s*${pintura}|background:[^;]*${pintura}[\\s\\S]*background-image:\\s*none`);
  const transparentes = readdirSync(web, { recursive: true, encoding: 'utf8' })
    .filter((ruta) => ruta.endsWith('.css') && !/^motor[\\/]/.test(ruta))
    .flatMap((ruta) => [...sinNotas(ruta).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((regla) => borrada.test(regla[2]!))
      .map((regla) => `${ruta}: ${regla[1]!.trim().split('\n').pop()}`));
  expect(transparentes).toEqual([]);
});
