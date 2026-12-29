import { useState } from 'react';
import type { GmRollData, RollData } from '../../shared/types.ts';
import { Dado } from '../kit/Dado.tsx';
import { NOMBRE_RASGO } from '../labels.ts';
import { useMesa } from '../store/mesa.tsx';
import {
  etiquetaResultado,
  fraseTiradaDual,
  fraseTiradaGm,
  textoDano,
  tonoResultado,
} from './reglas.ts';
import './Tirada.css';

export interface TiradaProps {
  data: RollData | GmRollData;
  breve?: boolean;
}

function leerMesaOpcional() {
  try {
    return useMesa();
  } catch {
    return null;
  }
}

function nombreDeTirada(data: RollData | GmRollData, vista: ReturnType<typeof leerMesaOpcional>): string {
  if (data.type === 'gm') return data.attacker;
  const encontrado = vista?.view?.characters.find((entrada) => entrada.character.id === data.characterId);
  return encontrado?.character.name ?? 'Alguien';
}

function DesgloseDual({ data }: { data: RollData }) {
  return (
    <div className="tirada__desglose">
      <p className="tirada__desglose-titulo">Desglose</p>
      <ul className="tirada__sumas">
        {data.parts.map((part, indice) => (
          <li key={`${part.label}-${indice}`} className="tirada__suma">
            <span>{part.label}</span>
            <strong>{part.value >= 0 ? `+${part.value}` : `${part.value}`}</strong>
          </li>
        ))}
      </ul>
      <p className="tirada__total-linea">
        Total <strong>{data.total}</strong>
        {data.difficulty !== null ? ` contra ${data.difficulty}` : ''}
      </p>
      <p className="tirada__dados-linea">
        Esperanza {data.hope} en d{data.hopeDie}, Miedo {data.fear} en d{data.fearDie}
        {data.extra
          ? `, ${data.extra.kind === 'advantage' ? 'ventaja' : 'desventaja'} ${data.extra.value}`
          : ''}
        .
      </p>
      {data.damage ? (
        <p className="tirada__dano-linea">
          Daño {data.damage.text} = {textoDano(data.damage.total, data.damage.types)}
          {data.damage.critBonus > 0 ? ` (incluye ${data.damage.critBonus} del crítico)` : ''}.
        </p>
      ) : null}
    </div>
  );
}

function DesgloseGm({ data }: { data: GmRollData }) {
  return (
    <div className="tirada__desglose">
      <p className="tirada__desglose-titulo">Desglose</p>
      <p className="tirada__total-linea">
        d20 {data.d20} {data.bonus >= 0 ? '+' : ''}
        {data.bonus} = <strong>{data.total}</strong>
      </p>
      {data.dice.length > 1 ? (
        <p className="tirada__dados-linea">Dados: {data.dice.join(', ')}.</p>
      ) : null}
      {data.targets.length > 0 ? (
        <ul className="tirada__sumas">
          {data.targets.map((target) => (
            <li key={target.id} className="tirada__suma">
              <span>{target.name}</span>
              <strong>
                Evasión {target.evasion}: {target.hit ? 'acierta' : 'falla'}
              </strong>
            </li>
          ))}
        </ul>
      ) : null}
      {data.damage ? (
        <p className="tirada__dano-linea">
          Daño {data.damage.text} = {textoDano(data.damage.total, data.damage.types)}
          {data.damage.critBonus > 0 ? ` (incluye ${data.damage.critBonus} del crítico)` : ''}.
        </p>
      ) : null}
    </div>
  );
}

