import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, KeyRound, RefreshCw } from 'lucide-react';
import { ApiError, join } from '../api.ts';
import { Enlace, coincideRuta, go, useRoute } from '../router.ts';
import { Boton, Campo, Cargando, Encabezado } from '../kit/index.ts';
import { codigoValido, limpiarCodigo } from '../textos.ts';
import './Unirme.css';

type EstadoUnirme = 'uniendo' | 'invalido' | 'error' | 'listo';

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo entrar a la partida. Revisa tu red e inténtalo de nuevo.';
}

function UnirmeCodigo({ codigoRuta }: { codigoRuta: string }) {
  const [codigo, setCodigo] = useState(codigoRuta);
  const [intento, setIntento] = useState(0);
  const [estado, setEstado] = useState<EstadoUnirme>(() =>
    codigoValido(codigoRuta) ? 'uniendo' : 'invalido',
  );
  const [error, setError] = useState<string | null>(() =>
    codigoValido(codigoRuta) ? null : 'El código debe tener 6 letras, sin números ni espacios.',
  );

  useEffect(() => {
    if (!codigoValido(codigoRuta)) return undefined;
    let vivo = true;
    join(codigoRuta)
      .then((vista) => {
        if (!vivo) return;
        setEstado('listo');
        go(`/partida/${vista.id}`, { replace: true });
      })
      .catch((fallo: unknown) => {
        if (!vivo) return;
        setEstado('error');
        setError(mensajeDeError(fallo));
      });
    return () => {
      vivo = false;
    };
  }, [codigoRuta, intento]);

  const enviar = (evento: FormEvent<HTMLFormElement>): void => {
    evento.preventDefault();
    const limpio = limpiarCodigo(codigo);
    setCodigo(limpio);
    if (!codigoValido(limpio)) {
      setEstado('invalido');
      setError('El código debe tener 6 letras, sin números ni espacios.');
      return;
    }
    if (limpio === codigoRuta) {
      setEstado('uniendo');
      setError(null);
      setIntento((valor) => valor + 1);
    } else {
      go(`/unirme/${limpio}`);
    }
  };

  const reintentar = (): void => {
    setEstado('uniendo');
    setError(null);
    setIntento((valor) => valor + 1);
  };

  if (estado === 'uniendo' || estado === 'listo') {
    return (
      <div className="unirme">
        <div className="unirme__contenido">
          <Encabezado titulo="Unirme a una partida" volver="/" />
          <Cargando texto={`Entrando a la partida ${codigoRuta}…`} />
          <Enlace to="/" className="boton boton--discreto unirme__volver">
            Volver al inicio
          </Enlace>
        </div>
      </div>
    );
  }

  return (
    <div className="unirme">
      <div className="unirme__contenido">
        <Encabezado titulo="Unirme a una partida" volver="/" />

        <section className="unirme__panel" role={estado === 'error' ? 'alert' : undefined}>
          <div className="unirme__panel-cabecera">
            {estado === 'error' ? (
              <AlertTriangle className="unirme__icono" size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <KeyRound className="unirme__icono" size={20} strokeWidth={1.75} aria-hidden="true" />
            )}
            <h2 className="unirme__titulo">
              {estado === 'error' ? 'No pudimos entrar a la partida' : 'Revisa el código para entrar'}
            </h2>
          </div>
          {estado === 'error' && error ? <p className="unirme__error">{error}</p> : null}
          <h3 className="unirme__subtitulo">Qué revisar</h3>
          <ul className="unirme__lista">
            <li>Que el código tenga 6 letras, sin números ni espacios.</li>
            <li>Que te lo haya compartido quien creó la partida.</li>
            <li>Que estés con la misma cuenta con la que entraste.</li>
          </ul>
          {estado === 'error' ? (
            <div className="unirme__reintentar">
              <Boton
                variante="secundario"
                icono={<RefreshCw size={20} strokeWidth={1.75} />}
                onClick={reintentar}
              >
                Intentar de nuevo
              </Boton>
            </div>
          ) : null}
        </section>

        <form className="unirme__formulario" onSubmit={enviar} noValidate>
          <Campo
            id="unirme-codigo"
            etiqueta="Código de la partida"
            valor={codigo}
            onChange={(evento) => {
              setCodigo(limpiarCodigo(evento.target.value));
              if (error) setError(null);
            }}
            ayuda="Son 6 letras, sin números. Las mayúsculas se ponen solas."
            error={estado === 'invalido' && error ? error : undefined}
            maxLength={6}
            placeholder="ABCDEF"
            autoComplete="off"
            required
          />
          <Boton variante="principal" type="submit" icono={<KeyRound size={20} strokeWidth={1.75} />}>
            Unirme
          </Boton>
        </form>

        <Enlace to="/" className="boton boton--discreto unirme__volver">
          Volver al inicio
        </Enlace>
      </div>
    </div>
  );
}

export default function Unirme() {
  const ruta = useRoute();
  const parametros = coincideRuta('/unirme/:code', ruta);
  const codigoRuta = limpiarCodigo(parametros?.code ?? '');
  return <UnirmeCodigo key={codigoRuta} codigoRuta={codigoRuta} />;
}
