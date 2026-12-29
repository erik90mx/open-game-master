// El tablero de combate de la mesa: convierte la vista del juego en la que
// dibuja Open Game Master y resuelve caminos, alcance y permisos sin tocar
// el estado del servidor.
import type { HealthWord, PlayerMapView } from '../../puertos/tipos/BattleMapView.d.ts';
import type {
  AdversaryView,
  Board,
  CampaignView,
  Character,
  CharacterView,
  Range,
  Square,
} from '../../shared/types.ts';
import { gap, rangeOfGap, spotToHit, walkable } from '../../engine/board.ts';
import { conditionLabel } from '../../engine/conditions.ts';
import { findPath } from '@/lib/battlemap/movement';
import { coverBetween } from '@/lib/battlemap/los';
import { NOMBRE_DISTANCIA } from '../labels.ts';

export interface PermisoCaminar {
  puede: boolean;
  motivo: string | null;
}

export interface RutaTablero {
  path: Square[];
  casillas: number;
  palabra: string;
}

type Sujeto = string | CharacterView | Character | null | undefined;

const SALUD: Record<AdversaryView['health'], HealthWord> = {
  fresh: 'unharmed',
  hurt: 'scratched',
  bloodied: 'bloodied',
  nearly: 'critical',
  down: 'down',
};

const NOMBRES_CONDICION: Record<string, string> = {
  vulnerable: 'Vulnerable',
  restrained: 'Apresado',
  hidden: 'Oculto',
  unconscious: 'Inconsciente',
};

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function etiquetaCondicion(condicion: { id: string; name: string }): string {
  const nombre = (condicion.name ?? '').trim();
  const porId = normalizar(condicion.id ?? '');
  if (NOMBRES_CONDICION[porId]) return NOMBRES_CONDICION[porId]!;
  const porNombre = normalizar(nombre);
  if (NOMBRES_CONDICION[porNombre]) return NOMBRES_CONDICION[porNombre]!;
  return conditionLabel(nombre || condicion.id);
}

function esApresado(character: Character): boolean {
  return (character.conditions ?? []).some((condicion) => {
    const id = normalizar(condicion.id ?? '');
    return id === 'restrained' || id === 'apresado' || id === 'apresada';
  });
}

function personajeDe(view: CampaignView, yo: Sujeto): { character: Character } | null {
  if (!yo) return null;
  if (typeof yo === 'string') {
    const entrada = view.characters.find((item) => item.character.id === yo);
    return entrada ? { character: entrada.character } : null;
  }
  if ('character' in yo && yo.character) return { character: yo.character };
  if ('id' in yo && 'status' in yo) return { character: yo as Character };
  return null;
}

function nombreDePersonaje(view: CampaignView, id: string): string {
  return view.characters.find((entrada) => entrada.character.id === id)?.character.name ?? id;
}

function motivoEspera(view: CampaignView): string | null {
  const pending = view.turn.pending;
  if (pending) {
    let nombres: string[] = [];
    if (pending.type === 'rest') {
      nombres = Object.entries(pending.choices)
        .filter(([, eleccion]) => eleccion === null)
        .map(([id]) => nombreDePersonaje(view, id));
      if (nombres.length === 0) nombres = ['el grupo'];
    } else if ('characterId' in pending) {
      nombres = [nombreDePersonaje(view, pending.characterId)];
    }
    if (nombres.length > 0) return `Hay una espera pendiente de ${nombres.join(', ')}.`;
    return 'Hay una espera pendiente.';
  }
  if ((view.turn.queue?.length ?? 0) > 0) return 'Hay una espera pendiente.';
  return null;
}

/** Los adversarios en pie que el servidor usa como rivales que bloquean el paso. */
export function bloqueadoresDe(view: CampaignView): Set<string> {
  return new Set(
    view.scene.adversaries
      .filter((adversario) => !adversario.defeated && adversario.health !== 'down')
      .map((adversario) => adversario.id),
  );
}

