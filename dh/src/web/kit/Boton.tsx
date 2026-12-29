import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { LoaderCircle } from 'lucide-react';
import './Boton.css';

export type VarianteBoton = 'principal' | 'secundario' | 'discreto' | 'peligro';

export interface BotonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBoton;
  busy?: boolean | string;
  icono?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Boton({
  variante = 'secundario',
  busy = false,
  icono,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}: BotonProps) {
  const ocupado = Boolean(busy);
  const texto = typeof busy === 'string' && busy.length > 0 ? busy : children;
  const iconoVisible = icono;

  return (
    <button
      type={type}
      className={`boton boton--${variante}${className ? ` ${className}` : ''}`}
      disabled={disabled || ocupado}
      aria-busy={ocupado || undefined}
      {...props}
    >
      {ocupado ? (
        <LoaderCircle className="boton__cargando" size={20} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        iconoVisible
      )}
      <span className="boton__texto">{texto}</span>
    </button>
  );
}
