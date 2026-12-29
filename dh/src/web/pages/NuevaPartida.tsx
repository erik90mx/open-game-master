import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Dices } from 'lucide-react';
import type { MarcoCampana } from '../api.ts';
import type { CampaignCreateInput } from '../../shared/api.ts';
import { ApiError, createCampaign, getFrames } from '../api.ts';
import { go } from '../router.ts';
import { Boton, Campo, Cargando, Encabezado, Opciones, Plegado, SelectorJuego, avisar } from '../kit/index.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { IDIOMAS, NOMBRE_PROPIO, type Idioma } from '../../idiomas/idioma.ts';
import './NuevaPartida.css';

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo crear la partida. Revisa tu red e inténtalo de nuevo.';
}


export function opcionesIdioma(): { valor: Idioma; etiqueta: string }[] {
  return IDIOMAS.map((opcion) => ({ valor: opcion, etiqueta: NOMBRE_PROPIO[opcion] }));
}

export function datosNuevaPartida(
  marco: MarcoCampana,
  idea: string,
  evitar: string,
  idioma: Idioma,
): CampaignCreateInput {
  return {
    frame: marco.id,
    title: marco.name || 'Nueva partida',
    premise: idea.trim(),
    avoid: evitar.trim(),
    language: idioma,
  };
}

