import { useEffect, useMemo, useState } from 'react';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { etiquetaDe } from '../../idiomas/idioma.ts';
import { Wand2 } from 'lucide-react';
import type {
  Advance,
  CardDef,
  Character,
  CharacterDraft,
  CharacterView,
  CompanionUpgrade,
  Domain,
  LevelRecord,
  LevelSlot,
  Trait,
} from '../../shared/types.ts';
import { autoLevel, grantsCard, levelOptions, validateLevel } from '../../engine/build.ts';
import { getCharacters, levelCharacter, suggest } from '../api.ts';
import { avisar, Boton, Campo, Cargando, Encabezado, Plegado } from '../kit/index.ts';
import { coincideRuta, go, useRoute } from '../router.ts';
import { useContent } from '../store/content.ts';
import { DOMINIOS, NOMBRE_DOMINIO, NOMBRE_RASGO, NOMBRE_TIPO_CARTA } from '../labels.ts';
import {
  costeAvances,
  disponiblesDeCasilla,
  etiquetaAvance,
  extrasCompaneroEsperadas,
  NOMBRE_AVANCE,
  NOMBRE_MEJORA_COMPANERO,
  numerosQueCambian,
  proyectarNivel,
  textoGratis,
  usadasDeCasilla,
} from '../crear/nivel.ts';
import { EJEMPLOS_EXPERIENCIAS, normalizarSugerencia } from '../crear/logica.ts';
import '../crear/crear.css';
import '../sheet/HojaPersonaje.css';

const ID_SIN_PRESUPUESTO = 'nivel-sin-presupuesto';

function borradorDePersonaje(ch: Character): CharacterDraft {
  const experiencias = ch.experiences ?? [];
  return {
    name: ch.name,
    pronouns: ch.pronouns,
    look: ch.look,
    portrait: ch.portrait,
    classId: ch.classId,
    subclassId: ch.subclassId,
    ancestryId: ch.ancestryId,
    ancestryMixId: ch.ancestryMixId,
    ancestryName: ch.ancestryName,
    communityId: ch.communityId,
    traits: { ...ch.traits },
    primaryId: ch.equip.primary ?? '',
    secondaryId: ch.equip.secondary,
    armorId: ch.equip.armor,
    potionId: '',
    classItemId: '',
    experiences: [experiencias[0]?.name ?? '', experiencias[1]?.name ?? ''],
    cardIds: [ch.cards[0]?.id ?? '', ch.cards[1]?.id ?? ''],
    extraCardId: ch.cards[2]?.id ?? null,
    background: (ch.story?.background ?? []).map((entrada) => ({ q: entrada.q, a: entrada.a })),
    connections: (ch.story?.connections ?? []).map((entrada) => ({
      q: entrada.q,
      a: entrada.a,
      withId: entrada.withId,
    })),
    companion: ch.companion
      ? {
          name: ch.companion.name,
          kind: ch.companion.kind,
          attack: ch.companion.attack,
          types: ch.companion.types.length > 0 ? [...ch.companion.types] : ['physical'],
          experiences: [
            ch.companion.experiences[0]?.name ?? '',
            ch.companion.experiences[1]?.name ?? '',
          ],
        }
      : null,
  };
}

function elegirNuevaExperiencia(ch: Character, sugeridas: string[]): string {
  const usadas = new Set((ch.experiences ?? []).map((entrada) => entrada.name.trim().toLowerCase()));
  const candidatas = [
    ...sugeridas,
    ...EJEMPLOS_EXPERIENCIAS,
    'Experiencia nueva',
  ];
  for (const candidata of candidatas) {
    const nombre = candidata.trim().slice(0, 60);
    if (nombre && !usadas.has(nombre.toLowerCase())) return nombre;
  }
  return 'Experiencia nueva';
}

interface EditorAvance {
  slot: LevelSlot;
  traits: Trait[];
  experiences: string[];
  cardId: string;
  classId: string;
  subclassId: string;
  domain: Domain | '';
  giftCardId: string;
}

