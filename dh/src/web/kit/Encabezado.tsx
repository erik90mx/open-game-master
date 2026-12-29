import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Enlace } from '../router.ts';
import { BosquePintado } from './BosquePintado.tsx';
import './Boton.css';
import './Encabezado.css';

export interface EncabezadoProps {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  acciones?: ReactNode;
  volver?: string | ReactNode;
  className?: string;
}

export function Encabezado({
  titulo,
  subtitulo,
  acciones,
  volver,
  className = '',
}: EncabezadoProps) {
  return (
    <header className={`encabezado${className ? ` ${className}` : ''}`}>
      <BosquePintado variante="franja" />
      <div className="encabezado__fila">
        {typeof volver === 'string' ? (
          <Enlace to={volver} className="boton-icono" aria-label="Volver">
            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
          </Enlace>
        ) : (
          volver
        )}
        <h1 className="encabezado__titulo" tabIndex={-1}>
          {titulo}
        </h1>
        <div className="encabezado__acciones">
          {acciones}
        </div>
      </div>
      {subtitulo ? <div className="encabezado__subtitulo">{subtitulo}</div> : null}
    </header>
  );
}
