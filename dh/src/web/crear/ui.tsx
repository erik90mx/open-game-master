import type { ReactNode } from 'react';
import type { DraftIssue } from '../../engine/build.ts';
import './crear.css';

export interface ErrorCampoProps {
  field: string;
  errores: DraftIssue[];
  className?: string;
}

export function ErrorCampo({ field, errores, className = '' }: ErrorCampoProps) {
  const propios = errores.filter((error) => error.field === field);
  if (propios.length === 0) return null;
  return (
    <div className={`crear__error${className ? ` ${className}` : ''}`} role="alert">
      {propios.map((error, indice) => (
        <p key={`${error.field}-${indice}`}>{error.message}</p>
      ))}
    </div>
  );
}

export function primerError(errores: DraftIssue[], field: string): string | undefined {
  return errores.find((error) => error.field === field)?.message;
}

export interface BloqueProps {
  titulo: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Bloque({ titulo, children, className = '' }: BloqueProps) {
  return (
    <section className={`crear__bloque${className ? ` ${className}` : ''}`}>
      {titulo ? <h3 className="crear__bloque-titulo">{titulo}</h3> : null}
      {children}
    </section>
  );
}
