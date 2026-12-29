import type { ReactNode } from 'react';
import { Texto } from './Texto.tsx';
import './Vacio.css';

export interface VacioProps {
  titulo?: string;
  children?: ReactNode;
  icono?: ReactNode;
  accion?: ReactNode;
  className?: string;
}

export function Vacio({ titulo, children, icono, accion, className = '' }: VacioProps) {
  return (
    <section className={`vacio${className ? ` ${className}` : ''}`}>
      {icono ? <div className="vacio__icono">{icono}</div> : null}
      {titulo ? <h2 className="vacio__titulo">{titulo}</h2> : null}
      {children ? (
        <div className="vacio__texto">
          {typeof children === 'string' ? <Texto texto={children} /> : children}
        </div>
      ) : null}
      {accion ? <div className="vacio__accion">{accion}</div> : null}
    </section>
  );
}
