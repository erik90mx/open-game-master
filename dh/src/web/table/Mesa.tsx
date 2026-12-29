import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { HojaPersonaje } from '../sheet/HojaPersonaje.tsx';
import { useMesa } from '../store/mesa.tsx';
import { go } from '../router.ts';
import { useSlice } from '../store/table.ts';
import { Barra } from './Barra.tsx';
import { Caja } from './Caja.tsx';
import { Cronica, luzDeMesa } from './Cronica.tsx';
import { useEnElAire } from './tirada3d.ts';
import { Dados } from './Dados.tsx';
import { ElegirPersonaje, FranjaPersonaje } from './FranjaPersonaje.tsx';
import { Red } from '../kit/Red.tsx';
import { Boton } from '../kit/Boton.tsx';
import { Mano } from './Mano.tsx';
import { PanelEspera } from './PanelEspera.tsx';
import { Adversarios } from './Adversarios.tsx';
import { ShareCampaignProvider } from '@/components/share/share-context';
import { ThemeOrnaments } from '@/components/ThemeOrnaments';
import { useT } from '@/lib/locale';
import { miembrosMotor, noLeidos, notasPendientes, useNotas, useSideChat } from './datos.ts';
import {
  buildPanelTabs,
  claveRefresco,
  esPestana,
  type PestanaDef,
} from './pestanas.ts';
import { useMemoriaPanel, usePestanas } from './usePestanas.ts';
import './Mesa.css';
import './Datos.css';

const PanelGrupo = lazy(() => import('./PanelGrupo.tsx').then((modulo) => ({ default: modulo.PanelGrupo })));
const PanelMapa = lazy(() => import('./PanelMapa.tsx').then((modulo) => ({ default: modulo.PanelMapa })));
const PanelHistoria = lazy(() => import('./PanelHistoria.tsx').then((modulo) => ({ default: modulo.PanelHistoria })));
const PanelNotas = lazy(() => import('./PanelNotas.tsx').then((modulo) => ({ default: modulo.PanelNotas })));
const PanelChat = lazy(() => import('./PanelChat.tsx').then((modulo) => ({ default: modulo.PanelChat })));
const PanelCombate = lazy(() => import('./PanelCombate.tsx').then((modulo) => ({ default: modulo.PanelCombate })));
const RailMesa = lazy(() => import('./RailMesa.tsx').then((modulo) => ({ default: modulo.RailMesa })));
const BarraTabBar = lazy(() => import('./BarraTabBar.tsx').then((modulo) => ({ default: modulo.BarraTabBar })));

interface MedidasVista {
  alto: number;
  top: number;
  teclado: boolean;
  ancha: boolean;
}

interface SentinelComo {
  release?: () => Promise<void>;
  addEventListener?: (tipo: string, oyente: () => void) => void;
}

interface NavigatorConWakeLock {
  wakeLock?: { request(tipo: 'screen'): Promise<SentinelComo> };
}

function useMedidasVista(): MedidasVista | null {
  const [medidas, setMedidas] = useState<MedidasVista | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    const calcular = (): void => {
      const alto = vv ? vv.height : window.innerHeight;
      const top = vv ? vv.offsetTop : 0;
      const teclado = Boolean(vv && window.innerHeight - vv.height > 120);
      const ancha = window.innerWidth >= 1100;
      setMedidas((anterior) => {
        if (
          anterior &&
          Math.abs(anterior.alto - alto) < 1 &&
          Math.abs(anterior.top - top) < 1 &&
          anterior.teclado === teclado &&
          anterior.ancha === ancha
        ) {
          return anterior;
        }
        return { alto, top, teclado, ancha };
      });
    };
    calcular();
    vv?.addEventListener('resize', calcular);
    vv?.addEventListener('scroll', calcular);
    window.addEventListener('resize', calcular);
    return () => {
      vv?.removeEventListener('resize', calcular);
      vv?.removeEventListener('scroll', calcular);
      window.removeEventListener('resize', calcular);
    };
  }, []);

  return medidas;
}

