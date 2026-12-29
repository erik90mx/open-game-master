// Partidas al azar con el contenido real: alimenta pruebas de resistencia de la web.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type {
  Campaign,
  CampaignView,
  Character,
  CharacterView,
  ContentPack,
  Message,
} from '../src/shared/types.ts';
import { indexContent, mergeSpanish } from '../src/engine/content.ts';
import type { ContentIndex } from '../src/engine/content.ts';
import { applyLevel, autoLevel, createCharacter, defaultDraft } from '../src/engine/build.ts';
import { sheetOf, tierOf } from '../src/engine/sheet.ts';
import { askRoll, attack, help, resolveRoll, unroll } from '../src/engine/roll-flow.ts';
import { moveGear, swapCard, toggle, useAction } from '../src/engine/actions.ts';
import { gearOf } from '../src/engine/gear.ts';
import {
  activate,
  adjust,
  countdown,
  endCombat,
  give,
  groupAttack,
  harm,
  move,
  newScene,
  note,
  setCondition,
  startCombat,
} from '../src/engine/gm-moves.ts';
import { defend } from '../src/engine/hits.ts';
import { chooseRest, finishRest, startRest, startSession } from '../src/engine/rest.ts';
import { resolveDeath } from '../src/engine/death.ts';
import { grantLevel } from '../src/engine/levels.ts';
import { viewOf } from '../src/engine/view.ts';
import { RuleError } from '../src/engine/error.ts';
import type { Game } from '../src/engine/game.ts';

let cacheContenido: ContentIndex | null = null;

function contenido(): ContentIndex {
  if (cacheContenido) return cacheContenido;
  const base = JSON.parse(
    readFileSync(new URL('../content/base.json', import.meta.url), 'utf8'),
  ) as ContentPack;
  const es = JSON.parse(
    readFileSync(new URL('../content/es.json', import.meta.url), 'utf8'),
  ) as Record<string, Record<string, unknown>>;
  cacheContenido = indexContent(mergeSpanish(base, es));
  return cacheContenido;
}

export interface ResultadoAzar {
  mensajes: Message[];
  vistas: CampaignView[];
}

