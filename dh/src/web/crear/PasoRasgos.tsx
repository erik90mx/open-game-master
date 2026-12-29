import { useState } from 'react';
import type { CharacterDraft, Trait } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import type { DraftIssue } from '../../engine/build.ts';
import { EJEMPLOS_RASGO, NOMBRE_RASGO } from '../labels.ts';
import { firmar } from '../sheet/partes.ts';
import { intercambiarValorRasgo, RASGOS_ORDEN, VALORES_RASGO } from './logica.ts';
import { ErrorCampo } from './ui.tsx';

export interface PasoRasgosProps {
  draft: CharacterDraft;
  ix: ContentIndex;
  errores: DraftIssue[];
  onCambio: (draft: CharacterDraft) => void;
}

type Seleccion = { tipo: 'valor'; valor: number } | { tipo: 'rasgo'; rasgo: Trait } | null;

export function PasoRasgos({ draft, ix, errores, onCambio }: PasoRasgosProps) {
  const [seleccion, setSeleccion] = useState<Seleccion>(null);
  const cls = ix.cls(draft.classId);

  const asignar = (rasgo: Trait, valor: number): void => {
    const traits = intercambiarValorRasgo(draft.traits, rasgo, valor);
    onCambio({ ...draft, traits });
    setSeleccion(null);
  };

  const tocarValor = (valor: number): void => {
    if (seleccion?.tipo === 'rasgo') {
      asignar(seleccion.rasgo, valor);
      return;
    }
    setSeleccion({ tipo: 'valor', valor });
  };

  const tocarRasgo = (rasgo: Trait): void => {
    if (seleccion?.tipo === 'valor') {
      asignar(rasgo, seleccion.valor);
      return;
    }
    setSeleccion({ tipo: 'rasgo', rasgo });
  };

  return (
    <div className="crear__paso">
      <h2>Rasgos</h2>
      <p className="crear__ayuda">
        Reparte +2, +1, +1, 0, 0 y −1 entre los seis rasgos. Toca un valor y luego un rasgo, o al revés, para
        intercambiarlos. Ya vienen los sugeridos de {cls?.name ?? 'tu clase'}.
      </p>

      <div className="crear-rasgos__paleta" role="group" aria-label="Valores para repartir">
        {VALORES_RASGO.map((valor, indice) => {
          const activo = seleccion?.tipo === 'valor' && seleccion.valor === valor;
          return (
            <button
              key={`${valor}-${indice}`}
              type="button"
              className={`crear-rasgos__valor${activo ? ' crear-rasgos__valor--activo' : ''}`}
              aria-pressed={activo}
              aria-label={`Valor ${firmar(valor)}`}
              onClick={() => tocarValor(valor)}
            >
              {firmar(valor)}
            </button>
          );
        })}
      </div>
      <p className="crear__ayuda" aria-live="polite">
        {seleccion?.tipo === 'valor'
          ? `Elegiste ${firmar(seleccion.valor)}. Ahora toca un rasgo.`
          : seleccion?.tipo === 'rasgo'
            ? `Elegiste ${NOMBRE_RASGO[seleccion.rasgo]}. Ahora toca un valor.`
            : 'Toca un valor de la fila o un rasgo para empezar.'}
      </p>

      <div className="crear-rasgos__rejilla">
        {RASGOS_ORDEN.map((trait) => {
          const activo = seleccion?.tipo === 'rasgo' && seleccion.rasgo === trait;
          const valor = draft.traits[trait] ?? 0;
          return (
            <button
              key={trait}
              type="button"
              className={`crear-rasgo${activo ? ' crear-rasgo--activo' : ''}`}
              aria-pressed={activo}
              aria-label={`${NOMBRE_RASGO[trait]}, ${firmar(valor)}`}
              onClick={() => tocarRasgo(trait)}
            >
              <span className="crear-rasgo__cabecera">
                <span className="crear-rasgo__nombre">{NOMBRE_RASGO[trait]}</span>
                <span className="crear-rasgo__valor">{firmar(valor)}</span>
              </span>
              <span className="crear-rasgo__ejemplos">{EJEMPLOS_RASGO[trait]}</span>
            </button>
          );
        })}
      </div>
      <ErrorCampo field="traits" errores={errores} />
    </div>
  );
}

export default PasoRasgos;
