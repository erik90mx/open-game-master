import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent, RefObject } from 'react';
import type { Message } from '../../shared/types.ts';
import { LoaderCircle, MessagesSquare, Send, X } from 'lucide-react';
import { PushToTalk } from '@/app/campaigns/[campaignId]/PushToTalk';
import { appendDictation } from '@/lib/dictation';
import { CapacidadesReales, useCapabilities } from '@/lib/use-capabilities';
import { BotonIcono } from '../kit/BotonIcono.tsx';
import { useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import { leerIntencion, quitarCasilla, useIntencionCasilla } from './intencion.ts';
import './Caja.css';

export interface BorradorAlmacen {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
  removeItem(clave: string): void;
}

function almacenBorrador(): BorradorAlmacen | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Sin almacenamiento el borrador dura la sesión.
  }
  return null;
}

export function claveBorrador(id: string): string {
  return `dh:borrador:${id}`;
}

export function leerBorrador(id: string, almacen: BorradorAlmacen | null = almacenBorrador()): string {
  try {
    return almacen?.getItem(claveBorrador(id)) ?? '';
  } catch {
    return '';
  }
}

export function guardarBorrador(
  id: string,
  texto: string,
  almacen: BorradorAlmacen | null = almacenBorrador(),
): void {
  try {
    if (!almacen) return;
    if (texto) almacen.setItem(claveBorrador(id), texto);
    else almacen.removeItem(claveBorrador(id));
  } catch {
    // Si el navegador niega el almacenamiento, seguimos sin borrador persistente.
  }
}

export function borrarBorrador(id: string, almacen: BorradorAlmacen | null = almacenBorrador()): void {
  try {
    almacen?.removeItem(claveBorrador(id));
  } catch {
    // Nada que limpiar.
  }
}

export interface EnvioPendienteCaja {
  texto: string;
  seqPrevio: number;
  userId: string | null;
}

/** Solo un mensaje nuevo, mío y con ese texto confirma que el envío ya está en la crónica. */
export function mensajeNuevoEnCronica(
  mensajes: readonly Message[],
  envio: EnvioPendienteCaja,
): boolean {
  if (!envio.userId) return false;
  return mensajes.some(
    (mensaje) =>
      (mensaje.kind === 'player' || mensaje.kind === 'aside') &&
      mensaje.userId === envio.userId &&
      mensaje.seq > envio.seqPrevio &&
      mensaje.text.trim() === envio.texto,
  );
}

export function agregarDictado(actual: string, dicho: string): string {
  return appendDictation(actual, dicho, 4000);
}

function DictadoCaja({
  disabled,
  draft,
  composerRef,
  onTranscript,
}: {
  disabled: boolean;
  draft: string;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onTranscript: (texto: string) => void;
}) {
  const caps = useCapabilities();
  if (!caps?.stt.configured) return null;
  return (
    <div className="caja__dictado">
      <PushToTalk disabled={disabled} draft={draft} composerRef={composerRef} onTranscript={onTranscript} />
    </div>
  );
}

function esComputadora(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(pointer: fine)').matches;
}

function esTactil(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return true;
  }
  return typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
}

