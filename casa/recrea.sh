#!/bin/bash
# recrea.sh: vuelve a crear el contenedor del juego para que tome un parche editado (reiniciar no basta: conserva los trozos ya parchados).
# Conserva el modelo de búsqueda en español, que vive dentro del contenedor. Corte: unos segundos. No toca partidas ni la voz.
# PREVIO=<carpeta con el parche anterior>: si el juego no responde o el parche no entra, la repone y vuelve a crear.
set -euo pipefail
cd "$(dirname "$0")"; S=open-dungeon-master; URL=${URL:-http://127.0.0.1:3005}; M=/app/models/embeddings/Xenova; T=$(mktemp -d "$HOME/.cache/ogm-recrea.XXXXXX"); trap 'rm -rf "$T"' EXIT
docker compose config -q
docker cp -q -a "$S:$M/multilingual-e5-small" "$T/" 2>/dev/null || echo "(sin modelo de búsqueda que conservar)"
crea() {
  local t0; t0=$(date +%s); docker compose create --force-recreate --no-build --pull never "$S" 2>&1 | tail -1
  if [ -d "$T/multilingual-e5-small" ]; then docker cp -q -a "$T/multilingual-e5-small" "$S:$M/"; fi
  docker compose start "$S" 2>&1 | tail -1
  for _ in $(seq 1 90); do [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$URL/api/health" || true)" = 200 ] && break; sleep 1; done
  echo "respuesta $(curl -s --max-time 3 "$URL/api/health" || true); unos $(( $(date +%s) - t0 )) s"; docker logs "$S" 2>&1 | grep -F '[celular]' | tail -1
}
bien() { [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$URL/api/health" || true)" = 200 ] && docker logs "$S" 2>&1 | grep -qF '[celular] puesto'; }
crea
if bien; then echo "listo"; exit 0; fi
if [ -n "${PREVIO:-}" ] && [ -s "$PREVIO/parche.mjs" ]; then
  echo "no quedó bien: repongo el parche anterior"; cp "$PREVIO"/{celular.css,celular.js,parche.mjs} parche-celular/; crea; if bien; then echo "de vuelta con el parche anterior"; fi
fi
exit 1
