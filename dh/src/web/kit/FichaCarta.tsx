import type { CSSProperties, ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import type { CardDef, Domain } from '../../shared/types.ts';
import { DOMINIOS } from '../labels.ts';
import './FichaCarta.css';

type FichaDatos = Pick<CardDef, 'name' | 'domain'>;

export interface FichaCartaProps {
  carta?: FichaDatos;
  nombre?: string;
  dominio?: Domain;
  icono?: ReactNode;
  alTocar?: () => void;
  activa?: boolean;
  deshabilitada?: boolean;
  titulo?: string;
  className?: string;
}

export function FichaCarta({
  carta,
  nombre,
  dominio,
  icono,
  alTocar,
  activa = false,
  deshabilitada = false,
  titulo,
  className = '',
}: FichaCartaProps) {
  const nombreFinal = nombre ?? carta?.name ?? 'Carta';
  const dominioFinal: Domain = dominio ?? carta?.domain ?? 'valor';
  const info = DOMINIOS[dominioFinal] ?? {
    nombre: 'Otro',
    color: 'var(--linea-fuerte)',
    icono: Sparkles,
  };
  const Icono = info.icono;
  const contenidoIcono = icono ?? <Icono size={20} strokeWidth={1.75} aria-hidden="true" />;

  return (
    <button
      type="button"
      className={`ficha-carta${activa ? ' ficha-carta--activa' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--dominio-color': info.color } as CSSProperties}
      onClick={alTocar}
      disabled={deshabilitada}
      title={titulo ?? nombreFinal}
      aria-pressed={activa || undefined}
    >
      <span className="ficha-carta__banda" aria-hidden="true" />
      <span className="ficha-carta__icono">{contenidoIcono}</span>
      <span className="ficha-carta__nombre">{nombreFinal}</span>
    </button>
  );
}
