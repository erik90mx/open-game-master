export interface FraseEncontrada {
  clave: string;
  valores: string[];
  linea: number;
  tipo: string;
}

export interface ResultadoAnalisis {
  frases: FraseEncontrada[];
  codigo: string;
}

export interface FraseArchivo {
  clave: string;
  grupo: 'web' | 'mesa';
  donde: string[];
  valores: string[];
  tipo: string;
}

export declare function analiza(codigo: string, archivo?: string): ResultadoAnalisis;
export declare function frases(raiz: string): FraseArchivo[];
