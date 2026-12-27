# Combate en celular: sistema de diseño

Fuente de verdad del parche `parche-celular/`. La identidad (tema pintado, letras, colores) es la de Open Game Master y no
se toca: aquí solo se decide **qué ocupa la pantalla y cuándo**. Aplica a pantallas de hasta 639 px de ancho con un combate en curso.

## Principio
La historia manda. Todo lo demás es una franja delgada que se abre al tocarla. Una sola cosa llama la atención: la franja
de la mano, encendida en dorado cuando es tu turno.

## Mesa, de arriba abajo (celular de 800 px de alto)
| Pieza | En reposo | Al usarla |
|---|---|---|
| Cabecera | hasta 62 px: volver, título y capítulo apilados (un renglón cada uno), botones | igual |
| Historia | alto de la pantalla − 380 px o más (antes 72 px) | 180 px con la mano abierta, 140 px apuntando |
| Preguntar al GM | botón redondo de 40 px sobre la esquina superior derecha de la historia | panel normal, hasta 45 % del alto |
| Asalto | una franja, hasta 58 px: asalto y orden a la izquierda, botones a la derecha | igual |
| Mano | franja de 44 px: nombre, acción / adicional / reacción, flecha; toda la franja se toca | cartas enteras; al jugar se recoge sola |
| Modos | un renglón de 40 px | igual |
| Caja | un renglón, hasta 62 px | crece con el texto hasta 7.5rem |
| Pestañas | hasta 68 px | igual |

## Combate
La mano arranca abierta bajo el mapa, con la primera carta entera. Cada pestaña recuerda cómo dejaste la mano.

**Encima del mapa va solo lo que se usa en ese momento**, pegado a las orillas, y tapa a lo más 13 % del mapa en reposo (antes 23 %) y
16 % después de moverte (antes 35 %), en un celular de 800 px de alto; en turno ajeno, solo los botones de cámara:
| Pieza | Medida | Regla |
|---|---|---|
| Placa de datos (metros, CA, vida) | un renglón, hasta 20 px de alto, letra `--text-caps` | esquina superior derecha |
| Nombre de quien juega | oculto siempre | el renglón de arriba ya lo dice completo; encima del mapa pisaba figuras. Si mandas a un compañero, la placa dice su nombre |
| Terminar turno | hasta 90 × 40 px, dos renglones | dorado, el único así en el mapa. Lo que se ve es lo que se toca: sin zona invisible que robe toques al mapa |
| Deshacer movimiento | flecha de 40 × 40 px, sin palabras | a 8 px o más de Terminar turno, que no tiene regreso |
| Turno en espera de otro jugador | botón apagado (dos renglones) y aviso al lado | pasajero: el juego exige que ambos se vean |

En el mapa ampliado valen las mismas medidas, pero el nombre se queda: ahí no aparece en otro lado.

## Apuntar una carta
El encabezado de la mano cede su lugar al de la carta. Se ocultan los datos repetidos (`data-said`). Atrás, Editar y Jugar
quedan pegados al borde de abajo, siempre a la vista.

## Reglas
- Colores, letras, radios y sombras: solo variables que la app ya define (`--color-*`, `--material-*`, `--appearance-*`,
  `--hand-*`, `--cost`). Ningún color nuevo. Día y noche.
- Dedos: 40 px mínimo en todo lo que se toca. Nada depende de pasar el ratón encima. Única excepción: bajo 400 px de ancho, los
  tres botones del encabezado de la mano abierta miden 36 × 40 px, para que "Acción", "Adicional" y "Reacción" se lean completas.
- Los puntos de acción llevan forma (7 px), color y palabra completa: nunca solo color. Disponible = relleno con su color, igual que
  en las cartas; gastado = hueco, tachado y apagado.
- Con letra grande mandan las medidas de la app en cabecera y pestañas: nada pierde su nombre.
- Bajo 360 px de ancho (teléfonos chicos o con la pantalla ampliada), la franja recogida esconde "Tu mano" a la vista para que los
  tres puntos se lean completos; con la mano abierta pueden abreviarse, porque cada carta repite su costo.
- Renglones con altura suficiente para acentos (Á, É, Ñ): 1.35 o más donde lo que sobra se esconde. El título arranca bajo el riel
  del marco pintado (14 px).
- Movimiento: solo al tocar, con las duraciones de la app (`--dur-*`); respeta "menos movimiento".
- Con el teclado abierto manda la app: el parche no cambia nada de ese estado.
- Siempre a la vista: Enviar, tarjeta X, Terminar turno, tiradas pendientes y reacciones.
- Computadora y tableta: idénticas a la app sin parche.
