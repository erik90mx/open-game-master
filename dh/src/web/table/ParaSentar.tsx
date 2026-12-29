import { useEffect, useRef, useState } from 'react';
import type { CharacterView } from '../../shared/types.ts';
import { ApiError, getCampaigns, getCharacters, seatCharacter } from '../api.ts';
import { retratoDe } from '../store/content.ts';
import { useMesa } from '../store/mesa.tsx';
import { Boton } from '../kit/Boton.tsx';
import { Retrato } from '../kit/Retrato.tsx';
import { avisar } from '../kit/Avisos.tsx';
import './ParaSentar.css';

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo completar la acción. Revisa tu red e inténtalo de nuevo.';
}

export interface PersonajeParaSentar {
  entrada: CharacterView;
  juegaEn: string | null;
}

/** Los que se pueden sentar aquí: primero los libres y después los de otra partida. */
export function paraSentar(
  personajes: CharacterView[],
  titulos: Map<string, string>,
  idMesa: string,
): PersonajeParaSentar[] {
  const libres: PersonajeParaSentar[] = [];
  const ocupados: PersonajeParaSentar[] = [];
  for (const entrada of personajes) {
    const personaje = entrada.character;
    if (personaje.status === 'dead' || personaje.status === 'retired') continue;
    if (personaje.campaignId === idMesa) continue;
    if (personaje.campaignId === null) {
      libres.push({ entrada, juegaEn: null });
    } else {
      const titulo = titulos.get(personaje.campaignId)?.trim();
      ocupados.push({ entrada, juegaEn: titulo ? titulo : 'otra partida' });
    }
  }
  return [...libres, ...ocupados];
}

export interface ParaSentarProps {
  /** Ya hay alguien sentado en la mesa: el botón de los libres dice «Cambiar». */
  yaSentado?: boolean;
}

export function ParaSentar({ yaSentado = false }: ParaSentarProps) {
  const { view, ix, narrating } = useMesa();
  const idMesa = view?.id ?? null;
  const [personajes, setPersonajes] = useState<CharacterView[] | null>(null);
  const [titulos, setTitulos] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [sentandoId, setSentandoId] = useState<string | null>(null);
  const sentandoRef = useRef(false);

  useEffect(() => {
    if (!idMesa) return undefined;
    let vivo = true;
    Promise.all([
      getCharacters(),
      Promise.resolve()
        .then(() => getCampaigns())
        .catch(() => []),
    ])
      .then(([lista, campanas]) => {
        if (!vivo) return;
        setPersonajes(lista);
        setTitulos(new Map(campanas.map((campana) => [campana.id, campana.title])));
        setError(null);
      })
      .catch((fallo: unknown) => {
        if (vivo) setError(mensajeDeError(fallo));
      });
    return () => {
      vivo = false;
    };
  }, [idMesa, recarga, view?.version]);

  if (!view) return null;
  const filas = personajes ? paraSentar(personajes, titulos, view.id) : [];

  const sentar = async (entrada: CharacterView, juegaEn: string | null): Promise<void> => {
    if (sentandoRef.current) return;
    sentandoRef.current = true;
    setSentandoId(entrada.character.id);
    try {
      if (juegaEn) {
        await seatCharacter(view.id, { characterId: entrada.character.id, copy: true });
        avisar(`Entra una copia de ${entrada.character.name}. El original sigue en «${juegaEn}».`, {
          tono: 'exito',
        });
      } else {
        await seatCharacter(view.id, entrada.character.id);
      }
      setRecarga((valor) => valor + 1);
    } catch (fallo) {
      avisar(mensajeDeError(fallo), { tono: 'error' });
    } finally {
      sentandoRef.current = false;
      setSentandoId(null);
    }
  };

  if (error) {
    return (
      <div className="elegir__aviso" role="alert">
        <p>{error}</p>
        <Boton
          variante="secundario"
          onClick={() => {
            setError(null);
            setRecarga((valor) => valor + 1);
          }}
        >
          Reintentar
        </Boton>
      </div>
    );
  }

  if (personajes === null) {
    return <p className="elegir__nota">Cargando tus personajes…</p>;
  }

  if (filas.length === 0) {
    if (yaSentado) return null;
    return (
      <p className="elegir__nota">
        No tienes personajes para sentar. Crea uno para entrar a la mesa.
      </p>
    );
  }

  return (
    <ul className="elegir__lista">
      {filas.map(({ entrada, juegaEn }) => {
        const personaje = entrada.character;
        const clase = ix?.cls(personaje.classId)?.name ?? null;
        const ocupado = juegaEn !== null;
        return (
          <li key={personaje.id} className="elegir__fila">
            <Retrato
              src={retratoDe(personaje)}
              nombre={personaje.name}
              alt={`Retrato de ${personaje.name}`}
              tam={44}
            />
            <div className="elegir__info">
              <p className="elegir__nombre">{personaje.name}</p>
              <p className="elegir__datos">
                {clase ? `${clase}, ` : ''}nivel {personaje.level}
              </p>
              {ocupado ? <p className="elegir__datos">Juega en «{juegaEn}»</p> : null}
            </div>
            <Boton
              variante="secundario"
              busy={sentandoId === personaje.id ? 'Sentando…' : false}
              disabled={narrating || sentandoId !== null}
              onClick={() => void sentar(entrada, juegaEn)}
            >
              {ocupado ? 'Usar una copia' : yaSentado ? 'Cambiar' : 'Sentar'}
            </Boton>
          </li>
        );
      })}
    </ul>
  );
}

export default ParaSentar;
