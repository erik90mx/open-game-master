import './BosquePintado.css';

export interface BosquePintadoProps {
  variante: 'alto' | 'franja';
}

export function BosquePintado({ variante }: BosquePintadoProps) {
  return (
    <div className={`bosque bosque--${variante}`} aria-hidden="true">
      <i className="bosque__pintura" />
      {variante === 'alto' ? (
        <>
          <i className="bosque__luz" />
          <i className="bosque__luz" />
          <i className="bosque__luz" />
          <i className="bosque__luz" />
          <i className="bosque__luz" />
          <i className="bosque__luz" />
        </>
      ) : null}
    </div>
  );
}
