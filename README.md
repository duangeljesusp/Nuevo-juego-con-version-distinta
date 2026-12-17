# ⚔️ Alas de Eternia

RPG de acción isométrico que se juega en el navegador, inspirado en los MMORPG clásicos de los 2000:
caza monstruos, recoge el loot del suelo, mejora tu equipo con gemas hasta que brille y forja tus propias alas.

Hecho con **HTML5 Canvas + JavaScript puro**. Sin instalaciones, sin dependencias, sin paso de compilación.

## ▶️ Cómo jugar

- **En línea:** activa GitHub Pages (Settings → Pages → Branch `main` / root) y abre `https://<tu-usuario>.github.io/alas-de-eternia/`.
- **En tu PC:** descarga el repositorio y abre `index.html` en Chrome, Edge o Firefox.

El progreso se guarda automáticamente en el navegador.

## 🎮 Controles

| Tecla | Acción |
|---|---|
| Clic izquierdo | Moverse (mantén presionado para caminar), atacar, recoger, hablar con NPCs |
| Clic derecho / `1` | Habilidad especial de tu clase |
| `Q` / `W` | Poción roja (vida) / poción azul (maná) |
| `Espacio` | Recoger el objeto más cercano |
| `C` / `I` / `H` | Personaje / Inventario / Guía |
| `M` | Activar o silenciar el sonido |
| `Esc` | Cerrar paneles |

## ✨ Qué incluye esta versión (v0.1)

- **3 clases:** Caballero (melee, Golpe Giratorio), Hechicero (magia, Nova Arcana), Arquera (distancia, Lluvia de Flechas).
- **4 stats** (Fuerza, Agilidad, Vitalidad, Energía) con 5 puntos por nivel. Nivel máximo 150.
- **4 mapas:** la ciudad de Vaelor (zona segura) y 3 zonas de caza con portales por nivel: Bosque de Lunaverde, Cavernas de Ceniza y Ruinas Heladas.
- **9 monstruos** y un jefe: el **Rey Escarcha**.
- **Loot en el suelo** con nombres de colores: blanco normal, azul +4, dorado +7, verde Excelente.
- **Equipo** con 5 niveles (Cuero → Dragón), niveles +0 a +13, Suerte, Opción adicional y opciones Excelentes.
- **Gemas:** Bendición (+0→+6 seguro), Alma (+6→+9 con riesgo), Vida (opción adicional), Caos (forja). Suenan y brillan al caer.
- **Forja del Caos:** mejoras +10 a +13, **Alas del Alba** y **Alas del Fénix**, con porcentaje de éxito y riesgo real.
- **El progreso se ve:** armas que brillan desde +7 (arcoíris a +11), aura dorada con set +9, alas animadas.
- **NPCs:** tienda (comprar/vender), alquimista (forja) y guía con objetivos según tu nivel.
- Sonidos sintetizados en el navegador y guardado automático.

## 🗺️ Próximos pasos

- [ ] Evento con horario tipo oleadas (“Plaza del Abismo”).
- [ ] Más habilidades por clase y árbol de talentos.
- [ ] Sistema de resets al llegar al nivel máximo.
- [ ] Mascotas y monturas.
- [ ] Sprites y arte propios en lugar de figuras dibujadas por código.
- [ ] Multijugador (Node.js + WebSockets).

## 📁 Estructura

```
index.html      interfaz y HUD
css/style.css   estilos
js/data.js      balance: clases, items, gemas, monstruos, mapas (edita aquí)
js/engine.js    utilidades, sonido, items y generación de mapas
js/ui.js        paneles: personaje, inventario, tienda, forja, guía, menú
js/game.js      bucle del juego, combate, IA, dibujo del mundo
js/render3d.js  motor 3D (Three.js)
js/world3d.js   ciudad, árboles, césped, terreno PBR
js/assets3d.js  carga de texturas/modelos/HDR (sin fetch en modo offline)
assets/         modelos .glb, texturas (tex/), props (props/), cielo (env/)
```

## ⚖️ Aviso

Proyecto original. Las mecánicas están inspiradas en el género ARPG/MMORPG clásico; los nombres, mapas, personajes y arte son propios.

