import { LoaderCircle } from 'lucide-react';
import './Cargando.css';

export interface CargandoProps {
  texto?: string;
}

export function Cargando({ texto = 'Cargando…' }: CargandoProps) {
  return (
    <div className="cargando" role="status" aria-live="polite">
      <LoaderCircle className="cargando__giro" size={20} strokeWidth={1.75} aria-hidden="true" />
      <span className="cargando__texto">{texto}</span>
    </div>
  );
}
