// Servidor de maqueta: memoria, sesión fija, partidas sembradas y rutas de juego 202.
import { randomUUID } from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../src/server/auth.ts';
import { createApp } from '../src/server/app.ts';
import { loadContent } from '../src/server/content.ts';
import { openDatabase } from '../src/server/db.ts';
import { HttpError } from '../src/server/http.ts';
import { createLive } from '../src/server/live.ts';
import { createTable } from '../src/server/table.ts';
import type { ContentIndex } from '../src/engine/content.ts';
import { RuleError } from '../src/engine/error.ts';
import type { Game } from '../src/engine/game.ts';
import { createCharacter, defaultDraft, validateDraft } from '../src/engine/build.ts';
import { startCombat, adjust as engineAdjust, newScene, setCondition } from '../src/engine/gm-moves.ts';
import { freeSquare, gap, syncDistances } from '../src/engine/board.ts';
import { grantLevel } from '../src/engine/levels.ts';
import { startRest, chooseRest, finishRest } from '../src/engine/rest.ts';
import { startDeath, resolveDeath } from '../src/engine/death.ts';
import { defend as engineDefend, hitCharacter } from '../src/engine/hits.ts';
import { attack as engineAttack, askRoll, resolveRoll, help as engineHelp, unroll as engineUnroll } from '../src/engine/roll-flow.ts';
import { useAction } from '../src/engine/actions.ts';
import { emit, event } from '../src/engine/game.ts';
import { sheetOf } from '../src/engine/sheet.ts';
import { llenarHistoria, llenarMesa } from './maqueta-viva.ts';
import { createTurns } from '../src/gm/turn.ts';
import type { TurnDoc } from '../src/gm/turn.ts';
import type { ChatMessage, ChatOptions, ChatResult, Llm } from '../src/gm/llm.ts';
import type {
  Campaign,
  CampaignStatus,
  Character,
  Countdown,
  DamageRoll,
  DualityOutcome,
  GmRollData,
  JournalEntry,
  Member,
  Message,
  MessageKind,
  PendingDamage,
  PendingRoll,
  RollData,
  User,
} from '../src/shared/types.ts';

const PORT = Number.parseInt(process.env.PORT ?? '3999', 10) || 3999;
const HOST = process.env.HOST ?? '127.0.0.1';
const ASSETS_URL = (process.env.ASSETS_URL ?? 'http://127.0.0.1:3005').replace(/\/+$/, '');
const CONTENT = loadContent();
const DB = openDatabase(':memory:');
const LIVE = createLive({ heartbeatMs: 20_000 });
const NOW = (): string => new Date().toISOString();
const NEW_ID = (): string => randomUUID();

const USUARIOS: Record<string, User> = {
  ana: { id: 'ana', name: 'Ana', avatar: null, isAdmin: true },
  beto: { id: 'beto', name: 'Beto', avatar: null, isAdmin: false },
};

function leerCookie(header: string | undefined, nombre: string): string | null {
  if (!header) return null;
  for (const parte of header.split(';')) {
    const corte = parte.indexOf('=');
    if (corte < 0) continue;
    if (parte.slice(0, corte).trim() !== nombre) continue;
    return parte.slice(corte + 1).trim() || null;
  }
  return null;
}

function usuarioDe(c: Context): User {
  const como = (c.req.query('como') ?? '').toLowerCase();
  const cookie = leerCookie(c.req.header('cookie'), 'dh_como');
  const elegido = como === 'beto' || como === 'ana' ? como : cookie === 'beto' ? 'beto' : 'ana';
  return USUARIOS[elegido] ?? USUARIOS.ana!;
}

const TABLA = createTable({ db: DB, content: CONTENT, live: LIVE, now: NOW, newId: NEW_ID });

// ---------------------------------------------------------------- personajes y campañas

function nuevoPersonaje(nombre: string, userId: string, ix: ContentIndex): Character {
  for (const cls of ix.pack.classes) {
    try {
      const draft = defaultDraft(cls.id, ix, (lista) => lista[0]!);
      draft.name = nombre;
      draft.pronouns = userId === 'ana' ? 'ella' : 'él';
      draft.look = 'Ropa de viaje gastada y una mirada que no se queda quieta.';
      draft.experiences = userId === 'ana' ? ['Valiente', 'Curiosa'] : ['Leal', 'Ingeniosa'];
      draft.background = draft.background.map((entrada) => ({
        ...entrada,
        a: entrada.a || 'Prefiero resolverlo hablando, pero tengo un plan si no funciona.',
      }));
      draft.connections = draft.connections.map((entrada) => ({
        ...entrada,
        a: entrada.a || 'Confío en quien está a mi lado cuando la marea sube.',
      }));
      if (validateDraft(draft, ix).length > 0) continue;
      return createCharacter(draft, { id: NEW_ID(), userId, now: NOW(), newId: NEW_ID }, ix);
    } catch {
      // Prueba con la siguiente clase del contenido real.
    }
  }
  throw new Error('No se pudo crear un personaje con el contenido real.');
}

/** Lo que carga alguien a media campaña: en la mano, puesto, guardado y suelto. */
function conEquipo(pc: Character, ix: ContentIndex): Character {
  const id = (lista: readonly { id: string; nameEn: string }[], nameEn: string): string => {
    const encontrado = lista.find((entrada) => entrada.nameEn === nameEn);
    if (!encontrado) throw new Error(`Falta ${nameEn} en el contenido.`);
    return encontrado.id;
  };
  const arma = (nameEn: string): string => id(ix.pack.weapons, nameEn);
  pc.equip = {
    ...pc.equip,
    primary: arma('Broadsword'),
    secondary: arma('Round Shield'),
    stowed: [arma('Small Dagger'), arma('Shortbow')],
  };
  const puestos = ['Arcane Cloak', 'Ring of Silence', 'Ring of Resistance', 'Rings of Alliance'];
  for (const nameEn of [...puestos, 'Drakemantle', "Hero's Helm"]) {
    const def = ix.item(id(ix.pack.items, nameEn))!;
    pc.items.push({ id: NEW_ID(), defId: def.id, name: def.name, qty: 1, note: '', worn: puestos.includes(nameEn) });
  }
  // Inventos del DJ, sin ficha en el catálogo.
  pc.items.push({ id: NEW_ID(), defId: null, name: 'Poción de ceniza (entera)', qty: 2, note: 'Sabe a faro quemado.' });
  pc.items.push({ id: NEW_ID(), defId: null, name: 'Luces de feria', qty: 1, note: '' });
  return pc;
}

function miembro(user: User, character: Character | null, lastSeenAt: string): Member {
  return {
    userId: user.id,
    name: user.name,
    avatar: user.avatar,
    characterId: character?.id ?? null,
    lastSeenAt,
  };
}

