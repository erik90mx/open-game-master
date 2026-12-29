import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { CampaignCard } from '../src/shared/types.ts';
import { MesasInicio } from '../src/web/pages/MesasInicio.tsx';

function mesa(id: string, cambios: Partial<CampaignCard> = {}): CampaignCard {
  return {
    id, title: 'La costa hundida', frame: 'libre', cover: '/costa.webp',
    status: 'playing', chapter: { number: 2, title: 'La marea' },
    members: [
      { name: 'Ana', avatar: null, isMe: true, characterName: 'Kael', portrait: '/kael.webp', level: 3 },
      { name: 'Beto', avatar: null, isMe: false, characterName: 'Bria', portrait: '/bria.webp', level: 3 },
    ],
    sessionNumber: 4, lastActivityAt: '2026-12-14T00:00:00Z',
    scene: { title: 'La bodega', place: 'El faro', image: '/faro.webp' },
    turn: { status: 'waiting', spotlight: 'gm' },
    pending: { type: 'roll', characterName: 'Bria' },
    recap: { text: 'El agua ha llegado al último escalón.', at: '2026-12-13T22:00:00Z' },
    updatedAt: '2026-12-14T00:00:00Z', isOwner: true,
    ...cambios,
  };
}

function inicio(cards: CampaignCard[], canCreate = true) {
  return renderToStaticMarkup(
    <MesasInicio cards={cards} userId="ana" canCreate={canCreate} deletingId={null}
      onRename={() => {}} onDelete={() => {}} />,
  );
}

describe('el inicio con las piezas de Open Game Master', () => {
  test('destaca la última jugada, aunque se haya abierto una sala o renombrado otra mesa después', () => {
    const html = inicio([
      mesa('sala', { title: 'Nueva sala', status: 'lobby', updatedAt: '2026-12-17T00:00:00Z' }),
      mesa('antigua', { title: 'Meseta', lastActivityAt: '2026-12-13T21:00:00Z', updatedAt: '2026-12-16T00:00:00Z' }),
      mesa('costa'),
      mesa('final', { title: 'El final', status: 'finished', updatedAt: '2026-12-15T00:00:00Z' }),
    ]);
    const [hero, fila] = html.split('<div class="inicio__mesas">');
    expect(hero).toContain('href="/dh/partida/costa"');
    expect(hero).toContain('Seguir jugando');
    expect(hero).toContain('Capítulo II · La marea');
    expect(hero).toContain('Juegas como <strong>Kael</strong> · Nivel 3');
    expect(hero).toContain('Bria (Beto)');
    expect(hero).toContain('src="/bria.webp"');
    expect(hero).toContain('La bodega · El faro');
    expect(hero).toContain('Donde lo dejamos');
    expect(hero.replace(/<[^>]+>/g, '')).toContain('El agua ha llegado al último escalón.');
    expect(hero).toContain('Sesión 4 · Bria tiene que tirar');
    expect(fila).toContain('class="ts-slot-row"');
    expect(fila.match(/href="\/dh\/partida\/[^"]+"/g)).toEqual(
      ['costa', 'sala', 'antigua', 'final'].map((id) => `href="/dh/partida/${id}"`),
    );
    expect(fila).toContain('Cambiar título de La costa hundida');
    expect(fila).toContain('Borrar partida La costa hundida');
    expect(fila).toContain('Nueva partida');
    expect(html).not.toContain('href="/campaigns/');
    expect(html).not.toContain('Exportar');
  });

  test('una sala sin personaje tiene entrada, sin ofrecer acciones de dueño o de creación al invitado', () => {
    const html = inicio([mesa('sala', {
      status: 'lobby', title: '', members: [], recap: null, pending: null, isOwner: false,
    })], false);
    expect(html).toContain('Partida sin título');
    expect(html).toContain('Entrar a la sala');
    expect(html).toContain('Aún no tienes personaje');
    expect(html).not.toMatch(/Seguir jugando|Sesión 4|Nueva partida|Borrar partida|Cambiar título/);
  });

  test('una partida terminada conserva la crónica y una en preparación ofrece volver a la sala', () => {
    const final = inicio([mesa('final', { status: 'finished' })]);
    expect(final).toContain('Volver a la crónica');
    expect(final).toContain('El final de la historia');
    const preparando = inicio([mesa('espera', { status: 'preparing', recap: null })]);
    expect(preparando).toContain('Entrar a la sala');
    expect(preparando.replace(/<[^>]+>/g, '')).toContain('El DJ está preparando');
    expect(inicio([])).toBe('');
  });
});
