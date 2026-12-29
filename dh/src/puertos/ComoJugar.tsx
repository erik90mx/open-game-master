import { ScrollText } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { Secciones } from '../web/ayuda/Secciones.tsx';
import { COMO_JUGAR } from '../web/ayuda/textos.ts';

export function HowToPlayDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cómo jugar"
      icon={<ScrollText className="size-5 text-amber-500/80" />}
      width="w-[min(94vw,44rem)]"
    >
      <Secciones secciones={COMO_JUGAR} />
    </Dialog>
  );
}
