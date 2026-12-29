// idiomas: no en este archivo
type Terminacion = 'ar' | 'er' | 'ir';

interface Irregular {
  readonly presentEllos?: string;
  readonly presentVos?: string;
  readonly presentVosotros?: string;
  readonly subjTu?: string;
  readonly subjVos?: string;
  readonly subjVosotros?: string;
  readonly subjEllos?: string;
  readonly futureStem?: string;
  readonly tuImp?: string;
  readonly vosImp?: string;
  readonly sinVosImp?: boolean;
}

interface Subjuntivo {
  readonly tu: string;
  readonly vos: string;
  readonly vosotros: string;
  readonly ellos: string;
}

// Lista cerrada de verbos frecuentes en rol. El segundo campo es el presente de «tú»
// cuando no es regular (cerrar: cierras, volver: vuelves, pedir: pides…).
const VERBOS: ReadonlyArray<readonly [string, string?]> = [
  ['abrir'],
  ['acabar'],
  ['acariciar'],
  ['acercar'],
  ['acompañar'],
  ['aconsejar'],
  ['acordar', 'acuerdas'],
  ['acostar', 'acuestas'],
  ['acusar'],
  ['advertir', 'adviertes'],
  ['aflojar'],
  ['agarrar'],
  ['agotar'],
  ['agradecer'],
  ['aguantar'],
  ['ahogar'],
  ['alcanzar'],
  ['alejar'],
  ['alegrar'],
  ['alimentar'],
  ['almorzar', 'almuerzas'],
  ['alzar'],
  ['amar'],
  ['amenazar'],
  ['andar'],
  ['anotar'],
  ['apagar'],
  ['aparecer'],
  ['apartar'],
  ['aplastar'],
  ['apoyar'],
  ['aprender'],
  ['apretar', 'aprietas'],
  ['aprovechar'],
  ['apuntar'],
  ['apurar'],
  ['arder'],
  ['arrancar'],
  ['arreglar'],
  ['arrepentir', 'arrepientes'],
  ['arriesgar'],
  ['asesinar'],
  ['asustar'],
  ['atacar'],
  ['atar'],
  ['atender', 'atiendes'],
  ['atesorar'],
  ['atrapar'],
  ['atrever'],
  ['avanzar'],
  ['aventar', 'avientas'],
  ['avisar'],
  ['ayudar'],
  ['bailar'],
  ['bajar'],
  ['barrer'],
  ['beber'],
  ['bendecir', 'bendices'],
  ['besar'],
  ['bloquear'],
  ['borrar'],
  ['brillar'],
  ['brindar'],
  ['bromear'],
  ['buscar'],
  ['caber'],
  ['caer'],
  ['callar'],
  ['calmar'],
  ['caminar'],
  ['cancelar'],
  ['cansar'],
  ['cantar'],
  ['cargar'],
  ['castigar'],
  ['causar'],
  ['cazar'],
  ['celebrar'],
  ['clavar'],
  ['cenar'],
  ['cerrar', 'cierras'],
  ['cambiar'],
  ['chocar'],
  ['cobrar'],
  ['cocer', 'cueces'],
  ['cocinar'],
  ['coger'],
  ['colgar', 'cuelgas'],
  ['colocar'],
  ['comenzar', 'comienzas'],
  ['comer'],
  ['compartir'],
  ['competir', 'compites'],
  ['comprar'],
  ['comprender'],
  ['concentrar'],
  ['condenar'],
  ['conocer'],
  ['conseguir', 'consigues'],
  ['contar', 'cuentas'],
  ['contestar'],
  ['continuar', 'continúas'],
  ['convencer'],
  ['conversar'],
  ['corregir', 'corriges'],
  ['correr'],
  ['cortar'],
  ['crear'],
  ['crecer'],
  ['creer'],
  ['cruzar'],
  ['cubrir'],
  ['cuidar'],
  ['cumplir'],
  ['curar'],
  ['dañar'],
  ['dar'],
  ['deber'],
  ['decidir'],
  ['decir', 'dices'],
  ['defender', 'defiendes'],
  ['dejar'],
  ['demostrar', 'demuestras'],
  ['derrotar'],
  ['desatar'],
  ['descansar'],
  ['descubrir'],
  ['desear'],
  ['despedir', 'despides'],
  ['despertar', 'despiertas'],
  ['desplegar', 'despliegas'],
  ['destrozar'],
  ['destruir'],
  ['devolver', 'devuelves'],
  ['dibujar'],
  ['dirigir'],
  ['discutir'],
  ['disfrutar'],
  ['disparar'],
  ['distinguir'],
  ['divertir', 'diviertes'],
  ['dormir', 'duermes'],
  ['dudar'],
  ['durar'],
  ['echar'],
  ['elegir', 'eliges'],
  ['empezar', 'empiezas'],
  ['empujar'],
  ['encender', 'enciendes'],
  ['encontrar', 'encuentras'],
  ['enfadar'],
  ['enfrentar'],
  ['engañar'],
  ['enseñar'],
  ['entender', 'entiendes'],
  ['entrar'],
  ['entregar'],
  ['entrenar'],
  ['envolver', 'envuelves'],
  ['escapar'],
  ['escoger'],
  ['esconder'],
  ['escribir'],
  ['escuchar'],
  ['escupir'],
  ['esperar'],
  ['estar', 'estás'],
  ['estudiar'],
  ['evitar'],
  ['exigir'],
  ['explicar'],
  ['explorar'],
  ['expresar'],
  ['fallar'],
  ['faltar'],
  ['fijar'],
  ['fingir'],
  ['firmar'],
  ['flotar'],
  ['formar'],
  ['forzar', 'fuerzas'],
  ['freír', 'fríes'],
  ['frotar'],
  ['fumar'],
  ['funcionar'],
  ['ganar'],
  ['gastar'],
  ['gemir', 'gimes'],
  ['girar'],
  ['golpear'],
  ['gritar'],
  ['guardar'],
  ['gustar'],
  ['haber', 'has'],
  ['hablar'],
  ['hacer'],
  ['hallar'],
  ['herir', 'hieres'],
  ['hervir', 'hierves'],
  ['huir', 'huyes'],
  ['hundir'],
  ['iluminar'],
  ['imaginar'],
  ['impedir', 'impides'],
  ['inhalar'],
  ['intentar'],
  ['investigar'],
  ['invitar'],
  ['invocar'],
  ['ir', 'vas'],
  ['juntar'],
  ['jurar'],
  ['jugar', 'juegas'],
  ['lanzar'],
  ['lastimar'],
  ['lavar'],
  ['leer'],
  ['levantar'],
  ['liberar'],
  ['librar'],
  ['limpiar'],
  ['llamar'],
  ['llegar'],
  ['llenar'],
  ['llevar'],
  ['llorar'],
  ['luchar'],
  ['lucir'],
  ['maldecir', 'maldices'],
  ['mandar'],
  ['matar'],
  ['medir', 'mides'],
  ['mejorar'],
  ['mentir', 'mientes'],
  ['merecer'],
  ['mirar'],
  ['morder', 'muerdes'],
  ['morir', 'mueres'],
  ['mostrar', 'muestras'],
  ['mover', 'mueves'],
  ['nacer'],
  ['nadar'],
  ['necesitar'],
  ['negociar'],
  ['nombrar'],
  ['notar'],
  ['obedecer'],
  ['obligar'],
  ['observar'],
  ['ocultar'],
  ['odiar'],
  ['ofender'],
  ['ofrecer'],
  ['oír', 'oyes'],
  ['oler', 'hueles'],
  ['olvidar'],
  ['ordenar'],
  ['orar'],
  ['pagar'],
  ['parar'],
  ['parecer'],
  ['parpadear'],
  ['pasar'],
  ['pasear'],
  ['pedir', 'pides'],
  ['pegar'],
  ['pelear'],
  ['pensar', 'piensas'],
  ['perder', 'pierdes'],
  ['perdonar'],
  ['permitir'],
  ['persistir'],
  ['pintar'],
  ['pisar'],
  ['planear'],
  ['plantar'],
  ['poder', 'puedes'],
  ['poner'],
  ['practicar'],
  ['preguntar'],
  ['preparar'],
  ['presentar'],
  ['preferir', 'prefieres'],
  ['prestar'],
  ['pretender'],
  ['probar', 'pruebas'],
  ['proteger'],
  ['provocar'],
  ['pulsar'],
  ['quedar'],
  ['quejar'],
  ['quemar'],
  ['querer', 'quieres'],
  ['quitar'],
  ['rastrear'],
  ['reaccionar'],
  ['recibir'],
  ['recoger'],
  ['recomendar', 'recomiendas'],
  ['reconocer'],
  ['recordar', 'recuerdas'],
  ['recorrer'],
  ['recuperar'],
  ['reflexionar'],
  ['reír', 'ríes'],
  ['rendir', 'rindes'],
  ['reparar'],
  ['repetir', 'repites'],
  ['rescatar'],
  ['resistir'],
  ['respirar'],
  ['responder'],
  ['reunir', 'reúnes'],
  ['revelar'],
  ['revisar'],
  ['rezar'],
  ['robar'],
  ['rodear'],
  ['romper'],
  ['rugir'],
  ['saber'],
  ['sacar'],
  ['sacudir'],
  ['salir'],
  ['saltar'],
  ['saludar'],
  ['salvar'],
  ['sanar'],
  ['sangrar'],
  ['seguir', 'sigues'],
  ['sentar', 'sientas'],
  ['sentir', 'sientes'],
  ['señalar'],
  ['separar'],
  ['ser', 'eres'],
  ['servir', 'sirves'],
  ['silbar'],
  ['soltar', 'sueltas'],
  ['soñar', 'sueñas'],
  ['sonreír', 'sonríes'],
  ['soplar'],
  ['sorprender'],
  ['sostener', 'sostienes'],
  ['subir'],
  ['sufrir'],
  ['sujetar'],
  ['superar'],
  ['susurrar'],
  ['temblar', 'tiemblas'],
  ['temer'],
  ['tener', 'tienes'],
  ['terminar'],
  ['tirar'],
  ['tocar'],
  ['tomar'],
  ['trabajar'],
  ['traer'],
  ['tragar'],
  ['tranquilizar'],
  ['transformar'],
  ['transportar'],
  ['tratar'],
  ['trepar'],
  ['triunfar'],
  ['unir'],
  ['usar'],
  ['valer'],
  ['vencer'],
  ['vendar'],
  ['vender'],
  ['venir', 'vienes'],
  ['ver'],
  ['vestir', 'vistes'],
  ['viajar'],
  ['vigilar'],
  ['visitar'],
  ['vivir'],
  ['volar', 'vuelas'],
  ['volver', 'vuelves'],
  ['votar'],
  // Verbos nuevos de rol.
  ['marchar'],
  ['largar'],
  ['agachar'],
  ['meter'],
  ['tender', 'tiendes'],
  ['traicionar'],
  ['tumbar'],
  ['voltear'],
  ['montar'],
  ['desmontar'],
  ['retirar'],
  ['retroceder'],
  ['rodar', 'ruedas'],
  ['rogar', 'ruegas'],
  ['suplicar'],
  ['prender'],
  ['apostar', 'apuestas'],
  ['jalar'],
  ['ignorar'],
  ['importar'],
  ['inclinar'],
  ['interrumpir'],
  ['pesar'],
  ['perseguir', 'persigues'],
  ['portar'],
  ['resolver', 'resuelves'],
  ['respetar'],
  ['sospechar'],
  ['tapar'],
  ['destapar'],
  ['tropezar', 'tropiezas'],
  ['vengar'],
  ['confiar', 'confías'],
  ['desconfiar', 'desconfías'],
  ['acudir'],
  ['aceptar'],
  ['admitir'],
  ['ajustar'],
  ['amarrar'],
  ['aferrar'],
  ['confesar', 'confiesas'],
  ['convertir', 'conviertes'],
  ['deshacer'],
  ['detener', 'detienes'],
  ['mantener', 'mantienes'],
  ['obtener', 'obtienes'],
  ['entretener', 'entretienes'],
  ['distraer'],
  ['dominar'],
  ['enviar', 'envías'],
  ['envainar'],
  ['desenvainar'],
  ['equivocar'],
  ['estirar'],
  ['explotar'],
  ['guiar', 'guías'],
  ['insistir'],
  ['marcar'],
  ['negar', 'niegas'],
  ['oponer'],
  ['proponer'],
  ['suponer'],
  ['exponer'],
  ['preocupar'],
  ['prometer'],
  ['pronunciar'],
  ['quebrar', 'quiebras'],
  ['descargar'],
  ['recargar'],
  ['rechazar'],
  ['registrar'],
  ['regresar'],
  ['renunciar'],
  ['saquear'],
  ['traducir'],
  ['vaciar', 'vacías'],
  ['velar'],
  ['despejar'],
  ['cavar'],
  ['remar'],
  ['trazar'],
  ['arrodillar'],
  ['arrojar'],
  ['recitar'],
  ['conjurar'],
  ['desviar', 'desvías'],
  ['devorar'],
  ['doblar'],
  ['elevar'],
  ['embestir', 'embistes'],
  ['emboscar'],
  ['enojar'],
  ['enterrar', 'entierras'],
  ['enterar'],
  ['esforzar', 'esfuerzas'],
  ['espiar', 'espías'],
  ['esquivar'],
  ['extender', 'extiendes'],
  ['extinguir'],
  ['gobernar', 'gobiernas'],
  ['honrar'],
  ['incendiar'],
  ['informar'],
  ['inspeccionar'],
  ['lamentar'],
  ['manejar'],
  ['mezclar'],
  ['molestar'],
  ['ocupar'],
  ['partir'],
  ['patear'],
  ['picar'],
  ['platicar'],
  ['reclamar'],
  ['reemplazar'],
  ['refugiar'],
  ['relajar'],
  ['rematar'],
  ['sacrificar'],
  ['secar'],
  ['sellar'],
  ['someter'],
  ['soportar'],
  ['sumergir'],
  ['tejer'],
  ['torcer', 'tuerces'],
  ['vagar'],
  ['verter', 'viertes'],
  ['zambullir'],
];

