import { describe, expect, test } from 'vitest';
import { creaLector } from '../src/idiomas/lineas.ts';
import { enLista } from '../src/idiomas/texto.ts';

const base = {
  mesa: {
    'Fuerza': 'Strength',
    'Fuerza baja': 'Low strength',
    'fuerza': 'strength',
    'Kael el Errante': 'Kael the Wanderer',
    '{0} marca {1} de Estrés.': '{0} marks {1} Stress.',
    'El DJ gana {0} de Miedo.': 'The GM gains {0} Fear.',
    '{0} de {1} de Estrés.': '{0} of {1} Stress.',
    '{0} de Estrés.': '{0} of Stress.',
    '{0} camina': '{0} walks',
    '{0} va': '{0} goes',
    'Hola mundo': 'Hello world',
  },
  web: {
    'Mesa': 'Table',
  },
};

describe('lector de líneas', () => {
  test('solo compila claves de mesa con huecos y al menos 4 letras fijas', () => {
    const l = creaLector('en', base);
    expect(l.valor('Ana camina')).toBe('Ana walks');
    expect(l.valor('Ana va')).toBe('Ana va');
    expect(l.valor('Hola mundo')).toBe('Hello world');
    expect(l.valor('Mesa')).toBe('Table');
  });

  test('prueba primero las plantillas con más letras fijas y lee sus valores con valor', () => {
    const l = creaLector('en', base, new Map([['Kael', 'Kael el traductor']]));
    expect(l.valor('Kael de 2 de Estrés.')).toBe('Kael el traductor of 2 Stress.');
    expect(l.valor('Kael de Estrés.')).toBe('Kael el traductor of Stress.');
  });

  test('valor: nombre exacto, clave exacta e igual sin distinguir la mayúscula inicial', () => {
    const l = creaLector('en', base, new Map([['Kael', 'Kael (nombre)']]));
    expect(l.valor('Kael')).toBe('Kael (nombre)');
    expect(l.valor('Fuerza')).toBe('Strength');
    expect(l.valor('fuerza')).toBe('strength');
    expect(l.valor('Fuerza baja')).toBe('Low strength');
  });

  test('nombre: exacto o numerado; lo que escribió alguien no se toca', () => {
    const l = creaLector('en', base, new Map([['Bandido', 'Bandit'], ['Sal', 'Salt']]));
    expect(l.nombre('Bandido')).toBe('Bandit');
    expect(l.nombre('Bandido 2')).toBe('Bandit 2');
    expect(l.nombre('Sal y ceniza')).toBe('Sal y ceniza');
    expect(l.nombre('Fuerza')).toBe('Fuerza');
    expect(l.valor('Bandido 2')).toBe('Bandit 2');
  });

  test('valor: lista A, B y C / A, B o C por partes con enLista', () => {
    const nombres = new Map([['Ana', 'Ann'], ['Beto', 'Bert'], ['Caro', 'Carol']]);
    const l = creaLector('en', base, nombres);
    expect(l.valor('Ana, Beto y Caro')).toBe(enLista(['Ann', 'Bert', 'Carol'], 'en', 'y'));
    expect(l.valor('Ana y Beto')).toBe(enLista(['Ann', 'Bert'], 'en', 'y'));
    expect(l.valor('Ana, Beto o Caro')).toBe(enLista(['Ann', 'Bert', 'Carol'], 'en', 'o'));
    expect(l.valor('Ana o Beto')).toBe(enLista(['Ann', 'Bert'], 'en', 'o'));
    const es = creaLector('es', { mesa: {}, web: {} }, new Map([['Ana', 'Ana'], ['Beto', 'Beto'], ['Caro', 'Caro']]));
    expect(es.valor('Ana, Beto o Caro')).toBe('Ana, Beto o Caro');
    const sinClave = creaLector('en', { mesa: { 'Fuerza': 'Strength' }, web: {} });
    expect(sinClave.valor('Fuerza y Otra')).toBe(enLista(['Strength', 'Otra'], 'en', 'y'));
  });

  test('valor: un nombre propio exacto no se traduce a medias', () => {
    const l = creaLector('en', base, new Map([['Kael el Errante', 'Kael the Wanderer']]));
    expect(l.valor('Kael el Errante')).toBe('Kael the Wanderer');
    expect(l.valor('Kael el Errante de la Noche')).toBe('Kael el Errante de la Noche');
  });

  test('mayúsculas iniciales según el idioma de salida (tr, de, zh)', () => {
    const tr = creaLector('tr', { mesa: { fuerza: 'işık' }, web: {} });
    expect(tr.valor('Fuerza')).toBe('İşık');
    const tr2 = creaLector('tr', { mesa: { Fuerza: 'Işık' }, web: {} });
    expect(tr2.valor('fuerza')).toBe('ışık');
    const de = creaLector('de', { mesa: { Fuerza: 'Kraft' }, web: {} });
    expect(de.valor('fuerza')).toBe('Kraft');
    const zh = creaLector('zh', { mesa: { Fuerza: '力量' }, web: {} });
    expect(zh.valor('fuerza')).toBe('力量');
  });

  test('buscaInicial no recorre las claves en cada texto', () => {
    let lecturas = 0;
    const mesa = new Proxy({ Fuerza: 'Strength' } as Record<string, string>, {
      ownKeys: (target) => {
        lecturas += 1;
        return Reflect.ownKeys(target);
      },
    });
    const l = creaLector('en', { mesa, web: {} });
    const antes = lecturas;
    for (let i = 0; i < 20; i += 1) expect(l.valor('fuerza')).toBe('strength');
    expect(lecturas).toBe(antes);
  });

  test('linea: exacta, plantilla y varias frases por separado', () => {
    const l = creaLector('en', base, new Map([['Kael', 'Kael'], ['Lyra', 'Lyra']]));
    expect(l.linea('Hola mundo')).toBe('Hello world');
    expect(l.linea('Kael marca 2 de Estrés.')).toBe('Kael marks 2 Stress.');
    expect(l.linea('Kael marca 2 de Estrés. El DJ gana 1 de Miedo.')).toBe(
      'Kael marks 2 Stress. The GM gains 1 Fear.',
    );
    expect(l.linea('Kael marca 2 de Estrés. ¿Qué pasa?')).toBe('Kael marks 2 Stress. ¿Qué pasa?');
    expect(l.linea('Kael marca 2 de Estrés. algo')).toBe('Kael marca 2 de Estrés. algo');
    expect(l.linea('Texto desconocido.')).toBe('Texto desconocido.');
  });

  test('punto final en una sola frase y separador de frases en chino', () => {
    const piezas = {
      mesa: {
        '{0} marca {1} PV': '{0} marks {1} HP',
        'El DJ gana {0} de Miedo': 'The GM gains {0} Fear',
      },
      web: {},
    };
    const l = creaLector('en', piezas, new Map([['Kael', 'Kael']]));
    expect(l.linea('Kael marca 2 PV.')).toBe('Kael marks 2 HP.');
    expect(l.valor('Kael marca 2 PV.')).toBe('Kael marks 2 HP.');
    const zh = creaLector(
      'zh',
      {
        mesa: {
          '{0} marca {1} PV': '{0}标记{1}PV',
          'El DJ gana {0} de Miedo': 'DJ获得{0}恐惧',
        },
        web: {},
      },
      new Map([['Kael', 'Kael']]),
    );
    expect(zh.linea('Kael marca 2 PV.')).toBe('Kael标记2PV。');
    expect(zh.linea('Kael marca 2 PV. El DJ gana 1 de Miedo.')).toBe('Kael标记2PV。DJ获得1恐惧。');
  });

  test('líneas y valores hechos de piezas se arman igual y respetan los nombres enteros', () => {
    const catalogo = {
      mesa: {
        '{0} marca {1} PV': '{0} marks {1} HP',
        'éxito con Esperanza': 'success with Hope',
        'Dagas': 'Daggers',
        '{0} de daño físico a {1}': '{0} physical damage to {1}',
        'Mayor': 'Major',
        'Grave': 'Severe',
        '{0} debe defenderse': '{0} must defend',
        'Desertor': 'Deserter',
        'Aparecen': 'Appear',
        'el de la hoja dentada': 'the fanged leaf',
      },
      web: {},
    };
    const nombres = new Map([
      ['Kael', 'Kael'],
      ['Zepo', 'Zepo'],
      ['Sigrid, la de la zanja', 'Sigrid of the Ditch'],
      ['Zepo, el de la hoja dentada', 'Zepo of the Fanged Leaf'],
      ['Desertor de la zanja', 'Trench Deserter'],
    ]);
    const l = creaLector('en', catalogo, nombres);
    expect(l.linea('Kael: éxito con Esperanza (14)')).toBe('Kael: success with Hope (14)');
    expect(l.linea('Zepo: Dagas (21)')).toBe('Zepo: Daggers (21)');
    expect(l.linea('Zepo: 15 de daño físico a Kael (Mayor)')).toBe(
      'Zepo: 15 physical damage to Kael (Major)',
    );
    expect(l.linea('Kael debe defenderse (Mayor)')).toBe('Kael must defend (Major)');
    expect(l.linea('Desertor ×2')).toBe('Deserter ×2');
    expect(l.valor('Zepo: Dagas (21)')).toBe('Zepo: Daggers (21)');
    expect(l.valor('Desertor ×2')).toBe('Deserter ×2');
    expect(l.linea('Sigrid, la de la zanja marca 1 PV.')).toBe(
      'Sigrid of the Ditch marks 1 HP.',
    );
    expect(l.linea('Eldrick Castle: 16 de daño físico a Zepo, el de la hoja dentada (Grave)')).toBe(
      'Eldrick Castle: 16 physical damage to Zepo of the Fanged Leaf (Severe)',
    );
    expect(l.linea('Aparecen: Zepo, el de la hoja dentada y Desertor de la zanja ×2.')).toBe(
      'Appear: Zepo of the Fanged Leaf and Trench Deserter ×2.',
    );
    expect(l.valor('Aparecen: Zepo, el de la hoja dentada y Desertor de la zanja ×2.')).toBe(
      'Appear: Zepo of the Fanged Leaf and Trench Deserter ×2.',
    );
    expect(l.linea('Kael: desconocido (14)')).toBe('Kael: desconocido (14)');
    expect(l.linea('Nadie: nada (0)')).toBe('Nadie: nada (0)');
  });

  test('con caché acotada sigue respondiendo después de muchos textos', () => {
    const l = creaLector('en', base);
    for (let i = 0; i < 2050; i += 1) l.valor(`desconocido ${i}`);
    for (let i = 0; i < 2050; i += 1) l.linea(`desconocido ${i}`);
    expect(l.valor('Fuerza')).toBe('Strength');
    expect(l.linea('Hola mundo')).toBe('Hello world');
  });
});
