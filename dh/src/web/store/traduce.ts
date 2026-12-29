// La mesa en el idioma de quien lee: el servidor y el motor escriben las reglas en español
// y los nombres en el idioma de la historia. Aquí se entrega una vista traducida sin tocar
// lo que escribió una persona o el DJ.
import type {
  ActionDef,
  ActiveCondition,
  ActiveEffect,
  AdversaryView,
  CampaignView,
  Character,
  CharacterView,
  Feature,
  Message,
  Part,
  Pending,
  PendingDamage,
  PendingRoll,
  Sheet,
  TurnState,
} from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { sheetOf } from '../../engine/sheet.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { hayQueLeer, leeLinea, leeNombre, leeValor, ponNombres } from '../../idiomas/cliente.ts';
import type { Idioma } from '../../idiomas/idioma.ts';
import { pedir } from '../api.ts';
import { contenidoListo, indiceDeContenido, suscribirContenido } from './content.ts';
import type { TableState } from './merge.ts';

let cacheMensajes = new WeakMap<object, Message>();
let cachePersonajes = new WeakMap<object, CharacterView>();
let cacheVistas = new WeakMap<object, CampaignView>();
let cacheEstados = new WeakMap<object, TableState>();
let cacheListas = new WeakMap<object, unknown>();
let ultimoIndiceExplicito: ContentIndex | null | undefined;
const originales = new WeakMap<object, object>();
const oyentes = new Set<() => void>();
const nombresPedidos = new Set<string>();
/** Idiomas de mesa cuyos nombres ya llegaron, o ya se sabe que no. */
const nombresListos = new Set<Idioma>();

function invalida(): void {
  cacheMensajes = new WeakMap();
  cachePersonajes = new WeakMap();
  cacheVistas = new WeakMap();
  cacheEstados = new WeakMap();
  cacheListas = new WeakMap();
  for (const oyente of [...oyentes]) oyente();
}

suscribirContenido(() => invalida());

export function suscribirTraduccion(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** El mensaje, la vista o el personaje antes de traducir, para comparar contra el dato. */
export function original<T>(valor: T): T {
  if (typeof valor !== 'object' || valor === null) return valor;
  const crudo = originales.get(valor);
  return crudo ? (crudo as T) : valor;
}

const val = (texto: string): string => (texto ? leeValor(texto) : texto);
const lin = (texto: string): string => (texto ? leeLinea(texto) : texto);

function mapaDeNombres(datos: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(datos));
}

function pideNombres(mesa: Idioma): void {
  if (mesa === IDIOMA) return;
  const clave = `${mesa}\u0000${IDIOMA}`;
  if (nombresPedidos.has(clave)) return;
  nombresPedidos.add(clave);
  void pedir<Record<string, string>>(
    `/nombres?de=${encodeURIComponent(mesa)}&a=${encodeURIComponent(IDIOMA)}`,
  ).then(
    (datos) => {
      ponNombres(mesa, mapaDeNombres(datos));
      nombresListos.add(mesa);
      invalida();
    },
    () => {
      // Otro intento con el siguiente cambio de la mesa, sin insistir a cada rato.
      setTimeout(() => nombresPedidos.delete(clave), 15_000);
      if (nombresListos.has(mesa)) return;
      nombresListos.add(mesa);
      invalida();
    },
  );
}

export function traducePart(part: Part): Part {
  const label = val(part.label);
  return label === part.label ? part : { ...part, label };
}

export function traduceAction(accion: ActionDef): ActionDef {
  const name = val(accion.name);
  let countdown = accion.countdown;
  if (accion.countdown) {
    let cambio = false;
    const lista = accion.countdown.map((entrada) => {
      const nombre = val(entrada.name);
      if (nombre === entrada.name) return entrada;
      cambio = true;
      return { ...entrada, name: nombre };
    });
    if (cambio) countdown = lista;
  }
  if (name === accion.name && countdown === accion.countdown) return accion;
  return {
    ...accion,
    ...(name !== accion.name ? { name } : {}),
    ...(countdown !== accion.countdown ? { countdown } : {}),
  };
}

