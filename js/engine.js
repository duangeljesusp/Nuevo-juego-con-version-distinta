'use strict';
// ============================================================
//  Alas de Eternia - motor: utilidades, sonido, mapas, items
// ============================================================

const $ = s => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let uid = 1;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// ------------------------------------------------------------
//  Sonido sintetizado (Web Audio, sin archivos)
// ------------------------------------------------------------
const Sfx = {
  ac: null, muted: false,
  init() {
    if (!this.ac) { try { this.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } }
    if (this.ac && this.ac.state === 'suspended') this.ac.resume();
  },
  tone(f, d, type = 'sine', v = 0.08, delay = 0, f2 = null) {
    const ac = this.ac; if (!ac || this.muted) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
  },
  // ráfaga de ruido filtrado (golpes, explosiones, viento)
  noise(d, v = 0.08, f = 800, delay = 0, f2 = null, q = 0.8) {
    const ac = this.ac; if (!ac || this.muted) return;
    const t = ac.currentTime + delay, n = Math.max(1, Math.floor(ac.sampleRate * d));
    if (!this._nb || this._nb.length < n) {
      this._nb = ac.createBuffer(1, Math.floor(ac.sampleRate * 2), ac.sampleRate);
      const a = this._nb.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    }
    const src = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = this._nb; fl.type = 'bandpass'; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(fl).connect(g).connect(ac.destination); src.start(t); src.stop(t + d + 0.02);
  },
  play(n) {
    switch (n) {
      // ----- poderes -----
      case 'slash': this.noise(0.18, 0.12, 2400, 0, 600, 1.2); this.tone(420, 0.12, 'triangle', 0.03, 0, 180); break;
      case 'dash': this.noise(0.35, 0.1, 500, 0, 2500, 0.7); this.tone(200, 0.3, 'sawtooth', 0.03, 0, 90); break;
      case 'whirl': [0, 0.09, 0.18].forEach(d => this.noise(0.16, 0.09, 1800, d, 500, 1.1)); this.tone(300, 0.35, 'triangle', 0.03, 0, 600); break;
      case 'quake': this.noise(0.7, 0.2, 180, 0, 50, 0.6); this.tone(70, 0.6, 'sine', 0.12, 0, 35); break;
      case 'pierce': this.tone(1600, 0.25, 'sawtooth', 0.035, 0, 400); this.noise(0.2, 0.07, 3000, 0, 1200, 2); break;
      case 'buff': [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.05, i * 0.08)); break;
      case 'fire': this.noise(0.4, 0.1, 900, 0, 300, 0.7); this.tone(260, 0.3, 'sawtooth', 0.025, 0, 140); break;
      case 'boom': this.noise(0.55, 0.18, 400, 0, 60, 0.5); this.tone(90, 0.45, 'sine', 0.1, 0, 40); break;
      case 'wave': this.noise(0.6, 0.08, 300, 0, 1400, 0.9); this.tone(180, 0.5, 'sine', 0.05, 0, 520); break;
      case 'ice': [1800, 2400, 3100].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.035, i * 0.05)); this.noise(0.3, 0.06, 5000, 0, 2000, 3); break;
      case 'meteor': this.noise(0.9, 0.08, 2000, 0, 200, 0.8); break;
      case 'spirit': [600, 750, 900].forEach((f, i) => this.tone(f, 0.8, 'sine', 0.035, i * 0.12, f * 0.7)); break;
      case 'arrow3': [0, 0.04, 0.08].forEach(d => this.noise(0.12, 0.07, 1500, d, 700, 1.5)); break;
      case 'heal': [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.6, 'sine', 0.045, i * 0.1)); this.noise(0.8, 0.03, 4000, 0, 6000, 2); break;
      case 'rain': for (let i = 0; i < 8; i++) this.noise(0.1, 0.05, 1200 + i * 150, 0.2 + i * 0.15, 500, 1.5); break;
      case 'summon': this.tone(220, 0.9, 'sawtooth', 0.04, 0, 440); this.tone(330, 0.9, 'sine', 0.05, 0.1, 660); this.noise(0.6, 0.05, 600, 0.2, 200, 0.7); break;
      case 'gem': [1046, 1318, 1568, 2093, 2637].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.07, i * 0.07)); break;
      case 'drop': this.tone(220, 0.12, 'square', 0.035); break;
      case 'zen': this.tone(1500, 0.06, 'square', 0.025); this.tone(2000, 0.08, 'square', 0.025, 0.05); break;
      case 'hit': this.tone(160, 0.07, 'sawtooth', 0.05, 0, 60); break;
      case 'swing': this.tone(500, 0.06, 'triangle', 0.03, 0, 250); break;
      case 'magic': this.tone(700, 0.2, 'sine', 0.05, 0, 1400); break;
      case 'hurt': this.tone(110, 0.12, 'square', 0.045, 0, 70); break;
      case 'level': [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.08, i * 0.1)); break;
      case 'success': [784, 988, 1175].forEach(f => this.tone(f, 0.6, 'triangle', 0.06)); this.tone(1568, 0.6, 'sine', 0.05, 0.15); break;
      case 'fail': this.tone(400, 0.5, 'sawtooth', 0.06, 0, 80); break;
      case 'potion': this.tone(500, 0.15, 'sine', 0.06, 0, 900); break;
      case 'portal': this.tone(300, 0.5, 'sine', 0.06, 0, 1200); break;
      case 'die': this.tone(300, 0.8, 'sawtooth', 0.06, 0, 50); break;
      case 'click': this.tone(900, 0.03, 'square', 0.02); break;
      case 'buy': this.tone(1200, 0.05, 'square', 0.03); this.tone(1600, 0.08, 'square', 0.03, 0.06); break;
    }
  }
};

