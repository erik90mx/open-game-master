import type { CharacterDraft } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import type { DraftIssue } from '../../engine/build.ts';
import {
  armaPrincipalOp,
  armaSecundariaOp,
  armadurasOp,
  equipoSugeridoDeClase,
  objetosClaseOp,
  objetosFijos,
  pocionesOp,
  textoArma,
  textoArmadura,
  textoItem,
} from './logica.ts';
import { ErrorCampo } from './ui.tsx';

export interface PasoEquipoProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCambio: (draft: CharacterDraft) => void;
}

export function PasoEquipo({ draft, ix, errores, onCambio }: PasoEquipoProps) {
  const cls = ix.cls(draft.classId);
  const sub = ix.subclass(draft.subclassId);
  const primarias = armaPrincipalOp(ix, draft.subclassId);
  const secundarias = armaSecundariaOp(ix, draft.subclassId, draft.primaryId);
  const armaduras = armadurasOp(ix);
  const armadura = draft.armorId ? ix.armor(draft.armorId) : undefined;
  const principal = draft.primaryId ? ix.weapon(draft.primaryId) : undefined;
  const pociones = pocionesOp(ix, cls);
  const objetosClase = objetosClaseOp(ix, cls);
  const fijos = objetosFijos(ix, cls);
  const sugerido = equipoSugeridoDeClase(cls, ix);
  const primariaSugerida = sugerido.primaryId ? primarias.filter((weapon) => weapon.id === sugerido.primaryId) : [];
  const primariasResto = primarias.filter((weapon) => weapon.id !== sugerido.primaryId);
  const fisicas = primariasResto.filter((weapon) => !(weapon.types ?? []).includes('magical'));
  const magicas = primariasResto.filter((weapon) => (weapon.types ?? []).includes('magical'));
  const secundariaSugerida = sugerido.secondaryId ? secundarias.filter((weapon) => weapon.id === sugerido.secondaryId) : [];
  const secundariasResto = secundarias.filter((weapon) => weapon.id !== sugerido.secondaryId);
  const armaduraSugerida = sugerido.armorId ? armaduras.filter((opcion) => opcion.id === sugerido.armorId) : [];
  const armadurasResto = armaduras.filter((opcion) => opcion.id !== sugerido.armorId);

  const botonesArma = (lista: typeof primarias, prefijo: string) =>
    lista.map((weapon) => {
      const activa = draft.primaryId === weapon.id;
      return (
        <button
          key={`${prefijo}-${weapon.id}`}
          type="button"
          className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
          aria-pressed={activa}
          onClick={() =>
            onCambio({
              ...draft,
              primaryId: weapon.id,
              secondaryId: weapon.hands === 2 ? null : draft.secondaryId,
            })
          }
        >
          <span className="crear-equipo__nombre">{weapon.name}</span>
          <span className="crear-equipo__detalle">{textoArma(weapon)}</span>
        </button>
      );
    });

  return (
    <div className="crear__paso">
      <h2>Equipo</h2>
      <p className="crear__ayuda">
        Empiezas con armas y armadura de rango 1. Cada número importa: aquí se explica qué hace y cuánto marca.
      </p>

      <fieldset className="crear__fieldset">
        <legend className="crear__legend">Arma principal</legend>
        <p className="crear__ayuda">
          {sub?.cast
            ? `Tu subclase usa ${sub.cast ? 'un rasgo de lanzamiento' : ''}, así que puedes elegir armas físicas o mágicas.`
            : 'Tu subclase no tiene rasgo de lanzamiento: elige un arma física.'}
        </p>
        {primariaSugerida.length > 0 ? (
          <>
            <h3 className="crear__sublegend">Sugerido para tu clase</h3>
            <div className="crear__equipo-lista">{botonesArma(primariaSugerida, 'sugerida')}</div>
          </>
        ) : null}
        {fisicas.length > 0 ? (
          <>
            <h3 className="crear__sublegend">{primariaSugerida.length > 0 ? 'Otras físicas' : 'Físicas'}</h3>
            <div className="crear__equipo-lista">{botonesArma(fisicas, 'fisica')}</div>
          </>
        ) : null}
        {magicas.length > 0 ? (
          <>
            <h3 className="crear__sublegend">{primariaSugerida.length > 0 ? 'Otras mágicas' : 'Mágicas'}</h3>
            <div className="crear__equipo-lista">{botonesArma(magicas, 'magica')}</div>
          </>
        ) : null}
        {principal ? (
          <p className="crear__explicacion">
            {principal.name}: {textoArma(principal)}.
          </p>
        ) : null}
        <ErrorCampo field="primaryId" errores={errores} />
      </fieldset>

      <fieldset className="crear__fieldset">
        <legend className="crear__legend">Arma secundaria</legend>
        {principal && principal.hands === 2 ? (
          <p className="crear__ayuda">Tu arma principal ocupa las dos manos; no queda mano para una secundaria.</p>
        ) : (
          <>
            <p className="crear__ayuda">Si te queda mano, puedes llevar una secundaria de rango 1 o dejarla vacía.</p>
            {secundariaSugerida.length > 0 ? (
              <>
                <h3 className="crear__sublegend">Sugerido para tu clase</h3>
                <div className="crear__equipo-lista">
                  {secundariaSugerida.map((weapon) => {
                    const activa = draft.secondaryId === weapon.id;
                    return (
                      <button
                        key={`sec-sugerida-${weapon.id}`}
                        type="button"
                        className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
                        aria-pressed={activa}
                        onClick={() => onCambio({ ...draft, secondaryId: weapon.id })}
                      >
                        <span className="crear-equipo__nombre">{weapon.name}</span>
                        <span className="crear-equipo__detalle">{textoArma(weapon)}</span>
                      </button>
                    );
                  })}
                </div>
                <h3 className="crear__sublegend">Otras opciones</h3>
              </>
            ) : null}
            <div className="crear__equipo-lista">
              <button
                type="button"
                className={`crear-equipo__opcion${draft.secondaryId === null ? ' crear-equipo__opcion--activa' : ''}`}
                aria-pressed={draft.secondaryId === null}
                onClick={() => onCambio({ ...draft, secondaryId: null })}
              >
                <span className="crear-equipo__nombre">Sin arma secundaria</span>
                <span className="crear-equipo__detalle">Libera la mano para lo que haga falta.</span>
              </button>
              {secundariasResto.map((weapon) => {
                const activa = draft.secondaryId === weapon.id;
                return (
                  <button
                    key={`sec-${weapon.id}`}
                    type="button"
                    className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
                    aria-pressed={activa}
                    onClick={() => onCambio({ ...draft, secondaryId: weapon.id })}
                  >
                    <span className="crear-equipo__nombre">{weapon.name}</span>
                    <span className="crear-equipo__detalle">{textoArma(weapon)}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <ErrorCampo field="secondaryId" errores={errores} />
      </fieldset>

      <fieldset className="crear__fieldset">
        <legend className="crear__legend">Armadura</legend>
        {armaduraSugerida.length > 0 ? (
          <>
            <h3 className="crear__sublegend">Sugerido para tu clase</h3>
            <div className="crear__equipo-lista">
              {armaduraSugerida.map((opcion) => {
                const activa = draft.armorId === opcion.id;
                return (
                  <button
                    key={`armadura-sugerida-${opcion.id}`}
                    type="button"
                    className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
                    aria-pressed={activa}
                    onClick={() => onCambio({ ...draft, armorId: opcion.id })}
                  >
                    <span className="crear-equipo__nombre">
                      {opcion.name}
                      <span className="crear-clase__en"> {opcion.nameEn}</span>
                    </span>
                    <span className="crear-equipo__detalle">{textoArmadura(opcion, 1)}</span>
                  </button>
                );
              })}
            </div>
            {armadurasResto.length > 0 ? <h3 className="crear__sublegend">Otras armaduras</h3> : null}
          </>
        ) : null}
        <div className="crear__equipo-lista">
          {armadurasResto.map((opcion) => {
            const activa = draft.armorId === opcion.id;
            return (
              <button
                key={opcion.id}
                type="button"
                className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
                aria-pressed={activa}
                onClick={() => onCambio({ ...draft, armorId: opcion.id })}
              >
                <span className="crear-equipo__nombre">
                  {opcion.name}
                  <span className="crear-clase__en"> {opcion.nameEn}</span>
                </span>
                <span className="crear-equipo__detalle">{textoArmadura(opcion, 1)}</span>
              </button>
            );
          })}
        </div>
        {armadura ? (
          <p className="crear__explicacion">
            {armadura.name}: {textoArmadura(armadura, 1)}
          </p>
        ) : null}
        <ErrorCampo field="armorId" errores={errores} />
      </fieldset>

      <section className="crear__bloque" aria-labelledby="crear-objetos-titulo">
        <h2 id="crear-objetos-titulo" className="crear__bloque-titulo">
          Objetos
        </h2>
        {fijos.length > 0 ? (
          <>
            <h3 className="crear__sublegend">Siempre llevas</h3>
            <ul className="crear__objetos-fijos">
              {fijos.map((item) => (
                <li key={item.id}>
                  <strong>{item.name}</strong>
                  {textoItem(item) ? <span> {textoItem(item)}</span> : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <fieldset className="crear__fieldset">
          <legend className="crear__legend">Poción</legend>
          <div className="crear__equipo-lista">
            {pociones.map((item) => {
              const activa = draft.potionId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
                  aria-pressed={activa}
                  onClick={() => onCambio({ ...draft, potionId: item.id })}
                >
                  <span className="crear-equipo__nombre">{item.name}</span>
                  {textoItem(item) ? <span className="crear-equipo__detalle">{textoItem(item)}</span> : null}
                </button>
              );
            })}
          </div>
          <ErrorCampo field="potionId" errores={errores} />
        </fieldset>

        <fieldset className="crear__fieldset">
          <legend className="crear__legend">Objeto de clase</legend>
          <div className="crear__equipo-lista">
            {objetosClase.map((item) => {
              const activa = draft.classItemId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`crear-equipo__opcion${activa ? ' crear-equipo__opcion--activa' : ''}`}
                  aria-pressed={activa}
                  onClick={() => onCambio({ ...draft, classItemId: item.id })}
                >
                  <span className="crear-equipo__nombre">{item.name}</span>
                  {textoItem(item) ? <span className="crear-equipo__detalle">{textoItem(item)}</span> : null}
                </button>
              );
            })}
          </div>
          <ErrorCampo field="classItemId" errores={errores} />
        </fieldset>
      </section>

    </div>
  );
}

export default PasoEquipo;
