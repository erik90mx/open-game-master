// Proyección y etiquetas de la subida de nivel para la interfaz.
import type {
  Advance,
  AdvanceKind,
  Character,
  CharacterView,
  CompanionUpgrade,
  LevelRecord,
  LevelSlot,
  Sheet,
} from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { sheetOf, tierOf } from '../../engine/sheet.ts';
import { NOMBRE_RASGO } from '../labels.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { enLista } from '../../idiomas/texto.ts';
import { traduceSheet } from '../store/traduce.ts';

export const NOMBRE_AVANCE: Record<AdvanceKind, string> = {
  traits: 'Mejorar dos rasgos',
  hp: 'Ganar una casilla de PV',
  stress: 'Ganar una casilla de Estrés',
  experiences: 'Mejorar dos Experiencias',
  card: 'Ganar una carta de dominio',
  evasion: 'Ganar +1 de Evasión',
  subclass: 'Subir la subclase',
  proficiency: 'Ganar +1 de Competencia',
  multiclass: 'Multiclasear',
};

export const NOMBRE_MEJORA_COMPANERO: Record<CompanionUpgrade, string> = {
  intelligent: 'Inteligente: +1 a una Experiencia',
  light: 'Luz en la oscuridad',
  comfort: 'Cómodo: descansa mejor',
  armored: 'Blindado: más protección',
  viciousDie: 'Vicioso: dado de daño más grande',
  viciousRange: 'Vicioso: más alcance',
  resilient: 'Resistente: +1 de Estrés máximo',
  bonded: 'Vínculo: más cerca de ti',
  aware: 'Atento: +2 de Evasión',
};

export const COSTE_AVANCE: Record<AdvanceKind, 1 | 2> = {
  traits: 1,
  hp: 1,
  stress: 1,
  experiences: 1,
  card: 1,
  evasion: 1,
  subclass: 1,
  proficiency: 2,
  multiclass: 2,
};

export function costeAvances(advances: Advance[]): number {
  return advances.reduce((suma, advance) => suma + COSTE_AVANCE[advance.kind], 0);
}

export function usadasDeCasilla(_ch: Character, advances: Advance[], slot: LevelSlot): number {
  const seleccionadas = advances.filter(
    (advance) => advance.tier === slot.tier && advance.kind === slot.kind,
  ).length;
  return slot.used + seleccionadas;
}

export function disponiblesDeCasilla(ch: Character, advances: Advance[], slot: LevelSlot): number {
  return Math.max(0, slot.total - usadasDeCasilla(ch, advances, slot));
}

export function etiquetaAvance(advance: Advance, ix: ContentIndex, ch?: Character): string {
  if (advance.kind === 'traits' && advance.traits) {
    return `Rasgos: ${enLista(advance.traits.map((trait) => NOMBRE_RASGO[trait]), IDIOMA)}`;
  }
  if (advance.kind === 'experiences' && advance.experiences) {
    const nombres = advance.experiences.map((key) => {
      const encontrada = ch?.experiences.find((exp) => exp.id === key || exp.name === key);
      return encontrada?.name ?? key;
    });
    return `Experiencias: ${enLista(nombres, IDIOMA)}`;
  }
  if (advance.kind === 'card' && advance.cardId) {
    return `Carta: ${ix.card(advance.cardId)?.name ?? advance.cardId}`;
  }
  if (advance.kind === 'subclass') {
    const sub = advance.subclassId ? ix.subclass(advance.subclassId) : undefined;
    return sub ? `Subclase: ${sub.name}` : NOMBRE_AVANCE.subclass;
  }
  if (advance.kind === 'multiclass') {
    const cls = advance.classId ? ix.cls(advance.classId) : undefined;
    return cls ? `Multiclase: ${cls.name}` : NOMBRE_AVANCE.multiclass;
  }
  return NOMBRE_AVANCE[advance.kind];
}