export function traduceEffect<T extends { name: string; attack?: { name: string } }>(
  efecto: T,
): T {
  let cambio = false;
  const name = val(efecto.name);
  if (name !== efecto.name) cambio = true;
  let attack = efecto.attack;
  if (efecto.attack) {
    const nombreAtaque = val(efecto.attack.name);
    if (nombreAtaque !== efecto.attack.name) {
      attack = { ...efecto.attack, name: nombreAtaque };
      cambio = true;
    }
  }
  if (!cambio) return efecto;
  return {
    ...efecto,
    ...(name !== efecto.name ? { name } : {}),
    ...(attack !== efecto.attack ? { attack } : {}),
  };
}

export function traduceFeature(feature: Feature): Feature {
  let cambio = false;
  const name = val(feature.name);
  if (name !== feature.name) cambio = true;
  let actions = feature.actions;
  if (feature.actions.length > 0) {
    let cambioAcciones = false;
    const lista = feature.actions.map((accion) => {
      const traducida = traduceAction(accion);
      if (traducida !== accion) cambioAcciones = true;
      return traducida;
    });
    if (cambioAcciones) {
      actions = lista;
      cambio = true;
    }
  }
  let effects = feature.effects;
  if (feature.effects.length > 0) {
    let cambioEfectos = false;
    const lista = feature.effects.map((efecto) => {
      const traducido = traduceEffect(efecto);
      if (traducido !== efecto) cambioEfectos = true;
      return traducido;
    });
    if (cambioEfectos) {
      effects = lista;
      cambio = true;
    }
  }
  if (!cambio) return feature;
  return {
    ...feature,
    ...(name !== feature.name ? { name } : {}),
    ...(actions !== feature.actions ? { actions } : {}),
    ...(effects !== feature.effects ? { effects } : {}),
  };
}

function traduceParts(parts: Part[]): Part[] {
  let cambio = false;
  const salida = parts.map((part) => {
    const traducida = traducePart(part);
    if (traducida !== part) cambio = true;
    return traducida;
  });
  return cambio ? salida : parts;
}

export function traduceSheet(sheet: Sheet): Sheet {
  let cambio = false;
  let attacks = sheet.attacks;
  if (sheet.attacks.length > 0) {
    let cambioAtaques = false;
    const lista = sheet.attacks.map((attack) => {
      let cambioAtaque = false;
      const name = val(attack.name);
      if (name !== attack.name) cambioAtaque = true;
      const parts = traduceParts(attack.parts);
      if (parts !== attack.parts) cambioAtaque = true;
      let features = attack.features;
      if (attack.features.length > 0) {
        let cambioRasgos = false;
        const rasgos = attack.features.map((rasgo) => {
          const traducido = traduceFeature(rasgo);
          if (traducido !== rasgo) cambioRasgos = true;
          return traducido;
        });
        if (cambioRasgos) {
          features = rasgos;
          cambioAtaque = true;
        }
      }
      if (!cambioAtaque) return attack;
      cambioAtaques = true;
      return {
        ...attack,
        ...(name !== attack.name ? { name } : {}),
        ...(parts !== attack.parts ? { parts } : {}),
        ...(features !== attack.features ? { features } : {}),
      };
    });
    if (cambioAtaques) {
      attacks = lista;
      cambio = true;
    }
  }

  let features = sheet.features;
  if (sheet.features.length > 0) {
    let cambioRasgos = false;
    const lista = sheet.features.map((entrada) => {
      let cambioEntrada = false;
      const sourceName = val(entrada.sourceName);
      if (sourceName !== entrada.sourceName) cambioEntrada = true;
      const feature = traduceFeature(entrada.feature);
      if (feature !== entrada.feature) cambioEntrada = true;
      if (!cambioEntrada) return entrada;
      cambioRasgos = true;
      return {
        ...entrada,
        ...(sourceName !== entrada.sourceName ? { sourceName } : {}),
        ...(feature !== entrada.feature ? { feature } : {}),
      };
    });
    if (cambioRasgos) {
      features = lista;
      cambio = true;
    }
  }

  let warnings = sheet.warnings;
  if (sheet.warnings.length > 0) {
    let cambioAvisos = false;
    const lista = sheet.warnings.map((warning) => {
      const traducido = lin(warning);
      if (traducido !== warning) cambioAvisos = true;
      return traducido;
    });
    if (cambioAvisos) {
      warnings = lista;
      cambio = true;
    }
  }

  let breakdown = sheet.breakdown;
  {
    let cambioDesglose = false;
    const entradas = Object.entries(sheet.breakdown).map(([clave, partes]) => {
      const traducidas = traduceParts(partes);
      if (traducidas !== partes) cambioDesglose = true;
      return [clave, traducidas] as const;
    });
    if (cambioDesglose) {
      breakdown = Object.fromEntries(entradas) as Sheet['breakdown'];
      cambio = true;
    }
  }

  let advantageOn = sheet.advantageOn;
  if (sheet.advantageOn.length > 0) {
    let cambioVentajas = false;
    const lista = sheet.advantageOn.map((texto) => {
      const traducido = val(texto);
      if (traducido !== texto) cambioVentajas = true;
      return traducido;
    });
    if (cambioVentajas) {
      advantageOn = lista;
      cambio = true;
    }
  }

  let disadvantageOn = sheet.disadvantageOn;
  if (sheet.disadvantageOn.length > 0) {
    let cambioDesventajas = false;
    const lista = sheet.disadvantageOn.map((texto) => {
      const traducido = val(texto);
      if (traducido !== texto) cambioDesventajas = true;
      return traducido;
    });
    if (cambioDesventajas) {
      disadvantageOn = lista;
      cambio = true;
    }
  }

  if (!cambio) return sheet;
  return {
    ...sheet,
    ...(attacks !== sheet.attacks ? { attacks } : {}),
    ...(features !== sheet.features ? { features } : {}),
    ...(warnings !== sheet.warnings ? { warnings } : {}),
    ...(breakdown !== sheet.breakdown ? { breakdown } : {}),
    ...(advantageOn !== sheet.advantageOn ? { advantageOn } : {}),
    ...(disadvantageOn !== sheet.disadvantageOn ? { disadvantageOn } : {}),
  };
}

