// Puerto de las piezas de equipo del motor: la mesa usa sus filas propias
// (clave, etiqueta, lugar y movimiento) en lugar del equipo de 5e.
import type { IconRef } from '@/lib/icons';
import type { GearPlace, GearRow } from '../engine/gear.ts';

export interface FilaEquipo {
  name: string;
  etiqueta: string;
  equipped: boolean;
  lugar: GearPlace;
  dibujo: IconRef;
  bloqueo: string | null;
  coste: 0 | 1;
  soltable: boolean;
  detalle: string;
  texto: string;
  fila: GearRow;
}

export type WearSlot =
  | 'armor'
  | 'shield'
  | 'cloak'
  | 'head'
  | 'feet'
  | 'hands'
  | 'wrists'
  | 'neck'
  | 'waist'
  | 'ring'
  | 'eyes'
  | 'robe';

type ConEtiqueta = Pick<FilaEquipo, 'name'> & { etiqueta?: string };
type ConDibujo = { dibujo?: IconRef };
type ConLugar = Pick<FilaEquipo, 'lugar'>;
type ConFila = Pick<FilaEquipo, 'fila'>;
type ConBloqueo = Pick<FilaEquipo, 'bloqueo'>;
type ConEquipado = { equipped?: boolean };

export function carriedItemLabel(item: ConEtiqueta, _locale?: unknown): string {
  return item.etiqueta ?? item.name;
}

export function inventoryItemIcon(item: ConDibujo): IconRef {
  return item.dibujo ?? { kind: 'glyph', key: 'item-gear' };
}

export function itemCategory(_item?: unknown): 'gear' {
  return 'gear';
}

export function itemToneStyle(_category?: unknown, _surface?: unknown): Record<string, string> {
  return {};
}

export function gearWornState(item: ConEquipado, _equipment?: unknown, _armor?: unknown): { worn: boolean; idle: null } {
  return { worn: Boolean(item.equipped), idle: null };
}

export function isWornGear(item: ConLugar): boolean {
  return item.lugar !== null;
}

export function isAttunable(item: ConLugar): boolean {
  return item.lugar === null;
}

export function isWeaponRow(item: ConFila): boolean {
  return item.fila.kind === 'weapon';
}

export function wearLock(item: ConBloqueo, _when?: unknown): string | null {
  return item.bloqueo;
}

export function wearableGear(equipment: FilaEquipo[]): FilaEquipo[] {
  return equipment;
}

export function hasItemTag(_item?: unknown, _tag?: unknown): boolean {
  return false;
}

export function isTack(_item?: unknown): boolean {
  return false;
}

export function rowIsOn(item: ConEquipado, _equipment?: unknown): boolean {
  return Boolean(item.equipped);
}

export function wearSlotOf(item: ConLugar): WearSlot | null {
  const lugar = item.lugar;
  if (lugar === null || lugar === 'held') return null;
  return lugar;
}
