import type {
  BondTier,
  Campaign,
  ChapterRecord,
  JournalEntry,
  Message,
  RegionPlace,
} from '../shared/types.ts';
import { BOND_TIERS } from '../shared/types.ts';
import { NOMBRE_TRATO } from '../shared/trato.ts';
import {
  DEFAULT_OVERWORLD_PARAMS,
  OVERWORLD_HEIGHT,
  OVERWORLD_WIDTH,
  fnv1a,
  generateOverworldTerrain,
  normalizeOverworldParams,
} from '@/lib/overworld/logic';
import type { CodexEntry, CodexSeen } from '@/lib/codex/codex-logic';
import { orderEntries } from '@/lib/codex/codex-logic';
import type { Chapter } from '@/lib/db/chapters';
import type { Quest, QuestObjective, QuestStatus } from '@/lib/dm/quest-logic';
import type { FactCategory, FactKnownBy } from '@/lib/dm/fact-logic';
import { listPublicCampaignNotes, type Note } from '@/lib/db/notes';
import { conPeticion } from '../puertos/peticion.ts';
import { chapterForDate } from '../engine/chapters.ts';
import type { Database } from './db.ts';
import { laminaDeLugar, laminaDePersona } from './laminas.ts';
import { traductorDe, type Traductor } from '../idiomas/servidor.ts';

export type NombresPersonajes = ReadonlyMap<string, string>;

type CodexLink = { kind: 'person' | 'place'; id: string; name: string };
type CodexDetail = CodexEntry & {
  unit: 'chapter';
  facts: Array<{ id: string; text: string; secret?: boolean }>;
  lore: Array<{
    id: string;
    title: string;
    body: string;
    imagePath: string;
    style: string;
    attachmentPath: string;
    main: boolean;
  }>;
  bonds: Array<{
    characterName: string;
    tier: BondTier;
    romance: string;
    status: string;
  }>;
  places: CodexLink[];
  partOf?: CodexLink;
  people: CodexLink[];
};

type TimelineKind = 'chapter' | 'act' | 'fact' | 'session' | 'arc' | 'event' | 'now';
type TimelineRow = {
  id: string;
  kind: TimelineKind;
  title: string;
  detail: string;
  when: string;
  order: number;
  secret?: boolean;
};

type WorldFact = {
  id: string;
  campaignId: string;
  category: FactCategory;
  subject: string;
  fact: string;
  knownBy: FactKnownBy;
  witnessedBy: string[];
  pinned: boolean;
  status: 'active' | 'superseded' | 'retired';
  source: 'chapter' | 'compaction' | 'manual' | 'simulation';
  sourceSeq: number | null;
  realmId?: string;
  news?: { heardAt: string };
  createdAt: string;
  updatedAt: string;
};

function visibleEntries(campaign: Campaign, kind?: JournalEntry['kind']): JournalEntry[] {
  return campaign.journal.filter((entry) => !entry.secret && (kind === undefined || entry.kind === kind));
}

function placeEntryMap(campaign: Campaign): Map<string, JournalEntry> {
  return new Map(visibleEntries(campaign, 'place').map((entry) => [entry.id, entry]));
}

function placeNameVisible(campaign: Campaign, id: string | null | undefined): string | null {
  if (!id) return null;
  const entry = campaign.journal.find((item) => item.kind === 'place' && item.id === id);
  if (!entry || entry.secret) return null;
  return entry.title;
}

function regionPlaceOf(campaign: Campaign, id: string): RegionPlace | undefined {
  return campaign.region?.places.find((place) => place.id === id);
}

function tierOf(raw: string): BondTier {
  return (BOND_TIERS as readonly string[]).includes(raw) ? (raw as BondTier) : 'neutral';
}

function seenFrom(entry: JournalEntry, placeId: string | null = null): CodexSeen | null {
  const raw = (entry.seen ?? []).filter((value) => Number.isFinite(value));
  const numbers = [...new Set(raw)].sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const first = numbers[0]!;
  const last = numbers[numbers.length - 1]!;
  return {
    count: numbers.length,
    numbers,
    first: { number: first, placeId, seq: first },
    last: { number: last, placeId, seq: last },
  };
}

// ---------------------------------------------------------------- mapa y lugares

