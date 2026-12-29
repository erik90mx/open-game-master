import type { CharacterDraft } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import type { DraftIssue } from '../../engine/build.ts';
import { sheetOf } from '../../engine/sheet.ts';
import { Boton } from '../kit/index.ts';
import { retratosDe } from '../store/content.ts';
import { DOMINIOS, NOMBRE_RASGO } from '../labels.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { enLista } from '../../idiomas/texto.ts';
import { traduceSheet } from '../store/traduce.ts';
import { firmar, textoDesglose } from '../sheet/partes.ts';
import { RetratoEditable } from '../sheet/EditorRetrato.tsx';
import { personajeDeBorrador } from './logica.ts';

export interface ResumenPersonajeProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCrear: () => void;
  creando: boolean;
  onCambio?: (draft: CharacterDraft) => void;
  mostrarCrear?: boolean;
}

export function ResumenPersonaje({
  draft,
  ix,
  errores,
  onCrear,
  creando,
  onCambio,
  mostrarCrear = true,
}: ResumenPersonajeProps) {
  const personaje = personajeDeBorrador(draft, ix);
  let hoja: ReturnType<typeof sheetOf> | null = null;
  if (personaje) {
    try {
      hoja = traduceSheet(sheetOf(personaje, ix));
    } catch {
      hoja = null;
    }
  }
  const cls = ix.cls(draft.classId);
  const sub = ix.subclass(draft.subclassId);
  const arma = draft.primaryId ? ix.weapon(draft.primaryId) : undefined;
  const secundaria = draft.secondaryId ? ix.weapon(draft.secondaryId) : undefined;
  const armadura = draft.armorId ? ix.armor(draft.armorId) : undefined;
  const cartas = [...draft.cardIds, ...(draft.extraCardId ? [draft.extraCardId] : [])]
    .map((id) => ix.card(id)?.name)
    .filter((nombre): nombre is string => Boolean(nombre));
  const retratos = [
    ...retratosDe(draft.classId),
    ...retratosDe(draft.ancestryId),
    ...(draft.ancestryMixId ? retratosDe(draft.ancestryMixId) : []),
  ].filter((url, indice, lista) => lista.indexOf(url) === indice);
  const retratoVisible = draft.portrait ?? retratosDe(draft.classId)[0] ?? null;

  return (
    <section className="crear-resumen" aria-labelledby="crear-resumen-titulo">
      <h2 id="crear-resumen-titulo">Resumen</h2>
      <div className="crear-resumen__cabecera">
        <RetratoEditable
          nombre={draft.name || 'tu personaje'}
          visible={retratoVisible}
          galeria={retratos}
          tam={64}
          onElegir={(url) => {
            onCambio?.({ ...draft, portrait: url });
          }}
        />
        <div className="crear-resumen__identidad">
          <h3>{draft.name || 'Sin nombre'}</h3>
          <p>
            {cls?.name ?? 'Sin clase'}
            {sub ? `, ${sub.name}` : ''}, nivel 1
          </p>
          {cls ? (
            <p className="crear-resumen__dominios">
              Dominios: {enLista(cls.domains.map((domain) => DOMINIOS[domain].nombre), IDIOMA)}
            </p>
          ) : null}
        </div>
      </div>

      {hoja ? (
        <>
          <dl className="crear-resumen__stats">
            <div>
              <dt>Evasión</dt>
              <dd>
                {hoja.evasion}
                <span>{textoDesglose(hoja.breakdown.evasion)}</span>
              </dd>
            </div>
            <div>
              <dt>PV</dt>
              <dd>
                {hoja.hpMax}
                <span>{textoDesglose(hoja.breakdown.hpMax)}</span>
              </dd>
            </div>
            <div>
              <dt>Estrés</dt>
              <dd>
                {hoja.stressMax}
                <span>{textoDesglose(hoja.breakdown.stressMax)}</span>
              </dd>
            </div>
            <div>
              <dt>Esperanza</dt>
              <dd>
                {hoja.hopeMax}
                <span>Empieza con 2</span>
              </dd>
            </div>
            <div>
              <dt>Armadura</dt>
              <dd>
                {hoja.armorMax}
                <span>{textoDesglose(hoja.breakdown.armorMax)}</span>
              </dd>
            </div>
            <div>
              <dt>Umbrales</dt>
              <dd>
                {hoja.major} y {hoja.severe}
                <span>
                  {textoDesglose(hoja.breakdown.major)}; {textoDesglose(hoja.breakdown.severe)}
                </span>
              </dd>
            </div>
          </dl>

          <dl className="crear-resumen__rasgos">
            {(['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const).map((trait) => (
              <div key={trait}>
                <dt>{NOMBRE_RASGO[trait]}</dt>
                <dd>{firmar(hoja.traits[trait] ?? draft.traits[trait] ?? 0)}</dd>
              </div>
            ))}
          </dl>

          <div className="crear-resumen__bloque">
            <h4>Ataques</h4>
            <ul>
              {hoja.attacks.map((attack) => (
                <li key={`${attack.slot}-${attack.id}`}>
                  {attack.name}: {attack.damageText} ({attack.parts.map((part) => `${part.label} ${firmar(part.value)}`).join(', ')})
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : null}

      <div className="crear-resumen__bloque">
        <h4>Equipo</h4>
        <p>
          {arma ? arma.name : 'Sin arma principal'}
          {secundaria ? `, ${secundaria.name}` : ''}
          {armadura ? `; ${armadura.name}` : '; sin armadura'}.
        </p>
      </div>

      <div className="crear-resumen__bloque">
        <h4>Cartas</h4>
        <p>{cartas.length > 0 ? cartas.join(', ') : 'Sin cartas elegidas.'}</p>
      </div>

      <div className="crear-resumen__bloque">
        <h4>Historia</h4>
        <p>
          {draft.experiences[0] || 'Sin Experiencia'}, {draft.experiences[1] || 'Sin Experiencia'}.
        </p>
        {draft.look ? <p className="crear-resumen__nota">{draft.look}</p> : null}
      </div>

      {errores.length > 0 ? (
        <p className="crear-resumen__error" role="status">
          {errores.length === 1 ? 'Falta 1 cosa por revisar.' : `Faltan ${errores.length} cosas por revisar.`} {errores[0]!.message}
        </p>
      ) : null}

      {mostrarCrear ? (
        <Boton variante="principal" onClick={onCrear} busy={creando ? 'Creando…' : false} disabled={!hoja || creando}>
          Crear personaje
        </Boton>
      ) : null}
    </section>
  );
}

export default ResumenPersonaje;
