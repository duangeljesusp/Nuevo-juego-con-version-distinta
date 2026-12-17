# Contexto para Gemini (y otros asistentes de IA)

**Alas de Eternia** es un ARPG 3D en el navegador inspirado en las mecánicas de los MMORPG clásicos (no copia nombres, arte ni sonidos de ningún juego existente).

## Stack
- HTML5 + JavaScript puro (ES modules), sin framework.
- Three.js 0.170 cargado por importmap (CDN) en `index.html`.
- Sin paso de build para desarrollo: sirve la carpeta con cualquier servidor estático (`npx serve .` o `python3 -m http.server`). Abrir con file:// falla por CORS.

## Archivos
- `js/data.js`: balance (clases, items, gemas, monstruos, mapas).
- `js/engine.js`: utilidades, sonido, generación de items y mapas.
- `js/render3d.js`: render 3D (luces, postprocesado, agua/lava, monstruos, personajes humanos animados `assets/HeroMale.glb`/`Michelle.glb` con clips retargeteados de `Soldier.glb`, ropa medieval teñida con `clothMat`/`applyMichelleClothes`/`attachGarments3D`, armas con `attachWeapon` + `aimWeapon`, habitantes y guardias de la ciudad `spawnTownsfolk`).
- `js/world3d.js`: mundo realista: materiales PBR `pbr()`, terreno con mezcla de 4 texturas (`terrainMaterial`, atributo `splat`), árboles con hojas y viento (`buildTrees`), césped (`buildGrass`), props CC0 instanciados (`instProp`), ciudad procedural (`buildCity3D`: casas, muralla, fuente, mercado, faroles). `Batch` funde geometría por material.
- `js/assets3d.js`: carga texturas (`assets/tex/*_col|_nor.jpg`), props (`assets/props/*.glb`) y cielo HDR (`assets/env/sky.hdr`). Si existe `window.__ASSETS` los decodifica de base64 sin fetch.
- `js/engine.js` → `layoutCity()`: trazado de Vaelor (muralla, calles, plaza, casas con orientación, puestos, faroles, árboles) en `map.city`.
- `js/game.js`: bucle, combate, IA, entrada y capa 2D de etiquetas (usa `R3.project/unproject`).
- `js/ui.js`: paneles y menú.
- `js/roster.js`: hasta 5 personajes guardados (tests en `tests/roster.test.mjs`).
- `tools/bundle.py`: genera un único HTML offline (esbuild + TODO `assets/` en base64 en `window.__ASSETS`).

## Convenciones
- Idioma del juego y comentarios: español.
- Los recursos embebidos se decodifican con atob + `GLTFLoader.parseAsync` / Blob + `createImageBitmap` / `RGBELoader.parse` (no usar fetch: debe funcionar en iframes con CSP estricta). Para añadir un asset: ponlo en `assets/` y regístralo en `TEX_NAMES`/`PROP_NAMES` de `assets3d.js`.
- Todo asset nuevo debe ser CC0 (Poly Haven, Kenney, Quaternius...) y anotarse en Créditos del README. Bundle offline < ~25 MB.
- Si las texturas no cargan, el mundo cae a los materiales procedurales antiguos (`buildCity`, árboles cónicos).
- `window.__HQ=1` fuerza calidad alta en GPU por software (pruebas); SwiftShader puede cerrarse con sombras + muchas instancias.
- Mantener la lógica en game.js y el dibujo en render3d.js.

## Roadmap
Evento de oleadas, más habilidades, resets, mascotas, modelos/armaduras propios (CC0), multijugador.

## Historial
- v0.4 (ultra realismo): ciudad amurallada nueva, terreno y edificios PBR (Poly Haven), árboles con hojas, ropa medieval en vez de licra, habitantes y guardias, armas detalladas, HDRI, MSAA y gradación de color. Se corrigió que el HTML offline no cargara HeroMale (los humanos salían como muñecos procedurales).

## v0.5 (2026-12-17)
- Modelos en assets/chars, assets/npc, assets/gear (alas/armas); assets/legacy = HeroMale/Michelle de respaldo.
- 18 poderes en CLASS_SKILLS (data.js), barra 1-6, clic derecho = poder seleccionado; lobo espectral (G.pet).
- Opciones (⚙️ o tecla O): calidad, escala de resolución 50-100%, sombras, postprocesado, SSAO, distancia, FPS; localStorage con try/catch.
- Selección de personaje con vista previa 3D giratoria (#preview3d). Pantalla 📜 Créditos (Vinish es CC BY 4.0: mantener el crédito).
- Ciudad: solo NPC vendedores.

## v0.5.1 (2026-12-17): brazos y armas fuera del cuerpo
- Causa: el Idle de los héroes (assets/chars, Grab3D en A-pose) se retargeteaba desde Soldier.glb (T-pose, otros ejes) y además se "relajaban" los brazos 0.5-0.7 rad: el brazo pasaba de la vertical y se metía en el torso, y el arma quedaba dentro del cuerpo.
- Ahora `proceduralIdle()` (render3d.js) crea el Idle sobre la pose de reposo propia de cada modelo: brazo a `HERO_POSE[k].arm` rad de la vertical, codo flexionado, palmas hacia los muslos, respiración y balanceo leve. Walk/Run siguen siendo los clips propios de cada modelo. Soldier solo se usa para monstruos y los modelos legacy.
- `aimWeapon()` toma la dirección del arma en espacio del personaje y se llama cada fotograma en los héroes (antes del golpe), así la espada no cruza el torso al correr y el báculo/arco quedan verticales a un lado; al correr el báculo se inclina hacia atrás (`dirMove`, mezcla suave `Hm.mvK`) para no tapar la cara.
- Pruebas visuales: work/shoot.mjs (+ `el` para capturar un elemento, `DSF`), `R3.PV` expone la vista previa para fijar el giro.
