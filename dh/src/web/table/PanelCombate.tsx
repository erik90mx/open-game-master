import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { MapOverlay } from '@/app/campaigns/[campaignId]/BattleMapGrid';
import { useBoardCamera } from '@/app/campaigns/[campaignId]/useBoardCamera';
import { usePaintedMap } from '@/app/campaigns/[campaignId]/usePaintedMap';
import { BoardCameraControls } from '@/app/campaigns/[campaignId]/BoardCameraControls';
import type { CampaignView } from '../../shared/types.ts';
import { retratoDe } from '../store/content.ts';
import { useMesa } from '../store/mesa.tsx';
import { useSlice } from '../store/table.ts';
import { Boton } from '../kit/Boton.tsx';
import { Hoja } from '../kit/Hoja.tsx';
import { HojaPersonaje } from '../sheet/HojaPersonaje.tsx';
import { Adversarios } from './Adversarios.tsx';
import { HojaAdversario } from './HojaAdversario.tsx';
import { marcarCasilla } from './intencion.ts';
import {
  bloqueadoresDe,
  caras,
  centroInicial,
  puedeCaminar,
  rutaHasta,
  vistaDeTablero,
  type RutaTablero,
} from './tablero.ts';
import './PanelCombate.css';
import './Tablero.css';

const cargarBattleMapGrid = () => import('@/app/campaigns/[campaignId]/BattleMapGrid');
const BattleMapGrid = lazy(() =>
  cargarBattleMapGrid().then((modulo) => ({ default: modulo.BattleMapGrid })),
);

const SIN_OVERLAY: MapOverlay = {};
const NADA = () => undefined;

