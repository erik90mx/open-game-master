import type { Countdown } from '../../shared/types.ts';
import { useMesa } from '../store/mesa.tsx';
import './Cuentas.css';

function tipoCuenta(kind: string): string {
  switch (kind) {
    case 'each':
      return 'Baja con cada tirada de acción';
    case 'progress':
      return 'Baja según el progreso';
    case 'consequence':
      return 'Baja con las consecuencias';
    case 'longRest':
      return 'Baja con cada descanso largo';
    default:
      return 'La mueve el DJ';
  }
}

export interface CuentasProps {
  cuentas?: readonly Countdown[];
}

export function Cuentas({ cuentas: dadas }: CuentasProps = {}) {
  const { view } = useMesa();
  const cuentas = (dadas ?? view?.countdowns ?? []).filter((cuenta) => !cuenta.secret);
  if (cuentas.length === 0) {
    return (
      <section className="cuentas" aria-label="Cuentas">
        <p className="cuentas__vacio">Todavía no hay cuentas.</p>
      </section>
    );
  }
  return (
    <section className="cuentas" aria-label="Cuentas">
      <div className="cuentas__lista">
        {cuentas.map((cuenta) => {
          const pasos = Math.max(0, Math.trunc(cuenta.start));
          const llenos = Math.max(0, Math.min(pasos, Math.trunc(cuenta.now)));
          return (
            <article key={cuenta.id} className="cuentas__cuenta">
              <div className="cuentas__cabeza">
                <h2 className="cuentas__nombre">{cuenta.name}</h2>
                <span className="cuentas__numero">
                  {llenos} de {pasos}
                </span>
              </div>
              <div
                className="cuentas__pasos"
                role="img"
                aria-label={`${cuenta.name}: ${llenos} de ${pasos} pasos`}
              >
                {Array.from({ length: pasos }, (_, indice) => (
                  <span
                    key={indice}
                    className={`cuentas__paso${indice < llenos ? ' cuentas__paso--lleno' : ''}`}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <p className="cuentas__tipo">{tipoCuenta(cuenta.kind)}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

