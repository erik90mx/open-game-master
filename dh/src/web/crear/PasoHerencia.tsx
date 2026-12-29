import type { CharacterDraft } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import type { DraftIssue } from '../../engine/build.ts';
import { Plegado, Retrato, Texto } from '../kit/index.ts';
import { retratosDe } from '../store/content.ts';
import { ancestriasOp, comunidadesOp } from './logica.ts';
import { ErrorCampo } from './ui.tsx';

export interface PasoHerenciaProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCambio: (draft: CharacterDraft) => void;
}

export function PasoHerencia({ draft, ix, errores, onCambio }: PasoHerenciaProps) {
  const ascendencia = ix.ancestry(draft.ancestryId);
  const mezcla = draft.ancestryMixId ? ix.ancestry(draft.ancestryMixId) : undefined;
  const comunidad = ix.community(draft.communityId);
  const ascendencias = ancestriasOp(ix);
  const comunidades = comunidadesOp(ix);

  const elegirAncestria = (id: string): void => {
    let mix = draft.ancestryMixId;
    if (mix === id) {
      mix = ascendencias.find((entrada) => entrada.id !== id)?.id ?? null;
    }
    onCambio({
      ...draft,
      ancestryId: id,
      ancestryMixId: mix,
      ancestryName: draft.ancestryName && draft.ancestryName === ascendencia?.name ? '' : draft.ancestryName,
    });
  };

  return (
    <div className="crear__paso">
      <h2>Ascendencia y comunidad</h2>
      <p className="crear__ayuda">
        La ascendencia dice de dónde vienes; la comunidad, cómo creciste. Puedes mezclar dos ascendencias si quieres.
      </p>

      <fieldset className="crear__fieldset">
        <legend className="crear__legend">Ascendencia</legend>
        <div className="crear__ascendencias">
          {ascendencias.map((opcion) => {
            const activa = opcion.id === draft.ancestryId;
            const retrato = retratosDe(opcion.id)[0];
            return (
              <button
                key={opcion.id}
                type="button"
                className={`crear-herencia${activa ? ' crear-herencia--activa' : ''}`}
                aria-pressed={activa}
                onClick={() => elegirAncestria(opcion.id)}
              >
                <Retrato src={retrato} nombre={opcion.name} tam={52} alt="" />
                <span className="crear-herencia__cuerpo">
                  <span className="crear-herencia__nombre">
                    {opcion.name}
                    {opcion.nameEn && opcion.nameEn !== opcion.name ? (
                      <span className="crear-clase__en"> {opcion.nameEn}</span>
                    ) : null}
                  </span>
                  <span className="crear-herencia__frase">{opcion.text}</span>
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <ErrorCampo field="ancestryId" errores={errores} />

      {ascendencia ? (
        <section className="crear__bloque" aria-labelledby="crear-ascendencia-elegida">
          <h3 id="crear-ascendencia-elegida" className="crear__bloque-titulo">
            Rasgos de {ascendencia.name}
          </h3>
          <div className="crear__rasgos-herencia">
            <div className="crear__rasgo-herencia">
              <h4>{ascendencia.first.name}</h4>
              <Texto texto={ascendencia.first.text} />
            </div>
            <div className="crear__rasgo-herencia">
              <h4>{ascendencia.second.name}</h4>
              <Texto texto={ascendencia.second.text} />
            </div>
          </div>
        </section>
      ) : null}

      <Plegado titulo="Mezclar dos ascendencias">
        <div className="crear__mezcla">
          <label className="crear__check">
            <input
              type="checkbox"
              checked={Boolean(draft.ancestryMixId)}
              onChange={(evento) => {
                if (evento.target.checked) {
                  const otra = ascendencias.find((entrada) => entrada.id !== draft.ancestryId)?.id ?? null;
                  onCambio({ ...draft, ancestryMixId: otra });
                } else {
                  onCambio({ ...draft, ancestryMixId: null });
                }
              }}
            />
            <span>Mezclar dos ascendencias</span>
          </label>
          {draft.ancestryMixId ? (
            <>
              <p className="crear__ayuda">
                Tomas el primer rasgo de {ascendencia?.name ?? 'tu ascendencia'} y el segundo de la mezcla.
              </p>
              <div className="crear__ascendencias crear__ascendencias--mezcla">
                {ascendencias
                  .filter((entrada) => entrada.id !== draft.ancestryId)
                  .map((opcion) => {
                    const activa = opcion.id === draft.ancestryMixId;
                    const retrato = retratosDe(opcion.id)[0];
                    return (
                      <button
                        key={opcion.id}
                        type="button"
                        className={`crear-herencia${activa ? ' crear-herencia--activa' : ''}`}
                        aria-pressed={activa}
                        onClick={() => onCambio({ ...draft, ancestryMixId: opcion.id })}
                      >
                        <Retrato src={retrato} nombre={opcion.name} tam={44} alt="" />
                        <span className="crear-herencia__cuerpo">
                          <span className="crear-herencia__nombre">{opcion.name}</span>
                          <span className="crear-herencia__frase">Segundo rasgo: {opcion.second.name}</span>
                        </span>
                      </button>
                    );
                  })}
              </div>
              {mezcla ? (
                <div className="crear__rasgos-herencia">
                  <div className="crear__rasgo-herencia">
                    <h4>{ascendencia?.first.name}</h4>
                    <Texto texto={ascendencia?.first.text ?? ''} />
                  </div>
                  <div className="crear__rasgo-herencia">
                    <h4>{mezcla.second.name}</h4>
                    <Texto texto={mezcla.second.text} />
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <p className="crear__ayuda">Marca la casilla para juntar el primer rasgo de una ascendencia con el segundo de otra.</p>
          )}
          <ErrorCampo field="ancestryMixId" errores={errores} />
        </div>
      </Plegado>

      <fieldset className="crear__fieldset">
        <legend className="crear__legend">Comunidad</legend>
        <div className="crear__comunidades">
          {comunidades.map((opcion) => {
            const activa = opcion.id === draft.communityId;
            return (
              <button
                key={opcion.id}
                type="button"
                className={`crear-comunidad${activa ? ' crear-comunidad--activa' : ''}`}
                aria-pressed={activa}
                onClick={() => onCambio({ ...draft, communityId: opcion.id })}
              >
                <span className="crear-comunidad__nombre">
                  {opcion.name}
                  {opcion.nameEn && opcion.nameEn !== opcion.name ? (
                    <span className="crear-clase__en"> {opcion.nameEn}</span>
                  ) : null}
                </span>
                <span className="crear-comunidad__rasgo">{opcion.feature.name}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <ErrorCampo field="communityId" errores={errores} />
      {comunidad ? (
        <section className="crear__bloque" aria-labelledby="crear-comunidad-elegida">
          <h3 id="crear-comunidad-elegida" className="crear__bloque-titulo">
            {comunidad.name}: {comunidad.feature.name}
          </h3>
          <Texto texto={comunidad.feature.text} />
        </section>
      ) : null}
    </div>
  );
}

export default PasoHerencia;