const IRREGULARES: Readonly<Record<string, Irregular>> = {
  andar: { sinVosImp: true },
  bendecir: {
    subjTu: 'bendigas',
    subjVosotros: 'bendigáis',
    subjEllos: 'bendigan',
  },
  caber: {
    subjTu: 'quepas',
    subjVosotros: 'quepáis',
    subjEllos: 'quepan',
    futureStem: 'cabr',
  },
  caer: {
    subjTu: 'caigas',
    subjVosotros: 'caigáis',
    subjEllos: 'caigan',
  },
  cocer: {
    subjTu: 'cuezas',
    subjVosotros: 'cozáis',
    subjEllos: 'cuezan',
  },
  dar: {
    presentEllos: 'dan',
    presentVos: 'das',
    presentVosotros: 'dais',
    subjTu: 'des',
    subjVos: 'dés',
    subjVosotros: 'deis',
    subjEllos: 'den',
    tuImp: 'da',
    vosImp: 'da',
  },
  decir: {
    subjTu: 'digas',
    subjVosotros: 'digáis',
    subjEllos: 'digan',
    futureStem: 'dir',
    tuImp: 'di',
  },
  estar: {
    presentEllos: 'están',
    presentVos: 'estás',
    presentVosotros: 'estáis',
    subjTu: 'estés',
    subjVos: 'estés',
    subjVosotros: 'estéis',
    subjEllos: 'estén',
  },
  freír: {
    subjTu: 'frías',
    subjVosotros: 'friáis',
    subjEllos: 'frían',
  },
  haber: {
    presentEllos: 'han',
    presentVos: 'has',
    presentVosotros: 'habéis',
    subjTu: 'hayas',
    subjVosotros: 'hayáis',
    subjEllos: 'hayan',
    futureStem: 'habr',
    tuImp: 'he',
  },
  hacer: {
    subjTu: 'hagas',
    subjVosotros: 'hagáis',
    subjEllos: 'hagan',
    futureStem: 'har',
    tuImp: 'haz',
  },
  ir: {
    presentEllos: 'van',
    presentVos: 'vas',
    presentVosotros: 'vais',
    subjTu: 'vayas',
    subjVosotros: 'vayáis',
    subjEllos: 'vayan',
    tuImp: 've',
    vosImp: 'andá',
  },
  maldecir: {
    subjTu: 'maldigas',
    subjVosotros: 'maldigáis',
    subjEllos: 'maldigan',
  },
  oír: {
    presentEllos: 'oyen',
    subjTu: 'oigas',
    subjVosotros: 'oigáis',
    subjEllos: 'oigan',
    tuImp: 'oye',
  },
  poder: {
    subjTu: 'puedas',
    subjVosotros: 'podáis',
    subjEllos: 'puedan',
    futureStem: 'podr',
  },
  poner: {
    subjTu: 'pongas',
    subjVosotros: 'pongáis',
    subjEllos: 'pongan',
    futureStem: 'pondr',
    tuImp: 'pon',
  },
  querer: {
    subjTu: 'quieras',
    subjVosotros: 'queráis',
    subjEllos: 'quieran',
    futureStem: 'querr',
  },
  reír: {
    subjTu: 'rías',
    subjVosotros: 'riáis',
    subjEllos: 'rían',
  },
  salir: {
    subjTu: 'salgas',
    subjVosotros: 'salgáis',
    subjEllos: 'salgan',
    futureStem: 'saldr',
    tuImp: 'sal',
  },
  saber: {
    subjTu: 'sepas',
    subjVosotros: 'sepáis',
    subjEllos: 'sepan',
    futureStem: 'sabr',
  },
  ser: {
    presentEllos: 'son',
    presentVos: 'sos',
    presentVosotros: 'sois',
    subjTu: 'seas',
    subjVosotros: 'seáis',
    subjEllos: 'sean',
    tuImp: 'sé',
    vosImp: 'sé',
  },
  sonreír: {
    subjTu: 'sonrías',
    subjVosotros: 'sonriáis',
    subjEllos: 'sonrían',
  },
  sostener: {
    subjTu: 'sostengas',
    subjVosotros: 'sostengáis',
    subjEllos: 'sostengan',
    futureStem: 'sostendr',
    tuImp: 'sostén',
  },
  tener: {
    subjTu: 'tengas',
    subjVosotros: 'tengáis',
    subjEllos: 'tengan',
    futureStem: 'tendr',
    tuImp: 'ten',
  },
  traer: {
    subjTu: 'traigas',
    subjVosotros: 'traigáis',
    subjEllos: 'traigan',
  },
  valer: {
    subjTu: 'valgas',
    subjVosotros: 'valgáis',
    subjEllos: 'valgan',
    futureStem: 'valdr',
  },
  venir: {
    subjTu: 'vengas',
    subjVosotros: 'vengáis',
    subjEllos: 'vengan',
    futureStem: 'vendr',
    tuImp: 'ven',
  },
  ver: {
    presentEllos: 'ven',
    presentVos: 'ves',
    presentVosotros: 'veis',
    subjTu: 'veas',
    subjVosotros: 'veáis',
    subjEllos: 'vean',
    tuImp: 've',
    vosImp: 've',
  },
  deshacer: {
    subjTu: 'deshagas',
    subjVosotros: 'deshagáis',
    subjEllos: 'deshagan',
    futureStem: 'deshar',
    tuImp: 'deshaz',
  },
  detener: {
    subjTu: 'detengas',
    subjVosotros: 'detengáis',
    subjEllos: 'detengan',
    futureStem: 'detendr',
    tuImp: 'detén',
  },
  mantener: {
    subjTu: 'mantengas',
    subjVosotros: 'mantengáis',
    subjEllos: 'mantengan',
    futureStem: 'mantendr',
    tuImp: 'mantén',
  },
  obtener: {
    subjTu: 'obtengas',
    subjVosotros: 'obtengáis',
    subjEllos: 'obtengan',
    futureStem: 'obtendr',
    tuImp: 'obtén',
  },
  entretener: {
    subjTu: 'entretengas',
    subjVosotros: 'entretengáis',
    subjEllos: 'entretengan',
    futureStem: 'entretendr',
    tuImp: 'entretén',
  },
  distraer: {
    subjTu: 'distraigas',
    subjVosotros: 'distraigáis',
    subjEllos: 'distraigan',
  },
  oponer: {
    subjTu: 'opongas',
    subjVosotros: 'opongáis',
    subjEllos: 'opongan',
    futureStem: 'opondr',
    tuImp: 'opón',
  },
  proponer: {
    subjTu: 'propongas',
    subjVosotros: 'propongáis',
    subjEllos: 'propongan',
    futureStem: 'propondr',
    tuImp: 'propón',
  },
  suponer: {
    subjTu: 'supongas',
    subjVosotros: 'supongáis',
    subjEllos: 'supongan',
    futureStem: 'supondr',
    tuImp: 'supón',
  },
  exponer: {
    subjTu: 'expongas',
    subjVosotros: 'expongáis',
    subjEllos: 'expongan',
    futureStem: 'expondr',
    tuImp: 'expón',
  },
};

