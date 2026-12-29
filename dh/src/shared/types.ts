// Contrato común de motor, servidor, DJ y web. Solo tipos y constantes: nada de lógica.
// Cambiarlo obliga a revisar docs/ARQUITECTURA.md.

import type { WornPlace } from '@/lib/srd/worn-places';
import type { Idioma } from '../idiomas/idioma.ts';

export const TRAITS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const;
export type Trait = (typeof TRAITS)[number];

export const RANGES = ['melee', 'veryClose', 'close', 'far', 'veryFar'] as const;
export type Range = (typeof RANGES)[number];

export const DOMAINS = ['arcana', 'blade', 'bone', 'codex', 'dread', 'grace', 'midnight', 'sage', 'splendor', 'valor'] as const;
export type Domain = (typeof DOMAINS)[number];

export type DamageType = 'physical' | 'magical';
export type Tier = 1 | 2 | 3 | 4;
export type Recovery = 'scene' | 'shortRest' | 'longRest' | 'session';

/**
 * Texto que evalúa src/engine/formula.ts.
 * Gramática: suma, resta, producto y división de números, variables `@nombre`, paréntesis,
 * `max(a,b)`, `min(a,b)` y dados `NdM`, `(expr)dM`, `dM`, `(expr)d(@patronDie)`, con `kh1`/`kl1` opcional.
 * Variables: prof tier level cast scale stacks itemTier agility strength finesse instinct presence knowledge
 * hpMax hpMarked stressMax stressMarked armorMax armorMarked hope fear partySize patronDie comboDie.
 */
export type Formula = string;

// ---------------------------------------------------------------- contenido

export type Source = 'core' | 'hopefear';
export type FeatureForm = 'passive' | 'action' | 'reaction';
export type CostKind = 'hope' | 'stress' | 'fear' | 'armor' | 'hp' | 'token' | 'quantity' | 'other';

export interface Cost {
  res: CostKind;
  amount: Formula;
  /** El jugador elige cuánto gasta; lo elegido entra como @scale. */
  scalable?: boolean;
  /** Con `res: 'token'`: id del rasgo que guarda las fichas, si no es el de esta acción (Favor, Foco). */
  from?: string;
}

export interface Uses {
  max: Formula;
  per: Recovery | 'never';
}

export interface ActionRoll {
  type: 'attack' | 'spellcast' | 'trait' | 'dice';
  trait?: Trait | 'highest';
  difficulty?: number;
  bonus?: number;
  adv?: 'advantage' | 'disadvantage';
  /** Solo para `dice`. */
  formula?: Formula;
}

export interface ActionSave {
  trait: Trait;
  difficulty?: number;
  onSave: 'none' | 'half' | 'full';
}

export interface ActionDamage {
  formula: Formula;
  types: DamageType[];
  /** No deja usar ranuras de armadura. */
  direct?: boolean;
  /** Horda con la mitad o más de sus PV marcados, u otra variante que el texto explique. */
  alt?: Formula;
}

/** Marca o restaura un recurso sin pasar por los umbrales de daño. */
export interface ActionResource {
  res: 'hp' | 'stress' | 'armor' | 'hope' | 'fear' | 'token' | 'other';
  /** mark: marca PV, Estrés o armadura, o quita Esperanza. restore: libera, o da Esperanza, Miedo o fichas. */
  mode: 'mark' | 'restore';
  formula: Formula;
  full?: boolean;
}

export type ActionKind = 'attack' | 'damage' | 'healing' | 'effect' | 'countdown' | 'summon' | 'transform' | 'beastform' | 'other';

export interface ActionDef {
  id: string;
  name: string;
  nameEn: string;
  /** Solo si dice algo distinto del texto del rasgo. */
  text?: string;
  kind: ActionKind;
  form: FeatureForm;
  costs: Cost[];
  uses?: Uses;
  range?: Range | 'self';
  target?: 'self' | 'friendly' | 'hostile' | 'any';
  targetCount?: number;
  roll?: ActionRoll;
  save?: ActionSave;
  damage?: ActionDamage;
  resources?: ActionResource[];
  /** Ids de EffectDef del mismo rasgo. */
  effects?: string[];
  countdown?: { name: string; start: Formula; loop?: boolean }[];
  /** Ids de AdversaryDef. */
  summon?: { id: string; count: Formula }[];
}

/**
 * Claves propias del motor. `advantageOn` y `disadvantageOn` llevan texto; el resto, una fórmula.
 * Las que el motor no calcula llegan como `other:<clave original>` y solo se muestran.
 */
