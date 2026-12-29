// Puerto de las filas del lugar abierto: las del motor son 5e puro (sintonía,
// cargas, dos manos); estas dicen lo mismo con las reglas de esta mesa.
import { Trash2 } from 'lucide-react';
import { appConfirm } from '@/components/ui/ConfirmDialog';
import { GameIcon } from '@/components/ui/GameIcon';
import type { GearMove } from '../engine/gear.ts';
import { IDIOMA } from '../idiomas/cliente.ts';
import { etiquetaDe } from '../idiomas/idioma.ts';
import type { FilaEquipo } from './equipo.ts';
import { Boton, BotonIcono } from '../web/kit/index.ts';

export type PendingAsk = { name: string; coste: 0 | 1 };

export interface SheetGearRowsProps {
  sheet?: { name: string; equipment: FilaEquipo[] };
  items: FilaEquipo[];
  armor?: { armorName: string | null; shieldName: string | null };
  corrects?: boolean;
  inCombat?: boolean;
  myTurn?: boolean;
  dead?: boolean;
  busy?: boolean;
  pending: PendingAsk | null;
  onPending: (pending: PendingAsk | null) => void;
  onGear: (gear: { key: string; move: GearMove }) => void;
  carries?: (item: FilaEquipo) => boolean;
}

function verboDe(fila: FilaEquipo): string {
  if (fila.fila.kind === 'weapon') return fila.equipped ? 'Guardarla' : 'Empuñar';
  return fila.equipped ? 'Quitarte' : 'Ponerte';
}

export function SheetGearRows({
  items,
  dead = false,
  busy = false,
  pending,
  onPending,
  onGear,
  carries,
}: SheetGearRowsProps) {
  return items.map((fila) => {
    const move: GearMove = fila.equipped ? 'off' : 'on';
    const verbo = verboDe(fila);
    const conLugar = fila.lugar !== null;
    const etiqueta = `${fila.etiqueta}${fila.fila.qty > 1 ? ` ×${fila.fila.qty}` : ''}`;
    const esPendiente = !dead && pending?.name === fila.name;
    const carry = carries?.(fila) ?? false;
    const soltar = async (): Promise<void> => {
      const consecuencia =
        fila.fila.qty > 1 ? `Te quedan ${fila.fila.qty - 1}.` : 'Ya no la llevarás contigo.';
      const ok = await appConfirm(consecuencia, {
        title: `¿Soltar ${fila.etiqueta}?`,
        actionLabel: 'Soltar',
      });
      if (!ok) return;
      onPending(null);
      onGear({ key: fila.name, move: 'drop' });
    };
    return (
      <div key={fila.name} className="equipo-fila-grupo">
        <div
          data-gear-row={fila.name}
          data-doll-carry={carry ? fila.name : undefined}
          data-equipped={fila.equipped ? 'true' : undefined}
          className={`equipo-fila${carry ? ' equipo-fila--llevable' : ''}`}
        >
          <GameIcon icon={fila.dibujo} size="size-6" className="equipo-fila__dibujo" />
          <span className="equipo-fila__datos">
            <span className="equipo-fila__etiqueta">{etiqueta}</span>
            {fila.detalle ? <span className="equipo-fila__detalle">{fila.detalle}</span> : null}
          </span>
          {!dead && fila.soltable ? (
            <BotonIcono
              className="equipo-fila__soltar"
              label={`Soltar ${fila.etiqueta}`}
              variante="discreto"
              disabled={busy}
              onClick={() => {
                void soltar();
              }}
              icono={<Trash2 size={20} strokeWidth={1.75} aria-hidden="true" />}
            />
          ) : null}
          {!dead && conLugar ? (
            <span className="equipo-fila__accion">
              {fila.bloqueo ? (
                <span className="equipo-fila__bloqueo">{fila.bloqueo}</span>
              ) : (
                <Boton
                  variante="secundario"
                  disabled={busy}
                  onClick={() => {
                    if (fila.coste > 0) {
                      onPending({ name: fila.name, coste: fila.coste });
                      return;
                    }
                    onPending(null);
                    onGear({ key: fila.name, move });
                  }}
                >
                  {fila.coste > 0 ? `${verbo} por ${fila.coste} de Estrés` : verbo}
                </Boton>
              )}
            </span>
          ) : null}
        </div>
        {esPendiente && pending ? (
          <div
            className="equipo-fila__pregunta"
            role="group"
            aria-label={`${verbo} ${fila.etiqueta}`}
          >
            <p>{`${verbo} ${fila.etiqueta} cuesta ${pending.coste} de Estrés.`}</p>
            <div className="equipo-fila__pregunta-acciones">
              <Boton
                variante="principal"
                disabled={busy}
                onClick={() => {
                  onPending(null);
                  onGear({ key: fila.name, move });
                }}
              >
                Pagar y {verbo.toLocaleLowerCase(etiquetaDe(IDIOMA))}
              </Boton>
              <Boton variante="secundario" onClick={() => onPending(null)}>
                Cancelar
              </Boton>
            </div>
          </div>
        ) : null}
      </div>
    );
  });
}