function terminacion(inf: string): Terminacion {
  if (inf.endsWith('ar')) return 'ar';
  if (inf.endsWith('er')) return 'er';
  return 'ir';
}

function reemplazarUltima(texto: string, busca: string, cambio: string): string {
  const indice = texto.lastIndexOf(busca);
  if (indice < 0) return texto;
  return texto.slice(0, indice) + cambio + texto.slice(indice + busca.length);
}

function ortografiaSubj(stem: string, inf: string, end: Terminacion): string {
  if (end === 'ar') {
    if (inf.endsWith('guar') && stem.endsWith('gu')) return `${stem.slice(0, -2)}gü`;
    if (stem.endsWith('c')) return `${stem.slice(0, -1)}qu`;
    if (stem.endsWith('g')) return `${stem}u`;
    if (stem.endsWith('z')) return `${stem.slice(0, -1)}c`;
    return stem;
  }
  if (inf.endsWith('guir')) {
    return stem.endsWith('gu') ? stem.slice(0, -1) : stem;
  }
  if (inf.endsWith('ger') || inf.endsWith('gir')) {
    return stem.endsWith('g') ? `${stem.slice(0, -1)}j` : stem;
  }
  if (inf.endsWith('quir')) {
    return stem.endsWith('qu') ? `${stem.slice(0, -2)}c` : stem;
  }
  if (inf.endsWith('cer') || inf.endsWith('cir')) {
    if (!stem.endsWith('c')) return stem;
    const anterior = inf.length >= 4 ? inf[inf.length - 4]!.toLowerCase() : '';
    const vocal = 'aeiouáéíóúü'.includes(anterior);
    return `${stem.slice(0, -1)}${vocal ? 'zc' : 'z'}`;
  }
  return stem;
}