export type EffectKey =
  | `trait.${Trait}`
  | 'evasion' | 'difficulty' | 'threshold.major' | 'threshold.severe'
  | 'hp.max' | 'stress.max' | 'armor.max' | 'proficiency' | 'loadout.max'
  | 'roll.bonus' | 'roll.dice' | 'damage.bonus' | 'damage.dice'
  | 'advantageOn' | 'disadvantageOn'
  | 'resist.physical' | 'resist.magical' | 'immune.physical' | 'immune.magical'
  | 'reduce.physical' | 'reduce.magical'
  /** Marcar Estrés baja un paso la gravedad; el valor es cuánto Estrés cuesta. */
  | 'stressReduce.minor' | 'stressReduce.major' | 'stressReduce.severe' | 'stressReduce.any'
  /** Pasos de gravedad que se bajan sin costo. */
  | 'severity.down'
  /** Pasos que baja cada ranura de armadura (1 si no se dice). */
  | 'armor.steps'
  /** Ranuras extra que se pueden marcar por golpe (una si no se dice). */
  | 'armor.perHit'
  /** La armadura no sirve contra ese tipo de daño. */
  | 'armor.noPhysical' | 'armor.noMagical' | 'armor.disabled'
  | 'rest.shortMoves' | 'rest.longMoves' | 'rest.shortLongMoves'
  | 'hopeDie' | 'fearDie'
  | 'immuneTo.vulnerable' | 'immuneTo.restrained' | 'immuneTo.hidden'
  | 'target.major' | 'target.severe' | 'hpDealt.multiply' | 'hpTaken.multiply'
  | 'burden.ignore' | 'anyDamageType' | 'rally'
  /** Tiradas en Equipo por sesión (1 si no se dice) y lo que paga de Esperanza quien la inicia con este personaje (3). */
  | 'tag.uses' | 'tag.allyCost'
  | `other:${string}`;

export interface EffectChange {
  key: EffectKey;
  op: 'add' | 'subtract' | 'override' | 'multiply' | 'upgrade' | 'downgrade';
  value: Formula;
}

/** Armadura que da un efecto: suma ranuras o, con umbrales, hace de armadura base (Bare Bones). */
export interface EffectArmor {
  max: Formula;
  major?: Formula;
  severe?: Formula;
}

/** Ataque básico que reemplaza al de la ficha mientras dure (forma bestial, garras). */
export interface EffectAttack {
  name: string;
  trait: Trait | 'highest' | null;
  range: Range;
  damage: Formula;
  types: DamageType[];
}

export type EffectWhen =
  | { type: 'roll'; kinds: ('attack' | 'spellcast' | 'action' | 'reaction')[]; traits: Trait[] }
  | { type: 'weapon'; which: 'primary' | 'same' | 'any' }
  | { type: 'damage'; damage: DamageType }
  | { type: 'compare'; left: Formula; op: '>=' | '>' | '<=' | '<' | '=='; right: Formula }
  | { type: 'duality'; result: 'hope' | 'fear' }
  | { type: 'other'; text: string };

export interface EffectDef {
  id: string;
  name: string;
  nameEn: string;
  text?: string;
  /** Activo solo por tener el rasgo, la carta en la mano o el arma puesta. */
  always: boolean;
  /** Se prende y apaga a mano: el texto pone una condición que el motor no puede comprobar. */
  toggle: boolean;
  duration?: 'temporary' | 'scene' | 'shortRest' | 'longRest' | 'session' | 'act';
  statuses: ConditionId[];
  changes: EffectChange[];
  armor?: EffectArmor;
  attack?: EffectAttack;
  when: EffectWhen[];
  stacks?: { start: number; max?: Formula };
  /** Lo que cuesta encenderlo, si es `toggle`. */
  costs?: Cost[];
}

/** Contador de un rasgo o carta: fichas, dados guardados, usos. */
export interface ResourceDef {
  kind: 'tokens' | 'dice';
  max: Formula | null;
  per: Recovery | 'never';
  /** Con qué arranca y vuelve al recargarse. */
  refill: 'full' | 'empty';
  /** Con cuántas empieza el personaje; sin esto, lo que diga `refill`. */
  start?: Formula;
  die?: Formula;
}

export interface Feature {
  id: string;
  name: string;
  nameEn: string;
  /** Marcado ligero: párrafos, **negritas**, *cursivas* y listas con "- ". */
  text: string;
  form: FeatureForm;
  actions: ActionDef[];
  effects: EffectDef[];
  resource?: ResourceDef;
  /** Solo entornos: preguntas para el DJ. */
  questions?: string;
}

interface Named {
  id: string;
  name: string;
  nameEn: string;
  text: string;
  source: Source;
}

export interface ClassDef extends Named {
  domains: [Domain, Domain];
  hp: number;
  evasion: number;
  hope: Feature;
  features: Feature[];
  subclasses: string[];
  /** Objetos con que arranca: ids de ItemDef. De choiceA y choiceB se elige uno. */
  take: string[];
  choiceA: string[];
  choiceB: string[];
  guide: { traits: Record<Trait, number>; primary: string | null; secondary: string | null; armor: string | null };
  questions: string[];
  connections: string[];
}

export interface SubclassDef extends Named {
  classId: string;
  cast: Trait | null;
  foundation: Feature[];
  specialization: Feature[];
  mastery: Feature[];
}

export interface AncestryDef extends Named {
  first: Feature;
  second: Feature;
}

export interface CommunityDef extends Named {
  feature: Feature;
}

export interface CardDef extends Named {
  domain: Domain;
  level: number;
  recall: number;
  type: 'ability' | 'spell' | 'grimoire';
  /** Un solo Feature con las acciones, efectos y fichas de la carta; su texto es el de la carta. */
  feature: Feature;
}

