// Reescribe las rutas de campaña de los paneles del motor a la ruta de este servidor
// y ajusta la presentación del mapa que vive en su canvas (sin tocar motor/).
import { MOTOR } from './alias.mjs';
const DEL_MOTOR = `${MOTOR.replace(/\\/g, '/')}/src/`;
const PREFIJO = '/api/campaigns/';
// Sus estilos ya vienen, teñidos y recortados, en estilos.gen.css: el original pisaría nuestra ropa.
const ESTILO_CRUDO = /^import "@\/app\/styles\/[^"]+\.css";\n/gm;
const NOCHE =
  '(typeof document !== "undefined" ? getComputedStyle(document.documentElement).getPropertyValue("--noche").trim() : "transparent")';
const LEGAL_VIEJO = `              <p className="rb-legal">
                {/* The source's own title: the book the reader has open, English or French, is the one credited. */}
                {t("This work includes material taken from the {title} (“SRD 5.1”) by Wizards of the Coast LLC, licensed under", {
                  title: contents.source.title,
                })}{" "}
                <a href={contents.source.licenseUrl} target="_blank" rel="noreferrer">
                  CC-BY-4.0
                </a>
                {t(". ")}
                <button type="button" className="rb-xref" onClick={() => onOpen("legal-information")}>
                  {t("Legal information")}
                </button>
              </p>`;
const LEGAL_NUEVO = `              <p className="rb-legal">
                {_t("Mesa DH es un proyecto de aficionados, sin fines de lucro.")}{" "}
                {_t("No es oficial ni lo respaldan Darrington Press o Critical Role.")}{" "}
                <a href="https://darringtonpress.com/license" target="_blank" rel="noreferrer">{_t("Licencia")}</a>{" · "}
                <a href="https://www.daggerheart.com/srd" target="_blank" rel="noreferrer">{_t("Reglas oficiales gratuitas")}</a>{" · "}
                <button type="button" className="rb-xref" onClick={() => onOpen("creditos")}>{_t("Créditos y licencia")}</button>
              </p>`;

