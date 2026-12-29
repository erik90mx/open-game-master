import { useEffect, useMemo, useRef, useState } from 'react';
import type { Character, CharacterView } from '../../shared/types.ts';
import type { CharacterPatchInput } from '../../shared/api.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { gearChange } from '../../engine/gear.ts';
import { sheetOf } from '../../engine/sheet.ts';
import {
  Boton,
  Campo,
  Cargando,
  Carta,
  Casillas,
  contarCasillas,
  FichaCarta,
  Hoja,
  Plegado,
  Retrato,
  Texto,
  avisar,
} from '../kit/index.ts';
import { editCharacter as apiEditar } from '../api.ts';
import { recursosDe } from '../recursos.ts';
import { useContent } from '../store/content.ts';
import { useMesa } from '../store/mesa.tsx';
import { NOMBRE_DANO, NOMBRE_DISTANCIA, NOMBRE_RASGO } from '../labels.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { enLista } from '../../idiomas/texto.ts';
import { traduceSheet } from '../store/traduce.ts';
import { RetratoEditable } from './EditorRetrato.tsx';
import { Equipo } from './Equipo.tsx';
import {
  agruparRasgos,
  etiquetaTipoRasgo,
  firmar,
  galeriaDeRetratos,
  lineaPersonaje,
  retratoDePersonaje,
  textoAtaqueRasgo,
  textoDesglose,
} from './partes.ts';
import './HojaPersonaje.css';

export interface HojaPersonajeProps {
  view: CharacterView;
  mesa?: boolean;
}

type EditarHoja = (patch: CharacterPatchInput, silencioso?: boolean) => Promise<boolean>;

function aplicarPatchLocal(
  character: Character,
  patch: CharacterPatchInput,
  ix: ContentIndex,
  view: CharacterView,
  peligro = false,
): CharacterView {
  const next: Character = {
    ...character,
    equip: { ...character.equip, stowed: [...character.equip.stowed] },
    cards: character.cards.map((card) => ({ ...card })),
    items: character.items.map((item) => ({ ...item })),
    story: { ...character.story },
    used: { ...character.used },
    tokens: { ...character.tokens },
    toggles: [...character.toggles],
  };
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.pronouns !== undefined) next.pronouns = patch.pronouns;
  if (patch.look !== undefined) next.look = patch.look;
  if (patch.portrait !== undefined) next.portrait = patch.portrait;
  if (patch.notes !== undefined) next.story.notes = patch.notes;
  if (patch.gear) {
    const cambio = gearChange(next, ix, patch.gear.key, patch.gear.move, {
      danger: peligro,
      freeStress: Math.max(0, view.sheet.stressMax - next.marks.stress),
    });
    if (cambio.ok) {
      next.equip = cambio.equip;
      next.items = cambio.items;
      if (cambio.stress > 0) {
        next.marks = {
          ...next.marks,
          stress: Math.min(view.sheet.stressMax, next.marks.stress + cambio.stress),
        };
      }
    }
  }
  if (patch.cards) {
    const mapa = new Map(patch.cards.map((card) => [card.id, card.loadout]));
    next.cards = next.cards.map((card) => ({ ...card, loadout: mapa.get(card.id) ?? card.loadout }));
  }
  if (patch.items) next.items = patch.items.map((item) => ({ ...item }));
  if (patch.toggles) next.toggles = [...patch.toggles];
  if (patch.tokens) next.tokens = { ...patch.tokens };
  try {
    return { character: next, sheet: traduceSheet(sheetOf(next, ix)) };
  } catch {
    return { character: next, sheet: view.sheet };
  }
}

