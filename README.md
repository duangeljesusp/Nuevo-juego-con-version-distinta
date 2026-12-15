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
```

## ⚖️ Aviso

Proyecto original. Las mecánicas están inspiradas en el género ARPG/MMORPG clásico; los nombres, mapas, personajes y arte son propios.

## Modelos 3D
Los personajes usan los modelos de ejemplo de three.js (Soldier.glb y Michelle.glb, creados con Adobe Mixamo) en assets/. Para publicar el juego comercialmente, revisa los términos de Mixamo o cámbialos por modelos propios o CC0.
