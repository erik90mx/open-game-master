import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  BookOpen,
  Coins,
  Eye,
  Heart,
  Hourglass,
  LoaderCircle,
  MapPin,
  Moon,
  Package,
  Shield,
  Skull,
  Sparkles,
  Star,
  Swords,
  Wand2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EventData, Message } from '../../shared/types.ts';
import { urlVoz } from '../api.ts';
import { leeLinea } from '../../idiomas/cliente.ts';
import { Boton } from '../kit/Boton.tsx';
import { Red } from '../kit/Red.tsx';
import { Texto } from '../kit/Texto.tsx';
import { useMesa } from '../store/mesa.tsx';
import { useVoice } from '../store/me.ts';
import { useSlice } from '../store/table.ts';
import { enElAire, useEnElAire } from './tirada3d.ts';
import { juntaNotas } from './cronica-notas.ts';
import { Tirada } from './Tirada.tsx';
import { Conversacion, repartoDe } from './Conversacion.tsx';
import './Cronica.css';

export type LuzMesa = 'neutro' | 'esperanza' | 'miedo';

const ICONO_EVENTO: Record<EventData['icon'], LucideIcon> = {
  hp: Heart,
  stress: Activity,
  hope: Sparkles,
  fear: Eye,
  armor: Shield,
  condition: AlertTriangle,
  item: Package,
  gold: Coins,
  countdown: Hourglass,
  rest: Moon,
  level: Star,
  death: Skull,
  combat: Swords,
  journal: BookOpen,
  effect: Wand2,
};

/** Color de la luz de la mesa. Las reacciones sin dualidad mantienen el color anterior. */
export function colorDeTirada(data: Message['data']): LuzMesa | null {
  if (!data) return null;
  if (data.type === 'gm') return 'miedo';
  if (data.type !== 'duality') return null;
  switch (data.outcome) {
    case 'crit':
    case 'successHope':
    case 'failHope':
      return 'esperanza';
    case 'successFear':
    case 'failFear':
      return 'miedo';
    default:
      return null;
  }
}

/** Solo hace falta la última tirada que cambió la luz y ya cayó. */
export function luzDeMesa(mensajes: readonly Message[], enVuelo?: ReadonlySet<string>): LuzMesa {
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const mensaje = mensajes[i]!;
    if (mensaje.kind !== 'roll' || (enVuelo?.has(mensaje.id) ?? enElAire(mensaje.id))) continue;
    const color = colorDeTirada(mensaje.data);
    if (color) return color;
  }
  return 'neutro';
}

export interface MensajeProps {
  mensaje: Message;
  view: ReturnType<typeof useMesa>['view'];
  enAire?: boolean;
  mesa?: ReturnType<typeof repartoDe>;
}

