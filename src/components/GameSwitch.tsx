"use client";

import { Tooltip } from "@/components/ui/Tooltip";
import { useT } from "@/lib/locale";
import { shellHost } from "@/lib/shell-host";
import { useCapabilities } from "@/lib/use-capabilities";

// The game switch at the top of home, shown only when this server also
// fronts the second game under /dh (ODM_DH_URL). The desktop and Android apps
// draw their screens from their own bundle, which has no /dh page to open.
export function GameSwitch() {
  const t = useT();
  if (useCapabilities()?.dh !== true || shellHost()) {
    return null;
  }
  return (
    <nav className="ts-games" aria-label={t("Game")}>
      <span aria-current="page">5e</span>
      <Tooltip side="bottom" content={t("A second game for your table, played by the Daggerheart™ rules. Same account, same AI and voice.")}>
        <a href="/dh">DH</a>
      </Tooltip>
    </nav>
  );
}