// Cada retoque declara cuántas veces debe aparecer su texto en el archivo del motor:
// si el motor cambia, la construcción falla en vez de quedarse en silencio.
// La clave es el nombre del archivo o, si se repite, el final de su ruta.
const seccion = (id) => ['<PageSection\n', `<PageSection\n      id="${id}"\n`, 1];
export const RETOQUES = {
  'friends/page.tsx': [
    ['fetch("/api/campaigns")', 'fetch("/dh/api/amigos/partidas")', 1],
    ['"/api/friends/invite"', '"/dh/api/amigos/invita"', 1],
    ['payload.error ?? "Something went wrong."', 'payload.error ?? t("Something went wrong.", { context: "friends.error.generic" })', 1],
  ],
  // El asistente es una página de 5e: hace las mismas preguntas que estas pestañas.
  'admin/page.tsx': [['{deviceWorld ? null : (', '', 1, '<ScrollStrip className="-mx-1 px-1 pb-1">']],
  'settings/page.tsx': [
    ['<Link href="/reference" className={ui.btnSmall}>\n            {t("Rules reference")}\n          </Link>', '', 1],
  ],
  'DeleteAccountDialog.tsx': [
    [
      '        {graceCopy} Messages you wrote in other people&apos;s campaigns stay in those transcripts\n        without your name on them. Once the account is erased it cannot be brought back.',
      '        {graceCopy} {_t("Los mensajes que escribiste en partidas de otras personas se quedan en esas conversaciones sin tu nombre. Una vez borrada la cuenta no se puede recuperar.")}',
      1,
    ],
    ['            Cancel\n', '            {_t("Cancelar")}\n', 1],
  ],
  'ToolsDroppedLine.tsx': [
    [
      "        The GM&apos;s last turn ({when}) ran without its tools: the model server refused them, so nothing was rolled,\n        moved or applied. Turn on tool calling on that server (for llama.cpp&apos;s llama-server, start it with --jinja).",
      '        {_t("El último turno del DJ ({0}) corrió sin sus herramientas: el servidor del modelo las rechazó, así que no se tiró, movió ni aplicó nada. Activa las llamadas a herramientas en ese servidor (para llama-server de llama.cpp, arráncalo con --jinja).", [when])}',
      1,
    ],
  ],
  'model-blanks.ts': [
    ['kind: "narration models"', 'kind: _t("modelos de narración")', 1],
    ['kind: "transcription models"', 'kind: _t("modelos de transcripción")', 1],
  ],
  'CopyLine.tsx': [['aria-label={`Copy ${label}`}', 'aria-label={_t("Copiar {0}", [label])}', 1]],
  'PageSkeleton.tsx': [
    ['<span className="sr-only">Loading the table</span>', '<span className="sr-only">{_t("Cargando la mesa")}</span>', 1],
    ['<span className="sr-only">Loading</span>', '<span className="sr-only">{_t("Cargando")}</span>', 1],
  ],
  'LanguageSection.tsx': [seccion('ajustes-idioma')],
  'DictationShortcutSection.tsx': [seccion('ajustes-dictado')],
  'BlockedPlayersSection.tsx': [seccion('ajustes-bloqueados')],
  'ConnectedAgentsSection.tsx': [seccion('ajustes-agentes')],
  'MessageItem.tsx': [
    ['level="h4"', 'level="h2"', 1], // La partida tiene un h1 y sus escenas son h2.
    // La misma fila durante el dictado y al quedar guardada. DH ya tiene
    // control de reproducción y de parada para el audio de cada mensaje.
    ['<MessageActions actions={actions} menuActions={menuActions} menuLabel={t("Passage actions")} />',
      '{message.voice}{!message.draft && <MessageActions actions={actions} menuActions={menuActions} menuLabel={t("Passage actions")} />}', 1],
    ['speaker={message.speaker} />', 'speaker={message.speaker} caret={message.draft} />', 1],
    ['items={toContextItems(menuActions)}', 'items={message.draft ? [] : toContextItems(menuActions)}', 1],
  ],
  'NotificationBell.tsx': [
    ['return "just now";', 'return _t("ahora");', 1],
    ['return `${minutes}m ago`;', 'return _t("hace {0} min", [minutes]);', 1],
    ['return `${hours}h ago`;', 'return _t("hace {0} h", [hours]);', 1],
    ['return `${Math.round(hours / 24)}d ago`;', 'return _t("hace {0} d", [Math.round(hours / 24)]);', 1],
  ],
  'MessageParts.tsx': [
    ['const fallbackName = t("Player");', 'const fallbackName = membersById.get(message.userId)?.name ?? t("Player");', 1],
    ['const ooc = message.content.startsWith("(ooc)");', 'const ooc = message.aside;', 1],
    ['text: ooc ? body.slice(5).trim() : body', 'text: body', 1],
    ['<span className="session-speaker truncate">', '<span className="session-speaker truncate">{ooc && _t("Entre jugadores · ")}', 1],
  ],
  'MessageContent.tsx': [
    // 5e lee las voces ya guardadas. DH solo guarda prosa, así que en ese
    // caso pasa los segmentos del lector directamente a las mismas tarjetas.
    ['import { segmentsOf,', 'import { dialogosDH } from "@/app/campaigns/[campaignId]/translated-words";\nimport { segmentsOf,', 1],
    ['cardsOf(segmentsOf(text.trim(), faced))',
      'cardsOf(asWritten || lines.length ? segmentsOf(text.trim(), faced) : dialogosDH(text.trim(), cast))', 1],
  ],
  'speaker-faces.ts': [
    // La última opción es el retrato de clase de DH, servido por esta mesa.
    ['characterPlaceholder({ race: sheet.race, class: sheet.class, gender: sheet.gender })', 'sheet.plate', 1],
    ['sheet ? plateOf(sheet) : userId ? avatarPlaceholder(userId) : undefined', 'sheet?.plate ?? "/dh/dados.svg"', 1],
  ],
  'ContinueHero.tsx': [
    ['<h1 className="ts-title ', '<h2 className="ts-title ', 3],
    ['</h1>', '</h2>', 3],
    ['faces.slice(0, 5)', 'faces.slice(0, 6)', 1],
    ['{seatLine(t, campaign, userId)}', '{campaign.partyLine}', 1],
    ['className="ts-enter motion-magnet" data-tour', 'className="ts-enter boton boton--principal" data-tour', 1],
    ['const bits: string[] = [];', 'const bits = [...campaign.details];', 1],
    ['t("When last we left")', 'campaign.recapTitle', 2],
    ['`/campaigns/${campaign.id}', '`/dh/partida/${campaign.id}', 2],
    ['{recap ? (', '{campaign.location && <strong className="ts-place">{campaign.location}</strong>}\n      {recap ? (', 1],
  ],
  'CampaignList.tsx': [
    // La puerta, el arte, las insignias y la fila son del motor. Las opciones
    // para exportar, preparar o duplicar en 5e no tienen destino en DH.
    ['const router = useRouter();', 'const menu = campaign.menu;\n  ', 1, 'return (\n    <ContextMenu'],
    ['<span className="ts-slot-meta">', `<span className="ts-slot-meta">{campaign.meta}</span>
        </Link>
        {campaign.actions}
      </div>
    `, 1, '</ContextMenu>'],
    ['{statusLabel(t, campaign)}', '{campaign.badge ?? statusLabel(t, campaign)}', 1],
    ['href={campaign.glance?.sessionRecap?.unread ? `/campaigns/${campaign.id}?recap=${campaign.glance.sessionRecap.number}` : `/campaigns/${campaign.id}`}', 'href={`/dh/partida/${campaign.id}`}', 1],
    ['<li className="ts-slot-cell">', '{onNewCampaign && <li className="ts-slot-cell">', 1],
    ['</li>\n        </ul>', '</li>}\n        </ul>', 1],
  ],
  'regionPlaces.ts': [
    ['"rgba(20, 16, 10, 0.8)"', NOCHE, 1],
    ['const NAME_FONT = 11;', 'const NAME_FONT = 13;', 1],
    ['const NAME_LINE = 13;', 'const NAME_LINE = 15;', 1],
    ['px sans-serif`', "px 'Ysabeau Office', sans-serif`", 1],
    ['11px sans-serif', "13px 'Ysabeau Office', sans-serif", 1],
    ['10px sans-serif', "13px 'Ysabeau Office', sans-serif", 1],
    ['20px serif', "20px 'Grenze', serif", 1],
  ],
  'overworldDraw.ts': [
    ['"rgba(20, 16, 10, 0.75)"', NOCHE, 1],
    ['11px sans-serif', "13px 'Ysabeau Office', sans-serif", 1],
    ['10px sans-serif', "13px 'Ysabeau Office', sans-serif", 1],
    ['20px serif', "20px 'Grenze', serif", 1],
  ],
  'kingdomDraw.ts': [
    ['"rgba(20, 16, 10, 0.8)"', NOCHE, 1],
  ],
  'OverworldPanel.tsx': [
    [
      'const height = Math.max(320, Math.round(width * 0.72));',
      // El alto lo deciden los estilos; con otro número las letras salen estiradas.
      'const height = canvas.clientHeight;',
      1,
    ],
    ['<TileLegend skin={skin} />', '<TileLegend skin={skin} terrain={data?.map.terrain ?? ""} />', 1],
  ],
  'OverworldTools.tsx': [
    [
      'export function TileLegend({ skin }: { skin: Record<OverworldTile, TileSkin> }) {',
      'export function TileLegend({ skin, terrain = "" }: { skin: Record<OverworldTile, TileSkin>; terrain?: string }) {',
      1,
    ],
    [
      '{(Object.keys(skin) as OverworldTile[]).map((tile) => (',
      '{(Object.keys(skin) as OverworldTile[]).filter((tile) => !terrain || terrain.includes(tile)).map((tile) => (',
      1,
    ],
  ],
  'PushToTalk.tsx': [
    ['import { useDictation } from "@/lib/use-dictation";', 'import { useDictation } from "@/lib/use-dictation";\nimport { useT } from "@/lib/locale";', 1],
    ['  const { state: rawState, hint, clearHint, start, stop, available } = useDictation({ onTranscript });', '  const t = useT();\n  const { state: rawState, hint, clearHint, start, stop, available } = useDictation({ onTranscript });', 1],
    ['const label = keyName ? `Hold to talk, or hold ${keyName}` : "Hold to talk";', 'const label = keyName ? t("Hold to talk, or hold {key}", { key: keyName }) : t("Hold to talk");', 1],
    ['title={keyName ? `${label}. The words wait in the box until you send them.` : label}', 'title={keyName ? `${label} ${t("The words wait in the box until you send them.")}` : label}', 1],
  ],
  'RulebookReader.tsx': [
    ['"odm.rulebook.last"', '"mesa-dh.libro.ultima"', 1],
    ['"odm.rulebook.bookmarks"', '"mesa-dh.libro.separadores"', 1],
    ['"/api/rulebook"', '"/dh/api/rulebook"', 1],
    ['`/api/rulebook/pages/', '`/dh/api/rulebook/pages/', 1],
    ['"racial-traits"', '"en-dos-minutos"', 1],
    ['>Open Game Master<', '>Mesa DH<', 1],
    ['"/assets/ui/wax-seal-gold.webp"', '"/dh/dados.svg"', 1],
  ],
  'RulebookContents.tsx': [
    ['`/api/rulebook/search?q=', '`/dh/api/rulebook/search?q=', 1],
    ['>Open Game Master<', '>Mesa DH<', 1],
    [LEGAL_VIEJO, LEGAL_NUEVO, 1],
  ],
  'RulebookPage.tsx': [
    ['from "./PagePrep"', 'from "@/components/rulebook/PagePrep"', 1],
  ],
};