// ------------------------------------------------------------
//  Items
// ------------------------------------------------------------
const EQUIP_KINDS = ['weapon', 'helm', 'armor', 'boots', 'wings'];
function isEquip(it) { return EQUIP_KINDS.includes(it.kind); }

function makeEquip(kind, tier, o = {}) {
  const it = { id: uid++, kind, tier, lvl: o.lvl || 0, luck: !!o.luck, exc: !!o.exc, add: o.add || 0 };
  if (kind === 'weapon') it.wtype = o.wtype || 'espada';
  else if (SLOTS[kind]) it.cls = o.cls || 'caballero';
  return it;
}
function makeWings(tier, lvl = 0) { return { id: uid++, kind: 'wings', tier, lvl, luck: false, exc: false, add: 0 }; }
function makeGem(g, qty = 1) { return { id: uid++, kind: 'gem', gem: g, qty }; }
function makePotion(t, qty = 1) { return { id: uid++, kind: 'potion', pot: t, qty }; }

function armorSetOf(it) {
  const cls = it.cls && CLASS_ARMOR_SETS[it.cls] ? it.cls : 'caballero';
  const sets = CLASS_ARMOR_SETS[cls];
  return sets[it.tier] || sets[0];
}
function slotMetaOf(kind, cls) {
  const cs = cls && CLASS_SLOTS[cls] ? CLASS_SLOTS[cls] : null;
  return (cs && cs[kind]) || SLOTS[kind];
}

function lvlBonus(l) { return l * 3 + (l > 9 ? (l - 9) * 4 : 0); }

