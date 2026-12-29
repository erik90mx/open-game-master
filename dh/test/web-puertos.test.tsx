import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { calcularLista, genera } from '../tools/genera.mjs';
import { MOTOR } from '../src/puertos/alias.mjs';
import { aDh, deDh } from '../src/puertos/rutas.ts';
import Link from '../src/puertos/enlace.tsx';
import { go } from '../src/web/router.ts';
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from '../src/puertos/next-navigation.ts';
import {
  CapacidadesReales,
  hostOffers,
  offersStoryModel,
  useCapabilities,
  type ClientCapabilities,
} from '../src/puertos/capacidades.ts';
import { aplicaTema, setThemePanelOpen, useThemePanel, useThemePrefs, writeLettering, writeUiScale } from '../src/puertos/tema.ts';
import { AppearancePicker } from '../src/puertos/apariencia.tsx';
import { alcance, PageSection } from '../src/puertos/PageShell.tsx';
import { motorApi } from '../src/puertos/vite-motor.mjs';
import { forgetBrowserTableFeats } from '../src/puertos/olvida.ts';
import { Cabecera } from '../src/web/kit/Cabecera.tsx';
import AuthForm from '@/app/AuthForm';
import SettingsPage from '@/app/settings/page';
import AdminPage from '@/app/admin/page';
import FriendsPage from '@/app/friends/page';

const RAIZ = path.resolve(import.meta.dirname, '..');

const capacidadesReales = vi.hoisted(() => ({ valor: null as ClientCapabilities | null }));
const cuenta = vi.hoisted(() => ({ valor: null as import('../src/shared/types.ts').User | null | undefined, cierres: 0 }));

vi.mock('../src/web/store/me.ts', () => ({
  useMe: () => cuenta.valor,
  useVoice: () => false,
  cierraSesionLocal: () => {
    cuenta.cierres += 1;
  },
}));

vi.mock('../../src/lib/use-capabilities.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/use-capabilities.ts')>();
  return { ...real, useCapabilities: () => capacidadesReales.valor };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('rutas entre juegos', () => {
  test('tabla de ida y vuelta, subrutas, búsqueda y hash', () => {
    const pares: Array<[string, string]> = [
      ['/', '/'],
      ['/characters', '/personajes'],
      ['/rulebook', '/reglas'],
      ['/reference', '/reglas'],
      ['/settings', '/ajustes'],
      ['/admin', '/panel'],
      ['/friends', '/amigos'],
    ];
    for (const [motor, dh] of pares) {
      expect(aDh(motor)).toBe(dh);
      expect(deDh(dh)).toBe(motor === '/reference' ? '/rulebook' : motor);
    }
    expect(aDh('/characters/ana?x=1#ficha')).toBe('/personajes/ana?x=1#ficha');
    expect(deDh('/personajes/ana?x=1#ficha')).toBe('/characters/ana?x=1#ficha');
    expect(aDh('/rulebook/apendice?x#y')).toBe('/reglas/apendice?x#y');
    expect(deDh('/reglas/apendice?x#y')).toBe('/rulebook/apendice?x#y');
    expect(aDh('/reference/glosario')).toBe('/reglas/glosario');
    expect(aDh('/admin?tab=usage')).toBe('/panel?tab=usage');
    expect(deDh('/panel?tab=usage')).toBe('/admin?tab=usage');
    expect(aDh('/dh/reglas/uno?q=2#tres')).toBe('/reglas/uno?q=2#tres');
    expect(aDh('/dh')).toBe('/');
    expect(aDh('/dh/')).toBe('/');
    expect(deDh('/desconocida?x=1#y')).toBe('/desconocida?x=1#y');
    expect(aDh('/campaigns/1')).toBeNull();
    expect(aDh('/personajes')).toBeNull();
    expect(aDh('https://ejemplo.mx/x')).toBeNull();
    expect(aDh('characters')).toBeNull();
  });
});

