import { useRef, useState } from 'react';
import { AlertTriangle, Copy, Play, RefreshCw, Share2, Trash2, UserMinus, UserPlus } from 'lucide-react';
import type { CampaignView } from '../../shared/types.ts';
import { ApiError, removeMember, startCampaign } from '../api.ts';
import { Enlace, go } from '../router.ts';
import { retratoDe } from '../store/content.ts';
import { useMesa } from '../store/mesa.tsx';
import { appConfirm } from '@/components/ui/ConfirmDialog';
import { copyText } from '@/lib/clipboard';
import { Boton, Cabecera, Cargando, Encabezado, Retrato, avisar } from '../kit/index.ts';
import { borrarPartida, dejarPartida, sacarPersonaje } from '../store/dejar.ts';
import { listaNombres } from '../textos.ts';
import { ParaSentar } from '../table/ParaSentar.tsx';
import { NOMBRE_JUEGO, RUTA_BASE } from '../../shared/ruta.ts';
import { leeLinea } from '../../idiomas/cliente.ts';
import './Sala.css';

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo completar la acción. Revisa tu red e inténtalo de nuevo.';
}

/** Motivo por el que todavía no se puede empezar, o null si ya se puede. */
export function motivoNoEmpezar(
  view: Pick<CampaignView, 'members' | 'characters'>,
  esOwner = false,
): string | null {
  const faltan = view.members.filter(
    (miembro) =>
      !miembro.characterId || !view.characters.some((entrada) => entrada.character.id === miembro.characterId),
  );
  if (faltan.length === 0) return null;
  if (faltan.length === 1) {
    const base = `Falta que ${faltan[0]!.name} elija personaje`;
    return esOwner ? `${base}. Si no viene, puedes quitarlo.` : base;
  }
  const base = `Falta que ${listaNombres(faltan.map((miembro) => miembro.name))} elijan personaje`;
  return esOwner ? `${base}. Si no vienen, puedes quitarlos.` : base;
}