function itemStats(it) {
  if (it.kind === 'weapon') {
    const [a, b] = WEAPON_DMG[it.tier]; const bo = lvlBonus(it.lvl) + it.add * 4;
    return { min: a + bo, max: b + bo };
  }
  if (SLOTS[it.kind]) return { def: Math.round(ARMOR_DEF[it.tier] * SLOTS[it.kind].mult) + lvlBonus(it.lvl) + it.add * 4 };
  if (it.kind === 'wings') {
    const w = WINGS[it.tier];
    return { def: w.def + lvlBonus(it.lvl), dmg: w.dmg + it.lvl * 0.01, absorb: w.absorb + it.lvl * 0.01 };
  }
  return {};
}
function itemReq(it) {
  if (it.kind === 'wings') return WINGS[it.tier].req;
  if (it.kind === 'weapon' || SLOTS[it.kind]) return TIER_REQ[it.tier];
  return 1;
}
function itemName(it) {
  let n;
  switch (it.kind) {
    case 'weapon': n = WEAPONS[it.wtype][it.tier]; break;
    case 'helm': case 'armor': case 'boots': {
      const sm = slotMetaOf(it.kind, it.cls), set = armorSetOf(it);
      n = sm.name + ' de ' + set.name;
      break;
    }
    case 'wings': n = WINGS[it.tier].name; break;
    case 'gem': return GEMS[it.gem].name + (it.qty > 1 ? ' x' + it.qty : '');
    case 'potion': return POTIONS[it.pot].name + (it.qty > 1 ? ' x' + it.qty : '');
  }
  if (it.exc) n = 'Excelente ' + n;
  if (it.lvl > 0) n += ' +' + it.lvl;
  return n;
}
function itemColor(it) {
  if (it.kind === 'gem') return GEMS[it.gem].color;
  if (it.kind === 'potion') return '#e0e0e0';
  if (it.kind === 'wings') return '#ffcc80';
  if (it.exc) return '#76ff03';
  if (it.lvl >= 7) return '#ffd54f';
  if (it.lvl >= 4) return '#82b1ff';
  return '#ffffff';
}
function itemValue(it) {
  if (it.kind === 'gem') return Math.floor(GEMS[it.gem].price / 3) * it.qty;
  if (it.kind === 'potion') return Math.floor(POTIONS[it.pot].price / 3) * it.qty;
  if (it.kind === 'wings') return 40000 * (it.tier + 1) * (1 + it.lvl * 0.3);
  return Math.floor((TIER_REQ[it.tier] * 20 + 50) * (1 + it.lvl * 0.5) * (it.exc ? 3 : 1) * (it.luck ? 1.3 : 1) * (1 + it.add * 0.2));
}
function itemIconHTML(it) {
  if (it.kind === 'gem') return `<span class="gem-ico" style="--c:${GEMS[it.gem].color}"></span>`;
  if (it.kind === 'potion') return `<span class="pot-ico" style="--c:${POTIONS[it.pot].color}"></span>`;
  if (it.kind === 'weapon') return WEAPON_ICON[it.wtype];
  if (it.kind === 'wings') return '🪽';
  const sm = slotMetaOf(it.kind, it.cls), set = armorSetOf(it);
  const hex = '#' + set.primary.toString(16).padStart(6, '0');
  return `${sm.icon}<span class="tier-dot" style="background:${hex}"></span>`;
}
function itemTooltip(it, price) {
  const L = [`<div class="tt-name" style="color:${itemColor(it)}">${itemName(it)}</div>`];
  if (it.kind === 'gem') L.push(`<div>${GEMS[it.gem].desc}</div>`, `<div class="tt-dim">Clic: seleccionar y luego clic en un objeto.</div>`);
  else if (it.kind === 'potion') L.push(`<div>${POTIONS[it.pot].desc}</div>`);
  else {
    const s = itemStats(it);
    if (it.kind === 'weapon') L.push(`<div>Daño: ${s.min} ~ ${s.max}</div>`, `<div class="tt-dim">Clase: ${WEAPON_CLASS[it.wtype]}</div>`);
    else {
      L.push(`<div>Defensa: ${s.def}</div>`);
      if (SLOTS[it.kind] && it.cls && CLASSES[it.cls]) {
        const wrong = typeof G !== 'undefined' && G.p && G.p.cls !== it.cls;
        L.push(`<div class="${wrong ? 'tt-bad' : 'tt-dim'}">Clase exclusiva: ${CLASSES[it.cls].name}</div>`);
      }
    }
    if (it.kind === 'wings') L.push(`<div>Aumenta el daño ${Math.round(s.dmg * 100)}%</div>`, `<div>Absorbe ${Math.round(s.absorb * 100)}% del daño</div>`, `<div>+20% velocidad de movimiento</div>`);
    L.push(`<div class="tt-dim">Nivel requerido: ${itemReq(it)}</div>`);
    if (it.luck) L.push(`<div class="tt-opt">Suerte (+5% crítico, +25% éxito con Gema del Alma)</div>`);
    if (it.add) L.push(`<div class="tt-opt">Opción adicional +${it.add * 4}</div>`);
    if (it.exc) L.push(`<div class="tt-exc">${it.kind === 'weapon' ? 'Excelente: +15% de daño' : 'Excelente: +5% de vida máxima'}</div>`);
  }
  if (price != null) L.push(`<div class="tt-price">${price}</div>`);
  return L.join('');
}

