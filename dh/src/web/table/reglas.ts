// Reglas puras de la mesa: qué se puede hacer en la mano, a quién se alcanza,
// cuántos PV quedan tras defenderse y las frases de cada resultado.
import type {
  ActionDef,
  ActionKind,
  AdversaryView,
  AttackOption,
  CampaignView,
  CardDef,
  Character,
  CharacterView,
  Cost,
  CostKind,
  DamageType,
  DefenseOption,
  DualityOutcome,
  EffectDef,
  Feature,
  Formula,
  GmRollData,
  InventoryItem,
  PendingDamage,
  PendingRoll,
  Range,
  RestMove,
  RollData,
  Sheet,
  Trait,
} from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { etiquetaDe } from '../../idiomas/idioma.ts';
import { enLista } from '../../idiomas/texto.ts';
import { applyDefense } from '../../engine/damage.ts';
import { describeFormula, evalNumber } from '../../engine/formula.ts';
import type { Vars } from '../../engine/formula.ts';
import { ORDEN_RANGO, dentroDeAlcance, distanceTo, reachOf } from '../../engine/reach.ts';
import { varsOf } from '../../engine/sheet.ts';
import {
  NOMBRE_DANO,
  NOMBRE_RASGO,
  NOMBRE_RESULTADO,
  NOMBRE_TIPO_CARTA,
} from '../labels.ts';
import {
  alcance as alcanceTablero,
  motivoSinAlcance,
  necesitaAcercarse,
} from './tablero.ts';

export type TonoResultado = 'esperanza' | 'miedo' | 'neutro';

export const ESTADO_SALUD: Record<AdversaryView['health'], { palabra: string; clase: string }> = {
  fresh: { palabra: 'Intacto', clase: 'fresco' },
  hurt: { palabra: 'Herido', clase: 'herido' },
  bloodied: { palabra: 'Malherido', clase: 'malherido' },
  nearly: { palabra: 'Casi cae', clase: 'casi' },
  down: { palabra: 'Derrotado', clase: 'cae' },
};

export function palabraSalud(health: AdversaryView['health']): string {
  return ESTADO_SALUD[health]?.palabra ?? 'Intacto';
}

export function claseSalud(health: AdversaryView['health']): string {
  return ESTADO_SALUD[health]?.clase ?? 'fresco';
}

export function nombreTiposDano(types: readonly DamageType[]): string {
  const unicos = [...new Set(types)];
  if (unicos.length === 0) return NOMBRE_DANO.physical;
  return enLista(unicos.map((tipo) => NOMBRE_DANO[tipo] ?? tipo), IDIOMA);
}

export function textoDano(total: number, types: readonly DamageType[]): string {
  return `${total} ${nombreTiposDano(types)}`;
}

export function signo(valor: number): string {
  return valor >= 0 ? `+${valor}` : `${valor}`;
}

export function etiquetaResultado(outcome: DualityOutcome | null | undefined): string {
  if (!outcome) return 'sin resultado';
  return NOMBRE_RESULTADO[outcome] ?? 'sin resultado';
}

export function fraseResultado(outcome: DualityOutcome | null | undefined): string {
  return etiquetaResultado(outcome);
}

export function tonoResultado(outcome: DualityOutcome | null | undefined): TonoResultado {
  if (!outcome) return 'neutro';
  if (outcome === 'crit' || outcome === 'successHope' || outcome === 'failHope') return 'esperanza';
  if (outcome === 'successFear' || outcome === 'failFear') return 'miedo';
  return 'neutro';
}

export function fraseTiradaDual(data: RollData, nombre: string): string {
  return `${nombre} tira ${NOMBRE_RASGO[data.trait]}: ${data.total}, ${fraseResultado(data.outcome)}`;
}

export function fraseTiradaGm(data: GmRollData): string {
  const aciertos = data.targets.filter((target) => target.hit).map((target) => target.name);
  const fallos = data.targets.filter((target) => !target.hit).map((target) => target.name);
  let resto = '';
  if (aciertos.length > 0 && fallos.length > 0) {
    resto = `, acierta a ${aciertos.join(', ')} y falla a ${fallos.join(', ')}`;
  } else if (aciertos.length > 0) {
    resto = `, acierta a ${aciertos.join(', ')}`;
  } else if (fallos.length > 0) {
    resto = `, falla a ${fallos.join(', ')}`;
  }
  return `${data.attacker} ataca con ${data.action}: ${data.total}${data.crit ? ', crítico' : ''}${resto}`;
}

export interface ModificadorTirada {
  etiqueta: string;
  base: number;
  extras: { label: string; value: number }[];
  total: number;
}

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function modificadorTirada(
  pending: Pick<PendingRoll, 'trait' | 'mods'>,
  sheet: Pick<Sheet, 'traits'> | null | undefined,
): ModificadorTirada {
  const etiqueta = NOMBRE_RASGO[pending.trait];
  const nombreNormalizado = normalizarTexto(etiqueta);
  const traitPart = pending.mods.find((part) => normalizarTexto(part.label) === nombreNormalizado);
  const extras = pending.mods.filter((part) => part !== traitPart);
  const base = traitPart ? traitPart.value : (sheet?.traits?.[pending.trait] ?? 0);
  const total = base + extras.reduce((suma, part) => suma + part.value, 0);
  return { etiqueta, base, extras, total };
}