export function puedeCaminar(view: CampaignView, yo: Sujeto): PermisoCaminar {
  if (view.turn.status === 'thinking' || view.turn.status === 'writing') {
    return { puede: false, motivo: 'El DJ está narrando; espera un momento.' };
  }
  const espera = motivoEspera(view);
  if (espera) return { puede: false, motivo: espera };
  if (!view.scene.board) {
    return { puede: false, motivo: 'No hay un tablero de combate abierto.' };
  }
  const personaje = personajeDe(view, yo);
  if (!personaje) {
    return { puede: false, motivo: 'Elige un personaje antes de jugar.' };
  }
  const { character } = personaje;
  if (character.status !== 'alive') {
    return { puede: false, motivo: `${character.name} no puede actuar ahora mismo.` };
  }
  if (esApresado(character)) {
    return { puede: false, motivo: `${character.name} está Apresado y no puede moverse.` };
  }
  return { puede: true, motivo: null };
}

export type RetratoDe = (character: Pick<Character, 'portrait' | 'classId'>) => string | null;

/** Retrato de cada personaje o adversario, por su id. */
export function caras(
  view: CampaignView,
  retrato: RetratoDe = (character) => character.portrait,
): Map<string, string> {
  const retratos = new Map<string, string>();
  for (const entrada of view.characters) {
    const src = retrato(entrada.character);
    if (src) retratos.set(entrada.character.id, src);
  }
  for (const adversario of view.scene.adversaries) {
    if (adversario.portrait) retratos.set(adversario.id, adversario.portrait);
  }
  return retratos;
}

/** La vista del tablero tal como la dibuja Open Game Master. */
export function vistaDeTablero(view: CampaignView, yoId: string | null): PlayerMapView {
  const board = view.scene.board;
  if (!board) throw new Error('La partida no tiene tablero.');
  const personajes = new Map(view.characters.map((entrada) => [entrada.character.id, entrada.character]));
  const adversarios = new Map(view.scene.adversaries.map((adversario) => [adversario.id, adversario]));
  const tokenConditions: PlayerMapView['tokenConditions'] = {};
  const tokenHealth: PlayerMapView['tokenHealth'] = {};
  const tokens: PlayerMapView['tokens'] = [];

  for (const ficha of board.tokens) {
    const adversario = adversarios.get(ficha.id);
    if (adversario) {
      if (adversario.defeated) continue;
      tokens.push({
        id: ficha.id,
        kind: 'enemy',
        refId: ficha.id,
        name: adversario.name,
        x: ficha.x,
        y: ficha.y,
        mine: ficha.id === yoId,
        down: adversario.health === 'down',
        hidden: false,
        light: null,
        stamp: '',
      });
      tokenHealth[ficha.id] = SALUD[adversario.health] ?? 'unharmed';
      if (adversario.conditions.length > 0) {
        tokenConditions[ficha.id] = adversario.conditions.map((condicion) => ({
          id: condicion.id,
          label: etiquetaCondicion(condicion),
        }));
      }
      continue;
    }
    const personaje = personajes.get(ficha.id);
    tokens.push({
      id: ficha.id,
      kind: ficha.kind,
      refId: ficha.id,
      name: personaje?.name ?? ficha.id,
      x: ficha.x,
      y: ficha.y,
      mine: ficha.id === yoId,
      down: personaje ? personaje.status === 'down' || personaje.status === 'dead' : false,
      hidden: false,
      light: null,
      stamp: '',
    });
    if (personaje?.conditions?.length) {
      tokenConditions[ficha.id] = personaje.conditions.map((condicion) => ({
        id: condicion.id,
        label: etiquetaCondicion(condicion),
      }));
    }
  }

  const propio = tokens.find((token) => token.mine) ?? null;
  const permiso = propio && yoId ? puedeCaminar(view, yoId) : { puede: false, motivo: null };
  const reachable = permiso.puede && yoId
    ? [...walkable(board, yoId, bloqueadoresDe(view)).keys()].sort((a, b) => a - b)
    : [];
  const total = board.width * board.height;
  const todas = Array.from({ length: total }, (_, indice) => indice);
  const resolviendo = view.turn.status === 'thinking' || view.turn.status === 'writing';
  const ultimoActivado = view.turn.activated.at(-1);
  const activo = resolviendo && ultimoActivado ? adversarios.get(ultimoActivado) : undefined;
  const turn = activo && !activo.defeated ? { tokenId: activo.id, round: 1 } : null;
  const outdoors = board.theme !== 'cave' && board.theme !== 'interior';

  return {
    mapId: board.id,
    width: board.width,
    height: board.height,
    ambient: board.ambient,
    outdoors,
    theme: board.theme,
    terrain: board.terrain,
    backdrop: null,
    skin: { id: '', bind: {} },
    visible: [...todas],
    explored: [...todas],
    tokens,
    lights: board.lights.map((luz) => ({ ...luz })),
    reachable,
    budgetLeft: 0,
    myTokenId: propio?.id ?? null,
    round: 1,
    currentTurnName: activo?.name ?? '',
    board: 'fight',
    fullVision: true,
    labels: [],
    drawings: [],
    tokenConditions,
    edges: {},
    tokenHealth,
    tokenAuras: {},
    tokenFootprint: {},
    tokenElevation: {},
    turn,
    targets: {},
    intents: [],
    spellZones: [],
  };
}