export interface WeaponDef extends Named {
  tier: Tier;
  secondary: boolean;
  hands: 1 | 2;
  trait: Trait;
  range: Range;
  /** Por ejemplo "(@prof)d10 + 3". */
  damage: Formula;
  types: DamageType[];
  features: Feature[];
  /** Dibujo familia/clave de Open Game Master; lo pone el servidor desde content/arte.json. */
  art?: string | null;
}

export interface ArmorDef extends Named {
  tier: Tier;
  score: number;
  major: number;
  severe: number;
  features: Feature[];
  /** Dibujo familia/clave de Open Game Master; lo pone el servidor desde content/arte.json. */
  art?: string | null;
}

export interface ItemDef extends Named {
  kind: 'loot' | 'consumable' | 'gear';
  actions: ActionDef[];
  effects: EffectDef[];
  /** Dibujo familia/clave de Open Game Master; lo pone el servidor desde content/arte.json. */
  art?: string | null;
  /** Lugar del cuerpo donde se lleva; lo pone el servidor desde content/arte.json. */
  place?: WornPlace | null;
}

export interface BeastformDef extends Named {
  tier: Tier;
  examples: string;
  trait: Trait;
  advantageOn: string[];
  /** Cambios de rasgo y Evasión, y el ataque, en `effects`. */
  effects: EffectDef[];
  features: Feature[];
  special: 'normal' | 'evolved' | 'hybrid';
}

export interface TransformationDef extends Named {
  questions: string[];
  features: Feature[];
}

export type AdversaryType = 'bruiser' | 'horde' | 'leader' | 'minion' | 'ranged' | 'skulk' | 'social' | 'solo' | 'standard' | 'support' | 'colossus';

export interface AdversaryDef extends Named {
  tier: Tier;
  type: AdversaryType;
  difficulty: number;
  /** null: esbirro, cae con cualquier daño. */
  major: number | null;
  severe: number | null;
  hp: number;
  stress: number;
  attack: { name: string; bonus: number; range: Range; damage: ActionDamage };
  experiences: { name: string; value: number }[];
  /** Resistencias que tiene siempre; las de sus rasgos van en los efectos. */
  resist: Record<DamageType, 'none' | 'resist' | 'immune'>;
  motives: string;
  features: Feature[];
  /** N de "Minion (N)" y "Horde (N/PV)". */
  minion?: number;
  /** Nombre de archivo en /assets/placeholders/monster (o npc) del juego de 5e, sin extensión. */
  art: string | null;
}

export type EnvironmentType = 'exploration' | 'social' | 'traversal' | 'event';

export interface EnvironmentDef extends Named {
  tier: Tier;
  type: EnvironmentType;
  difficulty: number | null;
  impulses: string;
  /** Ids de AdversaryDef. */
  adversaries: string[];
  features: Feature[];
  /** La pone el servidor desde `content/arte.json`. */
  art?: string | null;
}

export interface ContentPack {
  version: string;
  classes: ClassDef[];
  subclasses: SubclassDef[];
  ancestries: AncestryDef[];
  communities: CommunityDef[];
  cards: CardDef[];
  weapons: WeaponDef[];
  armors: ArmorDef[];
  items: ItemDef[];
  beastforms: BeastformDef[];
  transformations: TransformationDef[];
  adversaries: AdversaryDef[];
  environments: EnvironmentDef[];
}

// ---------------------------------------------------------------- personaje

export type ConditionId = 'vulnerable' | 'restrained' | 'hidden' | 'unconscious' | (string & {});

export interface ActiveCondition {
  id: ConditionId;
  name: string;
  /** Texto corto: cómo se quita. */
  until: string;
  from: string;
  /** Se quita sola al acabar la escena. */
  scene: boolean;
}

export interface ActiveEffect {
  id: string;
  name: string;
  text: string;
  from: string;
  duration: 'temporary' | 'scene' | 'shortRest' | 'longRest' | 'session' | 'act';
  changes: EffectChange[];
  armor?: EffectArmor;
  attack?: EffectAttack;
  when: EffectWhen[];
  stacks: number;
  /** Variables fijadas al crearlo (@prof, @cast… de quien lo puso). */
  vars: Record<string, number>;
}

export interface Experience {
  id: string;
  name: string;
  value: number;
}

export interface InventoryItem {
  id: string;
  /** null: objeto de la historia, sin reglas. */
  defId: string | null;
  name: string;
  qty: number;
  note: string;
  /** Puesto en su lugar del cuerpo; sin el campo, en la mochila. */
  worn?: boolean;
}

export interface Companion {
  name: string;
  kind: string;
  evasion: number;
  stressMax: number;
  stress: number;
  die: 6 | 8 | 10 | 12;
  range: Range;
  attack: string;
  types: DamageType[];
  experiences: Experience[];
  /** Mejoras tomadas al subir de nivel. */
  upgrades: CompanionUpgrade[];
}

