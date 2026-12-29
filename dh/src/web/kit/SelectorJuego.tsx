import { Enlace } from '../router.ts';
import './SelectorJuego.css';

export type Juego = 'dnd' | 'dh';

export interface SelectorJuegoProps {
  actual?: Juego;
  onElegir?: (juego: Juego) => void;
  className?: string;
}

export function SelectorJuego({ actual = 'dh', onElegir, className = '' }: SelectorJuegoProps) {
  return (
    <nav className={`selector-juego${className ? ` ${className}` : ''}`} aria-label="Juego">
      <a
        className={`selector-juego__parte${actual === 'dnd' ? ' selector-juego__parte--activa' : ''}`}
        href="/"
        aria-current={actual === 'dnd' ? 'page' : undefined}
        onClick={(evento) => {
          if (actual === 'dnd') evento.preventDefault();
          onElegir?.('dnd');
        }}
      >
        5e
      </a>
      <Enlace
        to="/"
        className={`selector-juego__parte${actual === 'dh' ? ' selector-juego__parte--activa' : ''}`}
        aria-current={actual === 'dh' ? 'page' : undefined}
        onClick={(evento) => {
          if (actual === 'dh') evento.preventDefault();
          onElegir?.('dh');
        }}
      >
        DH
      </Enlace>
    </nav>
  );
}