export function ordenarExperiencias(
  experiencias: readonly { id: string; name: string; value: number }[],
  sugeridas: readonly string[],
): { id: string; name: string; value: number }[] {
  const prioridad = new Map<string, number>();
  sugeridas.forEach((nombre, indice) => {
    prioridad.set(normalizarTexto(nombre), indice);
  });
  const peso = (experiencia: { id: string; name: string }): number =>
    Math.min(
      prioridad.get(normalizarTexto(experiencia.name)) ?? Number.POSITIVE_INFINITY,
      prioridad.get(normalizarTexto(experiencia.id)) ?? Number.POSITIVE_INFINITY,
    );
  return [...experiencias].sort((a, b) => {
    const ia = peso(a);
    const ib = peso(b);
    if (ia !== ib) return ia - ib;
    return a.name.localeCompare(b.name, etiquetaDe(IDIOMA));
  });
}

export function textoCoste(res: CostKind, amount: number, nombreObjeto?: string): string {
  const n = Math.max(0, Math.trunc(amount));
  switch (res) {
    case 'hope':
      return `${n} de Esperanza`;
    case 'stress':
      return `${n} de Estrés`;
    case 'armor':
      return `${n} de armadura`;
    case 'hp':
      return `${n} PV`;
    case 'fear':
      return `${n} de Miedo`;
    case 'token':
      return `${n} ficha${n === 1 ? '' : 's'}`;
    case 'quantity':
      return nombreObjeto ? `${n} ${nombreObjeto}` : `${n} unidad${n === 1 ? '' : 'es'}`;
    case 'other':
      return `${n} recurso${n === 1 ? '' : 's'}`;
    default:
      return `${n}`;
  }
}

export function textoRecurso(res: 'armor' | 'stress' | 'hope' | string, amount: number): string {
  return textoCoste(res as CostKind, amount);
}

// ---------------------------------------------------------------- alcance y blancos

export { ORDEN_RANGO, dentroDeAlcance };
export { distanceTo as rangoDeAdversario };

function esApresado(character: Character): boolean {
  return esCondicionApresado((character.conditions ?? []).map((condition) => condition.id));
}

function alcanceDeAccion(accion: ActionDef, character: Character): Range | 'self' | undefined {
  return reachOf(accion.range, { rolls: Boolean(accion.roll), restrained: esApresado(character) });
}

function cercaDelAlcance(alcance: Range | 'self' | undefined, base: Range | 'self' | undefined): boolean {
  if (!alcance || !base || alcance === 'self' || base === 'self') return false;
  return ORDEN_RANGO[alcance] > ORDEN_RANGO[base];
}

function esCondicionApresado(ids: readonly (string | undefined)[]): boolean {
  return ids.some((id) => {
    const clave = normalizarTexto(id ?? '');
    return clave === 'restrained' || clave === 'apresado' || clave === 'apresada';
  });
}

function apresadoEnVista(view: CampaignView, actorId: string): boolean {
  const entrada = view.characters.find((item) => item.character.id === actorId);
  return esCondicionApresado(
    (entrada?.character.conditions ?? []).map((condicion) => condicion.id),
  );
}

function blancosEnTablero(
  view: CampaignView | null,
  alcanceBase: Range | 'self' | undefined,
  actorId: string,
  adversarios: readonly AdversaryView[],
): string[] | null {
  if (!view?.scene.board) return null;
  const ids = alcanceTablero(view, actorId, alcanceBase, apresadoEnVista(view, actorId));
  const validos = new Set(adversarios.filter((adv) => !adv.defeated).map((adv) => adv.id));
  return ids.filter((id) => validos.has(id));
}

export function blancosDeAtaque(
  alcance: Range,
  actorId: string,
  adversarios: readonly AdversaryView[],
  view: CampaignView | null = null,
): string[] {
  const enTablero = blancosEnTablero(view, alcance, actorId, adversarios);
  if (enTablero) return enTablero;
  return adversarios
    .filter((adv) => !adv.defeated && dentroDeAlcance(alcance, distanceTo(adv, actorId)))
    .map((adv) => adv.id);
}

export function blancosDeAdversarios(
  alcance: Range | 'self' | undefined,
  actorId: string,
  adversarios: readonly AdversaryView[],
  view: CampaignView | null = null,
): string[] {
  const enTablero = blancosEnTablero(view, alcance, actorId, adversarios);
  if (enTablero) return enTablero;
  return adversarios
    .filter((adv) => !adv.defeated && dentroDeAlcance(alcance, distanceTo(adv, actorId)))
    .map((adv) => adv.id);
}

// ---------------------------------------------------------------- mano

export interface CosteEvaluado {
  res: CostKind;
  amount: number;
  texto: string;
}