function listaDeBloqueadores(blockers: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  return blockers instanceof Set ? blockers : new Set(blockers ?? []);
}

/**
 * Camino desde la ficha propia hasta una casilla. Los adversarios en pie
 * bloquean; los compañeros se atraviesan pero no se pueden pisar al final.
 */
export function rutaHasta(
  board: Board,
  yoId: string,
  blockers: ReadonlySet<string> | readonly string[],
  x: number,
  y: number,
): RutaTablero {
  const from = board.tokens.find((token) => token.id === yoId);
  const vacia: RutaTablero = { path: [], casillas: 0, palabra: '' };
  if (!from) return vacia;
  if (x < 0 || y < 0 || x >= board.width || y >= board.height) return vacia;
  if (from.x === x && from.y === y) return vacia;
  if (board.tokens.some((token) => token.id !== yoId && token.x === x && token.y === y)) {
    return vacia;
  }
  const bloquean = listaDeBloqueadores(blockers);
  const occupied = new Set<number>();
  const passable = new Set<number>();
  for (const token of board.tokens) {
    if (token.id === yoId) continue;
    const indice = token.y * board.width + token.x;
    occupied.add(indice);
    if (!bloquean.has(token.id)) passable.add(indice);
  }
  const path =
    findPath(board.terrain, board.width, board.height, occupied, from, { x, y }, 1, false, { passable }) ?? [];
  if (path.length === 0) return vacia;
  const casillas = path.length;
  const palabra = NOMBRE_DISTANCIA[rangeOfGap(casillas)] ?? '';
  return { path, casillas, palabra };
}

function rangoBase(base: Range | 'self' | undefined): base is Range {
  return typeof base === 'string' && base !== 'self';
}

/** Adversarios a los que se llega con una acción de alcance `base`. */
export function alcance(
  view: CampaignView,
  yoId: string,
  base: Range | 'self' | undefined,
  still = false,
): string[] {
  const board = view.scene.board;
  if (!board) return [];
  const vivos = view.scene.adversaries.filter(
    (adversario) => !adversario.defeated && board.tokens.some((token) => token.id === adversario.id),
  );
  if (base === 'self') return [];
  if (base === undefined) return vivos.map((adversario) => adversario.id);
  if (!rangoBase(base)) return [];
  if (!board.tokens.some((token) => token.id === yoId)) return [];
  const blockers = bloqueadoresDe(view);
  return vivos
    .filter((adversario) => {
      const spot = spotToHit(board, yoId, [adversario.id], base, { still, blockers });
      return spot !== null;
    })
    .map((adversario) => adversario.id);
}

