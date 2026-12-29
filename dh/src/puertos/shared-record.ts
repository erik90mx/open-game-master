// Edición compartida desactivada en la mesa: siempre se escribe en solitario.

export interface SharedRecord {
  hold: {
    state: 'solo';
    holder: null;
    locked: false;
    readOnly: false;
    takeOver: () => Promise<void>;
  };
  conflict: null;
  baseFields: (over?: string) => { base?: string };
  clashed: (response: Response | null, reread?: boolean) => Promise<boolean>;
  settled: () => void;
  locked: boolean;
}

export function useSharedRecord(_kind: string, _recordId: string | null | undefined, _open: boolean): SharedRecord {
  return {
    hold: {
      state: 'solo',
      holder: null,
      locked: false,
      readOnly: false,
      takeOver: async () => undefined,
    },
    conflict: null,
    baseFields: (over?: string) => (over === undefined ? {} : { base: over }),
    clashed: async () => false,
    settled: () => undefined,
    locked: false,
  };
}

export function SharedRecordNotices(_props: Record<string, unknown>) {
  return null;
}

export function SharedMapNotices(_props: { shared: SharedRecord }) {
  return null;
}
