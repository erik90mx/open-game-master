import { useCallback, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { RulebookDialog } from '@/components/rulebook/RulebookDialog';
import { RulebookReader } from '@/components/rulebook/RulebookReader';
import { readStored } from '@/lib/safe-storage';
import { Enlace, urlDe } from '../router.ts';
import '../kit/Boton.css';
import './libro.css';

type EntradaLibro = { pagina?: string; en?: string };

// La dirección se lee una sola vez al entrar: luego el libro escribe la suya
// sin volver a montar el lector ni perder la hoja abierta.
function leerEntrada(): EntradaLibro {
  if (typeof window === 'undefined' || !window.location) return {};
  const consulta = new URLSearchParams(window.location.search || '');
  const pagina = consulta.get('pagina')?.trim();
  const en = consulta.get('en')?.trim();
  return {
    ...(pagina ? { pagina } : {}),
    ...(en ? { en } : {}),
  };
}

export function LibroPagina() {
  const [entrada] = useState<EntradaLibro>(leerEntrada);
  const recordar = useCallback((id: string, ancla?: string) => {
    if (typeof window === 'undefined' || !window.history) return;
    const consulta = new URLSearchParams({ pagina: id });
    if (ancla) consulta.set('en', ancla);
    window.history.replaceState(null, '', `${urlDe('/reglas')}?${consulta.toString()}`);
  }, []);

  return (
    <>
      <h1 className="sr-only" tabIndex={-1}>
        Libro de reglas
      </h1>
      <div className="libro">
        <div className="libro__barra">
          <Enlace to="/" className="boton-icono" aria-label="Volver">
            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
          </Enlace>
        </div>
        <div className="libro__cuerpo">
          <RulebookReader
            startAt={entrada.pagina}
            startAnchor={entrada.en}
            cover={!entrada.pagina}
            onPageChange={recordar}
          />
        </div>
      </div>
    </>
  );
}

export function LibroVentana({ abierto, alCerrar }: { abierto: boolean; alCerrar: () => void }) {
  // Al reabrirlo sigue en la hoja que se consultaba; sin esto, en celular el lector vuelve al índice.
  const [hoja, setHoja] = useState<string>();
  return (
    <RulebookDialog
      open={abierto}
      onOpenChange={(open) => {
        if (open) return;
        setHoja(readStored('mesa-dh.libro.ultima') ?? undefined);
        alCerrar();
      }}
      startAt={hoja}
    />
  );
}