export interface AccionMano {
  clave: string;
  nombre: string;
  kind: ActionKind;
  sourceId: string;
  actionId: string;
  weaponId?: string;
  esAtaque: boolean;
  range?: Range | 'self';
  teAcercas: boolean;
  target?: ActionDef['target'];
  maxBlancos: number;
  textoBoton: string;
  costes: CosteEvaluado[];
  costesTexto: string;
  escalable: boolean;
  maxEscala: number;
  usosTexto?: string;
  damageTexto?: string;
  texto: string;
  requiereBlancos: boolean;
  blancos: string[];
  puede: boolean;
  motivo?: string;
}

export interface EfectoMano {
  clave: string;
  id: string;
  nombre: string;
  texto: string;
  encendido: boolean;
  costes: CosteEvaluado[];
  costesTexto: string;
  puede: boolean;
  motivo?: string;
}

export interface EntradaMano {
  clave: string;
  tipo: 'ataque' | 'carta' | 'rasgo' | 'objeto' | 'efecto';
  nombre: string;
  sub: string;
  dominio?: CardDef['domain'];
  texto: string;
  item?: InventoryItem;
  carta?: CardDef;
  rango?: Range | 'self';
  acciones: AccionMano[];
  efectos: EfectoMano[];
  puede: boolean;
  motivo?: string;
}

export interface DatosMano {
  personaje: CharacterView;
  personajes: readonly CharacterView[];
  adversarios: readonly AdversaryView[];
  miedo: number;
  ix: ContentIndex;
  /** La vista de la mesa cuando hay tablero en juego. */
  view?: CampaignView | null;
}

// idiomas: textos
const ETIQUETA_USOS: Record<string, string> = {
  scene: 'escena',
  shortRest: 'descanso corto',
  longRest: 'descanso largo',
  session: 'sesión',
  never: 'nunca',
};

const ETIQUETA_SLOT: Record<AttackOption['slot'], string> = {
  primary: 'Arma principal',
  secondary: 'Arma secundaria',
  unarmed: 'Sin arma',
  form: 'Forma bestial',
  companion: 'Compañero',
};

function varsDe(character: Character, sheet: Sheet, scale = 1): Vars {
  try {
    return { ...varsOf(character, sheet), scale, stacks: 1 };
  } catch {
    return {
      prof: sheet?.prof ?? 1,
      tier: sheet?.tier ?? 1,
      level: character.level ?? 1,
      cast: sheet?.cast?.value ?? 0,
      scale,
      stacks: 1,
      ...(sheet?.traits ?? {}),
    } as Vars;
  }
}

function evaluarNumero(formula: Formula | string | undefined, vars: Vars): number {
  if (formula === undefined || formula === null || formula === '') return 0;
  try {
    return Math.max(0, Math.trunc(evalNumber(String(formula), vars)));
  } catch {
    const texto = String(formula).trim();
    if (/^[+-]?\d+(?:\.\d+)?$/.test(texto)) return Math.max(0, Math.trunc(Number(texto)));
    return 0;
  }
}

function costesDe(
  costs: readonly Cost[] | undefined,
  vars: Vars,
  nombreObjeto?: string,
): CosteEvaluado[] {
  return (costs ?? []).map((cost) => {
    const amount = evaluarNumero(cost.amount, vars);
    return { res: cost.res, amount, texto: textoCoste(cost.res, amount, nombreObjeto) };
  });
}

function capacidadDe(
  res: CostKind,
  character: Character,
  sheet: Sheet,
  miedo: number,
  item: InventoryItem | undefined,
): number | null {
  switch (res) {
    case 'hope':
      return character.hope ?? 0;
    case 'stress':
      return Math.max(0, (sheet?.stressMax ?? 0) - (character.marks?.stress ?? 0));
    case 'armor':
      return Math.max(0, (sheet?.armorMax ?? 0) - (character.marks?.armor ?? 0));
    case 'hp':
      return Math.max(0, (sheet?.hpMax ?? 0) - (character.marks?.hp ?? 0));
    case 'fear':
      return miedo;
    case 'quantity':
      return item ? item.qty : null;
    case 'token':
      return null;
    case 'other':
      return null;
    default:
      return null;
  }
}

function motivoCoste(
  cost: CosteEvaluado,
  rawCost: Cost | undefined,
  character: Character,
  sheet: Sheet,
  miedo: number,
  item: InventoryItem | undefined,
  featureId: string | undefined,
): string | null {
  if (cost.amount <= 0) return null;
  const res = cost.res;
  if (res === 'token') {
    const key = rawCost?.from ?? featureId ?? '';
    const tiene = key ? (character.tokens?.[key] ?? 0) : 0;
    if (tiene < cost.amount) return `No hay suficientes fichas (necesitas ${cost.amount}).`;
    return null;
  }
  if (res === 'other') return null;
  const capacidad = capacidadDe(res, character, sheet, miedo, item);
  if (capacidad === null) return null;
  if (capacidad >= cost.amount) return null;
  switch (res) {
    case 'hope':
      return `No tienes suficiente Esperanza (necesitas ${cost.amount}).`;
    case 'stress':
      return `No tienes suficiente Estrés libre (necesitas ${cost.amount}).`;
    case 'armor':
      return `No tienes suficientes ranuras de armadura (necesitas ${cost.amount}).`;
    case 'hp':
      return `No tienes suficientes PV libres (necesitas ${cost.amount}).`;
    case 'fear':
      return `No hay suficiente Miedo (necesitas ${cost.amount}).`;
    case 'quantity':
      return `No tienes suficientes unidades${item ? ` de ${item.name}` : ''} (necesitas ${cost.amount}).`;
    default:
      return null;
  }
}

