import type { CSSProperties, ReactNode } from 'react';
import { attributeSpeech, type Speaker, type SpeechSegment } from '@/lib/dm/speech';
import type { MensajeMotor } from '@/app/campaigns/[campaignId]/MessageItem';

// En DH la mesa ya recibe el texto en español, sin traducciones por asiento.
export function useShownWords({ content }: MensajeMotor) {
  return { text: content, open: content, lines: [], isTable: true };
}

// Solo se enmarca la raya de diálogo, nunca un inciso como «el faro —ya
// en ruinas— se hunde». Las comillas temporales son para el lector del motor.
const RAYA = /(^[ \t]*|:[ \t]+)(—[^—«»\n]+?)(?=[ \t]+—|[ \t]*$)/gm;

export function dialogosDH(texto: string, reparto: Speaker[]): SpeechSegment[] {
  if (!reparto.length || !/[—«»“„"]/.test(texto)) return [{ kind: 'prose', text: texto }];
  const lectura = texto.replace(RAYA, '$1»$2«');
  // Se conserva el orden del lector. Buscar después por palabras confundiría
  // a dos personas que den exactamente la misma respuesta.
  const partes = attributeSpeech(lectura, reparto, { englishPronouns: false });
  return partes.map((parte) => {
    if (parte.kind === 'prose') {
      return { ...parte, text: parte.text.replace(/»(—[^«»\n]+)«/g, '$1') };
    }
    const raya = parte.text.startsWith('—');
    return {
      ...parte,
      written: raya ? parte.text : `«${parte.text}»`,
      text: raya ? parte.text.slice(1).trimStart() : parte.text,
    };
  });
}

export const TranslationNote = () => null;
export const dropSelection = () => window.getSelection()?.removeAllRanges();

// No traducir lo escrito por un jugador como si fuera una orden del tablero.
export const playedSentenceWords = (_t: unknown, _locale: string, text: string) => text;
export const personsNoteWords = () => null;

// Marco del motor sin el emblema de una clase de 5e.
export function PortraitMedallion({ className, style, children }: {
  className: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div className={`sheet-medallion ${className}`} style={style}>
      <div className="sheet-medallion-face">{children}</div>
    </div>
  );
}
