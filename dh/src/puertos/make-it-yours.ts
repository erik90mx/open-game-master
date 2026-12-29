// Sin taller en esta mesa: no se ofrece copiar piezas.
import { createContext, createElement, useContext } from 'react';
import type { ReactNode } from 'react';

const CopyOffer = createContext(false);

export function OfferCopies({ when = true, children }: { when?: boolean; children?: ReactNode }) {
  return createElement(CopyOffer.Provider, { value: when }, children ?? null);
}

export const useCopyOffer = () => useContext(CopyOffer);

export function MakeItYours(_props: { entry: { kind: string; slug: string; name: string }; newTab?: boolean }) {
  return null;
}
