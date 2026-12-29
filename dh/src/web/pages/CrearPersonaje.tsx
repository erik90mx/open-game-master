import { useEffect, useMemo, useState } from 'react';
import type { CharacterDraft } from '../../shared/types.ts';
import { validateDraft } from '../../engine/build.ts';
import { createCharacter, getCampaign, getCharacters, seatCharacter, suggest } from '../api.ts';
import { avisar, Boton, Cargando, Encabezado } from '../kit/index.ts';
import { go } from '../router.ts';
import { useContent } from '../store/content.ts';
import {
  aplicarSugerencia,
  borrarBorrador,
  campoDeError,
  cargarBorrador,
  guardarBorrador,
  NOMBRE_PASO,
  normalizarSugerencia,
  PASOS,
  sugerenciaDeEjemplo,
} from '../crear/logica.ts';
import type { Sugerencia } from '../crear/logica.ts';
import { ResumenPersonaje } from '../crear/ResumenPersonaje.tsx';
import { PasoClase } from '../crear/PasoClase.tsx';
import { PasoHerencia } from '../crear/PasoHerencia.tsx';
import { PasoRasgos } from '../crear/PasoRasgos.tsx';
import { PasoEquipo } from '../crear/PasoEquipo.tsx';
import { PasoCartas } from '../crear/PasoCartas.tsx';
import { PasoHistoria } from '../crear/PasoHistoria.tsx';
import type { BloqueSugerible } from '../crear/PasoHistoria.tsx';
import '../crear/crear.css';

function deseoDe(campo: BloqueSugerible): string {
  if (campo === 'identidad') return 'nombre, aspecto';
  if (campo === 'experiencias') return 'experiencias';
  if (campo === 'historia' || campo === 'conexiones') return 'respuestas';
  return 'nombre, aspecto, respuestas';
}

const SIN_RESPUESTA = 'La IA no contestó. Escríbelo tú o inténtalo en un momento.';

function completarSugerencia(sugerencia: Sugerencia, campo: BloqueSugerible | 'todo'): Sugerencia {
  const out: Sugerencia = { ...sugerencia, respuestas: [...sugerencia.respuestas] };
  if (campo === 'identidad' || campo === 'todo') {
    const ejemplo = sugerenciaDeEjemplo('identidad');
    if (!out.nombre) out.nombre = ejemplo.nombre;
    if (!out.aspecto) out.aspecto = ejemplo.aspecto;
  }
  if (campo === 'experiencias' || campo === 'todo') {
    if (!out.experiencias) out.experiencias = sugerenciaDeEjemplo('experiencias').experiencias;
  }
  if (campo === 'companero') {
    const ejemplo = sugerenciaDeEjemplo('companero');
    if (!out.nombre) out.nombre = ejemplo.nombre;
    if (!out.aspecto) out.aspecto = ejemplo.aspecto;
    if (out.respuestas.length === 0) out.respuestas = [...ejemplo.respuestas];
  }
  return out;
}

function tieneRespuesta(sugerencia: Sugerencia, campo: BloqueSugerible | 'todo'): boolean {
  if (campo === 'identidad') return Boolean(sugerencia.nombre || sugerencia.aspecto);
  if (campo === 'experiencias') return Boolean(sugerencia.experiencias?.length);
  if (campo === 'historia') return Boolean(sugerencia.fondo?.length || sugerencia.respuestas.length);
  if (campo === 'conexiones') return Boolean(sugerencia.conexiones?.length || sugerencia.respuestas.length);
  if (campo === 'companero') return true;
  return Boolean(
    sugerencia.nombre ||
      sugerencia.aspecto ||
      sugerencia.experiencias?.length ||
      sugerencia.respuestas.length,
  );
}

