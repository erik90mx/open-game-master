import { CircleHelp } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { Secciones } from '../web/ayuda/Secciones.tsx';
import { AYUDA } from '../web/ayuda/textos.ts';

export function HelpDialog({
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
      title="Ayuda"
      icon={<CircleHelp className="size-5 text-amber-500/80" />}
      width="w-[min(94vw,44rem)]"
    >
      <Secciones secciones={AYUDA} />
    </Dialog>
  );
}
