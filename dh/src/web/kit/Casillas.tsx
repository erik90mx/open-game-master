import './Casillas.css';

export type TipoCasillas = 'pv' | 'estres' | 'esperanza' | 'armadura';

export interface CasillasProps {
  tipo: TipoCasillas;
  total: number;
  marcadas: number;
  compacta?: boolean;
  className?: string;
}

/** Frases enteras, para que cada idioma las arme a su modo. */
const CUENTA: Record<TipoCasillas, (llenas: number, total: number) => string> = {
  pv: (llenas, total) => `${llenas} de ${total} puntos de vida disponibles`,
  estres: (llenas, total) => `${llenas} de ${total} puntos de estrés acumulados`,
  esperanza: (llenas, total) => `${llenas} de ${total} puntos de esperanza disponibles`,
  armadura: (llenas, total) => `${llenas} de ${total} casillas de armadura disponibles`,
};

const ORIGEN_BRILLO: Record<TipoCasillas, number> = {
  pv: 7, // El reflejo queda debajo de la hendidura del corazón.
  estres: 2,
  esperanza: 2,
  armadura: 1,
};

function FormaCasilla({
  tipo,
  clase,
  transform,
}: {
  tipo: TipoCasillas;
  clase?: string;
  transform?: string;
}) {
  if (tipo === 'pv') {
    return (
      <path
        className={clase}
        d="M8 17 C6.5 15.5 1 11.5 1 7 C1 2.8 5.6 1.6 8 6 C10.4 1.6 15 2.8 15 7 C15 11.5 9.5 15.5 8 17 Z"
        transform={transform}
      />
    );
  }
  if (tipo === 'estres') {
    return <path className={clase} d="M8 2 L15 18 L1 18 Z" transform={transform} />;
  }
  if (tipo === 'esperanza') {
    return <path className={clase} d="M8 2 L14 10 L8 18 L2 10 Z" transform={transform} />;
  }
  return (
    <path
      className={clase}
      d="M8 1 L14 3 V9 C14 13 11 16 8 18 C5 16 2 13 2 9 V3 Z"
      transform={transform}
    />
  );
}

function FiguraCasilla({ tipo, llena }: { tipo: TipoCasillas; llena: boolean }) {
  const origen = ORIGEN_BRILLO[tipo];
  const transformBrillo = `translate(8 ${origen}) scale(0.72 0.45) translate(-8 -${origen})`;
  return (
    <svg viewBox="0 0 16 20" aria-hidden="true" focusable="false">
      {llena ? <FormaCasilla tipo={tipo} clase="casillas__canto" transform="translate(0 1)" /> : null}
      <FormaCasilla
        tipo={tipo}
        clase={`casillas__figura${llena ? ' casillas__figura--llena' : ''}`}
      />
      {llena ? (
        <FormaCasilla tipo={tipo} clase="casillas__brillo" transform={transformBrillo} />
      ) : null}
    </svg>
  );
}

export function contarCasillas({ tipo, total, marcadas }: CasillasProps) {
  const totalSeguro = Math.max(0, Math.trunc(total));
  const marcadasSeguras = Math.min(totalSeguro, Math.max(0, Math.trunc(marcadas)));
  // PV y armadura registran pérdidas. Estrés y Esperanza ya cuentan lo que tiene el personaje.
  const llenas = tipo === 'pv' || tipo === 'armadura' ? totalSeguro - marcadasSeguras : marcadasSeguras;
  const estado = tipo === 'estres' ? 'acumulados' : 'disponibles';
  return { total: totalSeguro, llenas, estado };
}

export function Casillas(props: CasillasProps) {
  const { tipo, compacta = false, className = '' } = props;
  const { total, llenas } = contarCasillas(props);
  const texto = CUENTA[tipo](llenas, total);
  const clases = `casillas casillas--${tipo}${compacta ? ' casillas--compacta' : ''}${className ? ` ${className}` : ''}`;

  if (compacta && total > 8) {
    return (
      <span className={`${clases} casillas--numero`} role="img" aria-label={texto}>
        <span className="casillas__marca casillas__marca--numero" aria-hidden="true">
          <FiguraCasilla tipo={tipo} llena={llenas > 0} />
        </span>
        <span className="casillas__numero" aria-hidden="true">
          {llenas}/{total}
        </span>
      </span>
    );
  }

  return (
    <span className={clases} role="img" aria-label={texto}>
      {Array.from({ length: total }, (_, indice) => (
        <span key={indice} className="casillas__marca" aria-hidden="true">
          <FiguraCasilla tipo={tipo} llena={indice < llenas} />
        </span>
      ))}
    </span>
  );
}