function textoBotonAccion(accion: ActionDef, esAtaque: boolean, costes: readonly CosteEvaluado[]): string {
  if (esAtaque) return 'Atacar';
  const costeEsperanza = costes.find((cost) => cost.res === 'hope' && cost.amount > 0);
  if (costeEsperanza) return `Gastar ${costeEsperanza.amount} de Esperanza`;
  const costeEstres = costes.find((cost) => cost.res === 'stress' && cost.amount > 0);
  if (costeEstres && /spend/i.test(accion.nameEn ?? '')) return `Gastar ${costeEstres.amount} de Estrés`;
  return 'Usar';
}

function incluyeEscala(accion: ActionDef): boolean {
  const textos: (string | undefined)[] = [
    accion.damage?.formula,
    accion.roll?.formula,
    ...(accion.resources ?? []).map((resource) => resource.formula),
  ];
  return textos.some((formula) => typeof formula === 'string' && formula.includes('@scale'));
}

function descripcionDanio(accion: ActionDef, vars: Vars): string | undefined {
  if (!accion.damage) return undefined;
  let formula = accion.damage.formula;
  try {
    formula = describeFormula(formula, vars);
  } catch {
    // Se queda la fórmula original si el contenido trae algo que el motor no entiende.
  }
  return `${formula} de daño ${nombreTiposDano(accion.damage.types)}`;
}

interface ContextoAccion {
  datos: DatosMano;
  character: Character;
  sheet: Sheet;
  sourceId: string;
  feature?: Feature | null;
  item?: InventoryItem;
  carta?: CardDef;
  efectos: EffectDef[];
  weapon?: boolean;
}

function efectosDeAccion(accion: ActionDef, efectosFuente: readonly EffectDef[]): EffectDef[] {
  if (accion.effects && accion.effects.length > 0) {
    const ids = new Set(accion.effects);
    return efectosFuente.filter((effect) => ids.has(effect.id));
  }
  return [...efectosFuente];
}

function blancosDeAccion(
  accion: ActionDef,
  esAtaque: boolean,
  efectos: readonly EffectDef[],
  character: Character,
  blancosPersonajes: string[],
  blancosAdversarios: readonly AdversaryView[],
  view: CampaignView | null = null,
): { requiere: boolean; blancos: string[] } {
  const target = accion.target;
  const tieneDanio = Boolean(accion.damage);
  const tieneRoll = Boolean(accion.roll);
  const tieneRecursos = (accion.resources ?? []).length > 0;
  const tieneEfectos = efectos.length > 0;
  const recursos = accion.resources ?? [];
  const restaura = recursos.some((resource) => resource.mode === 'restore');
  const esAmistoso =
    actionEsAmistosa(accion) || (restaura && !tieneDanio && !esAtaque && !tieneEfectos);

  if (target === 'self') {
    return { requiere: false, blancos: [character.id] };
  }
  if (target === 'friendly') {
    return { requiere: true, blancos: blancosPersonajes };
  }
  const alcanceBase = view?.scene.board ? accion.range : alcanceDeAccion(accion, character);
  if (target === 'hostile') {
    return {
      requiere: true,
      blancos: blancosDeAdversarios(alcanceBase, character.id, blancosAdversarios, view),
    };
  }
  if (target === 'any') {
    if (accion.range === 'self' && (restaura || !tieneDanio && !tieneEfectos && !esAtaque)) {
      return { requiere: false, blancos: [character.id] };
    }
    const requiere = tieneDanio || esAtaque || tieneEfectos || tieneRecursos || tieneRoll;
    if (!requiere) return { requiere: false, blancos: [] };
    if (esAmistoso) {
      return { requiere: true, blancos: blancosPersonajes };
    }
    return {
      requiere: true,
      blancos: blancosDeAdversarios(alcanceBase, character.id, blancosAdversarios, view),
    };
  }
  // Sin target: el motor aplica a sí mismo si no se mandan blancos.
  const requiere = esAtaque || (tieneDanio && !tieneRecursos);
  if (requiere) {
    return {
      requiere: true,
      blancos: blancosDeAdversarios(alcanceBase, character.id, blancosAdversarios, view),
    };
  }
  return { requiere: false, blancos: [] };
}

function actionEsAmistosa(accion: ActionDef): boolean {
  if (accion.kind === 'healing') return true;
  const recursos = accion.resources ?? [];
  if (recursos.length === 0) return false;
  return recursos.every(
    (resource) =>
      resource.mode === 'restore' &&
      (resource.res === 'hp' || resource.res === 'stress' || resource.res === 'armor' || resource.res === 'hope'),
  );
}

