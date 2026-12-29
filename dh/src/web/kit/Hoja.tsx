import type { ReactNode } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import './Hoja.css';

export interface HojaProps {
  abierto: boolean;
  onCerrar: () => void;
  titulo?: ReactNode;
  children?: ReactNode;
  pie?: ReactNode;
  className?: string;
}

export function Hoja({ abierto, onCerrar, titulo, children, pie, className }: HojaProps) {
  return (
    <Sheet
      open={abierto}
      onOpenChange={(open) => {
        if (!open) onCerrar();
      }}
      title={titulo ?? 'Ventana'}
      hideTitle={!titulo}
      className={className}
    >
      {children}
      {pie ? <div className="hoja__pie">{pie}</div> : null}
    </Sheet>
  );
}
