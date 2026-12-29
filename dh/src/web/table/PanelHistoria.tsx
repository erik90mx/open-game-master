import { lazy, Suspense, useState } from 'react';
import { BookMarked, BookOpen, Clock, History, ListChecks, Users } from 'lucide-react';
import { SubTabs, type SubTabDef } from '@/app/campaigns/[campaignId]/SessionTabs';
import { Red } from '../kit/Red.tsx';
import { useMesa } from '../store/mesa.tsx';
import { Cuentas } from './Cuentas.tsx';
import { Abriendo } from './Datos.tsx';
import { claveRefresco } from './pestanas.ts';

const HistoriaCapitulos = lazy(() =>
  import('./HistoriaCapitulos.tsx').then((modulo) => ({ default: modulo.HistoriaCapitulos })),
);
const HistoriaCodex = lazy(() =>
  import('./HistoriaCodex.tsx').then((modulo) => ({ default: modulo.HistoriaCodex })),
);
const HistoriaMisiones = lazy(() =>
  import('./HistoriaMisiones.tsx').then((modulo) => ({ default: modulo.HistoriaMisiones })),
);
const HistoriaCronologia = lazy(() =>
  import('./HistoriaCronologia.tsx').then((modulo) => ({ default: modulo.HistoriaCronologia })),
);
const HistoriaHechos = lazy(() =>
  import('./HistoriaHechos.tsx').then((modulo) => ({ default: modulo.HistoriaHechos })),
);

type SeccionHistoria = 'story' | 'codex' | 'quests' | 'timeline' | 'facts' | 'clocks';

const TABS: SubTabDef<SeccionHistoria>[] = [
  ['story', 'Capítulos', BookOpen],
  ['codex', 'Códice', Users],
  ['quests', 'Misiones', ListChecks],
  ['timeline', 'Cronología', History],
  ['facts', 'Hechos', BookMarked],
  ['clocks', 'Cuentas', Clock],
];

export function PanelHistoria() {
  const [seccion, setSeccion] = useState<SeccionHistoria>('story');
  const { id, view } = useMesa();
  const clave = claveRefresco(view ?? null);
  return (
    <div className="table-panel table-panel--historia">
      <div className="motor">
        <SubTabs tabs={TABS} value={seccion} onChange={setSeccion} />
      </div>
      {seccion === 'clocks' ? (
        <Cuentas />
      ) : (
        <Red tipo="zona" resetKeys={[seccion, id, clave]}>
          <Suspense fallback={<Abriendo />}>
            {seccion === 'story' ? (
              <HistoriaCapitulos />
            ) : seccion === 'codex' ? (
              <HistoriaCodex />
            ) : seccion === 'quests' ? (
              <HistoriaMisiones />
            ) : seccion === 'timeline' ? (
              <HistoriaCronologia />
            ) : (
              <HistoriaHechos />
            )}
          </Suspense>
        </Red>
      )}
    </div>
  );
}
