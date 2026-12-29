import { describe, expect, test } from 'vitest';
import { mapPlaceholder, npcPlaceholder } from '@/lib/placeholders';
import { laminaDeLugar, laminaDePersona } from '../src/server/laminas.ts';

const PLACEHOLDERS = '/assets/placeholders/';

describe('láminas del códice', () => {
  test('el retrato propio manda sobre cualquier coincidencia', () => {
    expect(
      laminaDePersona({ title: 'Marta', role: 'posadera', portrait: '/img/marta.png' }),
    ).toBe('/img/marta.png');
    expect(
      laminaDeLugar({ title: 'Bosque', text: '', portrait: '/img/mapa.png' }),
    ).toBe('/img/mapa.png');
  });

  test('encuentra el oficio aunque cambie el género o el número', () => {
    expect(laminaDePersona({ title: 'Ana', role: 'posadera', portrait: null })).toBe(
      '/assets/placeholders/npc/innkeeper.webp',
    );
    expect(laminaDePersona({ title: 'Capitán', role: 'capitán del puerto', portrait: null })).toBe(
      '/assets/placeholders/npc/steampunk-airship-captain.webp',
    );
    expect(laminaDePersona({ title: 'Tropa', role: 'guardias del rey', portrait: null })).toBe(
      '/assets/placeholders/npc/guard.webp',
    );
  });

  test('reconoce claves de varias palabras y prefiere la más larga', () => {
    expect(
      laminaDePersona({ title: 'Dama', role: 'dama de la sociedad', portrait: null }),
    ).toBe('/assets/placeholders/npc/mystery-socialite.webp');
    expect(laminaDeLugar({ title: 'Bosque profundo', text: '', portrait: null })).toBe(
      '/assets/placeholders/map/deep-forest.webp',
    );
    expect(
      laminaDeLugar({ title: 'Camino al paso de montaña', text: '', portrait: null }),
    ).toBe('/assets/placeholders/map/mountain-pass.webp');
  });

  test('no confunde bosque con bosquejo ni noble con nobleza', () => {
    expect(
      laminaDePersona({ title: 'Idea', role: 'nobleza de espíritu', portrait: null }),
    ).toBe(npcPlaceholder('', 'Idea'));
    expect(
      laminaDePersona({ title: 'Idea', role: 'nobleza de espíritu', portrait: null }),
    ).not.toBe('/assets/placeholders/npc/noble.webp');
    expect(
      laminaDeLugar({ title: 'Bosquejo del mapa', text: '', portrait: null }),
    ).toBe(mapPlaceholder({}, 'Bosquejo del mapa'));
    expect(
      laminaDeLugar({ title: 'Bosquejo del mapa', text: '', portrait: null }),
    ).not.toBe('/assets/placeholders/map/forest.webp');
  });

  test('a igual longitud gana la clave que aparece antes', () => {
    expect(laminaDeLugar({ title: 'Templo junto a la cripta', text: '', portrait: null })).toBe(
      '/assets/placeholders/map/temple.webp',
    );
    expect(laminaDeLugar({ title: 'Cripta junto al templo', text: '', portrait: null })).toBe(
      '/assets/placeholders/map/crypt.webp',
    );
  });

  test('en un lugar mira primero el título y después el texto', () => {
    expect(
      laminaDeLugar({ title: 'Costa', text: 'Un bosque profundo.', portrait: null }),
    ).toBe('/assets/placeholders/map/coast.webp');
    expect(
      laminaDeLugar({ title: 'Mirador', text: 'Se ve la cripta.', portrait: null }),
    ).toBe('/assets/placeholders/map/crypt.webp');
  });

  test('sin coincidencia usa un placeholder estable', () => {
    const persona = { title: 'Viajera sin oficio', role: 'caminante', portrait: null };
    const lugar = { title: 'Paraje innominado', text: 'Un sitio cualquiera.', portrait: null };
    const personaPrimera = laminaDePersona(persona);
    const lugarPrimero = laminaDeLugar(lugar);
    expect(personaPrimera.startsWith(PLACEHOLDERS)).toBe(true);
    expect(laminaDePersona(persona)).toBe(personaPrimera);
    expect(lugarPrimero.startsWith(PLACEHOLDERS)).toBe(true);
    expect(laminaDeLugar(lugar)).toBe(lugarPrimero);
  });
});
