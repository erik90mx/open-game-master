// Las páginas de la cuenta y del servidor son las mismas en los dos juegos. La cinta del
// motor dice, en cada sección, si lo que se cambia ahí vale para los dos o solo para 5e.
import type { ComponentProps } from 'react';
import { ChevronLeft } from 'lucide-react';
import { PageShell as OriginalShell, PageSection as Original } from '../../../src/components/PageShell.tsx';
import { Enlace } from '../web/router.ts';

export * from '../../../src/components/PageShell.tsx';

const LOS_DOS = [
  'admin-server', 'admin-accounts', 'admin-text', 'admin-utility', 'admin-speech', 'admin-discord',
  'settings-profile', 'settings-signin', 'ajustes-dictado', 'ajustes-bloqueados',
  'admin-language', 'ajustes-idioma',
];
const SOLO_DND = [
  'admin-harness', 'admin-images', 'admin-ambience', 'admin-voice', 'admin-player-agents',
  'admin-backup', 'admin-storage', 'settings-dice', 'ajustes-agentes',
];

export const alcance = (id = ''): string | undefined =>
  LOS_DOS.includes(id) ? '5e y DH' : SOLO_DND.includes(id) ? 'Solo 5e' : undefined;

export function PageShell(props: ComponentProps<typeof OriginalShell>) {
  return (
    <div className="cuenta-pagina">
      <nav aria-label="Volver">
        <Enlace to="/" className="cuenta-volver" aria-label="Volver" title="Volver al inicio">
          <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
        </Enlace>
      </nav>
      <OriginalShell {...props} />
    </div>
  );
}

export function PageSection(props: ComponentProps<typeof Original>) {
  const propio = props.ribbon ?? alcance(props.id);
  const cinta = props.ribbon || !propio ? (
    propio
  ) : (
    <span className={`cuenta-cinta ${propio === '5e y DH' ? 'cuenta-cinta--doble' : 'cuenta-cinta--solo'}`}>
      {propio}
    </span>
  );
  return <Original {...props} ribbon={cinta} />;
}
