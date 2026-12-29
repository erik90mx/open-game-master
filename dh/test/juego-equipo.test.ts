import { afterEach, describe, expect, test } from 'vitest';
import type { CampaignView, CharacterView, InventoryItem } from '../src/shared/types.ts';
import { gearText, turnMessage } from '../src/gm/context.ts';
import { runTool } from '../src/gm/tools.ts';
import { makeJuegoApp, waitFor } from './juego-base.ts';
import type { JuegoApp } from './juego-base.ts';
import {
  authHeaders,
  content,
  createCampaign,
  createCharacter,
} from './servidor-fixture.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

const apps: JuegoApp[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.cleanup();
});

const json = (token: string) => authHeaders(token, { 'content-type': 'application/json' });
const call = (name: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  calls: [{ name, arguments: JSON.stringify(args) }],
  ...extra,
});

async function post(app: JuegoApp, path: string, token: string, body?: unknown) {
  return app.app.request(`/dh/api${path}`, {
    method: 'POST',
    headers: body === undefined ? authHeaders(token) : json(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function get(app: JuegoApp, path: string, token = 'tok-ana') {
  return app.app.request(`/dh/api${path}`, { headers: authHeaders(token) });
}

async function view(app: JuegoApp, id: string, token = 'tok-ana'): Promise<CampaignView> {
  const res = await get(app, `/campaigns/${id}`, token);
  expect(res.status).toBe(200);
  return (await res.json()) as CampaignView;
}

async function waitIdle(app: JuegoApp, id: string): Promise<CampaignView> {
  let current!: CampaignView;
  await waitFor(async () => {
    current = await view(app, id);
    return current.turn.status === 'idle' && current.status === 'playing';
  });
  return current;
}

async function setupPlaying(app: JuegoApp, title = 'Equipo') {
  const campaign = await createCampaign(app.app, 'tok-ana', title);
  const char = await createCharacter(app.app, 'tok-ana', 'Kael');
  const seat = await post(app, `/campaigns/${campaign.id}/seat`, 'tok-ana', {
    characterId: char.id,
  });
  expect(seat.status).toBe(200);
  const start = await post(app, `/campaigns/${campaign.id}/start`, 'tok-ana');
  expect(start.status).toBe(202);
  await waitIdle(app, campaign.id);
  return { campaign, char };
}

const plan = (extra: Record<string, unknown> = {}) =>
  call('entregar_plan', {
    titulo: 'La prueba',
    gancho: 'SECRETO_PLAN',
    mundo: 'Un puerto antiguo.',
    situacion: 'Algo se acerca.',
    frentes: ['Una tormenta'],
    secretos: ['Un secreto'],
    pnj: ['Un marinero'],
    lugares: ['El muelle'],
    escena_inicial: 'Algo empieza.',
    tono: 'Aventura',
    ...extra,
  });

function weaponsForLevel1() {
  return content.ix.pack.weapons.filter(
    (weapon) => weapon.tier === 1 && !weapon.secondary && weapon.hands === 1,
  );
}

async function patchCharacter(app: JuegoApp, id: string, body: unknown, token = 'tok-ana') {
  return app.app.request(`/dh/api/characters/${id}`, {
    method: 'PATCH',
    headers: json(token),
    body: JSON.stringify(body),
  });
}

describe('equipo en la mesa', () => {
  test('fuera de partida, empuñar otra arma guarda la anterior y soltarla no pierde nada', async () => {
    const app = makeJuegoApp();
    apps.push(app);
    const char = await createCharacter(app.app, 'tok-ana', 'Kael');
    const [first, second] = weaponsForLevel1();
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    const initialItems: InventoryItem[] = [
      { id: 'antorcha', defId: null, name: 'Antorcha', qty: 1, note: '' },
    ];
    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      stored.equip.primary = first!.id;
      stored.equip.secondary = null;
      stored.equip.stowed = [second!.id];
      stored.items = initialItems.map((item) => ({ ...item }));
      app.db.saveCharacter(stored);
    });

    const equipRes = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${second!.id}`, move: 'on' },
    });
    expect(equipRes.status).toBe(200);
    const equipped = ((await equipRes.json()) as CharacterView).character;
    expect(equipped.equip.primary).toBe(second!.id);
    expect(equipped.equip.stowed).toEqual([first!.id]);
    expect(equipped.equip.stowed.filter((id) => id === first!.id)).toHaveLength(1);
    expect(equipped.equip.stowed).not.toContain(second!.id);
    expect(equipped.items).toEqual(initialItems);

    const dropRes = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${second!.id}`, move: 'drop' },
    });
    expect(dropRes.status).toBe(200);
    const dropped = app.db.getCharacter(char.id)!;
    expect(dropped.equip.primary).toBeNull();
    expect(dropped.equip.stowed).toEqual([first!.id]);
    expect(dropped.items).toEqual(initialItems);
  });

  test('en partida, arma con el DJ narrando da 409 y ponerse un objeto da 200 sin perderse', async () => {
    const app = makeJuegoApp({
      steps: [plan(), { text: 'Inicio.' }, { text: 'Respuesta lenta.', delay: 250 }],
    });
    apps.push(app);
    const { campaign, char } = await setupPlaying(app);
    const current = app.db.getCharacter(char.id)!;
    const altWeapon = content.ix.pack.weapons.find(
      (weapon) =>
        weapon.tier === 1 &&
        !weapon.secondary &&
        weapon.id !== current.equip.primary,
    )!;
    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      stored.equip.stowed = [altWeapon.id];
      stored.items.push({
        id: 'capa-prueba',
        defId: null,
        name: 'Capa de ceniza',
        qty: 1,
        note: '',
      });
      app.db.saveCharacter(stored);
    });

    const say = await post(app, `/campaigns/${campaign.id}/say`, 'tok-ana', {
      text: 'Sigo.',
      aside: false,
    });
    expect(say.status).toBe(202);
    await waitFor(async () => (await view(app, campaign.id)).turn.status === 'thinking');

    const weaponRes = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${altWeapon.id}`, move: 'on' },
    });
    expect(weaponRes.status).toBe(409);
    expect(await weaponRes.json()).toEqual({
      error: 'El DJ está narrando; espera un momento.',
    });
    expect(app.db.getCharacter(char.id)!.equip.primary).toBe(current.equip.primary);

    const itemRes = await patchCharacter(app, char.id, {
      gear: { key: 'item:capa-prueba', move: 'on' },
    });
    expect(itemRes.status).toBe(200);
    expect(
      ((await itemRes.json()) as CharacterView).character.items.find(
        (item) => item.id === 'capa-prueba',
      )?.worn,
    ).toBe(true);

    await waitIdle(app, campaign.id);
    const after = app.db.getCharacter(char.id)!;
    expect(after.items.find((item) => item.id === 'capa-prueba')?.worn).toBe(true);
  });

  test('en pelea, sin pays da 409; con pays cuesta 1 de Estrés; sin Estrés libre se rechaza', async () => {
    const app = makeJuegoApp({ steps: [plan(), { text: 'Inicio.' }] });
    apps.push(app);
    const { campaign, char } = await setupPlaying(app);
    const current = app.db.getCharacter(char.id)!;
    const altWeapon = content.ix.pack.weapons.find(
      (weapon) =>
        weapon.tier === 1 &&
        !weapon.secondary &&
        weapon.id !== current.equip.primary,
    )!;
    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      stored.equip.stowed = [altWeapon.id];
      app.db.saveCharacter(stored);
      const doc = app.db.getCampaign(campaign.id)!;
      doc.scene.kind = 'combat';
      app.db.saveCampaign(doc);
    });

    const noPay = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${altWeapon.id}`, move: 'on' },
    });
    expect(noPay.status).toBe(409);
    expect(await noPay.json()).toEqual({
      error: 'Están en peligro: empuñar otra arma cuesta 1 de Estrés. Hazlo desde la mesa.',
    });
    const untouched = app.db.getCharacter(char.id)!;
    expect(untouched.equip.primary).toBe(current.equip.primary);
    expect(untouched.equip.stowed).toContain(altWeapon.id);
    expect(untouched.marks.stress).toBe(current.marks.stress);

    const pay = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${altWeapon.id}`, move: 'on', pays: true },
    });
    expect(pay.status).toBe(200);
    const paid = app.db.getCharacter(char.id)!;
    expect(paid.equip.primary).toBe(altWeapon.id);
    expect(paid.equip.stowed).toContain(current.equip.primary);
    expect(paid.marks.stress).toBe(current.marks.stress + 1);

    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      stored.marks.stress = 6;
      app.db.saveCharacter(stored);
    });
    const noStress = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${current.equip.primary}`, move: 'on', pays: true },
    });
    expect(noStress.status).toBe(400);
    expect(((await noStress.json()) as { error: string }).error).toContain('Estrés libre');
    expect(app.db.getCharacter(char.id)!.equip.primary).toBe(altWeapon.id);
  });

  test('personaje ajeno responde 404', async () => {
    const app = makeJuegoApp();
    apps.push(app);
    const char = await createCharacter(app.app, 'tok-ana', 'Kael');
    const res = await patchCharacter(
      app,
      char.id,
      { gear: { key: 'weapon:no-existe', move: 'on' } },
      'tok-beto',
    );
    expect(res.status).toBe(404);
  });

  test('deshacer regresa el arma', async () => {
    const app = makeJuegoApp({ steps: [plan(), { text: 'Inicio.' }] });
    apps.push(app);
    const { campaign, char } = await setupPlaying(app);
    const current = app.db.getCharacter(char.id)!;
    const altWeapon = content.ix.pack.weapons.find(
      (weapon) =>
        weapon.tier === 1 &&
        !weapon.secondary &&
        weapon.id !== current.equip.primary,
    )!;
    app.db.tx(() => {
      const stored = app.db.getCharacter(char.id)!;
      stored.equip.stowed = [altWeapon.id];
      app.db.saveCharacter(stored);
    });

    const moved = await patchCharacter(app, char.id, {
      gear: { key: `weapon:${altWeapon.id}`, move: 'on' },
    });
    expect(moved.status).toBe(200);
    expect(app.db.getCharacter(char.id)!.equip.primary).toBe(altWeapon.id);

    const undo = await post(app, `/campaigns/${campaign.id}/undo`, 'tok-ana');
    expect(undo.status).toBe(202);
    const restored = app.db.getCharacter(char.id)!;
    expect(restored.equip.primary).toBe(current.equip.primary);
    expect(restored.equip.stowed).toContain(altWeapon.id);
  });

  test('dar con quitar quita objetos, resta oro y puede hacer ambos', () => {
    const pc = makePc('p1', 'Kael', {
      items: [
        { id: 'torch', defId: null, name: 'Antorcha', qty: 2, note: '' },
        { id: 'rope', defId: null, name: 'Cuerda', qty: 1, note: '' },
        { id: 'key', defId: null, name: 'Llave del faro', qty: 1, note: '' },
      ],
      gold: { handfuls: 5, bags: 0, chests: 0 },
    });
    const g = makePartidaGame([pc]);

    const two = runTool(g, {
      id: 'take-1',
      name: 'dar',
      arguments: JSON.stringify({ personaje: 'Kael', objeto: 'Antorcha', cantidad: 2, quitar: true }),
    });
    expect(two.failed).toBeUndefined();
    expect(two.result).toContain('Kael ya no lleva Antorcha ×2');
    expect(pc.items.some((item) => item.id === 'torch')).toBe(false);
    const event = [...g.out].reverse().find((draft) => draft.kind === 'event');
    expect((event?.data as { icon?: string } | null)?.icon).toBe('gold');

    const both = runTool(g, {
      id: 'take-2',
      name: 'dar',
      arguments: JSON.stringify({
        personaje: 'Kael',
        objeto: 'Llave del faro',
        oro: -2,
        quitar: true,
      }),
    });
    expect(both.failed).toBeUndefined();
    expect(both.result).toContain('Kael ya no lleva Llave del faro');
    expect(both.result).toContain('entrega 2 puñados de oro');
    expect(pc.items.some((item) => item.id === 'key')).toBe(false);
    expect(pc.gold).toEqual({ handfuls: 3, bags: 0, chests: 0 });
  });

  test('equipar pone, guarda y explica por qué no puede', () => {
    const pc = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: 'leather', stowed: ['club'] },
    });
    const g = makePartidaGame([pc]);

    const on = runTool(g, {
      id: 'eq-1',
      name: 'equipar',
      arguments: JSON.stringify({ personaje: 'Kael', objeto: 'Garrote' }),
    });
    expect(on.failed).toBeUndefined();
    expect(on.result).toContain('Kael empuña Garrote y guarda Espada');
    expect(pc.equip.primary).toBe('club');
    expect(pc.equip.stowed).toContain('sword');

    const off = runTool(g, {
      id: 'eq-2',
      name: 'equipar',
      arguments: JSON.stringify({ personaje: 'Kael', objeto: 'Garrote', guardar: true }),
    });
    expect(off.failed).toBeUndefined();
    expect(off.result).toContain('Kael guarda Garrote');
    expect(pc.equip.primary).toBeNull();
    expect(pc.equip.stowed).toContain('club');

    const missing = runTool(g, {
      id: 'eq-3',
      name: 'equipar',
      arguments: JSON.stringify({ personaje: 'Kael', objeto: 'Yelmo' }),
    });
    expect(missing.failed).toBe(true);
    expect(JSON.parse(missing.result).error).toContain('Kael no lleva «Yelmo»');

    g.c.scene.kind = 'combat';
    const armor = runTool(g, {
      id: 'eq-4',
      name: 'equipar',
      arguments: JSON.stringify({ personaje: 'Kael', objeto: 'Cuero', guardar: true }),
    });
    expect(armor.failed).toBe(true);
    expect(JSON.parse(armor.result).error).toContain('La armadura no se cambia en peligro');
  });

  test('dos cosas con el mismo nombre: se pone la guardada, se quita la puesta y se entrega la suelta', () => {
    const anillo = (id: string, worn: boolean): InventoryItem => ({ id, defId: null, name: 'Anillo de plata', qty: 1, note: '', worn });
    const pc = makePc('p1', 'Kael', { items: [anillo('a', true), anillo('b', false)] });
    const g = makePartidaGame([pc]);
    const usa = (guardar: boolean) =>
      runTool(g, { id: 'eq', name: 'equipar', arguments: JSON.stringify({ personaje: 'Kael', objeto: 'anillo', guardar }) });

    expect(usa(false).failed).toBeUndefined();
    expect(pc.items.map((item) => item.worn)).toEqual([true, true]);
    expect(usa(true).failed).toBeUndefined();
    expect(pc.items.map((item) => item.worn)).toEqual([false, true]);

    runTool(g, { id: 'da', name: 'dar', arguments: JSON.stringify({ personaje: 'Kael', objeto: 'Anillo de plata', quitar: true }) });
    expect(pc.items.map((item) => item.id)).toEqual(['b']);
  });

  test('gearText describe el equipo y aparece en el contexto', () => {
    const pc = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: 'dagger', armor: 'leather', stowed: ['club'] },
      items: [
        { id: 'cape', defId: null, name: 'Capa arcana', qty: 1, note: '', worn: true },
        { id: 'ring', defId: null, name: 'Anillo de silencio', qty: 1, note: '', worn: true },
        { id: 'torch', defId: null, name: 'Antorcha', qty: 2, note: '' },
        { id: 'rope', defId: null, name: 'Cuerda', qty: 1, note: '' },
      ],
      gold: { handfuls: 1, bags: 0, chests: 0 },
    });
    const g = makePartidaGame([pc]);
    expect(gearText(pc, g.ix)).toBe(
      'En la mano: Espada y Daga. Armadura: Cuero. Puesto: Capa arcana, Anillo de silencio. Guardado: Garrote. Mochila: Antorcha ×2, Cuerda. Oro: 1 puñado.',
    );
    expect(turnMessage(g, 'Sigo.', '').content).toContain(gearText(pc, g.ix));

    const empty = makePc('p2', 'Mira', {
      equip: { primary: null, secondary: null, armor: null, stowed: [] },
      items: [],
      gold: { handfuls: 0, bags: 0, chests: 0 },
    });
    expect(gearText(empty, g.ix)).toBe('Manos vacías. Sin oro.');

    const many = makePc('p3', 'Tobar', {
      equip: { primary: null, secondary: null, armor: null, stowed: [] },
      items: Array.from({ length: 32 }, (_, index) => ({
        id: `thing-${index + 1}`,
        defId: null,
        name: `Cosa ${index + 1}`,
        qty: 1,
        note: '',
      })),
      gold: { handfuls: 0, bags: 0, chests: 0 },
    });
    const text = gearText(many, g.ix);
    expect(text).toContain('Cosa 30');
    expect(text).toContain('y 2 más');
    expect(text).not.toContain('Cosa 31');
  });
});
