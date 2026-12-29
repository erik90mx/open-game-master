// Compartir en la mesa: el mapa ya pintado sale como PNG por la entrega del motor;
// el resto sigue yendo como texto por navigator.share o al portapapeles.
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { copyText } from '@/lib/clipboard';
import { fileSharer, saveFile } from '@/lib/share/deliver';
import { avisar } from '../web/kit/Avisos.tsx';

type Spec = Record<string, unknown>;

interface CompartirFuente {
  kind?: string;
  label?: string;
  spec?: Spec;
  sources?: Record<string, unknown>;
  campaignId?: string;
}

function cadena(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : '';
}

export function nombreDeArchivo(label?: string | null): string {
  const base = (typeof label === 'string' ? label : '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return `${base || 'mapa'}.png`;
}

function canvasDe(sources: Record<string, unknown> = {}): HTMLCanvasElement | null {
  const lienzo = Object.values(sources).find((valor) => valor instanceof HTMLCanvasElement);
  return (lienzo as HTMLCanvasElement | undefined) ?? null;
}

function pngDe(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')).catch(() => null);
}

export function textoDeCompartir(source: CompartirFuente): { title: string; text: string } {
  const spec = source.spec ?? {};
  const title =
    cadena(spec.title) ||
    cadena(spec.heading) ||
    cadena(spec.name) ||
    cadena(spec.speaker) ||
    cadena(source.label) ||
    cadena(spec.eyebrow);
  const summary =
    cadena(spec.summary) ||
    cadena(spec.body) ||
    cadena(spec.subheading) ||
    cadena(spec.text) ||
    cadena(spec.campaignName) ||
    cadena(spec.footnote);
  const text = [title, summary].filter(Boolean).join('\n\n');
  return { title, text };
}

export function useShare(): { share: (source: CompartirFuente) => void; dialog: ReactNode } {
  const share = useCallback((source: CompartirFuente) => {
    void (async () => {
      const canvas = canvasDe(source.sources);
      if (canvas) {
        const blob = await pngDe(canvas);
        if (!blob) {
          avisar('No se pudo crear la imagen.', { tono: 'error' });
          return;
        }
        const label = cadena(source.label);
        const file = { blob, name: nombreDeArchivo(source.label) };
        const sharer = fileSharer();
        if (sharer) {
          await sharer(file, label, label).catch(() => false);
          return;
        }
        saveFile(file);
        avisar('Mapa guardado como imagen.', { tono: 'exito' });
        return;
      }
      const { title, text } = textoDeCompartir(source);
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text });
          return;
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
        }
      }
      const copiado = await copyText(text || title);
      avisar(copiado ? 'Texto copiado.' : 'No se pudo copiar el texto.', {
        tono: copiado ? 'exito' : 'error',
      });
    })();
  }, []);
  return useMemo(() => ({ share, dialog: null as ReactNode }), [share]);
}
