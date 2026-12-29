import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MensajeCronica } from '../src/web/table/Cronica.tsx';
import { Conversacion, repartoDe } from '../src/web/table/Conversacion.tsx';
import type { CampaignView, Message } from '../src/shared/types.ts';

vi.mock('../src/web/store/me.ts', () => ({ useVoice: () => false }));
const estilo = vi.hoisted(() => ({ valor: 'cards' }));
vi.mock('@/lib/dialogue-style', () => ({ useDialogueStyle: () => estilo.valor }));

const vista = {
  id: 'campana-prueba',
  characters: [{ character: { id: 'pj-1', userId: 'u-1', classId: 'guerrero', name: 'Aria', portrait: '/dh/heroe.webp' } }],
  members: [{ userId: 'u-1', characterId: 'pj-1', avatar: '/dh/cuenta.webp', name: 'Lucía' }],
  journal: [{ id: 'pnj-1', kind: 'npc', title: 'Nara', portrait: null, secret: false, text: '', hidden: 'NO MOSTRAR' }],
} as unknown as CampaignView;

function crearMensaje(parcial: Partial<Message>): Message {
  const jugador = parcial.kind !== 'gm';
  return {
    id: 'm-1', kind: 'player', seq: 1, text: '', data: null, at: '',
    userId: jugador ? 'u-1' : null, characterId: jugador ? 'pj-1' : null, ...parcial,
  };
}

function render(mensaje: Message, view: CampaignView = vista): string {
  return renderToStaticMarkup(<MensajeCronica mensaje={mensaje} view={view} />);
}

const contar = (html: string, texto: string): number => html.split(texto).length - 1;

describe('MensajeCronica', () => {
  it('pinta la burbuja del jugador con nombre, foto del personaje antes que el avatar y escapa HTML', () => {
    const html = render(crearMensaje({ text: '<b>Aria</b> ataca & <script>ríe</script>' }));
    expect(html).toContain('session-player');
    expect(html).toContain('session-bubble');
    expect(html).toContain('Aria');
    expect(html).toContain('/dh/heroe.webp');
    expect(html).not.toContain('/dh/cuenta.webp');
    expect(html).toContain('&lt;b&gt;Aria&lt;/b&gt; ataca &amp; &lt;script&gt;ríe&lt;/script&gt;');
    expect(html).not.toContain('<script>ríe</script>');
    expect(html).not.toContain('Nara');
  });

  it('distingue el turno del DJ con las clases de narración', () => {
    const html = render(crearMensaje({ kind: 'gm', text: 'La niebla se cierra.' }));
    expect(html).toContain('session-dm-head');
    expect(html).toContain('session-dm-body');
    expect(html).toContain('narration');
    expect(html).toContain('La niebla se cierra.');
  });

  it('muestra «Entre jugadores» y el texto en apartes', () => {
    const html = render(crearMensaje({ kind: 'aside', text: '¿Tú también lo oyes?' }));
    expect(html).toContain('Entre jugadores');
    expect(html).toContain('session-bubble-ooc');
    expect(html).toContain('¿Tú también lo oyes?');
  });

  it('atribuye el habla del PNJ con inicial sola en un span, nombre en un p y texto una sola vez', () => {
    const html = render(crearMensaje({ kind: 'gm', text: 'Nara dice: “Vuelve mañana.”' }));
    expect(html).toMatch(/<span[^>]*>N<\/span>/);
    expect(html).toMatch(/<p[^>]*>Nara<\/p>/);
    expect(contar(html, 'Vuelve mañana.')).toBe(1);
  });

  it('muestra el retrato del PNJ con el diálogo en raya sin duplicar palabras ni revelar notas privadas', () => {
    const conRetrato = { ...vista, journal: [{ ...vista.journal[0]!, portrait: '/dh/nara.webp' }] };
    const html = render(crearMensaje({ kind: 'gm', text: '—Alto ahí —dice Nara.' }), conRetrato);
    expect(html).toMatch(/<img(?=[^>]*speech-face)[^>]*\/dh\/nara\.webp/);
    expect(contar(html, 'Alto ahí')).toBe(1);
    expect(contar(html, 'dice Nara.')).toBe(1);
    expect(html).not.toContain('NO MOSTRAR');
  });

  it('dos personas que responden lo mismo conservan su orden y su nombre', () => {
    const otra = { ...vista.journal[0]!, id: 'pnj-2', title: 'Tobar' };
    const dos = { ...vista, journal: [...vista.journal, otra] };
    const texto = '—No —dice Nara.\n\nEl viento apaga la vela.\n\n—No —dice Tobar.';
    const html = render(crearMensaje({ kind: 'gm', text: texto }), dos);
    expect(contar(html, '—No')).toBe(2);
    const nombres = [...html.matchAll(/<p[^>]*>(Nara|Tobar)<\/p>/g)].map((x) => x[1]);
    expect(nombres).toEqual(['Nara', 'Tobar']);
    expect(html.indexOf('>Nara</p>')).toBeLessThan(html.indexOf('El viento apaga'));
    expect(html.indexOf('El viento apaga')).toBeLessThan(html.indexOf('>Tobar</p>'));
  });

  it('con «Tal como está escrito» no enmarca a quien habla', () => {
    const mensaje = crearMensaje({ kind: 'gm', text: '—Alto ahí —dice Nara.' });
    expect(render(mensaje)).toMatch(/<p[^>]*>Nara<\/p>/);
    estilo.valor = 'prose';
    try {
      const html = render(mensaje);
      expect(html).not.toMatch(/<p[^>]*>Nara<\/p>/);
      expect(html).toContain('—Alto ahí —dice Nara.');
    } finally {
      estilo.valor = 'cards';
    }
  });

  it('conserva sin atribuir el habla cuando no hay atribución segura', () => {
    const html = render(crearMensaje({ kind: 'gm', text: '—¿Hay alguien?' }));
    expect(html).toContain('—¿Hay alguien?');
    expect(html).not.toContain('Nara');
    expect(html).not.toContain('speech-face');
  });

  it('separa el diálogo en vivo sin confundir incisos con voces ni ofrecer acciones aún', () => {
    const texto = 'Nara se asoma.\n\n—No pases.\n\nEl faro —ya en ruinas— se hunde.';
    const html = renderToStaticMarkup(<Conversacion mesa={repartoDe(vista)} borrador={texto} />);
    expect(html).toMatch(/>Nara<\/p>/);
    expect(html).toContain('stream-caret');
    expect(contar(html, 'No pases.')).toBe(1);
    expect(html).toContain('El faro —ya en ruinas— se hunde.');
    expect(html).not.toContain('session-actions');
  });

  it('no muestra la cara ni el nombre de una ficha secreta', () => {
    const oculta = { ...vista.journal[0]!, title: 'Nara la Bruja', portrait: '/secreto.webp', secret: true };
    const texto = '—Detente —dice Nara.';
    const html = render(crearMensaje({ kind: 'gm', text: texto }), { ...vista, journal: [oculta] });
    expect(html).not.toContain('secreto.webp');
    expect(html).not.toContain('la Bruja');
  });

  it('usa el avatar de la cuenta si falta el retrato y respeta las palabras del jugador', () => {
    const html = render(crearMensaje({ text: 'Nara dice: «Hola».', characterId: null }), { ...vista, characters: [] });
    expect(html).toContain('/dh/cuenta.webp');
    expect(html).toContain('Lucía');
    expect(html).toContain('Nara dice: «Hola».');
    expect(html).not.toContain('eyebrow');
  });
});
