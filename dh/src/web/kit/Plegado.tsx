import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import './Plegado.css';

export interface PlegadoProps {
  titulo: ReactNode;
  children: ReactNode;
  abierto?: boolean;
  onCambio?: (abierto: boolean) => void;
  className?: string;
}

export function Plegado({ titulo, children, abierto, onCambio, className = '' }: PlegadoProps) {
  const [interno, setInterno] = useState<boolean>(abierto ?? false);
  const estaAbierto = abierto ?? interno;

  return (
    <details
      className={`plegado${className ? ` ${className}` : ''}`}
      open={estaAbierto}
      onToggle={(evento) => {
        const estaAbierto = evento.currentTarget.open;
        if (abierto === undefined) setInterno(estaAbierto);
        onCambio?.(estaAbierto);
      }}
    >
      <summary className="plegado__resumen">
        <span className="plegado__titulo">{titulo}</span>
        <ChevronDown className="plegado__flecha" size={20} strokeWidth={1.75} aria-hidden="true" />
      </summary>
      <div className="plegado__cuerpo">{children}</div>
    </details>
  );
}