function accionDelMotor(
  accion: ActionDef,
  ctx: ContextoAccion,
): AccionMano {
  const { datos, character, sheet, sourceId, feature, item, efectos } = ctx;
  const varsBase = varsDe(character, sheet, 1);
  const costes = costesDe(accion.costs, varsBase, item?.name);
  const esAtaque =
    accion.kind === 'attack' ||
    accion.kind === 'damage' ||
    accion.roll?.type === 'attack' ||
    (accion.roll?.type === 'spellcast' && Boolean(accion.damage)) ||
    (accion.roll?.type === 'trait' && Boolean(accion.damage));
  const escalable =
    (accion.costs ?? []).some((cost) => cost.scalable) || incluyeEscala(accion);
  const costesEscalables = (accion.costs ?? []).filter((cost) => cost.scalable);
  let maxEscala = 1;
  if (escalable) {
    let max = costesEscalables.length === 0 ? 5 : 20;
    for (const rawCost of costesEscalables) {
      const amount = evaluarNumero(rawCost.amount, varsBase);
      const capacidad = capacidadDe(rawCost.res, character, sheet, datos.miedo, item);
      if (capacidad !== null) {
        max = Math.min(max, amount > 0 ? Math.floor(capacidad / amount) : 20);
      }
    }
    maxEscala = Math.max(1, Math.min(20, max));
  }

  const view = datos.view ?? null;
  const tablero = view?.scene.board ? view : null;
  const apresado = esApresado(character);
  const blancosPersonajes = datos.personajes
    .filter((entrada) => entrada.character.status === 'alive')
    .map((entrada) => entrada.character.id);
  const { requiere, blancos } = blancosDeAccion(
    accion,
    esAtaque,
    efectos,
    character,
    blancosPersonajes,
    datos.adversarios,
    view,
  );

  let motivo: string | undefined;
  if (character.status !== 'alive') {
    motivo = 'No puedes actuar ahora mismo.';
  } else if (ctx.carta && character.beastformId && ctx.carta.type === 'spell') {
    motivo = `No puedes usar ${ctx.carta.name} en forma bestial.`;
  }

  let usosTexto: string | undefined;
  if (accion.uses) {
    const maxUsos = evaluarNumero(accion.uses.max, varsBase);
    const usados = character.used?.[accion.id] ?? 0;
    const quedan = Math.max(0, maxUsos - usados);
    const periodo = ETIQUETA_USOS[accion.uses.per] ?? accion.uses.per;
    usosTexto = `${quedan} de ${maxUsos} usos por ${periodo}`;
    if (!motivo && quedan <= 0) {
      motivo = `No quedan usos de ${accion.name}.`;
    }
  }

  if (!motivo) {
    for (let index = 0; index < costes.length; index += 1) {
      const coste = costes[index]!;
      const raw = (accion.costs ?? [])[index];
      const fallo = motivoCoste(
        coste,
        raw,
        character,
        sheet,
        datos.miedo,
        item,
        feature?.id ?? sourceId,
      );
      if (fallo) {
        motivo = fallo;
        break;
      }
    }
  }

  const alcance = alcanceDeAccion(accion, character);
  if (!motivo && requiere && blancos.length === 0) {
    const hayAdversarios = datos.adversarios.some((adv) => !adv.defeated);
    const pegado = datos.adversarios.some(
      (adv) => !adv.defeated && distanceTo(adv, character.id) === 'melee',
    );
    if (accion.target === 'friendly' || (actionEsAmistosa(accion) && datos.adversarios.length === 0)) {
      motivo = 'No hay personajes disponibles como blanco.';
    } else if (!hayAdversarios) {
      motivo = 'No hay adversarios en la escena.';
    } else if (apresado && !pegado) {
      motivo = 'Estás apresado: solo alcanzas a quien tienes encima.';
    } else if (tablero) {
      motivo = motivoSinAlcance(tablero, character.id, apresado);
    } else if (alcance && alcance !== 'self') {
      motivo = 'Están lejos. Di cómo te acercas.';
    } else {
      motivo = 'No hay blancos disponibles.';
    }
  }

  const baseAlcance = accion.range ?? (accion.target === 'self' ? 'self' : undefined);
  const teAcercas =
    tablero && baseAlcance && baseAlcance !== 'self'
      ? blancos.some((id) => necesitaAcercarse(tablero, character.id, id, baseAlcance, apresado))
      : cercaDelAlcance(alcance, baseAlcance);
  return {
    clave: `${sourceId}:${accion.id}`,
    nombre: accion.name,
    kind: accion.kind,
    sourceId,
    actionId: accion.id,
    esAtaque,
    range: baseAlcance,
    teAcercas,
    target: accion.target,
    maxBlancos: Math.max(1, Math.trunc(accion.targetCount ?? 1)),
    textoBoton: textoBotonAccion(accion, esAtaque, costes),
    costes,
    costesTexto: costes.length > 0 ? enLista(costes.map((cost) => cost.texto), IDIOMA) : 'Sin costo',
    escalable,
    maxEscala,
    usosTexto,
    damageTexto: descripcionDanio(accion, varsBase),
    texto: accion.text ?? feature?.text ?? '',
    requiereBlancos: requiere,
    blancos,
    puede: !motivo,
    ...(motivo ? { motivo } : {}),
  };
}