// ------------------------------------------------------------
//  Generación y dibujo de mapas
//  tiles: 0/1 suelo, 2 camino, 3 agua/lava, 4 árbol, 5 roca (3-5 bloquean)
// ------------------------------------------------------------
// ------------------------------------------------------------
//  Trazado de la ciudad (Vaelor). tiles: 2 calle/plaza, 3 fuente, 4 árbol, 6 edificio/muralla/puesto
//  Casas: {x, y (centro en tiles), w, d (tamaño local), face: 0 S, 1 E, 2 N, 3 O (lado de la puerta), seed}
// ------------------------------------------------------------
function layoutCity(def, n, t, rnd, houses) {
  const cx = 20, cy = 20, PR = 8.6, set = (x, y, v) => { if (x >= 0 && y >= 0 && x < n && y < n) t[y * n + x] = v; };
  const get = (x, y) => (x >= 0 && y >= 0 && x < n && y < n) ? t[y * n + x] : 4;
  // muralla perimetral con 3 puertas (N, E, S) frente a los portales
  const lo = 2, hi = n - 3, wall = [];
  for (let i = lo; i <= hi; i++) for (const [x, y] of [[i, lo], [i, hi], [lo, i], [hi, i]]) {
    const gate = (Math.abs(x - cx) <= 1 && (y === lo || y === hi)) || (Math.abs(y - cy) <= 1 && x === hi);
    set(x, y, gate ? 2 : 6);
  }
  // plaza circular y calles rectas de 3 tiles hacia las puertas (y un callejón al oeste)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (Math.hypot(x + 0.5 - cx - 0.5, y + 0.5 - cy - 0.5) <= PR) set(x, y, 2);
  for (let k = lo; k <= hi; k++) for (let d = -1; d <= 1; d++) {
    set(cx + d, k, 2); set(k, cy + d, k === lo ? 6 : 2);
  }
  // fuente central (3x3 de agua)
  const f = def.fountain;
  for (let y = f.y - 1; y <= f.y + 1; y++) for (let x = f.x - 1; x <= f.x + 1; x++) set(x, y, 3);
  // casas: candidatos por cuadrante; se aceptan si no pisan calle, plaza, muralla ni otra casa
  const cand = [
    [25, 7, 5, 4], [31, 6, 4, 3], [34, 11, 3, 5], [29, 12, 4, 4], [25, 13, 3, 3],
    [14, 7, 5, 4], [8, 6, 4, 3], [5, 11, 3, 5], [10, 12, 4, 4], [15, 13, 3, 3],
    [25, 33, 5, 4], [31, 34, 4, 3], [34, 29, 3, 5], [29, 28, 4, 4], [25, 27, 3, 3],
    [14, 33, 5, 4], [8, 34, 4, 3], [5, 29, 3, 5], [10, 28, 4, 4]
  ];
  const free = (x0, y0, x1, y1) => {
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      const v = get(x, y), inner = x >= x0 && x <= x1 && y >= y0 && y <= y1;
      if (inner && v !== 0 && v !== 1) return false;
      if (!inner && v === 6 && !(x <= lo || y <= lo || x >= hi || y >= hi)) return false; // separación entre casas
    }
    for (const np of def.npcs || []) if (np.x >= x0 - 2 && np.x <= x1 + 2 && np.y >= y0 - 2 && np.y <= y1 + 2) return false;
    return true;
  };
  for (const [hx, hy, w, d] of cand) {
    // se prueba cada orientación; la puerta mira al lado con más calle/plaza delante (desempate: hacia la fuente)
    let best = null;
    for (let face = 0; face < 4; face++) {
      const ww = face % 2 ? d : w, dd = face % 2 ? w : d;
      const x0 = Math.round(hx - ww / 2), y0 = Math.round(hy - dd / 2), x1 = x0 + ww - 1, y1 = y0 + dd - 1;
      if (!free(x0, y0, x1, y1)) continue;
      let sc = 0;
      for (let k = 1; k <= 3; k++) {
        const pts = face === 0 ? [[x0, y1 + k], [x1, y1 + k]] : face === 2 ? [[x0, y0 - k], [x1, y0 - k]] : face === 1 ? [[x1 + k, y0], [x1 + k, y1]] : [[x0 - k, y0], [x0 - k, y1]];
        const [ax, ay] = pts[0], [bx, by] = pts[1];
        for (let yy = Math.min(ay, by); yy <= Math.max(ay, by); yy++) for (let xx = Math.min(ax, bx); xx <= Math.max(ax, bx); xx++) {
          const v = get(xx, yy); sc += v === 2 ? 3 / k : v < 2 ? 1 / k : -2;
        }
      }
      const fx = [0, 1, 0, -1][face], fy = [1, 0, -1, 0][face];
      sc += ((cx - hx) * fx + (cy - hy) * fy) / (Math.hypot(cx - hx, cy - hy) || 1) * 2;
      if (!best || sc > best.sc) best = { sc, face, x0, y0, x1, y1 };
    }
    if (!best) continue;
    const { face, x0, y0, x1, y1 } = best;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, 6);
    houses.push({ x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, w, d, face, r: [0, Math.PI / 2, Math.PI, -Math.PI / 2][face], seed: houses.length * 7 + 3 });
  }
  // mercado: puestos con toldo detrás de los NPC (al oeste de la plaza)
  const stalls = [];
  for (const sy of [14, 18, 22, 26]) {
    const sx = 10;
    if (get(sx, sy) > 1 || get(sx + 1, sy) > 1) continue;
    set(sx, sy, 6); set(sx + 1, sy, 6);
    stalls.push({ x: sx + 1, y: sy + 0.5, r: Math.PI / 2, seed: sy });
  }
  // faroles a lo largo de las calles y alrededor de la plaza (decorativos, no bloquean)
  const lamps = [];
  for (let a = 0; a < 8; a++) {
    const ang = a / 8 * Math.PI * 2 + Math.PI / 8, x = cx + 0.5 + Math.cos(ang) * (PR + 0.2), y = cy + 0.5 + Math.sin(ang) * (PR + 0.2);
    lamps.push({ x, y });
  }
  for (const k of [5, 9.5]) {
    lamps.push({ x: cx - 1.1, y: k }, { x: cx + 2.1, y: n - k }, { x: n - k, y: cy - 1.1 }, { x: k, y: cy + 2.1 });
  }
  // jardines con árboles en los huecos libres alejados de las calles
  const trees = [];
  for (let k = 0; k < 400 && trees.length < 22; k++) {
    const x = 3 + Math.floor(rnd() * (n - 6)), y = 3 + Math.floor(rnd() * (n - 6));
    if (Math.hypot(x - cx, y - cy) < PR + 2.5) continue;
    let ok = true;
    for (let yy = y - 1; yy <= y + 1 && ok; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (get(xx, yy) > 1) ok = false;
    if (!ok) continue;
    set(x, y, 4); trees.push({ x, y });
  }
  return { houses, stalls, lamps, trees, wall: { lo, hi }, plaza: { x: cx + 0.5, y: cy + 0.5, r: PR } };
}