function codigoPara(id: string): string {
  const codigos: Record<string, string> = {
    sala: 'SALAAA',
    historia: 'HISTAA',
    tirada: 'TIRAAA',
    combate: 'COMBAA',
    golpe: 'GOLPAA',
    descanso: 'DESCAA',
    muerte: 'MUERAA',
    error: 'ERROAA',
    invitado: 'INVITA',
    cuota: 'CUOTAA',
    viva: 'VIVAAA',
  };
  return codigos[id] ?? 'MESAAB';
}

const MARCO = CONTENT.frames.find((entrada) => entrada.id === 'witherwild') ?? CONTENT.frames[0];
const PORTADA = MARCO?.cover ?? '/assets/placeholders/campaign/high-fantasy-1.webp';
const IMAGEN_ESCENA =
  Object.values(CONTENT.art.escenas ?? {})[0] ?? '/assets/placeholders/campaign/high-fantasy-1.webp';

function turnoVacio(): Campaign['turn'] {
  return {
    spotlight: 'players',
    status: 'idle',
    pending: null,
    queue: [],
    freeMoves: 0,
    activated: [],
    // Largas a propósito: apiladas o cortadas se ven mal antes que en una partida real.
    suggestions: [
      'Meto la mano en el agua helada y busco la cuerda a tientas.',
      'Le grito a Bria que suelte el farol y corra hacia el muelle.',
      'Pregunto quién encendió la luz del faro si el farero murió.',
    ],
    error: null,
  };
}

function escenaVacia(): Campaign['scene'] {
  return {
    id: NEW_ID(),
    title: '',
    place: '',
    text: '',
    kind: 'exploration',
    image: null,
    environmentId: null,
    adversaries: [],
    startedAt: NOW(),
  };
}

interface OpcionesCampana {
  title: string;
  status: CampaignStatus;
  ownerId?: string;
  premise?: string;
  avoid?: string;
  members: Member[];
  chapter?: { number: number; title: string };
  fear?: number;
}

function crearCampana(id: string, opciones: OpcionesCampana): Campaign {
  const ahora = NOW();
  return {
    id,
    ownerId: opciones.ownerId ?? 'ana',
    title: opciones.title,
    code: codigoPara(id),
    frame: MARCO?.id ?? 'libre',
    premise: opciones.premise ?? 'Una tripulación busca un faro que aparece solo cuando la marea sube.',
    avoid: opciones.avoid ?? '',
    cover: PORTADA,
    status: opciones.status,
    members: opciones.members,
    fear: opciones.fear ?? 2,
    session: { number: 1, lastActivityAt: ahora },
    chapter: opciones.chapter ?? { number: 1, title: '' },
    scene: escenaVacia(),
    turn: turnoVacio(),
    countdowns: [],
    journal: [],
    shortRests: 0,
    secret: { plan: 'El faro esconde un pacto viejo con la marea.', summary: '', summaryUpTo: 0 },
    version: 1,
    createdAt: ahora,
    updatedAt: ahora,
  };
}

function guardarCampana(campaign: Campaign, pcs: Character[], disponibles: Character[] = []): void {
  DB.tx(() => {
    DB.insertCampaign(campaign);
    for (const m of campaign.members) DB.addMember(campaign.id, m.userId);
    for (const pc of pcs) {
      pc.campaignId = campaign.id;
      pc.updatedAt = NOW();
      DB.insertCharacter(pc);
    }
    for (const pc of disponibles) {
      pc.campaignId = null;
      pc.updatedAt = NOW();
      DB.insertCharacter(pc);
    }
  });
}

function insertarMensaje(
  campaignId: string,
  seq: number,
  kind: MessageKind,
  text: string,
  extra: {
    data?: Message['data'];
    userId?: string | null;
    characterId?: string | null;
    at?: string;
  } = {},
): Message {
  const message: Message = {
    id: NEW_ID(),
    seq,
    kind,
    userId: extra.userId ?? null,
    characterId: extra.characterId ?? null,
    text,
    data: extra.data ?? null,
    at: extra.at ?? new Date(Date.parse(NOW()) + seq * 1000).toISOString(),
  };
  DB.insertMessage(campaignId, message);
  return message;
}

function datosDuality(outcome: DualityOutcome, pc: Character, why: string): RollData {
  let hope = 6;
  let fear = 5;
  let difficulty = 12;
  if (outcome === 'crit') {
    hope = 8;
    fear = 8;
    difficulty = 12;
  } else if (outcome === 'successHope') {
    hope = 9;
    fear = 4;
    difficulty = 12;
  } else if (outcome === 'successFear') {
    hope = 4;
    fear = 9;
    difficulty = 12;
  } else if (outcome === 'failHope') {
    hope = 9;
    fear = 3;
    difficulty = 16;
  } else if (outcome === 'failFear') {
    hope = 3;
    fear = 9;
    difficulty = 16;
  } else if (outcome === 'success') {
    hope = 6;
    fear = 5;
    difficulty = 12;
  } else if (outcome === 'fail') {
    hope = 4;
    fear = 5;
    difficulty = 12;
  }
  const total = hope + fear + 2;
  const acierta = outcome === 'crit' || outcome === 'successHope' || outcome === 'successFear';
  const damage: DamageRoll | null = acierta
    ? {
        text: '2d8 + 2',
        dice: [
          { sides: 8, value: 5 },
          { sides: 8, value: 3 },
        ],
        flat: 2,
        critBonus: outcome === 'crit' ? 16 : 0,
        total: outcome === 'crit' ? 26 : 10,
        types: ['physical'],
      }
    : null;
  return {
    type: 'duality',
    characterId: pc.id,
    kind: outcome === 'success' || outcome === 'fail' ? 'reaction' : 'action',
    trait: 'agility',
    why,
    hope,
    fear,
    hopeDie: 12,
    fearDie: 12,
    extra: null,
    parts: [
      { label: 'Agilidad', value: 2 },
      { label: 'Esperanza', value: hope },
      { label: 'Miedo', value: fear },
    ],
    total,
    difficulty,
    outcome,
    targets: [
      {
        id: 'enemigo-1',
        name: 'Bandido',
        hit: acierta,
      },
    ],
    damage,
    lines: acierta ? ['El golpe encuentra su marca.'] : ['La marea se lleva el impulso.'],
  };
}

function datosGm(pc: Character): GmRollData {
  return {
    type: 'gm',
    attackerId: 'enemigo-1',
    attacker: 'Bandido',
    action: 'Cuchillo',
    dice: [18],
    d20: 18,
    bonus: 3,
    total: 21,
    targets: [{ id: pc.id, name: pc.name, evasion: 12, hit: true }],
    crit: false,
    damage: {
      text: '2d6 + 1',
      dice: [
        { sides: 6, value: 4 },
        { sides: 6, value: 2 },
      ],
      flat: 1,
      critBonus: 0,
      total: 7,
      types: ['physical'],
    },
    lines: [`${pc.name} marca 1 PV`],
  };
}