function accionDeAtaque(
  attack: AttackOption,
  datos: DatosMano,
  character: Character,
): AccionMano {
  const apresado = esApresado(character);
  const view = datos.view ?? null;
  const tablero = view?.scene.board ? view : null;
  const alcance = reachOf(attack.range, { rolls: true, restrained: apresado });
  const blancos = blancosDeAtaque(
    tablero ? attack.range : alcance,
    character.id,
    datos.adversarios,
    tablero,
  );
  let motivo: string | undefined;
  if (character.status !== 'alive') {
    motivo = 'No puedes actuar ahora mismo.';
  } else if (!datos.adversarios.some((adv) => !adv.defeated)) {
    motivo = 'No hay adversarios en la escena.';
  } else if (blancos.length === 0) {
    const pegado = datos.adversarios.some(
      (adv) => !adv.defeated && distanceTo(adv, character.id) === 'melee',
    );
    if (apresado && !pegado) {
      motivo = 'Estás apresado: solo alcanzas a quien tienes encima.';
    } else if (tablero) {
      motivo = motivoSinAlcance(tablero, character.id, apresado);
    } else {
      motivo = 'Están lejos. Di cómo te acercas.';
    }
  }
  const teAcercas = tablero
    ? blancos.some((id) => necesitaAcercarse(tablero, character.id, id, attack.range, apresado))
    : cercaDelAlcance(alcance, attack.range);
  return {
    clave: `ataque:${attack.id}`,
    nombre: attack.id === 'unarmed' ? 'Ataque sin arma' : `Ataque con ${attack.name}`,
    kind: 'attack',
    sourceId: attack.id,
    actionId: 'attack',
    weaponId: attack.id,
    esAtaque: true,
    range: attack.range,
    teAcercas,
    target: 'hostile',
    maxBlancos: 1,
    textoBoton: 'Atacar',
    costes: [],
    costesTexto: 'Sin costo',
    escalable: false,
    maxEscala: 1,
    damageTexto: `${attack.damageText} de daño ${nombreTiposDano(attack.types)}`,
    texto: '',
    requiereBlancos: true,
    blancos,
    puede: !motivo,
    ...(motivo ? { motivo } : {}),
  };
}

function efectoDe(
  effect: EffectDef,
  feature: Feature,
  datos: DatosMano,
  character: Character,
  sheet: Sheet,
  sourceKey: string,
): EfectoMano {
  const encendido = (character.toggles ?? []).includes(effect.id);
  const varsBase = varsDe(character, sheet, 1);
  const costes = costesDe(effect.costs, varsBase);
  let motivo: string | undefined;
  if (!encendido) {
    if (character.status !== 'alive') {
      motivo = 'No puedes actuar ahora mismo.';
    } else {
      for (let index = 0; index < costes.length; index += 1) {
        const coste = costes[index]!;
        const raw = (effect.costs ?? [])[index];
        const fallo = motivoCoste(coste, raw, character, sheet, datos.miedo, undefined, feature.id || sourceKey);
        if (fallo) {
          motivo = fallo;
          break;
        }
      }
    }
  }
  return {
    clave: `efecto:${effect.id}`,
    id: effect.id,
    nombre: effect.name,
    texto: effect.text ?? feature.text ?? '',
    encendido,
    costes,
    costesTexto: costes.length > 0 ? enLista(costes.map((cost) => cost.texto), IDIOMA) : 'Sin costo',
    puede: !motivo,
    ...(motivo ? { motivo } : {}),
  };
}