describe('enlace del motor', () => {
  test('rutas internas van al router de la mesa y las demás a un enlace normal', () => {
    const interno = renderToStaticMarkup(
      createElement(
        Link,
        { href: '/characters/ana?x=1#ficha', replace: true, prefetch: false, scroll: false, className: 'enlace' },
        'Ana',
      ),
    );
    expect(interno).toContain('href="/dh/personajes/ana?x=1#ficha"');
    expect(interno).toContain('class="enlace"');
    expect(interno).not.toContain('prefetch');
    expect(interno).not.toContain('scroll');
    expect(interno).not.toContain('replace');

    const externo = renderToStaticMarkup(
      createElement(Link, { href: 'https://ejemplo.mx/x', prefetch: true, scroll: true }, 'Fuera'),
    );
    expect(externo).toContain('href="https://ejemplo.mx/x"');
    expect(externo).not.toContain('prefetch');
    expect(externo).not.toContain('scroll');

    const ajeno = renderToStaticMarkup(createElement(Link, { href: '/campaigns/1?a=1' }, 'Campaña'));
    expect(ajeno).toContain('href="/campaigns/1?a=1"');
  });
});

function ventanaFalsa(ruta = '/dh/') {
  const url = new URL(ruta, 'http://localhost');
  const datos = new Map<string, string>();
  const eventos = new Map<string, Set<(evento: unknown) => void>>();
  const empujadas: string[] = [];
  const reemplazadas: string[] = [];
  const asignadas: string[] = [];
  let desplazamientos = 0;
  const location = {
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    assign: (destino: string) => asignadas.push(destino),
    reload: () => undefined,
  };
  const aplicar = (destino: string) => {
    const siguiente = new URL(destino, 'http://localhost');
    location.pathname = siguiente.pathname;
    location.search = siguiente.search;
    location.hash = siguiente.hash;
  };
  const ventana = {
    location,
    history: {
      scrollRestoration: 'auto',
      pushState: (_estado: unknown, _titulo: string, destino: string) => {
        empujadas.push(destino);
        aplicar(destino);
      },
      replaceState: (_estado: unknown, _titulo: string, destino: string) => {
        reemplazadas.push(destino);
        aplicar(destino);
      },
      back: () => undefined,
      forward: () => undefined,
    },
    localStorage: {
      getItem: (clave: string) => datos.get(clave) ?? null,
      setItem: (clave: string, valor: string) => {
        datos.set(clave, String(valor));
      },
      removeItem: (clave: string) => {
        datos.delete(clave);
      },
    },
    scrollY: 0,
    scrollTo: () => {
      desplazamientos += 1;
    },
    addEventListener: (tipo: string, oyente: (evento: unknown) => void) => {
      if (!eventos.has(tipo)) eventos.set(tipo, new Set());
      eventos.get(tipo)?.add(oyente);
    },
    removeEventListener: (tipo: string, oyente: (evento: unknown) => void) => {
      eventos.get(tipo)?.delete(oyente);
    },
    dispatchEvent: (evento: { type?: string; [clave: string]: unknown }) => {
      for (const oyente of eventos.get(evento.type ?? '') ?? []) oyente(evento);
      return true;
    },
    matchMedia: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  };
  return { ventana, empujadas, reemplazadas, asignadas, datos, location, desplazamientos: () => desplazamientos };
}

describe('navegación y búsqueda', () => {
  test('usePathname y useSearchParams siguen la dirección, incluso con la misma ruta', () => {
    const falsa = ventanaFalsa('/dh/panel');
    vi.stubGlobal('window', falsa.ventana);
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      fn(0);
      return 0;
    });

    function Sonda() {
      const ruta = usePathname();
      const busqueda = useSearchParams();
      const params = useParams();
      const router = useRouter();
      return createElement(
        'span',
        null,
        `${ruta}|${busqueda?.get('tab') ?? 'sin'}|${Object.keys(params).length}|${typeof router.push}`,
      );
    }

    expect(renderToStaticMarkup(createElement(Sonda))).toContain('/admin|sin|0|function');
    go('/panel?tab=usage');
    expect(renderToStaticMarkup(createElement(Sonda))).toContain('/admin|usage|0|function');
    go('/panel?tab=reports');
    expect(renderToStaticMarkup(createElement(Sonda))).toContain('/admin|reports|0|function');
    expect(falsa.empujadas).toEqual(['/dh/panel?tab=usage', '/dh/panel?tab=reports']);
  });

  test('push y replace traducen rutas y lo ajeno va a location.assign', () => {
    const falsa = ventanaFalsa('/dh/');
    vi.stubGlobal('window', falsa.ventana);
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      fn(0);
      return 0;
    });
    let router: ReturnType<typeof useRouter> | undefined;
    function Captura() {
      router = useRouter();
      return null;
    }
    renderToStaticMarkup(createElement(Captura));
    router!.push('/characters/ana');
    router!.replace('/settings?tab=x');
    router!.push('/campaigns/1');
    router!.replace('https://fuera.mx/x');
    expect(falsa.empujadas).toEqual(['/dh/personajes/ana']);
    expect(falsa.reemplazadas).toEqual(['/dh/ajustes?tab=x']);
    expect(falsa.asignadas).toEqual(['/campaigns/1', 'https://fuera.mx/x']);
  });
});

