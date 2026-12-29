import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BookOpen, Clock, ListChecks } from 'lucide-react';
import { describe, expect, test } from 'vitest';
import { SubTabs } from '@/app/campaigns/[campaignId]/SessionTabs';
import { buildItemSheet, describeContentEntry } from '../src/puertos/ayuda.ts';
import { ShareCampaignProvider, useShareCampaign } from '../src/puertos/compartir-contexto.ts';
import { nombreDeArchivo, textoDeCompartir, useShare } from '../src/puertos/compartir.ts';
import { chapterCard, mapCard, passageCard } from '../src/puertos/compartir-specs.ts';
import { useT, useTp } from '../src/puertos/idioma.ts';
import '../src/puertos/textos-mesa.ts';
import { OfferCopies } from '../src/puertos/make-it-yours.ts';
import { useParams, usePathname, useRouter, useSearchParams } from '../src/puertos/next-navigation.ts';
import { useSharedRecord } from '../src/puertos/shared-record.ts';
import { ExportMenu, NpcReviewPanel, OverworldAuthoring } from '../src/puertos/vacios.ts';
import { motorApi } from '../src/puertos/vite-motor.mjs';
import { estadoInicialTabla, mergeLiveEvent } from '../src/web/store/merge.ts';
import { fraseLugar, ordenarLugares, type LugarMotor } from '../src/web/table/datos.ts';
import {
  PESTANAS_MOTOR,
  accionHistorial,
  buildPanelTabs,
  claveRefresco,
  esPestana,
  hashDePestana,
  navegarHash,
  pestanaDeHash,
  pestanaVisible,
} from '../src/web/table/pestanas.ts';
import type { CampaignView } from '../src/shared/types.ts';

const t = (clave: string) => clave;

