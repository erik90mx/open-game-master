import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Bed,
  BookOpen,
  ChevronLeft,
  Dices,
  Flag,
  LogOut,
  MoreVertical,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  UserMinus,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AccountMenu } from '@/components/AccountMenu';
import { copyText } from '@/lib/clipboard';
import { readStored, writeStored } from '@/lib/safe-storage';
import { Boton } from '../kit/Boton.tsx';
import { deCuenta } from '../kit/Cabecera.tsx';
import { Dado } from '../kit/Dado.tsx';
import { Hoja } from '../kit/Hoja.tsx';
import { avisar } from '../kit/Avisos.tsx';
import { Enlace, go } from '../router.ts';
import { borrarPartida, dejarPartida, sacarPersonaje, terminarPartida } from '../store/dejar.ts';
import { useMesa } from '../store/mesa.tsx';
import { cierraSesionLocal, useVoice } from '../store/me.ts';
import { useSlice } from '../store/table.ts';
import { AjusteManual } from './AjusteManual.tsx';
import { NOMBRE_JUEGO, RUTA_BASE } from '../../shared/ruta.ts';
import './Barra.css';

const LibroVentana = lazy(() => import('../libro/Libro.tsx').then((m) => ({ default: m.LibroVentana })));

export function Barra() {
  const { id, me, store, view, mine, isOwner, narrating, pending, sending, act, voz } = useMesa();
  const [explicaMiedo, setExplicaMiedo] = useState(false);
  const [masAbierto, setMasAbierto] = useState(false);
  const [ajusteAbierto, setAjusteAbierto] = useState(false);
  // null: nadie lo ha abierto y aún no se descarga.
  const [libro, setLibro] = useState<boolean | null>(null);
  const [dejando, setDejando] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [sacando, setSacando] = useState(false);
  const [terminando, setTerminando] = useState(false);
  const dejandoRef = useRef(false);
  const borrandoRef = useRef(false);
  const sacandoRef = useRef(false);
  const terminandoRef = useRef(false);
  const botonMasRef = useRef<HTMLButtonElement>(null);
  const volverAMasRef = useRef(false);
  const hayVoz = useVoice();
  const [dados3d, setDados3d] = useState(() => readStored('odm:dice3d') !== 'off');
  const hayMensajes = useSlice(store, (estado) => estado.messages.length > 0);
  const titulo = view?.title ?? 'La mesa';
  const terminada = view?.status === 'finished';
  const miedo = view?.fear ?? 0;
  const ocupado = sending || narrating;
  const ocupadoDescanso = ocupado || Boolean(pending);

  useEffect(() => {
    if (ajusteAbierto || libro || !volverAMasRef.current) return;
    volverAMasRef.current = false;
    botonMasRef.current?.focus();
  }, [ajusteAbierto, libro]);

  useEffect(() => {
    const leer = (): void => setDados3d(readStored('odm:dice3d') !== 'off');
    window.addEventListener('storage', leer);
    window.addEventListener('odm-dice3d-pref', leer);
    return () => {
      window.removeEventListener('storage', leer);
      window.removeEventListener('odm-dice3d-pref', leer);
    };
  }, []);

  const alternarDados3d = (): void => {
    const siguiente = !dados3d;
    writeStored('odm:dice3d', siguiente ? 'on' : 'off');
    setDados3d(siguiente);
    window.dispatchEvent(new Event('odm-dice3d-pref'));
  };

  const ejecutar = async (accion: () => Promise<boolean>): Promise<void> => {
    const ok = await accion();
    if (ok) setMasAbierto(false);
  };

  const invitar = async (): Promise<void> => {
    const codigo = view?.code ?? '';
    if (!codigo) return;
    const url = `${window.location.origin}${RUTA_BASE}/unirme/${encodeURIComponent(codigo)}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: view?.title ?? NOMBRE_JUEGO,
          text: `Únete a ${view?.title ?? 'mi partida'} con el código ${codigo}.`,
          url,
        });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    if (await copyText(url)) {
      avisar('Invitación copiada.', { tono: 'exito' });
      return;
    }
    avisar(`Código para invitar: ${codigo}`, { tono: 'info' });
  };

  const sacar = async (): Promise<void> => {
    if (!mine || sacandoRef.current) return;
    sacandoRef.current = true;
    try {
      const hecho = await sacarPersonaje(id, mine.character.name, () => setSacando(true));
      if (hecho) setMasAbierto(false);
    } finally {
      sacandoRef.current = false;
      setSacando(false);
    }
  };

  const terminar = async (): Promise<void> => {
    if (terminandoRef.current) return;
    terminandoRef.current = true;
    try {
      const hecho = await terminarPartida(id, () => setTerminando(true));
      if (hecho) setMasAbierto(false);
    } finally {
      terminandoRef.current = false;
      setTerminando(false);
    }
  };

  const borrar = async (): Promise<void> => {
    if (!view || borrandoRef.current) return;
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

  const dejar = async (): Promise<void> => {
    if (dejando || dejandoRef.current || !me) return;
    dejandoRef.current = true;
    try {
      const hecho = await dejarPartida(id, me.id, () => setDejando(true));
      if (!hecho) setMasAbierto(false);
    } finally {
      dejandoRef.current = false;
      setDejando(false);
    }
  };

  return (
    <>
      <header className="barra">
        <Enlace to="/" className="boton-icono" aria-label="Volver al inicio" title="Volver al inicio">
          <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
        </Enlace>
        <h1 className="barra__titulo" title={titulo}>
          {titulo}
        </h1>
        <div className="barra__acciones">
          <button
            type="button"
            className="boton-icono boton-icono--discreto barra__libro"
            aria-label="Libro de reglas"
            title="Libro de reglas"
            onClick={() => setLibro(true)}
          >
            <BookOpen size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="barra__miedo"
            aria-label={`Miedo ${miedo}. Toca para saber qué es.`}
            title="¿Qué es el Miedo?"
            onClick={() => setExplicaMiedo(true)}
          >
            <Dado tono="miedo" valor={miedo} tam={30} estado="quieto" />
            <span className="barra__miedo-numero" aria-hidden="true">
              {miedo}
            </span>
          </button>
          <button
            ref={botonMasRef}
            type="button"
            className="boton-icono boton-icono--discreto"
            aria-label="Más acciones"
            title="Más"
            onClick={() => setMasAbierto(true)}
          >
            <MoreVertical size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {me ? <AccountMenu user={deCuenta(me)} onLogout={cierraSesionLocal} /> : null}
        </div>
      </header>

      <Hoja abierto={explicaMiedo} onCerrar={() => setExplicaMiedo(false)} titulo="Miedo">
        {explicaMiedo ? (
          <div className="barra__explica">
            <p>
              El Miedo es del DJ. Lo gasta para activar adversarios y torcer la historia.
            </p>
            <p>
              Ahora hay <strong>{miedo}</strong> de 12. Empieza en 1 por personaje y, cuando una tirada
              sale con Miedo, el DJ gana 1 más.
            </p>
          </div>
        ) : null}
      </Hoja>

      <Hoja abierto={masAbierto} onCerrar={() => setMasAbierto(false)} titulo="Más acciones">
        <div className="barra__menu">
          <Boton
            variante="secundario"
            icono={<BookOpen size={20} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              setMasAbierto(false);
              setLibro(true);
            }}
          >
            Libro de reglas
          </Boton>
          {!terminada ? (
            <section className="barra__grupo" aria-label="Descansar">
              <h3 className="barra__grupo-titulo">Descansar</h3>
              <div className="barra__fila-botones">
                <Boton
                  variante="secundario"
                  icono={<Bed size={20} strokeWidth={1.75} aria-hidden="true" />}
                  disabled={ocupadoDescanso}
                  onClick={() => void ejecutar(() => act.rest('short'))}
                >
                  Descanso corto
                </Boton>
                <Boton
                  variante="secundario"
                  icono={<Bed size={20} strokeWidth={1.75} aria-hidden="true" />}
                  disabled={ocupadoDescanso}
                  onClick={() => void ejecutar(() => act.rest('long'))}
                >
                  Descanso largo
                </Boton>
              </div>
            </section>
          ) : null}

          {!terminada ? (
            <Boton
              variante="secundario"
              icono={<Undo2 size={20} strokeWidth={1.75} aria-hidden="true" />}
              disabled={ocupado || !hayMensajes}
              onClick={() => void ejecutar(() => act.undo())}
            >
              Deshacer
            </Boton>
          ) : null}
          {!terminada ? (
            <Boton
              variante="secundario"
              icono={<RefreshCw size={20} strokeWidth={1.75} aria-hidden="true" />}
              disabled={ocupado}
              onClick={() => void ejecutar(() => act.retry())}
            >
              Repetir la respuesta del DJ
            </Boton>
          ) : null}
          {hayVoz ? (
            <Boton
              variante="secundario"
              icono={
                voz.muted ? (
                  <VolumeX size={20} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Volume2 size={20} strokeWidth={1.75} aria-hidden="true" />
                )
              }
              aria-pressed={!voz.muted}
              onClick={() => voz.setMuted(!voz.muted)}
            >
              {voz.muted ? 'Voz desactivada' : 'Voz activada'}
            </Boton>
          ) : null}
          <Boton
            variante="secundario"
            icono={<Dices size={20} strokeWidth={1.75} aria-hidden="true" />}
            aria-pressed={dados3d}
            onClick={alternarDados3d}
          >
            Dados 3D
          </Boton>
          {!terminada ? (
            <Boton
              variante="secundario"
              icono={<UserPlus size={20} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => void invitar()}
            >
              Invitar
            </Boton>
          ) : null}
          {!terminada ? (
            <Boton
              variante="secundario"
              icono={<SlidersHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                setMasAbierto(false);
                setAjusteAbierto(true);
              }}
            >
              Corregir a mano
            </Boton>
          ) : null}
          {!terminada && isOwner ? (
            <Boton
              variante="secundario"
              icono={<Sparkles size={20} strokeWidth={1.75} aria-hidden="true" />}
              disabled={ocupado}
              onClick={() => void ejecutar(() => act.level())}
            >
              Conceder nivel
            </Boton>
          ) : null}
          <section className="barra__grupo" aria-label="La partida">
            <h3 className="barra__grupo-titulo">La partida</h3>
            <Boton
              variante="secundario"
              icono={<LogOut size={20} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                setMasAbierto(false);
                go('/');
              }}
            >
              Ir al inicio
            </Boton>
            {!terminada && mine ? (
              <Boton
                variante="secundario"
                icono={<UserMinus size={20} strokeWidth={1.75} aria-hidden="true" />}
                disabled={narrating}
                busy={sacando ? 'Sacando…' : false}
                onClick={() => void sacar()}
              >
                Sacar a {mine.character.name}
              </Boton>
            ) : null}
            {!terminada && isOwner ? (
              <Boton
                variante="secundario"
                icono={<Flag size={20} strokeWidth={1.75} aria-hidden="true" />}
                disabled={narrating}
                busy={terminando ? 'Terminando…' : false}
                onClick={() => void terminar()}
              >
                Terminar partida
              </Boton>
            ) : null}
            {isOwner ? (
              <Boton
                variante="peligro"
                className="barra__dejar"
                icono={<Trash2 size={20} strokeWidth={1.75} aria-hidden="true" />}
                busy={borrando ? 'Borrando…' : false}
                onClick={() => void borrar()}
              >
                Borrar partida
              </Boton>
            ) : me ? (
              <Boton
                variante="peligro"
                className="barra__dejar"
                icono={<UserMinus size={20} strokeWidth={1.75} aria-hidden="true" />}
                busy={dejando ? 'Dejando…' : false}
                onClick={() => void dejar()}
              >
                Dejar la partida
              </Boton>
            ) : null}
          </section>
        </div>
      </Hoja>

      <Hoja
        abierto={ajusteAbierto}
        onCerrar={() => {
          volverAMasRef.current = true;
          setAjusteAbierto(false);
        }}
        titulo="Ajuste manual"
      >
        {ajusteAbierto ? <AjusteManual /> : null}
      </Hoja>

      {libro === null ? null : (
        <Suspense fallback={null}>
          <LibroVentana
            abierto={libro}
            alCerrar={() => {
              volverAMasRef.current = true;
              setLibro(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export default Barra;