export function opcionesDeMano(datos: DatosMano): EntradaMano[] {
  const { personaje, ix } = datos;
  const character = personaje.character;
  const sheet = personaje.sheet;
  const entradas: EntradaMano[] = [];

  // Ataques del equipo y del compañero.
  for (const attack of sheet.attacks ?? []) {
    const accion = accionDeAtaque(attack, datos, character);
    entradas.push({
      clave: `ataque:${attack.id}`,
      tipo: 'ataque',
      nombre: attack.name,
      sub: ETIQUETA_SLOT[attack.slot] ?? 'Ataque',
      texto: '',
      rango: attack.range,
      acciones: [accion],
      efectos: [],
      puede: accion.puede,
      ...(accion.motivo ? { motivo: accion.motivo } : {}),
    });
  }

  // Cartas en la mano.
  for (const owned of character.cards ?? []) {
    if (!owned.loadout) continue;
    const card = ix.card(owned.id);
    if (!card) continue;
    const efectos = card.feature.effects ?? [];
    const acciones = (card.feature.actions ?? []).map((action) =>
      accionDelMotor(action, {
        datos,
        character,
        sheet,
        sourceId: card.id,
        feature: card.feature,
        carta: card,
        efectos: efectosDeAccion(action, efectos),
      }),
    );
    let motivo: string | undefined;
    if (character.beastformId && card.type === 'spell') {
      motivo = `No puedes usar ${card.name} en forma bestial.`;
    } else if (acciones.length > 0 && acciones.every((accion) => !accion.puede)) {
      motivo = acciones[0]?.motivo ?? 'No se puede usar ahora.';
    }
    entradas.push({
      clave: `carta:${card.id}`,
      tipo: 'carta',
      nombre: card.name,
      sub: NOMBRE_TIPO_CARTA[card.type] ?? card.type,
      dominio: card.domain,
      texto: card.text || card.feature.text || '',
      carta: card,
      acciones,
      efectos: [],
      puede: !motivo,
      ...(motivo ? { motivo } : {}),
    });
  }

  // Rasgos con acciones (sin repetir los de cartas, que ya están en la mano).
  const rasgosVistos = new Set<string>();
  for (const entry of sheet.features ?? []) {
    if (entry.origin === 'card') continue;
    const feature = entry.feature;
    if (rasgosVistos.has(feature.id)) continue;
    if (!feature.actions || feature.actions.length === 0) continue;
    rasgosVistos.add(feature.id);
    const efectos = feature.effects ?? [];
    const acciones = feature.actions.map((action) =>
      accionDelMotor(action, {
        datos,
        character,
        sheet,
        sourceId: entry.sourceId,
        feature,
        efectos: efectosDeAccion(action, efectos),
      }),
    );
    const motivo =
      acciones.length > 0 && acciones.every((accion) => !accion.puede)
        ? acciones[0]?.motivo ?? 'No se puede usar ahora.'
        : undefined;
    entradas.push({
      clave: `rasgo:${feature.id}`,
      tipo: 'rasgo',
      nombre: feature.name,
      sub: entry.sourceName,
      texto: feature.text ?? '',
      acciones,
      efectos: [],
      puede: !motivo,
      ...(motivo ? { motivo } : {}),
    });
  }

  // Objetos con acciones.
  for (const item of character.items ?? []) {
    if (!item.defId) continue;
    const def = ix.item(item.defId);
    if (!def || !def.actions || def.actions.length === 0) continue;
    const efectos = def.effects ?? [];
    const acciones = def.actions.map((action) =>
      accionDelMotor(action, {
        datos,
        character,
        sheet,
        sourceId: item.id,
        feature: null,
        item,
        efectos: efectosDeAccion(action, efectos),
      }),
    );
    const motivo =
      acciones.length > 0 && acciones.every((accion) => !accion.puede)
        ? acciones[0]?.motivo ?? 'No se puede usar ahora.'
        : undefined;
    entradas.push({
      clave: `objeto:${item.id}`,
      tipo: 'objeto',
      nombre: item.name || def.name,
      sub: def.kind === 'consumable' ? 'Consumible' : def.kind === 'gear' ? 'Equipo' : 'Objeto',
      texto: def.text ?? '',
      item,
      acciones,
      efectos: [],
      puede: !motivo,
      ...(motivo ? { motivo } : {}),
    });
  }

  // Efectos que se encienden y apagan.
  const efectosVistos = new Set<string>();
  for (const entry of sheet.features ?? []) {
    const feature = entry.feature;
    for (const effect of feature.effects ?? []) {
      if (!effect.toggle || efectosVistos.has(effect.id)) continue;
      efectosVistos.add(effect.id);
      const efecto = efectoDe(effect, feature, datos, character, sheet, entry.sourceId);
      entradas.push({
        clave: `efecto:${effect.id}`,
        tipo: 'efecto',
        nombre: effect.name,
        sub: entry.sourceName,
        texto: effect.text ?? feature.text ?? '',
        acciones: [],
        efectos: [efecto],
        puede: efecto.puede,
        ...(efecto.motivo ? { motivo: efecto.motivo } : {}),
      });
    }
  }

  return entradas;
}

// ---------------------------------------------------------------- mano

/** Deja primero lo que se puede usar ahora y al final lo apagado, conservando el orden interno. */
export function ordenarMano(entradas: readonly EntradaMano[]): EntradaMano[] {
  return [...entradas.filter((entrada) => entrada.puede), ...entradas.filter((entrada) => !entrada.puede)];
}

/** Fuera de combate esconde las armas si hay otra cosa que mostrar. */
export function filtrarMano(entradas: readonly EntradaMano[], enCombate: boolean): EntradaMano[] {
  if (enCombate) return [...entradas];
  const hayOtras = entradas.some((entrada) => entrada.tipo !== 'ataque');
  return hayOtras ? entradas.filter((entrada) => entrada.tipo !== 'ataque') : [...entradas];
}

// ---------------------------------------------------------------- propuesta de descanso

type PersonajePropuesta = CharacterView | Character;

function caracterDePropuesta(entrada: PersonajePropuesta): Character {
  return 'character' in entrada ? entrada.character : entrada;
}