describe('pestañas de la mesa', () => {
  test('ids visibles del motor: sin DM, lead, mundo, contexto ni ajustes', () => {
    expect(PESTANAS_MOTOR).toEqual(['party', 'battle', 'map', 'story', 'notes', 'chat']);
    const base = buildPanelTabs(t, { enCombate: false, miembros: 2 }).map(([id]) => id);
    expect(base).toEqual(['party', 'map', 'story', 'notes', 'chat']);
    const combate = buildPanelTabs(t, { enCombate: true, miembros: 2 }).map(([id]) => id);
    expect(combate).toEqual(['party', 'battle', 'map', 'story', 'notes', 'chat']);
    expect(combate).not.toContain('dm');
    expect(combate).not.toContain('lead');
    expect(combate).not.toContain('world');
    expect(combate).not.toContain('context');
    expect(combate).not.toContain('settings');
    expect(buildPanelTabs(t, { enCombate: false, miembros: 1 }).map(([id]) => id)).not.toContain('chat');
    expect(buildPanelTabs(t, { enCombate: false, miembros: 0 }).map(([id]) => id)).not.toContain('chat');
    expect(buildPanelTabs(t, { enCombate: false, miembros: 2 }).map(([id]) => id)).toContain('chat');
    expect(esPestana('story')).toBe(true);
    expect(esPestana('dm')).toBe(false);
  });

  test('hash: mesa a panel empuja, entre paneles reemplaza y desconocido es mesa', () => {
    expect(pestanaDeHash('#story')).toBe('story');
    expect(pestanaDeHash('#party?x=1')).toBe('party');
    expect(pestanaDeHash('#inventada')).toBeNull();
    expect(pestanaDeHash('')).toBeNull();
    expect(pestanaDeHash(null)).toBeNull();
    expect(hashDePestana('notes')).toBe('#notes');
    expect(hashDePestana(null)).toBe('');

    expect(accionHistorial(null, 'story')).toBe('empujar');
    expect(accionHistorial('party', 'story')).toBe('reemplazar');
    expect(accionHistorial('story', 'story')).toBe('nada');
    expect(accionHistorial('story', null)).toBe('reemplazar');

    const llamadas: string[] = [];
    const historial = {
      pushState: (_d: unknown, _t: string, url?: string | null) => llamadas.push(`push ${url}`),
      replaceState: (_d: unknown, _t: string, url?: string | null) => llamadas.push(`replace ${url}`),
    };
    expect(navegarHash(historial, null, 'story', '/dh/partida/uno')).toBe('empujar');
    expect(navegarHash(historial, 'story', 'map', '/dh/partida/uno')).toBe('reemplazar');
    expect(navegarHash(historial, 'map', null, '/dh/partida/uno')).toBe('reemplazar');
    expect(llamadas).toEqual([
      'push /dh/partida/uno#story',
      'replace /dh/partida/uno#map',
      'replace /dh/partida/uno',
    ]);
  });

  test('pestanaVisible elige según ancho, pelea y disponibles', () => {
    const todos = ['party', 'battle', 'map', 'story', 'notes', 'chat'] as const;
    expect(pestanaVisible({ elegida: 'story', ancha: true, enCombate: true, disponibles: todos })).toBe('battle');
    expect(
      pestanaVisible({ elegida: 'story', ancha: true, enCombate: true, enPelea: 'map', disponibles: todos }),
    ).toBe('map');
    expect(
      pestanaVisible({ elegida: 'story', ancha: true, enCombate: true, enPelea: 'battle', disponibles: todos }),
    ).toBe('battle');
    expect(pestanaVisible({ elegida: 'story', ancha: true, enCombate: false, disponibles: todos })).toBe('story');
    expect(pestanaVisible({ elegida: 'battle', ancha: true, enCombate: false, disponibles: todos })).toBe('party');
    expect(
      pestanaVisible({ elegida: 'chat', ancha: true, enCombate: false, disponibles: ['party', 'map'] }),
    ).toBe('party');
    expect(pestanaVisible({ elegida: null, ancha: true, enCombate: false, disponibles: todos })).toBe('party');
    expect(pestanaVisible({ elegida: 'notes', ancha: false, enCombate: true, disponibles: todos })).toBe('notes');
    expect(pestanaVisible({ elegida: 'battle', ancha: false, enCombate: true, disponibles: todos })).toBe('battle');
    expect(pestanaVisible({ elegida: 'chat', ancha: false, enCombate: false, disponibles: ['party'] })).toBeNull();
    expect(pestanaVisible({ elegida: null, ancha: false, enCombate: false, disponibles: todos })).toBeNull();
    expect(
      pestanaVisible({ elegida: 'map', ancha: false, enCombate: false, disponibles: new Set(['map']) }),
    ).toBe('map');
  });

  test('clave de refresco: solo diario, capítulos, cuentas o lugar de la vista', () => {
    const vista = {
      id: 'mesa',
      title: 'La costa',
      version: 1,
      scene: { place: 'El faro', text: 'Llueve', kind: 'exploration' },
      journal: [{ id: 'j1', title: 'Faro' }],
      chapters: [{ number: 1, title: 'Inicio', summary: 'Empieza' }],
      chapter: { number: 1, title: 'Inicio' },
      countdowns: [{ id: 'c1', name: 'Marea', now: 1, start: 4 }],
      members: [{ userId: 'a' }],
      turn: { status: 'idle' },
    };
    const base = claveRefresco(vista);
    expect(claveRefresco({ ...vista, version: 9, title: 'Otra', members: [], turn: { status: 'writing' } })).toBe(base);
    expect(claveRefresco({ ...vista, scene: { ...vista.scene, text: 'Escampa' } })).toBe(base);
    expect(claveRefresco({ ...vista, scene: { ...vista.scene, place: 'El muelle' } })).not.toBe(base);
    expect(claveRefresco({ ...vista, journal: [{ id: 'j2', title: 'Muelle' }] })).not.toBe(base);
    expect(claveRefresco({ ...vista, chapters: [{ number: 2, title: 'Después', summary: 'Sigue' }] })).not.toBe(base);
    expect(claveRefresco({ ...vista, chapter: { number: 2, title: 'Después' } })).not.toBe(base);
    expect(claveRefresco({ ...vista, countdowns: [{ id: 'c1', name: 'Marea', now: 2, start: 4 }] })).not.toBe(base);
    expect(claveRefresco(null)).toBe('');
    const viva = { ...vista };
    const primera = claveRefresco(viva);
    viva.journal = [{ id: 'j3', title: 'Cambio' }];
    expect(claveRefresco(viva)).toBe(primera);
    expect(claveRefresco({ ...viva })).not.toBe(primera);
  });

  test('prefijo de campañas reescrito solo bajo motor/src', () => {
    const plugin = motorApi();
    const codigo =
      'fetch(`/api/campaigns/${id}/notes`); fetch("/api/profile"); fetch("/api/stt"); fetch("/api/upload"); fetch("/api/content/x"); const a = "/assets/x.png";';
    const salida = plugin.transform(codigo, '/repo/motor/src/app/campaigns/[campaignId]/NotesPanel.tsx');
    expect(salida).not.toBeNull();
    expect(salida?.code).toContain('/dh/api/motor/campaigns/${id}/notes');
    expect(salida?.code).not.toContain('/api/campaigns/');
    expect(salida?.code).toContain('/api/profile');
    expect(salida?.code).toContain('/api/stt');
    expect(salida?.code).toContain('/api/upload');
    expect(salida?.code).toContain('/api/content/x');
    expect(salida?.code).toContain('/assets/x.png');
    expect(plugin.transform(codigo, '/repo/src/web/table/PanelNotas.tsx')).toBeNull();
  });

  test('contador side en el store', () => {
    const inicial = estadoInicialTabla();
    expect(inicial.side).toBe(0);
    const uno = mergeLiveEvent(inicial, { type: 'side' });
    expect(uno.side).toBe(1);
    const dos = mergeLiveEvent(uno, { type: 'side' });
    expect(dos.side).toBe(2);
    expect(dos.view).toBeNull();
  });

  test('puertos: ayuda vacía, share, capacidades, navegación y vacíos', async () => {
    expect(describeContentEntry({})).toBeNull();
    expect(buildItemSheet('x', [])).toBeNull();

    const entrada = { title: 'Capítulo 2', summary: 'La marea sube.' };
    expect(chapterCard(entrada)).toBe(entrada);
    expect(mapCard(entrada)).toBe(entrada);
    expect(passageCard(entrada)).toBe(entrada);
    const texto = textoDeCompartir({ kind: 'card', spec: entrada });
    expect(texto.title).toBe('Capítulo 2');
    expect(texto.text).toContain('Capítulo 2');
    expect(texto.text).toContain('La marea sube.');

    expect(nombreDeArchivo('El Último Bastión')).toBe('el-ultimo-bastion.png');
    expect(nombreDeArchivo('   ')).toBe('mapa.png');
    expect(nombreDeArchivo('x'.repeat(80))).toBe(`${'x'.repeat(60)}.png`);

    const capitulo = textoDeCompartir({
      kind: 'card',
      label: 'Capítulo 2',
      spec: chapterCard({ title: 'Capítulo 2', summary: 'La marea sube.' }),
      sources: {},
    });
    expect(capitulo).toEqual({ title: 'Capítulo 2', text: 'Capítulo 2\n\nLa marea sube.' });

    function SondaShare() {
      const { dialog } = useShare();
      return createElement('span', { 'data-dialog': String(dialog) });
    }
    expect(renderToStaticMarkup(createElement(SondaShare))).toContain('data-dialog="null"');

    function SondaContexto() {
      const where = useShareCampaign();
      return createElement('span', null, where ? `${where.campaignId}:${where.campaignName}` : 'ninguna');
    }
    expect(
      renderToStaticMarkup(
        createElement(
          ShareCampaignProvider,
          { value: { campaignId: 'c1', campaignName: 'La costa' } },
          createElement(SondaContexto),
        ),
      ),
    ).toContain('c1:La costa');

    function SondaNav() {
      const params = useSearchParams();
      const ruta = usePathname();
      const router = useRouter();
      const rutaParams = useParams();
      return createElement(
        'span',
        null,
        `${params.size}|${ruta}|${typeof router.push}|${Object.keys(rutaParams).length}`,
      );
    }
    expect(renderToStaticMarkup(createElement(SondaNav))).toContain('0|/|function|0');

    const shared = useSharedRecord('region', 'r1', false);
    expect(shared.hold.state).toBe('solo');
    expect(shared.locked).toBe(false);
    expect(typeof shared.clashed).toBe('function');

    function SondaHijos() {
      return createElement(OfferCopies, null, createElement('span', null, 'hijos'));
    }
    expect(renderToStaticMarkup(createElement(SondaHijos))).toContain('hijos');
    expect(OverworldAuthoring({})).toBeNull();
    expect(ExportMenu({})).toBeNull();
    expect(NpcReviewPanel({})).toBeNull();

    expect(useT()('The GM')).toBe('El DJ');
    expect(useT()('GM secret')).not.toMatch(/\bGM\b/);
    expect(useT()('Codex')).toBe('Códice');
    expect(useT()('Done')).toBe('Completada');
    expect(useT()('Close')).toBe('Cerrar');
    expect(useT()('Close', { context: 'table.bonds.tier.close' })).toBe('Cercano');
    expect(useT()('New')).toBe('Nueva');
    expect(useT()('New', { context: 'table.sideChat.new' })).toBe('Nuevo');
    expect(useT()('No side chats yet. Whisper a party member from their card, or start one here.')).toBe(
      'Aún no hay chats privados. Empieza uno aquí.',
    );
    expect(useTp()('{n} tile', '{n} tiles', { count: 2, n: 2 })).toBe('2 losetas');
  });

  test('lugares: actual, visitados y conocidos; dentro de cada grupo por nombre en español', () => {
    const lugar = (
      id: string,
      name: string,
      visited: boolean,
      isCurrent: boolean,
      parentName: string | null = null,
    ): LugarMotor => ({ id, name, parentName, visited, isCurrent });
    const ordenados = ordenarLugares([
      lugar('c', 'Zoco', false, false),
      lugar('v2', 'Árbol', true, false),
      lugar('v1', 'Bosque', true, false),
      lugar('k2', 'Ñandú', false, false),
      lugar('k1', 'Nido', false, false),
      lugar('a', 'Puerto', true, true),
      lugar('v3', 'Casa', true, false),
    ]);
    expect(ordenados.map((l) => l.id)).toEqual(['a', 'v2', 'v1', 'v3', 'k1', 'k2', 'c']);
    expect(fraseLugar(ordenados[0]!)).toBe('Aquí están');
    expect(fraseLugar(lugar('p', 'El Faro', true, true, 'Costa de Hollowmere'))).toBe(
      'Aquí están, en Costa de Hollowmere',
    );
    expect(fraseLugar(lugar('p', 'El Faro', true, false, 'Costa de Hollowmere'))).toBe(
      'Ya estuvieron aquí, en Costa de Hollowmere',
    );
    expect(fraseLugar(lugar('x', 'Cripta', false, false))).toBe('Sin visitar');
  });

  test('SubTabs del motor pinta las pestañas y marca la activa', () => {
    const html = renderToStaticMarkup(
      createElement(SubTabs<'story' | 'codex' | 'quests'>, {
        tabs: [
          ['story', 'Capítulos', BookOpen],
          ['codex', 'Códice', Clock],
          ['quests', 'Misiones', ListChecks],
        ],
        value: 'story',
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('Capítulos');
    expect(html).toContain('Códice');
    expect(html).toContain('Misiones');
    expect(html).toContain('data-on=""');
  });
});

// Keep CampaignView referenced for type-level compatibility of view-like fixtures.
export type _Vista = CampaignView;
