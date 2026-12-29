import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import type { CharacterView } from '../../shared/types.ts';
import { Enlace } from '../router.ts';
import { recursosDe } from '../recursos.ts';
import { useMesa } from '../store/mesa.tsx';
import { Casillas } from '../kit/Casillas.tsx';
import { Hoja } from '../kit/Hoja.tsx';
import { HojaPersonaje } from '../sheet/HojaPersonaje.tsx';
import { ParaSentar } from './ParaSentar.tsx';
import './FranjaPersonaje.css';

export interface ElegirPersonajeProps {
  caido?: CharacterView | null;
}

function notaDeCaido(caido: CharacterView): string {
  const personaje = caido.character;
  const inicio =
    personaje.status === 'retired'
      ? `${personaje.name} terminó su historia.`
      : `${personaje.name} murió.`;
  return `${inicio} Trae a otro personaje para seguir: entra en nivel ${personaje.level} y el DJ lo suma a la historia.`;
}

export function ElegirPersonaje({ caido = null }: ElegirPersonajeProps = {}) {
  const { view } = useMesa();
  if (!view) return null;

  return (
    <section className="elegir" aria-label="Elegir personaje">
      <div className="elegir__cabecera">
        <h2 className="elegir__titulo">
          {caido ? 'Elige con quién sigues' : 'Elige con quién juegas'}
        </h2>
        <Enlace
          to={`/personajes/nuevo?partida=${encodeURIComponent(view.id)}`}
          className="boton boton--secundario elegir__crear"
        >
          <UserPlus size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>Crear personaje</span>
        </Enlace>
      </div>
      {caido ? <p className="elegir__nota">{notaDeCaido(caido)}</p> : null}
      <ParaSentar />
    </section>
  );
}

export function FranjaPersonaje() {
  const { mine } = useMesa();
  const [abierto, setAbierto] = useState(false);

  if (!mine) return null;
  const { character } = mine;
  const condiciones = character.conditions ?? [];
  const nivelPendiente = character.level + (character.levelsPending ?? 0);

  return (
    <>
      <section className="franja" aria-label="Recursos del personaje">
        <button
          type="button"
          className="franja__boton"
          onClick={() => setAbierto(true)}
          aria-label={`Abrir hoja de ${character.name}`}
        >
          {character.levelsPending > 0 || condiciones.length > 0 ? (
            <span className="franja__estado">
              {character.levelsPending > 0 ? (
                <span className="franja__nivel">Sube a nivel {nivelPendiente}</span>
              ) : null}
              {condiciones.map((condicion) => (
                <span key={condicion.id} className="franja__condicion" title={condicion.until || condicion.name}>
                  {condicion.name}
                </span>
              ))}
            </span>
          ) : null}
          <span className="franja__recursos">
            {recursosDe(mine).map(({ res, etiqueta, ...casillas }) =>
              res === 'armor' && casillas.total === 0 ? null : (
                <span key={res} className="franja__recurso" title={etiqueta}>
                  <Casillas {...casillas} compacta />
                </span>
              ),
            )}
          </span>
        </button>
      </section>
      <Hoja abierto={abierto} onCerrar={() => setAbierto(false)} titulo="Hoja de personaje">
        <HojaPersonaje view={mine} mesa />
      </Hoja>
    </>
  );
}

export default FranjaPersonaje;
