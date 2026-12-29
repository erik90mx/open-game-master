import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import './Opciones.css';

export interface Opcion<T extends string = string> {
  valor: T;
  etiqueta: ReactNode;
  descripcion?: ReactNode;
  icono?: ReactNode;
  imagen?: string;
  deshabilitada?: boolean;
}

export interface OpcionesProps<T extends string = string> {
  nombre?: string;
  opciones: Opcion<T>[];
  valor?: T;
  valorInicial?: T;
  onChange?: (valor: T) => void;
  className?: string;
  columnas?: 1 | 2 | 3;
}

export function Opciones<T extends string = string>({
  nombre,
  opciones,
  valor,
  valorInicial,
  onChange,
  className = '',
  columnas = 1,
}: OpcionesProps<T>) {
  const idGenerado = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const nombreFinal = nombre ?? `opciones-${idGenerado}`;
  const controlado = valor !== undefined;
  const [interno, setInterno] = useState<T | undefined>(valorInicial);
  const actual = controlado ? valor : interno;

  return (
    <div
      className={`opciones opciones--columnas-${columnas}${className ? ` ${className}` : ''}`}
      role="radiogroup"
    >
      {opciones.map((opcion, indice) => {
        const valorOpcion = opcion.valor;
        const etiqueta = opcion.etiqueta;
        const descripcion = opcion.descripcion;
        const icono = opcion.icono;
        const deshabilitada = Boolean(opcion.deshabilitada);
        const seleccionada = actual === valorOpcion;
        return (
          <label
            key={`${valorOpcion}-${indice}`}
            className={`opciones__opcion${seleccionada ? ' opciones__opcion--activa' : ''}${deshabilitada ? ' opciones__opcion--deshabilitada' : ''}`}
          >
            <input
              className="opciones__radio"
              type="radio"
              name={nombreFinal}
              value={valorOpcion}
              checked={seleccionada}
              disabled={deshabilitada}
              onChange={() => {
                if (!controlado) setInterno(valorOpcion);
                onChange?.(valorOpcion);
              }}
            />
            {opcion.imagen ? <img className="opciones__imagen" src={opcion.imagen} alt="" loading="lazy" /> : null}
            <span className="opciones__contenido">
              <span className="opciones__cabecera">
                {icono ? <span className="opciones__icono">{icono}</span> : null}
                <span className="opciones__etiqueta">{etiqueta}</span>
              </span>
              {descripcion ? <span className="opciones__descripcion">{descripcion}</span> : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}
