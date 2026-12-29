// Nombres en español de todo lo que el motor llama en inglés.
import {
  BookOpen,
  Bone,
  Eye,
  Flame,
  HeartHandshake,
  Leaf,
  Moon,
  Sparkles,
  Sun,
  Sword,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Domain } from '../shared/types.ts';
import {
  EJEMPLOS_RASGO,
  NOMBRE_DANO,
  NOMBRE_DISTANCIA,
  NOMBRE_DOMINIO,
  NOMBRE_RANGO,
  NOMBRE_RASGO,
  NOMBRE_RESULTADO,
  NOMBRE_TIPO_ADVERSARIO,
  NOMBRE_TIPO_CARTA,
  NOMBRE_TIPO_ENTORNO,
} from '../shared/nombres.ts';

export {
  EJEMPLOS_RASGO,
  NOMBRE_DANO,
  NOMBRE_DISTANCIA,
  NOMBRE_DOMINIO,
  NOMBRE_RANGO,
  NOMBRE_RASGO,
  NOMBRE_RESULTADO,
  NOMBRE_TIPO_ADVERSARIO,
  NOMBRE_TIPO_CARTA,
  NOMBRE_TIPO_ENTORNO,
};

export interface InfoDominio {
  nombre: string;
  color: string;
  icono: LucideIcon;
}

export const DOMINIOS: Record<Domain, InfoDominio> = {
  arcana: { nombre: NOMBRE_DOMINIO.arcana, color: 'var(--dominio-arcana)', icono: Sparkles },
  blade: { nombre: NOMBRE_DOMINIO.blade, color: 'var(--dominio-blade)', icono: Sword },
  bone: { nombre: NOMBRE_DOMINIO.bone, color: 'var(--dominio-bone)', icono: Bone },
  codex: { nombre: NOMBRE_DOMINIO.codex, color: 'var(--dominio-codex)', icono: BookOpen },
  dread: { nombre: NOMBRE_DOMINIO.dread, color: 'var(--dominio-dread)', icono: Eye },
  grace: { nombre: NOMBRE_DOMINIO.grace, color: 'var(--dominio-grace)', icono: HeartHandshake },
  midnight: { nombre: NOMBRE_DOMINIO.midnight, color: 'var(--dominio-midnight)', icono: Moon },
  sage: { nombre: NOMBRE_DOMINIO.sage, color: 'var(--dominio-sage)', icono: Leaf },
  splendor: { nombre: NOMBRE_DOMINIO.splendor, color: 'var(--dominio-splendor)', icono: Sun },
  valor: { nombre: NOMBRE_DOMINIO.valor, color: 'var(--dominio-valor)', icono: Flame },
};

export const COLOR_DOMINIO: Record<Domain, string> = {
  arcana: DOMINIOS.arcana.color,
  blade: DOMINIOS.blade.color,
  bone: DOMINIOS.bone.color,
  codex: DOMINIOS.codex.color,
  dread: DOMINIOS.dread.color,
  grace: DOMINIOS.grace.color,
  midnight: DOMINIOS.midnight.color,
  sage: DOMINIOS.sage.color,
  splendor: DOMINIOS.splendor.color,
  valor: DOMINIOS.valor.color,
};

export const ICONO_DOMINIO: Record<Domain, LucideIcon> = {
  arcana: DOMINIOS.arcana.icono,
  blade: DOMINIOS.blade.icono,
  bone: DOMINIOS.bone.icono,
  codex: DOMINIOS.codex.icono,
  dread: DOMINIOS.dread.icono,
  grace: DOMINIOS.grace.icono,
  midnight: DOMINIOS.midnight.icono,
  sage: DOMINIOS.sage.icono,
  splendor: DOMINIOS.splendor.icono,
  valor: DOMINIOS.valor.icono,
};
