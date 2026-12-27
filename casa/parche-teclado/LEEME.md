# Parche del teclado (Open Game Master)

Con el teclado del celular abierto, la barra inferior tapaba la caja de texto y casi no se veía la historia. Este parche pone en
nuestro servidor el mismo cambio que se propuso al proyecto: https://github.com/Lebbitheplow/open-game-master/pull/1547

- `parche.mjs` corre antes de `node server.js` en cada arranque del contenedor (ver `command` en `../docker-compose.override.ejemplo.yml`).
  No compila nada: ajusta el código ya compilado dentro del contenedor y tarda menos de un segundo.
- `teclado.js` y `teclado.css` son el código del PR, sin tipos.
- Solo sirve para el sitio web. La app de Android trae sus propias pantallas.

**Qué hizo:** `docker compose logs | grep teclado`

| Mensaje | Significa |
|---|---|
| `puesto: …` / `ya estaba puesto` | el cambio está activo |
| `esta versión ya trae el cambio` | el proyecto lo aceptó: ya se puede quitar el parche |
| `no se aplicó: …` | la versión nueva cambió ese código; el juego arranca normal, sin el cambio |

**Actualizar el juego:** igual que siempre, `docker compose pull && docker compose up -d --no-build`; el parche se vuelve a poner solo.
Probado con 0.47.3 y 0.48.1.

**Quitarlo:** en `../docker-compose.override.ejemplo.yml` borrar `command` y la línea de `/odm-parche`, y luego `docker compose up -d --no-build`.
