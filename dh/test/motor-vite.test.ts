import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import postcss from 'postcss';
import { MOTOR } from '../src/puertos/alias.mjs';
import { motorApi, RETOQUES, soloRaton } from '../src/puertos/vite-motor.mjs';

function archivos(dir: string, salida: string[] = []): string[] {
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist'].includes(entrada.name)) continue;
    const ruta = path.join(dir, entrada.name);
    if (entrada.isDirectory()) archivos(ruta, salida);
    else salida.push(ruta);
  }
  return salida;
}

function contar(texto: string, buscado: string): number {
  let total = 0;
  let desde = 0;
  while (true) {
    const en = texto.indexOf(buscado, desde);
    if (en < 0) return total;
    total += 1;
    desde = en + buscado.length;
  }
}

const DEL_MOTOR = archivos(path.join(MOTOR, 'src'));
const porNombre = { get: (final: string) => DEL_MOTOR.find((ruta) => ruta.endsWith(`/${final}`)) };

describe('retoques de vite-motor', () => {
  test('la tabla no repite textos dentro de un archivo y cada uno aparece las veces dichas', () => {
    for (const [archivo, cambios] of Object.entries(RETOQUES)) {
      const ruta = porNombre.get(archivo);
      expect(ruta, `No existe motor/src/**/${archivo}`).toBeTruthy();
      expect(DEL_MOTOR.filter((otra) => otra.endsWith(`/${archivo}`)), `${archivo} se repite`).toHaveLength(1);
      const codigo = fs.readFileSync(ruta!, 'utf8');
      const vistos = new Set<string>();
      for (const [de, a, veces] of cambios) {
        expect(vistos.has(de), `${archivo} repite ${JSON.stringify(de)}`).toBe(false);
        vistos.add(de);
        expect(typeof a).toBe('string');
        expect(Number.isInteger(veces) && veces > 0, `${archivo}: veces de ${JSON.stringify(de)}`).toBe(true);
        expect(contar(codigo, de), `${archivo}: ${JSON.stringify(de)}`).toBe(veces);
      }
    }
  });

  test('si el texto esperado ya no aparece, la construcción falla con archivo y texto', () => {
    const plugin = motorApi();
    expect(() =>
      plugin.transform('const nada = 1;', '/repo/motor/src/app/campaigns/[campaignId]/regionPlaces.ts'),
    ).toThrow(/regionPlaces\.ts.*rgba\(20, 16, 10, 0\.8\)/s);
  });

  test('si cambia el final del menú de 5e, falla antes de ofrecer acciones ajenas en DH', () => {
    const archivo = porNombre.get('CampaignList.tsx')!;
    const codigo = fs.readFileSync(archivo, 'utf8').replace('</ContextMenu>', '</OtroMenu>');
    expect(() => motorApi().transform(codigo, archivo)).toThrow(/CampaignList\.tsx: cambió el bloque/);
  });
});

describe('el efecto de ratón, solo con ratón', () => {
  const junto = (css: string): string => css.replace(/\s+/g, '');
  const pasa = (css: string): string => junto(postcss([soloRaton]).process(css, { from: undefined }).css);

  test('separa lo que también vale en tacto y no envuelve dos veces', () => {
    expect(pasa('.a:hover, .a:active { color: red }')).toBe(
      junto('.a:active { color: red } @media (hover: hover) { .a:hover { color: red } }'),
    );
    const ya = '@media (hover: hover) and (pointer: fine) { .c:hover { color: red } }';
    expect(pasa(ya)).toBe(junto(ya));
  });

  test('deja entero lo que junta :hover con :active', () => {
    expect(pasa('.d:is(:hover, :active) { color: red }')).toBe(junto('.d:is(:hover, :active) { color: red }'));
  });
});
