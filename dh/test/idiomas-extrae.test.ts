import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { describe, expect, test } from 'vitest';
import { analiza, frases } from '../tools/idiomas/extrae.mjs';
import { idiomas } from '../tools/idiomas/vite.mjs';

const RAIZ = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const CLIENTE = path.resolve(RAIZ, 'src/idiomas/cliente.ts');

describe('extracción de frases', () => {
  test('una frase JSX con huecos usa _t y guarda los valores', () => {
    const codigo = 'export function X({ n, m }) { return <p>{n} de {m} listas</p>; }';
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.frases).toEqual([{ clave: '{0} de {1} listas', valores: ['n', 'm'], linea: 1, tipo: 'jsx' }]);
    expect(r.codigo).toContain(`import { _t } from '${CLIENTE}';`);
    expect(r.codigo).toContain("<p>{_t('{0} de {1} listas', [n, m])}</p>");
  });

  test('la sigla de los puntos de vida es frase; las claves internas no', () => {
    const r = analiza("export const x = { res: 'hp', etiqueta: 'PV', tipo: 'pv' };", '/repo/src/web/x.ts');
    expect(r.frases.map((frase) => frase.clave)).toEqual(['PV']);
  });

  test('con un elemento JSX en un hueco usa _r y procesa el hueco', () => {
    const codigo = 'const x = <p>Hola <b>mundo</b></p>;';
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.codigo).toContain(`import { _t, _r } from '${CLIENTE}';`);
    expect(r.codigo).toContain("_r('Hola {0}', [<b>{_t('mundo')}</b>])");
    expect(r.frases.find((f) => f.clave === 'Hola {0}')?.valores).toEqual(['<b>mundo</b>']);
  });

  test("{' '} cuenta como un espacio y se respetan los bordes", () => {
    const codigo = "const x = <p> Hola{' '}mundo </p>;";
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.codigo).toContain("<p>{' ' + _t('Hola mundo') + ' '}</p>");
    expect(r.frases[0]?.clave).toBe('Hola mundo');
  });

  test('sin letras en el texto JSX no hay tramo: cada expresión va por su cuenta', () => {
    const codigo = "const x = <p>{'Hola'} · {'Adiós'}</p>;";
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.codigo).toContain("<p>{_t('Hola')} · {_t('Adiós')}</p>");
    expect(r.frases.map((f) => f.clave)).toEqual(['Hola', 'Adiós']);
    const limpio = analiza('const x = <p>{a} / {b}</p>;', '/repo/src/web/X.tsx');
    expect(limpio.frases).toEqual([]);
    expect(limpio.codigo).toBe('const x = <p>{a} / {b}</p>;');
  });

  test('los atributos de texto están en posición de texto', () => {
    const codigo = 'const x = <img alt={`Retrato de ${nombre}`} title="hola" data-x="Hola mundo" className="Hola mundo" />;';
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.frases).toEqual([
      { clave: 'Retrato de {0}', valores: ['nombre'], linea: 1, tipo: 'atributo:alt' },
      { clave: 'hola', valores: [], linea: 1, tipo: 'atributo:title' },
    ]);
    expect(r.codigo).toContain('alt={_t(\'Retrato de {0}\', [nombre])}');
    expect(r.codigo).toContain("title={_t('hola')}");
    expect(r.codigo).toContain('data-x="Hola mundo"');
    expect(r.codigo).toContain('className="Hola mundo"');
  });

  test('en posición de texto cualquier literal con letras es frase, también en ramas y as', () => {
    const codigo = "const x = <p>{a ? 'hola' : (b ?? 'adiós')} {c && 'sí'} {('no' as string)}</p>;";
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    for (const clave of ['hola', 'adiós', 'sí', 'no']) expect(r.frases.some((f) => f.clave === clave)).toBe(true);
    expect(r.codigo).toContain("_t('hola')");
    expect(r.codigo).toContain("_t('adiós')");
  });

  test('fuera de posición de texto solo dos palabras o una palabra con mayúscula inicial', () => {
    const codigo = "const a = 'Hola mundo'; const b = 'Hola'; const c = 'hola'; const d = '¿Qué?'; const e = '123 456';";
    const r = analiza(codigo, '/repo/src/web/X.ts');
    expect(r.frases.map((f) => f.clave)).toEqual(['Hola mundo', 'Hola', '¿Qué?']);
  });

  test('nunca traduce import/export, claves, tipos, comparaciones, case ni métodos excluidos', () => {
    const codigo = [
      "import x from 'Hola mundo';",
      "export { y } from 'Adiós mundo';",
      "const a = { 'Hola mundo': 'Buenos días' };",
      "type T = 'Hola mundo';",
      "const b = x === 'Hola mundo' ? 'Sí señor' : 'No señor';",
      "switch (x) { case 'Hola mundo': break; }",
      "const c = s.startsWith('Hola mundo') && s.includes('Adiós mundo');",
      "console.log('Hola mundo');",
      "const r = /Hola mundo/; const r2 = new RegExp('Hola mundo');",
    ].join('\n');
    const r = analiza(codigo, '/repo/src/web/X.ts');
    expect(r.frases.map((f) => f.clave)).toEqual(['Buenos días', 'Sí señor', 'No señor']);
    expect(r.codigo).toContain("x === 'Hola mundo' ? _t('Sí señor') : _t('No señor')");
    expect(r.codigo).toContain("'Hola mundo': _t('Buenos días')");
  });

  test('nunca traduce asignaciones a .name/.className ni atributos excluidos', () => {
    const codigo = [
      "x.name = 'Hola mundo';",
      "x.className = 'Hola mundo';",
      'const el = <div className="Hola mundo" id="Hola mundo" role="Hola mundo" style={{ color: \'Hola mundo\' }} aria-labelledby="Hola mundo" />;',
    ].join('\n');
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.frases).toEqual([]);
    expect(r.codigo).toBe(codigo);
  });

  test('nunca traduce listas de clases, CSS, rutas, teclas, métodos HTTP, Error ni nombres de error', () => {
    const valores = [
      'flex items-center',
      'crear__chip crear__chip--activo',
      'w-[10px]',
      'hover:bg-red',
      'color: red',
      'display: flex; gap: 1rem',
      'rgba(0, 0, 0, 0.5)',
      '/ruta/de/algo',
      './relativa',
      'https://ejemplo.com',
      'Enter',
      'Escape',
      'POST',
      'Error',
      'TypeError',
    ];
    for (const valor of valores) {
      const codigo = `const x = '${valor}';`;
      const r = analiza(codigo, '/repo/src/web/X.ts');
      expect(r.frases, valor).toEqual([]);
      expect(r.codigo, valor).toBe(codigo);
    }
  });

  test('las frases con mayúscula inicial no se confunden con CSS ni con clases', () => {
    const codigo = [
      'const a = `Escena: ${x} (${y})`;',
      'const b = `Partida: ${x}`;',
      'const c = `Rasgos: ${x}`;',
      "const d = 'Vicioso: más alcance';",
      'const e = `Listo: otra copia de ${x}. Cada una avanza por su cuenta.`;',
      "const f = 'La aplicación hace las cuentas: daño, Estrés, …; …';",
      "const g = '- Ninguno';",
      'const h = `- Uno de: ${x}`;',
    ].join('\n');
    const r = analiza(codigo, '/repo/src/web/X.ts');
    const claves = r.frases.map((f) => f.clave);
    expect(claves).toContain('Escena: {0} ({1})');
    expect(claves).toContain('Partida: {0}');
    expect(claves).toContain('Rasgos: {0}');
    expect(claves).toContain('Vicioso: más alcance');
    expect(claves).toContain('Listo: otra copia de {0}. Cada una avanza por su cuenta.');
    expect(claves).toContain('La aplicación hace las cuentas: daño, Estrés, …; …');
    expect(claves).toContain('- Ninguno');
    expect(claves).toContain('- Uno de: {0}');
  });

  test('las plantillas con etiqueta t y las llamadas t(clave, valores) son una frase y no cambian el código', () => {
    const etiqueta = 'const x = t`Capítulo ${n} de ${m}`;';
    const r = analiza(etiqueta, '/repo/src/server/libro.ts');
    expect(r.codigo).toBe(etiqueta);
    expect(r.frases).toEqual([
      { clave: 'Capítulo {0} de {1}', valores: ['n', 'm'], linea: 1, tipo: 'cadena' },
    ]);

    const condicion = "const x = t`Hola ${n === 1 ? 'carta' : 'cartas'}`;";
    const r2 = analiza(condicion, '/repo/src/server/libro.ts');
    expect(r2.codigo).toBe(condicion);
    expect(r2.frases.map((f) => f.clave)).toContain('Hola {0}');
    expect(r2.frases.find((f) => f.clave === 'Hola {0}')?.valores).toEqual(["n === 1 ? 'carta' : 'cartas'"]);
    expect(r2.frases.map((f) => f.clave)).toContain('carta');
    expect(r2.frases.map((f) => f.clave)).toContain('cartas');

    const llamada = "const x = t('Capítulo {0}', [n]); const y = t('Ninguno');";
    const r3 = analiza(llamada, '/repo/src/server/libro.ts');
    expect(r3.codigo).toBe(llamada);
    expect(r3.frases).toEqual([
      { clave: 'Capítulo {0}', valores: ['n'], linea: 1, tipo: 'cadena' },
      { clave: 'Ninguno', valores: [], linea: 1, tipo: 'cadena' },
    ]);
  });

  test('nunca es frase una cadena que empieza con una orden SQL en mayúsculas', () => {
    const codigo = [
      "const a = 'SELECT * FROM mensajes';",
      "const b = 'INSERT INTO mensajes VALUES (?)';",
      "const c = `UPDATE mensajes SET doc = ?`;",
      "const d = 'CREATE TABLE IF NOT EXISTS meta (key TEXT)';",
    ].join('\n');
    const r = analiza(codigo, '/repo/src/server/db.ts');
    expect(r.frases).toEqual([]);
    expect(r.codigo).toBe(codigo);
  });

  test('el primer comentario // idiomas: no en este archivo apaga el archivo entero', () => {
    const codigo = "// idiomas: no en este archivo\nconst x = 'Hola mundo';\nconst y = <p>Hola</p>;";
    const r = analiza(codigo, '/repo/src/gm/X.tsx');
    expect(r.frases).toEqual([]);
    expect(r.codigo).toBe(codigo);
    const otro = "// otra cosa\n// idiomas: no en este archivo\nconst x = 'Hola mundo';";
    expect(analiza(otro, '/repo/src/gm/X.ts').frases.map((f) => f.clave)).toEqual(['Hola mundo']);
  });

  test('los archivos que ningún jugador ve llevan el aviso en la primera línea', () => {
    const archivos = [
      'src/gm/names.ts', 'src/gm/context.ts', 'src/gm/suggest.ts', 'src/gm/helper.ts',
      'src/gm/memory.ts', 'src/gm/tools.ts', 'src/engine/gear-words.ts', 'src/engine/formula.ts',
      'src/shared/trato.ts', 'src/server/db.ts', 'src/server/relleno.ts', 'src/server/usage.ts',
      'src/gm/idioma.ts', 'src/gm/variety.ts', 'src/gm/tuteo.ts', 'src/gm/prose.ts',
    ];
    for (const rel of archivos) {
      expect(fs.readFileSync(path.join(RAIZ, rel), 'utf8').split('\n')[0], rel).toBe('// idiomas: no en este archivo');
    }
    for (const rel of ['src/engine/region.ts', 'src/web/crear/logica.ts']) {
      const r = analiza(fs.readFileSync(path.join(RAIZ, rel), 'utf8'), path.join(RAIZ, rel));
      const claves = r.frases.map((f) => f.clave);
      expect(claves, rel).not.toContain('a few hours');
      expect(claves, rel).not.toContain('Kael');
    }
  });

  test('los argumentos de una llamada no heredan la posición de texto', () => {
    const codigo = [
      "const a = <Campo error={primerError(errores, 'name')} />;",
      "const b = <p>{botonesArma(fisicas, 'fisica')} {botonesArma(x, 'sugerida')}</p>;",
      "const c = <p title={avisar('Listo')}>{poner('Dos palabras')}</p>;",
    ].join('\n');
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.frases.map((f) => f.clave)).toEqual(['Listo', 'Dos palabras']);
    expect(r.codigo).toContain("primerError(errores, 'name')");
    expect(r.codigo).toContain("botonesArma(fisicas, 'fisica')");
    expect(r.codigo).toContain("avisar(_t('Listo'))");
    expect(r.codigo).toContain("poner(_t('Dos palabras'))");
  });

  test('en error, una sola palabra en minúsculas sin acentos no es texto', () => {
    const codigo = 'const a = <Campo error="network" />; const b = <Campo error="Hola mundo" />;';
    const r = analiza(codigo, '/repo/src/web/X.tsx');
    expect(r.frases.map((f) => f.clave)).toEqual(['Hola mundo']);
    expect(r.codigo).toContain('error="network"');
    expect(r.codigo).toContain("error={_t('Hola mundo')}");
    const expresion = analiza("const a = <Campo error={'network'} />;", '/repo/src/web/X.tsx');
    expect(expresion.frases).toEqual([]);
  });

  test('una cadena con solo mayúsculas sueltas fuera de los huecos no es frase', () => {
    const codigo = [
      'const a = `M ${x} ${y}`;',
      'const b = `L ${x} ${y}`;',
      'const c = `${a} ${b} Z`;',
      'const d = `${a} y ${b}`;',
      'const e = `${a} o ${b}`;',
    ].join('\n');
    const r = analiza(codigo, '/repo/src/web/X.ts');
    expect(r.frases.map((f) => f.clave)).toEqual(['{0} y {1}', '{0} o {1}']);
    expect(r.codigo).toContain('const a = `M ${x} ${y}`;');
    expect(r.codigo).toContain('const c = `${a} ${b} Z`;');
    expect(r.codigo).toContain("const d = _t('{0} y {1}', [a, b]);");
    expect(r.codigo).toContain("const e = _t('{0} o {1}', [a, b]);");
  });

  test('vite-motor.mjs no se transforma pero sus cadenas con _t dan frases web', () => {
    const dir = fs.mkdtempSync(path.join(RAIZ, '.tmp-vite-motor-'));
    try {
      const archivo = path.join(dir, 'src', 'puertos', 'vite-motor.mjs');
      fs.mkdirSync(path.dirname(archivo), { recursive: true });
      const codigo = [
        'export const retoque = `',
        '  _t("Hola mundo")',
        "  _t('Adiós mundo')",
        '`;',
        "export const normal = 'No debe salir';",
        'export function f() { return _t("Tampoco"); }',
      ].join('\n');
      fs.writeFileSync(archivo, codigo);
      const r = analiza(codigo, archivo);
      expect(r.codigo).toBe(codigo);
      expect(r.frases.map((f) => [f.clave, f.linea])).toEqual([
        ['Hola mundo', 2],
        ['Adiós mundo', 3],
      ]);
      const lista = frases(dir);
      expect(lista.map((f) => [f.clave, f.grupo, f.donde])).toEqual([
        ['Adiós mundo', 'web', ['src/puertos/vite-motor.mjs:3']],
        ['Hola mundo', 'web', ['src/puertos/vite-motor.mjs:2']],
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('CARD_GRANT_FEATURES no se traduce porque se compara con nameEn', () => {
    const fuente = fs.readFileSync(path.join(RAIZ, 'src/engine/build.ts'), 'utf8');
    expect(fuente).toContain("// idiomas: no\nconst CARD_GRANT_FEATURES = new Set(['Prepared', 'Accomplished', 'Brilliant']);");
    const r = analiza(fuente, path.join(RAIZ, 'src/engine/build.ts'));
    for (const clave of ['Prepared', 'Accomplished', 'Brilliant']) {
      expect(r.frases.map((f) => f.clave)).not.toContain(clave);
    }
  });

  test('los avisos // idiomas: textos y // idiomas: no mandan en una declaración o propiedad', () => {
    const codigo = [
      '// idiomas: textos',
      "const a = 'hola';",
      '// idiomas: no',
      "const b = 'Hola mundo';",
      'const c = {',
      '  // idiomas: textos',
      "  d: 'adiós',",
      '  // idiomas: no',
      "  e: 'Buenos días',",
      '};',
    ].join('\n');
    const r = analiza(codigo, '/repo/src/web/X.ts');
    expect(r.frases.map((f) => f.clave)).toEqual(['hola', 'adiós']);
    expect(r.codigo).toContain("const a = _t('hola');");
    expect(r.codigo).toContain("const b = 'Hola mundo';");
    expect(r.codigo).toContain("d: _t('adiós')");
    expect(r.codigo).toContain("e: 'Buenos días'");
  });

  test('las condiciones se abren en una frase por caso y funden plantillas', () => {
    const codigo = "const s = `${n} carta${n === 1 ? '' : 's'}`;";
    const r = analiza(codigo, '/repo/src/web/X.ts');
    expect(r.codigo).toContain("const s = (n === 1) ? _t('{0} carta', [n]) : _t('{0} cartas', [n]);");
    expect(r.frases.map((f) => f.clave)).toEqual(['{0} carta', '{0} cartas']);
    expect(r.frases.every((f) => f.valores[0] === 'n')).toBe(true);

    const fusion = analiza('const s = `${n} ${n === 1 ? `${x} carta` : `${y} cartas`}`;', '/repo/src/web/X.ts');
    expect(fusion.frases.map((f) => f.clave)).toEqual(['{0} {1} carta', '{0} {1} cartas']);
    expect(fusion.frases[0]?.valores).toEqual(['n', 'x']);
    expect(fusion.frases[1]?.valores).toEqual(['n', 'y']);
  });

  test('&& con condición evidente se abre y las que sobran pasan de 8 quedan como hueco', () => {
    const uno = analiza("const s = `Hola ${activo && 'extra'}`;", '/repo/src/web/X.ts');
    expect(uno.codigo).toContain("(activo) ? _t('Hola extra') : _t('Hola') + ' '");

    const cuatro = analiza(
      "const s = `${a ? 'Carta' : 'Cartas'}${b ? ' Mesa' : ' Silla'}${c ? ' Roja' : ' Azul'}${d ? ' Grande' : ' Chica'}`;",
      '/repo/src/web/X.ts',
    );
    const claves = cuatro.frases.map((f) => f.clave);
    expect(claves.filter((k) => k.includes('Mesa') || k.includes('Silla'))).toHaveLength(8);
    expect(claves).toContain('Grande');
    expect(claves).toContain('Chica');
    expect(cuatro.frases.some((f) => f.clave.includes('{0}'))).toBe(true);
  });

  test('los bordes quedan fuera de la clave sin perder espacios', () => {
    const r = analiza("const a = '  Hola mundo  '; const b = ` Hola `;", '/repo/src/web/X.ts');
    expect(r.codigo).toContain("const a = '  ' + _t('Hola mundo') + '  ';");
    expect(r.codigo).toContain("const b = ' ' + _t('Hola') + ' ';");
  });

  test('solo agrega el import cuando se usa y nunca en src/idiomas', () => {
    expect(analiza('const x = 1;', '/repo/src/web/X.ts').codigo).toBe('const x = 1;');
    const idiomas = analiza("const x = 'Hola mundo';", '/repo/src/idiomas/otro.ts');
    expect(idiomas.codigo).toBe("const x = _t('Hola mundo');");
  });

  test('frases agrupa por clave, separa grupos y prefiere mesa', () => {
    const dir = fs.mkdtempSync(path.join(RAIZ, '.tmp-frases-'));
    try {
      const escribe = (rel: string, codigo: string) => {
        const ruta = path.join(dir, rel);
        fs.mkdirSync(path.dirname(ruta), { recursive: true });
        fs.writeFileSync(ruta, codigo);
      };
      escribe('src/web/a.tsx', "export const a = 'Hola mundo';");
      escribe('src/shared/b.ts', "export const b = 'Hola mundo';");
      escribe('src/web/motor/x.tsx', "export const x = 'No sale';");
      escribe('src/web/y.d.ts', "export declare const y: 'No sale';");
      escribe('src/puertos/vite-motor.mjs', "export const z = 'No sale';");
      const lista = frases(dir);
      expect(lista.map((f) => f.clave)).toEqual(['Hola mundo']);
      expect(lista[0]?.grupo).toBe('mesa');
      expect(lista[0]?.donde.sort()).toEqual(['src/shared/b.ts:1', 'src/web/a.tsx:1']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('el plugin transforma solo .ts/.tsx de las carpetas de la web y el motor', () => {
    const plugin = idiomas();
    expect(plugin.enforce).toBe('pre');
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/web/a.tsx')).not.toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/engine/a.ts')).not.toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/shared/a.ts')).not.toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/puertos/a.tsx')).not.toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/web/motor/a.tsx')).toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/puertos/vite-motor.mjs')).toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/web/a.d.ts')).toBeNull();
    expect(plugin.transform("const x = 'Hola mundo';", '/repo/src/server/a.ts')).toBeNull();
    expect(plugin.transform('const x = 1;', '/repo/src/web/a.ts')).toBeNull();
  });

  test('todo el código cambiado de web, engine, shared y puertos se analiza sin errores', () => {
    const dirs = ['src/web', 'src/puertos', 'src/engine', 'src/shared'];
    const archivos: string[] = [];
    const recorre = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const ruta = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name === 'motor') continue;
          recorre(ruta);
        } else if (/\.(?:ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) archivos.push(ruta);
      }
    };
    for (const d of dirs) recorre(path.join(RAIZ, d));
    for (const archivo of archivos) {
      const original = fs.readFileSync(archivo, 'utf8');
      const r = analiza(original, archivo);
      const segunda = analiza(r.codigo, archivo);
      expect(segunda.frases, path.relative(RAIZ, archivo)).toEqual([]);
      expect(parseSync(archivo, r.codigo).errors ?? []).toEqual([]);
    }
  });
});