export function traduceCondicion(condicion: ActiveCondition): ActiveCondition {
  const name = val(condicion.name);
  const until = val(condicion.until);
  if (name === condicion.name && until === condicion.until) return condicion;
  return {
    ...condicion,
    ...(name !== condicion.name ? { name } : {}),
    ...(until !== condicion.until ? { until } : {}),
  };
}

/** Las preguntas salen del contenido; las respuestas las escribió quien juega. */
function traduceHistoria(story: Character['story']): Character['story'] {
  let cambio = false;
  const lee = <T extends { q: string }>(lista: T[]): T[] =>
    lista.map((entrada) => {
      const q = leeNombre(entrada.q);
      if (q === entrada.q) return entrada;
      cambio = true;
      return { ...entrada, q };
    });
  const background = lee(story.background);
  const connections = lee(story.connections);
  return cambio ? { ...story, background, connections } : story;
}

export function traduceCharacter(character: Character): Character {
  let cambio = false;
  let conditions = character.conditions;
  {
    let cambioCondiciones = false;
    const lista = character.conditions.map((condicion) => {
      const traducida = traduceCondicion(condicion);
      if (traducida !== condicion) cambioCondiciones = true;
      return traducida;
    });
    if (cambioCondiciones) {
      conditions = lista;
      cambio = true;
    }
  }
  let effects = character.effects;
  {
    let cambioEfectos = false;
    const lista = character.effects.map((efecto: ActiveEffect) => {
      const traducido = traduceEffect(efecto);
      if (traducido !== efecto) cambioEfectos = true;
      return traducido;
    });
    if (cambioEfectos) {
      effects = lista;
      cambio = true;
    }
  }
  let items = character.items;
  {
    let cambioObjetos = false;
    const lista = character.items.map((item) => {
      if (!item.defId) return item;
      const name = val(item.name);
      if (name === item.name) return item;
      cambioObjetos = true;
      return { ...item, name };
    });
    if (cambioObjetos) {
      items = lista;
      cambio = true;
    }
  }
  const story = traduceHistoria(character.story);
  if (!cambio && story === character.story) return character;
  return {
    ...character,
    story,
    ...(conditions !== character.conditions ? { conditions } : {}),
    ...(effects !== character.effects ? { effects } : {}),
    ...(items !== character.items ? { items } : {}),
  };
}

