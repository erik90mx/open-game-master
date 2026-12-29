import { describe, expect, test } from 'vitest';
import { tutear } from '../src/gm/tuteo.ts';
import { loadContent } from '../src/server/content.ts';
import { createTurns } from '../src/gm/turn.ts';
import { scriptedLlm } from '../src/gm/llm.ts';
import { createFakeBase, gameWith } from './dj-base.ts';
import { makePc } from './motor-partida-fixture.ts';

interface ContentText {
  path: string;
  value: string;
}

function collectStrings(value: unknown, path: string, out: ContentText[]): void {
  if (typeof value === 'string') {
    out.push({ path, value });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, `${path}[${index}]`, out));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      collectStrings(item, `${path}.${key}`, out);
    }
  }
}

describe('tutear la narración', () => {
  test('ejemplos con signos y mayúsculas', () => {
    expect(tutear('¡Apuntá al bicho y cerrá la boca!')).toBe('¡Apunta al bicho y cierra la boca!');
    expect(tutear('¡APUNTÁ AL BICHO Y CERRÁ LA BOCA!')).toBe('¡APUNTA AL BICHO Y CIERRA LA BOCA!');
    expect(tutear('mirad el agua y no toquéis nada')).toBe('miren el agua y no toquen nada');
    expect(tutear('Mirad el agua y no toquéis nada.')).toBe('Miren el agua y no toquen nada.');
    expect(tutear('cerrá')).toBe('cierra');
    expect(tutear('Cerrá')).toBe('Cierra');
    expect(tutear('CERRÁ')).toBe('CIERRA');
    expect(tutear('cerrás')).toBe('cierras');
    expect(tutear('no cerrés')).toBe('no cierres');
    expect(tutear('cerrad')).toBe('cierren');
    expect(tutear('toquéis')).toBe('toquen');
    expect(tutear('cerréis')).toBe('cierren');
    expect(tutear('veréis')).toBe('verán');
    expect(tutear('lleguéis')).toBe('lleguen');
    expect(tutear('llegués')).toBe('llegues');
    expect(tutear('crucéis')).toBe('crucen');
    expect(tutear('crucés')).toBe('cruces');
    expect(tutear('empecéis')).toBe('empiecen');
    expect(tutear('empecés')).toBe('empieces');
    expect(tutear('toqués')).toBe('toques');
  });

  test('frases completas de las dos primeras líneas', () => {
    const frase1 =
      'El DJ debe hablar en español neutro: «tú» a uno y «ustedes» a varios. El modelo se resbala cada tanto en boca de un personaje («¡Apuntá al bicho y cerrá la boca!», «mirad el agua y no toquéis nada») y, si queda en el historial, lo repite.';
    const esperada1 =
      'El DJ debe hablar en español neutro: «tú» a uno y «ustedes» a varios. El modelo se resbala cada tanto en boca de un personaje («¡Apunta al bicho y cierra la boca!», «miren el agua y no toquen nada») y, si queda en el historial, lo repite.';
    expect(tutear(frase1)).toBe(esperada1);
    const frase2 =
      'Igual que la extensión `/srv/ejemplo/st-tuteo/index.js` (léela: `MAP`, bordes Unicode, `convertir`), se corrige antes de guardar.';
    expect(tutear(frase2)).toBe(frase2);
  });

  test('imperativos con pronombres', () => {
    expect(tutear('cerrala')).toBe('ciérrala');
    expect(tutear('Cerrala')).toBe('Ciérrala');
    expect(tutear('CERRALA')).toBe('CIÉRRALA');
    expect(tutear('cerralo')).toBe('ciérralo');
    expect(tutear('callate')).toBe('cállate');
    expect(tutear('Callate')).toBe('Cállate');
    expect(tutear('CALLATE')).toBe('CÁLLATE');
    expect(tutear('decime')).toBe('dime');
    expect(tutear('Decime')).toBe('Dime');
    expect(tutear('DECIME')).toBe('DIME');
    expect(tutear('dejadlo')).toBe('déjenlo');
    expect(tutear('Dejadlo')).toBe('Déjenlo');
    expect(tutear('callaos')).toBe('cállense');
    expect(tutear('Callaos')).toBe('Cállense');
    expect(tutear('soltala')).toBe('suéltala');
    expect(tutear('hacelo')).toBe('hazlo');
  });

  test('pronombres, posesivos y os', () => {
    expect(tutear('con vos')).toBe('contigo');
    expect(tutear('Con vos')).toBe('Contigo');
    expect(tutear('CON VOS')).toBe('CONTIGO');
    expect(tutear('a vos')).toBe('a ti');
    expect(tutear('para vos')).toBe('para ti');
    expect(tutear('de vos')).toBe('de ti');
    expect(tutear('vos')).toBe('tú');
    expect(tutear('Vos')).toBe('Tú');
    expect(tutear('VOS')).toBe('TÚ');
    expect(tutear('Vos sos')).toBe('Tú eres');
    expect(tutear('sos')).toBe('eres');
    expect(tutear('Sos')).toBe('Eres');
    expect(tutear('SOS')).toBe('SOS');
    expect(tutear('vosotros')).toBe('ustedes');
    expect(tutear('Vosotras')).toBe('Ustedes');
    expect(tutear('VOSOTROS/AS')).toBe('USTEDES');
    expect(tutear('vuestro vuestra vuestros vuestras')).toBe('su su sus sus');
    expect(tutear('Vuestros')).toBe('Sus');
    expect(tutear('sois vais')).toBe('son van');
    expect(tutear('os movéis')).toBe('se mueven');
    expect(tutear('no os toquéis')).toBe('no se toquen');
    expect(tutear('Os vais')).toBe('Se van');
    expect(tutear('os digo')).toBe('les digo');
    expect(tutear('Os digo')).toBe('Les digo');
  });

  test('formas ambiguas y -ís de vosotros', () => {
    expect(tutear('salí abrí viví escribí subí recibí decidí')).toBe(
      'salí abrí viví escribí subí recibí decidí',
    );
    expect(tutear('bebé creé está')).toBe('bebé creé está');
    expect(tutear('Bebé Creé Está')).toBe('Bebé Creé Está');
    expect(tutear('SOS')).toBe('SOS');
    expect(tutear('decí vení')).toBe('di ven');
    expect(tutear('vivís salís decís escribís sentís venís')).toBe(
      'vives sales dices escribes sientes vienes',
    );
  });

  test('texto sin cambios si no hay nada que corregir', () => {
    const neutro = 'Mira la puerta, cierra la boca y no toques nada.';
    expect(tutear(neutro)).toBe(neutro);
    expect(tutear('')).toBe('');
  });

  test('sin falsos positivos en el contenido', () => {
    const { pack } = loadContent();
    const textos: ContentText[] = [];
    collectStrings(pack, 'pack', textos);
    const cambios: ContentText[] = [];
    for (const texto of textos) {
      const convertido = tutear(texto.value);
      if (convertido !== texto.value) {
        cambios.push({ path: texto.path, value: convertido });
      }
    }
    expect(cambios).toEqual([]);
  });

  test('palabras normales que no deben cambiar', () => {
    expect(tutear('Los bebés duermen.')).toBe('Los bebés duermen.');
    expect(tutear('Un gesto cortés.')).toBe('Un gesto cortés.');
    expect(tutear('Comete un error.')).toBe('Comete un error.');
    expect(tutear('Medite su respuesta.')).toBe('Medite su respuesta.');
    expect(tutear('Le vendé la herida.')).toBe('Le vendé la herida.');
    expect(tutear('Los tiranos cayeron.')).toBe('Los tiranos cayeron.');
    expect(tutear('Los paganos celebraron.')).toBe('Los paganos celebraron.');
    expect(tutear('Los portales se abrieron.')).toBe('Los portales se abrieron.');
    expect(tutear('El marqués llegó.')).toBe('El marqués llegó.');
    expect(tutear('El remate fue justo.')).toBe('El remate fue justo.');
  });

  test('-ís junto a vosotros, vosotras u os usa la forma de ustedes', () => {
    expect(tutear('vosotros decís')).toBe('ustedes dicen');
    expect(tutear('vosotras sentís')).toBe('ustedes sienten');
    expect(tutear('os sentís')).toBe('se sienten');
    expect(tutear('no os rendís')).toBe('no se rinden');
  });

  test('verbos en -guir con pronombres', () => {
    expect(tutear('¡Seguime!')).toBe('¡Sígueme!');
    expect(tutear('seguilo')).toBe('síguelo');
    expect(tutear('seguinos')).toBe('síguenos');
    expect(tutear('seguidme')).toBe('síganme');
    expect(tutear('seguidlo')).toBe('síganlo');
    expect(tutear('perseguilo')).toBe('persíguelo');
    expect(tutear('conseguime')).toBe('consígueme');
    expect(tutear('distinguilo')).toBe('distínguelo');
    expect(tutear('reíte')).toBe('ríete');
    expect(tutear('oíme')).toBe('óyeme');
    expect(tutear('freílo')).toBe('fríelo');
    expect(tutear('huid')).toBe('huyan');
    expect(tutear('reunite')).toBe('reúnete');
  });

  test('andar, marchar y retroceder', () => {
    expect(tutear('andá')).toBe('anda');
    expect(tutear('andate')).toBe('vete');
    expect(tutear('andad')).toBe('anden');
    expect(tutear('andaos')).toBe('ándense');
    expect(tutear('¡Marchaos! ¡Retroceded! ¡No os rindáis!')).toBe(
      '¡Márchense! ¡Retrocedan! ¡No se rindan!',
    );
    expect(tutear('marchá marchás marchés marcháis marchéis marchad')).toBe(
      'marcha marchas marches marchan marchen marchen',
    );
  });

  test('un turno con guion corrige «cerrá la boca» antes de guardar', async () => {
    const pc = makePc('pc1', 'Kael');
    const base = createFakeBase(gameWith([pc]));
    base.llm = scriptedLlm([{ text: '—¡Cerrá la boca! —gruñó el bandido.' }]);
    const turns = createTurns(base);
    await turns.begin('camp1', 'Escucho.', 0);
    const gm = base.list.filter((message) => message.kind === 'gm');
    expect(gm).toHaveLength(1);
    expect(gm[0]!.text).toBe('—¡Cierra la boca! —gruñó el bandido.');
  });
});