function derivarVosSubjuntivo(vosotros: string): string {
  return vosotros.replace(/i(?=s$)/i, '');
}

function subjuntivo(inf: string, tuPres: string, irr: Irregular | undefined): Subjuntivo {
  if (irr?.subjTu && irr.subjVosotros && irr.subjEllos) {
    return {
      tu: irr.subjTu,
      vos: irr.subjVos ?? derivarVosSubjuntivo(irr.subjVosotros),
      vosotros: irr.subjVosotros,
      ellos: irr.subjEllos,
    };
  }
  const end = terminacion(inf);
  const stem = inf.slice(0, -2);
  const tuStemRaw = tuPres.slice(0, -2);
  let baseRaw = stem;
  if (end === 'ir') {
    if (inf.endsWith('uir') && !inf.endsWith('guir') && !inf.endsWith('quir') && tuStemRaw.endsWith('y')) {
      baseRaw = tuStemRaw;
    } else if (reemplazarUltima(stem, 'e', 'ie') === tuStemRaw) {
      baseRaw = reemplazarUltima(stem, 'e', 'i');
    } else if (reemplazarUltima(stem, 'o', 'ue') === tuStemRaw) {
      baseRaw = reemplazarUltima(stem, 'o', 'u');
    } else if (reemplazarUltima(stem, 'e', 'i') === tuStemRaw) {
      baseRaw = tuStemRaw;
    } else if (reemplazarUltima(stem, 'o', 'u') === tuStemRaw) {
      baseRaw = tuStemRaw;
    }
  }
  const singStem = ortografiaSubj(tuStemRaw, inf, end);
  const baseStem = ortografiaSubj(baseRaw, inf, end);
  if (end === 'ar') {
    const vosotros = `${baseStem}éis`;
    return {
      tu: `${singStem}es`,
      vos: derivarVosSubjuntivo(vosotros),
      vosotros,
      ellos: `${singStem}en`,
    };
  }
  const vosotros = `${baseStem}áis`;
  return {
    tu: `${singStem}as`,
    vos: derivarVosSubjuntivo(vosotros),
    vosotros,
    ellos: `${singStem}an`,
  };
}

