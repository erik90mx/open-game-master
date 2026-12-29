import { lazy, Suspense, useState } from 'react';
import { Heart, Users } from 'lucide-react';
import { SubTabs, type SubTabDef } from '@/app/campaigns/[campaignId]/SessionTabs';
import { Red } from '../kit/Red.tsx';
import { Abriendo, PanelMarco } from './Datos.tsx';
import { Conexiones } from './Conexiones.tsx';
import { Grupo } from './Grupo.tsx';

const PanelVinculos = lazy(() => import('./PanelVinculos.tsx').then((modulo) => ({ default: modulo.PanelVinculos })));

type SeccionGrupo = 'party' | 'bonds';

const TABS: SubTabDef<SeccionGrupo>[] = [
  ['party', 'Grupo', Users],
  ['bonds', 'Vínculos', Heart],
];

export function PanelGrupo() {
  const [seccion, setSeccion] = useState<SeccionGrupo>('party');
  return (
    <div className="table-panel table-panel--grupo">
      <div className="motor">
        <SubTabs tabs={TABS} value={seccion} onChange={setSeccion} />
      </div>
      {seccion === 'party' ? (
        <div className="mesa__grupo">
          <Grupo />
          <Conexiones />
        </div>
      ) : (
        <Red tipo="zona" resetKeys={[seccion]}>
          <Suspense fallback={<Abriendo />}>
            <PanelMarco className="table-panel--vinculos" titulo="Vínculos">
              <PanelVinculos />
            </PanelMarco>
          </Suspense>
        </Red>
      )}
    </div>
  );
}