export function overworld(campaign: Campaign) {
  const region = campaign.region;
  if (!region) {
    const seed = fnv1a(`region:${campaign.id}`);
    const params = { ...DEFAULT_OVERWORLD_PARAMS };
    return {
      map: {
        seed,
        width: OVERWORLD_WIDTH,
        height: OVERWORLD_HEIGHT,
        terrain: generateOverworldTerrain(
          seed,
          OVERWORLD_WIDTH,
          OVERWORLD_HEIGHT,
          params,
        ),
        pins: [],
        partyXy: null,
        params,
        paths: [],
        labels: [],
        backdropPath: '',
      },
      locations: [],
    };
  }

  const params = normalizeOverworldParams(region.params);
  const terrain = generateOverworldTerrain(
    region.seed,
    OVERWORLD_WIDTH,
    OVERWORLD_HEIGHT,
    params,
  );
  const visiblePlaces = placeEntryMap(campaign);
  const regionPlaces = (region.places ?? []).filter((place) => visiblePlaces.has(place.id));
  const locations = regionPlaces.map((place) => {
    const entry = visiblePlaces.get(place.id)!;
    const parentEntry = place.insideOf ? visiblePlaces.get(place.insideOf) : undefined;
    const parentOnMap = Boolean(
      parentEntry && regionPlaces.some((candidate) => candidate.id === place.insideOf),
    );
    const connections = (place.links ?? [])
      .map((id) => visiblePlaces.get(id)?.title)
      .filter((name): name is string => Boolean(name));
    return {
      id: place.id,
      name: entry.title,
      visited: Boolean(place.visited),
      isCurrent: region.hereId === place.id,
      connections,
      parentName: parentEntry?.title ?? null,
      anchor: parentOnMap ? null : { x: place.at.x, y: place.at.y },
    };
  });
  const here = region.hereId ? regionPlaces.find((place) => place.id === region.hereId) : undefined;
  const partyXy = here ? { x: here.at.x, y: here.at.y } : null;

  return {
    map: {
      seed: region.seed,
      width: OVERWORLD_WIDTH,
      height: OVERWORLD_HEIGHT,
      terrain,
      pins: [],
      partyXy,
      params,
      paths: [],
      labels: [],
      backdropPath: '',
    },
    locations,
  };
}

export function places(campaign: Campaign) {
  return {
    places: visibleEntries(campaign, 'place').map((entry) => ({
      locationId: entry.id,
      name: entry.title,
      state: '',
      history: [],
    })),
    factions: [],
    characters: [],
    canChange: false,
  };
}

// ---------------------------------------------------------------- capítulos

export function chapters(campaign: Campaign, t: Traductor = traductorDe('es')) {
  const closed: Chapter[] = [...(campaign.chapters ?? [])]
    .sort((a, b) => a.number - b.number)
    .map((record: ChapterRecord) => {
      const index = record.number;
      const stamp = record.closedAt || campaign.updatedAt;
      return {
        id: `chapter-${index}`,
        campaignId: campaign.id,
        index,
        title: record.title.trim() || t`Capítulo ${index}`,
        summary: record.summary ?? '',
        highlights: [...(record.moments ?? [])],
        seqStart: 0,
        seqEnd: index,
        status: 'closed' as const,
        clockLabel: '',
        act: null,
        saga: null,
        createdAt: stamp,
        updatedAt: stamp,
      };
    });
  const openNumber = campaign.chapter?.number ?? ((closed.at(-1)?.index ?? 0) + 1);
  const openTitle = campaign.chapter?.title?.trim() ?? '';
  const open: Chapter = {
    id: `chapter-${openNumber}`,
    campaignId: campaign.id,
    index: openNumber,
    title: openTitle,
    summary: '',
    highlights: [],
    seqStart: 0,
    seqEnd: null,
    status: 'open',
    clockLabel: '',
    act: null,
    saga: null,
    createdAt: campaign.createdAt || campaign.updatedAt,
    updatedAt: campaign.updatedAt,
  };
  return { chapters: [...closed, open], acts: [], rewindableChapters: [] };
}

// ---------------------------------------------------------------- códice

function characterNameFor(
  campaign: Campaign,
  characterId: string,
  names?: NombresPersonajes,
): string {
  const named = names?.get(characterId);
  if (named) return named;
  const member = campaign.members.find((entry) => entry.characterId === characterId);
  return member?.name || characterId;
}