export type AdvanceKind =
  | 'traits' | 'hp' | 'stress' | 'experiences' | 'card' | 'evasion' | 'subclass' | 'proficiency' | 'multiclass';

export interface Advance {
  kind: AdvanceKind;
  /** De qué rango es la casilla que marca (se puede gastar en uno anterior). */
  tier: 2 | 3 | 4;
  traits?: [Trait, Trait];
  experiences?: [string, string];
  /** Avance `card`; también `subclass` o `multiclass` cuando la subclase regala una carta (Escuela del Saber). */
  cardId?: string;
  classId?: string;
  subclassId?: string;
  domain?: Domain;
}

export interface LevelRecord {
  level: number;
  advances: Advance[];
  /** Carta del nivel. */
  cardId: string;
  /** Carta cambiada por otra del mismo nivel o menor. */
  swap: { out: string; in: string } | null;
  /** En niveles 2, 5 y 8. */
  newExperience: Experience | null;
  /** Mejora del compañero animal, si tiene. */
  companionUpgrade: CompanionUpgrade | null;
  /** Mejoras de más al tomar los rasgos que las dan (1 en especialización, 2 en maestría). */
  companionExtra?: CompanionUpgrade[];
  /** Experiencia nueva del compañero en niveles 2, 5 y 8. */
  companionExperience?: string;
}

export type CompanionUpgrade = 'intelligent' | 'light' | 'comfort' | 'armored' | 'viciousDie' | 'viciousRange' | 'resilient' | 'bonded' | 'aware';

/** Lo que se elige al crear un personaje. */
export interface CharacterDraft {
  name: string;
  pronouns: string;
  look: string;
  portrait: string | null;
  classId: string;
  subclassId: string;
  ancestryId: string;
  ancestryMixId: string | null;
  /** Vacío: el nombre de la ascendencia. */
  ancestryName: string;
  communityId: string;
  traits: Record<Trait, number>;
  primaryId: string;
  secondaryId: string | null;
  armorId: string | null;
  /** Poción menor de salud o de aguante. */
  potionId: string;
  classItemId: string;
  experiences: [string, string];
  cardIds: [string, string];
  /** Tercera carta: solo con la subclase cuya base la regala. */
  extraCardId?: string | null;
  background: { q: string; a: string }[];
  connections: { q: string; a: string; withId: string | null }[];
  /** Solo con la subclase que lo da. */
  companion: { name: string; kind: string; attack: string; types: DamageType[]; experiences: [string, string] } | null;
}

export interface LevelSlot {
  tier: 2 | 3 | 4;
  kind: AdvanceKind;
  total: number;
  used: number;
  /** Cuántos de los dos avances del nivel gasta. */
  cost: 1 | 2;
  /** Vacío si se puede elegir; si no, por qué no. */
  blocked: string;
  /** En `card`: nivel máximo de la carta con esta casilla. */
  maxCardLevel?: number;
  /** En `subclass`: lo que regala el siguiente escalón. */
  grants?: { card: boolean; companion: number };
}

export interface LevelOptions {
  level: number;
  tier: Tier;
  slots: LevelSlot[];
  /** Rasgos sin marcar. */
  traits: Trait[];
  /** Cartas de su nivel o menor (la mitad en el dominio de multiclase), sin las que ya tiene. */
  cards: string[];
  /** Niveles 2, 5 y 8. */
  achievement: boolean;
  companion: CompanionUpgrade[];
}

export interface Character {
  id: string;
  userId: string;
  campaignId: string | null;
  name: string;
  pronouns: string;
  look: string;
  /** Ruta dentro del sitio (/assets/…). */
  portrait: string | null;
  level: number;
  classId: string;
  subclassId: string;
  subclassLevel: 1 | 2 | 3;
  multiclass: { classId: string; subclassId: string; domain: Domain; subclassLevel: 1 | 2 | 3 } | null;
  ancestryId: string;
  /** Ascendencia mixta: el primer rasgo sale de ancestryId y el segundo de esta. */
  ancestryMixId: string | null;
  ancestryName: string;
  communityId: string;
  transformationId: string | null;
  /** Valores de la hoja: reparto inicial más avances. Sin efectos. */
  traits: Record<Trait, number>;
  /** Rasgos ya mejorados en este rango. */
  traitMarks: Trait[];
  experiences: Experience[];
  cards: { id: string; loadout: boolean }[];
  /** Lo ganado al subir de nivel. */
  bonus: { hp: number; stress: number; evasion: number; proficiency: number };
  levels: LevelRecord[];
  /** Niveles que el DJ ya concedió y faltan por elegir. */
  levelsPending: number;
  equip: { primary: string | null; secondary: string | null; armor: string | null; stowed: string[] };
  items: InventoryItem[];
  gold: { handfuls: number; bags: number; chests: number };
  marks: { hp: number; stress: number; armor: number };
  hope: number;
  /** Casillas de Esperanza perdidas para siempre. */
  scars: number;
  conditions: ActiveCondition[];
  effects: ActiveEffect[];
  /** Usos gastados, por id de acción. */
  used: Record<string, number>;
  /** Fichas o dados guardados, por id de rasgo o carta. */
  tokens: Record<string, number>;
  /** Efectos `toggle` encendidos, por id de efecto. */
  toggles: string[];
  beastformId: string | null;
  companion: Companion | null;
  story: { background: { q: string; a: string }[]; connections: { q: string; a: string; withId: string | null }[]; notes: string };
  status: 'alive' | 'down' | 'dead' | 'retired';
  createdAt: string;
  updatedAt: string;
}

