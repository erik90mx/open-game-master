// Marcado ligero a elementos de React. Nunca se interpreta HTML.
import type { ReactNode } from 'react';
import './Texto.css';

export interface TextoProps {
  texto?: string;
  children?: ReactNode;
  className?: string;
}

function parseInline(texto: string, clave: string): ReactNode[] {
  const nodos: ReactNode[] = [];
  let i = 0;
  let acumulado = '';
  let contador = 0;

  const vaciar = (): void => {
    if (acumulado) {
      nodos.push(acumulado);
      acumulado = '';
    }
  };

  const empujar = (nodo: ReactNode): void => {
    vaciar();
    nodos.push(nodo);
  };

  while (i < texto.length) {
    const caracter = texto[i] ?? '';
    if (caracter === '*') {
      const esDoble = texto[i + 1] === '*';
      if (esDoble) {
        const cierre = texto.indexOf('**', i + 2);
        if (cierre > i + 2) {
          const interior = texto.slice(i + 2, cierre);
          contador += 1;
          empujar(
            <strong key={`${clave}-f-${contador}`}>{parseInline(interior, `${clave}-f-${contador}`)}</strong>,
          );
          i = cierre + 2;
          continue;
        }
        acumulado += '**';
        i += 2;
        continue;
      }

      const cierre = texto.indexOf('*', i + 1);
      if (cierre > i + 1) {
        const interior = texto.slice(i + 1, cierre);
        contador += 1;
        empujar(<em key={`${clave}-c-${contador}`}>{parseInline(interior, `${clave}-c-${contador}`)}</em>);
        i = cierre + 1;
        continue;
      }
    }
    acumulado += caracter;
    i += 1;
  }

  vaciar();
  return nodos;
}

function bloqueDeLineas(bloque: string, indice: number): ReactNode {
  const lineas = bloque.split('\n');
  const nodos: ReactNode[] = [];
  let i = 0;
  let contador = 0;

  while (i < lineas.length) {
    const linea = lineas[i] ?? '';
    const esLista = /^-\s+/.test(linea);

    if (esLista) {
      const elementos: string[] = [];
      while (i < lineas.length && /^-\s+/.test(lineas[i] ?? '')) {
        elementos.push((lineas[i] ?? '').replace(/^-\s+/, ''));
        i += 1;
      }
      contador += 1;
      nodos.push(
        <ul key={`${indice}-ul-${contador}`} className="texto__lista">
          {elementos.map((elemento, j) => (
            <li key={`${indice}-li-${contador}-${j}`}>{parseInline(elemento, `${indice}-li-${contador}-${j}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^[—–]/.test(linea)) {
      const parrafo: string[] = [];
      while (i < lineas.length && /^[—–]/.test(lineas[i] ?? '')) {
        parrafo.push(lineas[i] ?? '');
        i += 1;
      }
      const contenido: ReactNode[] = [];
      parrafo.forEach((parte, j) => {
        if (j > 0) contenido.push(<br key={`${indice}-br-${j}`} />);
        contenido.push(...parseInline(parte, `${indice}-d-${j}`));
      });
      contador += 1;
      nodos.push(
        <p key={`${indice}-dialogo-${contador}`} className="texto__dialogo">
          {contenido}
        </p>,
      );
      continue;
    }

    const parrafo: string[] = [];
    while (i < lineas.length && !/^-\s+/.test(lineas[i] ?? '') && !/^[—–]/.test(lineas[i] ?? '')) {
      parrafo.push(lineas[i] ?? '');
      i += 1;
    }
    const contenido: ReactNode[] = [];
    parrafo.forEach((parte, j) => {
      if (j > 0) contenido.push(<br key={`${indice}-brp-${j}`} />);
      contenido.push(...parseInline(parte, `${indice}-p-${j}`));
    });
    contador += 1;
    nodos.push(
      <p key={`${indice}-p-${contador}`} className="texto__parrafo">
        {contenido}
      </p>,
    );
  }

  return nodos;
}

export function parseTexto(texto: string): ReactNode {
  const normalizado = texto.replace(/\r\n?/g, '\n');
  if (!normalizado.trim()) return null;
  const bloques = normalizado.split(/\n[ \t]*\n+/);
  return (
    <>
      {bloques.map((bloque, indice) => (
        <Bloque key={`bloque-${indice}`} bloque={bloque} indice={indice} />
      ))}
    </>
  );
}

function Bloque({ bloque, indice }: { bloque: string; indice: number }) {
  return <>{bloqueDeLineas(bloque, indice)}</>;
}

export function Texto({ texto, children, className = '' }: TextoProps) {
  const fuente = typeof texto === 'string' ? texto : typeof children === 'string' ? children : null;
  if (fuente === null) {
    return children ? <div className={`texto${className ? ` ${className}` : ''}`}>{children}</div> : null;
  }
  if (!fuente.trim()) return null;
  return <div className={`texto${className ? ` ${className}` : ''}`}>{parseTexto(fuente)}</div>;
}
