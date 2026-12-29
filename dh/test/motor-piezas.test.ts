import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, test } from 'vitest';
import { genera } from '../tools/genera.mjs';

const RAIZ = path.resolve(import.meta.dirname, '..');

function correrNode(codigo: string): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(
    process.execPath,
    ['--import', path.join(RAIZ, 'src/puertos/registro.mjs'), '--input-type=module', '-e', codigo],
    { cwd: RAIZ, encoding: 'utf8' },
  );
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe('módulos del motor', () => {
  test('los módulos de servidor del motor se importan en Node con el registro', () => {
    const r = correrNode(
      [
        'await import("@/lib/model-client");',
        'await import("@/lib/tts-render");',
        'await import("@/lib/tts-segments");',
        'await import("@/lib/dm/job-control");',
        'console.log("ok");',
      ].join('\n'),
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('ok');
  });

  test('los estilos del motor no alcanzan nuestros elementos', () => {
    genera();
    const globales: string[] = [];
    postcss.parse(fs.readFileSync(path.join(RAIZ, 'src/web/motor/estilos.gen.css'), 'utf8')).walkRules((regla) => {
      const dentro = regla.parent as postcss.AtRule | undefined;
      if (dentro?.type === 'atrule' && dentro.name.endsWith('keyframes')) return;
      for (const selector of regla.selectors) {
        const conClase = /\.-?[A-Za-z_]/.test(selector.replace(/:not\([^()]*\)/g, ''));
        const pildora = /\[data-pill-/.test(selector);
        if (!conClase && !selector.includes('[role="dialog"]') && !pildora) globales.push(selector);
      }
    });
    expect(globales).toEqual([]);
  });

  test('los estilos conservan la píldora viajera y dejan fuera las pestañas globales', () => {
    genera();
    const css = fs.readFileSync(path.join(RAIZ, 'src/web/motor/estilos.gen.css'), 'utf8');
    expect(css).toContain('[data-pill-ready] > [data-on]');
    expect(css).toContain('[data-pill-group] button');
    expect(css).not.toContain('[role="tablist"] [role="tab"]');
  });

  test('un puerto gana sobre @/*', () => {
    const r = correrNode(
      [
        'const a = await import("@/lib/db/app-settings");',
        'const l = await import("@/lib/locale");',
        'a.setAppSetting("clave", 7);',
        'console.log(a.getAppSetting("clave", 0), a.getGlobalConfig().serverLanguage, l.useT()("Center and fit"), l.useT()("Image is larger than {size}MB.", { size: 2 }));',
      ].join('\n'),
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('7 english Centrar La imagen pasa de 2 MB.');
  });
});