function genMap(id) {
  const def = MAPS[id], n = def.size, rnd = mulberry32(hashStr(id));
  const g = 7, gs = Math.ceil(n / g) + 3, grid = [];
  for (let i = 0; i < gs * gs; i++) grid.push(rnd());
  const noise = (x, y) => {
    const gx = x / g, gy = y / g, x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const v = (i, j) => grid[j * gs + i];
    const a = v(x0, y0), b = v(x0 + 1, y0), c = v(x0, y0 + 1), d = v(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const t = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let tt;
    if (x < 2 || y < 2 || x >= n - 2 || y >= n - 2) tt = 4;
    else if (def.theme === 'city') {
      tt = rnd() < 0.5 ? 0 : 1;
    } else {
      const nv = noise(x, y), r = rnd();
      if (nv < 0.2) tt = 3; else if (nv > 0.8) tt = 4;
      else if (r < 0.035) tt = 4; else if (r < 0.055) tt = 5; else tt = r < 0.5 ? 0 : 1;
    }
    t[y * n + x] = tt;
  }
  const inside = (x, y) => x >= 2 && y >= 2 && x < n - 2 && y < n - 2;
  const clear = (cx, cy, r) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++)
      if (inside(x, y) && Math.hypot(x - cx, y - cy) <= r + 0.3 && t[y * n + x] >= 3) t[y * n + x] = 0;
  };
  const path = (x0, y0, x1, y1) => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + (x1 - x0) * i / steps), y = Math.round(y0 + (y1 - y0) * i / steps);
      for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++)
        if (inside(x + dx, y + dy)) t[(y + dy) * n + x + dx] = 2;
    }
  };
  const sp = def.spawn;
  clear(sp.x, sp.y, 4);
  for (const p of def.portals) { if (def.theme !== 'city') path(sp.x, sp.y, p.x, p.y); clear(p.x, p.y, 2); t[p.y * n + p.x] = 2; }
  // caminos extra para que el mapa no quede encerrado
  if (def.theme !== 'city') {
    const c = Math.floor(n / 2);
    path(sp.x, sp.y, c, c);
    path(c, 6, c, n - 6); path(6, c, n - 6, c);
  }
  if (def.npcs) for (const np of def.npcs) { clear(np.x, np.y, 2); if (def.theme !== 'city') path(sp.x, sp.y, np.x + 1, np.y); }
  if (def.fountain) {
    const f = def.fountain;
    for (let y = f.y - 1; y <= f.y + 1; y++) for (let x = f.x - 1; x <= f.x + 1; x++) t[y * n + x] = 3;
  }
  // ciudad amurallada: plaza, calles empedradas, casas variadas, mercado, faroles y jardines
  const houses = [];
  let city = null;
  if (def.theme === 'city') city = layoutCity(def, n, t, rnd, houses);
  return { id, def, n, tiles: t, theme: THEMES[def.theme], houses, city };
}