function clonar<T>(valor: T): T {
  if (typeof structuredClone === 'function') return structuredClone(valor);
  return JSON.parse(JSON.stringify(valor)) as T;
}

function aplicarMejoraCompaneroLocal(companion: NonNullable<Character['companion']>, upgrade: CompanionUpgrade): void {
  companion.upgrades = [...(companion.upgrades ?? []), upgrade];
  if (upgrade === 'intelligent') {
    if (companion.experiences[0]) companion.experiences[0].value += 1;
  } else if (upgrade === 'viciousDie') {
    const siguiente = companion.die === 6 ? 8 : companion.die === 8 ? 10 : companion.die === 10 ? 12 : null;
    if (siguiente) companion.die = siguiente;
  } else if (upgrade === 'viciousRange') {
    const orden = ['melee', 'veryClose', 'close', 'far', 'veryFar'] as const;
    const indice = orden.indexOf(companion.range);
    if (indice >= 0 && indice < orden.length - 1) companion.range = orden[indice + 1]!;
  } else if (upgrade === 'resilient') {
    companion.stressMax = Math.min(12, companion.stressMax + 1);
  } else if (upgrade === 'aware') {
    companion.evasion += 2;
  }
}

export interface Proyeccion {
  personaje: Character;
  hoja: Sheet;
}

/** Aplica el nivel y los avances elegidos sin validar, solo para la vista previa en vivo. */
export function proyectarNivel(
  ch: Character,
  rec: Pick<LevelRecord, 'level' | 'advances' | 'cardId' | 'swap' | 'newExperience' | 'companionUpgrade' | 'companionExtra' | 'companionExperience'>,
  ix: ContentIndex,
): Proyeccion {
  const next = clonar(ch);
  const target = rec.level;
  next.level = target;
  const baseMarks = target === 5 || target === 8 ? [] : [...(ch.traitMarks ?? [])];
  next.traitMarks = [...baseMarks];
  const cartasExtra: string[] = [];

  for (const advance of rec.advances) {
    switch (advance.kind) {
      case 'traits':
        for (const trait of advance.traits ?? []) {
          next.traits[trait] = (next.traits[trait] ?? 0) + 1;
          if (!next.traitMarks.includes(trait)) next.traitMarks.push(trait);
        }
        break;
      case 'hp':
        next.bonus.hp += 1;
        break;
      case 'stress':
        next.bonus.stress += 1;
        break;
      case 'evasion':
        next.bonus.evasion += 1;
        break;
      case 'proficiency':
        next.bonus.proficiency += 1;
        break;
      case 'experiences':
        for (const key of advance.experiences ?? []) {
          const exp = next.experiences.find((entrada) => entrada.id === key || entrada.name === key);
          if (exp) exp.value += 1;
        }
        break;
      case 'card':
        if (advance.cardId) cartasExtra.push(advance.cardId);
        break;
      case 'subclass': {
        const esMulti = Boolean(next.multiclass && advance.subclassId === next.multiclass.subclassId);
        if (esMulti && next.multiclass) {
          next.multiclass.subclassLevel = Math.min(3, next.multiclass.subclassLevel + 1) as 1 | 2 | 3;
        } else if (!advance.subclassId && next.subclassLevel >= 3 && next.multiclass) {
          next.multiclass.subclassLevel = Math.min(3, next.multiclass.subclassLevel + 1) as 1 | 2 | 3;
        } else {
          next.subclassLevel = Math.min(3, next.subclassLevel + 1) as 1 | 2 | 3;
        }
        if (advance.cardId) cartasExtra.push(advance.cardId);
        break;
      }
      case 'multiclass':
        if (advance.classId && advance.subclassId && advance.domain) {
          next.multiclass = {
            classId: advance.classId,
            subclassId: advance.subclassId,
            domain: advance.domain,
            subclassLevel: 1,
          };
        }
        if (advance.cardId) cartasExtra.push(advance.cardId);
        break;
    }
  }

  if (rec.newExperience) {
    next.experiences.push({
      id: rec.newExperience.id || 'preview-exp-nueva',
      name: rec.newExperience.name,
      value: 2,
    });
    if (next.companion) {
      next.companion.experiences.push({
        id: 'preview-comp-exp',
        name: rec.companionExperience?.trim() || rec.newExperience.name,
        value: 2,
      });
    }
  }

  const loadoutMapa = new Map(next.cards.map((card) => [card.id, card.loadout]));
  if (rec.swap?.out && rec.swap.in) {
    const indice = next.cards.findIndex((card) => card.id === rec.swap!.out);
    if (indice >= 0) {
      next.cards[indice] = { id: rec.swap.in, loadout: loadoutMapa.get(rec.swap.out) ?? false };
    }
  }
  const agregarCarta = (id: string): void => {
    if (!id) return;
    if (next.cards.some((card) => card.id === id)) return;
    const enMano = next.cards.filter((card) => card.loadout).length;
    next.cards.push({ id, loadout: enMano < 5 });
  };
  agregarCarta(rec.cardId);
  for (const id of cartasExtra) agregarCarta(id);

  if (next.companion && rec.companionUpgrade) {
    aplicarMejoraCompaneroLocal(next.companion, rec.companionUpgrade);
    for (const extra of rec.companionExtra ?? []) {
      aplicarMejoraCompaneroLocal(next.companion, extra);
    }
  }

  return { personaje: next, hoja: traduceSheet(sheetOf(next, ix)) };
}