export default function NuevaPartida() {
  const [frames, setFrames] = useState<MarcoCampana[] | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [marcoId, setMarcoId] = useState('');
  const [idioma, setIdioma] = useState<Idioma>(IDIOMA);
  const [idea, setIdea] = useState('');
  const [evitar, setEvitar] = useState('');
  const [errorIdea, setErrorIdea] = useState<string | undefined>(undefined);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    let vivo = true;
    getFrames()
      .then((lista) => {
        if (!vivo) return;
        setFrames(lista);
        setMarcoId((actual) => {
          if (actual) return actual;
          const preferido = lista.find((marco) => marco.id !== 'libre') ?? lista[0];
          return preferido?.id ?? '';
        });
      })
      .catch((error: unknown) => {
        if (vivo) setErrorCarga(mensajeDeError(error));
      });
    return () => {
      vivo = false;
    };
  }, [recarga]);

  const marco = frames?.find((entrada) => entrada.id === marcoId) ?? null;
  const esLibre = marcoId === 'libre';

  const elegirMarco = (id: string): void => {
    setMarcoId(id);
    setErrorIdea(undefined);
    setErrorGeneral(null);
  };

  const crear = async (evento: FormEvent<HTMLFormElement>): Promise<void> => {
    evento.preventDefault();
    if (creando) return;
    if (!marco) {
      setErrorGeneral('Elige un marco para empezar la partida.');
      return;
    }
    if (esLibre && !idea.trim()) {
      setErrorIdea('Cuéntanos tu idea para la partida. Es obligatoria con «Tu propia idea».');
      return;
    }
    setCreando(true);
    setErrorGeneral(null);
    try {
      const vista = await createCampaign(datosNuevaPartida(marco, idea, evitar, idioma));
      go(`/partida/${vista.id}`);
    } catch (error) {
      const mensaje = mensajeDeError(error);
      setErrorGeneral(mensaje);
      avisar(mensaje, { tono: 'error' });
    } finally {
      setCreando(false);
    }
  };

  return (
    <div className="nueva">
      <div className="nueva__contenido">
        <Encabezado titulo="Nueva partida" volver="/" />

        {errorCarga && frames === null ? (
          <section className="nueva__estado" role="alert">
            <p>{errorCarga}</p>
            <Boton
              variante="secundario"
              onClick={() => {
                setErrorCarga(null);
                setRecarga((valor) => valor + 1);
              }}
            >
              Reintentar
            </Boton>
          </section>
        ) : frames === null ? (
          <Cargando texto="Cargando los marcos…" />
        ) : frames.length === 0 ? (
          <section className="nueva__estado" role="alert">
            <p>No hay marcos disponibles. Revisa tu conexión e inténtalo de nuevo.</p>
            <Boton
              variante="secundario"
              onClick={() => {
                setErrorCarga(null);
                setRecarga((valor) => valor + 1);
              }}
            >
              Reintentar
            </Boton>
          </section>
        ) : (
          <form id="nueva-form" className="nueva__formulario" onSubmit={crear} noValidate>
            <section className="nueva__bloque" aria-labelledby="nueva-juego">
              <h2 id="nueva-juego" className="nueva__pregunta">
                ¿Qué quieren jugar?
              </h2>
              <SelectorJuego />
            </section>

            <fieldset className="nueva__bloque">
              <legend className="nueva__legend">Idioma de la historia</legend>
              <Opciones
                nombre="idioma"
                opciones={opcionesIdioma()}
                valor={idioma}
                onChange={(valor) => setIdioma(valor)}
                columnas={2}
              />
              <p className="nueva__ayuda">
                En este idioma narra el DJ. Los menús siguen el idioma de cada quien.
              </p>
            </fieldset>

            <fieldset className="nueva__marcos">
              <legend className="nueva__legend">¿Qué historia quieren jugar?</legend>
              <div className="nueva__rejilla">
                {frames.map((entrada) => {
                  const activo = entrada.id === marcoId;
                  return (
                    <label
                      key={entrada.id}
                      className={`nueva__marco${activo ? ' nueva__marco--activa' : ''}`}
                    >
                      <span className="nueva__marco-arte">
                        {entrada.cover ? (
                          <img
                            src={entrada.cover}
                            alt=""
                            loading="lazy"
                            onError={(evento) => {
                              evento.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : null}
                      </span>
                      <span className="nueva__marco-cuerpo">
                        <span className="nueva__marco-cabecera">
                          <input
                            className="nueva__marco-radio"
                            type="radio"
                            name="marco"
                            value={entrada.id}
                            checked={activo}
                            onChange={() => elegirMarco(entrada.id)}
                          />
                          <span className="nueva__marco-nombre">{entrada.name}</span>
                        </span>
                        {entrada.nameEn && entrada.nameEn !== entrada.name ? (
                          <span className="nueva__marco-en">{entrada.nameEn}</span>
                        ) : null}
                        <span className="nueva__marco-texto">{entrada.text}</span>
                        {entrada.official ? <span className="nueva__marco-oficial">Marco oficial</span> : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <Campo
              id="nueva-idea"
              etiqueta="Tu idea"
              area
              required={esLibre}
              valor={idea}
              onChange={(evento) => {
                setIdea(evento.target.value);
                if (errorIdea) setErrorIdea(undefined);
              }}
              ayuda={
                esLibre
                  ? 'Obligatoria con «Tu propia idea». Cuéntanos qué quieres jugar y el DJ prepara el mundo a partir de eso.'
                  : 'Opcional. Cuéntanos qué quieres jugar y el DJ lo tendrá en cuenta.'
              }
              error={errorIdea}
              maxLength={2000}
              contador
              placeholder="Una tripulación que busca un faro que aparece solo cuando la marea sube."
            />

            <Plegado titulo="Algo que no quieran ver en la historia">
              <Campo
                id="nueva-evitar"
                etiqueta="Qué prefieren evitar"
                area
                valor={evitar}
                onChange={(evento) => setEvitar(evento.target.value)}
                ayuda="Temas, escenas o detalles que prefieras evitar. El DJ lo tendrá en cuenta en toda la campaña."
                maxLength={2000}
                contador
                placeholder="Arañas gigantes, muerte de mascotas…"
              />
            </Plegado>

            {errorGeneral ? (
              <p className="nueva__error" role="alert">
                {errorGeneral}
              </p>
            ) : null}
          </form>
        )}
      </div>

      <div className="nueva__pie">
        <div className="nueva__pie-interior">
          <Boton
            variante="principal"
            type="submit"
            form="nueva-form"
            icono={<Dices size={20} strokeWidth={1.75} />}
            busy={creando ? 'Creando…' : false}
            disabled={frames === null || frames.length === 0}
          >
            Crear partida
          </Boton>
        </div>
      </div>
    </div>
  );
}