function entornoTema() {
  const propiedades = new Map<string, string>();
  const dataset: Record<string, string> = {};
  const root = {
    style: {
      fontSize: '',
      setProperty: (clave: string, valor: string) => {
        propiedades.set(clave, valor);
      },
      getPropertyValue: (clave: string) => propiedades.get(clave) ?? '',
    },
    dataset,
  };
  vi.stubGlobal('document', { documentElement: root });
  vi.stubGlobal('navigator', { deviceMemory: 8 });
  const falsa = ventanaFalsa('/dh/');
  vi.stubGlobal('window', falsa.ventana);
  return { root, propiedades, dataset, falsa };
}

describe('tema compartido', () => {
  test('tamaño y letra usan las claves del 5e, sin tocar los colores', () => {
    const { root, propiedades, dataset, falsa } = entornoTema();
    writeUiScale(1.5);
    writeLettering('plain');
    expect(Object.fromEntries(falsa.datos)).toMatchObject({ 'odm.ui-scale': '1.5', 'odm.lettering': 'plain' });
    expect(root.style.fontSize).toBe('150%');
    expect(propiedades.get('--ui-scale')).toBe('1.5');
    expect(dataset.lettering).toBe('plain');
    expect(dataset.effects).toBe('full');
    expect(dataset).not.toHaveProperty('theme');
    expect(dataset).not.toHaveProperty('appearance');

    const Sonda = () => createElement('span', null, JSON.stringify(useThemePrefs()).replaceAll('"', ''));
    expect(renderToStaticMarkup(createElement(Sonda))).toContain('{scale:1.5,lettering:plain}');

    writeUiScale(1);
    writeLettering('book');
    expect(renderToStaticMarkup(createElement(Sonda))).toContain('{scale:1,lettering:book}');
    expect(falsa.datos.has('odm.ui-scale')).toBe(false);
    expect(falsa.datos.has('odm.lettering')).toBe(false);
    expect(root.style.fontSize).toBe('');
    expect(dataset).not.toHaveProperty('lettering');
  });

  test('un tamaño guardado fuera de rango o ilegible no rompe la página', () => {
    const { root, falsa } = entornoTema();
    for (const [guardado, esperado] of [['9', '150%'], ['0.2', '90%'], ['grande', ''], ['1.254', '125%']]) {
      falsa.datos.set('odm.ui-scale', guardado);
      aplicaTema();
      expect(root.style.fontSize).toBe(esperado);
    }
  });

  test('el panel abre y cierra', () => {
    entornoTema();
    const Sonda = () => createElement('span', null, String(useThemePanel().open));
    for (const abierto of [true, false]) {
      setThemePanelOpen(abierto);
      expect(renderToStaticMarkup(createElement(Sonda))).toContain(String(abierto));
    }
  });
});

describe('capacidades', () => {
  test('apagadas en los paneles de la mesa y las del servidor dentro de CapacidadesReales', () => {
    const Sonda = () => {
      const caps = useCapabilities();
      return createElement('span', null, `${caps && caps.stt.configured}|${hostOffers(caps, 'codex')}|${offersStoryModel(caps)}`);
    };
    const dentro = () => renderToStaticMarkup(createElement(CapacidadesReales, null, createElement(Sonda)));
    expect(renderToStaticMarkup(createElement(Sonda))).toContain('false|false|false');

    capacidadesReales.valor = {
      language: 'es',
      story: { configured: true, reachable: true },
      utility: { configured: true },
      images: { configured: true, reachable: true, backend: 'x' },
      tts: { configured: false, reachable: false },
      stt: { configured: true, backend: 'whisper' },
      voice: { enabled: true, mode: 'x' },
      features: { codex: true },
    };
    expect(dentro()).toContain('true|true|true');
    // Mientras no contesta, el motor recibe null: «todavía no sé», no «no hay».
    capacidadesReales.valor = null;
    expect(dentro()).toContain('null|true|true');
  });
});