function diamond(g, cx, cy, col) {
  g.fillStyle = col; g.beginPath();
  g.moveTo(cx, cy - TH / 2); g.lineTo(cx + TW / 2, cy); g.lineTo(cx, cy + TH / 2); g.lineTo(cx - TW / 2, cy);
  g.closePath(); g.fill();
}

function renderMap(m) {
  const n = m.n, th = m.theme, offX = n * TW / 2, offY = 90;
  const c = document.createElement('canvas');
  c.width = n * TW; c.height = n * TH + offY + 20;
  const g = c.getContext('2d');
  m.offX = offX; m.offY = offY;
  const iso = (x, y) => [(x - y) * TW / 2 + offX, (x + y) * TH / 2 + offY];
  const rnd = mulberry32(hashStr(m.id + 'deco'));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const tt = m.tiles[y * n + x];
    const [cx, cy] = iso(x + 0.5, y + 0.5);
    let col = tt === 2 ? th.path : tt === 3 ? th.water : th.g[tt === 1 ? 1 : 0];
    diamond(g, cx, cy, col);
    const a = rnd() * 0.08;
    diamond(g, cx, cy, `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${a})`);
    if (tt === 3) {
      g.strokeStyle = m.def.theme === 'cave' ? 'rgba(255,200,0,0.35)' : 'rgba(255,255,255,0.25)';
      g.beginPath(); g.moveTo(cx - 12 + rnd() * 6, cy); g.lineTo(cx + 4 + rnd() * 6, cy); g.stroke();
    } else if ((tt === 0 || tt === 1) && rnd() < 0.18) {
      // detalles del suelo: hierba, piedritas, nieve
      g.fillStyle = m.def.theme === 'forest' ? '#5c9a3e' : m.def.theme === 'ice' ? '#ffffff' : 'rgba(0,0,0,0.2)';
      for (let k = 0; k < 3; k++) g.fillRect(cx + rnd() * 30 - 15, cy + rnd() * 12 - 6, 2, 3);
    }
  }
  // objetos altos ordenados por profundidad
  for (let s = 0; s < 2 * n; s++) for (let x = 0; x < n; x++) {
    const y = s - x; if (y < 0 || y >= n) continue;
    const tt = m.tiles[y * n + x]; const [cx, cy] = iso(x + 0.5, y + 0.5);
    if (tt === 4) drawTree(g, cx, cy, th, rnd);
    else if (tt === 5) drawRock(g, cx, cy, th);
  }
  return c;
}

