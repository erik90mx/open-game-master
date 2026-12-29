// Puerto de PagePrep: en este libro la preparación de una página es su arte.
import type { PaginaLibroRespuesta } from '../shared/libro.ts';

export function PagePrep({ data }: { data: PaginaLibroRespuesta; canStart?: boolean }) {
  const arte = data.page.arte;
  if (!arte) return null;
  return <img className="libro__arte" loading="lazy" alt="" src={arte} />;
}