function HojaSuelta({ view }: { view: CharacterView }) {
  const ix = useContent();
  const [vista, setVista] = useState(view);
  if (vista !== view && vista.character.id !== view.character.id) {
    setVista(view);
  }

  if (!ix) return <Cargando texto="Cargando la hoja…" />;

  const editar: EditarHoja = async (patch, silencioso = false) => {
    try {
      const actualizada = await apiEditar(vista.character.id, patch);
      setVista(actualizada);
      if (!silencioso) avisar('Hoja guardada.', { tono: 'exito' });
      return true;
    } catch (error) {
      setVista(view);
      const mensaje = error instanceof Error && error.message ? error.message : 'No se pudo guardar la hoja.';
      avisar(mensaje, { tono: 'error' });
      return false;
    }
  };

  return (
    <VistaHoja
      key={vista.character.id}
      view={vista}
      ix={ix}
      mesa={false}
      propio
      peligro={false}
      pausa={null}
      editar={editar}
      actualizarVistaLocal={(patch) => setVista((actual) => aplicarPatchLocal(actual.character, patch, ix, actual))}
    />
  );
}

function HojaEnMesa({ view }: { view: CharacterView }) {
  const { ix, act, me, view: vistaMesa, narrating } = useMesa();
  const [vista, setVista] = useState(view);
  const peligro = vistaMesa?.scene.kind === 'combat';
  const pausa = narrating ? 'El DJ está narrando.' : null;
  if (vista !== view && vista.character.updatedAt !== view.character.updatedAt) {
    setVista(view);
  }

  if (!ix) return <Cargando texto="Cargando la hoja…" />;

  const editar: EditarHoja = async (patch, silencioso = false) => {
    setVista((actual) => aplicarPatchLocal(actual.character, patch, ix, actual, peligro));
    const ok = await act.editCharacter(vista.character.id, patch);
    if (!ok) {
      setVista(view);
      return false;
    }
    if (!silencioso) avisar('Hoja actualizada.', { tono: 'exito' });
    return true;
  };

  return (
    <VistaHoja
      key={vista.character.id}
      view={vista}
      ix={ix}
      mesa
      propio={vista.character.userId === me?.id && vistaMesa?.status !== 'finished'}
      peligro={peligro}
      pausa={pausa}
      editar={editar}
      actualizarVistaLocal={(patch) => setVista((actual) => aplicarPatchLocal(actual.character, patch, ix, actual, peligro))}
    />
  );
}

interface VistaHojaProps {
  view: CharacterView;
  ix: ContentIndex;
  mesa: boolean;
  propio: boolean;
  peligro: boolean;
  pausa: string | null;
  editar: EditarHoja;
  actualizarVistaLocal: (patch: CharacterPatchInput) => void;
}