function personCodexEntry(
  campaign: Campaign,
  entry: JournalEntry,
  characterIds: readonly string[] = [],
): CodexEntry {
  const placeName = placeNameVisible(campaign, entry.placeId);
  const mine = (entry.bonds ?? []).find((bond) => characterIds.includes(bond.characterId));
  return {
    kind: 'person',
    id: entry.id,
    name: entry.title,
    picture: laminaDePersona(entry),
    subtitle: entry.role ?? '',
    seen: seenFrom(entry, placeName ? entry.placeId ?? null : null),
    lastPlace: placeName ?? '',
    pinned: false,
    ...(mine ? { bond: tierOf(mine.tier) } : {}),
  };
}

function placeCodexEntry(campaign: Campaign, entry: JournalEntry): CodexEntry {
  const parentId = regionPlaceOf(campaign, entry.id)?.insideOf ?? null;
  return {
    kind: 'place',
    id: entry.id,
    name: entry.title,
    picture: laminaDeLugar(entry),
    subtitle: placeNameVisible(campaign, parentId) ?? '',
    seen: seenFrom(entry),
    lastPlace: '',
    pinned: false,
  };
}

function paragraphsOf(text: string): string[] {
  const value = text ?? '';
  let paragraphs = value
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (paragraphs.length === 1 && paragraphs[0]!.includes('\n')) {
    paragraphs = paragraphs[0]!
      .split(/\r?\n+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return paragraphs;
}

export function codex(
  campaign: Campaign,
  characterIds: readonly string[] = [],
) {
  const people = visibleEntries(campaign, 'npc').map((entry) =>
    personCodexEntry(campaign, entry, characterIds),
  );
  const placesList = visibleEntries(campaign, 'place').map((entry) =>
    placeCodexEntry(campaign, entry),
  );
  return {
    unit: 'chapter' as const,
    curates: false,
    entries: orderEntries([...people, ...placesList]),
  };
}

export function codexEntry(
  campaign: Campaign,
  kind: string,
  id: string,
  characterIds: readonly string[] = [],
  names?: NombresPersonajes,
): CodexDetail | null {
  if (kind !== 'person' && kind !== 'place') return null;
  const journalKind = kind === 'person' ? 'npc' : 'place';
  const entry = campaign.journal.find(
    (item) => item.kind === journalKind && item.id === id && !item.secret,
  );
  if (!entry) return null;

  const visiblePeople = visibleEntries(campaign, 'npc');
  const visiblePlaces = visibleEntries(campaign, 'place');
  const visiblePlaceById = new Map(visiblePlaces.map((place) => [place.id, place]));
  const base =
    kind === 'person'
      ? personCodexEntry(campaign, entry, characterIds)
      : placeCodexEntry(campaign, entry);

  let placesLinks: CodexLink[] = [];
  let peopleLinks: CodexLink[] = [];
  let partOf: CodexLink | undefined;

  if (kind === 'person') {
    if (entry.placeId) {
      const place = visiblePlaceById.get(entry.placeId);
      if (place) {
        placesLinks = [{ kind: 'place', id: place.id, name: place.title }];
      }
    }
  } else {
    const ownRegionPlace = regionPlaceOf(campaign, entry.id);
    const parentRef = ownRegionPlace?.insideOf ?? null;
    if (parentRef) {
      const parent = visiblePlaceById.get(parentRef);
      if (parent) {
        partOf = { kind: 'place', id: parent.id, name: parent.title };
      }
    }
    placesLinks = visiblePlaces
      .filter(
        (place) =>
          place.id !== entry.id && regionPlaceOf(campaign, place.id)?.insideOf === entry.id,
      )
      .map((place) => ({ kind: 'place' as const, id: place.id, name: place.title }));
    peopleLinks = visiblePeople
      .filter((person) => person.placeId === entry.id)
      .map((person) => ({ kind: 'person' as const, id: person.id, name: person.title }));
  }

  const facts = paragraphsOf(entry.text).map((text, index) => ({
    id: `${entry.id}:fact:${index + 1}`,
    text,
  }));
  const bonds =
    kind === 'person'
      ? (entry.bonds ?? []).map((bond) => ({
          characterName: characterNameFor(campaign, bond.characterId, names),
          tier: tierOf(bond.tier),
          romance: 'none' as const,
          status: 'active',
        }))
      : [];

  return {
    ...base,
    unit: 'chapter',
    facts,
    lore: [],
    bonds,
    places: placesLinks,
    people: peopleLinks,
    ...(partOf ? { partOf } : {}),
  };
}

// ---------------------------------------------------------------- misiones y relojes

function questStatus(raw: string): QuestStatus {
  const key = (raw ?? '').trim().toLowerCase();
  if (['done', 'completed', 'complete', 'hecha', 'completada', 'cerrada'].includes(key)) {
    return 'done';
  }
  if (['failed', 'fail', 'fallida', 'fracasada'].includes(key)) return 'failed';
  if (['hidden', 'oculta'].includes(key)) return 'hidden';
  return 'active';
}

function questEntry(entry: JournalEntry, campaign: Campaign): Quest {
  const status = questStatus(entry.state);
  const goals = (entry.goals ?? []).map((goal, index) => ({
    id: goal.id || `${entry.id}:goal:${index + 1}`,
    text: goal.text,
    done: Boolean(goal.done),
  }));
  const objectives: QuestObjective[] =
    goals.length > 0
      ? goals
      : [{ id: `${entry.id}:text`, text: entry.text, done: status === 'done' }];
  return {
    id: entry.id,
    campaignId: campaign.id,
    title: entry.title,
    status,
    objectives,
    source: 'dm',
    sourceRef: '',
    visibility: 'party',
    createdAt: entry.createdAt ?? entry.updatedAt,
    updatedAt: entry.updatedAt,
  };
}

export function quests(campaign: Campaign) {
  return {
    quests: visibleEntries(campaign, 'quest').map((entry) => questEntry(entry, campaign)),
  };
}

export function clocks(_campaign: Campaign) {
  return {
    clocks: [],
    attach: {
      faction: [],
      quest: [],
      place: [],
    },
  };
}

// ---------------------------------------------------------------- cronología, hechos y vínculos

// Lo que añade la cronología a una misión que ya terminó.
function desenlace(status: QuestStatus, t: Traductor): string | undefined {
  if (status === 'done') return t('Cumplida');
  if (status === 'failed') return t('Fracasó');
  return undefined;
}

function chapterForEntry(campaign: Campaign, entry: JournalEntry): number {
  const seen = (entry.seen ?? []).filter((value) => Number.isFinite(value));
  if (seen.length > 0) return Math.min(...seen);
  return chapterForDate(campaign, entry.createdAt ?? entry.updatedAt);
}

function sentenceJoin(parts: Array<string | null | undefined>): string {
  return parts
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1) + (/[.!?…]$/.test(part) ? '' : '.'))
    .join(' ');
}

