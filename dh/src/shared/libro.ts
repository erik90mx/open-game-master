// Formas del libro de reglas que añaden el arte de las fichas a las del motor.
import type {
  ContentsEntry,
  RulebookContents,
  RulebookPage,
  RulebookPageResponse,
} from '@/lib/rulebook/types';

export type PaginaLibro = RulebookPage & { arte?: string };

export type EntradaLibro = ContentsEntry & { arte?: string };

export type ContenidoLibro = Omit<RulebookContents, 'chapters'> & {
  chapters: Array<Omit<RulebookContents['chapters'][number], 'entries'> & { entries: EntradaLibro[] }>;
};

export type PaginaLibroRespuesta = Omit<RulebookPageResponse, 'page'> & {
  page: Omit<PaginaLibro, 'chapter'> & { folio: number };
};