// ---------------------------------------------------------------- partidas sembradas

function sembrarSala(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('sala', {
    title: 'La costa hundida',
    status: 'lobby',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, null, NOW())],
    chapter: { number: 1, title: 'El faro que gime' },
  });
  campaign.scene = {
    ...escenaVacia(),
    title: 'La costa de Hollowmere',
    place: 'El muelle viejo',
    text: 'La marea sube y el faro vuelve a gemir.',
    image: IMAGEN_ESCENA,
  };
  guardarCampana(campaign, [kael], [bria]);
}

function sembrarHistoria(): void {
  const kael = conEquipo(nuevoPersonaje('Kael', 'ana', CONTENT.ix), CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('historia', {
    title: 'La costa hundida',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'La marea que sube' },
    fear: 5,
    premise: 'Una tripulación busca un faro que aparece solo cuando la marea sube.',
    avoid: 'Arañas gigantes.',
  });
  campaign.scene = {
    id: NEW_ID(),
    title: 'La bodega del faro',
    place: 'Costa de Hollowmere',
    text: 'El agua entra por las grietas y el farol parpadea.',
    kind: 'exploration',
    image: IMAGEN_ESCENA,
    environmentId: null,
    adversaries: [],
    startedAt: NOW(),
  };
  const ahora = NOW();
  const journal: JournalEntry[] = [
    {
      id: NEW_ID(),
      kind: 'place',
      title: 'El faro de Hollowmere',
      text: 'Gime cuando la marea sube. La puerta de la bodega solo cede con la marea baja.',
      state: '',
      knownBy: '',
      secret: false,
      portrait: null,
      updatedAt: ahora,
    },
    {
      id: NEW_ID(),
      kind: 'npc',
      title: 'La farera',
      text: 'Dice que el faro tiene memoria y que no le gusta que lo despierten.',
      state: 'Cautelosa',
      knownBy: '',
      secret: false,
      portrait: null,
      updatedAt: ahora,
    },
    {
      id: NEW_ID(),
      kind: 'quest',
      title: 'Llegar a la bodega antes de la marea',
      text: 'La marea sube y el faro se inunda.',
      state: 'open',
      knownBy: '',
      secret: false,
      portrait: null,
      updatedAt: ahora,
    },
    {
      id: NEW_ID(),
      kind: 'fact',
      title: 'Algo llama a la marea',
      text: 'Una luz bajo el agua contesta a cada gimido del faro.',
      state: '',
      knownBy: '',
      secret: false,
      portrait: null,
      updatedAt: ahora,
    },
    {
      id: NEW_ID(),
      kind: 'fact',
      title: 'El pacto del farero',
      text: 'El farero cambió su nombre por una luz que nunca se apaga.',
      state: '',
      knownBy: '',
      secret: true,
      portrait: null,
      updatedAt: ahora,
    },
  ];
  const countdowns: Countdown[] = [
    {
      id: NEW_ID(),
      name: 'La marea sube',
      now: 3,
      start: 5,
      kind: 'progress',
      loop: false,
      effect: 'El faro se inunda',
      secret: false,
    },
    {
      id: NEW_ID(),
      name: 'El ritual del farero',
      now: 2,
      start: 6,
      kind: 'consequence',
      loop: false,
      effect: 'Despierta al vigilante del faro',
      secret: true,
    },
  ];
  campaign.journal = journal;
  campaign.countdowns = countdowns;
  guardarCampana(campaign, [kael, bria]);

  DB.tx(() => {
    insertarMensaje('historia', 1, 'chapter', 'Capítulo 2: La marea que sube');
    insertarMensaje('historia', 2, 'scene', `El faro — ${campaign.scene.place}`, {
      data: {
        type: 'scene',
        title: campaign.scene.title,
        place: campaign.scene.place,
        image: campaign.scene.image,
      },
    });
    insertarMensaje('historia', 3, 'gm', 'El faro gime cuando la marea sube. La puerta de la bodega tiembla.\n\n¿Qué hacen?');
    insertarMensaje('historia', 4, 'player', 'Subo por la escalera y empujo la puerta con el hombro.', {
      userId: 'ana',
      characterId: kael.id,
    });
    const fila: Array<{
      kind: MessageKind;
      text: string;
      data?: Message['data'];
      userId?: string;
      characterId?: string;
    }> = [
      { kind: 'roll', text: 'Kael: crítico (18)', data: datosDuality('crit', kael, 'Forzar la puerta'), userId: 'ana', characterId: kael.id },
      { kind: 'roll', text: 'Kael: éxito con Esperanza (15)', data: datosDuality('successHope', kael, 'Saltar la grieta'), userId: 'ana', characterId: kael.id },
      { kind: 'roll', text: 'Bria: éxito con Miedo (15)', data: datosDuality('successFear', bria, 'Leer las runas'), userId: 'beto', characterId: bria.id },
      { kind: 'roll', text: 'Kael: fallo con Esperanza (14)', data: datosDuality('failHope', kael, 'Sostener la puerta'), userId: 'ana', characterId: kael.id },
      { kind: 'roll', text: 'Bria: fallo con Miedo (14)', data: datosDuality('failFear', bria, 'Correr por el muelle'), userId: 'beto', characterId: bria.id },
      { kind: 'roll', text: 'Kael: éxito (13)', data: datosDuality('success', kael, 'Reacción ante la ola'), userId: 'ana', characterId: kael.id },
      { kind: 'roll', text: 'Bria: fallo (11)', data: datosDuality('fail', bria, 'Reacción ante la ola'), userId: 'beto', characterId: bria.id },
      { kind: 'roll', text: 'Bandido: Cuchillo (21)', data: datosGm(kael) },
      { kind: 'event', text: 'Kael marca 1 PV', data: { type: 'event', icon: 'hp', lines: ['Kael marca 1 PV'] } },
      { kind: 'event', text: 'Bria marca 1 Estrés', data: { type: 'event', icon: 'stress', lines: ['Bria marca 1 Estrés'] } },
      { kind: 'aside', text: '¿Alguien trae cuerda? La mía se quedó en el bote.', userId: 'ana', characterId: kael.id },
      { kind: 'player', text: 'Yo tengo una cuerda corta y una linterna.', userId: 'beto', characterId: bria.id },
      { kind: 'gm', text: 'La marea les moja los tobillos. Una luz tenue se mueve bajo el agua.' },
      { kind: 'roll', text: 'Kael: crítico (18)', data: datosDuality('crit', kael, 'Buscar la luz'), userId: 'ana', characterId: kael.id },
      { kind: 'event', text: 'La marea sube: 3', data: { type: 'event', icon: 'countdown', lines: ['La marea sube: 3'] } },
      {
        kind: 'scene',
        text: 'La bodega del faro — Bajo el faro',
        data: { type: 'scene', title: 'La bodega del faro', place: 'Bajo el faro', image: IMAGEN_ESCENA },
      },
      { kind: 'gm', text: 'La bodega huele a sal y a hierro. En el centro hay un círculo grabado en la piedra.' },
      { kind: 'player', text: 'Me acerco al círculo sin pisarlo y lo examino.', userId: 'ana', characterId: kael.id },
      { kind: 'roll', text: 'Kael: éxito con Esperanza (15)', data: datosDuality('successHope', kael, 'Examinar el círculo'), userId: 'ana', characterId: kael.id },
      { kind: 'event', text: 'Nueva nota en el diario', data: { type: 'event', icon: 'journal', lines: ['Nueva nota: El pacto del farero'] } },
      { kind: 'gm', text: 'Las runas responden con un pulso de luz. Algo bajo la piedra se acomoda.' },
      { kind: 'roll', text: 'Bria: fallo con Esperanza (14)', data: datosDuality('failHope', bria, 'Descifrar las runas'), userId: 'beto', characterId: bria.id },
      { kind: 'event', text: 'El grupo respira', data: { type: 'event', icon: 'rest', lines: ['El grupo respira', 'Kael libera 1 Estrés'] } },
      { kind: 'gm', text: 'El agua empieza a subir más rápido. La puerta de arriba se cierra sola.' },
      { kind: 'player', text: 'Grito para que nos abran y busco una salida por el techo.', userId: 'beto', characterId: bria.id },
      { kind: 'gm', text: 'La farera levanta el candil desde lo alto de la escalera.\n\n—El faro no se abre dos veces.\n\nLa marea sigue subiendo.' },
    ];
    for (let i = 0; i < fila.length; i += 1) {
      const entrada = fila[i]!;
      insertarMensaje('historia', i + 5, entrada.kind, entrada.text, {
        data: entrada.data,
        userId: entrada.userId,
        characterId: entrada.characterId,
      });
    }
  });
}

