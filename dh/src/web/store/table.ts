// Almacén de una mesa: SSE propio con reconexión, páginas anteriores y trozos en vivo.
import { useRef, useSyncExternalStore } from 'react';
import type { LiveEvent } from '../../shared/types.ts';
import { ApiError, SIN_CONEXION, getCampaign, getCampaigns, getMessages, urlEventos } from '../api.ts';
import type { TableState } from './merge.ts';
import { estadoInicialTabla, mergeLiveEvent, unirMensajes } from './merge.ts';
import { suscribirTraduccion, traduceEstado } from './traduce.ts';

export type { TableState } from './merge.ts';

export interface TableStore {
  get(): TableState;
  subscribe(oyente: () => void): () => void;
  open(): void;
  loadMore(): Promise<void>;
  close(): void;
}

const REINTENTOS = [1000, 2000, 5000, 10000];
const NO_EXISTE = 'Esta partida ya no existe o no eres parte de ella.';

export function createTable(id: string): TableStore {
  let crudo: TableState = estadoInicialTabla();
  let estado: TableState = crudo;
  const oyentes = new Set<() => void>();
  let fuente: EventSource | null = null;
  let temporizador: ReturnType<typeof setTimeout> | null = null;
  let intento = 0;
  let cerrado = false;
  let perdida = false;
  let recibidoHello = false;
  let verificando = false;
  let cargandoMas = false;
  let escuchandoVisibilidad = false;

  const emitir = (): void => {
    for (const oyente of [...oyentes]) oyente();
  };

  const actualizar = (siguiente: TableState): void => {
    if (siguiente === crudo) return;
    crudo = siguiente;
    estado = traduceEstado(crudo);
    emitir();
  };

  suscribirTraduccion(() => {
    if (cerrado) return;
    const siguiente = traduceEstado(crudo);
    if (siguiente === estado) return;
    estado = siguiente;
    emitir();
  });

  const limpiarTemporizador = (): void => {
    if (temporizador !== null) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  };

  const cerrarFuente = (): void => {
    if (fuente) {
      fuente.onopen = null;
      fuente.onerror = null;
      fuente.onmessage = null;
      try {
        fuente.close();
      } catch {
        // Ya estaba cerrada.
      }
      fuente = null;
    }
  };

  const marcarPerdida = (): void => {
    perdida = true;
    limpiarTemporizador();
    cerrarFuente();
    actualizar({
      ...crudo,
      connected: false,
      error: new ApiError(404, NO_EXISTE),
    });
  };

  const verificarExistencia = async (): Promise<void> => {
    if (verificando || cerrado || perdida || recibidoHello) return;
    verificando = true;
    try {
      const campana = await getCampaign(id);
      if (cerrado || recibidoHello || perdida) return;
      actualizar({ ...crudo, view: campana });
    } catch (error) {
      if (cerrado) return;
      if (error instanceof ApiError && error.status === 404) marcarPerdida();
    } finally {
      verificando = false;
    }
  };

  const verificarMembresia = async (): Promise<void> => {
    if (verificando || cerrado || perdida) return;
    verificando = true;
    try {
      const lista = await getCampaigns();
      if (cerrado || perdida) return;
      if (!lista.some((campana) => campana.id === id)) marcarPerdida();
    } catch {
      // Si falla la red, seguimos reintentando la conexión.
    } finally {
      verificando = false;
    }
  };

  const programarReconexion = (): void => {
    if (cerrado || perdida) return;
    limpiarTemporizador();
    const espera = REINTENTOS[Math.min(intento, REINTENTOS.length - 1)] ?? 10000;
    intento += 1;
    temporizador = setTimeout(() => {
      temporizador = null;
      conectar();
    }, espera);
    const comoNodo = temporizador as unknown as { unref?: () => void };
    comoNodo.unref?.();
  };

  const manejarEvento = (evento: MessageEvent<string>): void => {
    let datos: LiveEvent;
    try {
      datos = JSON.parse(evento.data) as LiveEvent;
    } catch {
      return;
    }
    if (!datos || typeof datos !== 'object' || typeof (datos as { type?: unknown }).type !== 'string') return;
    if (datos.type === 'hello' || datos.type === 'reset') {
      recibidoHello = true;
      perdida = false;
    }
    actualizar(mergeLiveEvent(crudo, datos));
  };

  const conectar = (): void => {
    if (cerrado || perdida) return;
    if (typeof EventSource === 'undefined') {
      actualizar({ ...crudo, connected: false, error: new ApiError(0, SIN_CONEXION) });
      if (!recibidoHello) void verificarExistencia();
      return;
    }
    cerrarFuente();
    try {
      fuente = new EventSource(urlEventos(id));
    } catch {
      actualizar({ ...crudo, connected: false, error: new ApiError(0, SIN_CONEXION) });
      if (!recibidoHello) void verificarExistencia();
      programarReconexion();
      return;
    }
    fuente.onopen = () => {
      intento = 0;
      limpiarTemporizador();
      actualizar({ ...crudo, connected: true, error: null });
    };
    fuente.onmessage = manejarEvento;
    fuente.onerror = () => {
      if (cerrado || perdida) return;
      cerrarFuente();
      actualizar({ ...crudo, connected: false, error: new ApiError(0, SIN_CONEXION) });
      if (!recibidoHello) void verificarExistencia();
      else void verificarMembresia();
      programarReconexion();
    };
  };

  const alCambiarVisibilidad = (): void => {
    if (cerrado || perdida || typeof document === 'undefined') return;
    if (document.visibilityState === 'visible') {
      limpiarTemporizador();
      intento = 0;
      conectar();
    }
  };

  const instalarVisibilidad = (): void => {
    if (escuchandoVisibilidad || typeof document === 'undefined') return;
    escuchandoVisibilidad = true;
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
  };

  const quitarVisibilidad = (): void => {
    if (!escuchandoVisibilidad || typeof document === 'undefined') return;
    escuchandoVisibilidad = false;
    document.removeEventListener('visibilitychange', alCambiarVisibilidad);
  };

  conectar();
  instalarVisibilidad();

  return {
    get: () => estado,
    subscribe: (oyente) => {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },
    open: () => {
      if (perdida) return;
      if (!cerrado) {
        instalarVisibilidad();
        if (!fuente && temporizador === null) conectar();
        return;
      }
      cerrado = false;
      intento = 0;
      instalarVisibilidad();
      conectar();
    },
    loadMore: async () => {
      if (cargandoMas || !crudo.hasMore || cerrado || perdida) return;
      const primero = crudo.messages[0];
      if (!primero) return;
      cargandoMas = true;
      try {
        const pagina = await getMessages(id, primero.seq);
        const messages = unirMensajes(crudo.messages, pagina.messages);
        actualizar({ ...crudo, messages, hasMore: pagina.hasMore, error: null });
      } catch (error) {
        const apiError = error instanceof ApiError ? error : new ApiError(0, SIN_CONEXION);
        actualizar({ ...crudo, error: apiError });
      } finally {
        cargandoMas = false;
      }
    },
    close: () => {
      if (cerrado) return;
      cerrado = true;
      limpiarTemporizador();
      cerrarFuente();
      quitarVisibilidad();
    },
  };
}

export function useSlice<T>(store: TableStore, selector: (estado: TableState) => T): T {
  const cache = useRef<{ estado: TableState | null; valor: T | undefined; tiene: boolean }>({
    estado: null,
    valor: undefined,
    tiene: false,
  });
  const getSnapshot = (): T => {
    const actual = store.get();
    const guardado = cache.current;
    if (guardado.estado === actual && guardado.tiene) return guardado.valor as T;
    const siguiente = selector(actual);
    if (guardado.tiene && Object.is(guardado.valor, siguiente)) {
      guardado.estado = actual;
      return guardado.valor as T;
    }
    guardado.estado = actual;
    guardado.valor = siguiente;
    guardado.tiene = true;
    return siguiente;
  };
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