export function MensajeCronica({ mensaje, view, enAire, mesa }: MensajeProps) {
  if (mensaje.kind === 'gm' || mensaje.kind === 'player' || mensaje.kind === 'aside') {
    return (
      <article className={`cronica__msg cronica__msg--${mensaje.kind}`}>
        <div className="cronica__contenido motor">
          <Conversacion mensaje={mensaje} mesa={mesa ?? repartoDe(view)} />
        </div>
      </article>
    );
  }

  if (mensaje.kind === 'roll') {
    if (enAire ?? enElAire(mensaje.id)) {
      return (
        <article className="cronica__msg cronica__msg--roll">
          <div className="cronica__contenido">
            <p className="cronica__ruedan">Los dados ruedan…</p>
          </div>
        </article>
      );
    }
    const datos = mensaje.data;
    return (
      <article className="cronica__msg cronica__msg--roll">
        <div className="cronica__contenido">
          {datos && (datos.type === 'duality' || datos.type === 'gm') ? (
            <Tirada data={datos} breve />
          ) : (
            <Texto texto={mensaje.text} />
          )}
        </div>
      </article>
    );
  }

  if (mensaje.kind === 'event') {
    const evento = mensaje.data && mensaje.data.type === 'event' ? mensaje.data : null;
    const lineas =
      evento && Array.isArray(evento.lines) && evento.lines.length > 0 ? evento.lines : [mensaje.text];
    const icono = evento?.icon ?? 'journal';
    const Icono = ICONO_EVENTO[icono] ?? ICONO_EVENTO.journal;
    return (
      <article className="cronica__msg cronica__msg--event" data-evento={icono}>
        <div className="cronica__contenido">
          <div className="cronica__evento">
            {lineas.map((linea, indice) => (
              <p key={indice} className="cronica__evento-linea">
                <Icono size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{linea}</span>
              </p>
            ))}
          </div>
        </div>
      </article>
    );
  }

  if (mensaje.kind === 'scene') {
    const escena = mensaje.data && mensaje.data.type === 'scene' ? mensaje.data : null;
    return (
      <article className="cronica__msg cronica__msg--scene">
        <div className="cronica__contenido">
          {escena ? (
            <section className="cronica__escena">
              {escena.image ? (
                <img
                  className="cronica__escena-arte"
                  src={escena.image}
                  alt=""
                  loading="lazy"
                  onError={(evento) => {
                    evento.currentTarget.style.display = 'none';
                  }}
                />
              ) : null}
              <h2 className="cronica__escena-titulo">{escena.title || mensaje.text}</h2>
              {escena.place ? (
                <p className="cronica__escena-lugar">
                  <MapPin size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>{escena.place}</span>
                </p>
              ) : null}
            </section>
          ) : (
            <Texto texto={mensaje.text} />
          )}
        </div>
      </article>
    );
  }

  if (mensaje.kind === 'chapter') {
    return (
      <article className="cronica__msg cronica__msg--chapter">
        <div className="cronica__contenido">
          <h2 className="cronica__capitulo">{mensaje.text}</h2>
        </div>
      </article>
    );
  }

  return (
    <article className="cronica__msg cronica__msg--gm">
      <div className="cronica__contenido">
        <Texto texto={mensaje.text} />
      </div>
    </article>
  );
}

export interface CronicaProps {
  visible?: boolean;
}