function sembrarViva(): void {
  const kael = conEquipo(nuevoPersonaje('Kael', 'ana', CONTENT.ix), CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('viva', {
    title: 'La costa hundida',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 1, title: 'El faro que gime' },
    fear: 4,
  });
  campaign.countdowns = [
    { id: NEW_ID(), name: 'La marea sube', now: 3, start: 6, kind: 'progress', loop: false, effect: 'La cantera se inunda', secret: false },
    { id: NEW_ID(), name: 'La voz despierta', now: 2, start: 4, kind: 'consequence', loop: false, effect: 'Sale del agua', secret: true },
  ];
  guardarCampana(campaign, [kael, bria]);
  TABLA.updateTable('viva', (g) => {
    llenarHistoria(g);
    g.c.scene.image = IMAGEN_ESCENA;
    emit(g, { kind: 'gm', userId: null, characterId: null, text: 'El agua de la cantera sube otro escalón. Desde el fondo, una voz repite la última palabra que dijo Kael.\n\n¿Qué hacen?', data: null });
  });
  // Cada escena, a la hora en que llegaron a ese lugar.
  const lugares = new Map(DB.getCampaign('viva')!.journal.map((nota) => [nota.title, nota.createdAt]));
  for (const mensaje of DB.listAllMessages('viva')) {
    const at = mensaje.data?.type === 'scene' ? lugares.get(mensaje.data.place) : undefined;
    if (at) DB.raw.prepare("UPDATE messages SET at = ?, doc = json_set(doc, '$.at', ?) WHERE id = ?").run(at, at, mensaje.id);
  }
}

function sembrarTirada(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('tirada', {
    title: 'La grieta del muelle',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 1, title: 'El muelle roto' },
    fear: 3,
  });
  campaign.scene = {
    ...escenaVacia(),
    title: 'El muelle roto',
    place: 'Costa de Hollowmere',
    text: 'Una grieta corta el muelle en dos. El faro gime al otro lado.',
    image: IMAGEN_ESCENA,
  };
  const pending: PendingRoll = {
    type: 'roll',
    id: NEW_ID(),
    characterId: kael.id,
    kind: 'action',
    trait: 'agility',
    difficulty: 14,
    why: 'Saltar la grieta',
    adv: [],
    dis: [],
    mods: [{ label: 'Agilidad', value: 2 }],
    weaponId: null,
    action: null,
    scale: 1,
    targets: [],
    suggested: ['Rastrear'],
    helpers: [],
    stakes: { success: 'Llegas al otro lado.', failure: 'Caes al agua helada.' },
    threat: null,
    callId: null,
  };
  campaign.turn = { ...turnoVacio(), pending };
  guardarCampana(campaign, [kael, bria]);
  insertarMensaje('tirada', 1, 'scene', campaign.scene.title, {
    data: { type: 'scene', title: campaign.scene.title, place: campaign.scene.place, image: campaign.scene.image },
  });
  insertarMensaje('tirada', 2, 'gm', 'Kael corre hacia la grieta con la marea a los talones.');
}

