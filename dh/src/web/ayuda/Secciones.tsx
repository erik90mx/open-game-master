import type { LucideIcon } from 'lucide-react';
import {
  Bed,
  Bell,
  BookOpen,
  Compass,
  Dices,
  Hourglass,
  MessageSquareText,
  RefreshCw,
  Share2,
  Sparkles,
  Swords,
  User,
  Users,
  Volume2,
} from 'lucide-react';
import { ModeRow, Section } from '@/components/HelpParts';
import { CapacidadesReales, useCapabilities } from '@/lib/use-capabilities';
import { useMe, useVoice } from '../store/me.ts';
import type { BloqueAyuda, IconoAyuda, SeccionAyuda } from './textos.ts';
import './ayuda.css';

const ICONO: Record<IconoAyuda, LucideIcon> = {
  'que-es': Sparkles,
  empezar: Compass,
  dados: Dices,
  turno: MessageSquareText,
  espera: Hourglass,
  corregir: RefreshCw,
  cuenta: Bell,
  mesa: BookOpen,
  personaje: User,
  combate: Swords,
  descanso: Bed,
  voz: Volume2,
  grupo: Users,
  compartido: Share2,
};

function Lista({ secciones }: { secciones: SeccionAyuda[] }) {
  const voz = useVoice();
  const admin = Boolean(useMe()?.isAdmin);
  const microfono = Boolean(useCapabilities()?.stt.configured);
  const sale = (bloque: BloqueAyuda): boolean => {
    if (typeof bloque === 'string' || !bloque.si) return true;
    if (bloque.si === 'voz') return voz;
    if (bloque.si === 'microfono') return microfono;
    return admin;
  };

  return (
    <div className="ayuda-secciones">
      {secciones.map((seccion) => (
        <Section key={seccion.id} id={seccion.id} title={seccion.titulo} icon={ICONO[seccion.icono]}>
          {seccion.bloques.filter(sale).map((bloque, indice) =>
            typeof bloque === 'string' ? (
              <p key={indice}>{bloque}</p>
            ) : (
              <div key={indice} className="ayuda-secciones__modo">
                <ModeRow label={bloque.modo}>{bloque.texto}</ModeRow>
              </div>
            ),
          )}
        </Section>
      ))}
    </div>
  );
}

/** Las secciones de Cómo jugar y Ayuda, con sus renglones condicionales. */
export function Secciones({ secciones }: { secciones: SeccionAyuda[] }) {
  return (
    <CapacidadesReales>
      <Lista secciones={secciones} />
    </CapacidadesReales>
  );
}
