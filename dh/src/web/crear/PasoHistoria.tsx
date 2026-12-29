import { useState } from 'react';
import type { CharacterDraft, DamageType } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import type { DraftIssue } from '../../engine/build.ts';
import { Boton, Campo } from '../kit/index.ts';
import { retratosDe } from '../store/content.ts';
import { RetratoEditable } from '../sheet/EditorRetrato.tsx';
import { EJEMPLOS_EXPERIENCIAS, EJEMPLOS_IDENTIDAD } from './logica.ts';
import { primerError } from './ui.tsx';
import { ErrorCampo } from './ui.tsx';

export type BloqueSugerible = 'identidad' | 'experiencias' | 'historia' | 'conexiones' | 'companero';

export interface PasoHistoriaProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCambio: (draft: CharacterDraft) => void;
  onProponer: (campo: BloqueSugerible) => void;
  proponiendo: BloqueSugerible | 'todo' | null;
  mostrarConexiones?: boolean;
}

export function PasoHistoria({
  draft,
  ix,
  errores,
  onCambio,
  onProponer,
  proponiendo,
  mostrarConexiones = false,
}: PasoHistoriaProps) {
  const cls = ix.cls(draft.classId);
  const sub = ix.subclass(draft.subclassId);
  const ocupado = proponiendo !== null;
  const [inicioEjemplos, setInicioEjemplos] = useState(0);
  const [ultimoCampo, setUltimoCampo] = useState<0 | 1>(1);
  const ejemplosVisibles = Array.from(
    { length: 6 },
    (_, indice) => EJEMPLOS_EXPERIENCIAS[(inicioEjemplos + indice) % EJEMPLOS_EXPERIENCIAS.length]!,
  );
  const retratos = [
    ...retratosDe(draft.classId),
    ...retratosDe(draft.ancestryId),
    ...(draft.ancestryMixId ? retratosDe(draft.ancestryMixId) : []),
  ].filter((url, indice, lista) => lista.indexOf(url) === indice);
  const retratoVisible = draft.portrait ?? retratosDe(draft.classId)[0] ?? null;

  const usarEjemplo = (frase: string): void => {
    const experiences: [string, string] = [draft.experiences[0], draft.experiences[1]];
    let indice: 0 | 1;
    if (!experiences[0].trim()) indice = 0;
    else if (!experiences[1].trim()) indice = 1;
    else indice = ultimoCampo;
    experiences[indice] = frase;
    setUltimoCampo(indice);
    onCambio({ ...draft, experiences });
  };

  const cambiarExperiencia = (indice: 0 | 1, valor: string): void => {
    const experiences: [string, string] = [draft.experiences[0], draft.experiences[1]];
    experiences[indice] = valor;
    onCambio({ ...draft, experiences });
  };

  const cambiarFondo = (indice: number, valor: string): void => {
    onCambio({
      ...draft,
      background: draft.background.map((entrada, i) => (i === indice ? { ...entrada, a: valor } : entrada)),
    });
  };

  const cambiarConexion = (indice: number, valor: string): void => {
    onCambio({
      ...draft,
      connections: draft.connections.map((entrada, i) => (i === indice ? { ...entrada, a: valor } : entrada)),
    });
  };

  const cambiarCompanero = (
    campo: 'name' | 'kind' | 'attack' | 'experiences',
    valor: string | [string, string],
  ): void => {
    if (!draft.companion) return;
    onCambio({
      ...draft,
      companion: {
        ...draft.companion,
        [campo]: valor,
      },
    });
  };

  const cambiarTipoCompanero = (tipo: DamageType): void => {
    if (!draft.companion) return;
    onCambio({ ...draft, companion: { ...draft.companion, types: [tipo] } });
  };

  return (
    <div className="crear__paso">
      <h2>Historia</h2>
      <p className="crear__ayuda">
        Dale nombre y voz a tu personaje. Puedes escribir tus propias respuestas o pedir una propuesta en cada
        bloque; las preguntas y conexiones son opcionales.
      </p>

      <section className="crear__bloque" aria-labelledby="crear-identidad-titulo">
        <div className="crear__bloque-cabecera">
          <h3 id="crear-identidad-titulo" className="crear__bloque-titulo">
            Identidad
          </h3>
          <Boton
            variante="secundario"
            onClick={() => onProponer('identidad')}
            busy={proponiendo === 'identidad' ? 'Proponiendo…' : false}
            disabled={ocupado}
          >
            Proponme
          </Boton>
        </div>
        <div className="crear__retrato">
          <RetratoEditable
            nombre={draft.name || 'tu personaje'}
            visible={retratoVisible}
            galeria={retratos}
            tam={72}
            onElegir={(url) => onCambio({ ...draft, portrait: url })}
          />
          <p className="crear__ayuda">Sube una imagen o elige una del juego.</p>
        </div>
        <Campo
          etiqueta="Nombre"
          valor={draft.name}
          onChange={(evento) => onCambio({ ...draft, name: evento.target.value })}
          maxLength={40}
          contador
          required
          error={primerError(errores, 'name')}
          placeholder={EJEMPLOS_IDENTIDAD[0]!.nombre}
          autoComplete="off"
        />
        <Campo
          etiqueta="Pronombres"
          valor={draft.pronouns}
          onChange={(evento) => onCambio({ ...draft, pronouns: evento.target.value })}
          maxLength={60}
          placeholder="ella, él, elle"
          ayuda="Como te llaman y cómo te refieres a ti."
        />
        <Campo
          etiqueta="Aspecto"
          area
          filas={3}
          valor={draft.look}
          onChange={(evento) => onCambio({ ...draft, look: evento.target.value })}
          maxLength={500}
          contador
          ayuda="Cómo te ven a primera vista: ropa, porte, marcas, mirada."
          placeholder={EJEMPLOS_IDENTIDAD[0]!.aspecto}
        />
      </section>

      <section className="crear__bloque" aria-labelledby="crear-experiencias-titulo">
        <div className="crear__bloque-cabecera">
          <h3 id="crear-experiencias-titulo" className="crear__bloque-titulo">
            Experiencias
          </h3>
          <Boton
            variante="secundario"
            onClick={() => onProponer('experiencias')}
            busy={proponiendo === 'experiencias' ? 'Proponiendo…' : false}
            disabled={ocupado}
          >
            Proponme
          </Boton>
        </div>
        <p className="crear__ayuda">Un oficio, un origen o una herida. Vale +2 cuando viene al caso.</p>
        <div onFocusCapture={() => setUltimoCampo(0)}>
          <Campo
            etiqueta="Experiencia 1"
            valor={draft.experiences[0]}
            onChange={(evento) => {
              setUltimoCampo(0);
              cambiarExperiencia(0, evento.target.value);
            }}
            maxLength={60}
            contador
            error={primerError(errores, 'experiences')}
            placeholder={EJEMPLOS_EXPERIENCIAS[0]}
          />
        </div>
        <div onFocusCapture={() => setUltimoCampo(1)}>
          <Campo
            etiqueta="Experiencia 2"
            valor={draft.experiences[1]}
            onChange={(evento) => {
              setUltimoCampo(1);
              cambiarExperiencia(1, evento.target.value);
            }}
            maxLength={60}
            contador
            placeholder={EJEMPLOS_EXPERIENCIAS[1]}
          />
        </div>
        <div className="crear__ejemplos" aria-label="Ejemplos de Experiencias">
          {ejemplosVisibles.map((frase, indice) => (
            <button
              key={`${inicioEjemplos}-${indice}-${frase}`}
              type="button"
              className="crear__chip"
              onClick={() => usarEjemplo(frase)}
            >
              {frase}
            </button>
          ))}
        </div>
        <Boton
          variante="secundario"
          onClick={() =>
            setInicioEjemplos((actual) => (actual + 6) % EJEMPLOS_EXPERIENCIAS.length)
          }
        >
          Ver otras
        </Boton>
        <ErrorCampo field="experiences" errores={errores} />
      </section>

      <section className="crear__bloque" aria-labelledby="crear-preguntas-titulo">
        <div className="crear__bloque-cabecera">
          <h3 id="crear-preguntas-titulo" className="crear__bloque-titulo">
            Preguntas de {cls?.name ?? 'tu clase'}
          </h3>
          <Boton
            variante="secundario"
            onClick={() => onProponer('historia')}
            busy={proponiendo === 'historia' ? 'Proponiendo…' : false}
            disabled={ocupado}
          >
            Proponme
          </Boton>
        </div>
        <p className="crear__ayuda">Opcionales. Responderlas ayuda a que tu personaje tenga raíces en la historia.</p>
        {draft.background.map((entrada, indice) => (
          <Campo
            key={`${entrada.q}-${indice}`}
            etiqueta={entrada.q}
            area
            filas={2}
            valor={entrada.a}
            onChange={(evento) => cambiarFondo(indice, evento.target.value)}
            maxLength={500}
          />
        ))}
      </section>

      {mostrarConexiones ? (
        <section className="crear__bloque" aria-labelledby="crear-conexiones-titulo">
          <div className="crear__bloque-cabecera">
            <h3 id="crear-conexiones-titulo" className="crear__bloque-titulo">
              Conexiones con el grupo
            </h3>
            <Boton
              variante="secundario"
              onClick={() => onProponer('conexiones')}
              busy={proponiendo === 'conexiones' ? 'Proponiendo…' : false}
              disabled={ocupado}
            >
              Proponme
            </Boton>
          </div>
          <p className="crear__ayuda">Opcionales. Son hilos que el grupo puede tirar cuando la mesa se ponga difícil.</p>
          {draft.connections.map((entrada, indice) => (
            <Campo
              key={`${entrada.q}-${indice}`}
              etiqueta={entrada.q}
              area
              filas={2}
              valor={entrada.a}
              onChange={(evento) => cambiarConexion(indice, evento.target.value)}
              maxLength={500}
            />
          ))}
        </section>
      ) : null}

      {draft.companion && sub ? (
        <section className="crear__bloque" aria-labelledby="crear-companero-titulo">
          <div className="crear__bloque-cabecera">
            <h3 id="crear-companero-titulo" className="crear__bloque-titulo">
              Tu compañero
            </h3>
            <Boton
              variante="secundario"
              onClick={() => onProponer('companero')}
              busy={proponiendo === 'companero' ? 'Proponiendo…' : false}
              disabled={ocupado}
            >
              Proponme
            </Boton>
          </div>
          <p className="crear__ayuda">{sub.name} te da un compañero animal que pelea y rastrea a tu lado.</p>
          <Campo
            etiqueta="Nombre del compañero"
            valor={draft.companion.name}
            onChange={(evento) => cambiarCompanero('name', evento.target.value)}
            maxLength={60}
          />
          <Campo
            etiqueta="Qué es"
            valor={draft.companion.kind}
            onChange={(evento) => cambiarCompanero('kind', evento.target.value)}
            maxLength={60}
            placeholder="Lobo gris de pelaje espeso"
          />
          <Campo
            etiqueta="Cómo ataca"
            area
            filas={2}
            valor={draft.companion.attack}
            onChange={(evento) => cambiarCompanero('attack', evento.target.value)}
            maxLength={500}
            placeholder="Muerde las piernas de quien se acerque demasiado."
          />
          <fieldset className="crear__fieldset">
            <legend className="crear__legend">Tipo de daño</legend>
            <div className="crear__ejemplos">
              <button
                type="button"
                className={`crear__chip${draft.companion.types.includes('physical') ? ' crear__chip--activo' : ''}`}
                aria-pressed={draft.companion.types.includes('physical')}
                onClick={() => cambiarTipoCompanero('physical')}
              >
                Físico
              </button>
              <button
                type="button"
                className={`crear__chip${draft.companion.types.includes('magical') ? ' crear__chip--activo' : ''}`}
                aria-pressed={draft.companion.types.includes('magical')}
                onClick={() => cambiarTipoCompanero('magical')}
              >
                Mágico
              </button>
            </div>
          </fieldset>
          <Campo
            etiqueta="Experiencia del compañero 1"
            valor={draft.companion.experiences[0]}
            onChange={(evento) =>
              cambiarCompanero('experiences', [evento.target.value, draft.companion!.experiences[1]])
            }
            maxLength={60}
          />
          <Campo
            etiqueta="Experiencia del compañero 2"
            valor={draft.companion.experiences[1]}
            onChange={(evento) =>
              cambiarCompanero('experiences', [draft.companion!.experiences[0], evento.target.value])
            }
            maxLength={60}
          />
        </section>
      ) : null}
    </div>
  );
}

export default PasoHistoria;