function abriendo() {
  return (
    <p className="datos-estado" role="status">
      Abriendo…
    </p>
  );
}

export function Mesa() {
  const { id, store, view, mine, pending, pendingIsMine, isOwner, me, narrating, sending, act } =
    useMesa();
  const conectado = useSlice(store, (estado) => estado.connected);
  const side = useSlice(store, (estado) => estado.side);
  const mensajes = useSlice(store, (estado) => estado.messages);
  const enAire = useEnElAire();
  const luz = useMemo(() => luzDeMesa(mensajes, enAire), [mensajes, enAire]);
  const medidas = useMedidasVista();
  const t = useT();
  const jugando = view?.status === 'playing';
  const terminada = view?.status === 'finished';
  const caido =
    mine && (mine.character.status === 'dead' || mine.character.status === 'retired') ? mine : null;
  const tengoPersonaje = Boolean(mine && !caido);
  const esDown = mine?.character.status === 'down';
  const otroAlive = Boolean(
    mine &&
      view?.characters.some(
        (entrada) =>
          entrada.character.id !== mine.character.id && entrada.character.status === 'alive',
      ),
  );
  const ancha = medidas?.ancha ?? false;
  const clave = claveRefresco(view ?? null);
  const notas = useNotas(id, side, clave);
  const chat = useSideChat(id, side, clave);

  useEffect(() => {
    const html = document.documentElement;
    const cuerpo = document.body;
    const previoHtml = html.style.overflow;
    const previoCuerpo = cuerpo.style.overflow;
    html.style.overflow = 'hidden';
    cuerpo.style.overflow = 'hidden';
    return () => {
      html.style.overflow = previoHtml;
      cuerpo.style.overflow = previoCuerpo;
    };
  }, []);

  useEffect(() => {
    if (!jugando || typeof navigator === 'undefined') return;
    let activo = true;
    let sentinel: SentinelComo | null = null;

    const pedir = async (): Promise<void> => {
      const nav = navigator as unknown as NavigatorConWakeLock;
      if (!nav.wakeLock) return;
      try {
        const obtenido = await nav.wakeLock.request('screen');
        if (!activo) {
          try {
            await obtenido.release?.();
          } catch {
            // Ya se liberó.
          }
          return;
        }
        sentinel = obtenido;
        obtenido.addEventListener?.('release', () => {
          sentinel = null;
        });
      } catch {
        // El navegador puede negar el bloqueo; la mesa sigue funcionando.
      }
    };

    void pedir();
    const alVolver = (): void => {
      if (document.visibilityState === 'visible' && activo && !sentinel) void pedir();
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      activo = false;
      document.removeEventListener('visibilitychange', alVolver);
      try {
        void sentinel?.release?.();
      } catch {
        // Sin bloqueo activo.
      }
    };
  }, [jugando]);

  const enCombate = Boolean(
    view && view.scene.kind === 'combat' && view.scene.adversaries.length > 0,
  );
  const hayTablero = Boolean(view?.scene.board);
  const tabs: PestanaDef[] = buildPanelTabs(t, {
    enCombate,
    miembros: view?.members.length ?? 0,
  });
  const idsDisponibles = tabs.flatMap(([tab]) => (esPestana(tab) ? [tab] : []));
  const { pestana: pestanaActiva, irAPestana } = usePestanas({
    ancha,
    enCombate,
    disponibles: idsDisponibles,
  });
  const { panelRef, alDesplazarPanel } = useMemoriaPanel(pestanaActiva);

  const miembros = useMemo(
    () => miembrosMotor(view?.members ?? [], view?.ownerId ?? ''),
    [view?.members, view?.ownerId],
  );
  const pendientesNotas = isOwner ? notasPendientes(notas.datos).length : 0;
  const chatNoLeidos = noLeidos(chat.datos);

  const estilo = medidas
    ? ({
        '--mesa-alto': `${medidas.alto}px`,
        '--mesa-top': `${medidas.top}px`,
      } as CSSProperties)
    : undefined;

  const itemsRail = tabs.flatMap(([tab, etiqueta, Icono, pista]) =>
    esPestana(tab)
      ? [
          {
            value: tab,
            label: etiqueta,
            icon: Icono,
            tip: pista,
            badge:
              tab === 'chat'
                ? chatNoLeidos || undefined
                : tab === 'notes' && isOwner
                  ? pendientesNotas || undefined
                  : undefined,
          },
        ]
      : [],
  );

  const contenidoPanel = (() => {
    switch (pestanaActiva) {
      case 'party':
        return <PanelGrupo />;
      case 'battle':
        return <PanelCombate />;
      case 'map':
        return <PanelMapa />;
      case 'story':
        return <PanelHistoria />;
      case 'notes':
        return (
          <PanelNotas
            campaignId={id}
            notas={notas.datos}
            miembros={miembros}
            meUserId={me?.id ?? ''}
            steersStory={isOwner}
            cargando={notas.cargando}
            error={notas.error}
            recargar={notas.recargar}
          />
        );
      case 'chat':
        return (
          <PanelChat
            campaignId={id}
            miembros={miembros}
            meUserId={me?.id ?? ''}
            hilos={chat.datos}
            cargando={chat.cargando}
            error={chat.error}
            recargar={chat.recargar}
          />
        );
      default:
        return null;
    }
  })();

  const combateCentro = !ancha && enCombate && hayTablero && pestanaActiva === 'battle';
  const mostrarPanel = pestanaActiva !== null && !combateCentro;
  const clasesMesa = [
    'mesa',
    medidas?.teclado ? 'mesa--teclado' : '',
    !ancha && mostrarPanel ? 'mesa--panel' : '',
    enCombate && hayTablero && pestanaActiva === 'battle' ? 'mesa--combate' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <ShareCampaignProvider value={{ campaignId: id, campaignName: view?.title ?? '' }}>
      <div className={clasesMesa} style={estilo}>
        <div className="mesa__luz" data-tramo={luz} aria-hidden="true" />
        {ancha ? <ThemeOrnaments surface="table" /> : null}
        {!conectado ? (
          <div className="mesa__reconectando" role="status" aria-label="Reconectando con la mesa">
            <span className="sr-only">Reconectando…</span>
          </div>
        ) : null}
        <Red tipo="zona" resetKeys={[id, view?.version]}>
          <Barra />
        </Red>
        <div className="mesa__cuerpo">
          <aside className="mesa__hoja" aria-label="Hoja del personaje">
            <Red
              tipo="zona"
              resetKeys={[mine?.character.id, view?.version, view?.status, medidas?.ancha]}
            >
              {terminada ? (
                mine ? <HojaPersonaje view={mine} mesa /> : null
              ) : tengoPersonaje && mine ? (
                <HojaPersonaje view={mine} mesa />
              ) : ancha ? (
                <ElegirPersonaje caido={caido} />
              ) : null}
            </Red>
          </aside>
          <div className="mesa__centro">
            {enCombate ? (
              <div className="mesa__adversarios-movil">
                <Red tipo="zona" resetKeys={[view?.version, view?.scene.adversaries.length]}>
                  <Adversarios />
                </Red>
              </div>
            ) : null}
            <div className="mesa__cronica">
              {combateCentro ? (
                <Red tipo="zona" resetKeys={[pestanaActiva, id]}>
                  <Suspense fallback={abriendo()}>
                    <PanelCombate onMesa={() => irAPestana(null)} />
                  </Suspense>
                </Red>
              ) : null}
              <Cronica visible={ancha || pestanaActiva === null} />
            </div>
            {terminada ? (
              <div className="mesa__cierre" role="status">
                <p>Esta partida terminó. La historia se queda aquí para leerla.</p>
                <Boton variante="secundario" onClick={() => go('/')}>
                  Ir al inicio
                </Boton>
              </div>
            ) : (
              <>
                {tengoPersonaje ? (
                  <div className="mesa__franja">
                    <Red tipo="zona" resetKeys={[mine!.character.id, view?.version]}>
                      <FranjaPersonaje />
                    </Red>
                  </div>
                ) : ancha ? null : (
                  <div className="mesa__elegir">
                    <Red tipo="zona" resetKeys={[view?.id, view?.version]}>
                      <ElegirPersonaje caido={caido} />
                    </Red>
                  </div>
                )}
                {pending ? (
                  <div className="mesa__panel-espera">
                    <Red tipo="zona" resetKeys={[pending.id, pending.type, view?.version]}>
                      <PanelEspera />
                    </Red>
                  </div>
                ) : tengoPersonaje ? (
                  esDown ? (
                    <>
                      <div className="mesa__cierre" role="status">
                        <p>
                          {otroAlive
                            ? `${mine!.character.name} está inconsciente. Despierta si alguien le cura 1 PV o al terminar un descanso largo.`
                            : `${mine!.character.name} está inconsciente y no queda nadie en pie. Despierta al terminar un descanso largo.`}
                        </p>
                        {!otroAlive ? (
                          <Boton
                            variante="principal"
                            disabled={narrating || sending}
                            onClick={() => {
                              void act.rest('long');
                            }}
                          >
                            Descanso largo
                          </Boton>
                        ) : null}
                      </div>
                      {(view?.members.length ?? 0) >= 2 ? (
                        <div className="mesa__caja">
                          <Red tipo="zona" resetKeys={[id, view?.turn.status]}>
                            <Caja />
                          </Red>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <div className="mesa__mano">
                        <Red tipo="zona" resetKeys={[mine!.character.id, view?.version]}>
                          <Mano />
                        </Red>
                      </div>
                      <div className="mesa__caja">
                        <Red tipo="zona" resetKeys={[id, view?.turn.status]}>
                          <Caja />
                        </Red>
                      </div>
                    </>
                  )
                ) : null}
              </>
            )}
          </div>
          {mostrarPanel ? (
            <aside
              ref={panelRef}
              className="mesa__panel"
              aria-label="Panel de la partida"
              onScroll={alDesplazarPanel}
            >
              <Red tipo="zona" resetKeys={[pestanaActiva, id]}>
                <Suspense fallback={abriendo()}>{contenidoPanel}</Suspense>
              </Red>
            </aside>
          ) : null}
          {ancha ? (
            <nav className="mesa__rail motor" aria-label="Pestañas de la mesa">
              <Suspense fallback={<span className="mesa__rail-espera" aria-hidden="true" />}>
                <RailMesa
                  items={itemsRail}
                  value={pestanaActiva ?? 'party'}
                  onChange={(valor) => irAPestana(valor)}
                />
              </Suspense>
            </nav>
          ) : null}
        </div>
        {!ancha ? (
          <footer className="mesa__inferior">
            {!terminada && pendingIsMine && mostrarPanel ? (
              <div className="mesa__pendiente">
                <span className="mesa__pendiente-texto">Te toca responder</span>
                <Boton
                  variante="secundario"
                  className="mesa__pendiente-boton"
                  onClick={() => irAPestana(null)}
                >
                  Ir a la mesa
                </Boton>
              </div>
            ) : null}
            <div className="mesa__barra motor">
              <Suspense fallback={null}>
                <BarraTabBar
                  tabs={tabs}
                  panelActivo={pestanaActiva}
                  onMesa={() => irAPestana(null)}
                  onPanel={(tab) => irAPestana(tab)}
                  chatUnread={chatNoLeidos}
                  pendingCount={pendientesNotas}
                  steersStory={isOwner}
                />
              </Suspense>
            </div>
          </footer>
        ) : null}
        <Red tipo="zona">
          <Dados />
        </Red>
      </div>
    </ShareCampaignProvider>
  );
}

export default Mesa;
