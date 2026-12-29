import type { ReactNode } from 'react';
import { Boton } from '../kit/Boton.tsx';
import './Datos.css';

export function CargandoPanel({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <p className="datos-estado" role="status">
      {texto}
    </p>
  );
}

export function ErrorPanel({
  mensaje,
  onReintentar,
}: {
  mensaje: string;
  onReintentar?: () => void;
}) {
  return (
    <div className="datos-error" role="alert">
      <p className="datos-error__texto">{mensaje}</p>
      {onReintentar ? (
        <Boton variante="secundario" onClick={onReintentar}>
          Reintentar
        </Boton>
      ) : null}
    </div>
  );
}

export function Abriendo() {
  return (
    <p className="datos-estado" role="status">
      Abriendo…
    </p>
  );
}

export function PanelMarco({
  children,
  className,
  titulo,
}: {
  children: ReactNode;
  className?: string;
  titulo?: string;
}) {
  return (
    <div className={`motor table-panel${className ? ` ${className}` : ''}`}>
      {titulo ? <h2 className="sr-only">{titulo}</h2> : null}
      {children}
    </div>
  );
}
