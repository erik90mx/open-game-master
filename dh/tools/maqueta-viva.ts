// Partida de muestra con todo lleno: región, gente, misiones, capítulos, notas y chat.
// La arma con las mismas funciones que usa el DJ, para que enseñe lo que de verdad sale.
import { closeChapter, newScene, note } from '../src/engine/gm-moves.ts';
import type { NewSceneInput, NoteInput } from '../src/engine/gm-moves.ts';
import type { Game } from '../src/engine/game.ts';
import { RUTA_MOTOR } from '../src/shared/ruta.ts';

const INICIO = Date.now() - 4 * 24 * 60 * 60 * 1000;
const MEDIA_HORA = 30 * 60 * 1000;

type Paso =
  | { escena: NewSceneInput }
  | { nota: NoteInput }
  | { cierra: { summary: string; moments: string[]; nextTitle: string } };

const PASOS: Paso[] = [
  { escena: { title: 'Llegada con lluvia', place: 'Hollowmere', text: 'Un puerto de casas de sal, con todas las ventanas tapiadas del lado del mar.' } },
  { nota: { kind: 'npc', title: 'Tobías Ruin', role: 'contramaestre del muelle', text: 'Cobra por callar y cobra más por hablar. Le falta el dedo con el que firmó.', state: 'Desconfiado', inside: 'Hollowmere', bond: { tier: 'recelo', why: 'Kael le regateó delante de todos.', with: ['Kael'] } } },
  { nota: { kind: 'place', title: 'El muelle viejo', text: 'Tablones negros y una campana sin badajo. De noche suena igual.', inside: 'Hollowmere' } },
  { nota: { kind: 'place', title: 'La Red Rota', text: 'La única posada abierta. Sirven caldo de alga y rumores.', inside: 'Hollowmere' } },
  { nota: { kind: 'npc', title: 'Ilda Cobre', role: 'herrera, dueña de la única fragua', text: 'Arregla armas a cambio de historias. Su hijo salió a pescar hace nueve días.', state: 'Amable', inside: 'Hollowmere', bond: { tier: 'cordial', why: 'Le prometieron buscar a su hijo.' } } },
  { nota: { kind: 'quest', title: 'El hijo de la herrera', text: 'Nico salió a pescar y su barca volvió sola.', state: 'open', goals: ['Encontrar la barca', 'Hablar con Tobías', 'Seguir las luces del agua'], doneGoals: ['Encontrar la barca'] } },
  { nota: { kind: 'fact', title: 'Las luces responden', text: 'Cada vez que el faro gime, una luz bajo el agua contesta desde el norte.' } },
  { escena: { title: 'El faro que gime', place: 'El faro de Hollowmere', text: 'La torre se inclina hacia el mar como si escuchara.', direction: 'norte', distance: 'cerca' } },
  { nota: { kind: 'npc', title: 'Maren Dusk', role: 'farera de Hollowmere', text: 'Dice que el faro tiene memoria y que no le gusta que lo despierten.', hidden: 'Firmó el pacto con la marea.', state: 'Cautelosa', bond: { tier: 'recelo', why: 'Entraron sin avisar.' } } },
  { cierra: { summary: 'El grupo llegó a Hollowmere buscando un faro que solo aparece con la marea alta. Encontró la barca vacía de Nico y subió a la torre, donde la farera los dejó pasar a cambio de su silencio.', moments: ['Kael regateó con Tobías y perdió un amigo.', 'Bria leyó las runas de la barca vacía.', 'Maren abrió la puerta del faro con la mano quemada.'], nextTitle: 'Bosque de sal' } },
  { escena: { title: 'Árboles blancos', place: 'Bosque de Sal', text: 'Los troncos crujen como hielo y las hojas saben a mar.', direction: 'este', distance: 'unas horas' } },
  { nota: { kind: 'npc', title: 'Vasco Ledo', role: 'cazador de caracolas', text: 'Vive de lo que la marea olvida. Conoce una entrada bajo la cantera.', state: 'Entusiasta', bond: { tier: 'amistad', why: 'Bria lo sacó de una trampa de sal.', with: ['Bria'] } } },
  { nota: { kind: 'place', title: 'Cantera Vieja', text: 'Vasco jura que la marea entra por ahí, aunque el mar queda lejos.', direction: 'sureste', distance: 'medio día' } },
  { nota: { kind: 'place', title: 'Puerto Ceniza', text: 'De ahí zarpó el último barco que vio la luz del faro.', direction: 'oeste', distance: 'varios días' } },
  { nota: { kind: 'quest', title: 'Una brújula para Vasco', text: 'La perdió entre las raíces del árbol más viejo.', state: 'done', goals: ['Hallar el árbol más viejo', 'Devolver la brújula'], doneGoals: ['Hallar el árbol más viejo', 'Devolver la brújula'] } },
  { nota: { kind: 'fact', title: 'La sal guarda voces', text: 'Quien duerme en el bosque oye a los ahogados decir su nombre.', knownBy: 'Bria' } },
  { cierra: { summary: 'En el Bosque de Sal hallaron a Vasco colgado de una trampa. A cambio de su brújula les contó de la cantera por la que entra la marea.', moments: ['Bria cortó la cuerda antes de preguntar quién era.', 'Kael oyó su nombre dicho por la sal.'], nextTitle: 'La marea que sube' } },
  { escena: { title: 'Agua donde no hay mar', place: 'Cantera Vieja', text: 'El fondo de la cantera está inundado y el agua sube con el gemido del faro.', image: null } },
  { nota: { kind: 'npc', title: 'Maren Dusk', state: 'Asustada', bond: { tier: 'cordial', why: 'Kael guardó su secreto ante el pueblo.', with: ['Kael'] } } },
  { nota: { kind: 'npc', title: 'La voz del fondo', role: 'algo que habla con la marea', text: 'Repite lo que uno está por decir.', state: 'Hambrienta', bond: { tier: 'hostilidad', why: 'Le quitaron la luz que cuidaba.' } } },
  { nota: { kind: 'quest', title: 'Llegar al fondo antes de la marea', text: 'Con cada gemido del faro, el agua sube un escalón.', state: 'open', goals: ['Bajar por la rampa inundada', 'Encontrar a Nico', 'Apagar la segunda luz'] } },
  { nota: { kind: 'quest', title: 'Convencer a Tobías', text: 'Prometió un bote. Se fue con el dinero.', state: 'failed' } },
  { nota: { kind: 'fact', title: 'El pacto de la farera', text: 'Maren cambió su nombre por una luz que nunca se apaga.', secret: true } },
];