function CombateConTablero({
  view,
  onMesa,
}: {
  view: CampaignView;
  onMesa?: () => void;
}) {
  const { id, mine, act, sending, narrating, store } = useMesa();
  const yoId = mine?.character.id ?? null;
  const board = view.scene.board!;

  const [seleccion, setSeleccion] = useState<{ x: number; y: number } | null>(null);
  const [adversarioId, setAdversarioId] = useState<string | null>(null);
  const [companeroId, setCompaneroId] = useState<string | null>(null);
  const [yendo, setYendo] = useState(false);
  const encuadradoRef = useRef<string | null>(null);

  const vista = useMemo(() => vistaDeTablero(view, yoId), [view, yoId]);
  const blockers = useMemo(() => bloqueadoresDe(view), [view]);
  const permiso = useMemo(() => puedeCaminar(view, mine ?? yoId), [view, mine, yoId]);
  const retratos = useMemo(() => caras(view, retratoDe), [view]);
  const painted = usePaintedMap(vista, 'high-fantasy', false);
  const propio = yoId ? vista.tokens.find((token) => token.id === yoId) ?? null : null;
  const propioX = propio?.x;
  const propioY = propio?.y;

  const {
    frameRef,
    attachFrame,
    camera,
    eased,
    reset,
    zoomIn,
    zoomOut,
    centreOn,
    frameProps,
  } = useBoardCamera(vista.width, vista.height, {
    followTurn: false,
    turnTile: null,
    remote: null,
    onRemoteHandled: NADA,
    isDirector: false,
  });

  const claveTablero = `${id}:${vista.mapId}`;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (window.innerWidth >= 1100) {
      encuadradoRef.current = claveTablero;
      return undefined;
    }
    if (propioX === undefined || propioY === undefined) return undefined;
    if (encuadradoRef.current === claveTablero) return undefined;
    let cancelado = false;
    let raf = 0;
    let observador: ResizeObserver | null = null;
    const colocar = (): boolean => {
      if (cancelado) return true;
      const frame = frameRef.current;
      if (!frame || frame.clientWidth <= 0 || frame.clientHeight <= 0) return false;
      const ancho = frame.clientWidth;
      const alto = frame.clientHeight;
      const zoom = Math.min(3, Math.max(1, (40 * vista.width) / ancho + 0.02));
      const casilla = (ancho / vista.width) * zoom;
      const centro = centroInicial({
        marco: { width: ancho, height: alto },
        tablero: { width: vista.width, height: vista.height },
        casilla,
        ficha: { x: propioX, y: propioY },
      });
      centreOn(
        {
          x: (ancho / 2 - centro.x) / casilla - 0.5,
          y: (alto / 2 - centro.y) / casilla - 0.5,
        },
        zoom,
      );
      encuadradoRef.current = claveTablero;
      return true;
    };
    const intentar = (): void => {
      if (colocar()) return;
      const frame = frameRef.current;
      if (frame && typeof ResizeObserver !== 'undefined' && !observador) {
        observador = new ResizeObserver(() => {
          if (colocar()) {
            observador?.disconnect();
            observador = null;
          }
        });
        observador.observe(frame);
      }
      raf = requestAnimationFrame(intentar);
    };
    raf = requestAnimationFrame(intentar);
    return () => {
      cancelado = true;
      cancelAnimationFrame(raf);
      observador?.disconnect();
    };
  }, [claveTablero, propioX, propioY, vista.width, vista.height, centreOn, frameRef]);

  const ruta = useMemo<RutaTablero | null>(() => {
    if (!seleccion || !yoId) return null;
    return rutaHasta(board, yoId, blockers, seleccion.x, seleccion.y);
  }, [seleccion, board, yoId, blockers]);

  const indiceSeleccion = seleccion ? seleccion.y * board.width + seleccion.x : -1;
  const alcanzable = Boolean(
    seleccion && permiso.puede && vista.reachable.includes(indiceSeleccion),
  );

  const overlay = useMemo<MapOverlay>(() => {
    if (!seleccion || !ruta || ruta.path.length === 0 || !propio) return SIN_OVERLAY;
    const casillas = ruta.casillas === 1 ? '1 casilla' : `${ruta.casillas} casillas`;
    return {
      ruler: {
        path: [{ x: propio.x, y: propio.y }, ...ruta.path],
        label: `${casillas}, ${ruta.palabra}`,
        overBudget: !alcanzable,
      },
    };
  }, [seleccion, ruta, propio, alcanzable]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const papeles = new Map(
      vista.tokens.map((token) => [
        token.id,
        token.id === yoId ? 'yo' : token.kind === 'pc' ? 'companero' : 'adversario',
      ]),
    );
    for (const elemento of frame.querySelectorAll<SVGElement>('[data-token-id]')) {
      const tokenId = elemento.dataset.tokenId;
      const papel = tokenId ? papeles.get(tokenId) : undefined;
      if (papel) elemento.setAttribute('data-tablero-ficha', papel);
    }
  });

  const irA = useCallback(
    async (x: number, y: number) => {
      if (yendo || sending) return;
      setYendo(true);
      try {
        const ok = await act.walk({ x, y });
        if (ok) setSeleccion(null);
      } finally {
        setYendo(false);
      }
    },
    [yendo, sending, act],
  );

  const alTocarCasilla = (x: number, y: number): void => {
    if (!yoId || !mine) return;
    if (seleccion && seleccion.x === x && seleccion.y === y) {
      if (alcanzable) void irA(x, y);
      else if (permiso.puede) marcarCasilla({ x, y });
      return;
    }
    const nueva = rutaHasta(board, yoId, blockers, x, y);
    if (nueva.path.length === 0) {
      setSeleccion(null);
      return;
    }
    setSeleccion({ x, y });
  };

  const alTocarToken = (tokenId: string): void => {
    if (!yoId || tokenId === yoId) return;
    if (view.scene.adversaries.some((adversario) => adversario.id === tokenId)) {
      setCompaneroId(null);
      setAdversarioId(tokenId);
      return;
    }
    if (view.characters.some((entrada) => entrada.character.id === tokenId)) {
      setAdversarioId(null);
      setCompaneroId(tokenId);
    }
  };

  const mensajes = useSlice(store, (estado) => estado.messages);
  const live = useSlice(store, (estado) => estado.live);
  let ultimoDj = '';
  for (let indice = mensajes.length - 1; indice >= 0; indice -= 1) {
    const mensaje = mensajes[indice];
    if (mensaje?.kind === 'gm' && mensaje.text.trim()) {
      ultimoDj = mensaje.text.trim();
      break;
    }
  }
  const textoDj = (live?.text ?? '').trim() || (narrating ? 'El DJ piensa…' : ultimoDj);

  const detalleAdversario = adversarioId
    ? view.scene.adversaries.find((adversario) => adversario.id === adversarioId) ?? null
    : null;
  const detalleCompanero = companeroId
    ? view.characters.find((entrada) => entrada.character.id === companeroId) ?? null
    : null;

  const estiloCapa = {
    transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
    transformOrigin: '0 0',
    transition: eased ? 'transform var(--dur-scene) var(--ease-drift)' : 'none',
  } satisfies CSSProperties;

  return (
    <div className="combate">
      <div className="tablero">
        <div
          ref={attachFrame}
          className="tablero__marco"
          style={
            {
              '--tablero-ancho': vista.width,
              '--tablero-alto': vista.height,
              '--tablero-proporcion': vista.width / vista.height,
            } as CSSProperties
          }
          role="group"
          tabIndex={0}
          aria-label="Tablero de combate. Arrastra o usa las flechas para mover la vista; más y menos para acercar; 0 para ver todo."
          {...frameProps}
          onScroll={(evento) => {
            const frame = evento.currentTarget;
            if (frame.scrollTop || frame.scrollLeft) frame.scrollTo(0, 0);
          }}
        >
          <div className="tablero__capa" style={estiloCapa}>
            <Suspense
              fallback={
                <p className="tablero__cargando" role="status">
                  Cargando tablero…
                </p>
              }
            >
              <BattleMapGrid
                view={vista}
                sheets={[]}
                painted={painted}
                genre="high-fantasy"
                faces={retratos}
                overlay={overlay}
                onTileClick={alTocarCasilla}
                onTokenClick={alTocarToken}
                everyTileClickable
                tapPreview={false}
              />
            </Suspense>
          </div>
        </div>
        <BoardCameraControls
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onFit={reset}
          followTurn={null}
          onFollowTurn={NADA}
        />
      </div>

      {seleccion && ruta && ruta.path.length > 0 ? (
        <div className="combate__barra" role="region" aria-label="Camino marcado">
          <p className="combate__distancia">
            {alcanzable
              ? `A ${ruta.casillas} ${ruta.casillas === 1 ? 'casilla' : 'casillas'}, ${ruta.palabra}`
              : `A ${ruta.casillas} ${ruta.casillas === 1 ? 'casilla' : 'casillas'}, ${ruta.palabra}. Llegar pide una tirada.`}
          </p>
          {alcanzable ? (
            <Boton
              variante="principal"
              busy={yendo ? 'Caminando…' : false}
              disabled={!permiso.puede || sending}
              title={!permiso.puede && permiso.motivo ? permiso.motivo : undefined}
              onClick={() => {
                if (seleccion) void irA(seleccion.x, seleccion.y);
              }}
            >
              Caminar aquí
            </Boton>
          ) : (
            <Boton
              variante="secundario"
              onClick={() => {
                if (seleccion) marcarCasilla(seleccion);
              }}
            >
              Intentarlo
            </Boton>
          )}
        </div>
      ) : null}

      {onMesa ? (
        <button type="button" className="combate__ultimo" onClick={onMesa}>
          <span
            className={`combate__ultimo-texto${narrating ? ' combate__ultimo-texto--vivo' : ''}`}
            aria-live={narrating ? 'polite' : undefined}
          >
            {textoDj || 'El DJ aún no ha narrado nada.'}
          </span>
        </button>
      ) : null}

      <div className="combate__inferior">
        <div className="combate__adversarios">
          <Adversarios />
        </div>
        <details className="combate__leyenda">
          <summary>Leyenda</summary>
          <ul>
            <li>
              <span className="combate__muestra combate__muestra--yo" aria-hidden="true" />
              Aro dorado: tu personaje.
            </li>
            <li>
              <span className="combate__muestra combate__muestra--grupo" aria-hidden="true" />
              Aro hueso: tus compañeros.
            </li>
            <li>
              <span className="combate__muestra combate__muestra--enemigo" aria-hidden="true" />
              Aro rojo: adversarios.
            </li>
            <li>
              <span className="combate__muestra combate__muestra--velo" aria-hidden="true" />
              Casillas veladas: hasta donde caminas.
            </li>
          </ul>
        </details>
      </div>

      <HojaAdversario
        adversario={detalleAdversario}
        view={view}
        onCerrar={() => setAdversarioId(null)}
      />
      <Hoja
        abierto={Boolean(detalleCompanero)}
        onCerrar={() => setCompaneroId(null)}
        titulo="Hoja de personaje"
      >
        {detalleCompanero ? <HojaPersonaje view={detalleCompanero} mesa /> : null}
      </Hoja>
    </div>
  );
}

export interface PanelCombateProps {
  onMesa?: () => void;
}

export function PanelCombate({ onMesa }: PanelCombateProps = {}) {
  const { view } = useMesa();
  if (!view) return null;
  if (!view.scene.board) return <Adversarios />;
  return <CombateConTablero view={view} onMesa={onMesa} />;
}

export default PanelCombate;