export function Tirada({ data, breve = false }: TiradaProps) {
  const [abierto, setAbierto] = useState(false);
  const mesa = leerMesaOpcional();
  const nombre = nombreDeTirada(data, mesa);
  const esDual = data.type === 'duality';
  const critico = esDual ? data.outcome === 'crit' : data.crit;
  const tono = esDual ? tonoResultado(data.outcome) : critico ? 'miedo' : 'neutro';
  const frase = esDual ? fraseTiradaDual(data, nombre) : fraseTiradaGm(data);
  const clases = [
    'tirada',
    breve ? 'tirada--breve' : 'tirada--completa',
    critico ? 'tirada--critico' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article className={clases} data-tipo={data.type} data-tono={tono}>
      <button
        type="button"
        className="tirada__resumen"
        aria-expanded={abierto}
        onClick={() => setAbierto((valor) => !valor)}
      >
        {esDual && data.tag ? (
          <span className="tirada__equipo">
            <span
              className={`tirada__equipo-par${data.tag.used === 'own' ? ' tirada__equipo-par--usado' : ''}`}
            >
              <span className="tirada__equipo-nombre">{nombre}</span>
              <span className="tirada__equipo-dados">
                <Dado
                  tono="esperanza"
                  valor={data.hope}
                  tam={breve ? 24 : 28}
                  estado={data.tag.used === 'own' && critico ? 'gana' : 'quieto'}
                />
                <Dado
                  tono="miedo"
                  valor={data.fear}
                  tam={breve ? 24 : 28}
                  estado={data.tag.used === 'own' && critico ? 'gana' : 'quieto'}
                />
              </span>
            </span>
            <span
              className={`tirada__equipo-par${data.tag.used === 'partner' ? ' tirada__equipo-par--usado' : ''}`}
            >
              <span className="tirada__equipo-nombre">{data.tag.name}</span>
              <span className="tirada__equipo-dados">
                <Dado
                  tono="esperanza"
                  valor={data.tag.hope}
                  tam={breve ? 24 : 28}
                  estado={data.tag.used === 'partner' && critico ? 'gana' : 'quieto'}
                />
                <Dado
                  tono="miedo"
                  valor={data.tag.fear}
                  tam={breve ? 24 : 28}
                  estado={data.tag.used === 'partner' && critico ? 'gana' : 'quieto'}
                />
              </span>
              <span className="tirada__equipo-total">{data.tag.total}</span>
            </span>
            <span className="tirada__equipo-usa">
              Se usa la de {data.tag.used === 'partner' ? data.tag.name : nombre}
            </span>
          </span>
        ) : (
          <span className={`tirada__dados${critico ? ' tirada__dados--critico' : ''}`}>
            {esDual ? (
              <>
                <Dado
                  tono="esperanza"
                  valor={data.hope}
                  tam={breve ? 28 : 34}
                  estado={critico ? 'gana' : 'quieto'}
                />
                <Dado
                  tono="miedo"
                  valor={data.fear}
                  tam={breve ? 28 : 34}
                  estado={critico ? 'gana' : 'quieto'}
                />
              </>
            ) : (
              <Dado
                tono="neutro"
                valor={data.d20}
                tam={breve ? 28 : 34}
                estado={critico ? 'gana' : 'quieto'}
              />
            )}
          </span>
        )}
        <span className="tirada__texto">
          <span className="tirada__frase">
            {esDual ? (
              <>
                {nombre} tira {NOMBRE_RASGO[data.trait] ?? 'Rasgo'}: <strong>{data.total}</strong>,{' '}
                <span className={`tirada__tono tirada__tono--${tono}`}>
                  {etiquetaResultado(data.outcome)}
                </span>
              </>
            ) : (
              frase
            )}
          </span>
          <span className="tirada__meta">
            {esDual && data.difficulty !== null ? (
              <span>contra {data.difficulty}</span>
            ) : null}
            {data.targets.map((target) => (
              <span
                key={target.id}
                className={`tirada__blanco${target.hit ? ' tirada__blanco--acierto' : ' tirada__blanco--fallo'}`}
              >
                {'evasion' in target
                  ? `${target.name}: ${target.hit ? 'acierta' : 'falla'} contra Evasión ${target.evasion}`
                  : `${target.hit ? 'Acierta a' : 'Falla a'} ${target.name}`}
              </span>
            ))}
            {data.damage ? (
              <span className="tirada__dano">Daño: {textoDano(data.damage.total, data.damage.types)}</span>
            ) : null}
            {esDual && data.kind !== 'action' && data.kind !== 'attack' && data.kind !== 'spellcast' ? (
              <span className="tirada__tipo">{data.kind === 'reaction' ? 'Reacción' : data.kind === 'action' ? 'Acción' : 'Tirada'}</span>
            ) : null}
          </span>
        </span>
        {critico ? <span className="tirada__critico">Crítico</span> : null}
        <span className="sr-only">
          {abierto ? 'Ocultar desglose' : 'Ver desglose'}
        </span>
      </button>

      {esDual && data.why ? <p className="tirada__why">{data.why}</p> : null}

      {data.lines.length > 0 ? (
        <ul className="tirada__lineas">
          {data.lines.map((line, indice) => (
            <li key={`${indice}-${line}`}>{line}</li>
          ))}
        </ul>
      ) : null}

      {abierto ? esDual ? <DesgloseDual data={data} /> : <DesgloseGm data={data} /> : null}
    </article>
  );
}

export default Tirada;
