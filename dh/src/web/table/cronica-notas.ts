import type { EventData, Message } from '../../shared/types.ts';
import { original } from '../store/traduce.ts';

// idiomas: no
const PREFIJO = 'Nota: ';

function esNota(mensaje: Message): mensaje is Message & { data: EventData } {
  if (mensaje.kind !== 'event') return false;
  const data = original(mensaje).data;
  if (!data || data.type !== 'event' || data.icon !== 'journal') return false;
  if (!Array.isArray(data.lines) || data.lines.length === 0) return false;
  return data.lines.every((line) => line.startsWith(PREFIJO));
}

/** Junta notas seguidas del DJ en un solo renglón para no tapar la historia en pantallas chicas. */
export function juntaNotas(mensajes: readonly Message[]): Message[] {
  const salida: Message[] = [];
  let cambio = false;
  let i = 0;

  while (i < mensajes.length) {
    const primero = mensajes[i]!;
    if (!esNota(primero)) {
      salida.push(primero);
      i++;
      continue;
    }

    let fin = i + 1;
    while (fin < mensajes.length && esNota(mensajes[fin]!)) fin++;

    if (fin - i === 1) {
      salida.push(primero);
    } else {
      cambio = true;
      const ultimo = mensajes[fin - 1]!;
      const titulos: string[] = [];
      const vistos = new Set<string>();
      for (let j = i; j < fin; j++) {
        const data = original(mensajes[j]!).data as EventData;
        for (const line of data.lines) {
          const titulo = line.slice(PREFIJO.length);
          if (vistos.has(titulo)) continue;
          vistos.add(titulo);
          titulos.push(titulo);
        }
      }
      const linea = `Notas: ${titulos.join('; ')}`;
      salida.push({
        ...primero,
        id: primero.id,
        seq: ultimo.seq,
        text: linea,
        data: { ...primero.data, type: 'event', icon: 'journal', lines: [linea] },
      });
    }
    i = fin;
  }

  return cambio ? salida : (mensajes as Message[]);
}
