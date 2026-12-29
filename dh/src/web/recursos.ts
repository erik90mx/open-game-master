import type { CharacterView } from '../shared/types.ts';

export function recursosDe({ character: ch, sheet }: CharacterView) {
  return [
    { res: 'hp', etiqueta: 'PV', tipo: 'pv', total: sheet.hpMax, marcadas: ch.marks.hp },
    { res: 'stress', etiqueta: 'Estrés', tipo: 'estres', total: sheet.stressMax, marcadas: ch.marks.stress },
    { res: 'hope', etiqueta: 'Esperanza', tipo: 'esperanza', total: sheet.hopeMax, marcadas: ch.hope },
    { res: 'armor', etiqueta: 'Armadura', tipo: 'armadura', total: sheet.armorMax, marcadas: ch.marks.armor },
  ] as const;
}