export function Sala() {
  const { view, me, ix, isOwner, act } = useMesa();
  const [empezando, setEmpezando] = useState(false);
  const [reintentando, setReintentando] = useState(false);
  const [quitandoId, setQuitandoId] = useState<string | null>(null);
  const [dejando, setDejando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [sacando, setSacando] = useState(false);
  const quitandoRef = useRef(false);
  const dejandoRef = useRef(false);
  const borrandoRef = useRef(false);
  const sacandoRef = useRef(false);

  if (!view) {
    return (
      <>
        <Cabecera />
        <Cargando texto="Cargando la sala…" />
      </>
    );
  }

  const codigo = view.code;
  const motivo = motivoNoEmpezar(view, isOwner);
  const errorCuota = view.turn.error?.startsWith('Se agotó la cuota') ?? false;
  const errorTurno = view.turn.error ? leeLinea(view.turn.error) : null;

  const nombreClase = (classId: string): string | null => {
    const clase = ix?.cls(classId);
    return clase?.name ?? null;
  };

  const personajeDeMiembro = (characterId: string | null) =>
    characterId ? view.characters.find((entrada) => entrada.character.id === characterId) ?? null : null;
  const miembroPropio = me ? view.members.find((miembro) => miembro.userId === me.id) ?? null : null;
  const miPersonaje = miembroPropio ? personajeDeMiembro(miembroPropio.characterId) : null;
  const copiarCodigo = async (): Promise<void> => {
    const listo = await copyText(codigo);
    avisar(listo ? 'Código copiado.' : 'No se pudo copiar. Selecciona el código y cópialo.', {
      tono: listo ? 'exito' : 'error',
    });
  };

  const compartir = async (): Promise<void> => {
    const enlace =
      typeof window !== 'undefined'
        ? `${window.location.origin}${RUTA_BASE}/unirme/${codigo}`
        : `${RUTA_BASE}/unirme/${codigo}`;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({
          title: view.title || NOMBRE_JUEGO,
          text: `Únete a la partida con el código ${codigo}.`,
          url: enlace,
        });
        return;
      } catch (error) {
        if ((error as { name?: string } | null)?.name === 'AbortError') return;
      }
    }
    const listo = await copyText(enlace);
    avisar(
      listo ? 'Enlace copiado.' : 'No se pudo compartir. Copia el código y mándalo a tu grupo.',
      { tono: listo ? 'exito' : 'error' },
    );
  };

  const empezar = async (): Promise<void> => {
    if (empezando || motivo) return;
    setEmpezando(true);
    try {
      await startCampaign(view.id);
    } catch (error) {
      avisar(mensajeDeError(error), { tono: 'error' });
    } finally {
      setEmpezando(false);
    }
  };

  const reintentar = async (): Promise<void> => {
    if (reintentando) return;
    setReintentando(true);
    try {
      await act.retry();
    } finally {
      setReintentando(false);
    }
  };

  const quitarMiembro = async (miembro: CampaignView['members'][number]): Promise<void> => {
    if (quitandoId || quitandoRef.current) return;
    quitandoRef.current = true;
    try {
      const confirmado = await appConfirm(
        `${miembro.name} saldrá de la partida y su personaje queda libre en su lista.`,
        { title: `¿Quitar a ${miembro.name}?`, actionLabel: 'Quitar', tone: 'danger' },
      );
      if (!confirmado) return;
      setQuitandoId(miembro.userId);
      await removeMember(view.id, miembro.userId);
    } catch (error) {
      avisar(mensajeDeError(error), { tono: 'error' });
    } finally {
      quitandoRef.current = false;
      setQuitandoId(null);
    }
  };

  const sacar = async (): Promise<void> => {
    if (!miPersonaje || sacandoRef.current) return;
    sacandoRef.current = true;
    try {
      await sacarPersonaje(view.id, miPersonaje.character.name, () => setSacando(true));
    } finally {
      sacandoRef.current = false;
      setSacando(false);
    }
  };

  const dejar = async (): Promise<void> => {
    if (!me || dejando || dejandoRef.current) return;
    dejandoRef.current = true;
    try {
      await dejarPartida(view.id, me.id, () => setDejando(true));
    } finally {
      dejandoRef.current = false;
      setDejando(false);
    }
  };

  const borrar = async (): Promise<void> => {
    if (borrandoRef.current) return;
    borrandoRef.current = true;
    try {
      const hecho = await borrarPartida(
        { id: view.id, title: view.title, status: view.status },
        () => setBorrando(true),
      );
      if (hecho) go('/');
    } finally {
      borrandoRef.current = false;
      setBorrando(false);
    }
  };

  return (
    <>
      <Cabecera />
      <div className="sala">
        <div className="sala__contenido">
        <Encabezado
          titulo={view.title || 'Sala de espera'}
          volver="/"
          subtitulo={
            view.status === 'lobby'
              ? 'Invita a tu grupo y elijan personaje antes de empezar.'
              : undefined
          }
        />

        <div className="sala__arte">
          {view.cover ? (
            <img
              className="sala__arte-img"
              src={view.cover}
              alt=""
              onError={(evento) => {
                evento.currentTarget.style.display = 'none';
              }}
            />
          ) : null}
        </div>

        {view.turn.error ? (
          errorCuota ? (
            <section className="sala__cuota" role="status">
              <div className="sala__error-cuerpo">
                <p className="sala__error-texto">{errorTurno}</p>
              </div>
              <Boton
                variante="secundario"
                icono={<RefreshCw size={20} strokeWidth={1.75} aria-hidden="true" />}
                busy={reintentando ? 'Reintentando…' : false}
                onClick={() => void reintentar()}
              >
                Reintentar
              </Boton>
            </section>
          ) : (
            <section className="sala__error" role="alert">
              <AlertTriangle className="sala__error-icono" size={20} strokeWidth={1.75} aria-hidden="true" />
              <div className="sala__error-cuerpo">
                <p className="sala__error-titulo">No llegó la respuesta del DJ.</p>
                <p className="sala__error-texto">{errorTurno}</p>
              </div>
              <Boton
                variante="secundario"
                icono={<RefreshCw size={20} strokeWidth={1.75} aria-hidden="true" />}
                busy={reintentando ? 'Intentando…' : false}
                onClick={() => void reintentar()}
              >
                Intentar de nuevo
              </Boton>
            </section>
          )
        ) : null}

        {view.status === 'preparing' ? (
          <section className="sala__preparando" role="status" aria-live="polite">
            <div className="sala__hilo" aria-hidden="true" />
            <p>El DJ está preparando la historia. Suele tardar de dos a cinco minutos. Puedes cerrar esta página y volver: la partida se abre sola cuando esté lista.</p>
          </section>
        ) : null}

        <div className="sala__rejilla">
          <section className="sala__panel sala__panel--codigo" aria-labelledby="sala-codigo-titulo">
            <h2 id="sala-codigo-titulo" className="sala__panel-titulo">
              Código para invitar
            </h2>
            <p className="sala__codigo">{codigo}</p>
            <div className="sala__codigo-acciones">
              <Boton
                variante="secundario"
                icono={<Copy size={20} strokeWidth={1.75} />}
                onClick={() => void copiarCodigo()}
              >
                Copiar
              </Boton>
              <Boton
                variante="secundario"
                icono={<Share2 size={20} strokeWidth={1.75} />}
                onClick={() => void compartir()}
              >
                Compartir
              </Boton>
            </div>
          </section>

          <section className="sala__panel" aria-labelledby="sala-miembros-titulo">
            <h2 id="sala-miembros-titulo" className="sala__panel-titulo">
              Quiénes juegan
            </h2>
            <ul className="sala__miembros">
              {view.members.map((miembro) => {
                const entrada = personajeDeMiembro(miembro.characterId);
                const personaje = entrada?.character ?? null;
                const clase = personaje ? nombreClase(personaje.classId) : null;
                const nombreRetrato = personaje ? personaje.name : miembro.name;
                const retrato = personaje ? retratoDe(personaje) : miembro.avatar;
                return (
                  <li key={miembro.userId} className="sala__miembro">
                    <Retrato
                      src={retrato}
                      nombre={nombreRetrato}
                      alt={`Retrato de ${nombreRetrato}`}
                      tam={44}
                    />
                    <div className="sala__miembro-info">
                      <p className="sala__miembro-nombre">
                        {miembro.name}
                        {miembro.userId === view.ownerId ? (
                          <span className="sala__rol">Quien creó la partida</span>
                        ) : null}
                      </p>
                      <p className="sala__miembro-personaje">
                        {personaje
                          ? `${personaje.name}${clase ? `, ${clase}` : ''}`
                          : 'Eligiendo personaje'}
                      </p>
                    </div>
                    {isOwner && miembro.userId !== view.ownerId ? (
                      <Boton
                        variante="secundario"
                        className="sala__quitar"
                        busy={quitandoId === miembro.userId ? 'Quitando…' : false}
                        disabled={quitandoId !== null && quitandoId !== miembro.userId}
                        onClick={() => void quitarMiembro(miembro)}
                      >
                        Quitar
                      </Boton>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <section className="sala__panel" aria-labelledby="sala-mis-personajes-titulo">
          <div className="sala__panel-cabecera">
            <h2 id="sala-mis-personajes-titulo" className="sala__panel-titulo">
              Mis personajes
            </h2>
            <Enlace
              to={`/personajes/nuevo?partida=${encodeURIComponent(view.id)}`}
              className="boton boton--discreto sala__crear"
            >
              <UserPlus size={20} strokeWidth={1.75} aria-hidden="true" />
              <span>Crear personaje</span>
            </Enlace>
          </div>

          {miPersonaje ? (
            <div className="sala__personaje">
              <p className="sala__nota">Estás en la mesa como {miPersonaje.character.name}.</p>
              <Boton
                variante="discreto"
                busy={sacando ? 'Sacando…' : false}
                onClick={() => void sacar()}
              >
                Sacar a {miPersonaje.character.name}
              </Boton>
            </div>
          ) : null}

          <ParaSentar yaSentado={Boolean(miPersonaje)} />
        </section>

        {isOwner && view.status === 'lobby' ? (
          <section className="sala__panel sala__panel--empezar" aria-labelledby="sala-empezar-titulo">
            <h2 id="sala-empezar-titulo" className="sala__panel-titulo">
              Empezar la historia
            </h2>
            <div className="sala__empezar-acciones">
              <Boton
                variante="principal"
                icono={<Play size={20} strokeWidth={1.75} />}
                disabled={Boolean(motivo) || empezando}
                aria-describedby={motivo ? 'sala-motivo' : undefined}
                busy={empezando ? 'Empezando…' : false}
                onClick={() => void empezar()}
              >
                Empezar
              </Boton>
              {motivo ? (
                <p id="sala-motivo" className="sala__motivo">
                  {motivo}
                </p>
              ) : (
                <p className="sala__nota">Todo listo. Quien creó la partida puede empezar cuando quieran.</p>
              )}
            </div>
          </section>
        ) : null}

        {isOwner ? (
          <section className="sala__panel sala__panel--salir" aria-label="Borrar la partida">
            <Boton
              variante="peligro"
              icono={<Trash2 size={20} strokeWidth={1.75} aria-hidden="true" />}
              className="sala__dejar"
              busy={borrando ? 'Borrando…' : false}
              onClick={() => void borrar()}
            >
              Borrar partida
            </Boton>
          </section>
        ) : me ? (
          <section className="sala__panel sala__panel--salir" aria-label="Dejar la partida">
            <Boton
              variante="peligro"
              icono={<UserMinus size={20} strokeWidth={1.75} aria-hidden="true" />}
              className="sala__dejar"
              busy={dejando ? 'Dejando…' : false}
              onClick={() => void dejar()}
            >
              Dejar la partida
            </Boton>
          </section>
        ) : null}

        </div>
      </div>
    </>
  );
}

export default Sala;
