import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { AvatarCropDialog } from '@/app/settings/AvatarCropDialog';
import { appConfirm } from '@/components/ui/ConfirmDialog';
import { Boton, Hoja, Retrato, avisar } from '../kit/index.ts';
import { deletePortrait, getPortraits, uploadPortrait } from '../api.ts';
import type { RetratoPropio } from '../api.ts';
import './EditorRetrato.css';

const TAM_VISTA = 160;
const TAM_FICHA = 56;

export interface RetratoEditableProps {
  nombre: string;
  visible: string | null;
  galeria: string[];
  tam?: number;
  onElegir: (url: string | null) => Promise<boolean> | boolean | void;
}

function mensajeDe(fallo: unknown, porDefecto: string): string {
  return fallo instanceof Error && fallo.message ? fallo.message : porDefecto;
}

export function RetratoEditable({
  nombre,
  visible,
  galeria,
  tam = 72,
  onElegir,
}: RetratoEditableProps) {
  const [abierto, setAbierto] = useState(false);
  const [propios, setPropios] = useState<RetratoPropio[]>([]);
  const [seleccion, setSeleccion] = useState<string | null>(visible);
  const [error, setError] = useState<string | null>(null);
  const [aplicando, setAplicando] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const onElegirRef = useRef(onElegir);
  const aperturaRef = useRef(0);
  const encuadreRef = useRef(0);

  useEffect(() => {
    onElegirRef.current = onElegir;
  });

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  useEffect(() => () => {
    aperturaRef.current += 1;
  }, []);

  useEffect(() => {
    if (!archivo) return undefined;
    return () => { encuadreRef.current += 1; };
  }, [archivo]);

  useEffect(() => {
    if (!abierto) return undefined;
    let activo = true;
    const apertura = aperturaRef.current;
    getPortraits()
      .then((respuesta) => {
        if (activo && apertura === aperturaRef.current) {
          setPropios(Array.isArray(respuesta.portraits) ? respuesta.portraits : []);
        }
      })
      .catch((fallo: unknown) => {
        if (activo && apertura === aperturaRef.current) {
          setError(mensajeDe(fallo, 'No pude cargar tus imágenes.'));
        }
      });
    return () => { activo = false; };
  }, [abierto]);

  const abrir = (): void => {
    aperturaRef.current += 1;
    encuadreRef.current += 1;
    setSeleccion(visible); setPropios([]); setError(null); setAplicando(false); setArchivo(null); setAbierto(true);
  };

  const cerrar = (): void => {
    aperturaRef.current += 1;
    encuadreRef.current += 1;
    setAbierto(false); setSeleccion(visible); setError(null); setAplicando(false); setArchivo(null);
  };

  const aplicarSeleccion = async (url: string | null): Promise<void> => {
    if (aplicando) return;
    const apertura = aperturaRef.current;
    setAplicando(true);
    setError(null);
    try {
      const resultado = await onElegirRef.current(url);
      if (apertura !== aperturaRef.current) return;
      if (resultado === false) throw new Error('No se pudo guardar el retrato.');
      setSeleccion(url);
    } catch (fallo: unknown) {
      if (apertura === aperturaRef.current) setError(mensajeDe(fallo, 'No se pudo guardar el retrato.'));
    } finally {
      if (apertura === aperturaRef.current) setAplicando(false);
    }
  };

  const borrarPropia = async (id: string): Promise<void> => {
    if (aplicando) return;
    const apertura = aperturaRef.current;
    const confirmado = await appConfirm('Deja de verse en los personajes que la usan.', {
      title: '¿Borrar esta imagen?',
      actionLabel: 'Borrar',
    });
    if (!confirmado || apertura !== aperturaRef.current) return;
    setAplicando(true);
    setError(null);
    try {
      await deletePortrait(id);
      const resultado = await onElegirRef.current(null);
      if (apertura === aperturaRef.current) {
        setPropios((actual) => actual.filter((retrato) => retrato.id !== id));
        setSeleccion(null);
        if (resultado === false) throw new Error('No se pudo guardar el retrato.');
      }
    } catch (fallo: unknown) {
      if (apertura === aperturaRef.current) setError(mensajeDe(fallo, 'No pude borrar esa imagen.'));
    } finally {
      if (apertura === aperturaRef.current) setAplicando(false);
    }
  };

  const elegirArchivo = (evento: ChangeEvent<HTMLInputElement>): void => {
    const elegido = evento.currentTarget.files?.[0];
    evento.currentTarget.value = '';
    if (!elegido) return;
    setError(null); encuadreRef.current += 1; setArchivo(elegido);
  };

  const guardar = async ({ blob }: { blob: Blob; type: string; name: string }): Promise<void> => {
    const apertura = aperturaRef.current;
    const encuadre = encuadreRef.current;
    const subido = await uploadPortrait(blob);
    if (apertura !== aperturaRef.current) return;
    if (encuadre !== encuadreRef.current) {
      setPropios((actual) => [subido, ...actual.filter((retrato) => retrato.id !== subido.id)]);
      return;
    }
    const resultado = await onElegirRef.current(subido.url);
    if (apertura !== aperturaRef.current) return;
    if (resultado === false) throw new Error('No se pudo guardar el retrato.');
    cerrar();
    avisar('Retrato guardado.', { tono: 'exito' });
  };

  const retratoVisible = seleccion ?? visible;
  const propiaSeleccionada = retratoVisible ? propios.find((retrato) => retrato.url === retratoVisible) : undefined;

  return (
    <>
      <button type="button" className="retrato-editable" aria-label={`Cambiar retrato de ${nombre}`} onClick={abrir}>
        <Retrato src={visible} nombre={nombre} tam={tam} alt={`Retrato de ${nombre}`} />
        <span className="retrato-editable__cambiar">Cambiar</span>
      </button>

      <Hoja abierto={abierto} onCerrar={cerrar} titulo="Retrato">
        {abierto ? (
          <div className="editor-retrato">
            {error ? <p ref={errorRef} className="editor-retrato__error" role="alert">{error}</p> : null}

            <div className="editor-retrato__elegir">
              <div className="editor-retrato__vista">
                <Retrato src={retratoVisible} nombre={nombre} tam={TAM_VISTA} alt={`Retrato de ${nombre}`} />
              </div>

              <input
                ref={archivoRef}
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                tabIndex={-1}
                aria-label="Elegir imagen"
                onChange={elegirArchivo}
              />

              <Boton variante="principal" onClick={() => archivoRef.current?.click()} disabled={aplicando}>
                Subir imagen
              </Boton>

              {propios.length > 0 ? (
                <section className="editor-retrato__grupo" aria-label="Tus imágenes">
                  <h3>Tus imágenes</h3>
                  <div className="editor-retrato__fichas">
                    {propios.map((retrato, indice) => {
                      const activa = retratoVisible === retrato.url;
                      return (
                        <button key={retrato.id} type="button" className={`editor-retrato__ficha${activa ? ' editor-retrato__ficha--activa' : ''}`} aria-label={`Tu imagen ${indice + 1}`} aria-pressed={activa} disabled={aplicando} onClick={() => void aplicarSeleccion(retrato.url)}>
                          <Retrato src={retrato.url} nombre={nombre} tam={TAM_FICHA} alt="" />
                        </button>
                      );
                    })}
                  </div>
                  {propiaSeleccionada ? (
                    <Boton variante="peligro" onClick={() => void borrarPropia(propiaSeleccionada.id)} disabled={aplicando}>Borrar esta imagen</Boton>
                  ) : null}
                </section>
              ) : null}

              {galeria.length > 0 ? (
                <section className="editor-retrato__grupo" aria-label="Del juego">
                  <h3>Del juego</h3>
                  <div className="editor-retrato__fichas">
                    {galeria.map((url, indice) => {
                      const activa = retratoVisible === url;
                      return (
                        <button key={url} type="button" className={`editor-retrato__ficha${activa ? ' editor-retrato__ficha--activa' : ''}`} aria-label={`Retrato del juego ${indice + 1}`} aria-pressed={activa} disabled={aplicando} onClick={() => void aplicarSeleccion(url)}>
                          <Retrato src={url} nombre={nombre} tam={TAM_FICHA} alt="" />
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        ) : null}
      </Hoja>

      {archivo ? (
        <AvatarCropDialog title="Encuadra el retrato" file={archivo} maxMegabytes={40} save={guardar} onClose={() => setArchivo(null)} />
      ) : null}
    </>
  );
}

export default RetratoEditable;