export function Cronica({ visible = true }: CronicaProps = {}) {
  const { id, store, view, narrating, sending, act, voz, me, ix } = useMesa();
  // La galería de retratos de clase llega con el índice, a veces después de la partida.
  const mesa = useMemo(() => repartoDe(view, me?.id, !!ix), [view, me?.id, ix]);
  const hayVoz = useVoice();
  const messages = useSlice(store, (estado) => estado.messages);
  const hasMore = useSlice(store, (estado) => estado.hasMore);
  const live = useSlice(store, (estado) => estado.live);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const posicionRef = useRef(0);
  const enAire = useEnElAire();
  const visibles = useMemo(() => juntaNotas(messages), [messages]);
  const ultimoSeq = messages.length > 0 ? messages[messages.length - 1]!.seq : 0;
  const total = messages.length;
  const liveTexto = live?.text ?? '';
  const sugerencias = view?.turn.suggestions ?? [];
  const claveSugerencias = sugerencias.join('\u0001');
  const [pegado, setPegado] = useState(true);
  const pegadoRef = useRef(true);
  const [visto, setVisto] = useState({ seq: 0, live: 0 });
  const [cargandoAntes, setCargandoAntes] = useState(false);
  const cargandoRef = useRef(false);
  const anclaRef = useRef<{ altura: number; arriba: number } | null>(null);
  const prevRef = useRef({ inicial: false, ultimo: 0, total: 0, liveLargo: 0 });
  const lineaVozRef = useRef({ inicial: false, ultimo: 0 });
  const nuevo = !pegado && (ultimoSeq > visto.seq || liveTexto.length > visto.live);

  useLayoutEffect(() => {
    if (!visible) return;
    const el = scrollerRef.current;
    if (!el) return;
    const guardado = posicionRef.current;
    if (guardado <= 0) return;
    el.scrollTop = Math.min(guardado, Math.max(0, el.scrollHeight - el.clientHeight));
  }, [visible]);

  const cargarAnteriores = useCallback(async () => {
    if (cargandoRef.current || !store.get().hasMore) return;
    const el = scrollerRef.current;
    if (!el) return;
    const primeraSeq = messages[0]?.seq ?? null;
    cargandoRef.current = true;
    setCargandoAntes(true);
    anclaRef.current = { altura: el.scrollHeight, arriba: el.scrollTop };
    try {
      await store.loadMore();
      const ahora = store.get().messages[0]?.seq ?? null;
      if (ahora === primeraSeq) anclaRef.current = null;
    } catch {
      anclaRef.current = null;
    } finally {
      cargandoRef.current = false;
      setCargandoAntes(false);
    }
  }, [messages, store]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const anterior = prevRef.current;
    if (anclaRef.current) {
      const { altura, arriba } = anclaRef.current;
      anclaRef.current = null;
      el.scrollTop = Math.max(0, el.scrollHeight - altura + arriba);
      anterior.total = total;
      anterior.ultimo = ultimoSeq;
      anterior.inicial = true;
      return;
    }
    if (!anterior.inicial) {
      if (total > 0) {
        anterior.inicial = true;
        anterior.total = total;
        anterior.ultimo = ultimoSeq;
        el.scrollTop = el.scrollHeight;
      }
      return;
    }
    if (ultimoSeq < anterior.ultimo) {
      anterior.ultimo = ultimoSeq;
      anterior.total = total;
      if (pegadoRef.current) el.scrollTop = el.scrollHeight;
      return;
    }
    if (pegadoRef.current) el.scrollTop = el.scrollHeight;
    anterior.total = total;
    anterior.ultimo = ultimoSeq;
  }, [total, ultimoSeq]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    prevRef.current.liveLargo = liveTexto.length;
    if (!liveTexto) return;
    if (pegadoRef.current) el.scrollTop = el.scrollHeight;
  }, [liveTexto]);

  useLayoutEffect(() => {
    if (!pegadoRef.current) return;
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view?.turn.status, view?.turn.error]);

  useLayoutEffect(() => {
    if (!pegadoRef.current) return;
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [claveSugerencias]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observador = new ResizeObserver(() => {
      if (pegadoRef.current) el.scrollTop = el.scrollHeight;
    });
    observador.observe(el);
    if (el.firstElementChild) observador.observe(el.firstElementChild);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    const estado = lineaVozRef.current;
    if (!estado.inicial) {
      if (messages.length === 0) return;
      estado.inicial = true;
      estado.ultimo = ultimoSeq;
      return;
    }
    if (ultimoSeq > estado.ultimo) {
      if (hayVoz) {
        for (const mensaje of messages) {
          if (mensaje.seq > estado.ultimo && mensaje.kind === 'gm') {
            voz.onTtsReady(mensaje.id, urlVoz(id, mensaje.id), true);
          }
        }
      }
      estado.ultimo = ultimoSeq;
    } else if (ultimoSeq < estado.ultimo) {
      estado.ultimo = ultimoSeq;
    }
  }, [hayVoz, id, messages, ultimoSeq, voz]);

  const alDesplazar = (): void => {
    const el = scrollerRef.current;
    if (!el) return;
    const subio = el.scrollTop < posicionRef.current - 1;
    if (visible) posicionRef.current = el.scrollTop;
    const distancia = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Cuando crecen la mano o la caja, la crónica se encoge y el final queda lejos sin que nadie suba: sigue pegada.
    const estaPegado = distancia <= 48 || (pegadoRef.current && !subio);
    if (estaPegado !== pegadoRef.current) {
      pegadoRef.current = estaPegado;
      setPegado(estaPegado);
    }
    if (estaPegado && (ultimoSeq !== visto.seq || liveTexto.length !== visto.live)) {
      setVisto({ seq: ultimoSeq, live: liveTexto.length });
    }
    if (el.scrollTop <= 24 && hasMore && !cargandoRef.current && !anclaRef.current) {
      void cargarAnteriores();
    }
  };

  const irAlFinal = (): void => {
    const el = scrollerRef.current;
    if (!el) return;
    pegadoRef.current = true;
    setPegado(true);
    setVisto({ seq: ultimoSeq, live: liveTexto.length });
    el.scrollTop = el.scrollHeight;
  };

  const errorDJ = view?.turn.status === 'error' ? view.turn.error : null;
  const errorCuota = errorDJ?.startsWith('Se agotó la cuota') ?? false;
  const errorDJTexto = errorDJ ? leeLinea(errorDJ) : null;

  return (
    <div className="cronica-caja">
      <div
        className={`cronica${narrating ? ' cronica--pensando' : ''}`}
        ref={scrollerRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label="Crónica de la partida"
        tabIndex={0}
        onScroll={alDesplazar}
      >
        <div className="cronica__mensajes">
          {hasMore ? (
            <div className="cronica__anteriores">
              <button
                type="button"
                className="cronica__anteriores-btn"
                disabled={cargandoAntes}
                onClick={() => void cargarAnteriores()}
              >
                {cargandoAntes ? 'Cargando anteriores…' : 'Cargar mensajes anteriores'}
              </button>
            </div>
          ) : null}
          {visibles.map((mensaje) => (
            <Red
              key={mensaje.id}
              tipo="mensaje"
              resetKeys={[mensaje.id, mensaje.seq, ultimoSeq, view?.version]}
            >
              <MensajeCronica
                mensaje={mensaje}
                view={view}
                mesa={mesa}
                enAire={enAire.has(mensaje.id)}
              />
            </Red>
          ))}
          {liveTexto ? (
            <article className="cronica__msg cronica__msg--gm cronica__msg--vivo" aria-hidden="true">
              <div className="cronica__contenido motor" inert>
                <Conversacion borrador={liveTexto} mesa={mesa} />
              </div>
            </article>
          ) : null}
          {narrating && !liveTexto ? (
            <article className="cronica__msg cronica__msg--pensando">
              <div className="cronica__contenido cronica__pensando">
                <LoaderCircle className="cronica__giro" size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>El DJ piensa…</span>
              </div>
            </article>
          ) : null}
          {errorDJ ? (
            errorCuota ? (
              <section className="cronica__cuota" role="status">
                <p className="cronica__cuota-texto">{errorDJTexto}</p>
                <div className="cronica__error-acciones">
                  <Boton variante="secundario" onClick={() => void act.retry()} disabled={sending}>
                    Reintentar
                  </Boton>
                  <Boton variante="discreto" onClick={() => void act.undo()} disabled={sending}>
                    Deshacer
                  </Boton>
                </div>
              </section>
            ) : (
              <section className="cronica__error" role="alert">
                <div className="cronica__error-cabeza">
                  <AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" />
                  <p>{errorDJTexto}</p>
                </div>
                <div className="cronica__error-acciones">
                  <Boton variante="principal" onClick={() => void act.retry()} disabled={sending}>
                    Reintentar
                  </Boton>
                  <Boton variante="secundario" onClick={() => void act.undo()} disabled={sending}>
                    Deshacer
                  </Boton>
                </div>
              </section>
            )
          ) : null}
          {messages.length === 0 && !liveTexto && !narrating && !errorDJ ? (
            <p className="cronica__vacio">La historia empieza aquí.</p>
          ) : null}
          {hayVoz && voz.held > 0 ? (
            <div className="cronica__escuchar">
              <Boton variante="discreto" onClick={() => voz.unlock()}>
                Escuchar la historia
              </Boton>
            </div>
          ) : null}
        </div>
      </div>
      {!pegado ? (
        <button
          type="button"
          className="cronica__ultimo"
          onClick={irAlFinal}
          aria-label={nuevo ? 'Ir a lo último, hay contenido nuevo' : 'Ir a lo último'}
        >
          <ArrowDown size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Ir a lo último</span>
          {nuevo ? <span className="cronica__nuevo">Nuevo</span> : null}
        </button>
      ) : null}
    </div>
  );
}

export default Cronica;
