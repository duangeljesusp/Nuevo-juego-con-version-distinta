# Contexto para Gemini (y otros asistentes de IA)

**Alas de Eternia** es un ARPG 3D en el navegador inspirado en las mecánicas de los MMORPG clásicos (no copia nombres, arte ni sonidos de ningún juego existente).

## Stack
- HTML5 + JavaScript puro (ES modules), sin framework.
- Three.js 0.170 cargado por importmap (CDN) en `index.html`.
- Sin paso de build para desarrollo: sirve la carpeta con cualquier servidor estático (`npx serve .` o `python3 -m http.server`). Abrir con file:// falla por CORS.

## Archivos
- `js/data.js`: balance (clases, items, gemas, monstruos, mapas).
- `js/engine.js`: utilidades, sonido, generación de items y mapas.
- `js/render3d.js`: todo el render 3D (mundo, luces, agua/lava, flora, monstruos procedurales, personajes humanos con `assets/Soldier.glb` y `assets/Michelle.glb` animados).
- `js/game.js`: bucle, combate, IA, entrada y capa 2D de etiquetas (usa `R3.project/unproject`).
- `js/ui.js`: paneles y menú.
- `tools/bundle.py`: genera un único HTML offline (esbuild + modelos en base64).

## Convenciones
- Idioma del juego y comentarios: español.
- Los .glb embebidos se decodifican con atob + `GLTFLoader.parseAsync` (no usar fetch: debe funcionar en iframes con CSP estricta).
- Mantener la lógica en game.js y el dibujo en render3d.js.

## Roadmap
Evento de oleadas, más habilidades, resets, mascotas, modelos/armaduras propios (CC0), multijugador.
