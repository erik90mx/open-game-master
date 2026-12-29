// La mesa no abre fichas de reglas ni de objetos; los archivos del motor arrastrarían sus catálogos.
export type ItemProperty = { name: string; blurb: string | null };

export type ItemSheet = {
  type: string | null;
  rarity: string | null;
  attunement: boolean;
  bonus: number;
  weight: string | null;
  cost: string | null;
  armor: { ac: string; dex: string | null; strength: number | null; stealthDisadvantage: boolean; shield: boolean } | null;
  weapon: {
    damage: string | null;
    damageType: string | null;
    damageBlurb: string | null;
    range: string | null;
    properties: ItemProperty[];
  } | null;
  description: string | null;
};

type Nada<T> = (...datos: unknown[]) => T | null;

export const describeContentEntry: Nada<string> = () => null;

export const buildItemSheet: Nada<ItemSheet> = () => null;