/** Llena las acciones de descanso con lo que más falta hace, sin repetir, y completa con prepararse. */
export function propuestaDescanso(
  personaje: PersonajePropuesta | null | undefined,
  compañeros: readonly PersonajePropuesta[],
  cuantas: number,
): RestMove[] {
  const total = Math.max(0, Math.trunc(cuantas));
  const propias: RestMove[] = [];
  const propio = personaje ? caracterDePropuesta(personaje) : null;
  if (propio) {
    if ((propio.marks?.hp ?? 0) > 0 || propio.status === 'down') {
      propias.push({ move: 'wounds', targetId: propio.id });
    }
    if ((propio.marks?.stress ?? 0) > 0) {
      propias.push({ move: 'stress', targetId: propio.id });
    }
    if ((propio.marks?.armor ?? 0) > 0) {
      propias.push({ move: 'armor', targetId: propio.id });
    }
    const otros = compañeros
      .map(caracterDePropuesta)
      .filter((entrada) => entrada.id !== propio.id);
    const herido = [...otros]
      .filter((entrada) => (entrada.marks?.hp ?? 0) > 0)
      .sort((a, b) => (b.marks?.hp ?? 0) - (a.marks?.hp ?? 0))[0];
    if (herido) propias.push({ move: 'wounds', targetId: herido.id });
    const conArmadura = [...otros]
      .filter((entrada) => (entrada.marks?.armor ?? 0) > 0)
      .sort((a, b) => (b.marks?.armor ?? 0) - (a.marks?.armor ?? 0))[0];
    if (conArmadura) propias.push({ move: 'armor', targetId: conArmadura.id });
  }
  const resultado = propias.slice(0, total);
  while (resultado.length < total) resultado.push({ move: 'prepare' });
  return resultado;
}

// ---------------------------------------------------------------- daño y descanso

export interface CostesDefensa {
  armor: number;
  stress: number;
  hope: number;
}

export function pvTrasDefensa(
  pending: Pick<PendingDamage, 'hp' | 'options'>,
  seleccion: Record<string, number>,
  severityDown = 0,
): number {
  const elegidas: { steps: number }[] = [];
  for (const option of pending.options) {
    const count = Math.max(0, Math.min(option.max, Math.trunc(seleccion[option.id] ?? 0)));
    for (let index = 0; index < count; index += 1) {
      elegidas.push({ steps: option.steps });
    }
  }
  return applyDefense(pending.hp, elegidas, severityDown);
}

export function pvConDefensa(
  pending: Pick<PendingDamage, 'hp' | 'options'>,
  option: DefenseOption,
  count = 1,
  severityDown = 0,
): number {
  return pvTrasDefensa(pending, { [option.id]: count }, severityDown);
}

export function costesDefensa(
  pending: Pick<PendingDamage, 'options'>,
  seleccion: Record<string, number>,
): CostesDefensa {
  const costes: CostesDefensa = { armor: 0, stress: 0, hope: 0 };
  for (const option of pending.options) {
    const count = Math.max(0, Math.min(option.max, Math.trunc(seleccion[option.id] ?? 0)));
    if (count <= 0) continue;
    costes[option.cost.res] += option.cost.amount * count;
  }
  return costes;
}

export function frasePvResultantes(pv: number): string {
  const n = Math.max(0, Math.trunc(pv));
  if (n <= 0) return 'No marcarás PV';
  return `Marcarás ${n} PV`;
}

export function rangoDeNivel(level: number): number {
  if (level >= 8) return 4;
  if (level >= 5) return 3;
  if (level >= 2) return 2;
  return 1;
}

export function textoMovimientoDescanso(
  move: RestMove['move'],
  rest: 'short' | 'long',
  nivelObjetivo: number,
): string {
  const rango = rangoDeNivel(nivelObjetivo);
  if (move === 'wounds') {
    return rest === 'long' ? 'Cura todos los PV.' : `Tira 1d4 + ${rango} PV.`;
  }
  if (move === 'stress') {
    return rest === 'long' ? 'Libera todo el Estrés.' : `Tira 1d4 + ${rango} Estrés.`;
  }
  if (move === 'armor') {
    return rest === 'long' ? 'Repara toda la armadura.' : `Tira 1d4 + ${rango} ranuras de armadura.`;
  }
  if (move === 'prepare') {
    return 'Gana 1 de Esperanza; 2 si dos o más se preparan.';
  }
  if (move === 'project') {
    return 'Avanza una cuenta de proyecto.';
  }
  return 'Tu personaje hace algo que no es un movimiento típico.';
}

export function resumenMovimientoDescanso(
  move: RestMove,
  nombreDe: (characterId: string) => string,
): string {
  if (move.move === 'prepare') return 'Prepararse';
  if (move.move === 'project') return `Proyecto: ${move.note}`;
  if (move.move === 'other') return `Otra cosa: ${move.note}`;
  if (move.move === 'wounds') return `Curar heridas a ${nombreDe(move.targetId)}`;
  if (move.move === 'stress') return `Liberar Estrés de ${nombreDe(move.targetId)}`;
  return `Reparar armadura de ${nombreDe(move.targetId)}`;
}

export function nombreDePersonaje(
  view: CampaignView | null | undefined,
  characterId: string | null | undefined,
  trait?: Trait,
): string {
  if (!characterId) return 'Alguien';
  const entrada = view?.characters.find((item) => item.character.id === characterId);
  const nombre = entrada?.character.name ?? 'Alguien';
  return trait ? `${nombre} tira ${NOMBRE_RASGO[trait]}` : nombre;
}
