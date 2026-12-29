import type { AdversaryView, CampaignView } from '../../shared/types.ts';
import { useMesa } from '../store/mesa.tsx';
import { Boton } from '../kit/Boton.tsx';
import { Hoja } from '../kit/Hoja.tsx';
import { Retrato } from '../kit/Retrato.tsx';
import { Texto } from '../kit/Texto.tsx';
import { NOMBRE_DISTANCIA, NOMBRE_TIPO_ADVERSARIO } from '../labels.ts';
import { opcionesDeMano, palabraSalud, claseSalud } from './reglas.ts';
import type { AccionMano, EntradaMano } from './reglas.ts';
import { coberturaDeAtaque, motivoSinAlcance } from './tablero.ts';
import { abrirOpcionMano } from './manoApertura.ts';
import './Adversarios.css';

export interface HojaAdversarioProps {
  adversario: AdversaryView | null;
  view: CampaignView;
  onCerrar: () => void;
}

function etiquetaOpcion(entrada: EntradaMano, accion: AccionMano): string {
  if (entrada.tipo === 'ataque') return accion.nombre;
  return accion.nombre && accion.nombre !== entrada.nombre
    ? `${entrada.nombre}: ${accion.nombre}`
    : entrada.nombre;
}

function QueHacer({
  adversario,
  view,
  onCerrar,
}: {
  adversario: AdversaryView;
  view: CampaignView;
  onCerrar: () => void;
}) {
  const { mine, ix } = useMesa();
  if (!mine || !ix || !view.scene.board || adversario.defeated) return null;
  const apresado = (mine.character.conditions ?? []).some((condicion) => {
    const id = (condicion.id ?? '').toLowerCase();
    return id === 'restrained' || id === 'apresado' || id === 'apresada';
  });
  const entradas = opcionesDeMano({
    personaje: mine,
    personajes: view.characters,
    adversarios: view.scene.adversaries,
    miedo: view.fear,
    ix,
    view,
  });
  const opciones = entradas.flatMap((entrada) =>
    entrada.acciones
      .filter((accion) => accion.blancos.includes(adversario.id))
      .map((accion) => ({ entrada, accion })),
  );
  const motivo =
    opciones.length > 0
      ? null
      : entradas
          .flatMap((entrada) => entrada.acciones)
          .find((accion) => (accion.esAtaque || accion.kind === 'attack') && accion.motivo)?.motivo ??
        motivoSinAlcance(view, mine.character.id, apresado);

  return (
    <section className="adversarios__que-hacer" aria-label="Qué le haces">
      <h3>Qué le haces</h3>
      {opciones.length === 0 ? (
        <p className="adversarios__motivo" role="note">
          {motivo}
        </p>
      ) : (
        <div className="adversarios__opciones">
          {opciones.map(({ entrada, accion }) => {
            const base = accion.range;
            const cubierto =
              base && base !== 'self'
                ? coberturaDeAtaque(view, mine.character.id, adversario.id, base, apresado)
                : false;
            return (
              <Boton
                key={`${entrada.clave}:${accion.clave}`}
                variante="secundario"
                className="adversarios__opcion"
                onClick={() => {
                  abrirOpcionMano(entrada.clave, adversario.id);
                  onCerrar();
                }}
              >
                <span className="adversarios__opcion-texto">
                  <span>{etiquetaOpcion(entrada, accion)}</span>
                  {cubierto ? (
                    <span className="adversarios__opcion-cobijo">
                      A cubierto: tiras con desventaja
                    </span>
                  ) : null}
                </span>
              </Boton>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function HojaAdversario({ adversario, view, onCerrar }: HojaAdversarioProps) {
  const nombresPersonajes = new Map(
    view.characters.map((entrada) => [entrada.character.id, entrada.character.name]),
  );
  return (
    <Hoja
      abierto={Boolean(adversario)}
      onCerrar={onCerrar}
      titulo={adversario?.name ?? 'Adversario'}
    >
      {adversario ? (
        <div className="adversarios__hoja">
          <div className="adversarios__hoja-cabecera">
            <Retrato src={adversario.portrait} nombre={adversario.name} tam={56} />
            <div>
              <p className="adversarios__hoja-tipo">
                {NOMBRE_TIPO_ADVERSARIO[adversario.type] ?? 'Adversario'}
              </p>
              <p
                className={`adversarios__hoja-estado adversarios__estado--${claseSalud(adversario.health)}`}
              >
                {palabraSalud(adversario.health)}
              </p>
            </div>
          </div>
          <Texto texto={adversario.text} />
          <p className="adversarios__hoja-dato">
            {adversario.engaged.length > 0
              ? `Cuerpo a cuerpo con ${adversario.engaged
                  .map((id) => nombresPersonajes.get(id) ?? id)
                  .join(', ')}.`
              : `Distancia: ${NOMBRE_DISTANCIA[adversario.range] ?? 'desconocida'}.`}
          </p>
          {adversario.difficulty !== null ? (
            <p className="adversarios__hoja-dato">Dificultad {adversario.difficulty}.</p>
          ) : (
            <p className="adversarios__hoja-dato">Aún no conoces su Dificultad.</p>
          )}
          {adversario.conditions.length > 0 ? (
            <div className="adversarios__hoja-condiciones">
              <h3>Condiciones</h3>
              <ul>
                {adversario.conditions.map((condicion) => (
                  <li key={condicion.id}>
                    {condicion.name}
                    {condicion.until ? `: ${condicion.until}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <QueHacer adversario={adversario} view={view} onCerrar={onCerrar} />
        </div>
      ) : null}
    </Hoja>
  );
}

export default HojaAdversario;