export default function SubirNivel() {
  const ix = useContent();
  const ruta = useRoute();
  const id = coincideRuta('/personajes/:id/nivel', ruta)?.id ?? '';
  const [vista, setVista] = useState<CharacterView | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [avances, setAvances] = useState<Advance[]>([]);
  const [cardId, setCardId] = useState('');
  const [swapActivo, setSwapActivo] = useState(false);
  const [swapOut, setSwapOut] = useState('');
  const [swapIn, setSwapIn] = useState('');
  const [nuevaExp, setNuevaExp] = useState('');
  const [companionUpgrade, setCompanionUpgrade] = useState<CompanionUpgrade | ''>('');
  const [companionExtra, setCompanionExtra] = useState<CompanionUpgrade[]>([]);
  const [companionExp, setCompanionExp] = useState('');
  const [editor, setEditor] = useState<EditorAvance | null>(null);
  const [errorNivel, setErrorNivel] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [sugiriendoExp, setSugiriendoExp] = useState(false);

  useEffect(() => {
    let activo = true;
    getCharacters()
      .then((lista) => {
        if (!activo) return;
        const encontrado = lista.find((entrada) => entrada.character.id === id) ?? null;
        setVista(encontrado);
        if (!encontrado) setErrorCarga('No encontramos ese personaje.');
      })
      .catch((fallo: unknown) => {
        if (!activo) return;
        const mensaje = fallo instanceof Error && fallo.message ? fallo.message : 'No se pudo cargar el personaje.';
        setErrorCarga(mensaje);
        avisar(mensaje, { tono: 'error' });
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [id]);

  const ch = vista?.character ?? null;
  const options = useMemo(() => {
    if (!ix || !ch || ch.level >= 10) return null;
    try {
      return levelOptions(ch, ix);
    } catch {
      return null;
    }
  }, [ix, ch]);

  const record = useMemo<LevelRecord | null>(() => {
    if (!ch || !options) return null;
    const extras = ch.companion ? extrasCompaneroEsperadas(ch, avances, ix!) : 0;
    return {
      level: options.level,
      advances: avances,
      cardId,
      swap: swapActivo && swapOut && swapIn ? { out: swapOut, in: swapIn } : null,
      newExperience: options.achievement
        ? { id: '', name: nuevaExp.trim(), value: 2 }
        : null,
      companionUpgrade: ch.companion ? companionUpgrade || null : null,
      ...(ch.companion && extras > 0 ? { companionExtra: companionExtra.slice(0, extras) } : {}),
      ...(ch.companion && options.achievement ? { companionExperience: companionExp.trim() } : {}),
    };
  }, [avances, cardId, ch, companionExp, companionExtra, companionUpgrade, ix, nuevaExp, options, swapActivo, swapIn, swapOut]);

  const proyeccion = useMemo(() => {
    if (!ix || !ch || !record) return null;
    try {
      return proyectarNivel(ch, record, ix);
    } catch {
      return null;
    }
  }, [ch, ix, record]);

  if (cargando) return <Cargando texto="Cargando la subida de nivel…" />;

  if (!vista || !ch) {
    return (
      <div className="crear__contenido">
        <Encabezado titulo="Subir de nivel" volver="/personajes" />
        <section className="crear__panel">
          <p>{errorCarga || 'No encontramos ese personaje.'}</p>
          <Boton variante="principal" onClick={() => go('/personajes')}>
            Volver a mis personajes
          </Boton>
        </section>
      </div>
    );
  }

  if (!ix || !options) {
    return (
      <div className="crear__contenido">
        <Encabezado titulo="Subir de nivel" volver={`/personajes/${id}`} />
        <section className="crear__panel">
          <p>
            {ch.level >= 10
              ? 'Este personaje ya está en el nivel máximo.'
              : 'No se pudo preparar la subida de nivel con el contenido actual.'}
          </p>
        </section>
      </div>
    );
  }

  const coste = costeAvances(avances);
  const restante = 2 - coste;
  const pendientes = ch.levelsPending ?? 0;
  const cambios = proyeccion ? numerosQueCambian(vista, proyeccion.hoja, proyeccion.personaje) : [];
  const cartasAvance = avances.flatMap((advance) => (advance.cardId ? [advance.cardId] : []));
  const plannedCards = new Set<string>(
    [cardId, swapActivo ? swapIn : '', ...cartasAvance].filter(Boolean),
  );
  const ocupadasNivel = new Set<string>([swapActivo ? swapIn : '', ...cartasAvance].filter(Boolean));
  const cardsNivel = options.cards
    .map((cardIdOp) => ix.card(cardIdOp))
    .filter((card): card is CardDef => {
      if (!card) return false;
      return !ocupadasNivel.has(card.id);
    })
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, etiquetaDe(IDIOMA)));
  const extrasEsperadas = ch.companion ? extrasCompaneroEsperadas(ch, avances, ix) : 0;

  const abrirEditor = (slot: LevelSlot): void => {
    setErrorNivel('');
    setEditor({
      slot,
      traits: [],
      experiences: [],
      cardId: '',
      classId: '',
      subclassId: '',
      domain: '',
      giftCardId: '',
    });
  };

  const activarCasilla = (slot: LevelSlot): void => {
    if (disponiblesDeCasilla(ch, avances, slot) <= 0) return;
    if (slot.cost > restante) return;
    const kind = slot.kind;
    if (
      kind === 'traits' ||
      kind === 'experiences' ||
      kind === 'card' ||
      kind === 'multiclass' ||
      (kind === 'subclass' && slot.grants?.card)
    ) {
      abrirEditor(slot);
      return;
    }
    let avance: Advance;
    if (kind === 'subclass') {
      const targetSub = ch.subclassLevel < 3 ? ch.subclassId : ch.multiclass?.subclassId ?? ch.subclassId;
      avance = { kind: 'subclass', tier: slot.tier, subclassId: targetSub };
    } else {
      avance = { kind, tier: slot.tier };
    }
    setAvances((prev) => [...prev, avance]);
  };

  const quitarAvance = (indice: number): void => {
    setAvances((prev) => prev.filter((_, i) => i !== indice));
  };

  const agregarDesdeEditor = (): void => {
    if (!editor) return;
    const { slot } = editor;
    if (slot.cost > restante) return;
    if (disponiblesDeCasilla(ch, avances, slot) <= 0) return;
    let avance: Advance;
    if (slot.kind === 'traits') {
      if (editor.traits.length !== 2) return;
      avance = { kind: 'traits', tier: slot.tier, traits: [editor.traits[0]!, editor.traits[1]!] };
    } else if (slot.kind === 'experiences') {
      if (editor.experiences.length !== 2) return;
      avance = {
        kind: 'experiences',
        tier: slot.tier,
        experiences: [editor.experiences[0]!, editor.experiences[1]!],
      };
    } else if (slot.kind === 'card') {
      if (!editor.cardId) return;
      avance = { kind: 'card', tier: slot.tier, cardId: editor.cardId };
    } else if (slot.kind === 'subclass') {
      const targetSub = ch.subclassLevel < 3 ? ch.subclassId : ch.multiclass?.subclassId ?? ch.subclassId;
      avance = {
        kind: 'subclass',
        tier: slot.tier,
        subclassId: targetSub,
        ...(slot.grants?.card ? { cardId: editor.giftCardId } : {}),
      };
    } else if (slot.kind === 'multiclass') {
      if (!editor.classId || !editor.subclassId || !editor.domain) return;
      const sub = ix.subclass(editor.subclassId);
      const necesitaCarta = grantsCard(sub, 1);
      if (necesitaCarta && !editor.giftCardId) return;
      avance = {
        kind: 'multiclass',
        tier: slot.tier,
        classId: editor.classId,
        subclassId: editor.subclassId,
        domain: editor.domain,
        ...(necesitaCarta ? { cardId: editor.giftCardId } : {}),
      };
    } else {
      avance = { kind: slot.kind, tier: slot.tier };
    }
    setAvances((prev) => [...prev, avance]);
    setEditor(null);
  };

  const elegirPorMi = (): void => {
    try {
      const rec = autoLevel(
        ch,
        ix,
        (lista) => lista[Math.floor(Math.random() * lista.length)] ?? lista[0]!,
        () => '',
      );
      setAvances(rec.advances);
      setCardId(rec.cardId);
      setSwapActivo(Boolean(rec.swap));
      setSwapOut(rec.swap?.out ?? '');
      setSwapIn(rec.swap?.in ?? '');
      setNuevaExp('');
      setCompanionUpgrade(rec.companionUpgrade ?? '');
      setCompanionExtra(rec.companionExtra ?? []);
      setCompanionExp(rec.companionExperience ?? '');
      setEditor(null);
      setErrorNivel('');
      avisar('Listo, subida completa. Puedes cambiar lo que quieras antes de confirmar.', { tono: 'info' });
    } catch (fallo) {
      const mensaje = fallo instanceof Error && fallo.message ? fallo.message : 'No se pudo elegir una subida de nivel.';
      setErrorNivel(mensaje);
      avisar(mensaje, { tono: 'error' });
    }
  };

  const confirmar = async (): Promise<void> => {
    if (!record || enviando) return;
    try {
      validateLevel(ch, record, ix);
    } catch (fallo) {
      const mensaje = fallo instanceof Error && fallo.message ? fallo.message : 'Revisa la subida de nivel.';
      setErrorNivel(mensaje);
      avisar(mensaje, { tono: 'error' });
      return;
    }
    setEnviando(true);
    setErrorNivel('');
    try {
      const actualizada = await levelCharacter(ch.id, record);
      setVista(actualizada);
      avisar(`Subiste a nivel ${options.level}.`, { tono: 'exito' });
      go(`/personajes/${ch.id}`);
    } catch (fallo) {
      const mensaje = fallo instanceof Error && fallo.message ? fallo.message : 'No se pudo subir de nivel.';
      setErrorNivel(mensaje);
      avisar(mensaje, { tono: 'error' });
    } finally {
      setEnviando(false);
    }
  };

  const proponerExperiencia = async (): Promise<void> => {
    if (!ix || !ch || sugiriendoExp) return;
    setSugiriendoExp(true);
    try {
      const respuesta = await suggest({ draft: borradorDePersonaje(ch), want: 'experiencias' });
      const sugeridas = normalizarSugerencia(respuesta).experiencias ?? [];
      setNuevaExp(elegirNuevaExperiencia(ch, sugeridas));
      setErrorNivel('');
    } catch {
      setNuevaExp(elegirNuevaExperiencia(ch, []));
      avisar('No se pudo consultar la IA; usé ejemplos propios.', { tono: 'info' });
    } finally {
      setSugiriendoExp(false);
    }
  };

  const planes = options.slots;
  const faltaExp = Boolean(options.achievement) && !nuevaExp.trim();
  const casillas = planes.map((slot) => {
    const usadas = usadasDeCasilla(ch, avances, slot);
    const quedan = slot.total - usadas;
    const sinPresupuesto = slot.cost > restante;
    const bloqueada = Boolean(slot.blocked) || quedan <= 0 || sinPresupuesto;
    const razonPropia =
      slot.blocked ||
      (quedan <= 0 ? 'Ya no quedan casillas de este avance en este nivel.' : '');
    return { slot, usadas, quedan, sinPresupuesto, bloqueada, razonPropia };
  });
  const avancesCompletos = restante <= 0;
  const haySinPresupuesto =
    avancesCompletos || casillas.some((entrada) => entrada.sinPresupuesto && !entrada.razonPropia);
  const editorCardCandidates = editor
    ? options.cards
        .map((cardIdOp) => ix.card(cardIdOp))
        .filter((card): card is CardDef => {
          if (!card) return false;
          return (
            !plannedCards.has(card.id) &&
            card.level <= (editor.slot.maxCardLevel ?? options.level)
          );
        })
    : [];
  const editorClase = editor?.classId ? ix.cls(editor.classId) : undefined;
  const editorSubclase = editor?.subclassId ? ix.subclass(editor.subclassId) : undefined;
  const editorSubclases = editorClase
    ? editorClase.subclasses.map((subId) => ix.subclass(subId)).filter((sub): sub is NonNullable<typeof sub> => Boolean(sub))
    : [];
  const editorGiftCandidates =
    editor && editor.slot.kind === 'multiclass' && editorClase
      ? ix.pack.cards.filter((card) => {
          if (ch.cards.some((owned) => owned.id === card.id)) return false;
          if (plannedCards.has(card.id)) return false;
          const mainCls = ix.cls(ch.classId);
          const mainDomains: readonly Domain[] = mainCls?.domains ?? [];
          const domainAllowed =
            mainDomains.includes(card.domain) || (editor.domain ? card.domain === editor.domain : false);
          if (!domainAllowed) return false;
          if (mainDomains.includes(card.domain)) return card.level <= options.level;
          return card.level <= Math.ceil(options.level / 2);
        })
      : editor && editor.slot.kind === 'subclass'
        ? options.cards
            .map((cardIdOp) => ix.card(cardIdOp))
            .filter((card): card is CardDef => {
              if (!card) return false;
              return !plannedCards.has(card.id) && card.level <= options.level;
            })
        : [];

  const outCard = swapOut ? ix.card(swapOut) : undefined;
  const ocupadasCambio = new Set<string>([cardId, ...cartasAvance].filter(Boolean));
  const swapCandidates = options.cards
    .map((cardIdOp) => ix.card(cardIdOp))
    .filter((card): card is CardDef => {
      if (!card || !outCard) return false;
      return !ocupadasCambio.has(card.id) && card.level <= outCard.level;
    });

  return (
    <div className="crear__contenido nivel">
      <Encabezado
        titulo="Subir de nivel"
        volver={`/personajes/${id}`}
        subtitulo={`${ch.name}, nivel ${ch.level} a ${options.level}`}
      />
      {pendientes <= 0 ? (
        <p className="nivel__aviso" role="status">
          Este personaje no tiene niveles pendientes. El DJ concede niveles al avanzar la historia; puedes preparar la
          subida y confirmarla cuando te corresponda.
        </p>
      ) : (
        <p className="nivel__aviso nivel__aviso--listo" role="status">
          Tienes {pendientes} {pendientes === 1 ? 'nivel pendiente' : 'niveles pendientes'} por subir.
        </p>
      )}

      <section className="nivel__bloque" aria-labelledby="nivel-gratis">
        <div className="nivel__bloque-cabecera">
          <h2 id="nivel-gratis">Qué ganas solo</h2>
          <Boton variante="secundario" onClick={elegirPorMi} icono={<Wand2 size={20} strokeWidth={1.75} aria-hidden="true" />}>
            Elige por mí
          </Boton>
        </div>
        <ul className="nivel__lista">
          {textoGratis(ch, options.level).map((linea) => (
            <li key={linea}>{linea}</li>
          ))}
        </ul>
      </section>

      <section className="nivel__bloque" aria-labelledby="nivel-cambios">
        <h2 id="nivel-cambios">Antes y después</h2>
        {cambios.length === 0 ? (
          <p className="crear__ayuda">Elige avances para ver qué números cambian.</p>
        ) : (
          <ul className="nivel__cambios">
            {cambios.map((cambio) => (
              <li key={cambio.clave} className="nivel__cambio">
                <span className="nivel__cambio-nombre">{cambio.etiqueta}</span>
                <span className="nivel__cambio-valores" aria-label={`antes ${cambio.antes}, después ${cambio.despues}`}>
                  <span>{cambio.antes}</span>
                  <span aria-hidden="true"> → </span>
                  <span className="nivel__cambio-despues">{cambio.despues}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="nivel__bloque" aria-labelledby="nivel-avances">
        <h2 id="nivel-avances">Los dos avances</h2>
        <p className="nivel__progreso" aria-live="polite">
          Avances de este nivel: {coste} de 2 gastados. {restante > 0 ? `Quedan ${restante}.` : 'Ya están completos.'}
        </p>
        {haySinPresupuesto ? (
          avancesCompletos ? (
            <p className="nivel__completo" id={ID_SIN_PRESUPUESTO}>
              Ya elegiste tus dos avances. Quita uno para cambiarlo.
            </p>
          ) : (
            <p className="nivel__bloqueo" id={ID_SIN_PRESUPUESTO}>
              No te alcanzan los avances que quedan de este nivel.
            </p>
          )
        ) : null}
        <div className="nivel__casillas">
          {casillas.map(({ slot, usadas, sinPresupuesto, bloqueada, razonPropia }) => {
            const descripciones: string[] = [];
            if (razonPropia) descripciones.push(`razon-${slot.tier}-${slot.kind}`);
            if (sinPresupuesto && haySinPresupuesto) descripciones.push(ID_SIN_PRESUPUESTO);
            return (
              <div key={`${slot.tier}-${slot.kind}`} className={`nivel__casilla${bloqueada ? ' nivel__casilla--bloqueada' : ''}`}>
                <button
                  type="button"
                  className="nivel__casilla-boton"
                  onClick={() => activarCasilla(slot)}
                  disabled={bloqueada}
                  aria-describedby={descripciones.length > 0 ? descripciones.join(' ') : undefined}
                >
                  <span className="nivel__casilla-nombre">
                    {NOMBRE_AVANCE[slot.kind]}
                    <span className="nivel__casilla-rango">Rango {slot.tier}</span>
                  </span>
                  <span className="nivel__casilla-meta">
                    {slot.cost === 2 ? 'Gasta los dos avances' : 'Gasta 1 avance'}, {usadas} de {slot.total} usadas en este rango
                  </span>
                </button>
                {razonPropia ? (
                  <p className="nivel__bloqueo" id={`razon-${slot.tier}-${slot.kind}`}>
                    {razonPropia}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        {editor ? (
          <div className="nivel__editor" role="region" aria-label={`Configurar ${NOMBRE_AVANCE[editor.slot.kind]}`}>
            <h3>{NOMBRE_AVANCE[editor.slot.kind]}</h3>
            {editor.slot.kind === 'traits' ? (
              <>
                <p className="crear__ayuda">Elige dos rasgos sin marcar en este rango.</p>
                <div className="nivel__opciones">
                  {options.traits
                    .filter(
                      (trait) =>
                        !avances.some(
                          (avance) => avance.kind === 'traits' && avance.traits?.includes(trait),
                        ),
                    )
                    .map((trait) => {
                      const activo = editor.traits.includes(trait);
                      return (
                        <button
                          key={trait}
                          type="button"
                          className={`nivel__opcion${activo ? ' nivel__opcion--activa' : ''}`}
                          aria-pressed={activo}
                          onClick={() => {
                            setEditor((actual) => {
                              if (!actual) return actual;
                              const traits = actual.traits.includes(trait)
                                ? actual.traits.filter((entry) => entry !== trait)
                                : actual.traits.length < 2
                                  ? [...actual.traits, trait]
                                  : actual.traits;
                              return { ...actual, traits };
                            });
                          }}
                        >
                          {NOMBRE_RASGO[trait]}
                        </button>
                      );
                    })}
                </div>
                <p className="crear__ayuda">Elegidos: {editor.traits.map((t) => NOMBRE_RASGO[t]).join(', ') || 'ninguno'}.</p>
              </>
            ) : null}

            {editor.slot.kind === 'experiences' ? (
              <>
                <p className="crear__ayuda">Elige dos Experiencias para subirles +1.</p>
                <div className="nivel__opciones">
                  {ch.experiences.map((experiencia) => {
                    const activo = editor.experiences.includes(experiencia.id);
                    return (
                      <button
                        key={experiencia.id}
                        type="button"
                        className={`nivel__opcion${activo ? ' nivel__opcion--activa' : ''}`}
                        aria-pressed={activo}
                        onClick={() => {
                          setEditor((actual) => {
                            if (!actual) return actual;
                            const experiences = actual.experiences.includes(experiencia.id)
                              ? actual.experiences.filter((entry) => entry !== experiencia.id)
                              : actual.experiences.length < 2
                                ? [...actual.experiences, experiencia.id]
                                : actual.experiences;
                            return { ...actual, experiences };
                          });
                        }}
                      >
                        {experiencia.name} (+{experiencia.value})
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}

            {editor.slot.kind === 'card' ? (
              <>
                <p className="crear__ayuda">
                  Cartas de hasta nivel {editor.slot.maxCardLevel ?? options.level} para esta casilla.
                </p>
                <div className="nivel__opciones nivel__opciones--cartas">
                  {editorCardCandidates.length === 0 ? (
                    <p className="crear__ayuda">No hay cartas disponibles para esta casilla.</p>
                  ) : (
                    editorCardCandidates.map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        className={`nivel__opcion${editor.cardId === card.id ? ' nivel__opcion--activa' : ''}`}
                        aria-pressed={editor.cardId === card.id}
                        onClick={() => setEditor((actual) => (actual ? { ...actual, cardId: card.id } : actual))}
                      >
                        <span>{card.name}</span>
                        <span className="nivel__opcion-meta">
                          {NOMBRE_DOMINIO[card.domain]}, nivel {card.level}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            ) : null}

            {editor.slot.kind === 'subclass' ? (
              <>
                <p className="crear__ayuda">
                  La subclase avanza un escalón.
                  {editor.slot.grants?.companion ? ` Da ${editor.slot.grants.companion} mejora(s) extra de compañero.` : ''}
                </p>
                {editor.slot.grants?.card ? (
                  <>
                    <h4>Elige la carta que regala</h4>
                    <div className="nivel__opciones nivel__opciones--cartas">
                      {editorGiftCandidates.map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          className={`nivel__opcion${editor.giftCardId === card.id ? ' nivel__opcion--activa' : ''}`}
                          aria-pressed={editor.giftCardId === card.id}
                          onClick={() => setEditor((actual) => (actual ? { ...actual, giftCardId: card.id } : actual))}
                        >
                          <span>{card.name}</span>
                          <span className="nivel__opcion-meta">
                            {NOMBRE_DOMINIO[card.domain]}, nivel {card.level}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </>
            ) : null}

            {editor.slot.kind === 'multiclass' ? (
              <>
                <p className="crear__ayuda">Elige otra clase, su subclase y uno de sus dominios.</p>
                <label className="nivel__campo">
                  <span>Clase nueva</span>
                  <select
                    className="hoja__select"
                    value={editor.classId}
                    onChange={(evento) =>
                      setEditor((actual) =>
                        actual
                          ? { ...actual, classId: evento.target.value, subclassId: '', domain: '', giftCardId: '' }
                          : actual,
                      )
                    }
                  >
                    <option value="">Elige una clase</option>
                    {ix.pack.classes
                      .filter((clase) => clase.id !== ch.classId)
                      .map((clase) => (
                        <option key={clase.id} value={clase.id}>
                          {clase.name}
                        </option>
                      ))}
                  </select>
                </label>
                {editorClase ? (
                  <>
                    <label className="nivel__campo">
                      <span>Subclase</span>
                      <select
                        className="hoja__select"
                        value={editor.subclassId}
                        onChange={(evento) =>
                          setEditor((actual) =>
                            actual ? { ...actual, subclassId: evento.target.value, giftCardId: '' } : actual,
                          )
                        }
                      >
                        <option value="">Elige una subclase</option>
                        {editorSubclases.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <fieldset className="crear__fieldset">
                      <legend className="crear__legend">Dominio de multiclase</legend>
                      <div className="nivel__opciones">
                        {editorClase.domains.map((domain) => (
                          <button
                            key={domain}
                            type="button"
                            className={`nivel__opcion${editor.domain === domain ? ' nivel__opcion--activa' : ''}`}
                            aria-pressed={editor.domain === domain}
                            onClick={() => setEditor((actual) => (actual ? { ...actual, domain } : actual))}
                          >
                            {DOMINIOS[domain].nombre}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    {editorSubclase && grantsCard(editorSubclase, 1) ? (
                      <>
                        <h4>Elige la carta que regala la subclase</h4>
                        <div className="nivel__opciones nivel__opciones--cartas">
                          {editorGiftCandidates.map((card) => (
                            <button
                              key={card.id}
                              type="button"
                              className={`nivel__opcion${editor.giftCardId === card.id ? ' nivel__opcion--activa' : ''}`}
                              aria-pressed={editor.giftCardId === card.id}
                              onClick={() => setEditor((actual) => (actual ? { ...actual, giftCardId: card.id } : actual))}
                            >
                              <span>{card.name}</span>
                              <span className="nivel__opcion-meta">
                                {NOMBRE_DOMINIO[card.domain]}, nivel {card.level}
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}

            <div className="nivel__editor-acciones">
              <Boton variante="principal" onClick={agregarDesdeEditor}>
                Agregar avance
              </Boton>
              <Boton variante="discreto" onClick={() => setEditor(null)}>
                Cancelar
              </Boton>
            </div>
          </div>
        ) : null}

        {avances.length > 0 ? (
          <div className="nivel__elegidos">
            <h3>Avances elegidos</h3>
            <ul className="nivel__lista">
              {avances.map((avance, indice) => (
                <li key={`${avance.kind}-${avance.tier}-${indice}`} className="nivel__elegido">
                  <span>
                    {etiquetaAvance(avance, ix, ch)} <span className="nivel__casilla-rango">Rango {avance.tier}</span>
                  </span>
                  <Boton variante="discreto" onClick={() => quitarAvance(indice)}>
                    Quitar
                  </Boton>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="nivel__bloque" aria-labelledby="nivel-carta">
        <h2 id="nivel-carta">Carta nueva</h2>
        <p className="crear__ayuda">Elige una carta de dominio de nivel {options.level} o menor que aún no tengas.</p>
        <div className="nivel__opciones nivel__opciones--cartas">
          {cardsNivel.length === 0 ? (
            <p className="crear__ayuda">No hay cartas nuevas disponibles.</p>
          ) : (
            cardsNivel.map((card) => (
              <button
                key={card.id}
                type="button"
                className={`nivel__opcion${cardId === card.id ? ' nivel__opcion--activa' : ''}`}
                aria-pressed={cardId === card.id}
                onClick={() => setCardId(card.id)}
              >
                <span>{card.name}</span>
                <span className="nivel__opcion-meta">
                  {NOMBRE_DOMINIO[card.domain]}, nivel {card.level}, {NOMBRE_TIPO_CARTA[card.type]}, recuperar {card.recall}
                </span>
              </button>
            ))
          )}
        </div>
      </section>

      <section className="nivel__bloque" aria-labelledby="nivel-experiencia">
        <h2 id="nivel-experiencia">Experiencia nueva</h2>
        {options.achievement ? (
          <div className="nivel__experiencia">
            <Campo
              etiqueta="Nueva Experiencia"
              valor={nuevaExp}
              onChange={(evento) => setNuevaExp(evento.target.value)}
              maxLength={60}
              contador
              ayuda="Algo que hayas vivido en esta historia."
              error={faltaExp ? 'Escribe una Experiencia nueva o pide una propuesta para confirmar.' : undefined}
              placeholder="Por ejemplo: Cartógrafo de galerías hondas"
            />
            <Boton
              variante="secundario"
              onClick={() => void proponerExperiencia()}
              busy={sugiriendoExp ? 'Proponiendo…' : false}
              disabled={sugiriendoExp}
            >
              Proponme
            </Boton>
          </div>
        ) : (
          <p className="crear__ayuda">Solo se gana una Experiencia nueva en los niveles 2, 5 y 8.</p>
        )}
      </section>

      <section className="nivel__bloque" aria-labelledby="nivel-cambio">
        <h2 id="nivel-cambio">Cambio de carta</h2>
        <Plegado titulo="Cambiar una carta (opcional)">
          <div className="nivel__mezcla">
            <label className="crear__check">
              <input
                type="checkbox"
                checked={swapActivo}
                onChange={(evento) => {
                  const activo = evento.target.checked;
                  setSwapActivo(activo);
                  if (activo) {
                    setSwapOut(ch.cards[0]?.id ?? '');
                    setSwapIn('');
                  } else {
                    setSwapOut('');
                    setSwapIn('');
                  }
                }}
              />
              <span>Quiero cambiar una carta por otra de nivel igual o menor</span>
            </label>
            {swapActivo ? (
              <>
                <label className="nivel__campo">
                  <span>Entregar</span>
                  <select
                    className="hoja__select"
                    value={swapOut}
                    onChange={(evento) => {
                      setSwapOut(evento.target.value);
                      setSwapIn('');
                    }}
                  >
                    <option value="">Elige una carta tuya</option>
                    {ch.cards.map((card) => (
                      <option key={card.id} value={card.id}>
                        {ix.card(card.id)?.name ?? card.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="nivel__campo">
                  <span>Recibir</span>
                  <select className="hoja__select" value={swapIn} onChange={(evento) => setSwapIn(evento.target.value)}>
                    <option value="">Elige una carta nueva</option>
                    {swapCandidates.map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.name} (nivel {card.level})
                      </option>
                    ))}
                  </select>
                </label>
                {swapCandidates.length === 0 ? (
                  <p className="crear__ayuda">No hay cartas nuevas de nivel igual o menor para cambiar.</p>
                ) : null}
              </>
            ) : null}
          </div>
        </Plegado>
      </section>

      {ch.companion ? (
        <section className="nivel__bloque" aria-labelledby="nivel-companero">
          <h2 id="nivel-companero">Compañero</h2>
          <p className="crear__ayuda">Elige una mejora para {ch.companion.name || 'tu compañero'}.</p>
            <label className="nivel__campo">
              <span>Mejora del compañero</span>
              <select
                className="hoja__select"
                value={companionUpgrade}
                onChange={(evento) => setCompanionUpgrade(evento.target.value as CompanionUpgrade | '')}
              >
                <option value="">Elige una mejora</option>
                {options.companion.map((upgrade) => (
                  <option key={upgrade} value={upgrade}>
                    {NOMBRE_MEJORA_COMPANERO[upgrade]}
                  </option>
                ))}
              </select>
            </label>
            {Array.from({ length: extrasEsperadas }, (_, indice) => (
              <label key={indice} className="nivel__campo">
                <span>Mejora extra {indice + 1} del compañero</span>
                <select
                  className="hoja__select"
                  value={companionExtra[indice] ?? ''}
                  onChange={(evento) => {
                    const valor = evento.target.value as CompanionUpgrade | '';
                    setCompanionExtra((actual) => {
                      const copia = [...actual];
                      if (valor) copia[indice] = valor;
                      else delete copia[indice];
                      return copia.filter(Boolean) as CompanionUpgrade[];
                    });
                  }}
                >
                  <option value="">Elige una mejora extra</option>
                  {options.companion.map((upgrade) => (
                    <option key={upgrade} value={upgrade}>
                      {NOMBRE_MEJORA_COMPANERO[upgrade]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {options.achievement ? (
              <Campo
                etiqueta="Experiencia del compañero (opcional)"
                valor={companionExp}
                onChange={(evento) => setCompanionExp(evento.target.value)}
                maxLength={60}
                contador
                ayuda="Si la dejas vacía, tu compañero usa el nombre de tu Experiencia nueva."
              />
            ) : null}
        </section>
      ) : null}

      {errorNivel ? (
        <p className="crear-resumen__error" role="alert">
          {errorNivel}
        </p>
      ) : null}

      <div className="nivel__acciones">
        <Boton
          variante="principal"
          onClick={() => void confirmar()}
          busy={enviando ? 'Subiendo de nivel…' : false}
          disabled={enviando || coste !== 2 || pendientes <= 0 || faltaExp}
        >
          Subir a nivel {options.level}
        </Boton>
        {pendientes <= 0 ? (
          <p className="crear__ayuda">El DJ todavía no concede este nivel.</p>
        ) : coste !== 2 ? (
          <p className="crear__ayuda">Gasta los dos avances para continuar.</p>
        ) : null}
      </div>
    </div>
  );
}