export interface Part {
  label: string;
  value: number;
}

export interface AttackOption {
  /** Id del arma; 'unarmed' o 'form' si no es un arma. */
  id: string;
  slot: 'primary' | 'secondary' | 'unarmed' | 'form' | 'companion';
  name: string;
  trait: Trait;
  range: Range;
  /** Suma de rasgo y bonos fijos. */
  bonus: number;
  parts: Part[];
  damage: Formula;
  /** La fórmula con las variables ya puestas: "2d10 + 3". */
  damageText: string;
  types: DamageType[];
  features: Feature[];
}

export type FeatureOrigin = 'class' | 'hope' | 'subclass' | 'ancestry' | 'community' | 'card' | 'weapon' | 'armor' | 'transformation' | 'beastform' | 'item';

export interface SheetFeature {
  origin: FeatureOrigin;
  /** Id de la carta, arma, clase… de donde sale. */
  sourceId: string;
  sourceName: string;
  feature: Feature;
  /** Usos que quedan por acción; ausente si no tiene límite. */
  usesLeft: Record<string, number>;
  tokens: { now: number; max: number | null } | null;
}

/** Hoja calculada: todo lo que depende de nivel, equipo, cartas y efectos. */
export interface Sheet {
  tier: Tier;
  prof: number;
  evasion: number;
  hpMax: number;
  stressMax: number;
  hopeMax: number;
  armorMax: number;
  major: number;
  severe: number;
  traits: Record<Trait, number>;
  cast: { trait: Trait; value: number } | null;
  domains: Domain[];
  attacks: AttackOption[];
  features: SheetFeature[];
  loadoutMax: number;
  resist: Record<DamageType, 'none' | 'resist' | 'immune'>;
  /** Se resta al daño antes de comparar con los umbrales. */
  reduce: Record<DamageType, number>;
  stressReduce: { minor: number | null; major: number | null; severe: number | null; any: number | null };
  severityDown: number;
  armorSteps: number;
  armorPerHit: number;
  armorBlocked: DamageType[];
  immuneTo: ConditionId[];
  hopeDie: number;
  fearDie: number;
  advantageOn: string[];
  disadvantageOn: string[];
  /** `longInShort`: cuántas acciones del descanso corto pueden ser de descanso largo. */
  restMoves: { short: number; long: number; longInShort: number };
  /** Tirada en Equipo: cuántas puede iniciar por sesión y cuánto paga quien la inicie con este personaje. */
  tag?: { max: number; allyCost: number };
  /** De dónde sale cada número, para mostrarlo al tocarlo. */
  breakdown: Record<'evasion' | 'hpMax' | 'stressMax' | 'armorMax' | 'major' | 'severe' | 'prof' | Trait, Part[]>;
  warnings: string[];
}

// ---------------------------------------------------------------- partida

export interface AdversaryInstance {
  id: string;
  defId: string;
  /** Como lo nombra la historia ("Guardia de Hollowmere 2"). */
  name: string;
  hp: number;
  hpMax: number;
  stress: number;
  stressMax: number;
  difficulty: number;
  /** Distancia al personaje más cercano. */
  range: Range;
  /** Con tablero: distancia a cada personaje, por id. La llena `src/engine/board.ts`. */
  ranges?: Record<string, Range>;
  /** Personajes con quienes está cuerpo a cuerpo. */
  engaged: string[];
  conditions: ActiveCondition[];
  effects: ActiveEffect[];
  used: Record<string, number>;
  tokens: Record<string, number>;
  defeated: boolean;
  /** Los jugadores ya conocen su Dificultad. */
  known: boolean;
  /** 'dead' murió; 'fled' huyó; 'yielded' se rindió. */
  fate: 'dead' | 'fled' | 'yielded' | null;
  portrait: string | null;
}

export interface Countdown {
  id: string;
  name: string;
  now: number;
  start: number;
  /** each: baja con cada tirada de acción. progress y consequence: según el resultado. manual: la mueve el DJ. */
  kind: 'each' | 'progress' | 'consequence' | 'manual' | 'longRest';
  loop: boolean;
  /** Qué pasa al llegar a cero. Solo lo ve el DJ si es secreta. */
  effect: string;
  secret: boolean;
}

export type SceneKind = 'exploration' | 'social' | 'combat' | 'travel' | 'rest';

export interface Square {
  x: number;
  y: number;
}

export type BoardTheme = 'cave' | 'forest' | 'swamp' | 'riverside' | 'interior' | 'field';

/** Ficha del tablero: su id es el del personaje o el del adversario. */
export interface BoardToken extends Square {
  id: string;
  kind: 'pc' | 'enemy';
}