/** Si para alcanzar al blanco hay que dar algún paso desde donde se está. */
export function necesitaAcercarse(
  view: CampaignView,
  yoId: string,
  targetId: string,
  base: Range | 'self' | undefined,
  still = false,
): boolean {
  const board = view.scene.board;
  if (!board || !rangoBase(base)) return false;
  const propio = board.tokens.find((token) => token.id === yoId);
  if (!propio) return false;
  const spot = spotToHit(board, yoId, [targetId], base, {
    still,
    blockers: bloqueadoresDe(view),
  });
  if (!spot) return false;
  return spot.x !== propio.x || spot.y !== propio.y;
}

/** El motivo cuando ningún adversario queda al alcance con el tablero abierto. */
export function motivoSinAlcance(view: CampaignView, yoId: string, _still = false): string {
  const vivos = view.scene.adversaries.filter((adversario) => !adversario.defeated);
  if (vivos.length === 0) return 'No hay adversarios en la escena.';
  const board = view.scene.board;
  const propio = board?.tokens.find((token) => token.id === yoId);
  let mejor: { nombre: string; distancia: number } | null = null;
  if (board && propio) {
    for (const adversario of vivos) {
      const token = board.tokens.find((entrada) => entrada.id === adversario.id);
      if (!token) continue;
      const distancia = gap(propio, token);
      if (!mejor || distancia < mejor.distancia) {
        mejor = { nombre: adversario.name, distancia };
      }
    }
  }
  if (!mejor) return 'Nadie a tu alcance.';
  const casillas = mejor.distancia === 1 ? '1 casilla' : `${mejor.distancia} casillas`;
  return `Nadie a tu alcance. El más cercano, ${mejor.nombre}, está a ${casillas}.`;
}

/** Cobertura desde la casilla a la que llevaría el ataque hasta el blanco. */
export function coberturaDeAtaque(
  view: CampaignView,
  yoId: string,
  targetId: string,
  base: Range | 'self' | undefined,
  still = false,
): boolean {
  const board = view.scene.board;
  if (!board || !rangoBase(base)) return false;
  const objetivo = board.tokens.find((token) => token.id === targetId);
  if (!objetivo) return false;
  const spot = spotToHit(board, yoId, [targetId], base, {
    still,
    blockers: bloqueadoresDe(view),
  });
  if (!spot) return false;
  return (
    coverBetween(board.terrain, board.width, board.height, spot.x, spot.y, objetivo.x, objetivo.y) > 0
  );
}

export interface RectMarco {
  width: number;
  height: number;
}

function centrarEje(marco: number, mapa: number, fichaPx: number, casilla: number): number {
  if (marco <= 0 || mapa <= 0 || casilla <= 0) return 0;
  if (mapa <= marco) return (marco - mapa) / 2;
  const deseado = marco / 2 - fichaPx;
  const minimo = marco - mapa - casilla;
  const maximo = casilla;
  return Math.min(maximo, Math.max(minimo, deseado));
}

/**
 * Colocación inicial de la cámara al abrir o cambiar de tablero: centra en
 * la ficha, pero deja a la vista como mucho una casilla fuera del mapa; en
 * el eje donde el mapa cabe entero, centra el mapa.
 */
export function centroInicial({
  marco,
  tablero,
  casilla,
  ficha,
}: {
  marco: RectMarco;
  tablero: RectMarco;
  casilla: number;
  ficha: Square;
}): { x: number; y: number } {
  const anchoMapa = tablero.width * casilla;
  const altoMapa = tablero.height * casilla;
  const fichaX = (ficha.x + 0.5) * casilla;
  const fichaY = (ficha.y + 0.5) * casilla;
  return {
    x: centrarEje(marco.width, anchoMapa, fichaX, casilla),
    y: centrarEje(marco.height, altoMapa, fichaY, casilla),
  };
}
