import {
  micBlockReason as motivoOriginal,
  micBlockMessage as mensajeOriginal,
  type MicBlockReason,
} from '../../../src/lib/secure-context.ts';
import { translate } from '@/lib/i18n/translate';
import { IDIOMA } from '../idiomas/cliente.ts';
import './idioma.ts';

export type { MicBlockReason };

export function micBlockReason(): MicBlockReason {
  return motivoOriginal();
}

/** El aviso del motor, en el idioma de quien lee. */
export function micBlockMessage(reason: MicBlockReason): string {
  const mensaje = mensajeOriginal(reason);
  return mensaje ? translate(IDIOMA, mensaje) : '';
}
