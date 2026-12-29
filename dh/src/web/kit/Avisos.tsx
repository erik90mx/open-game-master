import { useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle, Info, XCircle } from 'lucide-react';
import './Avisos.css';

export type TonoAviso = 'info' | 'exito' | 'error' | 'peligro';

export interface AccionAviso {
  etiqueta: string;
  onClick: () => void;
}

export interface OpcionesAviso {
  accion?: AccionAviso;
  tono?: TonoAviso;
  duracion?: number;
}

interface AvisoItem {
  id: number;
  texto: string;
  accion?: AccionAviso;
  tono: TonoAviso;
}

let lista: AvisoItem[] = [];
const oyentes = new Set<() => void>();
const VACIA: AvisoItem[] = [];
let siguienteId = 1;

function emitir(): void {
  for (const oyente of [...oyentes]) oyente();
}

export function quitarAviso(id: number): void {
  const antes = lista.length;
  lista = lista.filter((aviso) => aviso.id !== id);
  if (lista.length !== antes) emitir();
}

export function avisar(texto: string, opciones: OpcionesAviso = {}): number {
  const id = siguienteId;
  siguienteId += 1;
  const aviso: AvisoItem = {
    id,
    texto,
    accion: opciones.accion,
    tono: opciones.tono ?? 'info',
  };
  lista = [...lista, aviso];
  emitir();
  const temporizador = setTimeout(() => quitarAviso(id), opciones.duracion ?? 4000);
  const comoNodo = temporizador as unknown as { unref?: () => void };
  if (typeof comoNodo.unref === 'function') comoNodo.unref();
  return id;
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

function leerAvisos(): AvisoItem[] {
  return lista;
}

function IconoTono({ tono }: { tono: TonoAviso }) {
  if (tono === 'exito') return <CheckCircle size={20} strokeWidth={1.75} aria-hidden="true" />;
  if (tono === 'error' || tono === 'peligro') {
    return <AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" />;
  }
  return <Info size={20} strokeWidth={1.75} aria-hidden="true" />;
}

export function Avisos() {
  const avisos = useSyncExternalStore<AvisoItem[]>(suscribir, leerAvisos, () => VACIA);
  return (
    <div className="avisos" aria-live="polite" aria-relevant="additions text">
      {avisos.map((aviso) => {
        const textoAccion = aviso.accion?.etiqueta ?? 'Deshacer';
        const alTocar = aviso.accion?.onClick;
        return (
          <div key={aviso.id} className={`avisos__aviso avisos__aviso--${aviso.tono}`} role="status">
            <span className="avisos__icono">
              <IconoTono tono={aviso.tono} />
            </span>
            <span className="avisos__texto">{aviso.texto}</span>
            {aviso.accion ? (
              <button
                type="button"
                className="avisos__accion"
                onClick={() => {
                  alTocar?.();
                  quitarAviso(aviso.id);
                }}
              >
                {textoAccion}
              </button>
            ) : (
              <XCircle className="avisos__adorno" size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}
