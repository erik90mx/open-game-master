import { useEffect, useState } from 'react';
import type { CharacterView } from '../../shared/types.ts';
import { getCharacters } from '../api.ts';
import { avisar, Boton, Cargando, Encabezado } from '../kit/index.ts';
import { coincideRuta, go, useRoute, Enlace } from '../router.ts';
import { HojaPersonaje } from '../sheet/HojaPersonaje.tsx';
import { traducePersonaje } from '../store/traduce.ts';
import '../crear/crear.css';

export default function Personaje() {
  const ruta = useRoute();
  const id = coincideRuta('/personajes/:id', ruta)?.id ?? '';
  const [vista, setVista] = useState<CharacterView | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let activo = true;
    getCharacters()
      .then((lista) => {
        if (!activo) return;
        const encontrado = lista.find((entrada) => entrada.character.id === id) ?? null;
        setVista(encontrado);
        if (!encontrado) setError('No encontramos ese personaje. Vuelve a la lista para elegir otro.');
      })
      .catch((fallo: unknown) => {
        if (!activo) return;
        const mensaje = fallo instanceof Error && fallo.message ? fallo.message : 'No se pudo cargar el personaje.';
        setError(mensaje);
        avisar(mensaje, { tono: 'error' });
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [id]);

  if (cargando) return <Cargando texto="Cargando la hoja del personaje…" />;

  if (!vista) {
    return (
      <div className="crear__contenido">
        <Encabezado titulo="Personaje" volver="/personajes" />
        <section className="crear__panel">
          <p>{error || 'No encontramos ese personaje.'}</p>
          <Enlace to="/personajes" className="boton boton--principal">
            Volver a mis personajes
          </Enlace>
        </section>
      </div>
    );
  }

  const pendientes = vista.character.levelsPending ?? 0;

  return (
    <div className="crear__contenido">
      <Encabezado
        titulo={vista.character.name || 'Personaje'}
        volver="/personajes"
        subtitulo={
          pendientes > 0
            ? `Tiene ${pendientes} ${pendientes === 1 ? 'nivel pendiente' : 'niveles pendientes'} por subir.`
            : 'Hoja de personaje.'
        }
        acciones={
          pendientes > 0 && vista.character.level < 10 ? (
            <Boton variante="principal" onClick={() => go(`/personajes/${vista.character.id}/nivel`)}>
              Subir de nivel
            </Boton>
          ) : null
        }
      />
      <HojaPersonaje view={traducePersonaje(vista)} />
    </div>
  );
}
