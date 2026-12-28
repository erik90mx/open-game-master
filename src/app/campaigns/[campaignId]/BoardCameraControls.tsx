"use client";

import { Keyboard, LocateFixed, Lock, Maximize2, Unlock, Users, ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";

const CAMERA_BUTTON =
  "motion-press rounded-md border border-stone-700/80 bg-stone-950/85 p-1 text-stone-300 hover:text-stone-100";

// Camera controls: corner buttons for everyone, the follow toggle for a
// player in a fight, and the DM's pull, lock and free.
export function BoardCameraControls({
  onZoomIn,
  onZoomOut,
  onFit,
  followTurn,
  onFollowTurn,
  onDirect,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  // Null when this seat has no follow toggle (the DM, or a scene board).
  followTurn: boolean | null;
  onFollowTurn: () => void;
  // Present for the DM seat only.
  onDirect?: (mode: "pull" | "lock" | "free") => void;
}) {
  const [keysOpen, setKeysOpen] = useState(false);
  const t = useT();
  // What the board does with the keyboard and the mouse (issue 90). The keys
  // only reach the board while it has focus, so the list says that first.
  const BOARD_KEYS: Array<{ keys: string[]; does: string }> = [
    { keys: ["←", "↑", "↓", "→"], does: t("Move the view") },
    { keys: ["+", "−"], does: t("Zoom in and out") },
    { keys: ["0"], does: t("Fit the whole board") },
    { keys: ["Esc"], does: t("Cancel an aim or a drag") },
    { keys: ["Ctrl", "Z"], does: t("Take back your last move") },
    { keys: ["Scroll"], does: t("Zoom at the pointer") },
    { keys: ["Drag"], does: t("Move the view") },
  ];
  return (
    <div className={cn("board-cam absolute bottom-2 right-2 z-10 flex flex-col gap-1", onDirect && "board-cam-long")}>
      {keysOpen ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the note only catches Escape from inside it to close; the button that opened it is the control
        <div
          id="board-keys-card"
          role="note"
          className="board-keys-card"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setKeysOpen(false);
            }
          }}
        >
          <p className="board-eyebrow mb-1.5">{t("Board controls")}</p>
          <dl>
            {BOARD_KEYS.map((row) => (
              <div key={row.keys.join()}>
                <dt>
                  {row.keys.map((key) => (
                    <span key={key} className="kbd-key">
                      {key}
                    </span>
                  ))}
                </dt>
                <dd>{row.does}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1.5 text-[10px] leading-snug text-[#8f8aab]">
            {t("The keys work while the board is lit: click it, or Tab to it.")}
          </p>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => setKeysOpen((open) => !open)}
        aria-label={t("Board keys and mouse controls")}
        aria-expanded={keysOpen}
        aria-controls="board-keys-card"
        title={t("Keys and mouse controls")}
        className={cn(CAMERA_BUTTON, "board-keys-button", keysOpen && "border-amber-600/80 text-amber-200")}
      >
        <Keyboard className="size-4" />
      </button>
      <button type="button" onClick={onZoomIn} aria-label={t("Zoom in")} className={CAMERA_BUTTON}>
        <ZoomIn className="size-4" />
      </button>
      <button type="button" onClick={onZoomOut} aria-label={t("Zoom out")} className={CAMERA_BUTTON}>
        <ZoomOut className="size-4" />
      </button>
      <button type="button" onClick={onFit} aria-label={t("Fit the board")} className={CAMERA_BUTTON}>
        <Maximize2 className="size-4" />
      </button>
      {followTurn !== null ? (
        <button
          type="button"
          onClick={onFollowTurn}
          aria-pressed={followTurn}
          aria-label={t("Follow the turn")}
          title={t("Follow the turn")}
          className={cn(
            "motion-press rounded-md border p-1",
            followTurn
              ? "border-amber-600/80 bg-amber-950/70 text-amber-200"
              : "border-stone-700/80 bg-stone-950/85 text-stone-400 hover:border-amber-500/50 hover:text-amber-100 hover:shadow-glow-gold",
          )}
        >
          <LocateFixed className="size-4" />
        </button>
      ) : null}
      {onDirect ? (
        <>
          <button
            type="button"
            title={t("Pull everyone here")}
            aria-label={t("Pull everyone to this view")}
            onClick={() => onDirect("pull")}
            className="motion-press rounded-md border border-amber-700/70 bg-stone-950/85 p-1 text-amber-200 hover:bg-amber-950/60"
          >
            <Users className="size-4" />
          </button>
          <button
            type="button"
            title={t("Lock everyone to my view")}
            aria-label={t("Lock everyone to this view")}
            onClick={() => onDirect("lock")}
            className={CAMERA_BUTTON}
          >
            <Lock className="size-4" />
          </button>
          <button
            type="button"
            title={t("Free everyone's view")}
            aria-label={t("Free everyone's view")}
            onClick={() => onDirect("free")}
            className={CAMERA_BUTTON}
          >
            <Unlock className="size-4" />
          </button>
        </>
      ) : null}
    </div>
  );
}
