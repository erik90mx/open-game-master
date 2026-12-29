import { useEffect, useRef, useState } from 'react';
import type {
  CampaignView,
  CharacterView,
  DeathMove,
  PendingDamage,
  PendingDeath,
  PendingRest,
  PendingRoll,
  RestMove,
} from '../../shared/types.ts';
import { useMesa } from '../store/mesa.tsx';
import type { MesaAct } from '../store/mesa.tsx';
import { Boton } from '../kit/Boton.tsx';
import { Campo } from '../kit/Campo.tsx';
import { Dado } from '../kit/Dado.tsx';
import { NOMBRE_RASGO } from '../labels.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { enLista } from '../../idiomas/texto.ts';
import {
  costesDefensa,
  frasePvResultantes,
  modificadorTirada,
  nombreTiposDano,
  ordenarExperiencias,
  pvConDefensa,
  propuestaDescanso,
  pvTrasDefensa,
  rangoDeNivel,
  resumenMovimientoDescanso,
  signo,
  textoMovimientoDescanso,
  textoRecurso,
} from './reglas.ts';
import './PanelEspera.css';

function personajeDe(view: CampaignView, characterId: string | null | undefined): CharacterView | null {
  if (!characterId) return null;
  return view.characters.find((entrada) => entrada.character.id === characterId) ?? null;
}

function nombreUsuarioDe(view: CampaignView, characterId: string | null | undefined): string {
  const entrada = personajeDe(view, characterId);
  if (!entrada) return 'Alguien';
  const miembro = view.members.find((item) => item.userId === entrada.character.userId);
  return miembro?.name ?? entrada.character.name;
}

function nombrePersonajeDe(view: CampaignView, characterId: string | null | undefined): string {
  return personajeDe(view, characterId)?.character.name ?? 'Alguien';
}

