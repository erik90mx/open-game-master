"use client";

import { extraTurnTag, litOrderRows } from "@/lib/battlemap/initiative-rows";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { TILE_FEET } from "@/lib/battlemap/types";
import { playingSheet } from "@/lib/battlemap/hand-table";

import { TokenFace, type FaceLookup } from "@/app/campaigns/[campaignId]/BoardChrome";
import { DmInitiativePanel } from "@/app/campaigns/[campaignId]/DmInitiativePanel";
import { offSide, SideBadge } from "@/app/campaigns/[campaignId]/SideBadge";
import type { PublicEncounter } from "@/lib/db/encounter-view";

// A piece of BattleMapPanel that carries no state of its own, split out so the
// panel stays readable: the order the initiative rail opens. The camera buttons
// in the board's corner are BoardCameraControls.tsx.

// The short form, shown for a few seconds each time the board takes the
// keyboard (board.css fades it), so the keys are learned by using the board
// and not by hunting for a help page. Hidden where there is no keyboard to
// speak of.
export function BoardKeyStrip() {
  const t = useT();
  return (
    <div className="board-keys-strip" aria-hidden="true">
      <span>
        <span className="kbd-key">←</span>
        <span className="kbd-key">↑</span>
        <span className="kbd-key">↓</span>
        <span className="kbd-key">→</span> {t("move", { context: "board.strip.move" })}
      </span>
      <span>
        <span className="kbd-key">+</span>
        <span className="kbd-key">−</span> {t("zoom")}
      </span>
      <span>
        <span className="kbd-key">0</span> {t("fit")}
      </span>
    </div>
  );
}

