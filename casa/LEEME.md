# Mi versión de casa

Esta rama (`mi-version`) junta todos mis cambios sobre Open Game Master 0.50.1. `main` sigue siendo copia del proyecto original.

## Qué trae

| Cambio | Dónde |
|---|---|
| Combate en celular: más mapa a la vista | código de esta rama; suelto en `phone-map-room` |
| Combate en celular: la mano espera en una franja | código de esta rama; suelto en `phone-hand-drawer` |
| Combate en celular: renglones de una línea | código de esta rama; suelto en `phone-fight-rows` |
| Combate en celular: preguntar al GM es un botón sobre la historia | código de esta rama; suelto en `phone-ask-button` |
| Guía para poner voz local con Phonon | `docs/media-setup.md`; suelta en `phonon-guide` |
| Teclado del celular: la caja de texto queda a la vista | ya viene en 0.50.1; suelto en `phone-keyboard-room` |
| Los cambios de celular sobre la imagen ya compilada, sin compilar | `parche-celular/` |
| El del teclado para versiones anteriores | `parche-teclado/` |
| Ajustes de Docker: sin compilar, tope de memoria, IA y voz local | `docker-compose.override.ejemplo.yml` |
| Recrear el contenedor sin perder el modelo de búsqueda | `recrea.sh` |
| Voces en español | `voces/` |
| Reglas de diseño para celular | `design-system/MASTER.md` |
| Sitio en la red de casa | `caddy.ejemplo.caddyfile` |

## Usarla con la imagen ya compilada

1. Pon el `docker-compose.yml` de la raíz y el contenido de esta carpeta en una misma carpeta.
2. Copia `docker-compose.override.ejemplo.yml` como `docker-compose.override.yml` y cambia lo marcado con `CAMBIAR`.
3. Guarda tu clave de IA en `~/.config/open-game-master/server.env`, con permisos 600: `OPENAI_COMPAT_API_KEY=…`.
4. `docker compose up -d --no-build`.

Con la imagen compilada desde esta rama, `parche-celular/` sobra: el cambio ya está en el código.

## Qué no está aquí

Claves, direcciones de mi red, partidas y archivos de voz.