function sembrarCombate(): void {
  const kael = conEquipo(nuevoPersonaje('Kael', 'ana', CONTENT.ix), CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('combate', {
    title: 'El asalto del muelle',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'Guardianes del faro' },
    fear: 4,
  });
  guardarCampana(campaign, [kael, bria]);
  const adversarios = CONTENT.ix.pack.adversaries.filter((a) => a.tier === 1);
  const jefe =
    adversarios.find((a) => a.type === 'leader' || a.type === 'solo') ?? adversarios[0]!;
  const comunes = adversarios.filter((a) => ['standard', 'bruiser', 'ranged'].includes(a.type));
  const comun = comunes[0] ?? adversarios.find((a) => a.type !== jefe.type)!;
  const esbirro = adversarios.find((a) => a.type === 'minion') ?? adversarios.find((a) => a.id !== jefe.id && a.id !== comun.id) ?? comun;
  TABLA.updateTable('combate', (g) => {
    g.c.scene.title = 'El muelle viejo';
    g.c.scene.place = 'Costa de Hollowmere';
    g.c.scene.text = 'Criaturas salen del agua y rodean a Kael y Bria.';
    g.c.scene.image = IMAGEN_ESCENA;
    startCombat(g, [
      { name: jefe.name },
      { name: comun.name, count: 2 },
      { name: esbirro.name, count: 4 },
    ]);
    const lista = g.c.scene.adversaries;
    for (const adversario of lista) {
      adversario.known = true;
      adversario.portrait = CONTENT.art.adversarios[adversario.defId] ?? null;
    }
    if (lista[0]) {
      lista[0].hp = Math.max(1, Math.ceil(lista[0].hpMax * 0.4));
    }
    if (lista[1]) {
      lista[1].hp = Math.max(1, Math.ceil(lista[1].hpMax * 0.65));
    }
    if (lista[3]) setCondition(g, lista[3].id, 'vulnerable', true, 'Hasta que se quite');
    const board = g.c.scene.board;
    if (board) {
      const kaelToken = board.tokens.find((token) => token.id === kael.id);
      const vecino = lista[0] ?? lista[1];
      const token = vecino ? board.tokens.find((entry) => entry.id === vecino.id) : undefined;
      if (kaelToken && token) {
        const alrededor = [
          { x: kaelToken.x + 1, y: kaelToken.y },
          { x: kaelToken.x - 1, y: kaelToken.y },
          { x: kaelToken.x, y: kaelToken.y + 1 },
          { x: kaelToken.x, y: kaelToken.y - 1 },
          { x: kaelToken.x + 1, y: kaelToken.y + 1 },
          { x: kaelToken.x - 1, y: kaelToken.y + 1 },
          { x: kaelToken.x + 1, y: kaelToken.y - 1 },
          { x: kaelToken.x - 1, y: kaelToken.y - 1 },
        ];
        const otrosPc = [...g.pcs.values()]
          .filter((pc) => pc.id !== kael.id)
          .map((pc) => board.tokens.find((entry) => entry.id === pc.id))
          .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
        const casilla =
          alrededor.find(
            (square) =>
              freeSquare(board, square, token.id) &&
              otrosPc.every((pc) => gap(square, pc) > 1),
          ) ?? alrededor.find((square) => freeSquare(board, square, token.id));
        if (casilla) {
          token.x = casilla.x;
          token.y = casilla.y;
          board.from[token.id] = { x: casilla.x, y: casilla.y };
        }
      }
      syncDistances(
        board,
        lista,
        [...g.pcs.values()].filter((pc) => pc.status === 'alive').map((pc) => pc.id),
      );
    }
  });
}

function sembrarGolpe(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('golpe', {
    title: 'El golpe en la puerta',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'La puerta de hierro' },
    fear: 3,
  });
  guardarCampana(campaign, [kael, bria]);
  TABLA.updateTable('golpe', (g) => {
    g.c.scene.title = 'Pasillo del faro';
    g.c.scene.place = 'Costa de Hollowmere';
    g.c.scene.text = 'Algo golpea la puerta desde el otro lado.';
    g.c.scene.image = IMAGEN_ESCENA;
    const pc = g.pcs.get(kael.id)!;
    const lines = hitCharacter(g, pc.id, { amount: 9, types: ['physical'] }, 'Bandido');
    event(g, 'hp', lines);
    if (!g.c.turn.pending || g.c.turn.pending.type !== 'damage') {
      const sheet = sheetOf(pc, g.ix);
      const pending: PendingDamage = {
        type: 'damage',
        id: g.newId(),
        characterId: pc.id,
        from: 'Bandido',
        amount: 9,
        types: ['physical'],
        direct: false,
        hp: 2,
        options: [
          {
            id: 'armor',
            label: 'Armadura',
            cost: { res: 'armor', amount: 1 },
            steps: Math.max(1, sheet.armorSteps),
            max: Math.min(Math.max(1, sheet.armorMax - pc.marks.armor), Math.max(1, sheet.armorPerHit)),
          },
        ],
        callId: null,
      };
      g.c.turn.pending = pending;
    }
  });
}

function sembrarDescanso(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('descanso', {
    title: 'Una noche en la bodega',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'La marea que sube' },
    fear: 2,
  });
  guardarCampana(campaign, [kael, bria]);
  TABLA.updateTable('descanso', (g) => {
    g.c.scene.title = 'Bodega del faro';
    g.c.scene.place = 'Costa de Hollowmere';
    g.c.scene.text = 'El agua se calma por un momento. Es buen momento para un descanso corto.';
    g.c.scene.image = IMAGEN_ESCENA;
    const pc = g.pcs.get(kael.id)!;
    if (pc) {
      pc.marks.hp = Math.min(2, sheetOf(pc, g.ix).hpMax);
      pc.marks.stress = Math.min(1, sheetOf(pc, g.ix).stressMax);
    }
    startRest(g, 'short');
  });
}

function sembrarMuerte(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('muerte', {
    title: 'El último aliento',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'La marea que sube' },
    fear: 6,
  });
  guardarCampana(campaign, [kael, bria]);
  TABLA.updateTable('muerte', (g) => {
    g.c.scene.title = 'La escalera del faro';
    g.c.scene.place = 'Costa de Hollowmere';
    g.c.scene.text = 'Kael cae al pie de la escalera. La marea llega a sus rodillas.';
    g.c.scene.image = IMAGEN_ESCENA;
    const pc = g.pcs.get(kael.id)!;
    const sheet = sheetOf(pc, g.ix);
    pc.marks.hp = sheet.hpMax;
    startDeath(g, pc.id);
    emit(g, {
      kind: 'gm',
      userId: null,
      characterId: null,
      text: 'Kael está al borde de la muerte. Elige cómo se despide.',
      data: null,
    });
  });
}

function sembrarInvitado(): void {
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const campaign = crearCampana('invitado', {
    title: 'La puerta abierta',
    status: 'playing',
    ownerId: 'beto',
    members: [miembro(USUARIOS.ana!, null, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 1, title: 'El faro que gime' },
    fear: 3,
  });
  campaign.scene = {
    ...escenaVacia(),
    title: 'El muelle viejo',
    place: 'Costa de Hollowmere',
    text: 'El faro gime cuando la marea sube y el grupo ya está dentro.',
    image: IMAGEN_ESCENA,
  };
  guardarCampana(campaign, [bria], [kael]);
  insertarMensaje('invitado', 1, 'gm', 'El faro gime y la bodega huele a sal. ¿Te unes a la historia?');
}

function sembrarCuota(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('cuota', {
    title: 'El farol sin cuota',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'La marea que sube' },
    fear: 2,
  });
  campaign.scene = {
    ...escenaVacia(),
    title: 'La sala del farol',
    place: 'Costa de Hollowmere',
    text: 'El farol parpadea y la respuesta del DJ se queda sin cuota.',
    image: IMAGEN_ESCENA,
  };
  campaign.turn = {
    ...turnoVacio(),
    status: 'error',
    error: 'Se agotó la cuota del DJ. Inténtalo de nuevo en unos minutos.',
  };
  guardarCampana(campaign, [kael, bria]);
  insertarMensaje('cuota', 1, 'player', 'Empujo la puerta con el hombro.', {
    userId: 'ana',
    characterId: kael.id,
  });
}