// The rail on the board is display only; a tap opens the order itself: the
// DM's editable panel, the plain list for everyone else.
export function BoardOrderDialog({
  open,
  onOpenChange,
  campaignId,
  encounter,
  round,
  canDirect,
  faceOf,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaignId: string;
  encounter: PublicEncounter | null;
  round: number;
  canDirect: boolean;
  faceOf: FaceLookup;
}) {
  const t = useT();
  return (
    <Dialog
      open={open && Boolean(encounter)}
      onOpenChange={onOpenChange}
      title={t("Initiative, round {n}", { n: round })}
      width="w-[min(94vw,26rem)]"
    >
      {encounter && canDirect ? (
        <DmInitiativePanel campaignId={campaignId} encounter={encounter} faceOf={faceOf} />
      ) : encounter ? (
        <ol className="space-y-1">
          {encounter.order.map((entry, index, order) => (
            <li
              key={`${entry.id}-${index}`}
              className={cn(
                "flex items-center gap-2 rounded-md border px-2 py-1 text-sm",
                litOrderRows(order, encounter.turnIndex, encounter.acting, encounter.enemiesUp).includes(index)
                  ? "border-amber-700 bg-amber-950/40 text-amber-100"
                  : "border-stone-800 text-stone-300",
              )}
            >
              <TokenFace
                candidates={faceOf(entry)}
                name={entry.name}
                enemy={entry.kind === "enemy"}
                className="size-7 rounded-full border border-stone-700"
              />
              <span className="min-w-0 flex-1 truncate">{entry.name}{entry.reflex ? <sup className="motion-pop ml-0.5 text-(length:--text-mark) text-amber-300" title={extraTurnTag(entry)?.title}>{extraTurnTag(entry)?.short}</sup> : null}</span>
              <SideBadge side={offSide(encounter, entry.id, entry.kind)} />
              {litOrderRows(order, encounter.turnIndex, encounter.acting, encounter.enemiesUp).includes(index) ? (
                <span className="text-[10px] uppercase tracking-wide text-amber-300">{t("up now")}</span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </Dialog>
  );
}

// The line under the board saying what a tap does now, for the DM's tools
// and for a player's turn. Split from BattleMapPanel.tsx.
// Pure logic: the translator comes in as the first argument (the agoLabel
// pattern), so the caller's locale picks the words.
export function boardHintText(
  t: (key: string, vars?: Record<string, string | number>) => string,
  input: {
    canDirect: boolean;
    tool: string;
    teleporting: boolean;
    held: boolean;
    liveOrigin: boolean;
    pointing: boolean;
    drawing: boolean;
    targeting: boolean;
    canMove: boolean;
    // A first tap aimed the walk; the second makes it.
    moveAimed: boolean;
    scene: boolean;
    budgetLeft: number;
    hasToken: boolean;
  },
): string {
  const { canDirect, tool, teleporting, held, liveOrigin, pointing, drawing, targeting, canMove, scene } = input;
  return canDirect
    ? tool === "draw"
      ? t("Drag to draw. Everyone sees it; it is a plan, not a fact.")
      : teleporting
      ? t("Tap the tile it appears on. No path, no movement spent.")
      : held
        ? t("Tap where it should stand. The round's movement is not charged for this.")
        : tool === "measure"
          ? liveOrigin
            ? t("Now tap where it points.")
            : t("Tap where the area starts.")
          : tool === "point"
            ? t("Tap a tile and everyone looks at it.")
            : tool === "place"
              ? t("Name it, then tap a tile.")
              : t("Tap a piece for its actions. Nothing here is charged against the round.")
    : pointing
      ? t("Tap a tile to point at it.")
      : drawing
        ? t("Drag to draw. The table sees it; erase it when the plan changes.")
      : targeting
        ? t("Tap the enemy.")
        : canMove && input.moveAimed
          ? t("Tap the same tile again to move there. Tap another to change course, or press Esc.")
        : canMove
          ? scene
            ? t("Tap anywhere you can walk, then tap it again to go. Nothing is being counted out here.")
            : t("Tap a highlighted tile to see the path, then again to move ({ft} ft left this turn). Tap your figure for actions.", { ft: input.budgetLeft * TILE_FEET })
          : input.hasToken
            ? t("You can move on your turn. The shroud shows what your character cannot see.")
            : t("You have no token on this field.");
}

// The turn order under the board, the pointer's entry lit; a thief's second
// turn in round 1 is marked (Thief's Reflexes). Split from BattleMapPanel.tsx.
export function BoardOrderStrip({ encounter, faceOf }: { encounter: PublicEncounter | null | undefined; faceOf: FaceLookup }) {
  const t = useT();
  if (!encounter?.orderReady) return null;
  // Whose turn it is (initiative-rows.ts litOrderRows), not only the pointer.
  const lit = litOrderRows(encounter.order, encounter.turnIndex, encounter.acting, encounter.enemiesUp);
  return (
    <ol className="board-order-strip flex flex-wrap gap-1 text-[11px] text-stone-400">
      {encounter.order.map((entry, index) => (
        <li
          key={`${entry.id}-${index}`}
          className={cn(
            "flex items-center gap-1 rounded-full py-0.5 pl-0.5 pr-2",
            lit.includes(index) ? "bg-amber-950/60 font-medium text-amber-300" : "bg-stone-900",
          )}
        >
          <TokenFace
            candidates={faceOf(entry)}
            name={entry.name}
            enemy={entry.kind === "enemy"}
            className={cn(
              "size-5 rounded-full border",
              lit.includes(index) ? "border-amber-500" : "border-stone-700",
            )}
          />
          {entry.name}
          {entry.hidden ? ` ${t("(hidden)", { context: "board.hiddenMark" })}` : ""}
          {entry.reflex ? <sup className="motion-pop ml-0.5 text-(length:--text-mark) text-amber-300" title={extraTurnTag(entry)?.title}>{extraTurnTag(entry)?.short}</sup> : null}
        </li>
      ))}
    </ol>
  );
}

// Which of their characters a player runs, for the enlarged tabletop: the
// dialog covers the Party panel's Play as, so the choice is offered here too
// (issue #189). Nothing for a player with one character, or a table that
// seats one each. The switch is the same request the Party panel sends; the
// stream's roster_updated moves the Hand, the HUD and the board after it.
export function PlayAsStrip({
  campaignId,
  sheets,
  meUserId,
  activeSheetId,
  multiCharacter,
}: {
  campaignId: string;
  sheets: Array<{ id: string; name: string; userId: string; isCompanion?: boolean }>;
  meUserId: string;
  activeSheetId: string;
  multiCharacter: string;
}) {
  const [switching, setSwitching] = useState("");
  const t = useT();
  const own = sheets.filter((sheet) => sheet.userId === meUserId && !sheet.isCompanion);
  if (!meUserId || multiCharacter === "off" || own.length < 2) {
    return null;
  }
  const playing = playingSheet(sheets, meUserId, activeSheetId);
  async function playAs(sheetId: string) {
    setSwitching(sheetId);
    try {
      await fetch(`/api/campaigns/${campaignId}/sheet/switch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: sheetId }),
      });
    } finally {
      setSwitching("");
    }
  }
  return (
    <div role="radiogroup" aria-label={t("Playing as")} data-pill-group="" className="flex items-center gap-1">
      <span className="eyebrow mr-1 text-(length:--text-caps) text-stone-400">{t("Playing as")}</span>
      {own.map((sheet) => {
        const current = playing?.id === sheet.id;
        return (
          <button
            key={sheet.id}
            type="button"
            role="radio"
            aria-checked={current}
            aria-disabled={switching === sheet.id}
            data-on={current ? "" : undefined}
            onClick={() => {
              if (!current && switching !== sheet.id) void playAs(sheet.id);
            }}
            className={cn(
              "motion-press rounded-full border px-2 py-0.5 text-[11px] transition-colors duration-[var(--dur-quick,150ms)]",
              current
                ? "border-amber-500/60 bg-amber-400/10 text-amber-200"
                : "border-stone-700 text-stone-300 hover:border-amber-500/60 hover:text-amber-200",
              switching === sheet.id && "opacity-50",
            )}
          >
            {sheet.name}
          </button>
        );
      })}
    </div>
  );
}
