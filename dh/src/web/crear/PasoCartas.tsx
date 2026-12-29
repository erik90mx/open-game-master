import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { CardDef, CharacterDraft } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { grantsCard } from '../../engine/build.ts';
import type { DraftIssue } from '../../engine/build.ts';
import { Boton, Carta, Hoja } from '../kit/index.ts';
import { COLOR_DOMINIO, ICONO_DOMINIO, NOMBRE_DOMINIO, NOMBRE_TIPO_CARTA } from '../labels.ts';
import { cartasDePaso } from './logica.ts';
import { ErrorCampo } from './ui.tsx';

export interface PasoCartasProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCambio: (draft: CharacterDraft) => void;
}

export function PasoCartas({ draft, ix, errores, onCambio }: PasoCartasProps) {
  const [detalle, setDetalle] = useState<CardDef | null>(null);
  const cls = ix.cls(draft.classId);
  const sub = ix.subclass(draft.subclassId);
  const total = grantsCard(sub, 1) ? 3 : 2;
  const cartas = cartasDePaso(ix, cls);
  const elegidas = [...draft.cardIds, ...(draft.extraCardId ? [draft.extraCardId] : [])].filter(Boolean);

  const alternar = (id: string): void => {
    let actual = [...elegidas];
    if (actual.includes(id)) actual = actual.filter((entrada) => entrada !== id);
    else if (actual.length < total) actual.push(id);
    const cardIds: [string, string] = [actual[0] ?? '', actual[1] ?? ''];
    const extraCardId = grantsCard(sub, 1) ? actual[2] ?? null : null;
    onCambio({ ...draft, cardIds, extraCardId });
  };

  return (
    <div className="crear__paso">
      <h2>Cartas</h2>
      <p className="crear__ayuda">
        Elige dos cartas de nivel 1 de los dominios de tu clase
        {total === 3 ? ' y una tercera carta extra por la subclase que elegiste' : ''}. Toca una carta para leer su
        texto completo.
      </p>
      <p className="crear__contador" aria-live="polite">
        Elegidas {elegidas.length} de {total}.
      </p>
      {total === 3 ? (
        <p className="crear__ayuda">
          La subclase {sub?.name ?? ''} regala una carta extra: las dos primeras son tus cartas de dominio y la
          tercera es la de regalo.
        </p>
      ) : null}

      <div className="crear__cartas">
        {cartas.map((card) => {
          const activa = elegidas.includes(card.id);
          const Icono = ICONO_DOMINIO[card.domain];
          return (
            <article
              key={card.id}
              className={`crear-carta${activa ? ' crear-carta--activa' : ''}`}
              style={{ '--dominio-color': COLOR_DOMINIO[card.domain] } as CSSProperties}
            >
              <button
                type="button"
                className="crear-carta__ver"
                onClick={() => setDetalle(card)}
                aria-label={`Ver texto completo de ${card.name}`}
              >
                <span className="crear-carta__banda" aria-hidden="true" />
                <span className="crear-carta__icono">
                  <Icono size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="crear-carta__cuerpo">
                  <span className="crear-carta__nombre">
                    {card.name}
                    {card.nameEn && card.nameEn !== card.name ? (
                      <span className="crear-clase__en"> {card.nameEn}</span>
                    ) : null}
                  </span>
                  <span className="crear-carta__meta">
                    {NOMBRE_DOMINIO[card.domain]}, nivel {card.level}, {NOMBRE_TIPO_CARTA[card.type]}, recuperar {card.recall}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className={`crear-carta__elegir${activa ? ' crear-carta__elegir--activa' : ''}`}
                aria-pressed={activa}
                aria-label={activa ? `Quitar ${card.name}` : `Elegir ${card.name}`}
                onClick={() => alternar(card.id)}
              >
                {activa ? 'Elegida' : 'Elegir'}
              </button>
            </article>
          );
        })}
      </div>
      <ErrorCampo field="cardIds" errores={errores} />
      <ErrorCampo field="extraCardId" errores={errores} />

      <Hoja abierto={Boolean(detalle)} onCerrar={() => setDetalle(null)} titulo={detalle?.name ?? 'Carta'}>
        {detalle ? (
          <div className="crear__carta-detalle">
            <Carta
              carta={detalle}
              acciones={
                <Boton
                  variante={elegidas.includes(detalle.id) ? 'secundario' : 'principal'}
                  onClick={() => alternar(detalle.id)}
                  disabled={!elegidas.includes(detalle.id) && elegidas.length >= total}
                >
                  {elegidas.includes(detalle.id) ? 'Quitar esta carta' : 'Elegir esta carta'}
                </Boton>
              }
            />
            {elegidas.includes(detalle.id) ? (
              <p className="crear__ayuda">Esta carta está entre las elegidas.</p>
            ) : elegidas.length >= total ? (
              <p className="crear__ayuda">Ya elegiste {total} cartas. Quita una si quieres cambiarla.</p>
            ) : null}
          </div>
        ) : null}
      </Hoja>
    </div>
  );
}

export default PasoCartas;
