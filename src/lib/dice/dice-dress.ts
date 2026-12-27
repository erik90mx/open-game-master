// Gives each die in one throw its own look (a monster's dice, an item's)
// without leaving the tray themed for the next roll. The library builds
// every die through DiceFactory.create with whatever colour set is current,
// so wrapping that one method lets each die take its own set.

import { diceLookTheme, type DiceLook } from "./dice-look";

type ColorSet = unknown;

type DiceColorsLike = {
  makeColorSet?: (colorset: unknown) => Promise<ColorSet>;
};

type DiceFactoryLike = {
  applyColorSet?: (set: ColorSet) => void;
  create?: (...args: unknown[]) => unknown;
};

type BoxLike = {
  DiceColors?: DiceColorsLike | null;
  DiceFactory?: DiceFactoryLike | null;
  colorData?: ColorSet;
};

export async function dressDice(box: unknown, looks: readonly (DiceLook | null)[]): Promise<() => void> {
  const candidate = box as BoxLike | null;
  const colors = candidate?.DiceColors;
  const factory = candidate?.DiceFactory;
  const makeColorSet = colors?.makeColorSet;
  const applyColorSet = factory?.applyColorSet;
  const originalCreate = factory?.create;
  if (
    !candidate ||
    !colors ||
    typeof makeColorSet !== "function" ||
    !factory ||
    typeof applyColorSet !== "function" ||
    typeof originalCreate !== "function" ||
    candidate.colorData == null
  ) {
    return () => {};
  }

  const colorData = candidate.colorData;
  const apply = applyColorSet.bind(factory);
  const loadColorSet = makeColorSet.bind(colors);
  const sets: ColorSet[] = [];
  for (const look of looks) {
    sets.push(look ? await loadColorSet(diceLookTheme(look).theme_customColorset) : colorData);
  }

  let next = 0;
  const create = function (this: unknown, ...args: unknown[]): unknown {
    const set = sets[next] ?? colorData;
    next += 1;
    apply(set);
    try {
      return originalCreate.apply(this, args);
    } finally {
      apply(colorData);
    }
  };
  factory.create = create;
  return () => {
    if (factory.create === create) {
      factory.create = originalCreate;
    }
  };
}
