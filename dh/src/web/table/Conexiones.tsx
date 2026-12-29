import { useMesa } from '../store/mesa.tsx';
import './Grupo.css';

interface FilaConexion {
  clave: string;
  de: string;
  pregunta: string;
  respuesta: string;
  otra: string | null;
}

export function Conexiones() {
  const { view } = useMesa();
  const personajes = view?.characters ?? [];
  const filas: FilaConexion[] = [];
  for (const { character } of personajes) {
    const conexiones = character.story?.connections ?? [];
    conexiones.forEach((entrada, indice) => {
      if (!entrada.a.trim()) return;
      const otraPersona = entrada.withId
        ? personajes.find((entradaPersonaje) => entradaPersonaje.character.id === entrada.withId)?.character
        : undefined;
      filas.push({
        clave: `${character.id}:${indice}`,
        de: character.name,
        pregunta: entrada.q,
        respuesta: entrada.a,
        otra: otraPersona?.name ?? null,
      });
    });
  }

  return (
    <section className="conexiones" aria-label="Conexiones">
      <h2 className="conexiones__titulo">Conexiones</h2>
      {filas.length === 0 ? (
        <p className="grupo__vacio">Todavía no hay conexiones.</p>
      ) : (
        <ul className="conexiones__lista">
          {filas.map((fila) => (
            <li key={fila.clave} className="conexiones__ficha">
              <p className="conexiones__pregunta">{fila.pregunta}</p>
              <p className="conexiones__respuesta">{fila.respuesta}</p>
              <p className="conexiones__con">
                {fila.otra ? `${fila.de}, sobre ${fila.otra}` : fila.de}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
