import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { Domain } from '../../shared/types.ts';
import { Package, Power, Sparkles, Sword } from 'lucide-react';
import { useMesa } from '../store/mesa.tsx';
import { Boton } from '../kit/Boton.tsx';
import { Carta } from '../kit/Carta.tsx';
import { Hoja } from '../kit/Hoja.tsx';
import { Texto } from '../kit/Texto.tsx';
import { DOMINIOS, NOMBRE_DISTANCIA } from '../labels.ts';
import { filtrarMano, opcionesDeMano, ordenarMano, palabraSalud, rangoDeAdversario } from './reglas.ts';
import type { AccionMano, EfectoMano, EntradaMano } from './reglas.ts';
import { cerrarOpcionMano, useAperturaMano } from './manoApertura.ts';
import './Mano.css';

interface BlancoMano {
  id: string;
  nombre: string;
  etiqueta: string;
}

interface FilaAccionProps {
  accion: AccionMano;
  blancos: BlancoMano[];
  enviando: boolean;
  nivel: 3 | 4;
  blancoInicial?: string | null;
  onEjecutar: (ids: string[], escala: number) => void;
}

function FilaAccion({ accion, blancos, enviando, nivel, blancoInicial, onEjecutar }: FilaAccionProps) {
  const Etiqueta = nivel === 4 ? 'h4' : 'h3';
  const [cantidad, setCantidad] = useState(1);
  const [elegidos, setElegidos] = useState<string[]>(() =>
    blancoInicial && blancos.some((blanco) => blanco.id === blancoInicial) ? [blancoInicial] : [],
  );
  const alcance = accion.teAcercas
    ? 'cerca, te acercas'
    : accion.range
      ? NOMBRE_DISTANCIA[accion.range] ?? 'distancia desconocida'
      : 'sin alcance definido';
  const max = Math.max(1, accion.maxEscala);
  const cantidadSegura = Math.max(1, Math.min(max, cantidad));
  const requiere = accion.requiereBlancos && blancos.length > 0;
  const unico = blancos.length === 1;
  const varios = blancos.length > 1;
  const variosPorElegir = varios && accion.maxBlancos <= 1;
  const variosMultiples = varios && accion.maxBlancos > 1;
  const seleccionable = variosPorElegir && Boolean(blancoInicial);
  const maxBlancos = Math.max(1, accion.maxBlancos);
  const elegidosValidos = elegidos.filter((id) => blancos.some((blanco) => blanco.id === id));
  const blancoElegido = blancos.find((blanco) => blanco.id === elegidosValidos[0]) ?? null;

  const alternarBlanco = (id: string): void => {
    setElegidos((actuales) => {
      const validos = actuales.filter((actual) => blancos.some((blanco) => blanco.id === actual));
      if (validos.includes(id)) return validos.filter((actual) => actual !== id);
      if (maxBlancos <= 1) return [id];
      if (validos.length >= maxBlancos) return [...validos.slice(1), id];
      return [...validos, id];
    });
  };

  return (
    <div className="mano__accion">
      <div className="mano__accion-cabecera">
        <Etiqueta className="mano__accion-nombre">{accion.nombre}</Etiqueta>
        {accion.usosTexto ? <span className="mano__usos">{accion.usosTexto}</span> : null}
      </div>
      <p className="mano__meta">Alcance: {alcance}.</p>
      <p className="mano__meta">Coste: {accion.costesTexto}.</p>
      {accion.damageTexto ? <p className="mano__meta">Daño: {accion.damageTexto}.</p> : null}
      {accion.escalable ? (
        <div className="mano__escala">
          <span className="mano__escala-etiqueta">Cantidad</span>
          <div className="mano__escala-controles">
            <button
              type="button"
              className="mano__escala-boton"
              aria-label="Menos cantidad"
              disabled={cantidadSegura <= 1}
              onClick={() => setCantidad((valor) => Math.max(1, valor - 1))}
            >
              −
            </button>
            <input
              className="mano__escala-campo"
              type="number"
              inputMode="numeric"
              min={1}
              max={max}
              value={cantidadSegura}
              aria-label="Cantidad"
              onChange={(evento) => {
                const numero = Number.parseInt(evento.target.value, 10);
                if (!Number.isFinite(numero)) {
                  setCantidad(1);
                  return;
                }
                setCantidad(Math.max(1, Math.min(max, numero)));
              }}
            />
            <button
              type="button"
              className="mano__escala-boton"
              aria-label="Más cantidad"
              disabled={cantidadSegura >= max}
              onClick={() => setCantidad((valor) => Math.min(max, valor + 1))}
            >
              +
            </button>
          </div>
        </div>
      ) : null}
      {!accion.puede && accion.motivo ? (
        <p className="mano__motivo" role="note">
          {accion.motivo}
        </p>
      ) : null}
      {requiere && unico ? (
        <p className="mano__blanco-unico">{blancos[0]?.etiqueta}</p>
      ) : requiere ? (
        <div className="mano__blancos">
          <p className="mano__blancos-titulo">{variosMultiples ? 'Blancos' : 'Elige un blanco'}</p>
          <div className="mano__blancos-lista">
            {blancos.map((blanco) => {
              const elegido = elegidosValidos.includes(blanco.id);
              return (
                <button
                  key={blanco.id}
                  type="button"
                  className={`mano__blanco${(variosMultiples || seleccionable) && elegido ? ' mano__blanco--elegido' : ''}`}
                  disabled={!accion.puede}
                  aria-pressed={variosMultiples || seleccionable ? elegido : undefined}
                  onClick={() => {
                    if (!accion.puede) return;
                    if (variosPorElegir && !seleccionable) {
                      onEjecutar([blanco.id], cantidadSegura);
                      return;
                    }
                    alternarBlanco(blanco.id);
                  }}
                >
                  {blanco.etiqueta}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="mano__accion-pie">
        {variosPorElegir && !seleccionable ? null : requiere && unico ? (
          <Boton
            variante="principal"
            disabled={!accion.puede}
            busy={enviando ? 'Enviando…' : false}
            onClick={() => {
              const blanco = blancos[0];
              if (!blanco) return;
              onEjecutar([blanco.id], cantidadSegura);
            }}
          >
            {`${accion.textoBoton} a ${blancos[0]?.nombre ?? 'ese blanco'}`}
          </Boton>
        ) : requiere && (variosMultiples || seleccionable) ? (
          <Boton
            variante="principal"
            disabled={!accion.puede || elegidosValidos.length === 0}
            busy={enviando ? 'Enviando…' : false}
            onClick={() =>
              onEjecutar(variosPorElegir ? elegidosValidos.slice(0, 1) : elegidosValidos, cantidadSegura)
            }
          >
            {seleccionable && blancoElegido
              ? `${accion.textoBoton} a ${blancoElegido.nombre}`
              : accion.textoBoton}
          </Boton>
        ) : (
          <Boton
            variante="principal"
            disabled={!accion.puede}
            busy={enviando ? 'Enviando…' : false}
            onClick={() =>
              onEjecutar(
                accion.requiereBlancos ? accion.blancos.slice(0, 1) : accion.blancos,
                cantidadSegura,
              )
            }
          >
            {accion.textoBoton}
          </Boton>
        )}
      </div>
    </div>
  );
}

function FilaEfecto({
  efecto,
  enviando,
  nivel,
  onAlternar,
}: {
  efecto: EfectoMano;
  enviando: boolean;
  nivel: 3 | 4;
  onAlternar: () => void;
}) {
  const Etiqueta = nivel === 4 ? 'h4' : 'h3';
  return (
    <div className="mano__efecto">
      <div className="mano__accion-cabecera">
        <Etiqueta className="mano__accion-nombre">{efecto.nombre}</Etiqueta>
        <span className={`mano__estado${efecto.encendido ? ' mano__estado--activo' : ''}`}>
          {efecto.encendido ? 'Encendido' : 'Apagado'}
        </span>
      </div>
      <p className="mano__meta">Coste: {efecto.costesTexto}.</p>
      {efecto.texto ? <Texto texto={efecto.texto} /> : null}
      {!efecto.puede && efecto.motivo ? (
        <p className="mano__motivo" role="note">
          {efecto.motivo}
        </p>
      ) : null}
      <div className="mano__accion-pie">
        <Boton
          variante={efecto.encendido ? 'secundario' : 'principal'}
          disabled={!efecto.puede}
          busy={enviando ? 'Guardando…' : false}
          onClick={onAlternar}
        >
          {efecto.encendido ? 'Apagar' : 'Encender'}
        </Boton>
      </div>
    </div>
  );
}

function iconoDe(entrada: EntradaMano, activo: boolean) {
  if (entrada.tipo === 'ataque') return <Sword size={20} strokeWidth={1.75} aria-hidden="true" />;
  if (entrada.tipo === 'objeto') return <Package size={20} strokeWidth={1.75} aria-hidden="true" />;
  if (entrada.tipo === 'efecto') {
    return <Power size={20} strokeWidth={1.75} aria-hidden="true" data-activo={activo ? 'si' : 'no'} />;
  }
  if (entrada.tipo === 'carta' && entrada.dominio) {
    const info = DOMINIOS[entrada.dominio];
    if (info) {
      const Icono = info.icono;
      return <Icono size={20} strokeWidth={1.75} aria-hidden="true" />;
    }
  }
  return <Sparkles size={20} strokeWidth={1.75} aria-hidden="true" />;
}

function estiloDominio(dominio: Domain | undefined): CSSProperties | undefined {
  if (!dominio) return undefined;
  const info = DOMINIOS[dominio];
  if (!info) return undefined;
  return { '--dominio-color': info.color } as CSSProperties;
}

function etiquetaBlanco(
  id: string,
  view: NonNullable<ReturnType<typeof useMesa>['view']>,
  actorId: string,
): BlancoMano | null {
  const adversario = view.scene.adversaries.find((adv) => adv.id === id);
  if (adversario) {
    const rango = rangoDeAdversario(adversario, actorId);
    const distancia = NOMBRE_DISTANCIA[rango] ?? 'distancia desconocida';
    const salud = palabraSalud(adversario.health).toLowerCase();
    return { id, nombre: adversario.name, etiqueta: `${adversario.name}, ${distancia}, ${salud}` };
  }
  const entrada = view.characters.find((item) => item.character.id === id);
  if (!entrada) return null;
  const personaje = entrada.character;
  const marcados = personaje.marks?.hp ?? 0;
  // idiomas: textos
  const estado =
    personaje.status === 'dead'
      ? 'muerto'
      : personaje.status === 'down'
        ? 'caído'
        : personaje.status === 'retired'
          ? 'retirado'
          : marcados > 0
            ? `${marcados} PV ${marcados === 1 ? 'marcado' : 'marcados'}`
            : 'sin heridas';
  return { id, nombre: personaje.name, etiqueta: `${personaje.name}, ${estado}` };
}

export function Mano() {
  const { view, mine, ix, act, sending } = useMesa();
  const apertura = useAperturaMano();
  const [abiertoElegido, setAbiertoElegido] = useState<string | null>(null);
  const abiertoId = apertura?.clave ?? abiertoElegido;
  const [ordenFijo, setOrdenFijo] = useState<string[] | null>(null);

  const entradas =
    view && mine && ix
      ? opcionesDeMano({
          personaje: mine,
          personajes: view.characters,
          adversarios: view.scene.adversaries,
          miedo: view.fear,
          ix,
          view,
        })
      : [];
  const entrada = abiertoId ? entradas.find((item) => item.clave === abiertoId) ?? null : null;

  if (!view || !mine || !ix) return null;

  const enCombate = view.scene.kind === 'combat';
  const base = ordenarMano(filtrarMano(entradas, enCombate));
  let visibles = base;
  if (ordenFijo) {
    const peso = new Map(ordenFijo.map((clave, indice) => [clave, indice]));
    visibles = [...base].sort(
      (a, b) => (peso.get(a.clave) ?? Number.MAX_SAFE_INTEGER) - (peso.get(b.clave) ?? Number.MAX_SAFE_INTEGER),
    );
  }
  const abrir = (clave: string): void => {
    setOrdenFijo(visibles.map((item) => item.clave));
    setAbiertoElegido(clave);
  };
  const cerrarHoja = (): void => {
    setAbiertoElegido(null);
    setOrdenFijo(null);
    cerrarOpcionMano();
  };

  const blancoDeApertura = (accion: AccionMano): string | null => {
    if (!apertura?.blanco) return null;
    return accion.blancos.includes(apertura.blanco) ? apertura.blanco : null;
  };

  const ejecutar = (accion: AccionMano, ids: string[], escala: number): void => {
    if (accion.kind === 'attack' && accion.weaponId) {
      void act.attack(accion.weaponId, ids);
      return;
    }
    void act.use(accion.sourceId, accion.actionId, ids, escala);
  };

  const blancosDe = (accion: AccionMano): BlancoMano[] =>
    accion.blancos
      .map((id) => etiquetaBlanco(id, view, mine.character.id))
      .filter((blanco): blanco is BlancoMano => Boolean(blanco));

  const alternarEfecto = (efecto: EfectoMano): void => {
    if (!efecto.puede) return;
    const actuales = new Set(mine.character.toggles ?? []);
    if (efecto.encendido) actuales.delete(efecto.id);
    else actuales.add(efecto.id);
    void act.editCharacter(mine.character.id, { toggles: [...actuales] });
  };

  const cartaSegura =
    entrada?.carta && !DOMINIOS[entrada.carta.domain]
      ? { ...entrada.carta, domain: 'valor' as Domain }
      : entrada?.carta;

  return (
    <section className="mano" aria-label="Mano y acciones">
      <div className="mano__tira">
        {visibles.length === 0 ? <p className="mano__vacio">No hay acciones a la mano.</p> : null}
        {visibles.map((item) => {
          const activo = Boolean(item.efectos[0]?.encendido);
          const clases = [
            'mano__ficha',
            `mano__ficha--${item.tipo}`,
            !item.puede ? 'mano__ficha--apagada' : '',
            activo ? 'mano__ficha--activa' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const estadoEfecto = item.efectos[0]
            ? item.efectos[0].encendido
              ? 'Encendido'
              : 'Apagado'
            : item.sub;
          return (
            <button
              key={item.clave}
              type="button"
              className={clases}
              style={estiloDominio(item.dominio)}
              aria-disabled={!item.puede ? true : undefined}
              aria-pressed={item.tipo === 'efecto' ? activo : undefined}
              title={item.motivo ?? item.nombre}
              onClick={() => abrir(item.clave)}
            >
              <span className="mano__banda" aria-hidden="true" />
              <span className="mano__icono">{iconoDe(item, activo)}</span>
              <span className="mano__ficha-texto">
                <span className="mano__ficha-nombre">{item.nombre}</span>
                <span className="mano__ficha-sub">
                  {!item.puede && item.motivo ? item.motivo : estadoEfecto}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <Hoja abierto={Boolean(entrada)} onCerrar={cerrarHoja} titulo={entrada?.nombre}>
        {entrada ? (
          entrada.carta ? (
            <div className="mano__detalle-carta">
              <Carta
                carta={cartaSegura}
                acciones={
                  <div className="mano__acciones">
                    {entrada.acciones.map((accion) => (
                      <FilaAccion
                        key={accion.clave}
                        accion={accion}
                        blancos={blancosDe(accion)}
                        enviando={sending}
                        nivel={entrada.carta ? 4 : 3}
                        blancoInicial={blancoDeApertura(accion)}
                        onEjecutar={(ids, escala) => {
                          cerrarHoja();
                          ejecutar(accion, ids, escala);
                        }}
                      />
                    ))}
                  </div>
                }
              />
            </div>
          ) : (
            <div className="mano__detalle">
              <p className="mano__detalle-sub">{entrada.sub}</p>
              {entrada.texto ? <Texto texto={entrada.texto} /> : null}
              <div className="mano__acciones">
                {entrada.acciones.map((accion) => (
                  <FilaAccion
                    key={accion.clave}
                    accion={accion}
                    blancos={blancosDe(accion)}
                    enviando={sending}
                    nivel={entrada.carta ? 4 : 3}
                    blancoInicial={blancoDeApertura(accion)}
                    onEjecutar={(ids, escala) => {
                      cerrarHoja();
                      ejecutar(accion, ids, escala);
                    }}
                  />
                ))}
              </div>
            </div>
          )
        ) : null}
        {entrada && entrada.efectos.length > 0 ? (
          <div className="mano__efectos">
            {entrada.efectos.map((efecto) => (
              <FilaEfecto
                key={efecto.clave}
                efecto={efecto}
                enviando={sending}
                nivel={entrada.carta ? 4 : 3}
                onAlternar={() => alternarEfecto(efecto)}
              />
            ))}
          </div>
        ) : null}
      </Hoja>
    </section>
  );
}

export default Mano;