/** Juega una partida determinista con el contenido real y devuelve sus mensajes y vistas. */
export function juegaAlAzar(semilla: number, pasos = 60): ResultadoAzar {
  const ix = contenido();
  const mensajes: Message[] = [];
  const vistas: CampaignView[] = [];
  let s = (Math.imul(Math.trunc(Number(semilla) || 1), 7919) >>> 0) || 1;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pick = <T,>(lista: readonly T[]): T => lista[Math.floor(rnd() * lista.length)]!;
  const rng = { die: (n: number): number => 1 + Math.floor(rnd() * n) };
  let k = 0;
  const newId = (): string => `i${semilla}-${k++}`;
  const level = 1 + Math.floor(rnd() * 10);
  const pcs = new Map<string, Character>();
  const c = {
    id: `c${semilla}`,
    ownerId: 'u0',
    title: 'Partida al azar',
    code: 'ABCDEF',
    frame: 'libre',
    premise: '',
    avoid: '',
    cover: '',
    status: 'playing',
    members: [],
    fear: Math.floor(rnd() * 7),
    session: { number: 1, lastActivityAt: '2026-01-01T00:00:00.000Z' },
    chapter: { number: 1, title: '' },
    scene: {
      id: 's',
      title: 'Escena',
      place: '',
      text: '',
      kind: 'exploration',
      image: null,
      environmentId: null,
      adversaries: [],
      startedAt: '2026-01-01T00:00:00.000Z',
    },
    turn: {
      spotlight: 'players',
      status: 'idle',
      pending: null,
      queue: [],
      freeMoves: 0,
      activated: [],
      suggestions: [],
      error: null,
    },
    countdowns: [],
    journal: [],
    shortRests: 0,
    secret: { plan: 'PLAN_SECRETO', summary: '', summaryUpTo: 0 },
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as Campaign;
  const g: Game = {
    c,
    pcs,
    ix,
    rng,
    now: '2026-01-01T00:00:00.000Z',
    newId,
    out: [],
  };

  try {
    const totalPcs = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < totalPcs; i++) {
      const cls = pick(ix.pack.classes);
      const d = defaultDraft(cls.id, ix, pick);
      d.name = ['Kael', 'Mira', 'Tobar'][i]!;
      d.experiences = ['Cazador', 'Ladrona'];
      let ch = createCharacter(d, { id: `p${i}`, userId: `u${i}`, now: g.now, newId }, ix);
      for (let n = 1; n < level; n++) {
        ch.levelsPending = 1;
        ch = applyLevel(ch, autoLevel(ch, ix, pick, newId), ix, newId);
      }
      ch.campaignId = c.id;
      pcs.set(ch.id, ch);
      c.members.push({
        userId: `u${i}`,
        name: `U${i}`,
        avatar: null,
        characterId: ch.id,
        lastSeenAt: '',
      });
    }
  } catch {
    return { mensajes, vistas };
  }

  const tier = tierOf(level);
  const advs = ix.pack.adversaries.filter((a) => a.tier === tier);
  const envs = ix.pack.environments.filter((a) => a.tier === tier);
  const vivos = () => c.scene.adversaries.filter((a) => !a.defeated);
  const pcLista = (): Character[] => [...pcs.values()];

  let seq = 0;
  const capturar = (desde: number): void => {
    for (let j = desde; j < g.out.length; j++) {
      const draft = g.out[j]!;
      seq += 1;
      mensajes.push({
        ...structuredClone(draft),
        id: `m${semilla}-${seq}`,
        seq,
        at: g.now,
      } as Message);
    }
  };

  vistas.push(viewOf(c, pcs, ix));

  for (let i = 0; i < pasos; i++) {
    const antes = structuredClone({ c, pcs: [...pcs] });
    const out0 = g.out.length;
    try {
      const p = c.turn.pending;
      if (p && rnd() < 0.93) {
        const pc = 'characterId' in p ? pcs.get(p.characterId) : undefined;
        if (p.type === 'roll') {
          const op = rnd() < 0.1 ? 'unroll' : rnd() < 0.15 ? 'help' : 'roll';
          if (op === 'unroll') unroll(g);
          else if (op === 'help' && pc) help(g, pick(pcLista()).id);
          else if (pc) {
            resolveRoll(g, p.characterId, {
              experiences: rnd() < 0.3 ? [pick((pc.experiences as { id: string }[])).id] : [],
            });
          }
        } else if (p.type === 'damage') {
          const o: Record<string, number> = {};
          for (const q of p.options) if (rnd() < 0.5) o[q.id] = 1;
          try {
            defend(g, p.characterId, o);
          } catch (error) {
            if (!(error instanceof RuleError)) throw error;
            defend(g, p.characterId, {});
          }
        } else if (p.type === 'rest') {
          const who = Object.entries(p.choices)
            .filter(([, v]) => !v)
            .map(([id]) => id);
          if (rnd() < 0.15 || !who.length) finishRest(g);
          else {
            const id = pick(who);
            chooseRest(g, id, [
              pick([
                { move: 'wounds', targetId: id },
                { move: 'stress', targetId: id },
                { move: 'armor', targetId: id },
                { move: 'prepare' },
              ] as const),
              pick([
                { move: 'wounds', targetId: id },
                { move: 'prepare' },
                { move: 'stress', targetId: id },
              ] as const),
            ]);
          }
        } else {
          const mv = pick(['blaze', 'avoid', 'risk'] as const);
          resolveDeath(g, p.characterId, { move: mv, words: 'Adiós' });
        }
      } else {
        const op = pick([
          'attack',
          'attack',
          'use',
          'use',
          'use',
          'use',
          'ask',
          'ask',
          'combat',
          'activate',
          'activate',
          'activate',
          'activate',
          'group',
          'harm',
          'adjust',
          'cond',
          'toggle',
          'swap',
          'equip',
          'rest',
          'level',
          'scene',
          'end',
          'count',
          'give',
          'note',
          'move',
          'session',
        ]);
        const pc = pick(pcLista());
        const adv = vivos().length ? pick(vivos()) : null;
        const sh = sheetOf(pc, ix);
        if (op === 'attack') {
          const w = pick(sh.attacks);
          if (w) attack(g, pc.id, w.id, adv ? [adv.id] : []);
        } else if (op === 'use') {
          const all: { sourceId: string; actionId: string }[] = [];
          for (const f of sh.features)
            for (const a of f.feature.actions ?? [])
              all.push({ sourceId: f.sourceId, actionId: a.id });
          for (const it of pc.items) {
            const df = it.defId ? ix.item(it.defId) : undefined;
            for (const a of df?.actions ?? [])
              all.push({ sourceId: it.id, actionId: a.id });
          }
          if (!all.length) continue;
          const ref = pick(all);
          const t =
            rnd() < 0.7 && adv
              ? vivos()
                  .slice(0, 1 + Math.floor(rnd() * 3))
                  .map((a) => a.id)
              : [pick(pcLista()).id];
          useAction(g, pc.id, ref, { targets: t, scale: 1 + Math.floor(rnd() * 3) });
        } else if (op === 'ask') {
          askRoll(g, {
            characters: rnd() < 0.3 ? pcLista().map((x) => x.id) : [pc.id],
            trait: pick([
              'agility',
              'strength',
              'finesse',
              'instinct',
              'presence',
              'knowledge',
            ] as const),
            difficulty: 8 + Math.floor(rnd() * 14),
            why: 'Prueba',
            kind: rnd() < 0.4 ? 'reaction' : 'action',
            stakes: { success: 'STAKE_SI', failure: 'STAKE_NO' },
            threat:
              rnd() < 0.4
                ? {
                    from: 'Trampa',
                    damage: {
                      amount: 5 + Math.floor(rnd() * 20),
                      types: ['physical'],
                      direct: rnd() < 0.2,
                      roll: { total: 9, dice: [], flat: 9, critBonus: 0, types: ['physical'], text: '1d8' },
                    },
                    onSave: 'half',
                    conditions: [],
                    marks: [],
                  }
                : null,
          });
        } else if (op === 'combat') {
          if (!advs.length) continue;
          const lista = [1, 2].map(() => {
            const a = pick(advs);
            return { name: a.name, count: a.type === 'minion' ? 3 : 1 };
          });
          startCombat(g, lista, rnd() < 0.4 && envs.length ? pick(envs).name : null);
        } else if (op === 'activate') {
          if (!adv) continue;
          const df = ix.adversary(adv.defId);
          if (!df) continue;
          c.turn.spotlight = 'gm';
          if (c.turn.freeMoves < 1) c.turn.freeMoves = 1;
          c.turn.activated = [];
          const fs = df.features.filter((f) => (f.actions ?? []).length > 0);
          const useF = fs.length > 0 && rnd() < 0.65;
          const f = useF ? pick(fs) : null;
          activate(
            g,
            adv.id,
            {
              mode: useF ? 'feature' : 'attack',
              ...(f ? { feature: f.name } : {}),
              targets: rnd() < 0.3 ? pcLista().map((x) => x.id) : [pc.id],
            },
            'call',
          );
        } else if (op === 'group') {
          const m = vivos().filter((a) => ix.adversary(a.defId)?.type === 'minion');
          if (!m.length) continue;
          c.turn.freeMoves = 1;
          groupAttack(
            g,
            m.map((a) => a.id),
            pc.id,
            'call',
          );
        } else if (op === 'harm') {
          harm(
            g,
            rnd() < 0.7 || !adv ? pc.id : adv.id,
            pick(['1d8+2', '2d6', '3d10+5']),
            pick(['physical', 'magical', 'both'] as const),
            rnd() < 0.2,
            'Fuego',
            'call',
          );
        } else if (op === 'adjust') {
          adjust(
            g,
            rnd() < 0.7 || !adv ? pc.id : adv.id,
            pick(['pv', 'estres', 'armadura', 'esperanza']),
            Math.floor(rnd() * 7) - 3,
            'Causa',
          );
        } else if (op === 'cond') {
          setCondition(
            g,
            rnd() < 0.5 || !adv ? pc.id : adv.id,
            pick(['vulnerable', 'apresado', 'oculto', 'Envenenado']),
            rnd() < 0.6,
            'hasta descansar',
          );
        } else if (op === 'toggle') {
          const ef = sh.features.flatMap((f) => f.feature.effects).filter((e) => e.toggle);
          if (!ef.length) continue;
          const e = pick(ef);
          toggle(g, pc.id, e.id);
        } else if (op === 'swap') {
          const v = pc.cards.filter((x) => !x.loadout);
          const l = pc.cards.filter((x) => x.loadout);
          if (!v.length) continue;
          swapCard(g, pc.id, pick(v).id, l.length >= 5 ? pick(l).id : null);
        } else if (op === 'equip') {
          const rows = gearOf(pc, ix);
          if (!rows.length) continue;
          moveGear(g, pc.id, pick(rows).key, pick(['on', 'off', 'drop'] as const));
        } else if (op === 'rest') {
          if (rnd() < 0.6) continue;
          startRest(g, pick(['short', 'long']), 'call');
        } else if (op === 'level') {
          if (rnd() < 0.8) continue;
          grantLevel(g);
          for (const p2 of pcLista()) {
            while (p2.levelsPending > 0 && p2.level < 10 && p2.status === 'alive') {
              const up = applyLevel(p2, autoLevel(p2, ix, pick, newId), ix, newId);
              pcs.set(p2.id, up);
              break;
            }
          }
        } else if (op === 'scene') {
          if (rnd() < 0.7) continue;
          newScene(g, {
            title: 'Otra',
            place: 'Allá',
            text: 'Texto',
            kind: pick(['exploration', 'social', 'travel'] as const),
            image: null,
            environment: null,
          });
        } else if (op === 'end') {
          if (rnd() < 0.8) continue;
          endCombat(g, pick(['derrotados', 'huyen', 'se_rinden', 'tregua'] as const));
        } else if (op === 'count') {
          countdown(g, {
            action: pick(['crear', 'avanzar', 'quitar'] as const),
            name: 'Ritual',
            pasos: 3,
            kind: pick(['each', 'progress', 'consequence', 'manual', 'longRest'] as const),
            al_llegar: 'EFECTO_SECRETO',
            secreta: true,
            repite: rnd() < 0.3,
          });
        } else if (op === 'give') {
          give(
            g,
            pc.id,
            pick(['Poción menor de salud', 'Espada ancha', 'Llave oxidada', 'Armadura de cuero']),
            1,
          );
        } else if (op === 'note') {
          note(g, { kind: 'npc', title: 'NOTA_SECRETA', text: 'x', secret: true });
        } else if (op === 'move') {
          if (!adv) continue;
          move(
            g,
            adv.id,
            pick(['melee', 'veryClose', 'close', 'far', 'veryFar'] as const),
            rnd() < 0.5 ? [pc.id] : undefined,
          );
        } else if (op === 'session') {
          if (rnd() < 0.9) continue;
          startSession(g);
        }
      }
      capturar(out0);
      vistas.push(viewOf(c, pcs, ix));
    } catch (error) {
      if (error instanceof RuleError) {
        capturar(out0);
        vistas.push(viewOf(c, pcs, ix));
        continue;
      }
      Object.assign(c, antes.c);
      pcs.clear();
      for (const [id, x] of antes.pcs) pcs.set(id, x as Character);
      g.out.length = out0;
    }
  }

  return { mensajes, vistas };
}

export type { CharacterView };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = Number(process.argv[2] ?? 20);
  const pasos = Number(process.argv[3] ?? 60);
  let totalMensajes = 0;
  let totalVistas = 0;
  for (let r = 0; r < runs; r++) {
    const { mensajes, vistas } = juegaAlAzar(r + 1, pasos);
    totalMensajes += mensajes.length;
    totalVistas += vistas.length;
  }
  console.log(`Partidas: ${runs}, pasos: ${pasos}, mensajes: ${totalMensajes}, vistas: ${totalVistas}`);
}