describe('resolver del motor', () => {
  test('un puerto que importa el original por ruta relativa cuenta como pieza del motor', () => {
    const lista = calcularLista();
    expect(lista).toContain('/src/lib/use-capabilities.ts');
    expect(lista).toContain('/src/app/styles/account.css');
    expect(lista).toContain('/src/app/styles/appearance.css');
  });
});

describe('alcance de cada ajuste', () => {
  test('la cinta dice si vale para los dos juegos, sin pisar la que ya traiga la sección', () => {
    const pinta = (id: string | undefined, ribbon?: string) =>
      renderToStaticMarkup(<PageSection id={id} ribbon={ribbon} heading="Título">x</PageSection>).replaceAll('&amp;', '&');
    expect(pinta('admin-text')).toContain('>5e y DH<');
    expect(pinta('admin-images')).toContain('>Solo 5e<');
    expect(pinta('admin-text', 'Pendiente')).not.toContain('5e y DH');
    expect(pinta(undefined)).not.toContain('5e');
  });

  // Si el motor agrega una sección, alguien tiene que decidir a quién le sirve.
  test('ninguna sección del panel ni de los ajustes queda sin alcance', () => {
    const fuentes = ['app/admin', 'app/settings'].flatMap((dir) =>
      fs.readdirSync(path.join(MOTOR, 'src', dir)).map((nombre) => path.join(MOTOR, 'src', dir, nombre)),
    );
    const ids = fuentes.flatMap((ruta) => {
      const salida = motorApi().transform(fs.readFileSync(ruta, 'utf8'), ruta)?.code ?? fs.readFileSync(ruta, 'utf8');
      return [...salida.matchAll(/<PageSection\s+id="([^"]+)"/g)].map((m) => m[1]!);
    });
    expect(ids.length).toBeGreaterThan(18);
    expect(ids.filter((id) => !alcance(id))).toEqual([]);
  });
});

describe('piezas listas', () => {
  test('las cuatro páginas del motor se importan como componentes', () => {
    expect([AuthForm, SettingsPage, AdminPage, FriendsPage].every((pagina) => typeof pagina === 'function')).toBe(true);
  });

  test('no hay temas que elegir, y olvidar las dotes de 5e cierra la sesión de esta página', () => {
    expect(renderToStaticMarkup(createElement(AppearancePicker, {}))).toContain('Cada juego tiene su propio tema.');
    cuenta.cierres = 0;
    forgetBrowserTableFeats();
    expect(cuenta.cierres).toBe(1);
  });

  test('la cabecera del motor recibe a la persona de DH', () => {
    const pinta = () => renderToStaticMarkup(createElement(Cabecera));
    cuenta.valor = { id: 'u1', name: 'Ana', avatar: '/ana.png', isAdmin: true, deletionDueAt: '2026-12-31T00:00:00.000Z' };
    const html = pinta();
    expect(html).toContain('Open Game Master');
    expect(html).toContain('href="/dh/"');
    expect(html).toContain('/ana.png');
    expect(html).toContain('role="status"');
    // Sin sesión, o antes de saberla, queda la marca y no se pregunta por otro lado.
    cuenta.valor = undefined;
    expect(pinta()).toContain('Open Game Master');
    expect(pinta()).not.toContain('<button');
  });
});

describe('las cuatro páginas del motor compilan', () => {
  test('npm run build con una entrada temporal que las importa', () => {
    const dir = fs.mkdtempSync(path.join(RAIZ, '.tmp-puertos-'));
    const relativo = path.basename(dir);
    try {
      fs.writeFileSync(
        path.join(dir, 'index.html'),
        '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/entrada.tsx"></script></body></html>\n',
      );
      fs.writeFileSync(
        path.join(dir, 'entrada.tsx'),
        [
          "import AuthForm from '@/app/AuthForm';",
          "import SettingsPage from '@/app/settings/page';",
          "import AdminPage from '@/app/admin/page';",
          "import FriendsPage from '@/app/friends/page';",
          'export { AuthForm, SettingsPage, AdminPage, FriendsPage };',
          '',
        ].join('\n'),
      );
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const resultado = spawnSync(
        npm,
        ['run', 'build', '--', '--config', 'vite.config.ts', relativo, '--outDir', path.join(relativo, 'dist')],
        { cwd: RAIZ, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 120000 },
      );
      expect(resultado.status, `${resultado.stderr}\n${resultado.stdout}`).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      genera();
    }
  }, 120000);
});
