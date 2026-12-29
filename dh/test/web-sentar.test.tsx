import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { CharacterView, Sheet } from '../src/shared/types.ts';
import { makeCharacter, type CharacterOverrides } from './personajes.ts';

const mocks = vi.hoisted(() => ({
  appConfirm: vi.fn(),
  avisar: vi.fn(),
  deleteCampaign: vi.fn(),
  finishCampaign: vi.fn(),
  unseatCharacter: vi.fn(),
  removeMember: vi.fn(),
  go: vi.fn(),
}));

vi.mock('@/components/ui/ConfirmDialog', () => ({ appConfirm: mocks.appConfirm }));
vi.mock('../src/web/kit/Avisos.tsx', () => ({ avisar: mocks.avisar }));
vi.mock('../src/web/api.ts', () => ({
  deleteCampaign: mocks.deleteCampaign,
  finishCampaign: mocks.finishCampaign,
  unseatCharacter: mocks.unseatCharacter,
  removeMember: mocks.removeMember,
}));
vi.mock('../src/web/router.ts', () => ({ go: mocks.go }));

import { paraSentar } from '../src/web/table/ParaSentar.tsx';
import { borrarPartida, sacarPersonaje, terminarPartida } from '../src/web/store/dejar.ts';

function vista(parcial: CharacterOverrides): CharacterView {
  return {
    character: makeCharacter(parcial),
    sheet: {} as Sheet,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.appConfirm.mockResolvedValue(true);
  mocks.deleteCampaign.mockResolvedValue({ ok: true });
  mocks.finishCampaign.mockResolvedValue({});
  mocks.unseatCharacter.mockResolvedValue({});
  mocks.removeMember.mockResolvedValue({ ok: true });
});

describe('paraSentar', () => {
  test('deja fuera muertos, retirados y los de esta mesa; libres primero y luego otras partidas', () => {
    const personajes = [
      vista({ id: 'ocupado', name: 'Ocupado', campaignId: 'otra-1' }),
      vista({ id: 'muerto', name: 'Muerto', status: 'dead', campaignId: null }),
      vista({ id: 'libre-1', name: 'Libre 1', campaignId: null }),
      vista({ id: 'aqui', name: 'De aquí', campaignId: 'mesa-1' }),
      vista({ id: 'retirado', name: 'Retirado', status: 'retired', campaignId: 'otra-2' }),
      vista({ id: 'desconocido', name: 'Desconocido', campaignId: 'otra-2' }),
      vista({ id: 'libre-2', name: 'Libre 2', campaignId: null }),
    ];
    const titulos = new Map<string, string>([
      ['otra-1', 'La costa hundida'],
      ['mesa-1', 'Esta partida'],
    ]);
    const filas = paraSentar(personajes, titulos, 'mesa-1');
    expect(filas.map((fila) => [fila.entrada.character.name, fila.juegaEn])).toEqual([
      ['Libre 1', null],
      ['Libre 2', null],
      ['Ocupado', 'La costa hundida'],
      ['Desconocido', 'otra partida'],
    ]);
  });
});

