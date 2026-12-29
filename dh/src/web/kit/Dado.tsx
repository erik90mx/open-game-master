import { useEffect, useId, useState } from 'react';
import { prefersReducedMotion } from '@/lib/effects-mode';
import './Dado.css';

export type TonoDado = 'esperanza' | 'miedo' | 'neutro';
export type EstadoDado = 'quieto' | 'girando' | 'gana' | 'pierde';

export interface PuntoDado {
  x: number;
  y: number;
}

export interface GeometriaDado {
  tam: number;
  centro: PuntoDado;
  central: PuntoDado[];
  alrededor: PuntoDado[][];
  caras: PuntoDado[][];
  contorno: PuntoDado[];
}

const RADIO_CONTORNO = 44;
const PROPORCION_CENTRAL = 0.618;
const TONOS_ALREDEDOR = ['clara', 'honda', 'mas-honda', 'honda', 'clara'] as const;

function punto(cx: number, cy: number, radio: number, angulo: number): PuntoDado {
  return { x: cx + radio * Math.cos(angulo), y: cy + radio * Math.sin(angulo) };
}

/** Dodecaedro de frente: decágono regular, pentágono central y cinco caras alrededor. */
export function geometriaDado(tam = 100): GeometriaDado {
  const centro = { x: tam / 2, y: tam / 2 };
  const radioContorno = (tam / 100) * RADIO_CONTORNO;
  const radioCentral = radioContorno * PROPORCION_CENTRAL;

  const contorno: PuntoDado[] = [];
  for (let k = 0; k < 10; k += 1) {
    const angulo = -Math.PI / 2 + (k * 36 * Math.PI) / 180;
    contorno.push(punto(centro.x, centro.y, radioContorno, angulo));
  }

  const central: PuntoDado[] = [];
  for (let k = 0; k < 5; k += 1) {
    const angulo = -Math.PI / 2 + (k * 72 * Math.PI) / 180;
    central.push(punto(centro.x, centro.y, radioCentral, angulo));
  }

  const alrededor = Array.from({ length: 5 }, (_, k) => [
    central[k]!,
    contorno[(2 * k) % 10]!,
    contorno[(2 * k + 1) % 10]!,
    contorno[(2 * k + 2) % 10]!,
    central[(k + 1) % 5]!,
  ]);
  const caras = [central, ...alrededor];

  return { tam, centro, central, alrededor, caras, contorno };
}

export const geometriaDeDado = geometriaDado;

function formatear(puntos: PuntoDado[]): string {
  const redondear = (valor: number): number => {
    const redondeado = Math.round(valor * 10000) / 10000;
    return Object.is(redondeado, -0) ? 0 : redondeado;
  };
  return puntos.map((p) => `${redondear(p.x)},${redondear(p.y)}`).join(' ');
}

function trayectoria(puntos: PuntoDado[]): string {
  if (puntos.length === 0) return '';
  const redondear = (valor: number): number => {
    const redondeado = Math.round(valor * 10000) / 10000;
    return Object.is(redondeado, -0) ? 0 : redondeado;
  };
  const [primero, ...resto] = puntos;
  const inicio = `M ${redondear(primero!.x)} ${redondear(primero!.y)}`;
  const lineas = resto.map((p) => `L ${redondear(p.x)} ${redondear(p.y)}`).join(' ');
  return `${inicio} ${lineas} Z`;
}

function caraAlAzar(): number {
  return Math.floor(Math.random() * 12) + 1;
}

function normalizarValor(valor: number | null | undefined): number | null {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null;
  return valor;
}

export interface DadoProps {
  tono?: TonoDado;
  valor?: number | null;
  tam?: number;
  estado?: EstadoDado;
  className?: string;
}

export function Dado({
  tono = 'esperanza',
  valor,
  tam = 64,
  estado = 'quieto',
  className = '',
}: DadoProps) {
  const idClip = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const valorNormalizado = normalizarValor(valor);
  const [caraGiro, setCaraGiro] = useState<number | null>(() => caraAlAzar());
  const quieto = prefersReducedMotion();
  const mostrado = estado === 'girando' && !quieto ? caraGiro : valorNormalizado;

  useEffect(() => {
    if (estado !== 'girando' || quieto) return undefined;
    const intervalo = setInterval(() => setCaraGiro(caraAlAzar()), 90);
    const fin = setTimeout(() => {
      clearInterval(intervalo);
      setCaraGiro(valorNormalizado);
    }, 900);
    return () => {
      clearInterval(intervalo);
      clearTimeout(fin);
    };
  }, [estado, valorNormalizado, quieto]);

  const geo = geometriaDado(tam);
  const nombreTono = tono === 'esperanza' ? 'Esperanza' : tono === 'miedo' ? 'Miedo' : 'neutro';
  const etiqueta =
    mostrado === null ? `Dado de ${nombreTono} sin valor` : `Dado de ${nombreTono}: ${mostrado}`;
  const clases = `dado dado--${tono} dado--${estado}${className ? ` ${className}` : ''}`;
  const tamTexto = tam * 0.42;

  return (
    <svg
      className={clases}
      viewBox={`0 0 ${tam} ${tam}`}
      width={tam}
      height={tam}
      role="img"
      aria-label={etiqueta}
      data-tono={tono}
      data-estado={estado}
      data-valor={valorNormalizado ?? undefined}
    >
      <defs>
        <clipPath id={`dado-clip-${idClip}`}>
          <path d={trayectoria(geo.contorno)} />
        </clipPath>
      </defs>
      <g clipPath={`url(#dado-clip-${idClip})`}>
        <polygon
          className="dado__cara dado__cara--central"
          data-parte="central"
          points={formatear(geo.central)}
        />
        {geo.alrededor.map((cara, indice) => (
          <polygon
            key={indice}
            className={`dado__cara dado__cara--${TONOS_ALREDEDOR[indice]}`}
            data-parte="alrededor"
            data-cara={indice}
            points={formatear(cara)}
          />
        ))}
      </g>
      <polygon
        className="dado__contorno"
        data-parte="contorno"
        data-lados="10"
        points={formatear(geo.contorno)}
      />
      {mostrado !== null ? (
        <text
          className="dado__valor"
          x={geo.centro.x}
          y={geo.centro.y}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={tamTexto}
          aria-hidden="true"
        >
          {mostrado}
        </text>
      ) : null}
    </svg>
  );
}