/**
 * Tablero de un combate, hecho con el generador de Open Game Master. Hasta 1 casilla es
 * cuerpo a cuerpo; hasta 3, muy cerca; hasta 6, cerca; hasta 12, lejos; más, muy lejos.
 * Las fichas mandan: `src/engine/board.ts` recalcula con ellas `range`, `ranges` y `engaged`.
 */
export interface Board {
  id: string;
  theme: BoardTheme;
  ambient: 'bright' | 'dim' | 'dark';
  width: number;
  height: number;
  /** Una letra por casilla, renglón por renglón (motor/src/lib/battlemap/types.ts). */
  terrain: string;
  lights: { x: number; y: number; radius: number }[];
  tokens: BoardToken[];
  /** Dónde quedó cada personaje tras su última tirada de acción: desde ahí se miden sus 6 casillas. */
  from: Record<string, Square>;
}

export interface Scene {
  id: string;
  title: string;
  place: string;
  text: string;
  kind: SceneKind;
  image: string | null;
  environmentId: string | null;
  adversaries: AdversaryInstance[];
  /** Solo en combate. Las partidas viejas no lo traen: se juega sin tablero. */
  board?: Board | null;
  startedAt: string;
}

export interface ActionRef {
  /** Id del rasgo, carta, arma u objeto que trae la acción. */
  sourceId: string;
  actionId: string;
}

export type RollKind = 'action' | 'reaction' | 'attack' | 'spellcast';

export interface PendingRoll {
  type: 'roll';
  id: string;
  characterId: string;
  kind: RollKind;
  trait: Trait;
  /** null: la pone cada blanco. */
  difficulty: number | null;
  why: string;
  adv: string[];
  dis: string[];
  mods: Part[];
  weaponId: string | null;
  action: ActionRef | null;
  scale: number;
  targets: string[];
  /** Experiencias que el DJ cree que vienen al caso. */
  suggested: string[];
  /** Compañeros que ya gastaron Esperanza para ayudar. */
  helpers: string[];
  /** Solo para el DJ: `viewOf` lo quita, igual que la Dificultad y el contenido de `threat`. */
  stakes: { success: string; failure: string } | null;
  /** Lo que pasa si falla una reacción. */
  threat: Threat | null;
  /** Llamada del DJ que espera esta tirada; null si la pidió el jugador. */
  callId: string | null;
  /** Tirada de Grupo: los demás reaccionan primero y cada uno suma o resta 1 a la de quien la encabeza. */
  group?: { id: string; leaderId: string };
}

/** Lo que cae sobre quien falla una reacción. Las cantidades ya vienen tiradas. */
export interface Threat {
  from: string;
  damage: { amount: number; types: DamageType[]; direct: boolean; roll: DamageRoll } | null;
  onSave: 'none' | 'half' | 'full';
  conditions: ActiveCondition[];
  marks: { res: 'hp' | 'stress' | 'armor' | 'hope'; amount: number }[];
  /** Efectos que se quedan en quien falla. */
  effects?: ActiveEffect[];
}

export interface DefenseOption {
  /** 'armor' o 'stress', u 'other:<id de efecto>'. */
  id: string;
  label: string;
  cost: { res: 'armor' | 'stress' | 'hope'; amount: number };
  steps: number;
  /** Cuántas veces se puede usar en este golpe. */
  max: number;
}

export interface PendingDamage {
  type: 'damage';
  id: string;
  characterId: string;
  from: string;
  amount: number;
  types: DamageType[];
  direct: boolean;
  /** PV que marcaría sin defenderse. */
  hp: number;
  options: DefenseOption[];
  callId: string | null;
}

export type RestMove =
  | { move: 'wounds' | 'stress' | 'armor'; targetId: string }
  | { move: 'prepare' }
  | { move: 'project'; note: string }
  /** Un rasgo, receta u objeto que se usa como movimiento de descanso: `note` dice cuál. */
  | { move: 'other'; note: string };

export interface PendingRest {
  type: 'rest';
  id: string;
  rest: 'short' | 'long';
  choices: Record<string, RestMove[] | null>;
  callId: string | null;
}

export type DeathMove = 'blaze' | 'avoid' | 'risk';

export interface PendingDeath {
  type: 'death';
  id: string;
  characterId: string;
  callId: string | null;
}

export type Pending = PendingRoll | PendingDamage | PendingRest | PendingDeath;

export interface TurnState {
  spotlight: 'players' | 'gm';
  status: 'idle' | 'thinking' | 'writing' | 'waiting' | 'error';
  pending: Pending | null;
  /** Esperas que siguen a la actual (varios golpeados, varias reacciones). */
  queue: Pending[];
  /** Focos que el DJ puede dar sin gastar Miedo en este turno. */
  freeMoves: number;
  /** Adversarios que ya tuvieron el foco en este turno del DJ. */
  activated: string[];
  suggestions: string[];
  error: string | null;
}

export type JournalKind = 'npc' | 'place' | 'quest' | 'fact';

/** Paso de una misión. */
export interface QuestGoal {
  id: string;
  text: string;
  done: boolean;
}

