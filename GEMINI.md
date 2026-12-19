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

## v0.5.2 (2026-12-17): arco horizontal, puño cerrado, brazos alineados
- Arco (elfa y arquero): el origen del grupo es ahora el centro de la madera (empuñadura de cuero), no el punto entre empuñadura y cuerda; mide 1,0 m (antes 1,32). En reposo, caminando y corriendo va HORIZONTAL junto a la cadera (eje largo hacia delante, cuerda hacia el cuerpo: `wAim.dir` [0,-0.04,1], `upDir` [1,-0.35,0]). Al disparar, el brazo se levanta hacia delante y esa misma orientación deja el arco vertical; `upAtk` (mezclado con `Hm.atkK`) pone la cuerda hacia la arquera.
- Puño cerrado (`FIST` + `fistHand()` en render3d.js): los Grab3D no tienen huesos de dedos útiles, así que al cargar se deforma la geometría de la mano del arma (derecha; izquierda en arqueros) en el espacio de bind: ejes de la mano por PCA (muñeca->dedos, ancho de los dedos, grosor), signo de la palma = hacia el cuerpo en la A-pose, y los vértices más allá de los nudillos (56 % de la mano) se enrollan alrededor de un eje paralelo a los nudillos con radio `r`·largo (0.15; 0.19 en hechiceros porque el báculo es más grueso). La geometría es compartida por todos los clones (juego y vista previa). hechicero_m tiene huesos de dedos pero doblarlos arrugaba la malla: usa la misma deformación.
- `fistHand` devuelve el centro del hueco del puño y su eje en el espacio del hueso de la mano: `buildHero` coloca allí `handR`/`handL`, y `alignFist()` gira la muñeca cada fotograma para que el eje del puño coincida con la dirección del arma (luego `aimWeapon()`); así el mango pasa por dentro del puño sin perder la orientación respecto al cuerpo.
- `HERO_POSE`: `fwd` pasa de -0.10 a +0.09…0.12 y el codo de -0.30 a -0.11…-0.13: la mano queda ≈2 cm por delante del hombro (antes 12-16 cm), en el plano lateral del torso; `arm` (separación) no cambia.
- Depuración: `R3.cam.look = { off:[x,y,z], y, hand:1, hm }` fija la cámara en espacio del cuerpo (o en la mano del arma); `R3.buildChar`, `R3.animAny`, `R3.HERO_POSE`, `R3.proceduralIdle` expuestos. Capturas en capturas-v052/ (work/v052_*.json con work/shoot.mjs; `INIT` permite un script de arranque).

## v0.5.3 (2026-12-17): caballero y hechicero sostienen bien el arma
- La elfa/arquero NO cambia (arco, `HERO_POSE.arquera_*`, `FIST.arquera_*` intactos).
- Caballero (`HERO_POSE.caballero_*`): brazos más pegados (`arm` 0.31→0.22/0.21), codo algo más doblado (`elbow` -0.18/-0.17), `fwd` 0.05/0.06. Espada: `wAim.dir` [-0.12,-0.80,0.58] (hoja hacia abajo ~36° adelantada, por fuera de la pierna; antes casi horizontal al frente) y `dirMove` [-0.28,-0.72,0.62]. Al andar/correr el clip cruzaba la mano por delante de la cadera: `animReal` abre el brazo del arma `-0.26·mvK` (rotBone Z) ANTES de `alignFist/aimWeapon`.
- `normalizeLong` (armas del equipo): NB 40; espada agarrada justo bajo la guarda (puño = borde de la guarda − 4,2 % del largo); el tramo de mango entre el puño y el pomo se comprime a 4,5 % del largo y el pomo se desplaza entero (las espadas élficas traían ~30 cm de empuñadura que subían por el antebrazo); el origen se recentra en el centro real de la sección (mediana de una rodaja ±2,5 %) porque mango/báculo no siguen el eje PCA. Báculo agarrado a media altura (`gripF` 0.5) y adelgazado ×0.58 en X/Z (el fuste medía ~6 cm con lianas y no cabía en el puño).
- Hechicero: `HERO_POSE` admite ajustes por lado (`L`/`R`, se mezclan sobre la base) y `yaw` (rotación externa del brazo sobre la vertical). Brazo del báculo `R: { arm 0.20/0.19, fwd 0.22, elbow -1.30, wrist 0, yaw 0.45 }`: antebrazo hacia delante y algo hacia fuera, así el puño queda vertical sin girar la muñeca y el báculo (`dir` [-0.12,1,0.04], cabeza ~7° hacia fuera) no tapa la cara de frente ni de lado (en la vista 3/4 de la selección pasa junto al borde de la cara). Brazo libre normal. Ataque del báculo (héroes): brazo -1.05 y codo +0.75 → báculo presentado al frente (antes quedaba horizontal sobre la cabeza).
- Puño (`FIST`): `r` 0.13 (caballero) / 0.14 (hechicero) y `thMax` 3.6 → los dedos envuelven ~180° (antes 0.15/0.19, garra abierta). `relax` = mano libre (izquierda) semicerrada con la misma deformación (`r` 0.42, `thMax` 1.05) en caballero y hechicero.
- Capturas en capturas-v053/ (work/v053_*.json; los guiones largos conviene partirlos: swiftshader tarda ~60 s por personaje).

## v0.5.5 (2026-12-18): quitar sets procedurales y alas fabricables
- Se eliminaron del render las piezas 3D procedurales de armadura (casco, peto, hombreras, guantes, botas/grebas): `attachHelm3D`, `attachArmor3D`, `attachBoots3D` borradas de render3d.js; `buildPlayer` ya no pasa `armor/helm/boots/gloves` a `buildChar`. La lógica de items (inventario, equipar, estadísticas) no cambia. Se conservan armas, alas, brillo exc/+9 (`o.gearGlow`) y aura del set +9.
- Gancho para el futuro set GLB: `attachArmorSet(Hm, setId)` en render3d.js (vacío, documentado); `buildPlayer` pasa `armorSet: e.armor`.
- HERO_POSE, posturas, agarre de armas y la elfa (salvo sus alas) sin cambios.
- Alas: nadie empieza con alas; la elfa ya no lleva alas de hada por defecto (`attachFairyWings` ya no se llama). Migración en `startGame`: quita alas marcadas `starter` (no existían en guardados anteriores: las alas obtenidas se conservan).
- Receta de alas en la Forja del Caos (Morgo el Alquimista, Vaelor, casilla 14,20): 1 Joya del Caos + 1 arma +6 o más, sin zen. Éxito 60 % base +1 % por nivel sobre +6, máx. 75 % (`WINGS_RECIPE`, `wingsChance`, `wingsResultTier` en data.js). Si falla se pierden la joya y el arma (aviso en el panel). Resultado: Alas del Alba o del Fénix al azar (50/50). Se quitaron las recetas antiguas "Crear Alas del Alba" (+4) y "Crear Alas del Fénix".
- "Gema del Caos" pasa a llamarse "Joya del Caos" (id `caos` igual). Drop de monstruos sin cambios (~1,2 % por muerte en monstruos bajos, más en jefes).
- Test: tests/wings.test.mjs. Capturas en capturas-v055/ (work/v055_*.json).