export interface NumeroCambia {
  clave: string;
  etiqueta: string;
  antes: number;
  despues: number;
}

export function numerosQueCambian(antes: CharacterView, despues: Sheet, despuesChar?: Character): NumeroCambia[] {
  const ch = antes.character;
  const hojaAntes = antes.sheet;
  const lista: NumeroCambia[] = [
    { clave: 'nivel', etiqueta: 'Nivel', antes: ch.level, despues: ch.level + 1 },
    { clave: 'evasion', etiqueta: 'Evasión', antes: hojaAntes.evasion, despues: despues.evasion },
    { clave: 'hp', etiqueta: 'PV máximos', antes: hojaAntes.hpMax, despues: despues.hpMax },
    { clave: 'estres', etiqueta: 'Estrés máximo', antes: hojaAntes.stressMax, despues: despues.stressMax },
    { clave: 'armadura', etiqueta: 'Armadura máxima', antes: hojaAntes.armorMax, despues: despues.armorMax },
    { clave: 'umbral-mayor', etiqueta: 'Umbral mayor', antes: hojaAntes.major, despues: despues.major },
    { clave: 'umbral-grave', etiqueta: 'Umbral grave', antes: hojaAntes.severe, despues: despues.severe },
    { clave: 'competencia', etiqueta: 'Competencia', antes: hojaAntes.prof, despues: despues.prof },
    { clave: 'esperanza', etiqueta: 'Esperanza máxima', antes: hojaAntes.hopeMax, despues: despues.hopeMax },
  ];
  for (const trait of Object.keys(NOMBRE_RASGO) as Array<keyof typeof NOMBRE_RASGO>) {
    const previo = hojaAntes.traits[trait] ?? 0;
    const nuevo = despues.traits[trait] ?? 0;
    if (previo !== nuevo) {
      lista.push({ clave: `rasgo-${trait}`, etiqueta: NOMBRE_RASGO[trait], antes: previo, despues: nuevo });
    }
  }
  if (despuesChar) {
    const expAntes = new Map(ch.experiences.map((exp) => [exp.id, exp.value]));
    for (const exp of despuesChar.experiences) {
      const previo = expAntes.get(exp.id);
      if (previo !== undefined && previo !== exp.value) {
        lista.push({ clave: `exp-${exp.id}`, etiqueta: `Experiencia ${exp.name}`, antes: previo, despues: exp.value });
      }
    }
    if (ch.companion && despuesChar.companion) {
      const a = ch.companion;
      const b = despuesChar.companion;
      if (a.evasion !== b.evasion) lista.push({ clave: 'comp-evasion', etiqueta: 'Evasión del compañero', antes: a.evasion, despues: b.evasion });
      if (a.stressMax !== b.stressMax) lista.push({ clave: 'comp-estres', etiqueta: 'Estrés máximo del compañero', antes: a.stressMax, despues: b.stressMax });
      if (a.die !== b.die) lista.push({ clave: 'comp-dado', etiqueta: 'Dado del compañero', antes: a.die, despues: b.die });
      const rango = { melee: 0, veryClose: 1, close: 2, far: 3, veryFar: 4 } as const;
      if (a.range !== b.range) lista.push({ clave: 'comp-alcance', etiqueta: 'Alcance del compañero', antes: rango[a.range], despues: rango[b.range] });
      const expCompAntes = new Map(a.experiences.map((exp) => [exp.id, exp.value]));
      for (const exp of b.experiences) {
        const previo = expCompAntes.get(exp.id);
        if (previo !== undefined && previo !== exp.value) {
          lista.push({ clave: `comp-exp-${exp.id}`, etiqueta: `Experiencia del compañero ${exp.name}`, antes: previo, despues: exp.value });
        }
      }
    }
  }
  return lista.filter((cambio) => cambio.clave === 'nivel' || cambio.antes !== cambio.despues);
}