/** Escribe la historia paso a paso, media hora entre uno y otro. */
export function llenarHistoria(g: Game): void {
  let pasos = 0;
  const cuando = (): string => new Date(INICIO + pasos * MEDIA_HORA).toISOString();
  for (const paso of PASOS) {
    pasos += 1;
    const conocidas = new Set(g.c.journal.map((entrada) => entrada.id));
    if ('escena' in paso) newScene(g, paso.escena);
    else if ('nota' in paso) note(g, paso.nota);
    else closeChapter(g, paso.cierra);
    for (const entrada of g.c.journal) if (!conocidas.has(entrada.id)) entrada.createdAt = cuando();
    const cerrado = g.c.chapters?.at(-1);
    if ('cierra' in paso && cerrado) cerrado.closedAt = cuando();
  }
}

type Pide = (ruta: string, como: 'ana' | 'beto', cuerpo: unknown) => Promise<Response>;

/** Notas y chat por las rutas de verdad, con quien los escribe. */
export async function llenarMesa(campaignId: string, pide: Pide): Promise<void> {
  const base = `${RUTA_MOTOR}/campaigns/${campaignId}`;
  const manda = async (ruta: string, como: 'ana' | 'beto', cuerpo: unknown): Promise<Response> => {
    const respuesta = await pide(`${base}${ruta}`, como, cuerpo);
    if (!respuesta.ok) throw new Error(`${ruta}: ${respuesta.status} ${await respuesta.text()}`);
    return respuesta;
  };
  await manda('/notes', 'ana', { visibility: 'public', title: 'Cómo hablamos con Maren', body: 'Sin mencionar el incendio. Kael lleva la voz; Bria vigila la escalera.' });
  await manda('/notes', 'ana', { visibility: 'private', title: 'Sospecha', body: 'Creo que Maren es la que apaga la luz. No lo digo todavía.' });
  await manda('/notes', 'beto', { visibility: 'public', title: 'Botín repartido', body: 'La linterna es de Bria, la cuerda larga de Kael, el catalejo del grupo.' });
  const hilo = (await (await manda('/side-chat', 'beto', { kind: 'dm', memberUserIds: ['ana'] })).json()) as { thread?: { id?: string }; id?: string };
  const id = hilo.thread?.id ?? hilo.id;
  if (!id) throw new Error('El chat de muestra no se abrió.');
  await manda(`/side-chat/${id}/messages`, 'beto', { content: '¿Jugamos el jueves o lo pasamos al sábado?' });
  await manda(`/side-chat/${id}/messages`, 'ana', { content: 'Jueves. Llevo yo la cena.' });
  await manda(`/side-chat/${id}/messages`, 'beto', { content: 'Va. Y no le digas a nadie que Bria le tiene miedo al agua.' });
}