/** Cómo trata un PNJ a un personaje, de peor a mejor: los grados del panel de Vínculos de Open Game Master. */
export const BOND_TIERS = ['hostile', 'disliked', 'wary', 'neutral', 'cordial', 'friendly', 'close', 'devoted'] as const;
export type BondTier = (typeof BOND_TIERS)[number];

export interface NpcBond {
  characterId: string;
  tier: BondTier;
  /** Por qué lo trata así, en una frase que los jugadores pueden leer. */
  why: string;
  /** Cambios anteriores, del más viejo al más nuevo; el último es el actual. */
  history: { tier: BondTier; why: string; chapter: number; at: string }[];
}

export interface JournalEntry {
  id: string;
  kind: JournalKind;
  title: string;
  /** Lo que los personajes ya saben: lo leen los jugadores. */
  text: string;
  /** Lo que solo sabe el DJ sobre lo mismo. Nunca sale en la vista. */
  hidden?: string;
  /** Misiones: open, done, failed. PNJ: su actitud. */
  state: string;
  /** Quiénes lo saben en la historia, en texto. Vacío: todo el grupo. */
  knownBy: string;
  secret: boolean;
  portrait: string | null;
  /** PNJ: quién es, en pocas palabras («herrera de Hollowmere»). */
  role?: string;
  /** PNJ: trato con cada personaje. */
  bonds?: NpcBond[];
  /** PNJ: nota del lugar donde se le vio por última vez. */
  placeId?: string | null;
  /** Misiones: sus pasos. */
  goals?: QuestGoal[];
  /** Capítulos en los que apareció o cambió. */
  seen?: number[];
  createdAt?: string;
  updatedAt: string;
}

/** Un lugar del diario puesto en el mapa de la región. */
export interface RegionPlace {
  /** Id de la nota de tipo 'place'. */
  id: string;
  /** Casilla del mapa de la región (96 × 72). */
  at: Square;
  /** Lugar que lo contiene: una posada dentro de una ciudad no lleva punto propio. */
  insideOf: string | null;
  /** Lugares con camino directo. */
  links: string[];
  visited: boolean;
}

/** Mapa de la región. El terreno sale de `seed` y `params` con el motor de Open Game Master; no se guarda. */
export interface Region {
  seed: number;
  /** Cada uno entre 0 y 1. */
  params: { seaLevel: number; mountains: number; forests: number; aridity: number; coastline: number; cold: number };
  places: RegionPlace[];
  /** Dónde está el grupo. */
  hereId: string | null;
}

/** Capítulo ya cerrado, contado a los jugadores. */
export interface ChapterRecord {
  number: number;
  title: string;
  summary: string;
  /** Lo que se recordará, una frase por momento. */
  moments: string[];
  closedAt: string;
}

export interface Member {
  userId: string;
  name: string;
  avatar: string | null;
  characterId: string | null;
  /** A quién soltó a media historia: quien ocupe su lugar entra a ese nivel, y si vuelve el mismo, vuelve como estaba. */
  previous?: { characterId: string; level: number } | null;
  lastSeenAt: string;
}

export type CampaignStatus = 'lobby' | 'preparing' | 'playing' | 'finished';

