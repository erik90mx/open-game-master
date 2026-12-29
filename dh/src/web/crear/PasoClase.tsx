import type { CSSProperties } from 'react';
import type { CharacterDraft } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import type { DraftIssue } from '../../engine/build.ts';
import { Sparkles } from 'lucide-react';
import { Boton, Retrato, Texto } from '../kit/index.ts';
import { retratosDe } from '../store/content.ts';
import { COLOR_DOMINIO, ICONO_DOMINIO, NOMBRE_DOMINIO, NOMBRE_RASGO } from '../labels.ts';
import { borradorConClase, borradorConSubclase } from './logica.ts';
import { ErrorCampo } from './ui.tsx';

export interface PasoClaseProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCambio: (draft: CharacterDraft) => void;
  onHazloPorMi: () => void;
  haciendo: boolean;
}

export function PasoClase({ draft, ix, errores, onCambio, onHazloPorMi, haciendo }: PasoClaseProps) {
  const cls = ix.cls(draft.classId);
  const sub = ix.subclass(draft.subclassId);
  const subclases = cls ? cls.subclasses.map((id) => ix.subclass(id)).filter(Boolean) : [];

  return (
    <div className="crear__paso">
      <div className="crear__paso-cabecera">
        <div>
          <h2>Clase</h2>
          <p className="crear__ayuda">
            Elige el oficio que da forma a tu personaje. Cada clase trae sus dominios, su subclase y su equipo sugerido.
          </p>
        </div>
        <Boton
          variante="secundario"
          onClick={onHazloPorMi}
          busy={haciendo ? 'Pensando…' : false}
          disabled={haciendo}
          icono={<Sparkles size={20} strokeWidth={1.75} aria-hidden="true" />}
        >
          Hazlo por mí
        </Boton>
      </div>

      <fieldset className="crear__fieldset">
        <legend className="sr-only">Clase</legend>
        <div className="crear__clases">
          {ix.pack.classes.map((clase) => {
            const activa = clase.id === draft.classId;
            const retrato = retratosDe(clase.id)[0];
            return (
              <button
                key={clase.id}
                type="button"
                className={`crear-clase${activa ? ' crear-clase--activa' : ''}`}
                aria-pressed={activa}
                onClick={() => {
                  if (!activa) onCambio(borradorConClase(draft, clase.id, ix));
                }}
              >
                <span className="crear-clase__retrato">
                  <Retrato src={retrato} nombre={clase.name} tam={56} alt="" />
                </span>
                <span className="crear-clase__cuerpo">
                  <span className="crear-clase__nombre">
                    {clase.name}
                    {clase.nameEn && clase.nameEn !== clase.name ? (
                      <span className="crear-clase__en"> {clase.nameEn}</span>
                    ) : null}
                  </span>
                  <span className="crear-clase__dominios">
                    {clase.domains.map((domain) => {
                      const DIcon = ICONO_DOMINIO[domain];
                      return (
                        <span
                          key={domain}
                          className="crear-clase__dominio"
                          style={{ '--dominio-color': COLOR_DOMINIO[domain] } as CSSProperties}
                        >
                          <DIcon size={16} strokeWidth={1.75} aria-hidden="true" />
                          {NOMBRE_DOMINIO[domain]}
                        </span>
                      );
                    })}
                  </span>
                  <span className="crear-clase__frase">{clase.text}</span>
                </span>
                {activa ? <span className="sr-only">Elegida</span> : null}
              </button>
            );
          })}
        </div>
      </fieldset>
      <ErrorCampo field="classId" errores={errores} />

      {cls ? (
        <section className="crear__bloque" aria-labelledby="crear-subclase-titulo">
          <h3 id="crear-subclase-titulo" className="crear__bloque-titulo">
            Subclase de {cls.name}
          </h3>
          <div className="crear__subclases">
            {subclases.map((opcion) => {
              if (!opcion) return null;
              const activa = opcion.id === draft.subclassId;
              return (
                <div key={opcion.id} className={`crear-subclase${activa ? ' crear-subclase--activa' : ''}`}>
                  <button
                    type="button"
                    className="crear-subclase__elegir"
                    aria-pressed={activa}
                    onClick={() => {
                      if (!activa) onCambio(borradorConSubclase(draft, opcion.id, ix));
                    }}
                  >
                    <span className="crear-subclase__nombre">
                      {opcion.name}
                      {opcion.nameEn && opcion.nameEn !== opcion.name ? (
                        <span className="crear-clase__en"> {opcion.nameEn}</span>
                      ) : null}
                    </span>
                    <span className="crear-subclase__estado">{activa ? 'Elegida' : 'Elegir'}</span>
                  </button>
                  <p className="crear-subclase__frase">{opcion.text}</p>
                  {opcion.cast ? (
                    <p className="crear__ayuda">Rasgo de lanzamiento: {NOMBRE_RASGO[opcion.cast]}.</p>
                  ) : null}
                  <div className="crear-subclase__rasgos">
                    {opcion.foundation.map((feature) => (
                      <div key={feature.id} className="crear-subclase__rasgo">
                        <h4>{feature.name}</h4>
                        <Texto texto={feature.text} />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <ErrorCampo field="subclassId" errores={errores} />
          {sub ? <p className="crear__ayuda">Subclase elegida: {sub.name}.</p> : null}
        </section>
      ) : null}
    </div>
  );
}

export default PasoClase;
