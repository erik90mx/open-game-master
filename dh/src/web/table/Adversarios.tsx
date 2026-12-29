import { useState } from 'react';
import { useMesa } from '../store/mesa.tsx';
import { Retrato } from '../kit/Retrato.tsx';
import { NOMBRE_DISTANCIA } from '../labels.ts';
import { claseSalud, palabraSalud } from './reglas.ts';
import { HojaAdversario } from './HojaAdversario.tsx';
import './Adversarios.css';

export function Adversarios() {
  const { view } = useMesa();
  const [seleccionado, setSeleccionado] = useState<string | null>(null);

  if (!view) return null;
  const adversarios = view.scene.adversaries;
  if (adversarios.length === 0) return null;

  const detalle = seleccionado
    ? adversarios.find((adversario) => adversario.id === seleccionado) ?? null
    : null;

  return (
    <section className="adversarios" aria-label="Adversarios de la escena">
      <ul className="adversarios__lista">
        {adversarios.map((adv) => {
          const estado = claseSalud(adv.health);
          const actua = view.turn.activated.includes(adv.id);
          const clases = [
            'adversarios__ficha',
            adv.defeated ? 'adversarios__ficha--caido' : '',
            actua ? 'adversarios__ficha--actua' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li key={adv.id} className="adversarios__item">
              <button
                type="button"
                className={clases}
                onClick={() => setSeleccionado(adv.id)}
                title={adv.name}
              >
                <Retrato src={adv.portrait} nombre={adv.name} tam={32} />
                <span className="adversarios__texto">
                  <span className="adversarios__nombre">{adv.name}</span>
                  <span className="adversarios__detalle">
                    <span className={`adversarios__estado adversarios__estado--${estado}`}>
                      {palabraSalud(adv.health)}
                    </span>
                    <span className="adversarios__distancia">
                      {NOMBRE_DISTANCIA[adv.range] ?? 'distancia desconocida'}
                    </span>
                    {adv.conditions.map((condicion) => (
                      <span key={condicion.id} className="adversarios__condicion">
                        {condicion.name}
                      </span>
                    ))}
                  </span>
                </span>
                {actua ? <span className="adversarios__actua">Actúa</span> : null}
              </button>
            </li>
          );
        })}
      </ul>

      <HojaAdversario
        adversario={detalle}
        view={view}
        onCerrar={() => setSeleccionado(null)}
      />
    </section>
  );
}

export default Adversarios;
