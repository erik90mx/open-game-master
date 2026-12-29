import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DiceOverlay } from '@/app/campaigns/[campaignId]/DiceOverlay';
import type { OverlayRoll } from '@/app/campaigns/[campaignId]/DiceOverlay';
import { useReducedMotion } from '@/lib/effects-mode';
import { readStored } from '@/lib/safe-storage';
import type { GmRollData, RollData } from '../../shared/types.ts';
import { Dado } from '../kit/Dado.tsx';
import { useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import { aterrizar, despegar, tirada3d, useEnElAire } from './tirada3d.ts';
import { fraseTiradaDual, fraseTiradaGm, textoDano, tonoResultado } from './reglas.ts';
import './Dados.css';
const CLAVE_DADOS_3D = 'odm:dice3d';
const EVENTO_DADOS_3D = 'odm-dice3d-pref';
const useLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;
function leerDados3d(): boolean {
  return readStored(CLAVE_DADOS_3D) !== 'off';
}
function suscribirDados3d(oyente: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener('storage', oyente);
  window.addEventListener(EVENTO_DADOS_3D, oyente);
  return () => {
    window.removeEventListener('storage', oyente);
    window.removeEventListener(EVENTO_DADOS_3D, oyente);
  };
}
function useDados3d(): boolean {
  return useSyncExternalStore(suscribirDados3d, leerDados3d, leerDados3d);
}
function vibrarCritico(): void {
  if (typeof navigator === 'undefined') return;
  try { navigator.vibrate?.(70); } catch { /* La vibración es opcional. */ }
}
interface Ficha { id: string; data: RollData | GmRollData }

export function Dados() {
  const { store, view } = useMesa();
  const messages = useSlice(store, (estado) => estado.messages);
  const enabled = useDados3d();
  const enAire = useEnElAire();
  const quieto = useReducedMotion();
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const vistaRef = useRef<string | null>(null);
  const vistos = useRef(new Set<string>());
  const ultimaSeq = useRef(0);
  const rolls = messages.map(tirada3d).filter((entrada): entrada is OverlayRoll => entrada !== null).slice(-12);
  const seqFinal = messages.at(-1)?.seq ?? 0;
  const idVista = view?.id ?? null;
  const [clave, setClave] = useState({ ultima: seqFinal, generacion: 0 });
  useLayout(() => {
    setClave((actual) => {
      if (seqFinal === actual.ultima) return actual;
      return seqFinal < actual.ultima
        ? { ultima: seqFinal, generacion: actual.generacion + 1 }
        : { ...actual, ultima: seqFinal };
    });
    if (!idVista) return;
    if (vistaRef.current !== idVista) {
      vistaRef.current = idVista;
      vistos.current = new Set(messages.map((mensaje) => mensaje.id));
      ultimaSeq.current = seqFinal;
      return;
    }
    const previa = ultimaSeq.current;
    for (const mensaje of messages) {
      if (vistos.current.has(mensaje.id)) continue;
      vistos.current.add(mensaje.id);
      if (mensaje.seq <= previa) continue;
      const tirada = tirada3d(mensaje);
      if (tirada) despegar(tirada.roll.id, tirada.seq);
    }
    ultimaSeq.current = seqFinal;
  }, [messages, seqFinal, idVista]);
  useEffect(() => {
    if (!ficha) return undefined;
    const cerrar = (): void => setFicha((actual) => (actual?.id === ficha.id ? null : actual));
    const temporizador = setTimeout(cerrar, 2600);
    const alPulsar = (evento: KeyboardEvent): void => {
      if (evento.key !== 'Escape') return;
      evento.preventDefault();
      cerrar();
    };
    window.addEventListener('keydown', alPulsar);
    return () => {
      clearTimeout(temporizador);
      window.removeEventListener('keydown', alPulsar);
    };
  }, [ficha]);
  if (!view) return null;

  const alCaer = (entrada: OverlayRoll): void => {
    aterrizar(entrada.seq);
    const mensaje = store.get().messages.find((item) => item.id === entrada.roll.id);
    const data = mensaje?.data;
    if (!data || (data.type !== 'duality' && data.type !== 'gm')) return;
    const critico = data.type === 'duality' ? data.outcome === 'crit' : data.crit;
    if (critico) vibrarCritico();
    setFicha({ id: mensaje.id, data });
  };
  let contenido = null;
  if (ficha) {
    const { data } = ficha;
    const esDual = data.type === 'duality';
    const critico = esDual ? data.outcome === 'crit' : data.crit;
    const tono = esDual ? tonoResultado(data.outcome) : critico ? 'miedo' : 'neutro';
    const nombre = esDual
      ? view.characters.find((entrada) => entrada.character.id === data.characterId)?.character.name ?? 'Alguien'
      : data.attacker;
    const frase = esDual ? fraseTiradaDual(data, nombre) : fraseTiradaGm(data);
    contenido = (
      <div
        className={`dados__ficha${critico ? ' dados__ficha--critico' : ''}`}
        role="status"
        onClick={() => setFicha(null)}
      >
        <div className="dados__par">
          {esDual ? (
            <>
              <Dado tono="esperanza" valor={data.hope} tam={56} estado={critico || data.hope >= data.fear ? 'gana' : 'pierde'} />
              <Dado tono="miedo" valor={data.fear} tam={56} estado={critico || data.fear >= data.hope ? 'gana' : 'pierde'} />
            </>
          ) : (
            <Dado tono="neutro" valor={data.d20} tam={56} estado={critico ? 'gana' : 'quieto'} />
          )}
        </div>
        <p className="dados__total">{data.total}</p>
        {critico ? <p className="dados__critico">Crítico</p> : null}
        <p className={`dados__frase dados__frase--${tono}`}>{frase}</p>
        {data.damage ? <p className="dados__dano">Daño: {textoDano(data.damage.total, data.damage.types)}</p> : null}
      </div>
    );
  }
  const veloVisible = !quieto && (enAire.size > 0 || ficha !== null);
  return (
    <>
      {quieto ? null : <div className={`dados__velo${veloVisible ? ' dados__velo--visible' : ''}`} aria-hidden="true" />}
      {contenido}
      <div className="dados__bandeja">
        <DiceOverlay key={`${view.id}:${clave.generacion}`} rolls={rolls} enabled={enabled && !quieto} sounds={true} onStage={alCaer} />
      </div>
    </>
  );
}
export default Dados;