describe('confirmaciones de partida y personaje', () => {
  test('cancelar no llama a la API ni avisa ni ejecuta alConfirmar', async () => {
    mocks.appConfirm.mockResolvedValue(false);
    const alConfirmar = vi.fn();

    expect(await borrarPartida({ id: 'c1', title: 'La costa', status: 'playing' }, alConfirmar)).toBe(false);
    expect(await terminarPartida('c1', alConfirmar)).toBe(false);
    expect(await sacarPersonaje('c1', 'Kael', alConfirmar)).toBe(false);

    expect(alConfirmar).not.toHaveBeenCalled();
    expect(mocks.deleteCampaign).not.toHaveBeenCalled();
    expect(mocks.finishCampaign).not.toHaveBeenCalled();
    expect(mocks.unseatCharacter).not.toHaveBeenCalled();
    expect(mocks.avisar).not.toHaveBeenCalled();
    expect(mocks.go).not.toHaveBeenCalled();
  });

  test('borrarPartida usa los textos exactos y libera personajes si no ha terminado', async () => {
    const alConfirmar = vi.fn();
    const ok = await borrarPartida(
      { id: 'c1', title: 'La costa hundida', status: 'playing' },
      alConfirmar,
    );
    expect(ok).toBe(true);
    expect(alConfirmar).toHaveBeenCalledOnce();
    expect(mocks.appConfirm).toHaveBeenCalledWith(
      '«La costa hundida» se borra para todo el grupo, con su historia y sus mensajes. No se puede deshacer. Los personajes quedan libres.',
      { title: '¿Borrar la partida?', actionLabel: 'Borrar partida', tone: 'danger' },
    );
    expect(mocks.deleteCampaign).toHaveBeenCalledWith('c1');
    expect(mocks.avisar).toHaveBeenCalledWith('Partida borrada.', { tono: 'exito' });
    expect(mocks.go).not.toHaveBeenCalled();
  });

  test('borrarPartida terminada no añade la frase de personajes y usa Partida sin título', async () => {
    await borrarPartida({ id: 'c2', title: '   ', status: 'finished' });
    expect(mocks.appConfirm).toHaveBeenCalledWith(
      '«Partida sin título» se borra para todo el grupo, con su historia y sus mensajes. No se puede deshacer.',
      { title: '¿Borrar la partida?', actionLabel: 'Borrar partida', tone: 'danger' },
    );
  });

  test('terminarPartida usa los textos exactos y avisa al terminar', async () => {
    const ok = await terminarPartida('c1');
    expect(ok).toBe(true);
    expect(mocks.appConfirm).toHaveBeenCalledWith(
      'Ya nadie podrá jugarla, pero la historia se queda aquí para leerla. Los personajes quedan libres con su nivel, su oro y su equipo. No se puede deshacer.',
      { title: '¿Terminar la partida?', actionLabel: 'Terminar partida', tone: 'danger' },
    );
    expect(mocks.finishCampaign).toHaveBeenCalledWith('c1');
    expect(mocks.avisar).toHaveBeenCalledWith('La partida terminó.', { tono: 'exito' });
    expect(mocks.go).not.toHaveBeenCalled();
  });

  test('sacarPersonaje usa los textos exactos con el nombre y avisa', async () => {
    const ok = await sacarPersonaje('c1', 'Kael');
    expect(ok).toBe(true);
    expect(mocks.appConfirm).toHaveBeenCalledWith(
      'Queda libre en tu lista, con su nivel y su equipo. La partida sigue guardada: puedes volver con Kael o con otro personaje.',
      { title: '¿Sacar a Kael de la partida?', actionLabel: 'Sacar', tone: 'danger' },
    );
    expect(mocks.unseatCharacter).toHaveBeenCalledWith('c1');
    expect(mocks.avisar).toHaveBeenCalledWith('Kael ya está libre.', { tono: 'exito' });
    expect(mocks.go).not.toHaveBeenCalled();
  });

  test('si la API falla, avisa el error y devuelve false', async () => {
    mocks.deleteCampaign.mockRejectedValue(new Error('No se pudo borrar.'));
    mocks.finishCampaign.mockRejectedValue(new Error('No se pudo terminar.'));
    mocks.unseatCharacter.mockRejectedValue(new Error('No se pudo sacar.'));

    expect(await borrarPartida({ id: 'c1', title: 'La costa', status: 'finished' })).toBe(false);
    expect(mocks.avisar).toHaveBeenLastCalledWith('No se pudo borrar.', { tono: 'error' });

    expect(await terminarPartida('c1')).toBe(false);
    expect(mocks.avisar).toHaveBeenLastCalledWith('No se pudo terminar.', { tono: 'error' });

    expect(await sacarPersonaje('c1', 'Kael')).toBe(false);
    expect(mocks.avisar).toHaveBeenLastCalledWith('No se pudo sacar.', { tono: 'error' });
    expect(mocks.go).not.toHaveBeenCalled();
  });
});
