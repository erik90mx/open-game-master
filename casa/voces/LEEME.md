# Voces

Voces en español para el servicio `voz` (Phonon TTS). Van en `es/`; dentro del contenedor se ve como `/models/voices`.
Aquí está el guion que las prepara, no las voces.

- **Nombres:** `ef_` es mujer y `em_` es hombre; el resto en minúsculas, sin acentos ni signos (`ef_luciasol.safetensors`).
  El juego saca de `e` el idioma español y de `f`/`m` el género para repartir voces entre personajes.
- **Preparar:** `prepara.py` las copia desde el catálogo `gradium/phonon-voices` de Hugging Face y escribe `es/VOCES.md`; el uso está en el guion.
- **Agregar una:** deja el archivo en `es/` con ese patrón y corre `docker compose restart voz`.
- **Elegirla en el juego:** Más > Ajustes > Narración y voces de los personajes.
- **Límite:** Phonon no cambia de velocidad; la velocidad de narración no hace nada.

Licencia del modelo: CC BY-NC 4.0, uso personal.
