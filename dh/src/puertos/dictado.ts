import { useDictation as dictadoOriginal } from '../../../src/lib/use-dictation.ts';
import { useT } from './idioma.ts';

const FIN = ' The part before that is in the field.';

function enEspanol(hint: string, t: (clave: string) => string): string {
  if (!hint) return hint;
  const parte = hint.endsWith(FIN);
  const base = parte ? hint.slice(0, -FIN.length) : hint;
  const dicho = t(base);
  if (dicho === base) return hint;
  return parte ? `${dicho} ${t(FIN.trim())}` : dicho;
}

/** El dictado del motor, con sus avisos en el idioma de la mesa. */
export function useDictation(opciones: Parameters<typeof dictadoOriginal>[0]): ReturnType<typeof dictadoOriginal> {
  const t = useT();
  const resultado = dictadoOriginal(opciones);
  const hint = enEspanol(resultado.hint, t);
  return hint === resultado.hint ? resultado : { ...resultado, hint };
}
