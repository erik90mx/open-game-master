import { useState } from 'react';
import './Retrato.css';

export interface RetratoProps {
  src?: string | null;
  nombre?: string;
  alt?: string;
  tam?: number;
  className?: string;
}

export function Retrato({ src, nombre, alt, tam = 40, className = '' }: RetratoProps) {
  const [falloDe, setFalloDe] = useState<string | null>(null);
  const texto = nombre ?? '';
  const etiqueta = alt ?? texto;
  const inicial = texto.trim().charAt(0).toUpperCase() || '?';
  const fallo = Boolean(src) && falloDe === src;
  const estilo = { width: tam, height: tam };

  if (src && !fallo) {
    return (
      <img
        className={`retrato retrato--imagen${className ? ` ${className}` : ''}`}
        src={src}
        alt={etiqueta}
        style={estilo}
        loading="lazy"
        onError={() => setFalloDe(src)}
      />
    );
  }

  return (
    <span
      className={`retrato retrato--inicial${className ? ` ${className}` : ''}`}
      style={estilo}
      role="img"
      aria-label={etiqueta || texto || 'Retrato'}
    >
      <span className="retrato__letra" aria-hidden="true">
        {inicial}
      </span>
    </span>
  );
}