export default function CrearPersonaje() {
  const ix = useContent();
  const [borrador, setBorrador] = useState<CharacterDraft | null>(null);
  const [paso, setPaso] = useState(0);
  const [proponiendo, setProponiendo] = useState<BloqueSugerible | 'todo' | null>(null);
  const [creando, setCreando] = useState(false);
  const [mostrarConexiones, setMostrarConexiones] = useState(false);

  useEffect(() => {
    if (!ix || borrador) return undefined;
    let activo = true;
    const tarea = (async () => {
      let existentes: string[] = [];
      try {
        const lista = await getCharacters();
        existentes = lista.map((entrada) => entrada.character.name);
      } catch {
        // Sin la lista seguimos con un nombre al azar.
      }
      if (activo) setBorrador((actual) => actual ?? cargarBorrador(ix, undefined, existentes));
    })();
    return () => {
      activo = false;
      void tarea;
    };
  }, [borrador, ix]);

  useEffect(() => {
    const partida =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('partida') : null;
    if (!partida) return undefined;
    let activo = true;
    getCampaign(partida)
      .then((vista) => {
        if (activo) setMostrarConexiones(vista.characters.length > 0);
      })
      .catch(() => {
        if (activo) setMostrarConexiones(false);
      });
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (ix && borrador) guardarBorrador(borrador);
  }, [borrador, ix]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.scrollTo(0, 0);
    } catch {
      // En entornos de prueba sin scroll no hace falta.
    }
  }, [paso]);

  const errores = useMemo(() => {
    if (!ix || !borrador) return [];
    return validateDraft(borrador, ix);
  }, [borrador, ix]);

  if (!ix || !borrador) return <Cargando texto="Preparando la creación de personaje…" />;

  const cambiar = (siguiente: CharacterDraft): void => {
    setBorrador(siguiente);
  };

  const proponer = async (campo: BloqueSugerible | 'todo'): Promise<void> => {
    if (proponiendo !== null) return;
    setProponiendo(campo);
    let aplicado = false;
    try {
      if (campo === 'companero') {
        const ejemplo = completarSugerencia(sugerenciaDeEjemplo('companero'), 'companero');
        setBorrador((actual) => (actual ? aplicarSugerencia(actual, ejemplo, 'companero') : actual));
        aplicado = true;
        return;
      }
      const respuesta = await suggest({
        draft: borrador,
        want: campo === 'todo' ? 'nombre, aspecto, experiencias, respuestas' : deseoDe(campo),
      });
      const sugerencia = normalizarSugerencia(respuesta);
      if (!tieneRespuesta(sugerencia, campo)) {
        avisar(SIN_RESPUESTA, { tono: 'info' });
        return;
      }
      const final = completarSugerencia(sugerencia, campo);
      setBorrador((actual) => (actual ? aplicarSugerencia(actual, final, campo) : actual));
      aplicado = true;
    } catch {
      avisar(SIN_RESPUESTA, { tono: 'info' });
    } finally {
      setProponiendo(null);
      if (campo === 'todo' && aplicado) setPaso(6);
    }
  };

  const hazloPorMi = (): void => {
    void proponer('todo');
  };

  const crear = async (): Promise<void> => {
    if (creando) return;
    const problemas = validateDraft(borrador, ix);
    if (problemas.length > 0) {
      const primero = problemas[0]!;
      avisar(primero.message, { tono: 'error' });
      setPaso(campoDeError(primero.field));
      return;
    }
    setCreando(true);
    let creadoId: string | null = null;
    try {
      const creado = await createCharacter(borrador);
      creadoId = creado.character.id;
      const parametros = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
      const partida = parametros.get('partida');
      if (partida) {
        await seatCharacter(partida, { characterId: creadoId });
        borrarBorrador();
        go(`/partida/${partida}`);
      } else {
        borrarBorrador();
        go(`/personajes/${creadoId}`);
      }
    } catch (error) {
      const mensaje = error instanceof Error && error.message ? error.message : 'No se pudo crear el personaje.';
      avisar(mensaje, { tono: 'error' });
      if (creadoId) {
        borrarBorrador();
        go(`/personajes/${creadoId}`);
      }
    } finally {
      setCreando(false);
    }
  };

  const resumen = (
    <ResumenPersonaje
      draft={borrador}
      ix={ix}
      errores={errores}
      onCrear={() => void crear()}
      creando={creando}
      onCambio={cambiar}
      mostrarCrear={paso !== 6}
    />
  );

  const pasoActual =
    paso === 0 ? (
      <PasoClase
        draft={borrador}
        ix={ix}
        errores={errores}
        onCambio={cambiar}
        onHazloPorMi={hazloPorMi}
        haciendo={proponiendo === 'todo'}
      />
    ) : paso === 1 ? (
      <PasoHerencia draft={borrador} ix={ix} errores={errores} onCambio={cambiar} />
    ) : paso === 2 ? (
      <PasoRasgos draft={borrador} ix={ix} errores={errores} onCambio={cambiar} />
    ) : paso === 3 ? (
      <PasoEquipo draft={borrador} ix={ix} errores={errores} onCambio={cambiar} />
    ) : paso === 4 ? (
      <PasoCartas draft={borrador} ix={ix} errores={errores} onCambio={cambiar} />
    ) : (
      <PasoHistoria
        draft={borrador}
        ix={ix}
        errores={errores}
        onCambio={cambiar}
        onProponer={(campo) => void proponer(campo)}
        proponiendo={proponiendo}
        mostrarConexiones={mostrarConexiones}
      />
    );

  return (
    <div className="crear">
      <div className="crear__contenido">
        <Encabezado
          titulo="Crear personaje"
          volver="/personajes"
          subtitulo="Seis pasos cortos. Puedes seguir sin tocar nada y ajustar después."
        />

        <div className="crear__progreso" aria-label={`Paso ${Math.min(paso + 1, 6)} de 6`}>
          <p className="crear__progreso-texto" aria-live="polite">
            {paso < 6 ? `Paso ${paso + 1} de 6: ${NOMBRE_PASO(paso)}` : 'Resumen'}
          </p>
          <ol className="crear__pasos">
            {PASOS.map((nombre, indice) => (
              <li
                key={nombre}
                className={`crear__paso-item${indice === paso ? ' crear__paso-item--actual' : ''}${indice < paso ? ' crear__paso-item--hecho' : ''}`}
                aria-current={indice === paso ? 'step' : undefined}
              >
                <span className="crear__paso-numero">{indice + 1}</span>
                <span className="crear__paso-nombre">{nombre}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="crear__cuerpo">
          <div className="crear__principal">
            {paso === 6 ? (
              resumen
            ) : (
              <section className="crear__panel" aria-label={NOMBRE_PASO(paso)}>
                {pasoActual}
              </section>
            )}
          </div>
          {paso < 6 ? <aside className="crear__lateral">{resumen}</aside> : null}
        </div>
      </div>

      <footer className="crear__barra">
        <Boton
          variante="secundario"
          onClick={() => setPaso((actual) => Math.max(0, actual - 1))}
          disabled={paso === 0 || creando}
        >
          Atrás
        </Boton>
        {paso === 6 ? (
          <Boton
            variante="principal"
            onClick={() => void crear()}
            busy={creando ? 'Creando…' : false}
            disabled={creando}
          >
            Crear personaje
          </Boton>
        ) : (
          <Boton
            variante="principal"
            onClick={() => setPaso((actual) => Math.min(6, actual + 1))}
            disabled={creando}
          >
            {paso === 5 ? 'Ver resumen' : 'Siguiente'}
          </Boton>
        )}
      </footer>
    </div>
  );
}