## ✨ v0.4 · Ultra realismo
- **Ciudad de Vaelor rehecha:** muralla con almenas, torres con chapitel y 3 puertas con guardias; plaza circular empedrada con bordillo; fuente monumental con chorros y estatua ecuestre; 13 casas con entramado de madera, segunda planta volada, tejados de teja o pizarra, chimeneas, ventanas con postigos y jardineras; mercado con toldos de rayas y fruta; faroles, bancos, barriles, cajas, cubos y arbustos.
- **Terreno PBR** con mezcla de 4 texturas reales (césped, hojarasca, empedrado/tierra, roca) y bordes irregulares.
- **Árboles realistas** (frondosos y pinos) con corteza PBR, copas de hojas con viento y sombras recortadas; césped animado, helechos, arbustos y rocas con musgo.
- **Humanos sin "licra":** HeroMale y Michelle con ropa medieval teñida (jubón, calzas, botas de cuero, vestidos, delantal, capa de lana, cinturón y bolsa) que conserva los pliegues originales; 8 habitantes que pasean o conversan y 6 guardias con armadura, espada y escudo.
- **Armas nuevas:** espada con hoja biselada, acanaladura, guarda curva y empuñadura de cuero; báculo de madera nudosa con cristal tallado y garras; arco recurvo laminado. Agarre orientado respecto al cuerpo.
- **Iluminación:** cielo HDRI para reflejos, sombras suaves 3K, ACES, niebla, MSAA, bloom suave y gradación de color con viñeta.
- El HTML offline incrusta todos los recursos en base64 y los carga sin `fetch` (válido con CSP `connect-src 'none'`).

## 🎨 Créditos y licencias
- **Texturas** (CC0, [Poly Haven](https://polyhaven.com)): leafy_grass, forest_leaves_02, stony_dirt_path, cobblestone_pavement, white_rough_plaster, dark_wooden_planks, clay_roof_tiles_02, roof_slates_02, medieval_blocks_02, wood_planks, bark_brown_02, rough_linen, brown_leather, rocky_terrain_02, snow_02, rock_boulder_dry. Reducidas a 256-1024 px (`assets/tex/`).
- **Cielo HDRI** (CC0, Poly Haven): kloofendal_48d_partly_cloudy_puresky (1k, reducido a 1024×512, `assets/env/sky.hdr`).
- **Modelos** (CC0, Poly Haven, optimizados con gltf-transform, `assets/props/`): wine_barrel_01, wooden_crate_02, wooden_lantern_01, wooden_bucket_01, kite_shield, antique_estoc, ornate_war_hammer, horse_statue_01, fern_02, shrub_03, rock_moss_set_01, stone_fire_pit, painted_wooden_bench.
- **Personajes:** Soldier.glb y Michelle.glb son modelos de ejemplo de three.js (creados con Adobe Mixamo); HeroMale.glb es un avatar de Ready Player Me aportado por el autor. Antes de publicar comercialmente revisa los términos de Mixamo y Ready Player Me, o cámbialos por modelos propios o CC0.
- **Personajes jugables** (CC0, [Grab3D](https://grab3d.com)): armored-knight, female-knight, wizard, druid, elf, hooded-rogue (`assets/chars/`, reducidos a ~22k triángulos).
- **Lady Knight** por Vinish ([vinish.dev](https://vinish.dev/free-3d-models/knights)), licencia **CC BY 4.0**: se usa para Lira la Mercader. Crédito obligatorio, también visible en el botón 📜 Créditos del juego.
- **Arcane Archmage** (CC0, [Stuffin3D](https://stuffin3dcom.itch.io/free-fantasy-rpg-characters-3d)): Morgo el Alquimista.
- **Female Elf Warrior** y **White Angel Wings** (CC0, [Mint.gg](https://mint.gg)): Elina la Guía y las alas equipables.
- **Armas élficas** (CC0, [Polyy.AI](https://polyyai.itch.io/3d-elven-weapons-pack)): 6 armas (espadas y báculo).
- Árboles, césped, casas, muralla, fuente, armas y ropa: procedurales, código propio.
