import { Square, Volume2 } from 'lucide-react';
import { urlVoz } from '../api.ts';
import { useMesa } from '../store/mesa.tsx';

export interface BotonVozProps {
  id: string;
}

export function BotonVoz({ id }: BotonVozProps) {
  const { id: mesaId, voz } = useMesa();
  const sonando = voz.playingMessageId === id;
  const etiqueta = sonando ? 'Detener la lectura' : 'Leer en voz alta';
  const fallo = voz.playbackFailure === id;

  const alTocar = (): void => {
    if (sonando) {
      voz.stop();
      return;
    }
    voz.play(id, urlVoz(mesaId, id));
  };

  return (
    <>
      <button
        type="button"
        className="cronica__voz"
        aria-label={etiqueta}
        title={etiqueta}
        onClick={alTocar}
      >
        {sonando ? (
          <Square size={20} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Volume2 size={20} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
      {fallo ? (
        <span className="cronica__voz-error" role="status">
          La voz no está disponible ahora.
        </span>
      ) : null}
    </>
  );
}

export default BotonVoz;