function GrupoEncabezado({ pending, view }: { pending: PendingRoll; view: CampaignView }) {
  const grupo = pending.group;
  if (!grupo) return null;
  const lider = nombrePersonajeDe(view, grupo.leaderId);
  const todos = [pending, view.turn.pending, ...(view.turn.queue ?? [])].filter(
    (entrada, indice, lista): entrada is PendingRoll => {
      if (!entrada || entrada.type !== 'roll') return false;
      return lista.findIndex((otra) => otra?.id === entrada.id) === indice;
    },
  );
  const nombres = todos
    .filter((entrada) => entrada.group?.id === grupo.id && entrada.kind === 'reaction')
    .map((entrada) => nombrePersonajeDe(view, entrada.characterId))
    .filter((nombre, indice, lista) => lista.indexOf(nombre) === indice);
  const faltan =
    nombres.length === 0
      ? null
      : nombres.length === 1
        ? `Falta que ${nombres[0]} reaccione.`
        : `Faltan por reaccionar: ${enLista(nombres, IDIOMA)}.`;
  return (
    <div className="espera__grupo">
      <p className="espera__grupo-titulo">Tirada de grupo, la encabeza {lider}</p>
      {faltan ? <p className="espera__nota">{faltan}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- tirada

export interface PanelTiradaProps {
  pending: PendingRoll;
  view: CampaignView;
  objetivo: CharacterView | null;
  esMio: boolean;
  characterId?: string;
  act: MesaAct;
  sending: boolean;
}

export function PanelTirada({ pending, view, objetivo, esMio, characterId, act, sending }: PanelTiradaProps) {
  const [seleccionadas, setSeleccionadas] = useState<string[]>([]);
  const [enEquipoCon, setEnEquipoCon] = useState<string | null>(null);
  const hoja = objetivo?.sheet ?? null;
  const personaje = objetivo?.character ?? null;
  const esperanza = personaje?.hope ?? 0;
  const modificador = modificadorTirada(pending, hoja);
  const dificultadPropia = typeof pending.difficulty === 'number' ? pending.difficulty : null;
  const dificultadBlanco =
    dificultadPropia === null && pending.targets.length === 1
      ? view.scene.adversaries.find((adv) => adv.id === pending.targets[0])?.difficulty ?? null
      : null;
  const dificultad = dificultadPropia ?? dificultadBlanco;
  const experiencias = ordenarExperiencias(personaje?.experiences ?? [], pending.suggested ?? []);
  const ayudantes = pending.helpers.map((id) => nombrePersonajeDe(view, id));
  const puedeTirar = !personaje || personaje.status === 'alive';
  const nombreAyuda = esMio ? 'Tú' : personaje?.name ?? 'El personaje';
  const tagPropio = hoja?.tag ?? { max: 1, allyCost: 3 };
  const companerosPosibles =
    personaje && hoja && puedeTirar && pending.kind !== 'reaction' && (personaje.used?.tag ?? 0) < tagPropio.max
      ? view.characters
          .filter(
            (entrada) =>
              entrada.character.id !== personaje.id && entrada.character.status === 'alive',
          )
          .map((entrada) => ({
            entrada,
            coste: Math.max(0, Math.trunc(entrada.sheet.tag?.allyCost ?? 3)),
          }))
      : [];
  const companeros = companerosPosibles.filter(
    ({ coste }) => esperanza >= seleccionadas.length + coste,
  );
  const aliadoElegido = companeros.find(({ entrada }) => entrada.character.id === enEquipoCon) ?? null;
  const costeAliado = aliadoElegido?.coste ?? 0;

  const alternarExperiencia = (id: string): void => {
    setSeleccionadas((actuales) => {
      if (actuales.includes(id)) return actuales.filter((actual) => actual !== id);
      if (actuales.length + 1 + costeAliado > esperanza) return actuales;
      return [...actuales, id];
    });
  };

  const tirar = (): void => {
    void act.roll({
      experiences: seleccionadas,
      ...(characterId ? { characterId } : {}),
      ...(aliadoElegido ? { with: aliadoElegido.entrada.character.id } : {}),
    });
  };

  const gasto = seleccionadas.length + costeAliado;

  return (
    <div className="espera__panel espera__panel--tirada">
      <GrupoEncabezado pending={pending} view={view} />
      <div className="espera__dados" aria-hidden="true">
        <Dado tono="esperanza" tam={72} />
        <Dado tono="miedo" tam={72} />
      </div>
      <p className="espera__cabecera-tirada">
        <strong>
          {modificador.etiqueta} {signo(modificador.base)}
        </strong>
        {dificultad !== null ? (
          <>
            {' '}
            <span className="espera__contra">contra {dificultad}</span>
          </>
        ) : null}
      </p>
      {modificador.extras.length > 0 ? (
        <p className="espera__bonos">
          Bonos: {modificador.extras.map((extra) => `${extra.label} ${signo(extra.value)}`).join(', ')}.
        </p>
      ) : null}
      <p className="espera__porque">{pending.why}</p>
      {!esMio && personaje ? <p className="espera__nota">Tirada de {personaje.name}.</p> : null}

      {experiencias.length > 0 ? (
        <div className="espera__bloque">
          <p className="espera__bloque-titulo">Experiencias</p>
          <div className="espera__fichas">
            {experiencias.map((experiencia) => {
              const elegida = seleccionadas.includes(experiencia.id);
              const sinEsperanza = !elegida && seleccionadas.length + costeAliado >= esperanza;
              return (
                <button
                  key={experiencia.id}
                  type="button"
                  className={`espera__ficha${elegida ? ' espera__ficha--elegida' : ''}${sinEsperanza ? ' espera__ficha--apagada' : ''}`}
                  aria-pressed={elegida}
                  aria-disabled={sinEsperanza ? true : undefined}
                  title={sinEsperanza ? 'No tienes suficiente Esperanza' : experiencia.name}
                  onClick={() => {
                    if (sinEsperanza) return;
                    alternarExperiencia(experiencia.id);
                  }}
                >
                  {experiencia.name} +{experiencia.value}, gasta 1 de Esperanza
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {companeros.length > 0 ? (
        <div className="espera__bloque espera__bloque--equipo">
          <p className="espera__bloque-titulo">En equipo con…</p>
          <div className="espera__fichas">
            {companeros.map(({ entrada, coste }) => {
              const compañero = entrada.character;
              const elegido = enEquipoCon === compañero.id;
              return (
                <button
                  key={compañero.id}
                  type="button"
                  className={`espera__ficha${elegido ? ' espera__ficha--elegida' : ''}`}
                  aria-pressed={elegido}
                  onClick={() =>
                    setEnEquipoCon((actual) => (actual === compañero.id ? null : compañero.id))
                  }
                >
                  {compañero.name}, gasta {coste} de Esperanza
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {gasto > 0 ? (
        <p className="espera__nota">Gastarás {gasto} de Esperanza.</p>
      ) : null}

      {pending.adv.length > 0 || pending.dis.length > 0 ? (
        <div className="espera__bloque">
          <p className="espera__bloque-titulo">Ventajas y desventajas</p>
          {pending.adv.length > 0 ? (
            <p className="espera__linea-mods">Ventaja: {pending.adv.join(', ')}.</p>
          ) : null}
          {pending.dis.length > 0 ? (
            <p className="espera__linea-mods">Desventaja: {pending.dis.join(', ')}.</p>
          ) : null}
        </div>
      ) : null}
      {ayudantes.length > 0 ? (
        <p className="espera__linea-mods">
          {ayudantes.length === 1 ? `Ayudó ${ayudantes[0]}.` : `Ayudaron ${enLista(ayudantes, IDIOMA)}.`}
        </p>
      ) : null}

      {!puedeTirar ? (
        <p className="espera__motivo">{nombreAyuda} no puede tirar ahora mismo.</p>
      ) : null}
      <div className="espera__botones">
        <Boton
          variante="principal"
          disabled={!puedeTirar}
          busy={sending ? 'Tirando…' : false}
          onClick={tirar}
        >
          Tirar
        </Boton>
        {pending.callId === null ? (
          <Boton variante="secundario" onClick={() => void act.unroll()}>
            No tirar
          </Boton>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- daño

export interface PanelDanoProps {
  pending: PendingDamage;
  view: CampaignView;
  objetivo: CharacterView | null;
  esMio: boolean;
  characterId?: string;
  act: MesaAct;
  sending: boolean;
}

export function PanelDano({ pending, objetivo, esMio, characterId, act, sending }: PanelDanoProps) {
  const [cuentas, setCuentas] = useState<Record<string, number>>({});
  const hoja = objetivo?.sheet ?? null;
  const personaje = objetivo?.character ?? null;
  const tipos = nombreTiposDano(pending.types);
  const from = pending.from || 'Un enemigo';
  const frase = esMio
    ? `${from} te da ${pending.amount} de daño ${tipos}`
    : `${from} le da ${pending.amount} de daño ${tipos} a ${personaje?.name ?? 'tu personaje'}`;
  const severityDown = hoja?.severityDown ?? 0;
  const pvFinal = pvTrasDefensa(pending, cuentas, severityDown);
  const costes = costesDefensa(pending, cuentas);
  const costesTexto = [
    costes.armor > 0 ? `${costes.armor} de armadura` : '',
    costes.stress > 0 ? `${costes.stress} de Estrés` : '',
    costes.hope > 0 ? `${costes.hope} de Esperanza` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const elegidas = Object.fromEntries(
    Object.entries(cuentas).filter(([, cantidad]) => cantidad > 0),
  );

  const cambiarCuenta = (id: string, valor: number, max: number): void => {
    const cantidad = Math.max(0, Math.min(max, Math.trunc(valor)));
    setCuentas((actual) => ({ ...actual, [id]: cantidad }));
  };

  return (
    <div className="espera__panel espera__panel--dano">
      <p className="espera__titulo-accion">{frase}</p>
      {hoja ? (
        <p className="espera__nota">
          {esMio ? 'Tus' : 'Sus'} umbrales: Mayor {hoja.major}, Grave {hoja.severe}.
        </p>
      ) : null}
      <p className="espera__nota">
        Sin defender {esMio ? 'marcarías' : 'marcaría'} {pending.hp} PV.
        {pending.direct ? ' El daño es directo: la armadura no lo evita.' : ''}
      </p>
      {pending.options.length > 0 ? (
        <fieldset className="espera__defensas">
          <legend className="espera__bloque-titulo">Defensas</legend>
          {pending.options.map((opcion) => {
            const cantidad = cuentas[opcion.id] ?? 0;
            const max = Math.max(1, opcion.max);
            const coste = textoRecurso(opcion.cost.res, opcion.cost.amount);
            const pasos = opcion.steps === 1 ? '1 paso' : `${opcion.steps} pasos`;
            const pvCon = pvConDefensa(pending, opcion, Math.max(1, cantidad), severityDown);
            return (
              <div
                key={opcion.id}
                className={`espera__defensa${cantidad > 0 ? ' espera__defensa--activa' : ''}`}
              >
                <label className="espera__defensa-fila">
                  <input
                    type="checkbox"
                    checked={cantidad > 0}
                    onChange={() => cambiarCuenta(opcion.id, cantidad > 0 ? 0 : 1, max)}
                  />
                  <span className="espera__defensa-texto">
                    <strong>{opcion.label}</strong>
                    <span>
                      Evita {pasos} de gravedad y cuesta {coste}
                      {max > 1 ? ` (hasta ${max} veces)` : ''}. Con esto marcarías {pvCon} PV.
                    </span>
                  </span>
                </label>
                {max > 1 && cantidad > 0 ? (
                  <div className="espera__contador">
                    <button
                      type="button"
                      className="espera__contador-boton"
                      aria-label={`Menos ${opcion.label}`}
                      disabled={cantidad <= 0}
                      onClick={() => cambiarCuenta(opcion.id, cantidad - 1, max)}
                    >
                      −
                    </button>
                    <span className="espera__contador-valor">{cantidad}</span>
                    <button
                      type="button"
                      className="espera__contador-boton"
                      aria-label={`Más ${opcion.label}`}
                      disabled={cantidad >= max}
                      onClick={() => cambiarCuenta(opcion.id, cantidad + 1, max)}
                    >
                      +
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </fieldset>
      ) : (
        <p className="espera__nota">No tienes defensa disponible para este golpe.</p>
      )}

      <div className="espera__resultado-caja" aria-live="polite">
        <p className="espera__resultado">{frasePvResultantes(pvFinal)}</p>
        {costesTexto ? <p className="espera__nota">Gastarás {costesTexto}.</p> : null}
      </div>

      <div className="espera__botones">
        <Boton
          variante="principal"
          busy={sending ? 'Defendiendo…' : false}
          onClick={() => void act.defend(elegidas, characterId)}
        >
          Aceptar
        </Boton>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- descanso

type TipoMovimiento = '' | RestMove['move'];

interface SlotDescanso {
  move: TipoMovimiento;
  targetId: string;
  note: string;
}

export interface PanelDescansoProps {
  pending: PendingRest;
  view: CampaignView;
  objetivo: CharacterView | null;
  characterId?: string;
  isOwner: boolean;
  act: MesaAct;
  sending: boolean;
  onResponder: (characterId: string | null) => void;
}

export function PanelDescanso({
  pending,
  view,
  objetivo,
  characterId,
  isOwner,
  act,
  sending,
  onResponder,
}: PanelDescansoProps) {
  const personaje = objetivo?.character ?? null;
  const hoja = objetivo?.sheet ?? null;
  const maxAcciones = objetivo
    ? Math.max(
        0,
        pending.rest === 'short'
          ? (hoja?.restMoves.short ?? 2) + (hoja?.restMoves.longInShort ?? 0)
          : hoja?.restMoves.long ?? 2,
      )
    : 0;
  const [editando, setEditando] = useState(false);
  const [slotsEditados, setSlotsEditados] = useState<SlotDescanso[] | null>(null);
  const primerSelectRef = useRef<HTMLSelectElement>(null);
  const propuestos: SlotDescanso[] = propuestaDescanso(objetivo, view.characters, maxAcciones).map((move) => ({
    move: move.move,
    targetId: 'targetId' in move ? move.targetId : personaje?.id ?? '',
    note: '',
  }));
  const slots = slotsEditados ?? propuestos;
  useEffect(() => {
    if (editando) primerSelectRef.current?.focus();
  }, [editando]);

  const eleccionActual = personaje ? pending.choices[personaje.id] : null;
  const yaEligio = Boolean(personaje && eleccionActual != null);
  const faltan = Object.entries(pending.choices)
    .filter(([id, eleccion]) => eleccion === null && id !== personaje?.id)
    .map(([id]) => id);

  const nombreDePersonaje = (id: string): string =>
    view.characters.find((entrada) => entrada.character.id === id)?.character.name ?? id;
  const nombreDeUsuario = (id: string): string => nombreUsuarioDe(view, id);
  const nivelDePersonaje = (id: string): number =>
    view.characters.find((entrada) => entrada.character.id === id)?.character.level ?? 1;
  const tituloDescanso =
    characterId && personaje
      ? `Descanso de ${nombreUsuarioDe(view, personaje.id)}`
      : pending.rest === 'short'
        ? 'Descanso corto'
        : 'Descanso largo';
  const lineaResumen = (slot: SlotDescanso): string => {
    if (!personaje) return '';
    const nivelObjetivo =
      slot.move === 'wounds' || slot.move === 'armor'
        ? nivelDePersonaje(slot.targetId || personaje.id)
        : personaje.level;
    const rango = rangoDeNivel(nivelObjetivo);
    const objetivoNombre = nombreDePersonaje(slot.targetId || personaje.id);
    if (slot.move === 'wounds') {
      return pending.rest === 'long'
        ? `Curar heridas: ${objetivoNombre}, todos los PV`
        : `Curar heridas: ${objetivoNombre}, 1d4 + ${rango} PV`;
    }
    if (slot.move === 'stress') {
      return pending.rest === 'long' ? 'Liberar Estrés: todo' : `Liberar Estrés: 1d4 + ${rango}`;
    }
    if (slot.move === 'armor') {
      return pending.rest === 'long'
        ? `Reparar armadura: ${objetivoNombre}, toda`
        : `Reparar armadura: ${objetivoNombre}, 1d4 + ${rango}`;
    }
    if (slot.move === 'prepare') return 'Prepararse';
    if (slot.move === 'project') return `Proyecto: ${slot.note}`;
    if (slot.move === 'other') return `Otra cosa: ${slot.note}`;
    return '';
  };

  const actualizarSlot = (indice: number, cambios: Partial<SlotDescanso>): void => {
    setSlotsEditados((actuales) =>
      (actuales ?? slots).map((slot, i) => (i === indice ? { ...slot, ...cambios } : slot)),
    );
  };

  let seleccionadas = 0;
  let faltaNota = false;
  const movimientos: RestMove[] = [];
  for (const slot of slots) {
    if (!slot.move) continue;
    seleccionadas += 1;
    if (slot.move === 'prepare') {
      movimientos.push({ move: 'prepare' });
    } else if (slot.move === 'project') {
      if (!slot.note.trim()) faltaNota = true;
      else movimientos.push({ move: 'project', note: slot.note.trim() });
    } else if (slot.move === 'other') {
      if (!slot.note.trim()) faltaNota = true;
      else movimientos.push({ move: 'other', note: slot.note.trim() });
    } else if (slot.move === 'stress') {
      movimientos.push({ move: 'stress', targetId: personaje?.id ?? slot.targetId });
    } else {
      movimientos.push({
        move: slot.move,
        targetId: slot.targetId || personaje?.id || '',
      });
    }
  }
  const puedeEnviar = seleccionadas > 0 && !faltaNota;

  const enviar = async (): Promise<void> => {
    if (!puedeEnviar) return;
    const ok = await act.restMoves(movimientos, characterId);
    if (ok && characterId) onResponder(null);
  };

  const bloqueFaltan = (
    <div className="espera__faltan">
      {faltan.length > 0 ? (
        <p className="espera__nota">
          {faltan.length === 1
            ? `Falta ${nombreDeUsuario(faltan[0]!)}.`
            : `Faltan ${enLista(faltan.map((id) => nombreDeUsuario(id)), IDIOMA)}.`}
        </p>
      ) : (
        <p className="espera__nota">Ya eligieron todos.</p>
      )}
      {isOwner && faltan.length > 0 ? (
        <div className="espera__botones">
          {faltan.map((id) => (
            <Boton
              key={id}
              variante="secundario"
              onClick={() => onResponder(id)}
            >
              Responder por {nombreDeUsuario(id)}
            </Boton>
          ))}
        </div>
      ) : null}
      {isOwner ? (
        <div className="espera__botones">
          <Boton
            variante="secundario"
            busy={sending ? 'Terminando…' : false}
            onClick={() => void act.restFinish()}
          >
            Terminar sin esperar
          </Boton>
        </div>
      ) : null}
    </div>
  );

  if (!objetivo || !personaje || !hoja || yaEligio) {
    const resumen = personaje && eleccionActual ? eleccionActual : [];
    return (
      <div className="espera__panel espera__panel--descanso">
        <p className="espera__titulo-accion">{tituloDescanso}</p>
        <p className="espera__nota">
          {personaje
            ? `${personaje.name} ya eligió sus movimientos.`
            : 'Elige los movimientos del descanso.'}
        </p>
        {resumen.length > 0 ? (
          <ul className="espera__lista-movimientos">
            {resumen.map((move, indice) => (
              <li key={`${indice}-${move.move}`}>{resumenMovimientoDescanso(move, nombreDePersonaje)}</li>
            ))}
          </ul>
        ) : null}
        {bloqueFaltan}
      </div>
    );
  }

  const opcionesMovimiento: { valor: TipoMovimiento; etiqueta: string }[] = [
    { valor: '', etiqueta: 'Elegir acción' },
    { valor: 'wounds', etiqueta: 'Curar heridas' },
    { valor: 'stress', etiqueta: 'Liberar Estrés' },
    { valor: 'armor', etiqueta: 'Reparar armadura' },
    { valor: 'prepare', etiqueta: 'Prepararse' },
    ...(pending.rest === 'long'
      ? [{ valor: 'project' as TipoMovimiento, etiqueta: 'Trabajar en un proyecto' }]
      : []),
    { valor: 'other', etiqueta: 'Otra cosa' },
  ];

  return (
    <div className="espera__panel espera__panel--descanso">
      <p className="espera__titulo-accion">{tituloDescanso}</p>
      {editando ? (
        <>
          <p className="espera__nota">
            {maxAcciones === 2 ? 'Dos acciones por persona.' : `${maxAcciones} acciones para ${personaje.name}.`}
          </p>
          <div className="espera__slots">
            {slots.map((slot, indice) => {
              const nivelObjetivo =
                slot.move === 'wounds' || slot.move === 'armor'
                  ? nivelDePersonaje(slot.targetId || personaje.id)
                  : personaje.level;
              return (
                <div className="espera__slot" key={indice}>
                  <label className="espera__campo">
                    <span>Acción {indice + 1}</span>
                    <select
                      ref={indice === 0 ? primerSelectRef : undefined}
                      value={slot.move}
                      onChange={(evento) => {
                        const move = evento.target.value as TipoMovimiento;
                        actualizarSlot(indice, {
                          move,
                          targetId: personaje.id,
                          note: '',
                        });
                      }}
                    >
                      {opcionesMovimiento.map((opcion) => (
                        <option key={opcion.valor} value={opcion.valor}>
                          {opcion.etiqueta}
                        </option>
                      ))}
                    </select>
                  </label>
                  {slot.move === 'wounds' || slot.move === 'armor' ? (
                    <label className="espera__campo">
                      <span>A quién</span>
                      <select
                        value={slot.targetId || personaje.id}
                        onChange={(evento) => actualizarSlot(indice, { targetId: evento.target.value })}
                      >
                        {view.characters.map((entrada) => {
                          const ch = entrada.character;
                          const modoSalud =
                            slot.move === 'wounds'
                              ? (ch.marks?.hp ?? 0) > 0
                                ? `${ch.marks?.hp ?? 0} PV ${(ch.marks?.hp ?? 0) === 1 ? 'marcado' : 'marcados'}`
                                : 'sin heridas'
                              : (ch.marks?.armor ?? 0) > 0
                                ? `${ch.marks?.armor ?? 0} de armadura ${(ch.marks?.armor ?? 0) === 1 ? 'marcada' : 'marcadas'}`
                                : 'sin armadura marcada';
                          return (
                            <option key={ch.id} value={ch.id}>
                              {ch.name}, {modoSalud}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  ) : null}
                  {slot.move === 'stress' ? (
                    <p className="espera__fijo">A ti mismo ({personaje.name}).</p>
                  ) : null}
                  {slot.move ? (
                    <p className="espera__dado-mov">
                      {textoMovimientoDescanso(slot.move, pending.rest, nivelObjetivo)}
                    </p>
                  ) : null}
                  {slot.move === 'other' ? (
                    <Campo
                      etiqueta="Otra cosa"
                      placeholder="tributo, receta, trance"
                      valor={slot.note}
                      maxLength={300}
                      onChange={(evento) => actualizarSlot(indice, { note: evento.target.value })}
                    />
                  ) : null}
                  {slot.move === 'project' ? (
                    <Campo
                      etiqueta="Proyecto"
                      placeholder="¿En qué proyecto trabajas?"
                      valor={slot.note}
                      maxLength={2000}
                      onChange={(evento) => actualizarSlot(indice, { note: evento.target.value })}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
          {faltaNota ? (
            <p className="espera__motivo">Escribe qué haces en «Otra cosa» o en el proyecto.</p>
          ) : null}
        </>
      ) : (
        <ul className="espera__resumen">
          {slots
            .filter((slot) => slot.move)
            .map((slot, indice) => (
              <li key={`${indice}-${slot.move}-${slot.targetId}`}>{lineaResumen(slot)}</li>
            ))}
        </ul>
      )}
      <div className="espera__botones">
        <Boton
          variante="principal"
          disabled={!puedeEnviar}
          busy={sending ? 'Guardando…' : false}
          onClick={() => void enviar()}
        >
          {seleccionadas > 0 && seleccionadas < maxAcciones
            ? `Confirmar con ${seleccionadas} de ${maxAcciones}`
            : 'Confirmar'}
        </Boton>
        {!editando ? (
          <Boton
            variante="secundario"
            onClick={() => {
              setSlotsEditados(slots.map((slot) => ({ ...slot })));
              setEditando(true);
            }}
          >
            Cambiar
          </Boton>
        ) : null}
      </div>
      {faltan.length > 0 ? bloqueFaltan : null}
    </div>
  );
}

// ---------------------------------------------------------------- muerte

export interface PanelMuerteProps {
  pending: PendingDeath;
  view: CampaignView;
  objetivo: CharacterView | null;
  esMio: boolean;
  characterId?: string;
  nombreUsuario: string;
  act: MesaAct;
  sending: boolean;
}

export function PanelMuerte({
  view,
  objetivo,
  esMio,
  characterId,
  nombreUsuario,
  act,
  sending,
}: PanelMuerteProps) {
  const [palabras, setPalabras] = useState('');
  const personaje = objetivo?.character ?? null;
  const hoja = objetivo?.sheet ?? null;
  const nombre = personaje?.name ?? (esMio ? 'Tu personaje' : 'El personaje');
  const nivel = personaje?.level ?? 1;
  const dadoEsperanza = hoja?.hopeDie ?? 12;
  const esperanzaMax = hoja?.hopeMax ?? 0;
  const cicatrices = personaje?.scars ?? 0;

  const elegir = (move: DeathMove): void => {
    void act.death(
      move,
      move === 'blaze' && palabras.trim() ? palabras.trim() : undefined,
      characterId,
    );
  };

  return (
    <div className="espera__panel espera__panel--muerte">
      <p className="espera__titulo-accion">
        {esMio ? 'Estás al borde de la muerte' : `${nombre} está al borde de la muerte`}
      </p>
      <p className="espera__nota">
        {esMio ? 'Elige cómo se despide.' : `${nombreUsuario} debe elegir cómo se despide ${nombre}.`}
      </p>

      <article className="espera__muerte-opcion">
        <h2>Gloria</h2>
        <p className="espera__nota">
          Una última acción que cuenta como crítico automático. Después, {esMio ? 'mueres' : 'muere'}.
        </p>
        <p className="espera__riesgo">
          Arriesga: la vida, a cambio de una última acción gloriosa.
        </p>
        <Campo
          etiqueta="¿Qué es lo último que haces?"
          area
          filas={2}
          valor={palabras}
          maxLength={4000}
          onChange={(evento) => setPalabras(evento.target.value)}
        />
        <Boton
          variante="peligro"
          busy={sending ? 'Despidiendo…' : false}
          onClick={() => elegir('blaze')}
        >
          Gloria
        </Boton>
      </article>

      <article className="espera__muerte-opcion">
        <h2>Evitar la muerte</h2>
        <p className="espera__nota">
          {esMio ? 'Caes inconsciente' : 'Cae inconsciente'} hasta recibir 1 PV o completar un descanso largo.
        </p>
        <p className="espera__riesgo">
          Arriesga: tiras 1d{dadoEsperanza}; si sale {nivel} o menos, ganas una cicatriz.
          {esperanzaMax <= 0
            ? ' No te quedan casillas de Esperanza: mueres.'
            : ''}
          {cicatrices > 0 ? ` Ya tienes ${cicatrices} cicatriz${cicatrices === 1 ? '' : 'es'}.` : ''}
        </p>
        <Boton
          variante="secundario"
          busy={sending ? 'Eligiendo…' : false}
          onClick={() => elegir('avoid')}
        >
          Evitar la muerte
        </Boton>
      </article>

      <article className="espera__muerte-opcion">
        <h2>Arriesgarlo todo</h2>
        <p className="espera__nota">
          Tira la dualidad. Si gana Esperanza, sigues en pie y liberas PV y Estrés por un total igual al
          dado de Esperanza, primero PV. Si gana Miedo, mueres. Si empatan, liberas todo.
        </p>
        <p className="espera__riesgo">
          Arriesga: la vida; con Miedo mayor, mueres.
        </p>
        <Boton
          variante="peligro"
          busy={sending ? 'Arriesgando…' : false}
          onClick={() => elegir('risk')}
        >
          Arriesgarlo todo
        </Boton>
      </article>
      <span className="sr-only">Partida de {view.title}</span>
    </div>
  );
}

// ---------------------------------------------------------------- espera

export function PanelEspera() {
  const { view, mine, isOwner, pending, act, sending } = useMesa();
  const idPendiente = pending?.id ?? null;
  const [responderEstado, setResponderEstado] = useState<{ id: string | null; char: string | null }>({
    id: idPendiente,
    char: null,
  });
  const responder = responderEstado.id === idPendiente ? responderEstado.char : null;
  const setResponder = (char: string | null): void => {
    setResponderEstado({ id: idPendiente, char });
  };

  if (!view || !pending) return null;

  if (pending.type === 'rest') {
    const idMio = mine?.character.id ?? null;
    const destinoId =
      responder !== null && Object.prototype.hasOwnProperty.call(pending.choices, responder)
        ? responder
        : idMio !== null && Object.prototype.hasOwnProperty.call(pending.choices, idMio)
          ? idMio
          : Object.keys(pending.choices)[0] ?? null;
    const objetivo = personajeDe(view, destinoId);
    const porOtro = Boolean(destinoId && destinoId !== idMio);
    return (
      <section className="espera" aria-label="Descanso pendiente">
        {responder !== null && responder !== idMio ? (
          <div className="espera__respondiendo">
            <span>Respondiendo por {nombreUsuarioDe(view, responder)}</span>
            <Boton variante="discreto" onClick={() => setResponder(null)}>
              Cancelar
            </Boton>
          </div>
        ) : null}
        <PanelDescanso
          key={`${pending.id}:${destinoId ?? 'ninguno'}:${responder ?? ''}`}
          pending={pending}
          view={view}
          objetivo={objetivo}
          characterId={porOtro ? destinoId ?? undefined : undefined}
          isOwner={isOwner}
          act={act}
          sending={sending}
          onResponder={(id) => setResponder(id)}
        />
      </section>
    );
  }

  const objetivoId = pending.characterId;
  const objetivo = personajeDe(view, objetivoId);
  const nombreUsuario = nombreUsuarioDe(view, objetivoId);
  const esMio = Boolean(mine && mine.character.id === objetivoId);
  const mostrando = esMio || responder === objetivoId;

  if (!mostrando) {
    const puedeAyudar = Boolean(
      pending.type === 'roll' &&
        pending.kind !== 'reaction' &&
        mine &&
        mine.character.id !== pending.characterId &&
        mine.character.status === 'alive' &&
        mine.character.hope >= 1 &&
        !pending.helpers.includes(mine.character.id),
    );
    const linea =
      pending.type === 'roll'
        ? `${nombreUsuario} está tirando ${NOMBRE_RASGO[pending.trait]}`
        : pending.type === 'damage'
          ? `${nombreUsuario} tiene un golpe pendiente de ${pending.amount} de daño ${nombreTiposDano(pending.types)}`
          : `${nombreUsuario} está al borde de la muerte`;
    return (
      <section className="espera espera--ajena" aria-live="polite">
        {pending.type === 'roll' ? <GrupoEncabezado pending={pending} view={view} /> : null}
        <p className="espera__linea-espera">{linea}</p>
        <div className="espera__botones">
          {puedeAyudar ? (
            <Boton
              variante="principal"
              busy={sending ? 'Ayudando…' : false}
              onClick={() => void act.help()}
            >
              Ayudar, gasta 1 de Esperanza
            </Boton>
          ) : null}
          {isOwner ? (
            <Boton variante="secundario" onClick={() => setResponder(objetivoId)}>
              Responder por {nombreUsuario}
            </Boton>
          ) : null}
        </div>
      </section>
    );
  }

  const characterId = !esMio && responder === objetivoId ? objetivoId : undefined;
  const clave = `${pending.id}:${objetivoId}:${characterId ?? 'propio'}`;
  return (
    <section className="espera" aria-label="Acción pendiente">
      {responder === objetivoId && !esMio ? (
        <div className="espera__respondiendo">
          <span>Respondiendo por {nombreUsuario}</span>
          <Boton variante="discreto" onClick={() => setResponder(null)}>
            Cancelar
          </Boton>
        </div>
      ) : null}
      {pending.type === 'roll' ? (
        <PanelTirada
          key={clave}
          pending={pending}
          view={view}
          objetivo={objetivo}
          esMio={esMio}
          characterId={characterId}
          act={act}
          sending={sending}
        />
      ) : pending.type === 'damage' ? (
        <PanelDano
          key={clave}
          pending={pending}
          view={view}
          objetivo={objetivo}
          esMio={esMio}
          characterId={characterId}
          act={act}
          sending={sending}
        />
      ) : (
        <PanelMuerte
          key={clave}
          pending={pending}
          view={view}
          objetivo={objetivo}
          esMio={esMio}
          characterId={characterId}
          nombreUsuario={nombreUsuario}
          act={act}
          sending={sending}
        />
      )}
    </section>
  );
}

export default PanelEspera;
