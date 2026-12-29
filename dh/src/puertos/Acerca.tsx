import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { ACERCA } from '../web/ayuda/textos.ts';
import '../web/ayuda/ayuda.css';

export const SIN_VERSION = 'No se pudo consultar';
type Version = string | null;

async function campoDe(url: string, campo: (datos: unknown) => unknown): Promise<Version> {
  try {
    const respuesta = await fetch(url, { cache: 'no-store' });
    if (!respuesta.ok) return null;
    const valor = campo(await respuesta.json());
    return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
  } catch {
    return null;
  }
}

/** Las versiones de los dos servidores; cada una cae a null si no llega. */
export async function pedirVersiones(): Promise<{ motor: Version; mesa: Version }> {
  const [motor, mesa] = await Promise.all([
    campoDe('/api/about', (datos) => (datos as { build?: { label?: unknown } } | null)?.build?.label),
    campoDe('/dh/api/health', (datos) => (datos as { version?: unknown } | null)?.version),
  ]);
  return { motor, mesa };
}

export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin?: boolean;
}) {
  const [versiones, setVersiones] = useState<{ motor: Version; mesa: Version } | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let vivo = true;
    void pedirVersiones().then((respuesta) => {
      if (vivo) setVersiones(respuesta);
    });
    return () => {
      vivo = false;
    };
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Acerca de"
      icon={<Info className="size-5 text-amber-500/80" />}
      width="w-[min(94vw,34rem)]"
    >
      <div className="acerca">
        <dl className="acerca__versiones">
          <div>
            <dt>Open Game Master</dt>
            <dd>{versiones ? (versiones.motor ?? SIN_VERSION) : 'Consultando…'}</dd>
          </div>
          <div>
            <dt>Mesa DH</dt>
            <dd>{versiones ? (versiones.mesa ?? SIN_VERSION) : 'Consultando…'}</dd>
          </div>
        </dl>
        {ACERCA.parrafos.map((parrafo) => (
          <p key={parrafo}>{parrafo}</p>
        ))}
        <p className="acerca__enlace">
          <a href={ACERCA.motor} target="_blank" rel="noopener noreferrer">
            {ACERCA.motor}
          </a>
        </p>
      </div>
    </Dialog>
  );
}
