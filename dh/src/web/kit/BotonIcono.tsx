import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { VarianteBoton } from './Boton.tsx';
import './Boton.css';

export interface BotonIconoProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  icono?: ReactNode;
  variante?: VarianteBoton;
  tamano?: number;
}

export function BotonIcono({
  label,
  icono,
  variante = 'discreto',
  tamano = 20,
  children,
  className = '',
  type = 'button',
  ...props
}: BotonIconoProps) {
  const contenido = icono ?? children;
  return (
    <button
      type={type}
      className={`boton-icono boton-icono--${variante}${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={props.title ?? label}
      style={{ width: Math.max(44, tamano + 24), height: Math.max(44, tamano + 24) }}
      {...props}
    >
      {contenido}
    </button>
  );
}