function drawTree(g, cx, cy, th, rnd) {
  const h = 0.85 + rnd() * 0.4;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx, cy, 18, 8, 0, 0, 7); g.fill();
  if (th.treeShape === 'spike') {
    g.fillStyle = th.tree; g.beginPath();
    g.moveTo(cx - 12, cy); g.lineTo(cx, cy - 55 * h); g.lineTo(cx + 12, cy); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.1)'; g.beginPath();
    g.moveTo(cx - 3, cy - 4); g.lineTo(cx, cy - 55 * h); g.lineTo(cx + 4, cy - 4); g.fill();
    return;
  }
  g.fillStyle = th.trunk; g.fillRect(cx - 3, cy - 16, 6, 16);
  if (th.treeShape === 'round') {
    g.fillStyle = th.tree;
    g.beginPath(); g.arc(cx, cy - 32 * h, 18, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.arc(cx - 6, cy - 38 * h, 8, 0, 7); g.fill();
  } else {
    for (let i = 0; i < 3; i++) {
      const w = 22 - i * 5, by = cy - 12 - i * 16 * h;
      g.fillStyle = th.tree; g.beginPath();
      g.moveTo(cx - w, by); g.lineTo(cx, by - 26 * h); g.lineTo(cx + w, by); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.15)'; g.beginPath();
      g.moveTo(cx, by); g.lineTo(cx, by - 26 * h); g.lineTo(cx + w, by); g.closePath(); g.fill();
    }
  }
}
function drawRock(g, cx, cy, th) {
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx, cy + 2, 16, 7, 0, 0, 7); g.fill();
  g.fillStyle = th.rock; g.beginPath();
  g.moveTo(cx - 14, cy); g.lineTo(cx - 8, cy - 14); g.lineTo(cx + 4, cy - 18); g.lineTo(cx + 14, cy - 6); g.lineTo(cx + 10, cy + 3); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.15)'; g.beginPath();
  g.moveTo(cx - 8, cy - 14); g.lineTo(cx + 4, cy - 18); g.lineTo(cx, cy - 8); g.closePath(); g.fill();
}