export function traduceAdversario(adversario: AdversaryView): AdversaryView {
  const name = leeNombre(adversario.name);
  const text = leeNombre(adversario.text);
  let cambio = name !== adversario.name || text !== adversario.text;
  let conditions = adversario.conditions;
  if (adversario.conditions.length > 0) {
    let cambioCondiciones = false;
    const lista = adversario.conditions.map((condicion) => {
      const traducida = traduceCondicion(condicion);
      if (traducida !== condicion) cambioCondiciones = true;
      return traducida;
    });
    if (cambioCondiciones) {
      conditions = lista;
      cambio = true;
    }
  }
  if (!cambio) return adversario;
  return {
    ...adversario,
    name,
    text,
    ...(conditions !== adversario.conditions ? { conditions } : {}),
  };
}

function traduceScene(scene: CampaignView['scene']): CampaignView['scene'] {
  let cambio = false;
  const adversaries = scene.adversaries.map((adversario) => {
    const traducido = traduceAdversario(adversario);
    if (traducido !== adversario) cambio = true;
    return traducido;
  });
  return cambio ? { ...scene, adversaries } : scene;
}

export function traducePending(pending: Pending): Pending {
  let resultado: Pending = pending;
  if (pending.type === 'roll') {
    const roll = pending as PendingRoll;
    let cambio = false;
    let adv = roll.adv;
    {
      let cambioLista = false;
      const lista = roll.adv.map((texto) => {
        const traducido = val(texto);
        if (traducido !== texto) cambioLista = true;
        return traducido;
      });
      if (cambioLista) {
        adv = lista;
        cambio = true;
      }
    }
    let dis = roll.dis;
    {
      let cambioLista = false;
      const lista = roll.dis.map((texto) => {
        const traducido = val(texto);
        if (traducido !== texto) cambioLista = true;
        return traducido;
      });
      if (cambioLista) {
        dis = lista;
        cambio = true;
      }
    }
    let mods = roll.mods;
    {
      let cambioLista = false;
      const lista = roll.mods.map((part) => {
        const traducida = traducePart(part);
        if (traducida !== part) cambioLista = true;
        return traducida;
      });
      if (cambioLista) {
        mods = lista;
        cambio = true;
      }
    }
    if (cambio) {
      resultado = {
        ...roll,
        ...(adv !== roll.adv ? { adv } : {}),
        ...(dis !== roll.dis ? { dis } : {}),
        ...(mods !== roll.mods ? { mods } : {}),
      };
    }
  } else if (pending.type === 'damage') {
    const damage = pending as PendingDamage;
    let cambio = false;
    const from = val(damage.from);
    if (from !== damage.from) cambio = true;
    let options = damage.options;
    {
      let cambioLista = false;
      const lista = damage.options.map((opcion) => {
        const label = val(opcion.label);
        if (label === opcion.label) return opcion;
        cambioLista = true;
        return { ...opcion, label };
      });
      if (cambioLista) {
        options = lista;
        cambio = true;
      }
    }
    if (cambio) {
      resultado = {
        ...damage,
        ...(from !== damage.from ? { from } : {}),
        ...(options !== damage.options ? { options } : {}),
      };
    }
  }
  if (resultado !== pending) originales.set(resultado, pending);
  return resultado;
}

function traduceTurn(turn: TurnState): TurnState {
  const pending = turn.pending ? traducePending(turn.pending) : null;
  let queue = turn.queue;
  if (turn.queue.length > 0) {
    let cambioCola = false;
    const lista = turn.queue.map((item) => {
      const traducido = traducePending(item);
      if (traducido !== item) cambioCola = true;
      return traducido;
    });
    if (cambioCola) queue = lista;
  }
  if (pending === turn.pending && queue === turn.queue) return turn;
  return {
    ...turn,
    pending: pending === turn.pending ? turn.pending : pending,
    ...(queue !== turn.queue ? { queue } : {}),
  };
}

function traduceEvento(data: Extract<Message['data'], { type: 'event' }>, cambio: { si: boolean }) {
  let cambioLineas = false;
  const lines = data.lines.map((linea) => {
    const traducida = lin(linea);
    if (traducida !== linea) cambioLineas = true;
    return traducida;
  });
  if (!cambioLineas) return data;
  cambio.si = true;
  return { ...data, lines };
}

