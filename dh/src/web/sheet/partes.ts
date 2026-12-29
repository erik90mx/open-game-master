// Piezas derivadas para mostrar una hoja de personaje sin recalcular reglas.
import type { Character, CharacterView, SheetFeature } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { NOMBRE_RASGO } from '../labels.ts';
import { retratosDe } from '../store/content.ts';

export interface GrupoRasgos {
  clave: 'clase' | 'subclase' | 'ascendencia' | 'comunidad' | 'otros';
  titulo: string;
  rasgos: SheetFeature[];
}

export function agruparRasgos(features: SheetFeature[]): GrupoRasgos[] {
  const clase: SheetFeature[] = [];
  const subclase: SheetFeature[] = [];
  const ascendencia: SheetFeature[] = [];
  const comunidad: SheetFeature[] = [];
  const otros: SheetFeature[] = [];
  for (const feature of features) {
    switch (feature.origin) {
      case 'class':
      case 'hope':
        clase.push(feature);
        break;
      case 'subclass':
        subclase.push(feature);
        break;
      case 'ancestry':
        ascendencia.push(feature);
        break;
      case 'community':
        comunidad.push(feature);
        break;
      default:
        otros.push(feature);
    }
  }
  const grupos: GrupoRasgos[] = [
    { clave: 'clase', titulo: 'Rasgos de clase', rasgos: clase },
    { clave: 'subclase', titulo: 'Subclase', rasgos: subclase },
    { clave: 'ascendencia', titulo: 'Ascendencia', rasgos: ascendencia },
    { clave: 'comunidad', titulo: 'Comunidad', rasgos: comunidad },
    { clave: 'otros', titulo: 'Equipo y otros', rasgos: otros },
  ];
  return grupos.filter((grupo) => grupo.rasgos.length > 0);
}

function nombreClaseConIngles(cls: { name: string; nameEn?: string } | undefined): string | null {
  if (!cls) return null;
  return cls.nameEn && cls.nameEn !== cls.name ? `${cls.name} (${cls.nameEn})` : cls.name;
}

export function lineaPersonaje(view: CharacterView, ix: ContentIndex): string {
  const ch = view.character;
  const cls = ix.cls(ch.classId);
  const sub = ix.subclass(ch.subclassId);
  const partes: string[] = [];
  const nombreClase = nombreClaseConIngles(cls);
  if (nombreClase) partes.push(nombreClase);
  if (ch.multiclass) {
    const extra = ix.cls(ch.multiclass.classId);
    const nombreExtra = nombreClaseConIngles(extra);
    if (nombreExtra) partes.push(nombreExtra);
  }
  if (sub) partes.push(sub.name);
  partes.push(`nivel ${ch.level}`);
  return partes.join(', ');
}

export function retratoDePersonaje(ch: Character): string | null {
  return ch.portrait || retratosDe(ch.classId)[0] || null;
}

export function firmar(valor: number): string {
  if (valor > 0) return `+${valor}`;
  if (valor < 0) return `−${Math.abs(valor)}`;
  return '0';
}

export function textoDesglose(partes: { label: string; value: number }[]): string {
  if (partes.length === 0) return 'Sin desglose.';
  return partes.map((parte) => `${parte.label} ${firmar(parte.value)}`).join(', ');
}

export function textoAtaqueRasgo(attack: { trait: keyof typeof NOMBRE_RASGO; bonus: number; parts: { label: string; value: number }[] }): string {
  const piezas = attack.parts.map((part) => `${part.label} ${firmar(part.value)}`).join(', ');
  if (piezas) return `${NOMBRE_RASGO[attack.trait]} ${firmar(attack.bonus)} (${piezas})`;
  return `${NOMBRE_RASGO[attack.trait]} ${firmar(attack.bonus)}`;
}

export function galeriaDeRetratos(ch: Character): string[] {
  const lista = [
    ...retratosDe(ch.classId),
    ...retratosDe(ch.ancestryId),
    ...(ch.ancestryMixId ? retratosDe(ch.ancestryMixId) : []),
  ];
  return [...new Set(lista)];
}

export function textoOro(ch: Character): string {
  const { handfuls, bags, chests } = ch.gold;
  const piezas: string[] = [];
  if (handfuls > 0) piezas.push(`${handfuls} ${handfuls === 1 ? 'puñado' : 'puñados'}`);
  if (bags > 0) piezas.push(`${bags} ${bags === 1 ? 'bolsa' : 'bolsas'}`);
  if (chests > 0) piezas.push(`${chests} ${chests === 1 ? 'cofre' : 'cofres'}`);
  if (piezas.length === 0) return 'Sin oro';
  const lista = piezas.length === 1 ? piezas[0]! : `${piezas.slice(0, -1).join(', ')} y ${piezas.at(-1)}`;
  return `${lista} de oro`;
}

export function etiquetaTipoRasgo(form: SheetFeature['feature']['form']): string {
  if (form === 'action') return 'Acción';
  if (form === 'reaction') return 'Reacción';
  return 'Pasiva';
}