function sembrarError(): void {
  const kael = nuevoPersonaje('Kael', 'ana', CONTENT.ix);
  const bria = nuevoPersonaje('Bria', 'beto', CONTENT.ix);
  const campaign = crearCampana('error', {
    title: 'El farol parpadea',
    status: 'playing',
    members: [miembro(USUARIOS.ana!, kael, NOW()), miembro(USUARIOS.beto!, bria, NOW())],
    chapter: { number: 2, title: 'La marea que sube' },
    fear: 4,
  });
  campaign.scene = {
    ...escenaVacia(),
    title: 'La sala del farol',
    place: 'Costa de Hollowmere',
    text: 'El farol parpadea y la respuesta del DJ no llega.',
    image: IMAGEN_ESCENA,
  };
  campaign.turn = {
    ...turnoVacio(),
    status: 'error',
    error: 'El DJ no respondió a tiempo. Puedes reintentar o deshacer la última jugada.',
  };
  guardarCampana(campaign, [kael, bria]);
  insertarMensaje('error', 1, 'player', 'Toco el farol para ver si responde.', {
    userId: 'ana',
    characterId: kael.id,
  });
  const turnDoc: TurnDoc = {
    messages: [{ role: 'user', content: 'Toco el farol para ver si responde.' }],
    queue: [],
    waiting: null,
    notes: [],
    rounds: 1,
    nudged: false,
    input: 'Toco el farol para ver si responde.',
    upTo: 0,
  };
  DB.saveTurn('error', turnDoc);
}

// ---------------------------------------------------------------- modelo de guion

function dosParrafos(ultimo: string): string {
  const idea = ultimo.replace(/\s+/g, ' ').trim().slice(0, 160) || 'la mesa espera tu próxima jugada';
  return (
    `El faro gime cuando la marea sube y la madera de la bodega cruje con cada ola. ` +
    `Lo que acabas de decir —${idea}— resuena en el aire húmedo y algo bajo la piedra se mueve.\n\n` +
    `Kael y Bria sienten cómo el agua les llega a los tobillos mientras la luz del farol parpadea una vez más. ` +
    `La puerta de arriba se cierra con un golpe seco. ¿Qué haces ahora?`
  );
}

function chunkTresPalabras(texto: string): string[] {
  const salida: string[] = [];
  const parrafos = texto.split('\n\n');
  parrafos.forEach((parrafo, indice) => {
    const palabras = parrafo.split(/\s+/).filter(Boolean);
    for (let i = 0; i < palabras.length; i += 3) {
      const grupo = palabras.slice(i, i + 3).join(' ');
      const ultimo = i + 3 >= palabras.length;
      const sufijo = indice < parrafos.length - 1 && ultimo ? '\n\n' : ultimo ? '' : ' ';
      salida.push(grupo + sufijo);
    }
  });
  return salida;
}

const espera = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const LLM_GUION: Llm = {
  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
    const inicio = Date.now();
    if (opts.tools?.some((tool) => tool.name === 'entregar_plan')) {
      const args = {
        titulo: 'La costa hundida',
        gancho: 'Un faro que gime cuando la marea sube y una luz que contesta bajo el agua.',
        mundo: 'Costa de Hollowmere, niebla, marea viva y un pacto viejo.',
        situacion: 'El grupo llega al faro antes de que la marea cubra la bodega.',
        frentes: ['La marea sube', 'La farera sabe más de lo que dice'],
        secretos: ['El farero cambió su nombre por una luz que nunca se apaga.'],
        pnj: ['La farera'],
        lugares: ['El faro de Hollowmere', 'La bodega'],
        escena_inicial: 'El muelle viejo, con el faro gimiendo al fondo.',
        adversarios: ['Bandido'],
        tono: 'Aventura inquietante junto al mar.',
      };
      return {
        text: '',
        calls: [{ id: 'call-plan', name: 'entregar_plan', arguments: JSON.stringify(args) }],
        usage: { prompt: 0, completion: 0 },
        finish: 'tool_calls',
        ms: 0,
      };
    }
    const ultimo = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const texto = dosParrafos(ultimo);
    for (const trozo of chunkTresPalabras(texto)) {
      if (opts.signal?.aborted) break;
      await espera(40);
      opts.onText?.(trozo);
    }
    return {
      text: texto,
      calls: [],
      usage: { prompt: 0, completion: 0 },
      finish: 'stop',
      ms: Date.now() - inicio,
    };
  },
};

const TURNOS = createTurns({
  llm: LLM_GUION,
  update: (id, fn) => TABLA.updateTable(id, fn),
  load: (id) => {
    const g = TABLA.loadTable(id);
    if (!g) throw new HttpError(404, 'La partida no existe.');
    return g;
  },
  messages: (id) => TABLA.pageMessages(id, null, 200).messages,
  saveTurn: (id, doc) => DB.saveTurn(id, doc),
  readTurn: (id) => DB.getTurn(id) as TurnDoc | null,
  publish: (id, event) => LIVE.publish(id, event),
  snapshot: (id, kind) => {
    TABLA.snapshot(id, kind);
  },
  newId: NEW_ID,
  config: { sleep: async () => undefined, delays: { busy: [], fail: [] } },
});

// ---------------------------------------------------------------- rutas de la maqueta

function mutar<T>(id: string, fn: (g: Game) => T): T {
  TABLA.snapshot(id, 'input');
  return TABLA.updateTable(id, fn);
}

function pcDeUsuario(g: Game, user: User): Character | undefined {
  return [...g.pcs.values()].find((pc) => pc.userId === user.id) ?? g.pcs.values().next().value;
}