function traduceTirada(
  data: Extract<Message['data'], { type: 'duality' }>,
  cambio: { si: boolean },
) {
  let cambioDatos = false;
  let targets = data.targets;
  {
    let cambioLista = false;
    const lista = data.targets.map((target) => {
      const name = val(target.name);
      if (name === target.name) return target;
      cambioLista = true;
      return { ...target, name };
    });
    if (cambioLista) {
      targets = lista;
      cambioDatos = true;
    }
  }
  let parts = data.parts;
  {
    let cambioLista = false;
    const lista = data.parts.map((part) => {
      const traducida = traducePart(part);
      if (traducida !== part) cambioLista = true;
      return traducida;
    });
    if (cambioLista) {
      parts = lista;
      cambioDatos = true;
    }
  }
  let lines = data.lines;
  {
    let cambioLista = false;
    const lista = data.lines.map((linea) => {
      const traducida = lin(linea);
      if (traducida !== linea) cambioLista = true;
      return traducida;
    });
    if (cambioLista) {
      lines = lista;
      cambioDatos = true;
    }
  }
  let tag = data.tag;
  if (data.tag) {
    const name = val(data.tag.name);
    if (name !== data.tag.name) {
      tag = { ...data.tag, name };
      cambioDatos = true;
    }
  }
  if (!cambioDatos) return data;
  cambio.si = true;
  return {
    ...data,
    ...(targets !== data.targets ? { targets } : {}),
    ...(parts !== data.parts ? { parts } : {}),
    ...(lines !== data.lines ? { lines } : {}),
    ...(tag !== data.tag ? { tag } : {}),
  };
}

function traduceTiradaGm(
  data: Extract<Message['data'], { type: 'gm' }>,
  cambio: { si: boolean },
) {
  let cambioDatos = false;
  const attacker = val(data.attacker);
  if (attacker !== data.attacker) cambioDatos = true;
  const action = val(data.action);
  if (action !== data.action) cambioDatos = true;
  let targets = data.targets;
  {
    let cambioLista = false;
    const lista = data.targets.map((target) => {
      const name = val(target.name);
      if (name === target.name) return target;
      cambioLista = true;
      return { ...target, name };
    });
    if (cambioLista) {
      targets = lista;
      cambioDatos = true;
    }
  }
  let lines = data.lines;
  {
    let cambioLista = false;
    const lista = data.lines.map((linea) => {
      const traducida = lin(linea);
      if (traducida !== linea) cambioLista = true;
      return traducida;
    });
    if (cambioLista) {
      lines = lista;
      cambioDatos = true;
    }
  }
  if (!cambioDatos) return data;
  cambio.si = true;
  return {
    ...data,
    ...(attacker !== data.attacker ? { attacker } : {}),
    ...(action !== data.action ? { action } : {}),
    ...(targets !== data.targets ? { targets } : {}),
    ...(lines !== data.lines ? { lines } : {}),
  };
}

export function traduceMensaje(mensaje: Message): Message {
  if (!hayQueLeer()) return mensaje;
  if (mensaje.kind !== 'event' && mensaje.kind !== 'roll') return mensaje;
  const guardado = cacheMensajes.get(mensaje);
  if (guardado) return guardado;

  const text = lin(mensaje.text);
  let data = mensaje.data;
  const cambio = { si: false };
  if (data && data.type === 'event') {
    data = traduceEvento(data, cambio);
  } else if (data && data.type === 'duality') {
    data = traduceTirada(data, cambio);
  } else if (data && data.type === 'gm') {
    data = traduceTiradaGm(data, cambio);
  }
  const cambioTexto = text !== mensaje.text;
  const resultado =
    !cambioTexto && !cambio.si
      ? mensaje
      : {
          ...mensaje,
          ...(cambioTexto ? { text } : {}),
          ...(cambio.si ? { data } : {}),
        };
  cacheMensajes.set(mensaje, resultado);
  if (resultado !== mensaje) originales.set(resultado, mensaje);
  return resultado;
}

function traduceMensajes(lista: Message[]): Message[] {
  const guardada = cacheListas.get(lista) as Message[] | undefined;
  if (guardada) return guardada;
  let cambio = false;
  const salida = lista.map((mensaje) => {
    const traducido = traduceMensaje(mensaje);
    if (traducido !== mensaje) cambio = true;
    return traducido;
  });
  const resultado = cambio ? salida : lista;
  cacheListas.set(lista, resultado);
  return resultado;
}