function timeOf(value: string | undefined): number {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function timeline(
  campaign: Campaign,
  messages: Message[] = [],
  t: Traductor = traductorDe('es'),
) {
  type Draft = {
    chapter: number;
    chapterRow: boolean;
    time: number;
    serial: number;
    kind: TimelineKind;
    id: string;
    title: string;
    detail: string;
  };
  const drafts: Draft[] = [];
  let serial = 0;
  const closed = [...(campaign.chapters ?? [])].sort((a, b) => a.number - b.number);
  for (const chapter of closed) {
    drafts.push({
      chapter: chapter.number,
      chapterRow: true,
      time: timeOf(chapter.closedAt),
      serial: serial++,
      kind: 'chapter',
      id: `chapter-${chapter.number}`,
      title: chapter.title.trim() || t`Capítulo ${chapter.number}`,
      detail: chapter.summary ?? '',
    });
  }
  const openNumber = campaign.chapter?.number ?? ((closed.at(-1)?.number ?? 0) + 1);
  const openTitle = campaign.chapter?.title?.trim() || t`Capítulo ${openNumber}`;
  drafts.push({
    chapter: openNumber,
    chapterRow: true,
    time: timeOf(campaign.updatedAt),
    serial: serial++,
    kind: 'chapter',
    id: `chapter-open-${openNumber}`,
    title: openTitle,
    detail: t('En curso.'),
  });

  let boundaryChapter: number | null = null;
  const sortedMessages = [...messages].sort((a, b) => a.seq - b.seq);
  for (const message of sortedMessages) {
    if (message.kind === 'chapter') {
      const match = /cap[ií]tulo\s+(\d+)/i.exec(message.text ?? '');
      if (match) boundaryChapter = Number.parseInt(match[1]!, 10);
      else boundaryChapter = (boundaryChapter ?? 1) + 1;
      continue;
    }
    if (message.kind !== 'scene') continue;
    const data = message.data && message.data.type === 'scene' ? message.data : null;
    const dataTitle = data?.title?.trim() ?? '';
    const rawText = message.text?.trim() ?? '';
    const rawTitle = dataTitle || rawText;
    const place = data?.place?.trim() ?? '';
    const composite = place
      ? [`${rawTitle} — ${place}`, `${rawTitle} - ${place}`, `${rawTitle}: ${place}`]
      : [rawTitle];
    const rawTextPart =
      rawText && rawText !== rawTitle && rawText !== place && !composite.includes(rawText)
        ? rawText.replace(/\s+—\s+/g, '. ')
        : '';
    const title = dataTitle || (rawText ? t.linea(rawText) : t('Escena'));
    const detail = sentenceJoin([place, rawTextPart ? t.linea(rawTextPart) : '']);
    const chapter = boundaryChapter ?? chapterForDate(campaign, message.at);
    drafts.push({
      chapter,
      chapterRow: false,
      time: timeOf(message.at),
      serial: serial++,
      kind: 'event',
      id: `scene-${message.id}`,
      title,
      detail,
    });
  }

  const journalKinds: Array<{
    kind: JournalEntry['kind'];
    prefix: string;
    rowKind: TimelineKind;
  }> = [
    { kind: 'quest', prefix: 'quest', rowKind: 'fact' },
    { kind: 'npc', prefix: 'person', rowKind: 'fact' },
    { kind: 'place', prefix: 'place', rowKind: 'fact' },
  ];
  for (const spec of journalKinds) {
    for (const entry of visibleEntries(campaign, spec.kind)) {
      const detail =
        spec.kind === 'quest'
          ? sentenceJoin([entry.text, desenlace(questStatus(entry.state), t)])
          : sentenceJoin([entry.role, entry.text]);
      const createdAt = entry.createdAt ?? entry.updatedAt;
      drafts.push({
        chapter: chapterForEntry(campaign, entry),
        chapterRow: false,
        time: timeOf(createdAt),
        serial: serial++,
        kind: spec.rowKind,
        id: `${spec.prefix}-${entry.id}`,
        title: entry.title,
        detail,
      });
    }
  }

  drafts.sort(
    (a, b) =>
      a.chapter - b.chapter ||
      Number(b.chapterRow) - Number(a.chapterRow) ||
      a.time - b.time ||
      a.serial - b.serial,
  );
  const rows: TimelineRow[] = drafts.map((draft, index) => ({
    id: draft.id,
    kind: draft.kind,
    title: draft.title,
    detail: draft.detail,
    when: t`Capítulo ${draft.chapter}`,
    order: index + 1,
  }));
  return { rows };
}

export function facts(campaign: Campaign, t: Traductor = traductorDe('es')): WorldFact[] {
  return visibleEntries(campaign, 'fact').map((entry) => {
    const known = entry.knownBy?.trim();
    const text = known ? t`${entry.text} Lo saben: ${known}.` : entry.text;
    const createdAt = entry.createdAt ?? entry.updatedAt;
    return {
      id: entry.id,
      campaignId: campaign.id,
      category: 'world',
      subject: entry.title,
      fact: text,
      knownBy: 'party',
      witnessedBy: [],
      pinned: false,
      status: 'active',
      source: 'manual',
      sourceSeq: null,
      createdAt,
      updatedAt: entry.updatedAt,
    };
  });
}

export function relationships(
  campaign: Campaign,
  names?: NombresPersonajes,
  t: Traductor = traductorDe('es'),
) {
  const list: Array<Record<string, unknown>> = [];
  for (const entry of visibleEntries(campaign, 'npc')) {
    for (const bond of entry.bonds ?? []) {
      const tier = tierOf(bond.tier);
      const history = (bond.history ?? []).map((item) => item.why).filter(Boolean);
      if (bond.why && history[history.length - 1] !== bond.why) {
        history.push(bond.why);
      }
      list.push({
        id: `${entry.id}:${bond.characterId}`,
        characterId: bond.characterId,
        characterName: characterNameFor(campaign, bond.characterId, names),
        subjectName: entry.title,
        subjectKind: 'npc',
        tier,
        tierLabel: t(NOMBRE_TRATO[tier]),
        romance: 'none',
        status: 'active',
        apartChapters: 0,
        history,
      });
    }
  }
  return {
    enabled: true,
    romanceEnabled: false,
    advances: false,
    pacts: false,
    relationships: list,
  };
}

export function pact() {
  return { pacts: [], all: [] };
}

export function news() {
  return { items: [], canShare: false };
}

// ---------------------------------------------------------------- notas públicas para el DJ

export function publicNotes(db: Database, campaignId: string): Note[] {
  return conPeticion(
    { user: null, campaignId, db, live: null },
    () => listPublicCampaignNotes(campaignId),
  );
}
