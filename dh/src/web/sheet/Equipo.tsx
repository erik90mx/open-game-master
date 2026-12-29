import { useState, type CSSProperties } from 'react';
import { InfoChipList } from '@/components/ui/InfoDialog';
import { SheetPaperdoll } from '@/components/sheet/SheetPaperdoll';
import { DollDragGhost, useDollDrag } from '@/components/sheet/SheetDollDrag';
import { dollDropPlace, dollLiftPlace } from '@/components/sheet/paperdoll-logic';
import type { PendingAsk } from '@/components/sheet/SheetGearRow';
import type { Character, Feature, Sheet } from '../../shared/types.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { gearChange, gearOf, type GearMove } from '../../engine/gear.ts';
import {
  itemCategory,
  itemToneStyle,
  type FilaEquipo,
} from '../../puertos/equipo.ts';
import { NOMBRE_DISTANCIA } from '../labels.ts';
import { textoArma, textoArmadura } from '../crear/logica.ts';
import { textoOro } from './partes.ts';
import './Equipo.css';

export interface OpcionesFilasEquipo {
  propio: boolean;
  peligro: boolean;
  estresLibre: number;
  pausa: string | null;
}

function iconoDeArte(art: string | null): FilaEquipo['dibujo'] {
  if (!art) return { kind: 'glyph', key: 'item-gear' };
  const corte = art.indexOf('/');
  if (corte < 0) return { kind: 'glyph', key: art };
  return {
    kind: art.slice(0, corte) as FilaEquipo['dibujo']['kind'],
    key: art.slice(corte + 1),
  };
}

function textoRasgos(features: readonly Feature[] | undefined): string[] {
  return (features ?? [])
    .filter((feature) => feature.name || feature.text)
    .map((feature) => (feature.text ? `**${feature.name}**: ${feature.text}` : `**${feature.name}**`));
}

function parrafos(partes: Array<string | null | undefined>): string {
  return partes.filter((parte): parte is string => Boolean(parte && parte.trim())).join('\n\n');
}

export function filasDeEquipo(
  ch: Character,
  ix: ContentIndex,
  opciones: OpcionesFilasEquipo,
): FilaEquipo[] {
  const { propio, peligro, estresLibre, pausa } = opciones;
  return gearOf(ch, ix).map((fila) => {
    const conLugar = fila.place !== null;
    const move: GearMove = fila.on ? 'off' : 'on';
    const cambio = conLugar
      ? gearChange(ch, ix, fila.key, move, { danger: peligro, freeStress: estresLibre })
      : null;
    const drop = gearChange(ch, ix, fila.key, 'drop', {
      danger: peligro,
      freeStress: estresLibre,
    });
    const esArmaOArmadura = fila.kind === 'weapon' || fila.kind === 'armor';
    let bloqueo: string | null = null;
    if (propio && conLugar) {
      if (pausa && esArmaOArmadura) bloqueo = pausa;
      else if (cambio && !cambio.ok) bloqueo = cambio.reason;
    }
    const coste: 0 | 1 = propio && bloqueo === null && cambio?.ok ? cambio.stress : 0;
    const soltable = propio && pausa === null && drop.ok;

    let detalle = '';
    let texto = '';
    if (fila.kind === 'weapon') {
      const def = ix.weapon(fila.id);
      if (def) {
        const alcance = NOMBRE_DISTANCIA[def.range] ?? def.range;
        const base = `${textoArma(def)}. Alcance ${alcance}.`;
        detalle = base;
        texto = parrafos([base, ...textoRasgos(def.features)]);
      } else {
        detalle = fila.name;
        texto = fila.name;
      }
    } else if (fila.kind === 'armor') {
      const def = ix.armor(fila.id);
      if (def) {
        detalle = textoArmadura(def, ch.level);
        texto = parrafos([detalle, ...textoRasgos(def.features)]);
      } else {
        detalle = fila.name;
        texto = fila.name;
      }
    } else {
      const item = ch.items.find((entrada) => entrada.id === fila.id);
      const def = item?.defId ? ix.item(item.defId) : undefined;
      const nota = item?.note?.trim() || def?.text?.trim() || null;
      detalle = parrafos([nota]);
      texto = parrafos([def?.text, item?.note]);
    }

    return {
      name: fila.key,
      etiqueta: fila.name,
      equipped: fila.on,
      lugar: fila.place,
      dibujo: iconoDeArte(fila.art),
      bloqueo,
      coste,
      soltable,
      detalle,
      texto,
      fila,
    };
  });
}