export function traduceCuentas(cuentas: CampaignView['countdowns']): CampaignView['countdowns'] {
  let cambio = false;
  const salida = cuentas.map((cuenta) => {
    const name = val(cuenta.name);
    if (name === cuenta.name) return cuenta;
    cambio = true;
    return { ...cuenta, name };
  });
  return cambio ? salida : cuentas;
}

function resuelveIndice(ix?: ContentIndex | null): ContentIndex | null {
  if (ix === undefined) return indiceDeContenido();
  if (ix !== ultimoIndiceExplicito) {
    ultimoIndiceExplicito = ix;
    invalida();
  }
  return ix;
}

export function traduceVista(view: CampaignView, ix?: ContentIndex | null): CampaignView {
  if (!hayQueLeer()) return view;
  const guardada = cacheVistas.get(view);
  if (guardada) return guardada;
  if (ix !== undefined) resuelveIndice(ix);
  const mesa: Idioma = view.language ?? 'es';
  if (mesa !== IDIOMA) pideNombres(mesa);
  let cambio = false;
  let characters = view.characters;
  {
    let cambioLista = false;
    const lista = view.characters.map((entrada) => {
      const traducida = traducePersonaje(entrada, mesa, ix);
      if (traducida !== entrada) cambioLista = true;
      return traducida;
    });
    if (cambioLista) {
      characters = lista;
      cambio = true;
    }
  }
  const scene = traduceScene(view.scene);
  if (scene !== view.scene) cambio = true;
  const turn = traduceTurn(view.turn);
  if (turn !== view.turn) cambio = true;
  const countdowns = traduceCuentas(view.countdowns);
  if (countdowns !== view.countdowns) cambio = true;
  const resultado: CampaignView = cambio
    ? {
        ...view,
        ...(characters !== view.characters ? { characters } : {}),
        ...(scene !== view.scene ? { scene } : {}),
        ...(turn !== view.turn ? { turn } : {}),
        ...(countdowns !== view.countdowns ? { countdowns } : {}),
      }
    : view;
  cacheVistas.set(view, resultado);
  if (resultado !== view) originales.set(resultado, view);
  return resultado;
}

export function traducePersonaje(
  vista: CharacterView,
  mesa: Idioma = IDIOMA,
  ix?: ContentIndex | null,
): CharacterView {
  if (!hayQueLeer()) return vista;
  const guardado = cachePersonajes.get(vista);
  if (guardado) return guardado;
  const indice = resuelveIndice(ix);
  const hojaBase =
    mesa !== IDIOMA && indice
      ? (() => {
          try {
            return sheetOf(vista.character, indice);
          } catch {
            return vista.sheet;
          }
        })()
      : vista.sheet;
  const character = traduceCharacter(vista.character);
  const sheet = traduceSheet(hojaBase);
  const resultado: CharacterView =
    character === vista.character && sheet === vista.sheet
      ? vista
      : {
          ...vista,
          ...(character !== vista.character ? { character } : {}),
          ...(sheet !== vista.sheet ? { sheet } : {}),
        };
  cachePersonajes.set(vista, resultado);
  if (resultado !== vista) originales.set(resultado, vista);
  return resultado;
}

export function traduceEstado(estado: TableState, ix?: ContentIndex | null): TableState {
  if (ix !== undefined) resuelveIndice(ix);
  const mesa = estado.view?.language ?? 'es';
  if (estado.view && mesa !== IDIOMA) pideNombres(mesa);
  if (ix === undefined && estado.view && mesa !== IDIOMA && !(contenidoListo() && nombresListos.has(mesa))) {
    // Sigue «cargando» hasta tener los nombres de quien lee: si no, la hoja parpadea en el otro idioma.
    return { ...estado, view: null };
  }
  if (!hayQueLeer()) return estado;
  const guardado = cacheEstados.get(estado);
  if (guardado) return guardado;
  const view = estado.view ? traduceVista(estado.view, ix) : null;
  const messages = traduceMensajes(estado.messages);
  const resultado =
    view === estado.view && messages === estado.messages
      ? estado
      : {
          ...estado,
          ...(view !== estado.view ? { view } : {}),
          ...(messages !== estado.messages ? { messages } : {}),
        };
  cacheEstados.set(estado, resultado);
  if (resultado !== estado) originales.set(resultado, estado);
  return resultado;
}
