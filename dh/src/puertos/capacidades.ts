// Lo que ofrece el servidor del 5e. Los paneles de la mesa no usan nada de eso; ajustes,
// panel y dictado sí, y van dentro de `CapacidadesReales`.
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { useCapabilities as delServidor, type ClientCapabilities } from '../../../src/lib/use-capabilities.ts';
import { IDIOMA } from '../idiomas/cliente.ts';

export * from '../../../src/lib/use-capabilities.ts';

// Todo apagado, y no null: con null el motor supone que sí hay.
const NADA: ClientCapabilities = {
  language: IDIOMA,
  story: { configured: false, reachable: false },
  utility: { configured: false },
  images: { configured: false, reachable: false, backend: '' },
  tts: { builtin: false, configured: false, reachable: false },
  stt: { configured: false, backend: 'none' },
  voice: { enabled: false, mode: '', transcribes: false },
  features: {},
};
const Capacidades = createContext<ClientCapabilities | null>(NADA);

export function useCapabilities(): ClientCapabilities | null {
  return useContext(Capacidades);
}

export function CapacidadesReales({ children }: { children: ReactNode }) {
  return createElement(Capacidades.Provider, { value: delServidor() }, children);
}
