import type { CSSProperties, ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import type { CardDef, Domain } from '../../shared/types.ts';
import { DOMINIOS, NOMBRE_TIPO_CARTA } from '../labels.ts';
import { Texto } from './Texto.tsx';
import './Carta.css';

type CartaDatos = Pick<CardDef, 'name' | 'nameEn' | 'domain' | 'level' | 'recall' | 'type'> & {
  text?: string;
  feature?: { text?: string };
};

export interface CartaProps {
  carta?: CartaDatos;
  nombre?: string;
  nombreEn?: string;
  dominio?: Domain;
  nivel?: number;
  recuperar?: number;
  tipo?: CardDef['type'];
  texto?: string;
  acciones?: ReactNode;
  className?: string;
}

export function Carta({
  carta,
  nombre,
  nombreEn,
  dominio,
  nivel,
  recuperar,
  tipo,
  texto,
  acciones,
  className = '',
}: CartaProps) {
  const nombreFinal = nombre ?? carta?.name ?? 'Carta';
  const nombreEnFinal = nombreEn ?? carta?.nameEn ?? '';
  const dominioFinal: Domain = dominio ?? carta?.domain ?? 'valor';
  const nivelFinal = nivel ?? carta?.level ?? 1;
  const recuperarFinal = recuperar ?? carta?.recall ?? 0;
  const tipoFinal = tipo ?? carta?.type ?? 'ability';
  const textoFinal = texto ?? carta?.text ?? carta?.feature?.text ?? '';
  const info = DOMINIOS[dominioFinal] ?? {
    nombre: 'Otro',
    color: 'var(--linea-fuerte)',
    icono: Sparkles,
  };
  const Icono = info.icono;
  const accionesFinal = acciones;

  return (
    <article
      className={`carta papel${className ? ` ${className}` : ''}`}
      style={{ '--dominio-color': info.color } as CSSProperties}
    >
      <div className="carta__banda">
        <span className="carta__dominio">
          <Icono size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{info.nombre}</span>
        </span>
        <span className="carta__datos">
          Nivel {nivelFinal}, costo de recuperar {recuperarFinal}
        </span>
      </div>
      <div className="carta__cuerpo">
        <Icono className="carta__marca" size={128} strokeWidth={1.75} aria-hidden="true" />
        <h3 className="carta__nombre">
          {nombreFinal}
          {nombreEnFinal && nombreEnFinal !== nombreFinal ? (
            <span className="carta__nombre-en">{nombreEnFinal}</span>
          ) : null}
        </h3>
        <p className="carta__tipo">{NOMBRE_TIPO_CARTA[tipoFinal] ?? 'Carta'}</p>
        <div className="carta__texto">
          <Texto texto={textoFinal} />
        </div>
        {accionesFinal ? <div className="carta__acciones">{accionesFinal}</div> : null}
      </div>
    </article>
  );
}
