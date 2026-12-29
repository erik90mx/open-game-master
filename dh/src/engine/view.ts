import type {
  AdversaryHealth,
  AdversaryView,
  Campaign,
  CampaignCard,
  CampaignView,
  Character,
  CharacterView,
  Countdown,
  JournalEntry,
  Pending,
} from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { adversaryDifficulty } from './game.ts';
import { sheetOf } from './sheet.ts';

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => cloneValue(entry)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = cloneValue(entry);
    }
    return out as T;
  }
  return value;
}

function adversaryHealth(adversary: { hp: number; hpMax: number; defeated: boolean }): AdversaryHealth {
  if (adversary.defeated || adversary.hp <= 0) return 'down';
  if (adversary.hpMax <= 0) return 'down';
  const remaining = adversary.hp / adversary.hpMax;
  if (remaining <= 0.25) return 'nearly';
  if (remaining <= 0.5) return 'bloodied';
  if (remaining <= 0.75) return 'hurt';
  return 'fresh';
}

export function viewOf(c: Campaign, pcs: Map<string, Character>, ix: ContentIndex): CampaignView {
  const adversaries: AdversaryView[] = c.scene.adversaries.map((adversary) => {
    const def = ix.adversary(adversary.defId);
    return {
      id: adversary.id,
      name: adversary.name,
      type: def?.type ?? 'standard',
      text: def?.text ?? '',
      health: adversaryHealth(adversary),
      range: adversary.range,
      ...(adversary.ranges ? { ranges: { ...adversary.ranges } } : {}),
      engaged: [...adversary.engaged],
      conditions: cloneValue(adversary.conditions),
      defeated: adversary.defeated,
      fate: adversary.fate,
      portrait: adversary.portrait ?? def?.art ?? null,
      difficulty: adversary.known ? adversaryDifficulty({ c, pcs, ix }, adversary) : null,
    };
  });

  const { environmentId: _environmentId, adversaries: _adversaries, ...sceneRest } = c.scene;
  const scene: CampaignView['scene'] = {
    ...cloneValue(sceneRest),
    adversaries,
  };

  const secretIds = new Set(c.journal.filter((entry) => entry.secret).map((entry) => entry.id));
  const journal: JournalEntry[] = c.journal
    .filter((entry) => !entry.secret)
    .map((entry) => {
      const { hidden: _hidden, ...rest } = entry;
      const safe = cloneValue({ ...rest, secret: false });
      if (safe.placeId && secretIds.has(safe.placeId)) safe.placeId = null;
      return safe;
    });

  const countdowns: Countdown[] = c.countdowns
    .filter((entry) => !entry.secret)
    .map((entry) => {
      const { effect: _effect, ...rest } = entry;
      return cloneValue(rest) as Countdown;
    });

  const characters: CharacterView[] = [...pcs.values()].map((pc) => {
    const sheet = sheetOf(pc, ix);
    const character = cloneValue(pc);
    character.marks = {
      hp: Math.max(0, Math.min(character.marks.hp, sheet.hpMax)),
      stress: Math.max(0, Math.min(character.marks.stress, sheet.stressMax)),
      armor: Math.max(0, Math.min(character.marks.armor, sheet.armorMax)),
    };
    return { character, sheet };
  });

  const { secret: _secret, scene: _scene, journal: _journal, countdowns: _countdowns, region: _region, party: _party, turn, ...rest } = c;
  const sanitizePending = (pending: Pending): Pending => {
    if (pending.type !== 'roll') return cloneValue(pending);
    const { difficulty: _difficulty, stakes: _stakes, threat, ...rollRest } = pending;
    const safeThreat = threat
      ? {
          from: threat.from,
          onSave: threat.onSave,
          damage: null,
          conditions: [],
          marks: [],
          effects: [],
        }
      : null;
    return { ...cloneValue(rollRest), threat: safeThreat } as Pending;
  };
  const safeTurn = {
    ...cloneValue({ ...turn, pending: null, queue: [] }),
    pending: turn.pending ? sanitizePending(turn.pending) : null,
    queue: turn.queue.map((pending) => sanitizePending(pending)),
  };
  const view = {
    ...cloneValue(rest),
    language: c.language ?? 'es',
    scene,
    journal,
    countdowns,
    characters,
    turn: safeTurn,
  } as unknown as CampaignView;
  return view;
}

export function cardOf(
  c: Campaign,
  pcs: Map<string, Character>,
  userId: string,
  portraits: Record<string, string[]> = {},
  recap: CampaignCard['recap'] = null,
): CampaignCard {
  const pending = c.turn.pending;
  return {
    id: c.id,
    title: c.title,
    cover: c.cover,
    frame: c.frame,
    status: c.status,
    chapter: { number: c.chapter.number, title: c.chapter.title },
    sessionNumber: c.session.number,
    lastActivityAt: c.session.lastActivityAt,
    scene: { title: c.scene.title, place: c.scene.place, image: c.scene.image },
    turn: { status: c.turn.status, spotlight: c.turn.spotlight },
    pending: pending && {
      type: pending.type,
      characterName: pending.type === 'rest' ? null : pcs.get(pending.characterId)?.name ?? null,
    },
    recap: recap && { text: recap.text, at: recap.at },
    members: c.members.map((member) => {
      const character = member.characterId ? pcs.get(member.characterId) : undefined;
      return {
        name: member.name,
        avatar: member.avatar,
        isMe: member.userId === userId,
        characterName: character?.name ?? null,
        portrait: character ? character.portrait || portraits[character.classId]?.[0] || null : null,
        level: character?.level ?? null,
      };
    }),
    updatedAt: c.updatedAt,
    isOwner: c.ownerId === userId,
  };
}

export { adversaryDifficulty } from './game.ts';