const ACENTOS: Readonly<Record<string, string>> = {
  a: 'á',
  e: 'é',
  i: 'í',
  o: 'ó',
  u: 'ú',
  A: 'Á',
  E: 'É',
  I: 'Í',
  O: 'Ó',
  U: 'Ú',
};

const VOCALES = 'aeiouáéíóúüAEIOUÁÉÍÓÚÜ';
function posicionesVocalicas(palabra: string): number[] {
  const posiciones: number[] = [];
  for (let i = 0; i < palabra.length; i += 1) {
    const ch = palabra[i]!;
    if (!VOCALES.includes(ch)) continue;
    const lc = ch.toLowerCase();
    if (lc === 'u') {
      const anterior = i > 0 ? palabra[i - 1]!.toLowerCase() : '';
      const siguiente = i + 1 < palabra.length ? palabra[i + 1]!.toLowerCase() : '';
      if (
        (anterior === 'q' || anterior === 'g') &&
        (siguiente === 'e' || siguiente === 'i' || siguiente === 'é' || siguiente === 'í')
      ) {
        continue;
      }
    }
    posiciones.push(i);
  }
  return posiciones;
}

function indiceVocalTonica(palabra: string): number {
  const tilde = palabra.search(/[áéíóúÁÉÍÓÚ]/);
  if (tilde >= 0) return tilde;
  const posiciones = posicionesVocalicas(palabra);
  if (posiciones.length === 0) return -1;
  if (posiciones.length === 1) return posiciones[0]!;
  const ultimo = palabra[palabra.length - 1]!.toLowerCase();
  if ('aeiouáéíóú'.includes(ultimo) || ultimo === 'n' || ultimo === 's') {
    let indice = posiciones[posiciones.length - 2]!;
    const vocal = palabra[indice]!.toLowerCase();
    if ((vocal === 'i' || vocal === 'u') && indice > 0) {
      const anterior = palabra[indice - 1]!.toLowerCase();
      if ('aeo'.includes(anterior)) indice -= 1;
    }
    return indice;
  }
  return posiciones[posiciones.length - 1]!;
}

