# Parche del celular (Open Game Master)

En un combate desde el teléfono, la pantalla se queda con la historia: la mano es una franja de 44 px que se abre al tocarla,
los puntos de acción y la caja caben en un renglón, y "Preguntar al GM" es un botón redondo sobre la historia. Combate abre la
mano bajo el mapa; cada pestaña recuerda cómo la dejaste. Al jugar una carta en Mesa, la mano se recoge sola.
Sobre el mapa solo quedan los datos en un renglón, "Terminar turno" en un botón de 86 × 40 px y "Deshacer movimiento" como flecha.

- `parche.mjs` corre antes de `node server.js` en cada arranque del contenedor (ver `command` en `../docker-compose.override.ejemplo.yml`).
  No compila nada: ajusta el código ya compilado dentro del contenedor y tarda menos de un segundo.
- `celular.js` y `celular.css` son el cambio. Solo actúan hasta 639 px de ancho y dejan intacto el teclado del celular.
- Solo sirve para el sitio web. La app de Android trae sus propias pantallas.

**Qué hizo:** `docker compose logs | grep celular`

| Mensaje | Significa |
|---|---|
| `puesto: …` / `ya estaba puesto` | el cambio está activo |
| `esta versión ya trae el cambio` | el proyecto lo aceptó: ya se puede quitar el parche |
| `no se aplicó: …` | la versión nueva cambió ese código; el juego arranca normal, sin el cambio |

**Cómo está puesto:** `../docker-compose.override.ejemplo.yml` monta esta carpeta en `/odm-parche` y su `command` corre `parche.mjs` antes del
juego. `../parche-teclado` ya no se usa (0.50.1 trae ese cambio); se conserva para 0.47.3 y 0.48.1.

**Actualizar el juego:** igual que siempre, `docker compose pull && docker compose up -d --no-build`; el parche se vuelve a poner solo. Probado con 0.50.1.
**Tras editar el parche:** `PREVIO=<copia de la versión anterior> ../recrea.sh`. Reiniciar no basta (conserva los trozos ya parchados) y recrear a mano
borra el modelo de búsqueda en español, que vive dentro del contenedor; el guion lo conserva y, si algo falla, repone la versión anterior.

**Quitarlo:** en `../docker-compose.override.ejemplo.yml` borrar `command` y la línea de `/odm-parche`, y luego `docker compose up -d --no-build`.
