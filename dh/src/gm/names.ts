// idiomas: no en este archivo
import type { Rng } from '../engine/formula.ts';

export const NAMES: string[] = [
  // Ibérica
  'Alba', 'Bruno', 'Clara', 'Diego', 'Félix', 'Gala', 'Hugo', 'Inés', 'Jaime', 'Nieves', 'Berto', 'Tasio', 'Aurelia',
  'Nuno', 'Olalla', 'Pilar', 'Rosa', 'Sancho', 'Teresa', 'Uxía',
  'Vega', 'Ximo', 'Yago', 'Amparo', 'Belén', 'Ciro', 'Duarte', 'Estrella', 'Lope', 'Marisol',
  // Andina
  'Amaru', 'Killa', 'Inti', 'Wayra', 'Nina', 'Túpac', 'Manco', 'Rumi', 'Sisa', 'Illari',
  'Ayar', 'Cusi', 'Chaska', 'Qori', 'Mayu', 'Sumaq', 'Tika', 'Wari', 'Yara', 'Urpi',
  'Kuntur', 'Pacha', 'Auki', 'Kusi', 'Mallku', 'Qillqa', 'Tawa', 'Wiñay', 'Yupanki', 'Ancco',
  // Náhuatl
  'Itzel', 'Xóchitl', 'Yaotl', 'Citlali', 'Cuauhtli', 'Ehecatl', 'Metztli', 'Nelli', 'Olin', 'Quetzal',
  'Tlanextli', 'Xipil', 'Yolotl', 'Zyanya', 'Atl', 'Calli', 'Eztli', 'Huitzil', 'Icnoyotl', 'Mictli',
  'Noxochi', 'Ocelotl', 'Patli', 'Tecolotl', 'Tochtli', 'Xilonen', 'Yaretzi', 'Zacatzin', 'Ameyal', 'Cuetzpal',
  // Árabe
  'Amira', 'Bashir', 'Farid', 'Hakim', 'Jamal', 'Karim', 'Malik', 'Nadia', 'Omar',
  'Rania', 'Salim', 'Tariq', 'Yasmin', 'Zainab', 'Adil', 'Dalia', 'Faisal', 'Ghada', 'Hassan',
  'Iman', 'Khalil', 'Leila', 'Mariam', 'Nasser', 'Rami', 'Samira', 'Youssef', 'Zayd', 'Nura', 'Hind',
  // Nórdica
  'Astrid', 'Bjorn', 'Dagny', 'Eirik', 'Freya', 'Gunnar', 'Haldor', 'Ingrid', 'Jorunn', 'Knut',
  'Leif', 'Maren', 'Nils', 'Ragnar', 'Sigrid', 'Torsten', 'Ulf', 'Vigdis', 'Ylva', 'Birger',
  'Solveig', 'Tove', 'Halvar', 'Runa', 'Sturla', 'Eydis', 'Kari', 'Snorri', 'Thora', 'Vidar',
  // Eslava
  'Anya', 'Bogdan', 'Danica', 'Dmitri', 'Fyodor', 'Galina', 'Ivan', 'Jelena', 'Kazimir',
  'Mila', 'Nikolai', 'Oleg', 'Pavel', 'Radka', 'Sasha', 'Vadim', 'Vera', 'Yuri',
  'Zoya', 'Branka', 'Dusan', 'Miro', 'Nadya', 'Petr', 'Rurik', 'Sveta', 'Zlata', 'Mitya', 'Vesna', 'Milo',
  // Africana
  'Abebe', 'Adaeze', 'Chidi', 'Desta', 'Esi', 'Femi', 'Hadiya', 'Imani', 'Jomo',
  'Kofi', 'Lindiwe', 'Makena', 'Nia', 'Ochieng', 'Rudo', 'Sefu', 'Tafari', 'Thandi', 'Uzoma',
  'Zuri', 'Ayo', 'Binta', 'Diallo', 'Ekon', 'Folami', 'Kwame', 'Naledi', 'Zola', 'Simphiwe', 'Mosi',
  // Inventada
  'Avel', 'Bruma', 'Cerin', 'Dovo', 'Enno', 'Fael', 'Girel', 'Iro', 'Kiro', 'Liria',
  'Mavo', 'Nere', 'Piral', 'Quen', 'Rilo', 'Tavi', 'Ulmo', 'Varo', 'Xilo', 'Ysol',
  'Zepo', 'Alar', 'Borel', 'Darel', 'Eron', 'Fira', 'Galdo', 'Hira', 'Jaro', 'Lumo',
];

function key(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function pickNames(rng: Rng, n: number, used: Iterable<string> = []): string[] {
  const count = Math.max(0, Math.trunc(n));
  if (count === 0) return [];
  const taken = new Set<string>();
  for (const name of used) {
    if (typeof name === 'string') taken.add(key(name));
  }
  const pool = NAMES.filter((name) => !taken.has(key(name)));
  const out: string[] = [];
  while (out.length < count && pool.length > 0) {
    const index = Math.min(pool.length - 1, Math.max(0, rng.die(pool.length) - 1));
    out.push(pool.splice(index, 1)[0]!);
  }
  return out;
}
