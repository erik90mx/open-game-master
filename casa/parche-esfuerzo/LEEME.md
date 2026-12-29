# Nivel de razonamiento del DJ (D&D)

La app no deja elegir cuánto piensa el modelo y Ollama usa `high` si nadie lo pide. `esfuerzo.mjs` se carga antes del servidor
(`node --import`) y agrega `reasoning_effort` a cada petición. No cambia ningún archivo del juego.

- **Nivel:** `OGM_ESFUERZO` en `docker-compose.override.yml` (`low`, `high` o `max`). Después, `./recrea.sh`.
- **Quitarlo:** borrar esa línea y `./recrea.sh`.
- **Solo actúa** con la dirección de `OPENAI_COMPAT_BASE_URL` y la familia de `OPENAI_COMPAT_MODEL`. Si en Administración se elige otro
  modelo, no hace nada; respeta a la app cuando pide `none`.
- **Espacio extra:** el tope de salida cuenta también el razonamiento, y la app pone topes de unos 400 a 3000 en llamadas auxiliares.
  El módulo suma 32768 (máximo 65536). Los de 16 o menos son el calentamiento de caché y se quedan igual.
- **Qué hizo:** `docker compose logs open-dungeon-master | grep esfuerzo`.
- **Pruebas:** `node --test esfuerzo.test.mjs`.
