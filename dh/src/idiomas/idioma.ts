// Idiomas de Mesa DH: los mismos de Open Game Master, elegidos en el mismo sitio.
// El español es la fuente: cada frase es su propia clave (docs/IDIOMAS.md).
import type { Locale } from '@/lib/i18n/translate';

export { isLocale as esIdioma } from '@/lib/i18n/translate';
export { localeTag as etiquetaDe } from '@/lib/messages-logic';

export type Idioma = Locale;
export const IDIOMAS: readonly Idioma[] = ['es', 'en', 'fr', 'de', 'zh', 'tr', 'ru'];

/** Como lo leen las instrucciones del DJ, que están en español. */
export const NOMBRE_IDIOMA: Record<Idioma, string> = {
  es: 'español',
  en: 'inglés',
  fr: 'francés',
  de: 'alemán',
  zh: 'chino simplificado',
  tr: 'turco',
  ru: 'ruso',
};

/** Como se llama a sí mismo: así se elige. */
export const NOMBRE_PROPIO: Record<Idioma, string> = {
  es: 'Español',
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  zh: '简体中文',
  tr: 'Türkçe',
  ru: 'Русский',
};