function extrasDePaso(subclaseId: string | undefined, paso: number, ix: ContentIndex): number {
  if (!subclaseId) return 0;
  const sub = ix.subclass(subclaseId);
  if (!sub) return 0;
  const features = paso === 1 ? sub.foundation : paso === 2 ? sub.specialization : paso === 3 ? sub.mastery : [];
  let extra = 0;
  for (const feature of features) {
    if (feature.nameEn === 'Expert Training') extra += 1;
    if (feature.nameEn === 'Advanced Training') extra += 2;
  }
  return extra;
}

export function extrasCompaneroEsperadas(ch: Character, advances: Advance[], ix: ContentIndex): number {
  let mainLevel = ch.subclassLevel;
  let multiLevel = ch.multiclass?.subclassLevel ?? 0;
  let total = 0;
  for (const advance of advances) {
    if (advance.kind === 'subclass') {
      let target: 'main' | 'multi' | null = null;
      if (advance.subclassId) {
        if (advance.subclassId === ch.subclassId) target = 'main';
        else if (ch.multiclass && advance.subclassId === ch.multiclass.subclassId) target = 'multi';
      } else if (mainLevel < 3) target = 'main';
      else if (ch.multiclass && multiLevel < 3) target = 'multi';
      if (target === 'main') {
        total += extrasDePaso(ch.subclassId, mainLevel + 1, ix);
        mainLevel += 1;
      } else if (target === 'multi' && ch.multiclass) {
        total += extrasDePaso(ch.multiclass.subclassId, multiLevel + 1, ix);
        multiLevel += 1;
      }
    } else if (advance.kind === 'multiclass') {
      total += extrasDePaso(advance.subclassId, 1, ix);
    }
  }
  return total;
}

export function rangoDeNivel(level: number): string {
  const tier = tierOf(level);
  return `Rango ${tier}`;
}

export function textoGratis(ch: Character, targetLevel: number): string[] {
  const lineas = [
    `Subes al nivel ${targetLevel} (${rangoDeNivel(targetLevel)}).`,
    'Tus umbrales de daño suben 1 por el nivel nuevo.',
  ];
  if (targetLevel === 2 || targetLevel === 5 || targetLevel === 8) {
    lineas.push('Ganas +1 de Competencia y una Experiencia nueva de +2.');
  }
  if (targetLevel === 5 || targetLevel === 8) {
    lineas.push('Se borran las marcas de rasgos mejorados de este rango.');
  }
  if (ch.companion) {
    lineas.push('Tu compañero también elige una mejora.');
  }
  return lineas;
}
