import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Copy, MoreVertical, Plus, Trash2, Trophy, UserMinus, Users } from 'lucide-react';
import type { CharacterView } from '../../shared/types.ts';
import { ApiError, copyCharacter, deleteCharacter, getCampaigns, getCharacters } from '../api.ts';
import { Enlace } from '../router.ts';
import { retratoDe, useContent } from '../store/content.ts';
import { sacarPersonaje } from '../store/dejar.ts';
import { appConfirm } from '@/components/ui/ConfirmDialog';
import { Boton, Cargando, Encabezado, Retrato, Vacio, avisar } from '../kit/index.ts';
import './Personajes.css';

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudieron cargar tus personajes. Revisa tu red e inténtalo de nuevo.';
}

export default function Personajes() {
  const ix = useContent();
  const [personajes, setPersonajes] = useState<CharacterView[] | null>(null);
  const [campanas, setCampanas] = useState<Map<string, string>>(new Map());
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [menuAbierto, setMenuAbierto] = useState<string | null>(null);
  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const [duplicandoId, setDuplicandoId] = useState<string | null>(null);
  const [sacandoId, setSacandoId] = useState<string | null>(null);
  const borrandoRef = useRef(false);
  const duplicandoRef = useRef(false);
  const sacandoRef = useRef(false);

  useEffect(() => {
    let vivo = true;
    Promise.all([getCharacters(), getCampaigns().catch(() => [])])
      .then(([lista, campanasLista]) => {
        if (!vivo) return;
        setPersonajes(lista);
        setCampanas(new Map(campanasLista.map((campana) => [campana.id, campana.title])));
      })
      .catch((error: unknown) => {
        if (vivo) setErrorCarga(mensajeDeError(error));
      });
    return () => {
      vivo = false;
    };
  }, [recarga]);

  const crear = (
    <Enlace to="/personajes/nuevo" className="boton boton--principal personajes__crear">
      <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
      <span>Crear personaje</span>
    </Enlace>
  );

  const borrar = async (entrada: CharacterView): Promise<void> => {
    if (borrandoId || borrandoRef.current) return;
    borrandoRef.current = true;
    try {
      const confirmado = await appConfirm(`«${entrada.character.name}» se borra para siempre.`, {
        title: '¿Borrar personaje?',
        actionLabel: 'Borrar',
        tone: 'danger',
      });
      if (!confirmado) return;
      setBorrandoId(entrada.character.id);
      await deleteCharacter(entrada.character.id);
      setPersonajes((previos) =>
        previos ? previos.filter((item) => item.character.id !== entrada.character.id) : previos,
      );
      avisar('Personaje borrado.', { tono: 'exito' });
      setMenuAbierto(null);
    } catch (error) {
      avisar(mensajeDeError(error), { tono: 'error' });
    } finally {
      borrandoRef.current = false;
      setBorrandoId(null);
    }
  };

  const sacar = async (entrada: CharacterView): Promise<void> => {
    const campana = entrada.character.campaignId;
    if (!campana || sacandoRef.current) return;
    sacandoRef.current = true;
    try {
      const hecho = await sacarPersonaje(
        campana,
        entrada.character.name,
        () => setSacandoId(entrada.character.id),
      );
      if (hecho) {
        setRecarga((valor) => valor + 1);
        setMenuAbierto(null);
      }
    } finally {
      sacandoRef.current = false;
      setSacandoId(null);
    }
  };

  const duplicar = async (entrada: CharacterView): Promise<void> => {
    if (duplicandoRef.current) return;
    duplicandoRef.current = true;
    setDuplicandoId(entrada.character.id);
    try {
      await copyCharacter(entrada.character.id);
      setRecarga((valor) => valor + 1);
      avisar(`Listo: otra copia de ${entrada.character.name}. Cada una avanza por su cuenta.`, {
        tono: 'exito',
      });
      setMenuAbierto(null);
    } catch (error) {
      avisar(mensajeDeError(error), { tono: 'error' });
    } finally {
      duplicandoRef.current = false;
      setDuplicandoId(null);
    }
  };

  return (
    <div className="personajes">
      <div className="personajes__contenido">
        <Encabezado titulo="Personajes" volver="/" />

        {errorCarga && personajes === null ? (
          <section className="personajes__estado" role="alert">
            <p>{errorCarga}</p>
            <Boton
              variante="secundario"
              onClick={() => {
                setErrorCarga(null);
                setRecarga((valor) => valor + 1);
              }}
            >
              Reintentar
            </Boton>
          </section>
        ) : personajes === null ? (
          <Cargando texto="Cargando tus personajes…" />
        ) : personajes.length === 0 ? (
          <Vacio
            titulo="Todavía no tienes personajes"
            icono={<Users size={32} strokeWidth={1.75} />}
            accion={crear}
          >
            Cada héroe empieza con una clase, una ascendencia y una comunidad. Crea el primero para entrar a una
            partida.
          </Vacio>
        ) : (
          <>
            <div className="personajes__barra">
              <p className="personajes__cuenta">
                {personajes.length === 1 ? '1 personaje' : `${personajes.length} personajes`}
              </p>
              {crear}
            </div>

            <ul className="personajes__lista">
              {personajes.map((entrada) => {
                const personaje = entrada.character;
                const clase = ix?.cls(personaje.classId)?.name ?? 'Personaje';
                const partida = personaje.campaignId
                  ? campanas.get(personaje.campaignId) || 'En una partida'
                  : 'Sin partida';
                const tituloPartida = personaje.campaignId
                  ? campanas.get(personaje.campaignId) || null
                  : null;
                const lineaPartida =
                  personaje.status === 'dead'
                    ? tituloPartida
                      ? `Murió en «${tituloPartida}»`
                      : 'Murió'
                    : personaje.campaignId
                      ? `Partida: ${partida}`
                      : 'Sin partida';
                const pendientes = personaje.levelsPending ?? 0;
                return (
                  <li key={personaje.id} className="personajes__item">
                    <div className="personajes__fila">
                      <Enlace to={`/personajes/${personaje.id}`} className="personajes__principal">
                        <Retrato
                          src={retratoDe(personaje)}
                          nombre={personaje.name}
                          tam={56}
                          alt={`Retrato de ${personaje.name}`}
                        />
                        <div className="personajes__info">
                          <h2 className="personajes__nombre">{personaje.name}</h2>
                          <p className="personajes__datos">
                            {clase}, nivel {personaje.level}
                          </p>
                          <p className="personajes__datos">{lineaPartida}</p>
                        </div>
                        <ChevronRight className="personajes__flecha" size={20} strokeWidth={1.75} aria-hidden="true" />
                      </Enlace>
                      <details
                        className="personajes__menu"
                        open={menuAbierto === personaje.id}
                        onToggle={(evento) => {
                          const abierto = evento.currentTarget.open;
                          setMenuAbierto((actual) =>
                            abierto ? personaje.id : actual === personaje.id ? null : actual,
                          );
                        }}
                      >
                        <summary
                          className="personajes__menu-boton"
                          aria-label={`Opciones de ${personaje.name}`}
                        >
                          <MoreVertical size={20} strokeWidth={1.75} aria-hidden="true" />
                        </summary>
                        <div className="personajes__menu-panel">
                          {personaje.campaignId ? (
                            <Boton
                              variante="discreto"
                              icono={<UserMinus size={20} strokeWidth={1.75} />}
                              busy={sacandoId === personaje.id ? 'Sacando…' : false}
                              onClick={() => void sacar(entrada)}
                            >
                              Sacar de la partida
                            </Boton>
                          ) : null}
                          <Boton
                            variante="discreto"
                            icono={<Copy size={20} strokeWidth={1.75} />}
                            busy={duplicandoId === personaje.id ? 'Duplicando…' : false}
                            onClick={() => void duplicar(entrada)}
                          >
                            Duplicar
                          </Boton>
                          {!personaje.campaignId ? (
                            <Boton
                              variante="discreto"
                              icono={<Trash2 size={20} strokeWidth={1.75} />}
                              busy={borrandoId === personaje.id ? 'Borrando…' : false}
                              onClick={() => void borrar(entrada)}
                            >
                              Borrar
                            </Boton>
                          ) : null}
                        </div>
                      </details>
                    </div>
                    {pendientes > 0 ? (
                      <div className="personajes__aviso" role="status">
                        <Trophy className="personajes__aviso-icono" size={20} strokeWidth={1.75} aria-hidden="true" />
                        <p className="personajes__aviso-texto">
                          {pendientes === 1
                            ? 'Tiene 1 nivel por subir.'
                            : `Tiene ${pendientes} niveles por subir.`}
                        </p>
                        <Enlace
                          to={`/personajes/${personaje.id}/nivel`}
                          className="boton boton--secundario personajes__subir"
                        >
                          Subir nivel
                        </Enlace>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

    </div>
  );
}
