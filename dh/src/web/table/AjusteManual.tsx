import { Minus, Plus } from 'lucide-react';
import { BotonIcono } from '../kit/BotonIcono.tsx';
import { Casillas, contarCasillas } from '../kit/Casillas.tsx';
import { recursosDe } from '../recursos.ts';
import { useMesa } from '../store/mesa.tsx';
import './AjusteManual.css';

export function AjusteManual() {
  const { view, mine, sending, act } = useMesa();
  const objetivo = mine ?? view?.characters[0] ?? null;

  if (!objetivo) {
    return <p className="ajuste__vacio">No hay un personaje para ajustar.</p>;
  }

  const nombre = objetivo.character.name;

  return (
    <div className="ajuste" role="group" aria-label={`Ajuste manual de ${nombre}`}>
      <p className="ajuste__quien">Recursos de {nombre}.</p>
      {recursosDe(objetivo).map(({ res, etiqueta, ...casillas }) => {
        const { total, llenas } = contarCasillas(casillas);
        // El motor usa un ajuste positivo para liberar Estrés y uno negativo para marcarlo.
        const incremento = res === 'stress' ? -1 : 1;
        return (
          <div key={res} className="ajuste__fila">
            <div className="ajuste__datos">
              <span className="ajuste__etiqueta">{etiqueta}</span>
              <Casillas {...casillas} compacta />
              <span className="ajuste__valor">
                {llenas} de {total}
              </span>
            </div>
            <div className="ajuste__botones">
              <BotonIcono
                label={`Quitar 1 de ${etiqueta} a ${nombre}`}
                variante="secundario"
                icono={<Minus size={20} strokeWidth={1.75} aria-hidden="true" />}
                disabled={sending || llenas <= 0}
                onClick={() => void act.adjust(objetivo.character.id, res, -incremento)}
              />
              <BotonIcono
                label={`Sumar 1 de ${etiqueta} a ${nombre}`}
                variante="secundario"
                icono={<Plus size={20} strokeWidth={1.75} aria-hidden="true" />}
                disabled={sending || llenas >= total}
                onClick={() => void act.adjust(objetivo.character.id, res, incremento)}
              />
            </div>
          </div>
        );
      })}
      <p className="ajuste__nota">Cada cambio queda anotado en la crónica.</p>
    </div>
  );
}

export default AjusteManual;