function unirPronombres(base: string, cliticos: readonly string[], elidirD = false): string {
  if (cliticos.length === 0) return base;
  const tonica = indiceVocalTonica(base);
  const raiz = elidirD && base.endsWith('d') ? base.slice(0, -1) : base;
  let combinado = raiz + cliticos.join('');
  if (tonica < 0 || tonica >= combinado.length) return combinado;
  const posiciones = posicionesVocalicas(combinado);
  const despues = posiciones.filter((posicion) => posicion > tonica).length;
  const ultimo = combinado[combinado.length - 1]!.toLowerCase();
  const terminaVocal = 'aeiouáéíóú'.includes(ultimo);
  const terminaNS = ultimo === 'n' || ultimo === 's';
  const actual = combinado[tonica]!;
  const sinTilde = actual.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const esVocalEn = (indice: number): boolean => {
    if (indice < 0 || indice >= combinado.length) return false;
    const ch = combinado[indice]!;
    if (!VOCALES.includes(ch)) return false;
    if (ch.toLowerCase() === 'u') {
      const anterior = indice > 0 ? combinado[indice - 1]!.toLowerCase() : '';
      const siguiente = indice + 1 < combinado.length ? combinado[indice + 1]!.toLowerCase() : '';
      if (
        (anterior === 'q' || anterior === 'g') &&
        (siguiente === 'e' || siguiente === 'i' || siguiente === 'é' || siguiente === 'í')
      ) {
        return false;
      }
    }
    return true;
  };
  const debil = sinTilde === 'i' || sinTilde === 'u' || sinTilde === 'I' || sinTilde === 'U';
  const hiato = debil && (esVocalEn(tonica - 1) || esVocalEn(tonica + 1));
  let necesitaTilde = hiato;
  if (despues >= 2) necesitaTilde = true;
  else if (despues === 1) necesitaTilde = necesitaTilde || (!terminaVocal && !terminaNS);
  else necesitaTilde = necesitaTilde || terminaVocal || terminaNS;
  const nueva = necesitaTilde ? ACENTOS[sinTilde] ?? sinTilde : sinTilde;
  combinado = combinado.slice(0, tonica) + nueva + combinado.slice(tonica + 1);
  return combinado;
}

// Formas que también son palabras normales (se excluyen de la tabla).
const EXCLUSIONES: ReadonlySet<string> = new Set([
  'bebé',
  'bebés',
  'creé',
  'está',
  'sed',
  'sedes',
  'olé',
  'olés',
  'create',
  'concentrate',
  'cortés',
  'corteses',
  'comete',
  'cometes',
  'medite',
  'medites',
  'vendé',
  'podé',
  'tirano',
  'tirana',
  'tiranos',
  'tiranas',
  'pagano',
  'pagana',
  'paganos',
  'paganas',
  'correo',
  'correa',
  'correos',
  'correas',
  'tomate',
  'tomates',
  'disparate',
  'disparates',
  'servil',
  'serviles',
  'liberal',
  'liberales',
  'formal',
  'formales',
  'funcional',
  'funcionales',
  'causal',
  'causales',
  'terminal',
  'terminales',
  'oral',
  'orales',
  'orate',
  'orates',
  'orata',
  'oratas',
  'barreno',
  'barrena',
  'barrenos',
  'barrenas',
  'abril',
  'abriles',
  'cantal',
  'cantales',
  'alimental',
  'alimentales',
  'cural',
  'curales',
  'claval',
  'clavales',
  'heril',
  'heriles',
  'nacela',
  'nacelas',
  'sabela',
  'sabelas',
  'sabeo',
  'sabea',
  'sabeos',
  'sabeas',
  'salino',
  'salina',
  'salinos',
  'salinas',
  'seo',
  'seos',
  'pisano',
  'pisana',
  'pisanos',
  'pisanas',
  'triunfal',
  'triunfales',
  'oleo',
  'olea',
  'oleos',
  'oleas',
  'apuntala',
  'apuntalas',
  'apuntale',
  'apuntales',
  'apuntalo',
  'apuntalos',
  'acabala',
  'acabalas',
  'acabale',
  'acabales',
  'acabalo',
  'acabalos',
  'tomés',
  'marqués',
  'marquesa',
  'marquesas',
  'marqueses',
  'portales',
  'rodal',
  'rodales',
  'remate',
  'remates',
  'extended',
  'apostate',
  'apostates',
  'informal',
  'informales',
  'marchame',
  'montano',
  'montana',
  'montanos',
  'montanas',
  'montés',
  'montesa',
  'montesas',
  'monteses',
  'partil',
  'partiles',
  'recital',
  'recitales',
  'secano',
  'secanos',
  'soportal',
  'soportales',
  'tendel',
  'tendeles',
]);

