import { useId, useState } from 'react';
import type { ChangeEvent } from 'react';
import './Campo.css';

export interface CampoProps {
  id?: string;
  etiqueta: string;
  ayuda?: string;
  error?: string;
  contador?: boolean;
  area?: boolean;
  multilinea?: boolean;
  tipo?: string;
  valor?: string;
  valorInicial?: string;
  onChange?: (evento: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  maxLength?: number;
  placeholder?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  filas?: number;
  autoComplete?: string;
  className?: string;
}

export function Campo({
  id,
  etiqueta,
  ayuda,
  error,
  contador = false,
  area = false,
  multilinea = false,
  tipo = 'text',
  valor,
  valorInicial,
  onChange,
  maxLength,
  placeholder,
  name,
  required = false,
  disabled = false,
  filas = 4,
  autoComplete,
  className = '',
}: CampoProps) {
  const idGenerado = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const idCampo = id ?? `campo-${idGenerado}`;
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined;
  const idError = error ? `${idCampo}-error` : undefined;
  const esArea = area || multilinea || tipo === 'area';
  const controlado = valor !== undefined;
  const [largoLibre, setLargoLibre] = useState(() => String(valor ?? valorInicial ?? '').length);
  const largo = controlado ? String(valor ?? '').length : largoLibre;
  const descritoPor = [idAyuda, idError].filter(Boolean).join(' ') || undefined;

  const cambiar = (evento: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (!controlado) setLargoLibre(evento.target.value.length);
    onChange?.(evento);
  };

  const propiedades = {
    id: idCampo,
    name,
    value: controlado ? valor : undefined,
    defaultValue: controlado ? undefined : valorInicial,
    onChange: cambiar,
    maxLength,
    placeholder,
    required,
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': descritoPor,
    className: 'campo__control',
  } as const;

  return (
    <div className={`campo${error ? ' campo--error' : ''}${className ? ` ${className}` : ''}`}>
      <div className="campo__fila">
        <label className="campo__etiqueta" htmlFor={idCampo}>
          {etiqueta}
          {required ? <span className="campo__requerido"> (obligatorio)</span> : null}
        </label>
        {contador ? (
          <span className="campo__contador" aria-live="polite">
            {largo}
            {maxLength ? `/${maxLength}` : ''}
          </span>
        ) : null}
      </div>
      {esArea ? (
        <textarea {...propiedades} rows={filas} />
      ) : (
        <input {...propiedades} type={tipo} autoComplete={autoComplete} />
      )}
      {ayuda ? (
        <p className="campo__ayuda" id={idAyuda}>
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p className="campo__error" id={idError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