// En los reemplazos, «/dh/» es la carpeta del sitio.
function aplicarRetoques(codigo, ruta, base) {
  const archivo = Object.keys(RETOQUES).find((clave) => ruta.endsWith(`/${clave}`));
  if (!archivo) return codigo;
  const retoques = RETOQUES[archivo];
  let salida = codigo;
  for (const [de, a, veces, hasta] of retoques) {
    const partes = salida.split(de);
    const cuenta = partes.length - 1;
    if (cuenta !== veces) {
      throw new Error(
        `[motor] ${archivo}: se esperaba que ${JSON.stringify(de)} apareciera ${veces} ${veces === 1 ? 'vez' : 'veces'} y aparece ${cuenta}.`,
      );
    }
    // Para un bloque completo exigimos dos anclas únicas y en orden.
    if (hasta) {
      if (cuenta !== 1 || salida.split(hasta).length !== 2 || !partes[1].includes(hasta)) {
        throw new Error(`[motor] ${archivo}: cambió el bloque entre ${de} y ${hasta}.`);
      }
      partes[1] = partes[1].slice(partes[1].indexOf(hasta));
    }
    salida = partes.join(a.replaceAll('/dh/', `${base}/`));
  }
  if (/\b_t\s*\(/.test(salida) && !/import\s*\{[^}]*\b_t\b[^}]*\}\s*from\s*["']@\/idiomas\/cliente["']/.test(salida)) {
    const importacion = 'import { _t } from "@/idiomas/cliente";\n';
    const directiva = /^(["'])use client\1;\r?\n/.exec(salida);
    salida = directiva
      ? salida.slice(0, directiva[0].length) + importacion + salida.slice(directiva[0].length)
      : importacion + salida;
  }
  return salida;
}

export function motorApi(rutaMotor = '/dh/api/motor') {
  const destino = `${rutaMotor.replace(/\/$/, '')}/campaigns/`;
  const base = rutaMotor.replace(/\/api\/motor\/?$/, '');
  return {
    name: 'mesa-motor-api',
    enforce: 'pre',
    transform(code, id) {
      const archivo = String(id).split('?')[0].replace(/\\/g, '/');
      if (!archivo.startsWith(DEL_MOTOR) && !/(^|\/)motor\/src\//.test(archivo)) return null;
      let salida = code.replace(ESTILO_CRUDO, '');
      if (salida.includes(PREFIJO)) salida = salida.split(PREFIJO).join(destino);
      salida = aplicarRetoques(salida, archivo, base);
      if (salida === code) return null;
      return { code: salida, map: null };
    },
  };
}

export const viteMotor = motorApi;
export default motorApi;

/**
 * En pantallas de tacto el efecto de ratón se queda pegado a lo último que se
 * tocó. Todo `:hover`, propio o del motor, cuenta solo donde hay ratón.
 */
export const soloRaton = {
  postcssPlugin: 'solo-raton',
  Once(raiz, { AtRule }) {
    raiz.walkRules((regla) => {
      // Dentro de :is() va junto con :active o :focus, que sí valen en tacto.
      const con = regla.selectors.filter((s) => s.replace(/:is\([^()]*\)/g, '').includes(':hover'));
      if (!con.length) return;
      for (let p = regla.parent; p; p = p.parent) if (p.type === 'atrule' && p.params.includes('hover')) return;
      const media = new AtRule({ name: 'media', params: '(hover: hover)' });
      media.append(regla.clone({ selectors: con }));
      regla.after(media);
      const sin = regla.selectors.filter((s) => !con.includes(s));
      if (sin.length) regla.selectors = sin;
      else regla.remove();
    });
  },
};