const MAP = new Map<string, string>();
const VOSOTROS_IS = new Map<string, string>();
const CLAVES_VOSOTROS = new Set<string>();

function agregar(clave: string, destino: string, esVosotros = false): void {
  if (!clave || clave === destino) {
    if (esVosotros) CLAVES_VOSOTROS.add(clave);
    return;
  }
  if (!MAP.has(clave)) MAP.set(clave, destino);
  if (esVosotros) CLAVES_VOSOTROS.add(clave);
}

function construirTabla(): void {
  const pronombresVos = ['me', 'te', 'lo', 'la', 'le', 'nos', 'los', 'las', 'les'];
  const pronombresVosotros = ['me', 'te', 'lo', 'la', 'le', 'nos', 'os', 'los', 'las', 'les'];
  const pares = [
    ['me', 'lo'],
    ['me', 'la'],
    ['me', 'los'],
    ['me', 'las'],
    ['te', 'lo'],
    ['te', 'la'],
    ['te', 'los'],
    ['te', 'las'],
    ['se', 'lo'],
    ['se', 'la'],
    ['se', 'los'],
    ['se', 'las'],
    ['nos', 'lo'],
    ['nos', 'la'],
    ['nos', 'los'],
    ['nos', 'las'],
  ] as const;

  for (const [inf, tuPresOverride] of VERBOS) {
    const end = terminacion(inf);
    const stem = inf.slice(0, -2);
    const irr = IRREGULARES[inf];
    const tuPres = tuPresOverride ?? (end === 'ar' ? `${stem}as` : `${stem}es`);
    const presentEllos = irr?.presentEllos ?? (end === 'ar'
      ? `${tuPres.slice(0, -2)}an`
      : `${tuPres.slice(0, -2)}en`);
    const presentVos = irr?.presentVos ?? (end === 'ar'
      ? `${stem}ás`
      : end === 'er'
        ? `${stem}és`
        : `${stem}ís`);
    const presentVosotros = irr?.presentVosotros ?? (end === 'ar'
      ? `${stem}áis`
      : end === 'er'
        ? `${stem}éis`
        : `${stem}ís`);
    const subj = subjuntivo(inf, tuPres, irr);
    const futureBase = irr?.futureStem ?? inf.replace(/í(?=r$)/, 'i');
    const futureVosotros = `${futureBase}éis`;
    const futureEllos = `${futureBase}án`;
    const tuImp = irr?.tuImp ?? tuPres.slice(0, -1);
    const vosImpBase = irr?.vosImp ?? (end === 'ar'
      ? `${stem}á`
      : end === 'er'
        ? `${stem}é`
        : `${stem}í`);
    const vosotrosImpBase = `${inf.slice(0, -1)}d`;

    agregar(presentVos, tuPres);
    if (!presentVosotros.endsWith('ís')) agregar(presentVosotros, presentEllos, true);
    else {
      CLAVES_VOSOTROS.add(presentVosotros);
      if (!VOSOTROS_IS.has(presentVosotros)) VOSOTROS_IS.set(presentVosotros, presentEllos);
    }
    agregar(subj.vos, subj.tu);
    agregar(subj.vosotros, subj.ellos, true);
    agregar(futureVosotros, futureEllos, true);
    agregar(vosotrosImpBase, subj.ellos, true);

    for (const pronombre of pronombresVosotros) {
      const esOs = pronombre === 'os';
      agregar(
        unirPronombres(vosotrosImpBase, [pronombre], esOs),
        unirPronombres(subj.ellos, [esOs ? 'se' : pronombre]),
        true,
      );
    }
    for (const [primero, segundo] of pares) {
      agregar(
        unirPronombres(vosotrosImpBase, [primero, segundo]),
        unirPronombres(subj.ellos, [primero, segundo]),
        true,
      );
    }

    if (!irr?.sinVosImp) {
      agregar(vosImpBase, tuImp);
      for (const pronombre of pronombresVos) {
        agregar(
          unirPronombres(vosImpBase, [pronombre]),
          unirPronombres(tuImp, [pronombre]),
        );
      }
      for (const [primero, segundo] of pares) {
        agregar(
          unirPronombres(vosImpBase, [primero, segundo]),
          unirPronombres(tuImp, [primero, segundo]),
        );
      }
    }
  }

  for (const clave of EXCLUSIONES) MAP.delete(clave);
  for (const clave of [...MAP.keys()]) {
    if (clave.endsWith('í') && clave !== 'decí' && clave !== 'vení') MAP.delete(clave);
  }
  MAP.set('andá', 'anda');

  MAP.set('vos', 'tú');
  MAP.set('sos', 'eres');
  MAP.set('vosotros', 'ustedes');
  MAP.set('vosotras', 'ustedes');
  MAP.set('vuestro', 'su');
  MAP.set('vuestra', 'su');
  MAP.set('vuestros', 'sus');
  MAP.set('vuestras', 'sus');
  MAP.set('sois', 'son');
  MAP.set('vais', 'van');
  CLAVES_VOSOTROS.add('sois');
  CLAVES_VOSOTROS.add('vais');
}

