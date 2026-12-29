import type { Rng } from '../engine/formula.ts';
import type { Llm } from '../gm/llm.ts';
import type { Idioma } from '../idiomas/idioma.ts';
import type { Turns } from '../gm/turn.ts';
import type { AuthService } from './auth.ts';
import type { Config } from './config.ts';
import type { LoadedContent } from './content.ts';
import type { Database } from './db.ts';
import type { LiveHub } from './live.ts';
import type { TableApi } from './table.ts';
import type { Puente } from './puente-tipos.ts';
import type { VoiceService } from './voice.ts';

export interface AppContext {
  config: Config;
  db: Database;
  /** En español. */
  content: LoadedContent;
  /** El mismo contenido, con los nombres y textos en otro idioma. */
  contentFor: (idioma: Idioma) => LoadedContent;
  live: LiveHub;
  table: TableApi;
  auth: AuthService;
  fetch: typeof fetch;
  now: () => string;
  newId: () => string;
  rng?: Rng | (() => Rng);
  llm: Llm;
  turns: Turns;
  voice: VoiceService;
  puente: Puente;
}