async function cuerpo(c: Context): Promise<Record<string, unknown>> {
  try {
    const valor = await c.req.json();
    return valor && typeof valor === 'object' && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function listaDe(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.filter((entrada): entrada is string => typeof entrada === 'string');
  if (typeof valor === 'string' && valor.trim()) return [valor.trim()];
  return [];
}

function comoObjeto(valor: unknown): Record<string, number> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  const salida: Record<string, number> = {};
  for (const [clave, entrada] of Object.entries(valor as Record<string, unknown>)) {
    const numero = Number(entrada);
    if (Number.isFinite(numero) && numero > 0) salida[clave] = Math.trunc(numero);
  }
  return salida;
}

function aceptado(c: Context, datos: Record<string, unknown> = {}): Response {
  return c.json({ ok: true, accepted: true, ...datos }, 202);
}

function registrarRutasJuego(app: Hono<AppEnv>): void {
  app.post('/dh/api/campaigns/:id/say', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const text = typeof datos.text === 'string' ? datos.text.trim() : 'Miro alrededor.';
    const aside = Boolean(datos.aside);
    mutar(id, (g) => {
      const pc = pcDeUsuario(g, user);
      emit(g, {
        kind: aside ? 'aside' : 'player',
        userId: user.id,
        characterId: pc?.id ?? null,
        text: text || 'Miro alrededor.',
        data: null,
      });
    });
    if (!aside) {
      void TURNOS.begin(id, text || 'Miro alrededor.').catch(() => undefined);
    }
    return aceptado(c, { message: text });
  });

  app.post('/dh/api/campaigns/:id/attack', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const weaponId = typeof datos.weaponId === 'string' ? datos.weaponId : null;
    mutar(id, (g) => {
      const pc = pcDeUsuario(g, user);
      if (!pc) throw new RuleError('No hay un personaje en la mesa.');
      const pedidos = listaDe(datos.targets);
      const vivos = g.c.scene.adversaries.filter((a) => !a.defeated).map((a) => a.id);
      const targets = pedidos.filter((t) => vivos.includes(t));
      const usados = targets.length > 0 ? targets : vivos.slice(0, 1);
      if (usados.length === 0) {
        emit(g, {
          kind: 'gm',
          userId: null,
          characterId: null,
          text: `${pc.name} se prepara para atacar, pero no hay nadie enfrente.`,
          data: null,
        });
        return;
      }
      engineAttack(g, pc.id, weaponId ?? pc.equip.primary, usados);
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/use', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const sourceId = typeof datos.sourceId === 'string' ? datos.sourceId : '';
    const actionId = typeof datos.actionId === 'string' ? datos.actionId : '';
    const targets = listaDe(datos.targets);
    const scale = typeof datos.scale === 'number' ? Math.max(0, Math.trunc(datos.scale)) : 1;
    mutar(id, (g) => {
      const pc = pcDeUsuario(g, user);
      if (!pc) throw new RuleError('No hay un personaje en la mesa.');
      if (!sourceId || !actionId) {
        emit(g, {
          kind: 'gm',
          userId: null,
          characterId: null,
          text: `${pc.name} usa una habilidad de su hoja.`,
          data: null,
        });
        return;
      }
      useAction(g, pc.id, { sourceId, actionId }, { targets, scale });
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/roll', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const experiences = listaDe(datos.experiences);
    const adv = datos.adv as string | string[] | number | undefined;
    const dis = datos.dis as string | string[] | number | undefined;
    mutar(id, (g) => {
      let pendiente = g.c.turn.pending;
      if (!pendiente || pendiente.type !== 'roll') {
        const pc = pcDeUsuario(g, user);
        if (!pc) throw new RuleError('No hay un personaje en la mesa.');
        askRoll(g, { characters: [pc.id], trait: 'agility', difficulty: 12, why: 'Tirada de la maqueta' });
        pendiente = g.c.turn.pending;
      }
      if (pendiente && pendiente.type === 'roll') {
        resolveRoll(g, pendiente.characterId, {
          experiences,
          ...(adv !== undefined ? { adv } : {}),
          ...(dis !== undefined ? { dis } : {}),
        });
      }
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/help', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    mutar(id, (g) => {
      const pendiente = g.c.turn.pending;
      const pc = pcDeUsuario(g, user);
      if (!pc) throw new RuleError('No hay un personaje en la mesa.');
      if (pendiente && pendiente.type === 'roll') {
        const ayuda = [...g.pcs.values()].find((otro) => otro.id !== pendiente.characterId) ?? pc;
        engineHelp(g, ayuda.id === pendiente.characterId ? pc.id : ayuda.id);
      } else {
        emit(g, {
          kind: 'event',
          userId: null,
          characterId: null,
          text: `${pc.name} ofrece ayuda al grupo.`,
          data: { type: 'event', icon: 'hope', lines: [`${pc.name} ofrece ayuda al grupo.`] },
        });
      }
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/unroll', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    mutar(id, (g) => {
      const pendiente = g.c.turn.pending;
      if (pendiente && pendiente.type === 'roll') {
        try {
          engineUnroll(g);
        } catch {
          g.c.turn.pending = null;
        }
      }
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/defend', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    mutar(id, (g) => {
      const candidatos = [g.c.turn.pending, ...g.c.turn.queue];
      const pendiente =
        candidatos.find((p): p is PendingDamage => p?.type === 'damage' && p.characterId === pcDeUsuario(g, user)?.id) ??
        candidatos.find((p): p is PendingDamage => p?.type === 'damage');
      if (!pendiente) {
        const pc = pcDeUsuario(g, user);
        if (pc) {
          const lines = hitCharacter(g, pc.id, { amount: 7, types: ['physical'] }, 'Bandido');
          event(g, 'hp', lines);
        }
        return;
      }
      engineDefend(g, pendiente.characterId, comoObjeto(datos.options));
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/rest', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const tipo = datos.rest === 'long' ? 'long' : 'short';
    mutar(id, (g) => {
      if (g.c.turn.pending?.type === 'rest') return;
      startRest(g, tipo);
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/rest/moves', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const moves = Array.isArray(datos.moves) ? datos.moves : [{ move: 'prepare' }];
    mutar(id, (g) => {
      if (g.c.turn.pending?.type !== 'rest') startRest(g, 'short');
      const pendiente = g.c.turn.pending;
      if (!pendiente || pendiente.type !== 'rest') return;
      const pc = pcDeUsuario(g, user) ?? g.pcs.values().next().value;
      if (!pc) return;
      try {
        chooseRest(g, pc.id, moves as Parameters<typeof chooseRest>[2]);
      } catch {
        chooseRest(g, pc.id, [{ move: 'prepare' }]);
      }
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/rest/finish', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    mutar(id, (g) => {
      if (g.c.turn.pending?.type === 'rest') finishRest(g);
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/death', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    const move = typeof datos.move === 'string' ? datos.move : 'avoid';
    const words = typeof datos.words === 'string' ? datos.words : undefined;
    mutar(id, (g) => {
      const pendiente = [g.c.turn.pending, ...g.c.turn.queue].find((p) => p?.type === 'death');
      if (pendiente && pendiente.type === 'death') {
        resolveDeath(g, pendiente.characterId, { move, ...(words ? { words } : {}) });
        return;
      }
      const pc = [...g.pcs.values()].find((p) => p.status === 'down') ?? pcDeUsuario(g, user);
      if (!pc) return;
      startDeath(g, pc.id);
      resolveDeath(g, pc.id, { move, ...(words ? { words } : {}) });
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/undo', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    try {
      const resultado = TABLA.undo(id);
      return c.json({ ok: true, ...resultado }, 202);
    } catch (error) {
      if (error instanceof HttpError) {
        return aceptado(c, { view: TABLA.view(id), simulated: true });
      }
      throw error;
    }
  });

  app.post('/dh/api/campaigns/:id/retry', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    if (DB.getTurn(id)) void TURNOS.retry(id).catch(() => undefined);
    else void TURNOS.begin(id, 'Continúa la historia.').catch(() => undefined);
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/continue', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    if (DB.getTurn(id)) {
      void TURNOS.resume(id).catch(() => undefined);
    } else {
      mutar(id, (g) => {
        g.c.turn.status = 'idle';
        g.c.turn.error = null;
        emit(g, {
          kind: 'gm',
          userId: null,
          characterId: null,
          text: 'La historia sigue. El faro gime y la marea sube.',
          data: null,
        });
      });
    }
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/level', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    mutar(id, (g) => grantLevel(g));
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/adjust', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    TABLA.requireMember(id, user.id);
    const datos = await cuerpo(c);
    mutar(id, (g) => {
      const pc = pcDeUsuario(g, user);
      const characterId = typeof datos.characterId === 'string' ? datos.characterId : pc?.id ?? '';
      const res = typeof datos.res === 'string' ? datos.res : 'hp';
      const delta = typeof datos.delta === 'number' ? Math.trunc(datos.delta) : 0;
      if (!characterId) throw new RuleError('No hay un personaje para ajustar.');
      engineAdjust(g, characterId, res, delta, 'Ajuste manual');
    });
    return aceptado(c);
  });

  app.post('/dh/api/campaigns/:id/start', async (c) => {
    const id = c.req.param('id');
    const user = usuarioDe(c);
    const campaign = TABLA.requireOwner(id, user.id);
    if (campaign.status === 'lobby' || campaign.status === 'preparing') {
      mutar(id, (g) => {
        g.c.status = 'playing';
        g.c.turn.status = 'idle';
        g.c.turn.error = null;
        newScene(g, {
          title: 'El muelle viejo',
          place: 'Costa de Hollowmere',
          text: 'El faro gime cuando la marea sube y el grupo llega al muelle.',
          kind: 'exploration',
          image: IMAGEN_ESCENA,
        });
      });
      void TURNOS.begin(id, 'Abre la escena inicial y narra qué ven.').catch(() => undefined);
    }
    return aceptado(c, { view: TABLA.view(id) });
  });

  app.post('/dh/api/characters/suggest', async (c) => {
    usuarioDe(c);
    return aceptado(c, {
      name: 'Kael',
      look: 'Ropa de viaje gastada y una mirada que no se queda quieta.',
      experiences: ['Valiente', 'Curiosa'],
      background: ['Prefiero resolverlo hablando, pero tengo un plan si no funciona.'],
      connections: ['Confío en quien está a mi lado cuando la marea sube.'],
    });
  });

  app.delete('/dh/api/characters/:id', (c) => {
    const user = usuarioDe(c);
    const id = c.req.param('id');
    const personaje = DB.getCharacter(id);
    if (!personaje || personaje.userId !== user.id) {
      throw new RuleError('El personaje no existe.');
    }
    if (personaje.campaignId) {
      throw new RuleError('No puedes borrar un personaje que está en una partida.');
    }
    DB.raw.prepare('DELETE FROM characters WHERE id = ?').run(id);
    return c.json({ ok: true });
  });
}

// ---------------------------------------------------------------- arranque

function sembrarTodo(): void {
  sembrarSala();
  sembrarHistoria();
  sembrarTirada();
  sembrarCombate();
  sembrarGolpe();
  sembrarDescanso();
  sembrarMuerte();
  sembrarError();
  sembrarInvitado();
  sembrarCuota();
  sembrarViva();
}

sembrarTodo();

const BASE_APP = createApp({
  db: DB,
  live: LIVE,
  now: NOW,
  newId: NEW_ID,
  session: usuarioDe,
  config: {
    port: PORT,
    host: HOST,
    ttsUrl: process.env.TTS_URL || null,
    ttsVoice: process.env.TTS_VOICE || null,
    ttsModel: process.env.TTS_MODEL || null,
    llmApiKey: null,
  },
});

const APP = new Hono<AppEnv>();

APP.use('*', async (c, next) => {
  const como = (c.req.query('como') ?? '').toLowerCase();
  const cookie = como === 'beto' || como === 'ana' ? como : null;
  await next();
  if (cookie) c.header('Set-Cookie', `dh_como=${cookie}; Path=/; SameSite=Lax`);
});

// El juego hermano guarda aquí las preferencias de audio de cada cuenta.
APP.get('/api/profile', (c) => c.json({ settings: {} }));
APP.patch('/api/profile', (c) => c.json({ settings: {} }));

APP.get('/', (c) =>
  c.html(
    '<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Inicio de 5e</title></head><body><main><h1>Inicio de 5e</h1></main></body></html>',
  ),
);

async function reenviarAssets(c: Context) {
  const url = new URL(c.req.url);
  try {
    const respuesta = await fetch(`${ASSETS_URL}${url.pathname}${url.search}`);
    const headers = new Headers();
    const tipo = respuesta.headers.get('content-type');
    if (tipo) headers.set('content-type', tipo);
    const cache = respuesta.headers.get('cache-control');
    if (cache) headers.set('cache-control', cache);
    return new Response(respuesta.body, { status: respuesta.status, headers });
  } catch {
    return c.text('No se pudo conseguir el arte.', 502);
  }
}

APP.get('/assets/*', reenviarAssets);
APP.get('/dice-box/*', reenviarAssets);

registrarRutasJuego(APP);

APP.all('*', async (c) => {
  const respuesta = await BASE_APP.fetch(c.req.raw, c.env);
  return respuesta;
});

APP.onError((error, c) => {
  if (error instanceof HttpError) {
    return c.json(
      { error: error.message },
      error.status as 400 | 401 | 403 | 404 | 409 | 500 | 503,
    );
  }
  if (error instanceof RuleError) return c.json({ error: error.message }, 400);
  const mensaje = error instanceof Error ? error.message : 'Error interno de la maqueta.';
  return c.json({ error: mensaje }, 500);
});

await llenarMesa('viva', async (ruta, como, cuerpo) =>
  APP.request(ruta, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `dh_como=${como}` },
    body: JSON.stringify(cuerpo),
  }),
);

const servidor = serve({ fetch: APP.fetch, port: PORT, hostname: HOST }, (info) => {
  const base = `http://127.0.0.1:${info.port}`;
  console.log(`Maqueta en ${base}/dh/`);
  console.log('Direcciones:');
  console.log(`  ${base}/  — Inicio de 5e`);
  console.log(`  ${base}/dh/  — Inicio`);
  for (const id of ['sala', 'historia', 'tirada', 'combate', 'golpe', 'descanso', 'muerte', 'error', 'invitado', 'cuota', 'viva']) {
    console.log(`  ${base}/dh/partida/${id}  — ${id}`);
  }
  console.log(`  ${base}/dh/api/campaigns/sala?como=beto  — sesión de Beto con cookie`);
  console.log(`  ${base}/assets/*  — arte reenviado a ${ASSETS_URL}`);
});

const cerrar = (): void => {
  LIVE.close();
  servidor.close(() => {
    DB.close();
    process.exit(0);
  });
};

process.on('SIGTERM', cerrar);
process.on('SIGINT', cerrar);