export interface Campaign {
  id: string;
  ownerId: string;
  title: string;
  /** Para unirse. */
  code: string;
  frame: string;
  premise: string;
  avoid: string;
  /** Idioma de la historia: en el que narra el DJ y con el que se guardan los nombres. Falta en las de antes: español. */
  language?: Idioma;
  cover: string;
  status: CampaignStatus;
  members: Member[];
  fear: number;
  session: { number: number; lastActivityAt: string };
  /** Jugadas de la mesa desde que empezó el capítulo. */
  chapter: { number: number; title: string; plays?: number };
  /** Capítulos cerrados, en orden. */
  chapters?: ChapterRecord[];
  scene: Scene;
  turn: TurnState;
  countdowns: Countdown[];
  journal: JournalEntry[];
  /** Solo en una partida terminada: el grupo como quedó, porque sus personajes ya andan libres. En CampaignView sale como `characters`. */
  party?: Character[];
  /** Nunca sale en CampaignView: puede traer lugares secretos. La sirve `routes/motor.ts`. */
  region?: Region | null;
  /** Descansos cortos seguidos desde el último largo (tope 3). */
  shortRests: number;
  /** Solo servidor: nunca sale en CampaignView. */
  secret: { plan: string; summary: string; summaryUpTo: number };
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type AdversaryHealth = 'fresh' | 'hurt' | 'bloodied' | 'nearly' | 'down';

/** Lo que ve un jugador de un adversario: sin números que solo sabe el DJ. */
export interface AdversaryView {
  id: string;
  name: string;
  type: AdversaryType;
  text: string;
  health: AdversaryHealth;
  range: Range;
  ranges?: Record<string, Range>;
  engaged: string[];
  conditions: ActiveCondition[];
  defeated: boolean;
  fate: AdversaryInstance['fate'];
  portrait: string | null;
  /** Se sabe desde la primera tirada contra él. */
  difficulty: number | null;
}

export interface CampaignView extends Omit<Campaign, 'secret' | 'scene' | 'journal' | 'countdowns' | 'region' | 'party'> {
  scene: Omit<Scene, 'adversaries' | 'environmentId'> & { adversaries: AdversaryView[] };
  /** Sin entradas secretas. */
  journal: JournalEntry[];
  /** Sin secretas y sin `effect`. */
  countdowns: Countdown[];
  characters: CharacterView[];
}

export interface CharacterView {
  character: Character;
  sheet: Sheet;
}

export interface CampaignCard {
  id: string;
  title: string;
  cover: string;
  frame: string;
  status: CampaignStatus;
  chapter: { number: number; title: string };
  members: {
    name: string;
    avatar: string | null;
    isMe: boolean;
    characterName: string | null;
    portrait: string | null;
    level: number | null;
  }[];
  sessionNumber: number;
  lastActivityAt: string;
  scene: Pick<Scene, 'title' | 'place' | 'image'>;
  turn: Pick<TurnState, 'status' | 'spotlight'>;
  pending: { type: Pending['type']; characterName: string | null } | null;
  recap: Pick<Message, 'text' | 'at'> | null;
  updatedAt: string;
  isOwner: boolean;
}

// ---------------------------------------------------------------- mensajes

export interface RolledDie {
  sides: number;
  value: number;
  dropped?: boolean;
}

export interface DamageRoll {
  text: string;
  dice: RolledDie[];
  flat: number;
  /** Suma extra del crítico: el máximo de los dados. */
  critBonus: number;
  total: number;
  types: DamageType[];
}

export type DualityOutcome = 'crit' | 'successHope' | 'successFear' | 'failHope' | 'failFear' | 'success' | 'fail';

export interface RollData {
  type: 'duality';
  characterId: string;
  kind: RollKind;
  trait: Trait;
  why: string;
  hope: number;
  fear: number;
  hopeDie: number;
  fearDie: number;
  extra: { kind: 'advantage' | 'disadvantage'; value: number } | null;
  parts: Part[];
  total: number;
  difficulty: number | null;
  outcome: DualityOutcome;
  targets: { id: string; name: string; hit: boolean }[];
  damage: DamageRoll | null;
  /** Tirada en Equipo: los dados del compañero; `used` dice cuál de las dos valió. */
  tag?: { characterId: string; name: string; hope: number; fear: number; total: number; used: 'own' | 'partner' };
  /** "+1 Esperanza", "Bandido marca 2 PV"… */
  lines: string[];
}

export interface GmRollData {
  type: 'gm';
  attackerId: string;
  attacker: string;
  action: string;
  dice: number[];
  d20: number;
  bonus: number;
  total: number;
  targets: { id: string; name: string; evasion: number; hit: boolean }[];
  crit: boolean;
  damage: DamageRoll | null;
  lines: string[];
}

export interface EventData {
  type: 'event';
  icon: 'hp' | 'stress' | 'hope' | 'fear' | 'armor' | 'condition' | 'item' | 'gold' | 'countdown' | 'rest' | 'level' | 'death' | 'combat' | 'journal' | 'effect';
  lines: string[];
}

export interface SceneData {
  type: 'scene';
  title: string;
  place: string;
  image: string | null;
}

export type MessageKind = 'player' | 'gm' | 'aside' | 'roll' | 'event' | 'scene' | 'chapter';

export interface Message {
  id: string;
  seq: number;
  kind: MessageKind;
  /** Quien habla: usuario y personaje en 'player' y 'aside'. */
  userId: string | null;
  characterId: string | null;
  text: string;
  data: RollData | GmRollData | EventData | SceneData | null;
  at: string;
}

// ---------------------------------------------------------------- sesión y avisos en vivo

export interface User {
  id: string;
  name: string;
  avatar: string | null;
  isAdmin: boolean;
  deletionDueAt?: string | null;
  canCreate?: boolean;
  /** Entró con una contraseña temporal: antes de seguir debe poner la suya. */
  mustChangePassword?: boolean;
}

export interface Me {
  user: User | null;
  voice: boolean;
}

/** Avisos por SSE en /api/campaigns/:id/events. */
export type LiveEvent =
  | { type: 'hello'; view: CampaignView; messages: Message[]; hasMore: boolean }
  /**
   * Solo lo que cambió desde el último aviso: `set` trae las claves de primer
   * nivel de la vista que cambiaron; `characters`, solo las hojas que cambiaron.
   * Si entró o salió alguien de la mesa, la lista completa va en `set.characters`.
   */
  | { type: 'patch'; set: Partial<CampaignView>; characters?: CharacterView[] }
  | { type: 'message'; message: Message }
  /** Texto del DJ según se escribe; `reset`: descarta lo que llevaba ese `id` (se reintentó). */
  | { type: 'delta'; id: string; text: string; reset?: boolean }
  | { type: 'deltaEnd'; id: string }
  | { type: 'reset'; view: CampaignView; messages: Message[]; hasMore: boolean }
  /** Algo cambió en las notas o en el chat entre jugadores: vuelve a pedirlo. Nunca lleva contenido. */
  | { type: 'side' }
  | { type: 'ping' };