export interface EquipoProps {
  ch: Character;
  sheet: Sheet;
  ix: ContentIndex;
  propio: boolean;
  peligro: boolean;
  pausa: string | null;
  onGear: (gear: { key: string; move: GearMove; pays?: boolean }) => void;
}

function notaDeFicha(fila: FilaEquipo): string | undefined {
  if (!fila.equipped) return undefined;
  if (fila.fila.kind === 'weapon') return 'en la mano';
  return 'en uso';
}

export function Equipo({ ch, sheet, ix, propio, peligro, pausa, onGear }: EquipoProps) {
  const [pending, setPending] = useState<PendingAsk | null>(null);
  const estresLibre = Math.max(0, sheet.stressMax - ch.marks.stress);
  const filas = filasDeEquipo(ch, ix, { propio, peligro, estresLibre, pausa });
  const dead = !propio;

  const filaDe = (name: string): FilaEquipo | undefined =>
    filas.find((fila) => fila.name === name);
  const dropPlace = (fila: FilaEquipo | undefined) =>
    fila && propio
      ? dollDropPlace(fila, filas, { inCombat: peligro, myTurn: true })
      : null;
  const liftPlace = (fila: FilaEquipo | undefined) =>
    fila && propio
      ? dollLiftPlace(fila, filas, { inCombat: peligro, myTurn: true })
      : null;
  const mandar = (gear: { key: string; move: GearMove }): void => {
    const fila = filaDe(gear.key);
    onGear({
      key: gear.key,
      move: gear.move,
      ...(fila?.coste === 1 ? { pays: true } : {}),
    });
  };

  const dollDrag = useDollDrag({
    placeOf: (name) => dropPlace(filaDe(name)),
    onDrop: (name) => {
      const fila = filaDe(name);
      if (!fila || dropPlace(fila) === null) return;
      if (fila.coste > 0) {
        setPending({ name: fila.name, coste: fila.coste });
        return;
      }
      setPending(null);
      mandar({ key: fila.name, move: 'on' });
    },
    liftOf: (name) => liftPlace(filaDe(name)),
    onLift: (name) => {
      const fila = filaDe(name);
      if (!fila || liftPlace(fila) === null) return;
      setPending(null);
      mandar({ key: fila.name, move: 'off' });
    },
  });

  const carried = dollDrag.drag ? filaDe(dollDrag.drag.name) : undefined;
  const canDrag =
    propio && filas.some((fila) => dropPlace(fila) !== null || liftPlace(fila) !== null);

  const chips = filas.map((fila) => {
    const categoria = itemCategory(fila);
    return {
      id: fila.name,
      grab: dropPlace(fila) !== null,
      name: `${fila.etiqueta}${fila.fila.qty > 1 ? ` ×${fila.fila.qty}` : ''}`,
      text: fila.texto,
      lead: {
        icon: fila.dibujo,
        label: 'Equipo',
        tone: fila.equipped ? 'on' : categoria,
        style: itemToneStyle(categoria, 'chip') as CSSProperties,
      },
      note: notaDeFicha(fila),
    };
  });

  return (
    <section className="hoja__bloque equipo" aria-labelledby="hoja-equipo-titulo">
      <header className="equipo__cabecera">
        <h3 id="hoja-equipo-titulo">Equipo</h3>
        <p className="equipo__oro">{textoOro(ch)}</p>
      </header>
      <div className="motor equipo__cuerpo">
        <div
          {...dollDrag.source}
          data-doll-pack
          data-drop={dollDrag.drag?.off ? (dollDrag.drag.over ? 'over' : 'fits') : undefined}
          className="equipo__lista"
        >
          <InfoChipList items={chips} emptyText="No llevas nada." />
        </div>
        <SheetPaperdoll
          sheet={{ name: ch.name, equipment: filas }}
          armor={{ armorName: null, shieldName: null }}
          mine={propio}
          corrects={false}
          inCombat={peligro}
          myTurn
          dead={dead}
          busy={false}
          pending={pending}
          onPending={setPending}
          onGear={(gear) => mandar(gear)}
          drag={dollDrag.drag}
          canDrag={canDrag}
          lifts={(fila) => liftPlace(fila) !== null}
          dragSource={dollDrag.dollSource}
        />
        {dollDrag.drag && carried ? (
          <DollDragGhost
            x={dollDrag.drag.x}
            y={dollDrag.drag.y}
            over={dollDrag.drag.over}
            icon={carried.dibujo}
            label={carried.etiqueta}
          />
        ) : null}
      </div>
    </section>
  );
}