const BORDE_IZQ = '(?<![\\p{L}\\p{N}_])';
const BORDE_DER = '(?![\\p{L}\\p{N}_])';
const PREPOSICIONES = 'a|para|de|por|en|sin|hacia|sobre|contra|ante|tras|desde';
const RE_CON = new RegExp(`${BORDE_IZQ}(con)\\s+(vos)${BORDE_DER}`, 'giu');
const RE_PREP = new RegExp(`${BORDE_IZQ}(${PREPOSICIONES})(\\s+)(vos)${BORDE_DER}`, 'giu');
const RE_VOSOTROS_BARRA = new RegExp(`${BORDE_IZQ}vosotr[oa]s\\/(?:as|os)${BORDE_DER}`, 'giu');
const TOKEN = /[\p{L}\p{N}_]+/gu;

function esMayuscula(texto: string): boolean {
  return texto === texto.toUpperCase() && texto !== texto.toLowerCase();
}

function aplicarCaso(origen: string, destino: string): string {
  if (origen.length > 1 && esMayuscula(origen)) return destino.toUpperCase();
  if (esMayuscula(origen[0] ?? '')) return destino[0]!.toUpperCase() + destino.slice(1);
  return destino;
}

// La tabla se construye al cargar el módulo.
construirTabla();
const MAPA_FINAL = MAP;

export function tutear(text: string): string {
  if (!text) return text;
  let salida = text
    .replace(RE_CON, (_coincidencia: string, con: string) => aplicarCaso(con, 'contigo'))
    .replace(
      RE_PREP,
      (_coincidencia: string, prep: string, espacio: string, vos: string) =>
        `${prep}${espacio}${aplicarCaso(vos, 'ti')}`,
    )
    .replace(RE_VOSOTROS_BARRA, (coincidencia: string) => aplicarCaso(coincidencia, 'ustedes'));

  const tokens = [...salida.matchAll(TOKEN)];
  let resultado = '';
  let cursor = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const raw = token[0];
    const inicio = token.index ?? 0;
    const fin = inicio + raw.length;
    resultado += salida.slice(cursor, inicio);
    cursor = fin;
    const lower = raw.toLowerCase();
    if (lower === 'os') {
      const anterior = tokens[i - 1];
      const siguiente = tokens[i + 1];
      const espacioAnterior = anterior
        ? salida.slice((anterior.index ?? 0) + anterior[0].length, inicio)
        : '';
      const espacioSiguiente = siguiente
        ? salida.slice(fin, siguiente.index ?? fin)
        : '';
      const juntoAVosotros =
        (anterior !== undefined &&
          /^\s+$/u.test(espacioAnterior) &&
          CLAVES_VOSOTROS.has(anterior[0].toLowerCase())) ||
        (siguiente !== undefined &&
          /^\s+$/u.test(espacioSiguiente) &&
          CLAVES_VOSOTROS.has(siguiente[0].toLowerCase()));
      resultado += aplicarCaso(raw, juntoAVosotros ? 'se' : 'les');
    } else if (raw === 'SOS') {
      resultado += raw;
    } else {
      const anterior = tokens[i - 1];
      const siguiente = tokens[i + 1];
      const espacioAnterior = anterior
        ? salida.slice((anterior.index ?? 0) + anterior[0].length, inicio)
        : '';
      const espacioSiguiente = siguiente
        ? salida.slice(fin, siguiente.index ?? fin)
        : '';
      const juntoAVosotros =
        (anterior !== undefined &&
          /^\s+$/u.test(espacioAnterior) &&
          ['vosotros', 'vosotras', 'os'].includes(anterior[0].toLowerCase())) ||
        (siguiente !== undefined &&
          /^\s+$/u.test(espacioSiguiente) &&
          ['vosotros', 'vosotras', 'os'].includes(siguiente[0].toLowerCase()));
      const destino = juntoAVosotros && VOSOTROS_IS.has(lower)
        ? VOSOTROS_IS.get(lower)
        : MAPA_FINAL.get(lower);
      resultado += destino === undefined ? raw : aplicarCaso(raw, destino);
    }
  }
  resultado += salida.slice(cursor);
  return resultado;
}