export function Caja() {
  const { id, store, me, mine, view, narrating, sending, act, voz } = useMesa();
  const [texto, setTexto] = useState(() => leerBorrador(id));
  const [aside, setAside] = useState(false);
  const [sinTeclado, setSinTeclado] = useState(false);
  const intencion = useIntencionCasilla();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const envioPendienteRef = useRef<EnvioPendienteCaja | null>(null);
  const textoRef = useRef(texto);
  const mensajes = useSlice(store, (estado) => estado.messages);
  const down = mine?.character.status === 'down';
  const sugerencias = down
    ? []
    : (view?.turn.suggestions ?? []).filter((s) => s.trim()).slice(0, 3);
  const mostrarEntre = (view?.members.length ?? 0) >= 2;
  const esAside = down || (aside && mostrarEntre);
  const indicacion = esAside
    ? 'Solo lo leen los jugadores'
    : `¿Qué hace ${mine?.character.name.trim() || 'tu personaje'}?`;

  useEffect(() => {
    guardarBorrador(id, texto);
  }, [id, texto]);

  useEffect(() => {
    if (!intencion) return undefined;
    // El tablero deja el texto y la casilla en la caja; es una entrada externa.
    // oxlint-disable-next-line react/set-state-in-effect
    setTexto(intencion.texto);
    textoRef.current = intencion.texto;
    // oxlint-disable-next-line react/set-state-in-effect
    setAside(false);
    // oxlint-disable-next-line react/set-state-in-effect
    setSinTeclado(esTactil());
    const raf = requestAnimationFrame(() => {
      const area = areaRef.current;
      if (!area) return;
      area.focus({ preventScroll: true });
      if (!esTactil()) {
        const fin = intencion.texto.length;
        try {
          area.setSelectionRange(fin, fin);
        } catch {
          // Si el navegador no deja seleccionar, el texto ya quedó puesto.
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [intencion]);

  useEffect(() => {
    const pendiente = envioPendienteRef.current;
    if (!pendiente || !mensajeNuevoEnCronica(mensajes, pendiente)) return undefined;
    envioPendienteRef.current = null;
    if (textoRef.current !== pendiente.texto) return undefined;
    const temporizador = setTimeout(() => {
      if (textoRef.current !== pendiente.texto) return;
      setTexto('');
      borrarBorrador(id);
      setAside(false);
    }, 0);
    return () => clearTimeout(temporizador);
  }, [id, mensajes]);

  const ajustarAltura = useCallback(() => {
    const area = areaRef.current;
    if (!area) return;
    const estilo = window.getComputedStyle(area);
    const interlinea = Number.parseFloat(estilo.lineHeight) || 24;
    const relleno = (Number.parseFloat(estilo.paddingTop) || 0) + (Number.parseFloat(estilo.paddingBottom) || 0);
    const maximo = interlinea * 5 + relleno + 2;
    area.style.height = 'auto';
    const alto = Math.min(area.scrollHeight, maximo);
    area.style.height = `${alto}px`;
    area.style.overflowY = area.scrollHeight > maximo ? 'auto' : 'hidden';
  }, []);

  useEffect(() => {
    ajustarAltura();
  }, [texto, indicacion, ajustarAltura]);

  const cambiar = (evento: ChangeEvent<HTMLTextAreaElement>): void => {
    voz.stop();
    textoRef.current = evento.target.value;
    setTexto(evento.target.value);
  };

  const limpiarEnvio = (textoEnviado: string, intencionEnviada: number | null): void => {
    if (textoRef.current === textoEnviado) {
      textoRef.current = '';
      setTexto('');
      borrarBorrador(id);
      setAside(false);
      setSinTeclado(false);
    }
    if (intencionEnviada !== null && leerIntencion()?.id === intencionEnviada) {
      quitarCasilla();
    }
  };

  const enviar = async (): Promise<void> => {
    const limpio = texto.trim();
    if (!limpio || sending || (!esAside && narrating)) return;
    voz.stop();
    const seqPrevio = store
      .get()
      .messages.reduce((maximo, mensaje) => Math.max(maximo, mensaje.seq), 0);
    const pendiente: EnvioPendienteCaja = { texto: limpio, seqPrevio, userId: me?.id ?? null };
    const intencionEnviada = intencion?.id ?? null;
    const square = intencion && !esAside ? intencion.square : null;
    const ok = esAside
      ? await act.say(limpio, true)
      : square
        ? await act.say(limpio, false, square)
        : await act.say(limpio);
    if (ok) {
      limpiarEnvio(limpio, intencionEnviada);
      return;
    }
    envioPendienteRef.current = pendiente;
    if (mensajeNuevoEnCronica(store.get().messages, pendiente)) {
      envioPendienteRef.current = null;
      limpiarEnvio(limpio, intencionEnviada);
    }
  };

  const enviarFormulario = (evento: FormEvent<HTMLFormElement>): void => {
    evento.preventDefault();
    void enviar();
  };

  const teclado = (evento: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (evento.key !== 'Enter' || evento.shiftKey || evento.nativeEvent.isComposing) return;
    if (!esComputadora()) return;
    evento.preventDefault();
    void enviar();
  };

  const agregarAlTexto = (dicho: string): void => {
    const siguiente = agregarDictado(textoRef.current, dicho);
    if (siguiente === textoRef.current) return;
    textoRef.current = siguiente;
    setTexto(siguiente);
  };

  const usarSugerencia = (sugerencia: string): void => {
    voz.stop();
    textoRef.current = sugerencia;
    setTexto(sugerencia);
    const area = areaRef.current;
    if (area) {
      area.focus();
      requestAnimationFrame(() => {
        const fin = sugerencia.length;
        try {
          area.setSelectionRange(fin, fin);
        } catch {
          // Si el navegador no permite selección, el texto ya quedó puesto.
        }
      });
    }
  };

  const puedeEnviar = Boolean(texto.trim()) && !sending && (esAside || !narrating);

  return (
    <form className="caja" onSubmit={enviarFormulario}>
      {sugerencias.length > 0 ? (
        <div className="caja__sugerencias" aria-label="Sugerencias del DJ">
          {sugerencias.map((sugerencia, indice) => (
            <button
              key={`${indice}-${sugerencia}`}
              type="button"
              className="caja__sugerencia"
              onClick={() => usarSugerencia(sugerencia)}
            >
              <span className="caja__sugerencia-texto">{sugerencia}</span>
            </button>
          ))}
        </div>
      ) : null}
      {intencion && !down ? (
        <div className="caja__casilla">
          <span className="caja__casilla-texto">A la casilla marcada</span>
          <button
            type="button"
            className="caja__casilla-quitar"
            aria-label="Quitar casilla marcada"
            title="Quitar casilla marcada"
            onClick={() => {
              quitarCasilla();
              setSinTeclado(false);
            }}
          >
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <div className="caja__fila">
        {mostrarEntre ? (
          <button
            type="button"
            className={`caja__aside${esAside ? ' caja__aside--activo' : ''}`}
            aria-label="Entre jugadores"
            aria-pressed={esAside}
            disabled={down}
            title="Lo que escribas solo lo verán los jugadores; el DJ no contesta."
            onClick={() => setAside((valor) => !valor)}
          >
            <MessagesSquare size={20} strokeWidth={1.75} aria-hidden="true" />
            <span className="caja__aside-texto">Entre jugadores</span>
          </button>
        ) : null}
        <textarea
          ref={areaRef}
          className="caja__texto"
          aria-label={indicacion}
          placeholder={indicacion}
          rows={1}
          maxLength={4000}
          value={texto}
          readOnly={sinTeclado}
          onPointerDown={() => {
            if (sinTeclado) setSinTeclado(false);
          }}
          onChange={cambiar}
          onKeyDown={teclado}
        />
        <CapacidadesReales>
          <DictadoCaja
            disabled={sending}
            draft={texto}
            composerRef={areaRef}
            onTranscript={agregarAlTexto}
          />
        </CapacidadesReales>
        <BotonIcono
          type="submit"
          label={sending ? 'Enviando…' : 'Enviar'}
          variante="principal"
          className="caja__enviar"
          disabled={!puedeEnviar}
          icono={
            sending ? (
              <LoaderCircle className="boton__cargando" size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Send size={20} strokeWidth={1.75} aria-hidden="true" />
            )
          }
        />
      </div>
    </form>
  );
}

export default Caja;
