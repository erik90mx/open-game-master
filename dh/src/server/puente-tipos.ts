// Contrato del puente con Open Game Master: mismos ajustes, novedades y uso para los dos juegos.

export interface Aviso {
  userId: string;
  kind: string;
  body: string;
  href: string;
  campaignId: string;
}

export interface Uso {
  campaignId: string | null;
  userId: string | null;
  kind: 'text' | 'tts';
  role: 'story' | 'utility' | 'narration';
  backend: string;
  model: string;
  paid: boolean;
  inputTokens?: number;
  outputTokens?: number;
  units?: number;
  durationMs?: number;
}

export interface Puente {
  /** El 5e contestó la última vez que se le preguntó. */
  readonly vivo: boolean;
  /** Trae los ajustes si ya envejecieron. Nunca lanza ni se tarda más de un momento. */
  actualiza(): Promise<void>;
  admins(): ReadonlySet<string>;
  /** Estos tres no se esperan y nunca lanzan. */
  avisa(avisos: Aviso[]): void;
  vistos(userId: string, campaignId: string): void;
  uso(evento: Uso): void;
  cierra(): void;
}

const NADIE: ReadonlySet<string> = new Set();

/** Mesa DH sola, sin un Open Game Master al lado. */
export const PUENTE_INERTE: Puente = {
  vivo: false,
  actualiza: async () => undefined,
  admins: () => NADIE,
  avisa: () => undefined,
  vistos: () => undefined,
  uso: () => undefined,
  cierra: () => undefined,
};