function VistaHoja({ view, ix, mesa, propio, peligro, pausa, editar }: VistaHojaProps) {
  const ch = view.character;
  const sheet = view.sheet;
  const [desglose, setDesglose] = useState<'evasion' | 'armadura' | 'umbrales' | null>(null);
  const [cartaAbierta, setCartaAbierta] = useState<string | null>(null);
  const [notas, setNotas] = useState(ch.story.notes);
  const [estadoNotas, setEstadoNotas] = useState<'idle' | 'guardando' | 'guardado' | 'error'>('idle');
  const ultimaNota = useRef(ch.story.notes);

  const guardarNotas = async (valor: string): Promise<void> => {
    if (valor === ultimaNota.current) return;
    const ok = await editar({ notes: valor }, true);
    if (ok) {
      ultimaNota.current = valor;
      setEstadoNotas('guardado');
    } else {
      setEstadoNotas('error');
    }
  };

  useEffect(() => {
    if (notas === ultimaNota.current) return undefined;
    const temporizador = setTimeout(() => {
      if (notas !== ultimaNota.current) {
        void editar({ notes: notas }, true).then((ok) => {
          if (ok) {
            ultimaNota.current = notas;
            setEstadoNotas('guardado');
          } else {
            setEstadoNotas('error');
          }
        });
      }
    }, 700);
    return () => clearTimeout(temporizador);
  }, [editar, notas]);

  const grupos = useMemo(() => agruparRasgos(sheet.features), [sheet.features]);
  const retratos = galeriaDeRetratos(ch);
  const cartasMano = ch.cards.filter((card) => card.loadout);
  const cartasBoveda = ch.cards.filter((card) => !card.loadout);
  const topeMano = Math.min(5, sheet.loadoutMax);
  const detalleCarta = cartaAbierta ? ix.card(cartaAbierta) : undefined;
  const entradaCarta = cartaAbierta ? ch.cards.find((card) => card.id === cartaAbierta) : undefined;

  const cambiarCarta = (id: string, loadout: boolean): void => {
    const nuevas = ch.cards.map((card) => (card.id === id ? { ...card, loadout } : { ...card }));
    if (loadout && ch.cards.filter((card) => card.loadout && card.id !== id).length >= topeMano) {
      avisar(`La mano ya tiene ${topeMano} cartas. Pasa una a la bóveda antes.`, { tono: 'error' });
      return;
    }
    const carta = ix.card(id);
    if (mesa && loadout && carta) {
      avisar(`Recuperar ${carta.name} cuesta ${carta.recall} de Estrés.`, { tono: 'info' });
    }
    void editar({ cards: nuevas });
  };

  const desplegar = (clave: 'evasion' | 'armadura' | 'umbrales'): void => {
    setDesglose((actual) => (actual === clave ? null : clave));
  };

  const bloqueRasgos = (
    <section className="hoja__bloque" aria-labelledby="hoja-rasgos-titulo">
      <h3 id="hoja-rasgos-titulo">Rasgos</h3>
      <dl className="hoja__rasgos">
        {(['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const).map((trait) => (
          <div key={trait} className="hoja__rasgo">
            <dt>{NOMBRE_RASGO[trait]}</dt>
            <dd>{firmar(sheet.traits[trait] ?? ch.traits[trait] ?? 0)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );

  const bloqueRecursos = (
    <section className="hoja__bloque" aria-labelledby="hoja-recursos-titulo">
      <h3 id="hoja-recursos-titulo">Recursos</h3>
      <div className="hoja__recursos">
        {recursosDe(view).map(({ res, etiqueta, ...casillas }) => {
          const { total, llenas, estado } = contarCasillas(casillas);
          return (
            <div key={res} className="hoja__recurso">
              <div className="hoja__recurso-fila">
                <span className="hoja__recurso-nombre">{etiqueta}</span>
                <span className="hoja__recurso-valor">
                  {res === 'armor' && total === 0
                    ? 'Sin armadura'
                    : estado === 'acumulados'
                      ? `${llenas} de ${total} acumulados`
                      : `${llenas} de ${total} disponibles`}
                  {res === 'hope' && ch.scars > 0 ? `, ${ch.scars} ${ch.scars === 1 ? 'cicatriz' : 'cicatrices'}` : ''}
                </span>
              </div>
              <Casillas {...casillas} compacta />
            </div>
          );
        })}
      </div>
    </section>
  );

  const historia = [{ q: 'Aspecto', a: ch.look }, ...ch.story.background, ...ch.story.connections].filter(
    (entrada) => entrada.a.trim(),
  );

  return (
    <section className={`hoja-personaje${mesa ? ' hoja-personaje--mesa' : ''}`} aria-label="Hoja de personaje">
      <header className="hoja-personaje__cabecera">
        {propio ? (
          <RetratoEditable
            nombre={ch.name}
            visible={retratoDePersonaje(ch)}
            galeria={retratos}
            tam={72}
            onElegir={(url) => editar({ portrait: url }, true)}
          />
        ) : (
          <Retrato src={retratoDePersonaje(ch)} nombre={ch.name} tam={72} alt={`Retrato de ${ch.name}`} />
        )}
        <div className="hoja-personaje__identidad">
          <h2 className="hoja-personaje__nombre">{ch.name || 'Sin nombre'}</h2>
          <p className="hoja-personaje__linea">
            {[lineaPersonaje(view, ix), ch.pronouns].filter(Boolean).join(', ')}
          </p>
        </div>
      </header>

      {mesa ? (
        <>
          {bloqueRecursos}
          {bloqueRasgos}
        </>
      ) : (
        bloqueRasgos
      )}

      <section className="hoja__bloque" aria-labelledby="hoja-defensa-titulo">
        <h3 id="hoja-defensa-titulo">Defensa</h3>
        <div className="hoja__stats">
          <button
            type="button"
            className={`hoja__stat${desglose === 'evasion' ? ' hoja__stat--abierto' : ''}`}
            aria-expanded={desglose === 'evasion'}
            onClick={() => desplegar('evasion')}
          >
            <span className="hoja__stat-nombre">Evasión</span>
            <span className="hoja__stat-valor">{sheet.evasion}</span>
          </button>
          <button
            type="button"
            className={`hoja__stat${desglose === 'armadura' ? ' hoja__stat--abierto' : ''}`}
            aria-expanded={desglose === 'armadura'}
            onClick={() => desplegar('armadura')}
          >
            <span className="hoja__stat-nombre">Armadura</span>
            <span className="hoja__stat-valor">{sheet.armorMax}</span>
          </button>
          <button
            type="button"
            className={`hoja__stat${desglose === 'umbrales' ? ' hoja__stat--abierto' : ''}`}
            aria-expanded={desglose === 'umbrales'}
            onClick={() => desplegar('umbrales')}
          >
            <span className="hoja__stat-nombre">Umbrales</span>
            <span className="hoja__stat-valor">
              {sheet.major} y {sheet.severe}
            </span>
          </button>
        </div>
        {desglose ? (
          <div className="hoja__desglose" role="region" aria-live="polite">
            {desglose === 'evasion' ? (
              <p>
                Evasión {sheet.evasion}: {textoDesglose(sheet.breakdown.evasion)}
              </p>
            ) : null}
            {desglose === 'armadura' ? (
              <p>
                Armadura {sheet.armorMax}: {textoDesglose(sheet.breakdown.armorMax)}
              </p>
            ) : null}
            {desglose === 'umbrales' ? (
              <>
                <p>
                  Umbral mayor {sheet.major}: {textoDesglose(sheet.breakdown.major)}
                </p>
                <p>
                  Umbral grave {sheet.severe}: {textoDesglose(sheet.breakdown.severe)}
                </p>
              </>
            ) : null}
          </div>
        ) : (
          <p className="hoja__nota">Toca Evasión, Armadura o Umbrales para ver su desglose.</p>
        )}
      </section>

      {mesa ? null : bloqueRecursos}

      <section className="hoja__bloque" aria-labelledby="hoja-condiciones-titulo">
        <h3 id="hoja-condiciones-titulo">Condiciones</h3>
        {ch.conditions.length === 0 ? (
          <p className="hoja__nota">Sin condiciones.</p>
        ) : (
          <ul className="hoja__lista">
            {ch.conditions.map((condicion) => (
              <li key={condicion.id}>
                <strong>{condicion.name}</strong>
                {condicion.until ? `: ${condicion.until}` : ''}
                {condicion.from ? ` (${condicion.from})` : ''}
              </li>
            ))}
          </ul>
        )}
        {sheet.warnings.length > 0 ? (
          <ul className="hoja__avisos">
            {sheet.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="hoja__bloque" aria-labelledby="hoja-ataques-titulo">
        <h3 id="hoja-ataques-titulo">Ataques</h3>
        {sheet.attacks.length === 0 ? (
          <p className="hoja__nota">Sin ataques disponibles.</p>
        ) : (
          <ul className="hoja__ataques">
            {sheet.attacks.map((attack) => (
              <li key={`${attack.slot}-${attack.id}`} className="hoja__ataque">
                <div className="hoja__ataque-cabecera">
                  <strong>{attack.name}</strong>
                  <span className="hoja__ataque-dano">{attack.damageText}</span>
                </div>
                <p className="hoja__ataque-datos">
                  {textoAtaqueRasgo(attack)}, {NOMBRE_DISTANCIA[attack.range] ?? attack.range}, {enLista(attack.types.map((tipo) => NOMBRE_DANO[tipo]), IDIOMA)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Equipo
        ch={ch}
        sheet={sheet}
        ix={ix}
        propio={propio}
        peligro={peligro}
        pausa={pausa}
        onGear={(gear) => {
          void editar({ gear });
        }}
      />

      <section className="hoja__bloque" aria-labelledby="hoja-experiencias-titulo">
        <h3 id="hoja-experiencias-titulo">Experiencias</h3>
        {ch.experiences.length === 0 ? (
          <p className="hoja__nota">Sin Experiencias.</p>
        ) : (
          <ul className="hoja__lista">
            {ch.experiences.map((experiencia) => (
              <li key={experiencia.id}>
                <strong>{experiencia.name}</strong> {firmar(experiencia.value)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hoja__bloque" aria-labelledby="hoja-rasgos-extra-titulo">
        <h3 id="hoja-rasgos-extra-titulo">Rasgos y dones</h3>
        <div className="hoja__plegados">
          {grupos.map((grupo) => (
            <Plegado key={grupo.clave} titulo={`${grupo.titulo} (${grupo.rasgos.length})`}>
              <div className="hoja__rasgos-lista">
                {grupo.rasgos.map((entrada, indice) => (
                  <article key={`${entrada.sourceId}-${entrada.feature.id}-${indice}`} className="hoja__rasgo-feature">
                    <h4 className="hoja__rasgo-nombre">
                      {entrada.feature.name}
                      {entrada.feature.nameEn && entrada.feature.nameEn !== entrada.feature.name ? (
                        <span className="hoja__en"> {entrada.feature.nameEn}</span>
                      ) : null}
                    </h4>
                    <p className="hoja__rasgo-meta">
                      {entrada.sourceName}, {etiquetaTipoRasgo(entrada.feature.form)}
                      {Object.keys(entrada.usesLeft).length > 0
                        ? `, ${Object.values(entrada.usesLeft)
                            .map((left) => `${left} usos`)
                            .join(', ')}`
                        : ''}
                      {entrada.tokens ? `, ${entrada.tokens.now}/${entrada.tokens.max ?? '∞'} fichas` : ''}
                    </p>
                    <Texto texto={entrada.feature.text} />
                  </article>
                ))}
              </div>
            </Plegado>
          ))}
        </div>
      </section>

      <section className="hoja__bloque" aria-labelledby="hoja-cartas-titulo">
        <h3 id="hoja-cartas-titulo">Cartas</h3>
        <div className="hoja__cartas-grupo">
          <h4>En mano ({cartasMano.length} de {topeMano})</h4>
          <div className="hoja__fichas">
            {cartasMano.length === 0 ? (
              <p className="hoja__nota">Sin cartas en mano.</p>
            ) : (
              cartasMano.map((card) => {
                const def = ix.card(card.id);
                return def ? (
                  <div key={card.id} className="hoja__carta-fila">
                    <FichaCarta carta={def} alTocar={() => setCartaAbierta(card.id)} />
                    {propio ? (
                      <Boton variante="discreto" onClick={() => cambiarCarta(card.id, false)}>
                        Guardar en la bóveda
                      </Boton>
                    ) : null}
                  </div>
                ) : null;
              })
            )}
          </div>
        </div>
        <div className="hoja__cartas-grupo">
          <h4>Bóveda ({cartasBoveda.length})</h4>
          <div className="hoja__fichas">
            {cartasBoveda.length === 0 ? (
              <p className="hoja__nota">La bóveda está vacía.</p>
            ) : (
              cartasBoveda.map((card) => {
                const def = ix.card(card.id);
                const lleno = cartasMano.length >= topeMano;
                return def ? (
                  <div key={card.id} className="hoja__carta-fila">
                    <FichaCarta carta={def} alTocar={() => setCartaAbierta(card.id)} />
                    {propio ? (
                      <div className="hoja__carta-acciones">
                        {mesa ? (
                          <span className="hoja__coste">
                            Recuperar esta carta cuesta {def.recall} de Estrés
                          </span>
                        ) : null}
                        <Boton
                          variante="secundario"
                          onClick={() => cambiarCarta(card.id, true)}
                          disabled={lleno}
                        >
                          {mesa ? `Recuperar (${def.recall} de Estrés)` : 'Pasar a la mano'}
                        </Boton>
                        {lleno ? <span className="hoja__nota">La mano está llena.</span> : null}
                      </div>
                    ) : null}
                  </div>
                ) : null;
              })
            )}
          </div>
        </div>
      </section>

      <section className="hoja__bloque" aria-labelledby="hoja-historia-titulo">
        <h3 id="hoja-historia-titulo">Historia y notas</h3>
        {historia.length > 0 ? (
          <div className="hoja__historia">
            {historia.map((entrada, indice) => (
              <div key={`${entrada.q}-${indice}`} className="hoja__historia-item">
                <p className="hoja__historia-q">{entrada.q}</p>
                <p>{entrada.a}</p>
              </div>
            ))}
          </div>
        ) : null}
        {propio ? (
          <div
            onBlur={() => {
              if (notas !== ultimaNota.current) void guardarNotas(notas);
            }}
          >
            <Campo
              etiqueta="Notas"
              area
              filas={4}
              maxLength={4000}
              valor={notas}
              onChange={(evento) => {
                const valor = evento.target.value;
                setNotas(valor);
                setEstadoNotas(valor === ultimaNota.current ? 'idle' : 'guardando');
              }}
              ayuda={
                estadoNotas === 'guardando'
                  ? 'Guardando…'
                  : estadoNotas === 'guardado'
                    ? 'Notas guardadas.'
                    : estadoNotas === 'error'
                      ? 'No se pudieron guardar las notas. Inténtalo de nuevo.'
                      : 'Se guardan solas.'
              }
            />
          </div>
        ) : ch.story.notes.trim() ? (
          <p className="hoja__notas">{ch.story.notes}</p>
        ) : null}
      </section>

      <Hoja
        abierto={Boolean(detalleCarta)}
        onCerrar={() => setCartaAbierta(null)}
        titulo={detalleCarta?.name ?? 'Carta'}
      >
        {detalleCarta ? (
          <div className="hoja__carta-detalle">
            <Carta
              carta={detalleCarta}
              acciones={
                propio && entradaCarta ? (
                  entradaCarta.loadout ? (
                    <Boton variante="secundario" onClick={() => cambiarCarta(detalleCarta.id, false)}>
                      Guardar en la bóveda
                    </Boton>
                  ) : (
                    <Boton
                      variante="principal"
                      onClick={() => cambiarCarta(detalleCarta.id, true)}
                      disabled={cartasMano.length >= topeMano}
                    >
                      {mesa ? `Recuperar (${detalleCarta.recall} de Estrés)` : 'Pasar a la mano'}
                    </Boton>
                  )
                ) : null
              }
            />
            {mesa && propio && entradaCarta && !entradaCarta.loadout ? (
              <p className="hoja__nota">Recuperar esta carta cuesta {detalleCarta.recall} de Estrés.</p>
            ) : null}
            {propio && entradaCarta && !entradaCarta.loadout && cartasMano.length >= topeMano ? (
              <p className="hoja__nota">La mano ya tiene {topeMano} cartas. Pasa una a la bóveda antes.</p>
            ) : null}
          </div>
        ) : null}
      </Hoja>
    </section>
  );
}

export function HojaPersonaje({ view, mesa = false }: HojaPersonajeProps) {
  return mesa ? <HojaEnMesa view={view} /> : <HojaSuelta view={view} />;
}

export default HojaPersonaje;
