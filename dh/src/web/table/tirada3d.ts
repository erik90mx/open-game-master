import { useSyncExternalStore } from 'react';
import type { OverlayRoll } from '@/app/campaigns/[campaignId]/DiceOverlay';
import type { StoredRoll } from '@/lib/db/rolls';
import type { DiceLook } from '@/lib/dice/dice-look';
import type { GmRollData, Message, RollData } from '../../shared/types.ts';

export const ESPERANZA: DiceLook = {
  face: '#f7cb5c',
  numbers: '#241a05',
  outline: '',
  texture: 'metal',
  material: 'plastic',
};

export const MIEDO: DiceLook = {
  face: '#5b34a8',
  numbers: '#f3eaff',
  outline: '',
  texture: 'stars',
  material: 'glass',
};

export const DJ: DiceLook = {
  face: '#e6dfca',
  numbers: '#3a1512',
  outline: '',
  texture: 'speckles',
  material: 'plastic',
};

function esDual(data: Message['data']): data is RollData {
  return Boolean(data && data.type === 'duality');
}

function esGm(data: Message['data']): data is GmRollData {
  return Boolean(data && data.type === 'gm');
}

export function tirada3d(mensaje: Message): OverlayRoll | null {
  if (mensaje.kind !== 'roll') return null;
  const data = mensaje.data;
  const base = {
    id: mensaje.id,
    kind: 'ability_check' as const,
    visibility: 'public' as const,
    attacker: null,
  };

  if (esDual(data)) {
    const terms: NonNullable<StoredRoll['breakdown']>['terms'] = [
      {
        kind: 'dice',
        sides: data.hopeDie,
        dice: [{ sides: data.hopeDie, value: data.hope, kept: true }],
      },
      {
        kind: 'dice',
        sides: data.fearDie,
        dice: [{ sides: data.fearDie, value: data.fear, kept: true }],
      },
    ];
    const looks: (DiceLook | null)[] = [ESPERANZA, MIEDO];
    if (data.extra) {
      terms.push({
        kind: 'dice',
        sides: 6,
        dice: [{ sides: 6, value: data.extra.value, kept: true }],
      });
      looks.push(null);
    }
    return {
      roll: { ...base, total: data.total, breakdown: { terms } },
      source: 'digital',
      seq: mensaje.seq,
      looks,
    };
  }

  if (esGm(data)) {
    const terms: NonNullable<StoredRoll['breakdown']>['terms'] = [
      {
        kind: 'dice',
        sides: 20,
        dice: data.dice.map((value) => ({ sides: 20, value, kept: value === data.d20 })),
      },
    ];
    return {
      roll: { ...base, total: data.total, breakdown: { terms } },
      source: 'digital',
      seq: mensaje.seq,
      looks: data.dice.map(() => DJ),
    };
  }

  return null;
}

interface Vuelo {
  seq: number;
  timer: ReturnType<typeof setTimeout>;
}

const DURACION_VUELO_MS = 15_000;
const vuelos = new Map<string, Vuelo>();
const oyentes = new Set<() => void>();
const VACIO: ReadonlySet<string> = new Set();
let instantanea: ReadonlySet<string> = VACIO;

function avisar(): void {
  const siguiente = new Set(vuelos.keys());
  const igual =
    siguiente.size === instantanea.size && [...siguiente].every((id) => instantanea.has(id));
  if (!igual) {
    instantanea = siguiente.size === 0 ? VACIO : siguiente;
    for (const oyente of [...oyentes]) oyente();
  }
}

export function despegar(id: string, seq: number): void {
  const previo = vuelos.get(id);
  if (previo) clearTimeout(previo.timer);
  const timer = setTimeout(() => {
    const actual = vuelos.get(id);
    if (!actual || actual.timer !== timer) return;
    vuelos.delete(id);
    avisar();
  }, DURACION_VUELO_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
  vuelos.set(id, { seq, timer });
  avisar();
}

export function aterrizar(seq: number): void {
  let cambio = false;
  for (const [id, vuelo] of vuelos) {
    if (vuelo.seq <= seq) {
      clearTimeout(vuelo.timer);
      vuelos.delete(id);
      cambio = true;
    }
  }
  if (cambio) avisar();
}

export function enElAire(id: string): boolean {
  return vuelos.has(id);
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

function leer(): ReadonlySet<string> {
  return instantanea;
}

export function useEnElAire(): ReadonlySet<string> {
  return useSyncExternalStore(suscribir, leer, leer);
}
