'use strict';
// ============================================================
//  Alas de Eternia - lógica del juego y dibujo del mundo
// ============================================================

const cv = $('#game'), ctx = cv.getContext('2d');
let W = 0, H = 0;
function resize() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
addEventListener('resize', resize); resize();

const G = {
  state: 'menu', p: null, map: null, mapImg: null,
  monsters: [], drops: [], proj: [], texts: [], fx: [], labels: [],
  mouse: { x: 0, y: 0, down: false }, hold: false, cam: { x: 0, y: 0 },
  selGem: null, forgeSel: null, sellMode: false,
  t: 0, saveT: 0, deadT: 0, portalCd: 0, potCd: 0, hurt: 0, npcTarget: null, portalWarn: -9
};
let ST = {}; // estadísticas derivadas del jugador

// ------------------------------------------------------------
//  Jugador
// ------------------------------------------------------------
function newPlayer(name, cls) {
  const c = CLASSES[cls];
  const p = {
    name, cls, level: 1, exp: 0, points: 0, stats: { ...c.base }, hp: 1, mp: 1, zen: 300,
    inv: [], eq: { weapon: null, helm: null, armor: null, boots: null, wings: null }, mapId: 'ciudad', x: 20, y: 20
  };
  p.eq.weapon = makeEquip('weapon', 0, { wtype: c.weapon });
  p.eq.armor = makeEquip('armor', 0);
  p.inv.push(makePotion('hp', 10), makePotion('mp', 6));
  return p;
}

function calc(p) {
  const c = CLASSES[p.cls], s = p.stats;
  let maxHp = 50 + s.vit * c.hpPerVit + p.level * c.hpPerLvl;
  const maxMp = 20 + s.ene * c.mpPerEne + p.level;
  let min, max;
  if (p.cls === 'caballero') { min = s.str / 6; max = s.str / 4; }
  else if (p.cls === 'hechicero') { min = s.ene / 9; max = s.ene / 4; }
  else { min = s.agi / 7 + s.str / 14; max = s.agi / 4 + s.str / 8; }
  let def = s.agi / 3, hpPct = 0, crit = 5, dmgMult = 1, absorb = 0;
  const w = p.eq.weapon;
  if (w) { const b = itemStats(w); min += b.min; max += b.max; if (w.luck) crit += 5; if (w.exc) dmgMult += 0.15; }
  for (const k of ['helm', 'armor', 'boots']) {
    const it = p.eq[k]; if (!it) continue;
    def += itemStats(it).def; if (it.exc) hpPct += 5; if (it.luck) crit += 1;
  }
  if (p.eq.wings) { const ws = itemStats(p.eq.wings); def += ws.def; dmgMult += ws.dmg; absorb += ws.absorb; }
  maxHp *= 1 + hpPct / 100;
  return {
    maxHp: Math.round(maxHp), maxMp: Math.round(maxMp),
    minDmg: Math.round(min), maxDmg: Math.round(Math.max(min, max)),
    def: Math.round(def), crit, dmgMult, absorb: Math.min(0.6, absorb),
    atkDelay: clamp(1.0 - s.agi * c.speedK / 2000, 0.28, 1.0),
    dodge: clamp(s.agi / 12, 0, 25)
  };
}

function refresh() {
  const p = G.p; ST = calc(p);
  p.hp = clamp(p.hp, 0, ST.maxHp); p.mp = clamp(p.mp, 0, ST.maxMp);
  UI.dirty = true;
}

function expNeed(l) { return Math.floor(60 * Math.pow(l, 1.75) + 40); }

function gainExp(n) {
  const p = G.p; if (p.level >= MAX_LEVEL) return;
  p.exp += n; let up = false;
  while (p.level < MAX_LEVEL && p.exp >= expNeed(p.level)) { p.exp -= expNeed(p.level); p.level++; p.points += 5; up = true; }
  if (up) {
    refresh(); p.hp = ST.maxHp; p.mp = ST.maxMp;
    Sfx.play('level'); G.fx.push({ type: 'levelup', x: p.x, y: p.y, t: 0, life: 1.4 });
    UI.msg(`¡Subiste a nivel ${p.level}! Tienes ${p.points} puntos para repartir (tecla C).`, 'good');
  }
}

// ------------------------------------------------------------
//  Inventario
// ------------------------------------------------------------
function addItem(it) {
  const p = G.p;
  if (it.kind === 'gem' || it.kind === 'potion') {
    const ex = p.inv.find(o => o.kind === it.kind && o.gem === it.gem && o.pot === it.pot);
    if (ex) { ex.qty += it.qty; UI.dirty = true; return true; }
  }
  if (p.inv.length >= INV_MAX) { UI.msg('Inventario lleno.', 'warn'); return false; }
  p.inv.push(it); UI.dirty = true; return true;
}
function countGem(g) { const it = G.p.inv.find(o => o.kind === 'gem' && o.gem === g); return it ? it.qty : 0; }
function consumeGem(g, n) {
  const p = G.p, it = p.inv.find(o => o.kind === 'gem' && o.gem === g); if (!it) return;
  it.qty -= n; if (it.qty <= 0) p.inv.splice(p.inv.indexOf(it), 1); UI.dirty = true;
}
function removeItem(it) {
  const p = G.p, i = p.inv.indexOf(it);
  if (i >= 0) { p.inv.splice(i, 1); }
  else for (const k in p.eq) if (p.eq[k] === it) p.eq[k] = null;
  UI.dirty = true;
}

function equip(it) {
  const p = G.p, slot = it.kind; if (!(slot in p.eq)) return;
  const req = itemReq(it);
  if (p.level < req) { UI.msg(`Necesitas nivel ${req} para usar ${itemName(it)}.`, 'warn'); return; }
  if (slot === 'weapon' && it.wtype !== CLASSES[p.cls].weapon) { UI.msg(`Solo un ${WEAPON_CLASS[it.wtype]} puede usar esa arma.`, 'warn'); return; }
  p.inv.splice(p.inv.indexOf(it), 1);
  if (p.eq[slot]) p.inv.push(p.eq[slot]);
  p.eq[slot] = it; refresh(); Sfx.play('click');
}
function unequip(slot) {
  const p = G.p; if (!p.eq[slot]) return;
  if (p.inv.length >= INV_MAX) { UI.msg('Inventario lleno.', 'warn'); return; }
  p.inv.push(p.eq[slot]); p.eq[slot] = null; refresh(); Sfx.play('click');
}

function usePotion(t) {
  const p = G.p; if (G.potCd > 0 || p.hp <= 0) return;
  const it = p.inv.find(o => o.kind === 'potion' && o.pot === t);
  if (!it) { UI.msg(`No tienes ${POTIONS[t].name}. Cómprala con Lira en Vaelor.`, 'warn'); return; }
  G.potCd = 0.4;
  if (t === 'hp') p.hp = Math.min(ST.maxHp, p.hp + ST.maxHp * 0.35);
  else p.mp = Math.min(ST.maxMp, p.mp + ST.maxMp * 0.4);
  it.qty--; if (it.qty <= 0) p.inv.splice(p.inv.indexOf(it), 1);
  Sfx.play('potion'); UI.dirty = true;
}

// Gemas aplicadas directamente sobre un objeto
function applyGem(gemItem, target) {
  if (!isEquip(target)) { UI.msg('Las gemas solo se aplican sobre equipo.', 'warn'); return; }
  const g = gemItem.gem;
  if (g === 'caos') { UI.msg('La Gema del Caos se usa en la Forja de Morgo el Alquimista (Vaelor).', 'warn'); G.selGem = null; return; }
  if (g === 'bendicion') {
    if (target.lvl >= 6) { UI.msg('La Gema de Bendición funciona de +0 a +6. Ahora usa la Gema del Alma.', 'warn'); return; }
    target.lvl++; UI.msg(`¡Éxito! ${itemName(target)}`, 'good'); Sfx.play('success');
  } else if (g === 'alma') {
    if (target.lvl < 6 || target.lvl >= 9) { UI.msg('La Gema del Alma funciona de +6 a +9.', 'warn'); return; }
    if (Math.random() < (target.luck ? 0.75 : 0.5)) { target.lvl++; UI.msg(`¡Éxito! ${itemName(target)}`, 'good'); Sfx.play('success'); }
    else { target.lvl--; UI.msg(`Falló... el objeto bajó a +${target.lvl}.`, 'bad'); Sfx.play('fail'); }
  } else if (g === 'vida') {
    if (target.add >= 4) { UI.msg('La Opción adicional ya está al máximo.', 'warn'); return; }
    if (Math.random() < 0.5) { target.add++; UI.msg(`¡Opción adicional +${target.add * 4}!`, 'good'); Sfx.play('success'); }
    else { UI.msg('La Gema de Vida se rompió sin efecto.', 'bad'); Sfx.play('fail'); }
  }
  consumeGem(g, 1);
  if (countGem(g) <= 0) G.selGem = null;
  refresh();
}

// ------------------------------------------------------------
//  Forja del Caos
// ------------------------------------------------------------
function findWings0() {
  const p = G.p;
  if (p.eq.wings && p.eq.wings.tier === 0) return p.eq.wings;
  return p.inv.find(o => o.kind === 'wings' && o.tier === 0) || null;
}
function forgeRecipes(it) {
  const R = [];
  const zen = G.p.zen;
  // 1. Mejora +10..+13
  {
    const ok = it && isEquip(it) && it.lvl >= 9 && it.lvl < 13;
    const n = it ? Math.max(1, it.lvl - 8) : 1;
    const cost = 10000 * n, chance = ok ? clamp(60 - (it.lvl - 9) * 10 + (it.luck ? 15 : 0), 10, 90) : 0;
    const need = [['caos', 1], ['bendicion', n], ['alma', n]];
    R.push({ id: 'up', name: 'Mejora superior (+10 a +13)', ok, chance, cost, need,
      req: 'Objeto +9 o más.', fail: 'Si falla, el objeto se destruye.' });
  }
  // 2. Alas del Alba
  {
    const ok = it && isEquip(it) && it.kind !== 'wings' && it.lvl >= 4;
    const chance = ok ? Math.min(85, 20 + it.lvl * 6 + (it.exc ? 15 : 0) + (it.luck ? 5 : 0)) : 0;
    R.push({ id: 'wings1', name: 'Crear Alas del Alba', ok, chance, cost: 15000, need: [['caos', 1]],
      req: 'Objeto +4 o más (mejor si es Excelente o tiene Suerte).', fail: 'Si falla, se pierde el objeto.' });
  }
  // 3. Alas del Fénix
  {
    const w = findWings0();
    const ok = it && isEquip(it) && it.kind !== 'wings' && it.lvl >= 7 && !!w;
    const chance = ok ? Math.min(70, 25 + (it.lvl - 7) * 8 + (it.exc ? 10 : 0)) : 0;
    R.push({ id: 'wings2', name: 'Crear Alas del Fénix', ok, chance, cost: 60000, need: [['caos', 3]],
      req: 'Alas del Alba + objeto +7 o más.', fail: 'Si falla, pierdes el objeto pero conservas tus alas.' });
  }
  for (const r of R) {
    r.missing = [];
    for (const [g, q] of r.need) if (countGem(g) < q) r.missing.push(`${q}× ${GEMS[g].name}`);
    if (zen < r.cost) r.missing.push(`${r.cost.toLocaleString('es')} zen`);
  }
  return R;
}
function forgeCombine(id) {
  const it = G.forgeSel; const r = forgeRecipes(it).find(x => x.id === id);
  if (!r || !r.ok || r.missing.length) return;
  const p = G.p;
  p.zen -= r.cost; for (const [g, q] of r.need) consumeGem(g, q);
  const win = Math.random() * 100 < r.chance;
  if (id === 'up') {
    if (win) { it.lvl++; UI.msg(`¡La Forja brilla! ${itemName(it)}`, 'good'); Sfx.play('success'); }
    else { removeItem(it); G.forgeSel = null; UI.msg('La Forja del Caos falló. El objeto se destruyó.', 'bad'); Sfx.play('fail'); }
  } else if (id === 'wings1') {
    removeItem(it); G.forgeSel = null;
    if (win) { addItem(makeWings(0)); UI.msg('¡Has creado las Alas del Alba!', 'good'); Sfx.play('success'); Sfx.play('gem'); }
    else { UI.msg('La Forja del Caos falló. Perdiste el objeto.', 'bad'); Sfx.play('fail'); }
  } else if (id === 'wings2') {
    removeItem(it); G.forgeSel = null;
    if (win) {
      const w = findWings0(); removeItem(w); addItem(makeWings(1));
      UI.msg('¡Has creado las Alas del Fénix!', 'good'); Sfx.play('success'); Sfx.play('gem');
    } else { UI.msg('La Forja del Caos falló. Tus alas siguen intactas.', 'bad'); Sfx.play('fail'); }
  }
  refresh(); save();
}

// ------------------------------------------------------------
//  Mapas y monstruos
// ------------------------------------------------------------
function tileAt(x, y) {
  const n = G.map.n, ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= n || iy >= n) return 4;
  return G.map.tiles[iy * n + ix];
}
function walkable(x, y) { return tileAt(x, y) < 3; }

function moveToward(e, tx, ty, speed, dt) {
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
  if (d < 0.05) return true;
  const s = Math.min(d, speed * dt), nx = e.x + dx / d * s, ny = e.y + dy / d * s;
  e.dir = Math.atan2(dy, dx);
  if (walkable(nx, ny)) { e.x = nx; e.y = ny; }
  else if (walkable(nx, e.y)) e.x = nx;
  else if (walkable(e.x, ny)) e.y = ny;
  else return true;
  return d <= s + 0.001;
}

function loadMap(id) {
  const def = MAPS[id], p = G.p;
  p.mapId = id;
  G.map = genMap(id); G.mapImg = renderMap(G.map);
  p.x = def.spawn.x + 0.5; p.y = def.spawn.y + 0.5;
  p.target = null; p.pick = null; p.mx = null; G.npcTarget = null;
  G.drops = []; G.proj = []; G.fx = []; G.texts = [];
  G.monsters = [];
  const list = def.monsters || [];
  list.forEach(([type, count], band) => { for (let i = 0; i < count; i++) G.monsters.push(newMonster(type, band, list.length)); });
  G.portalCd = 1.2;
  $('#mapname').textContent = def.name + (def.safe ? ' · zona segura' : '');
  UI.msg(`Entraste a ${def.name}.`, 'info');
  UI.closePanel('shop'); UI.closePanel('forge');
}

function bandPos(band, nb) {
  const def = G.map.def, n = G.map.n, sp = def.spawn, maxD = n * 0.9;
  const d0 = 10 + band * (maxD - 10) / nb, d1 = 10 + (band + 1) * (maxD - 10) / nb;
  for (let k = 0; k < 400; k++) {
    const a = Math.random() * Math.PI * 2, d = rand(d0, d1);
    const x = sp.x + Math.cos(a) * d, y = sp.y + Math.sin(a) * d;
    if (x > 3 && y > 3 && x < n - 3 && y < n - 3 && walkable(x, y)) return { x, y };
  }
  for (let k = 0; k < 500; k++) {
    const x = rand(3, n - 3), y = rand(3, n - 3);
    if (walkable(x, y) && Math.hypot(x - sp.x, y - sp.y) > 10) return { x, y };
  }
  return { x: sp.x + 6, y: sp.y };
}

function newMonster(type, band, nb) {
  const d = MONSTERS[type], pos = bandPos(band, nb);
  return {
    id: uid++, type, d, band, nb, x: pos.x, y: pos.y, hx: pos.x, hy: pos.y,
    hp: d.hp, maxHp: d.hp, dead: false, respawn: 0, atkCd: 0, aggro: false,
    wx: pos.x, wy: pos.y, wt: rand(0, 3), hitFlash: 0, anim: Math.random() * 10, dir: 0
  };
}
function respawnMonster(m) {
  const pos = bandPos(m.band, m.nb);
  Object.assign(m, { x: pos.x, y: pos.y, hx: pos.x, hy: pos.y, hp: m.maxHp, dead: false, aggro: false, wx: pos.x, wy: pos.y });
}

function travel(to) { loadMap(to); save(); }

// ------------------------------------------------------------
//  Combate
// ------------------------------------------------------------
function roll(mult) {
  const crit = Math.random() * 100 < ST.crit;
  const base = crit ? ST.maxDmg * 1.2 : rand(ST.minDmg, ST.maxDmg);
  return { d: base * ST.dmgMult * mult, crit };
}
function addText(x, y, txt, col, size = 14, oy = 0) { G.texts.push({ x, y, txt, col, size, oy, t: 0, life: 1.1 }); }

function hitMonster(m, r) {
  if (m.dead) return;
  const dmg = Math.max(1, Math.round(r.d - m.d.def * 0.6));
  m.hp -= dmg; m.hitFlash = 0.12; m.aggro = true;
  addText(m.x, m.y, r.crit ? `${dmg}!` : `${dmg}`, r.crit ? '#4fc3f7' : '#ffeb3b', r.crit ? 19 : 14, -30 * (m.d.size || 0.8));
  if (m.hp <= 0) killMonster(m);
}

function attack(m) {
  const p = G.p, c = CLASSES[p.cls];
  p.atkCd = ST.atkDelay; p.anim = 0.25; p.dir = Math.atan2(m.y - p.y, m.x - p.x);
  const r = roll(1);
  if (c.ranged) {
    G.proj.push({ x: p.x, y: p.y, target: m, dmg: r, col: c.proj, kind: p.cls === 'arquera' ? 'arrow' : 'orb', speed: 13, life: 2 });
    Sfx.play(p.cls === 'arquera' ? 'swing' : 'magic');
  } else { hitMonster(m, r); Sfx.play('hit'); }
}

function castSkill() {
  const p = G.p; if (G.state !== 'play' || p.hp <= 0) return;
  const s = CLASSES[p.cls].skill;
  if (G.map.def.safe) { UI.msg('No puedes usar habilidades en la ciudad.', 'warn'); return; }
  if (p.skillCd > 0) return;
  if (p.mp < s.mana) { UI.msg('Maná insuficiente. Usa una Poción Azul (W).', 'warn'); return; }
  p.mp -= s.mana; p.skillCd = s.cd; p.anim = 0.35;
  const w = s2w(G.mouse.x, G.mouse.y);
  p.dir = Math.atan2(w.y - p.y, w.x - p.x);
  if (s.type === 'spin') {
    G.fx.push({ type: 'ring', x: p.x, y: p.y, r: s.radius, col: s.color, t: 0, life: 0.45 });
    for (const m of G.monsters) if (!m.dead && dist(p, m) <= s.radius) hitMonster(m, roll(s.mult));
    Sfx.play('hit'); Sfx.play('swing');
  } else if (s.type === 'nova') {
    let tx = w.x, ty = w.y; const d = Math.hypot(tx - p.x, ty - p.y);
    if (d > s.range) { tx = p.x + (tx - p.x) / d * s.range; ty = p.y + (ty - p.y) / d * s.range; }
    G.fx.push({ type: 'nova', x: tx, y: ty, r: s.radius, col: s.color, t: 0, life: 0.55 });
    for (const m of G.monsters) if (!m.dead && Math.hypot(m.x - tx, m.y - ty) <= s.radius) hitMonster(m, roll(s.mult));
    Sfx.play('magic');
  } else if (s.type === 'multi') {
    const a0 = Math.atan2(w.y - p.y, w.x - p.x);
    for (let i = 0; i < s.count; i++) {
      const a = a0 + (i - (s.count - 1) / 2) * 0.17;
      G.proj.push({ x: p.x, y: p.y, vx: Math.cos(a) * 14, vy: Math.sin(a) * 14, dmg: roll(s.mult), col: s.color, kind: 'arrow', life: 0.6 });
    }
    Sfx.play('swing');
  }
}

function monsterHit(m) {
  const p = G.p;
  if (Math.random() * 100 < ST.dodge) { addText(p.x, p.y, 'Esquivado', '#b0bec5', 12, -55); return; }
  const r = rand(m.d.dmg[0], m.d.dmg[1]);
  const dmg = Math.max(1, Math.round((r - ST.def * 0.5) * (1 - ST.absorb)));
  p.hp -= dmg; G.hurt = 0.25;
  addText(p.x, p.y, `-${dmg}`, '#ff5252', 14, -55);
  Sfx.play('hurt');
  if (p.hp <= 0) playerDie();
}

function killMonster(m) {
  m.dead = true; m.respawn = m.d.boss ? 90 : rand(8, 14);
  const p = G.p; if (p.target === m) p.target = null;
  const diff = p.level - m.d.lvl, mult = diff > 10 ? Math.max(0.1, 1 - (diff - 10) * 0.06) : 1;
  const exp = Math.max(1, Math.round(m.d.exp * mult * EXP_RATE));
  addText(m.x, m.y, `+${exp} EXP`, '#b2ff59', 12, -50);
  gainExp(exp);
  if (m.d.boss) UI.msg(`¡${p.name} derrotó al ${m.d.name}!`, 'good');
  dropLoot(m);
}

function randomEquip(L, boss) {
  let tier = 0;
  for (let i = TIER_REQ.length - 1; i >= 0; i--) if (L + 5 >= TIER_REQ[i]) { tier = i; break; }
  if (!boss && tier > 0 && Math.random() < 0.3) tier--;
  const kinds = ['weapon', 'helm', 'armor', 'boots'], kind = kinds[randi(0, 3)];
  const maxL = Math.min(6, Math.floor(L / 12));
  const o = {
    lvl: randi(0, maxL), luck: Math.random() < 0.25, exc: Math.random() < (boss ? 0.35 : 0.04),
    add: Math.random() < 0.3 ? randi(1, Math.min(2, 1 + Math.floor(L / 40))) : 0
  };
  if (kind === 'weapon') {
    const types = ['espada', 'baculo', 'arco'];
    o.wtype = Math.random() < 0.55 ? CLASSES[G.p.cls].weapon : types[randi(0, 2)];
  }
  return makeEquip(kind, tier, o);
}

function dropLoot(m) {
  const L = m.d.lvl, boss = !!m.d.boss, out = [];
  const rolls = boss ? 8 : 1;
  for (let r = 0; r < rolls; r++) {
    if (Math.random() < 0.45) out.push({ zen: Math.round(L * rand(6, 14) + 5) });
    if (Math.random() < (boss ? 0.9 : 0.11)) out.push({ item: randomEquip(L, boss) });
    if (Math.random() < 0.09) out.push({ item: makePotion(Math.random() < 0.6 ? 'hp' : 'mp') });
    const gm = boss ? 6 : 1 + L / 80, gr = Math.random();
    if (gr < 0.020 * gm) out.push({ item: makeGem('bendicion') });
    else if (gr < 0.035 * gm) out.push({ item: makeGem('alma') });
    else if (gr < 0.047 * gm) out.push({ item: makeGem('caos') });
    else if (gr < 0.055 * gm) out.push({ item: makeGem('vida') });
  }
  out.forEach((dd, i) => {
    const a = Math.random() * 6.28, rr = i ? rand(0.4, 1.3) : 0;
    let x = m.x + Math.cos(a) * rr, y = m.y + Math.sin(a) * rr;
    if (!walkable(x, y)) { x = m.x; y = m.y; }
    G.drops.push({ id: uid++, x, y, t: 0, ...dd });
    if (dd.item && dd.item.kind === 'gem') {
      Sfx.play('gem'); G.fx.push({ type: 'beam', x, y, col: GEMS[dd.item.gem].color, t: 0, life: 1.6 });
    } else if (dd.item && (dd.item.exc || dd.item.lvl >= 4)) Sfx.play('drop');
  });
}

function pickup(dr) {
  const i = G.drops.indexOf(dr); if (i < 0) return;
  if (dr.zen) { G.p.zen += dr.zen; Sfx.play('zen'); addText(dr.x, dr.y, `+${dr.zen} zen`, '#ffd54f', 12, -20); }
  else {
    const name = itemName(dr.item), col = itemColor(dr.item);
    if (!addItem(dr.item)) return;
    UI.msg(`Recogiste: <span style="color:${col}">${name}</span>`, 'item'); Sfx.play('click');
  }
  G.drops.splice(i, 1);
}
function pickNearest() {
  let best = null, bd = 4;
  for (const d of G.drops) { const dd = dist(G.p, d); if (dd < bd) { bd = dd; best = d; } }
  if (best) { G.p.pick = best; G.p.target = null; }
}

function playerDie() {
  const p = G.p; p.hp = 0; G.state = 'dead'; G.deadT = 4;
  p.target = null; p.mx = null; p.pick = null;
  const loss = Math.floor(expNeed(p.level) * 0.04); p.exp = Math.max(0, p.exp - loss);
  Sfx.play('die');
  $('#death-info').textContent = `Perdiste ${loss.toLocaleString('es')} de experiencia. Reaparecerás en Vaelor...`;
  $('#death').classList.remove('hidden');
}

// ------------------------------------------------------------
//  Actualización
// ------------------------------------------------------------
function updatePlayer(dt) {
  const p = G.p;
  p.atkCd -= dt; p.skillCd -= dt; p.anim = Math.max(0, (p.anim || 0) - dt);
  const spd = 4.2 * (p.eq.wings ? 1.2 : 1);
  let moving = false;
  if (G.hold && G.mouse.down) { const w = s2w(G.mouse.x, G.mouse.y); p.mx = w.x; p.my = w.y; }

  if (p.target) {
    const m = p.target;
    if (m.dead) p.target = null;
    else {
      const d = dist(p, m), range = CLASSES[p.cls].range;
      if (d > range) { moveToward(p, m.x, m.y, spd, dt); moving = true; }
      else if (p.atkCd <= 0) attack(m);
    }
  } else if (p.pick) {
    if (!G.drops.includes(p.pick)) p.pick = null;
    else if (dist(p, p.pick) < 0.7) { pickup(p.pick); p.pick = null; }
    else { moveToward(p, p.pick.x, p.pick.y, spd, dt); moving = true; }
  } else if (G.npcTarget) {
    const n = G.npcTarget;
    if (Math.hypot(p.x - n.x - 0.5, p.y - n.y - 0.5) < 1.8) { UI.openPanel(n.panel); G.npcTarget = null; }
    else { moveToward(p, n.x + 0.5, n.y + 0.5, spd, dt); moving = true; }
  } else if (p.mx != null) {
    const arrived = moveToward(p, p.mx, p.my, spd, dt); moving = !arrived;
    if (arrived && !(G.hold && G.mouse.down)) p.mx = null;
  }
  p.moving = moving; if (moving) p.walk = (p.walk || 0) + dt * 11;

  for (const dr of G.drops) if (dr.zen && dist(p, dr) < 0.6) { pickup(dr); break; }

  G.portalCd -= dt;
  if (G.portalCd <= 0) for (const pt of G.map.def.portals) {
    if (Math.hypot(p.x - pt.x - 0.5, p.y - pt.y - 0.5) < 0.9) {
      if (p.level < (pt.req || 1)) {
        if (G.t - G.portalWarn > 2.5) { UI.msg(`Necesitas nivel ${pt.req} para entrar a ${MAPS[pt.to].name}.`, 'warn'); G.portalWarn = G.t; }
      } else { Sfx.play('portal'); travel(pt.to); return; }
    }
  }
  const regen = G.map.def.safe ? 0.06 : 0.006;
  p.hp = Math.min(ST.maxHp, p.hp + ST.maxHp * regen * dt);
  p.mp = Math.min(ST.maxMp, p.mp + ST.maxMp * 0.025 * dt);
}

function updateMonsters(dt) {
  const p = G.p, alive = p.hp > 0 && G.state === 'play';
  for (const m of G.monsters) {
    if (m.dead) { m.respawn -= dt; if (m.respawn <= 0) respawnMonster(m); continue; }
    m.atkCd -= dt; m.hitFlash = Math.max(0, m.hitFlash - dt); m.anim += dt;
    const d = m.d, dp = dist(m, p), dh = Math.hypot(m.x - m.hx, m.y - m.hy);
    const aggroR = d.aggroR || 5, range = (d.size || 0.8) * 0.6 + 0.8, spd = d.speed || 1.8;
    if (m.aggro && (dp > aggroR * 2.5 || dh > 16 || !alive)) m.aggro = false;
    if (alive && !m.aggro && dp < aggroR) m.aggro = true;
    if (m.aggro) {
      if (dp > range) { moveToward(m, p.x, p.y, spd, dt); m.moving = true; }
      else { m.moving = false; m.dir = Math.atan2(p.y - m.y, p.x - m.x); if (m.atkCd <= 0) { m.atkCd = d.boss ? 1.1 : 1.4; monsterHit(m); } }
    } else {
      m.wt -= dt;
      if (dh > 10) { m.wx = m.hx; m.wy = m.hy; }
      else if (m.wt <= 0) { m.wt = rand(2, 5); m.wx = m.hx + rand(-3, 3); m.wy = m.hy + rand(-3, 3); }
      const arrived = moveToward(m, m.wx, m.wy, spd * (dh > 10 ? 1.2 : 0.4), dt);
      m.moving = !arrived;
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.05 * dt);
    }
  }
}

function updateProjectiles(dt) {
  for (let i = G.proj.length - 1; i >= 0; i--) {
    const pr = G.proj[i]; pr.life -= dt; let done = pr.life <= 0;
    if (pr.target) {
      const m = pr.target;
      if (m.dead) done = true;
      else {
        const dx = m.x - pr.x, dy = m.y - pr.y, d = Math.hypot(dx, dy);
        if (d < 0.45) { hitMonster(m, pr.dmg); done = true; }
        else { pr.x += dx / d * pr.speed * dt; pr.y += dy / d * pr.speed * dt; pr.a = Math.atan2(dy, dx); }
      }
    } else {
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.a = Math.atan2(pr.vy, pr.vx);
      if (!walkable(pr.x, pr.y)) done = true;
      for (const m of G.monsters) if (!m.dead && Math.hypot(m.x - pr.x, m.y - pr.y) < 0.6) { hitMonster(m, pr.dmg); done = true; break; }
    }
    if (done) G.proj.splice(i, 1);
  }
}

function update(dt) {
  G.t += dt; G.potCd -= dt; G.hurt = Math.max(0, G.hurt - dt);
  if (G.state === 'dead') {
    G.deadT -= dt;
    if (G.deadT <= 0) {
      G.state = 'play'; $('#death').classList.add('hidden');
      G.p.hp = ST.maxHp; G.p.mp = ST.maxMp; loadMap('ciudad'); save();
    }
  } else updatePlayer(dt);
  updateMonsters(dt);
  updateProjectiles(dt);
  for (let i = G.texts.length - 1; i >= 0; i--) { G.texts[i].t += dt; if (G.texts[i].t > G.texts[i].life) G.texts.splice(i, 1); }
  for (let i = G.fx.length - 1; i >= 0; i--) { G.fx[i].t += dt; if (G.fx[i].t > G.fx[i].life) G.fx.splice(i, 1); }
  for (let i = G.drops.length - 1; i >= 0; i--) { G.drops[i].t += dt; if (G.drops[i].t > 120) G.drops.splice(i, 1); }
  G.saveT += dt; if (G.saveT > 10) { G.saveT = 0; save(); }
}

// ------------------------------------------------------------
//  Proyección isométrica
// ------------------------------------------------------------
function w2s(x, y) { return { x: (x - y) * TW / 2 - G.cam.x + W / 2, y: (x + y) * TH / 2 - G.cam.y + H / 2 }; }
function s2w(sx, sy) {
  const dx = sx - W / 2 + G.cam.x, dy = sy - H / 2 + G.cam.y;
  return { x: (dx / (TW / 2) + dy / (TH / 2)) / 2, y: (dy / (TH / 2) - dx / (TW / 2)) / 2 };
}

function pickAt(sx, sy) {
  for (const L of G.labels) if (sx >= L.x && sx <= L.x + L.w && sy >= L.y && sy <= L.y + L.h) return { type: 'drop', obj: L.drop };
  if (G.map.def.npcs) for (const n of G.map.def.npcs) {
    const s = w2s(n.x + 0.5, n.y + 0.5);
    if (Math.hypot(sx - s.x, sy - (s.y - 25)) < 26) return { type: 'npc', obj: n };
  }
  let best = null, bd = 1e9;
  for (const m of G.monsters) {
    if (m.dead) continue;
    const s = w2s(m.x, m.y), sz = m.d.size || 0.8, d = Math.hypot(sx - s.x, sy - (s.y - 22 * sz));
    if (d < 28 * sz + 8 && d < bd) { bd = d; best = m; }
  }
  if (best) return { type: 'mon', obj: best };
  return null;
}

// ------------------------------------------------------------
//  Dibujo
// ------------------------------------------------------------
function glowColor(lvl) {
  if (lvl >= 11) return `hsl(${(G.t * 140) % 360},100%,65%)`;
  if (lvl >= 9) return '#ffd54f';
  if (lvl >= 7) return '#fff59d';
  return null;
}
function screenFlip(dir) { return (Math.cos(dir) - Math.sin(dir)) < 0; }

function drawWings(w) {
  const flap = Math.sin(G.t * 3.2) * 0.12, info = WINGS[w.tier];
  ctx.save(); ctx.translate(0, -30);
  if (w.tier === 1) { ctx.shadowColor = '#ff6d00'; ctx.shadowBlur = 18; }
  else if (w.lvl >= 7) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 12; }
  for (const side of [-1, 1]) {
    ctx.save(); ctx.scale(side, 1); ctx.rotate(-flap);
    const gr = ctx.createLinearGradient(0, 0, 50, -30);
    if (w.tier === 1) { gr.addColorStop(0, '#ffeb3b'); gr.addColorStop(0.5, '#ff7043'); gr.addColorStop(1, '#b71c1c'); }
    else { gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, info.color); }
    ctx.fillStyle = gr; ctx.beginPath();
    ctx.moveTo(2, 0); ctx.bezierCurveTo(14, -30, 42, -38, 52, -22);
    ctx.bezierCurveTo(42, -16, 44, -6, 37, 0); ctx.bezierCurveTo(30, 5, 22, 12, 2, 7);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1;
    for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(6, 2); ctx.lineTo(14 + k * 9, -24 + k * 6); ctx.stroke(); }
    ctx.restore();
  }
  ctx.restore();
}

function drawHumanoid(x, y, o) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 6, 0, 0, 7); ctx.fill();
  if (screenFlip(o.dir || 0)) ctx.scale(-1, 1);
  // aura de set completo +9
  const a = o.armor, h = o.helm, b = o.boots;
  if (a && h && b && Math.min(a.lvl, h.lvl, b.lvl) >= 9) {
    const gr = ctx.createRadialGradient(0, -24, 4, 0, -24, 34);
    gr.addColorStop(0, 'rgba(255,215,64,0.45)'); gr.addColorStop(1, 'rgba(255,215,64,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, -24, 34, 0, 7); ctx.fill();
  }
  if (o.wings) drawWings(o.wings);
  const sw = Math.sin(o.walk || 0) * 4;
  // piernas y botas
  ctx.fillStyle = '#37474f';
  ctx.fillRect(-6 + sw * 0.5, -16, 5, 16); ctx.fillRect(1 - sw * 0.5, -16, 5, 16);
  ctx.fillStyle = b ? TIER_COLOR[b.tier] : '#3e2723';
  ctx.fillRect(-7 + sw * 0.5, -5, 7, 5); ctx.fillRect(0 - sw * 0.5, -5, 7, 5);
  // torso
  const bodyCol = a ? TIER_COLOR[a.tier] : o.color;
  ctx.fillStyle = bodyCol; ctx.beginPath(); ctx.roundRect(-9, -37, 18, 22, 4); ctx.fill();
  if (a && a.exc) { ctx.strokeStyle = '#76ff03'; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-9, -20, 18, 3);
  if (a && a.tier >= 3) { ctx.fillStyle = bodyCol; ctx.beginPath(); ctx.arc(-9, -34, 5, 0, 7); ctx.arc(9, -34, 5, 0, 7); ctx.fill(); }
  // cabeza
  ctx.fillStyle = '#f1c27d'; ctx.beginPath(); ctx.arc(0, -43, 7, 0, 7); ctx.fill();
  ctx.fillStyle = '#222'; ctx.fillRect(2, -45, 2, 2);
  if (h) {
    ctx.fillStyle = TIER_COLOR[h.tier]; ctx.beginPath(); ctx.arc(0, -45, 8, Math.PI, 0); ctx.fill();
    ctx.fillRect(-8, -46, 16, 3);
    if (h.tier >= 2) { ctx.fillStyle = '#e53935'; ctx.fillRect(-1, -58, 3, 6); }
  } else if (o.cls === 'hechicero') {
    ctx.fillStyle = '#4527a0'; ctx.beginPath(); ctx.moveTo(-9, -46); ctx.lineTo(3, -64); ctx.lineTo(9, -46); ctx.fill();
  } else if (o.cls === 'arquera') {
    ctx.fillStyle = '#fdd835'; ctx.beginPath(); ctx.arc(0, -46, 7.5, Math.PI, 0); ctx.fill(); ctx.fillRect(-8, -46, 4, 16);
  } else if (o.cls === 'caballero') {
    ctx.fillStyle = '#5d4037'; ctx.beginPath(); ctx.arc(0, -46, 7.5, Math.PI, 0); ctx.fill();
  } else if (o.hair) { ctx.fillStyle = o.hair; ctx.beginPath(); ctx.arc(0, -46, 7.5, Math.PI, 0); ctx.fill(); }
  // arma
  const w = o.weapon;
  if (w) {
    const gc = glowColor(w.lvl);
    if (gc) { ctx.shadowColor = gc; ctx.shadowBlur = w.lvl >= 11 ? 22 : w.lvl >= 9 ? 16 : 9; }
    if (w.wtype === 'espada') {
      const swing = o.atk > 0 ? (1 - o.atk / 0.25) * 2.0 : 0;
      ctx.save(); ctx.translate(9, -26); ctx.rotate(-0.9 + swing);
      ctx.fillStyle = '#8d6e63'; ctx.fillRect(-1.5, -2, 3, 8);
      ctx.fillStyle = '#ffca28'; ctx.fillRect(-5, -3, 10, 2.5);
      ctx.fillStyle = gc || (w.tier >= 4 ? '#ef9a9a' : '#cfd8dc');
      ctx.beginPath(); ctx.moveTo(-2, -3); ctx.lineTo(0, -30 - w.tier * 3); ctx.lineTo(2, -3); ctx.fill();
      ctx.restore();
    } else if (w.wtype === 'baculo') {
      ctx.strokeStyle = '#6d4c41'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(11, -6); ctx.lineTo(11, -52); ctx.stroke();
      ctx.fillStyle = gc || ['#90caf9', '#80deea', '#b388ff', '#ea80fc', '#ff8a80'][w.tier];
      ctx.beginPath(); ctx.arc(11, -55, 4.5 + (o.atk > 0 ? 2 : 0), 0, 7); ctx.fill();
    } else {
      ctx.strokeStyle = gc || ['#a1887f', '#8d6e63', '#aed581', '#80cbc4', '#ef9a9a'][w.tier]; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(8, -26, 15, -1.2, 1.2); ctx.stroke();
      ctx.strokeStyle = '#eeeeee'; ctx.lineWidth = 0.8;
      const pull = o.atk > 0 ? 5 : 0;
      ctx.beginPath(); ctx.moveTo(8 + 15 * Math.cos(-1.2), -26 + 15 * Math.sin(-1.2)); ctx.lineTo(8 - pull, -26);
      ctx.lineTo(8 + 15 * Math.cos(1.2), -26 + 15 * Math.sin(1.2)); ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }
  ctx.restore();
  if (o.label) {
    ctx.font = 'bold 12px Segoe UI, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(o.label, x + 1, y - 69);
    ctx.fillStyle = o.labelCol || '#fff'; ctx.fillText(o.label, x, y - 70);
  }
}

function drawMonster(m) {
  const d = m.d, s = w2s(m.x, m.y), sz = d.size || 0.8;
  const bob = Math.sin(m.anim * (m.moving ? 10 : 3)) * (m.moving ? 2 : 1);
  const col = m.hitFlash > 0 ? '#ffffff' : d.color;
  ctx.save(); ctx.translate(s.x, s.y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, 0, 16 * sz, 7 * sz, 0, 0, 7); ctx.fill();
  ctx.scale(sz, sz);
  if (screenFlip(m.dir || 0)) ctx.scale(-1, 1);
  ctx.translate(0, bob);
  switch (d.shape) {
    case 'spider':
      ctx.strokeStyle = col; ctx.lineWidth = 2.5;
      for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) {
        const k = Math.sin(m.anim * 12 + i) * 3;
        ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(sd * (14 + i * 3), -18 + i * 4 + k); ctx.lineTo(sd * (18 + i * 3), -2 + i * 2); ctx.stroke();
      }
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, -12, 13, 10, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(10, -14, 6, 0, 7); ctx.fill();
      ctx.fillStyle = '#ff1744'; ctx.fillRect(12, -16, 2, 2); ctx.fillRect(14, -14, 2, 2);
      break;
    case 'beast': {
      const lg = Math.sin(m.anim * 12) * (m.moving ? 4 : 0);
      ctx.fillStyle = col;
      ctx.fillRect(-12 + lg, -10, 5, 10); ctx.fillRect(7 - lg, -10, 5, 10);
      ctx.beginPath(); ctx.ellipse(0, -16, 18, 10, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(17, -24, 8, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(13, -30); ctx.lineTo(15, -38); ctx.lineTo(19, -31); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-17, -18); ctx.lineTo(-26, -24); ctx.lineTo(-17, -13); ctx.fill();
      ctx.fillStyle = '#ffeb3b'; ctx.fillRect(19, -27, 2.5, 2.5);
      ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.beginPath(); ctx.ellipse(0, -12, 16, 5, 0, 0, 3.14); ctx.fill();
      break;
    }
    case 'golem':
      ctx.fillStyle = col;
      ctx.fillRect(-11, -14, 8, 14); ctx.fillRect(3, -14, 8, 14);
      ctx.fillRect(-15, -42, 30, 28); ctx.fillRect(-22, -40, 7, 24); ctx.fillRect(15, -40, 7, 24);
      ctx.fillRect(-8, -54, 16, 12);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(-15, -28, 30, 3); ctx.fillRect(0, -42, 2, 28);
      ctx.fillStyle = '#ff9800'; ctx.fillRect(1, -50, 4, 3);
      break;
    case 'ghost': {
      ctx.globalAlpha = 0.8; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(0, -34, 14, Math.PI, 0);
      for (let i = 0; i <= 6; i++) ctx.lineTo(14 - i * (28 / 6), -8 + Math.sin(m.anim * 6 + i) * 4 * (i % 2 ? 1 : -1));
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#01579b'; ctx.beginPath(); ctx.arc(-4, -36, 3, 0, 7); ctx.arc(6, -36, 3, 0, 7); ctx.fill();
      break;
    }
    case 'boss': case 'humanoid': default: {
      const lg = Math.sin(m.anim * 10) * (m.moving ? 3 : 0);
      ctx.fillStyle = d.shape === 'boss' ? '#0d47a1' : '#4e342e';
      ctx.fillRect(-6 + lg, -14, 5, 14); ctx.fillRect(1 - lg, -14, 5, 14);
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(-9, -34, 18, 21, 4); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -40, 7, 0, 7); ctx.fill();
      ctx.fillStyle = d.shape === 'boss' ? '#80d8ff' : '#d50000'; ctx.fillRect(1, -42, 2.5, 2.5); ctx.fillRect(-4, -42, 2.5, 2.5);
      ctx.strokeStyle = m.type === 'brujo' ? '#ce93d8' : '#9e9e9e'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(10, -18); ctx.lineTo(16, -42); ctx.stroke();
      if (d.shape === 'boss') {
        ctx.fillStyle = '#ffd600'; ctx.beginPath();
        ctx.moveTo(-7, -46); ctx.lineTo(-7, -53); ctx.lineTo(-3, -49); ctx.lineTo(0, -55); ctx.lineTo(3, -49); ctx.lineTo(7, -53); ctx.lineTo(7, -46); ctx.fill();
        ctx.fillStyle = 'rgba(128,216,255,0.35)'; ctx.beginPath(); ctx.arc(0, -26, 26 + Math.sin(G.t * 4) * 3, 0, 7); ctx.fill();
      }
    }
  }
  ctx.restore();
  const hov = G.hover && G.hover.obj === m, tgt = G.p.target === m;
  if (hov || tgt || m.hp < m.maxHp || d.boss) {
    const bw = 40 * Math.max(1, sz), by = s.y - 58 * sz - 10;
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(s.x - bw / 2 - 1, by - 1, bw + 2, 6);
    ctx.fillStyle = '#e53935'; ctx.fillRect(s.x - bw / 2, by, bw * Math.max(0, m.hp / m.maxHp), 4);
    if (hov || tgt || d.boss) {
      ctx.font = 'bold 12px Segoe UI, sans-serif'; ctx.textAlign = 'center';
      const diff = d.lvl - G.p.level;
      ctx.fillStyle = diff > 8 ? '#ff5252' : diff > 2 ? '#ffb74d' : diff < -10 ? '#9e9e9e' : '#ffffff';
      ctx.fillText(`${d.name}  Nv ${d.lvl}`, s.x, by - 5);
    }
  }
  if (tgt) {
    ctx.strokeStyle = 'rgba(255,82,82,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 18 * sz + 4, 8 * sz + 2, 0, 0, 7); ctx.stroke();
  }
}

function drawPortal(pt) {
  const s = w2s(pt.x + 0.5, pt.y + 0.5), to = MAPS[pt.to];
  const col = { ciudad: '#ffd54f', bosque: '#66bb6a', cavernas: '#ff7043', ruinas: '#4fc3f7' }[pt.to];
  ctx.save(); ctx.translate(s.x, s.y);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = col; ctx.globalAlpha = 0.35 + i * 0.2; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 0, 24 - i * 6, 11 - i * 3, 0, G.t * (2 + i), G.t * (2 + i) + 4.5); ctx.stroke();
  }
  const gr = ctx.createLinearGradient(0, 0, 0, -60);
  gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 0.3 + Math.sin(G.t * 3) * 0.1; ctx.fillStyle = gr; ctx.fillRect(-16, -60, 32, 60);
  ctx.restore();
  ctx.font = 'bold 12px Segoe UI, sans-serif'; ctx.textAlign = 'center';
  const locked = G.p.level < (pt.req || 1);
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(`→ ${to.name}`, s.x + 1, s.y - 65);
  ctx.fillStyle = locked ? '#ff8a80' : col; ctx.fillText(`→ ${to.name}`, s.x, s.y - 66);
  if (pt.req > 1) { ctx.font = '11px Segoe UI, sans-serif'; ctx.fillStyle = locked ? '#ff8a80' : '#cfd8dc'; ctx.fillText(`Nivel ${pt.req}+`, s.x, s.y - 52); }
}

function drawDrop(d) {
  const s = w2s(d.x, d.y);
  if (d.zen) {
    ctx.fillStyle = '#ffca28';
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(s.x - 5 + (i % 2) * 8, s.y - 2 - Math.floor(i / 2) * 3, 4, 2.2, 0, 0, 7); ctx.fill(); }
    return;
  }
  const it = d.item;
  if (it.kind === 'gem') {
    const c = GEMS[it.gem].color, sp = Math.sin(G.t * 4 + d.id) * 2;
    ctx.save(); ctx.translate(s.x, s.y - 8 + sp); ctx.shadowColor = c; ctx.shadowBlur = 14; ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(6, 0); ctx.lineTo(0, 7); ctx.lineTo(-6, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(2, -1); ctx.lineTo(-3, 0); ctx.fill();
    ctx.restore();
  } else if (it.kind === 'potion') {
    ctx.fillStyle = POTIONS[it.pot].color; ctx.beginPath(); ctx.arc(s.x, s.y - 5, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#ddd'; ctx.fillRect(s.x - 2, s.y - 13, 4, 4);
  } else {
    const c = itemColor(it);
    ctx.save(); ctx.translate(s.x, s.y - 4);
    if (it.exc || it.lvl >= 7) { ctx.shadowColor = c; ctx.shadowBlur = 10; }
    ctx.fillStyle = it.kind === 'weapon' ? '#b0bec5' : TIER_COLOR[it.tier] || '#ccc';
    ctx.strokeStyle = c; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(-8, -5, 16, 9, 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function drawFx(f) {
  const k = f.t / f.life, s = w2s(f.x, f.y);
  ctx.save();
  if (f.type === 'ring' || f.type === 'nova') {
    const rx = f.r * 45 * (f.type === 'ring' ? k : 0.5 + k * 0.5), ry = rx / 2;
    if (f.type === 'nova') {
      const gr = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, rx);
      gr.addColorStop(0, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.5, f.col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 1 - k; ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(s.x, s.y, rx, ry, 0, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.col; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, rx, ry, 0, 0, 7); ctx.stroke();
  } else if (f.type === 'beam') {
    const gr = ctx.createLinearGradient(0, s.y, 0, s.y - 160);
    gr.addColorStop(0, f.col); gr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = (1 - k) * 0.8; ctx.fillStyle = gr; ctx.fillRect(s.x - 7, s.y - 160, 14, 160);
  } else if (f.type === 'levelup') {
    const p = G.p, ps = w2s(p.x, p.y);
    for (let i = 0; i < 3; i++) {
      const kk = (k + i * 0.2) % 1;
      ctx.globalAlpha = 1 - kk; ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(ps.x, ps.y - kk * 70, 22, 9, 0, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1 - k; ctx.font = 'bold 20px Segoe UI, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f'; ctx.fillText('¡NIVEL ' + G.p.level + '!', ps.x, ps.y - 90 - k * 20);
  }
  ctx.restore();
}

function render() {
  ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, W, H);
  if (!G.map || !G.p) return;
  const p = G.p;
  G.cam.x = (p.x - p.y) * TW / 2; G.cam.y = (p.x + p.y) * TH / 2;
  ctx.drawImage(G.mapImg, Math.round(-G.cam.x + W / 2 - G.map.offX), Math.round(-G.cam.y + H / 2 - G.map.offY));

  // destino de movimiento
  if (p.mx != null && !p.target) {
    const s = w2s(p.mx, p.my); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 8, 4, 0, 0, 7); ctx.stroke();
  }
  for (const pt of G.map.def.portals) drawPortal(pt);
  for (const d of G.drops) drawDrop(d);

  G.hover = G.state === 'play' ? pickAt(G.mouse.x, G.mouse.y) : null;
  const ents = [];
  for (const m of G.monsters) if (!m.dead) ents.push({ k: m.x + m.y, f: () => drawMonster(m) });
  if (G.map.def.npcs) for (const n of G.map.def.npcs) ents.push({
    k: n.x + n.y + 1, f: () => {
      const s = w2s(n.x + 0.5, n.y + 0.5);
      drawHumanoid(s.x, s.y, { color: n.color, hair: '#212121', dir: 0.8, label: n.name, labelCol: '#80d8ff' });
      ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd54f';
      ctx.fillText('!', s.x, s.y - 84 + Math.sin(G.t * 3) * 3);
    }
  });
  ents.push({
    k: p.x + p.y, f: () => {
      if (p.hp <= 0) return;
      const s = w2s(p.x, p.y);
      drawHumanoid(s.x, s.y, {
        cls: p.cls, color: CLASSES[p.cls].color, armor: p.eq.armor, helm: p.eq.helm, boots: p.eq.boots,
        weapon: p.eq.weapon, wings: p.eq.wings, walk: p.moving ? p.walk : 0, atk: p.anim, dir: p.dir || 0.8,
        label: p.name, labelCol: '#ffffff'
      });
    }
  });
  ents.sort((a, b) => a.k - b.k).forEach(e => e.f());

  for (const pr of G.proj) {
    const s = w2s(pr.x, pr.y), sy = s.y - 26;
    ctx.save(); ctx.translate(s.x, sy);
    if (pr.kind === 'arrow') {
      const sa = Math.atan2((Math.cos(pr.a) + Math.sin(pr.a)) / 2, Math.cos(pr.a) - Math.sin(pr.a));
      ctx.rotate(sa); ctx.strokeStyle = pr.col; ctx.lineWidth = 2.5; ctx.shadowColor = pr.col; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(8, 0); ctx.stroke();
    } else {
      ctx.shadowColor = pr.col; ctx.shadowBlur = 16; ctx.fillStyle = pr.col; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  for (const f of G.fx) drawFx(f);

  // etiquetas de objetos en el suelo
  G.labels = [];
  ctx.font = 'bold 12px Segoe UI, sans-serif'; ctx.textAlign = 'left';
  for (const d of G.drops) {
    const s = w2s(d.x, d.y);
    const txt = d.zen ? `${d.zen} Zen` : itemName(d.item), col = d.zen ? '#ffd54f' : itemColor(d.item);
    const w = ctx.measureText(txt).width + 10; let x = s.x - w / 2, y = s.y - 34;
    for (let tries = 0; tries < 6; tries++) {
      const hit = G.labels.some(L => x < L.x + L.w && x + w > L.x && y < L.y + L.h && y + 17 > L.y);
      if (!hit) break; y -= 18;
    }
    const hov = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + 17;
    ctx.fillStyle = hov ? 'rgba(40,40,70,0.9)' : 'rgba(0,0,0,0.65)'; ctx.fillRect(x, y, w, 17);
    if (d.item && d.item.kind === 'gem') { ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 16); }
    ctx.fillStyle = col; ctx.fillText(txt, x + 5, y + 13);
    G.labels.push({ x, y, w, h: 17, drop: d });
  }
  // textos flotantes
  ctx.textAlign = 'center';
  for (const t of G.texts) {
    const s = w2s(t.x, t.y), k = t.t / t.life;
    ctx.globalAlpha = 1 - k * k; ctx.font = `bold ${t.size}px Segoe UI, sans-serif`;
    ctx.fillStyle = '#000'; ctx.fillText(t.txt, s.x + 1, s.y + t.oy - k * 35 + 1);
    ctx.fillStyle = t.col; ctx.fillText(t.txt, s.x, s.y + t.oy - k * 35);
  }
  ctx.globalAlpha = 1;
  if (G.hurt > 0) {
    const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
    gr.addColorStop(0, 'rgba(255,0,0,0)'); gr.addColorStop(1, `rgba(255,0,0,${G.hurt})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  }
  cv.style.cursor = G.selGem ? 'copy' : G.hover ? (G.hover.type === 'mon' ? 'crosshair' : 'pointer') : 'default';
}

// ------------------------------------------------------------
//  Guardado
// ------------------------------------------------------------
function save() {
  const p = G.p; if (!p) return;
  const data = { v: 1, uid, p: { name: p.name, cls: p.cls, level: p.level, exp: p.exp, points: p.points, stats: p.stats, hp: p.hp, mp: p.mp, zen: p.zen, inv: p.inv, eq: p.eq, mapId: p.mapId } };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { }
}
function loadSave() {
  try { const d = JSON.parse(localStorage.getItem(SAVE_KEY)); if (d && d.p && CLASSES[d.p.cls]) return d; } catch (e) { }
  return null;
}

function startGame(p) {
  G.p = p; refresh(); if (p.hp <= 1) { p.hp = ST.maxHp; p.mp = ST.maxMp; }
  G.state = 'play';
  $('#menu').classList.add('hidden'); $('#hud').classList.remove('hidden');
  loadMap(MAPS[p.mapId] ? p.mapId : 'ciudad');
  UI.msg(`Bienvenido a Eternia, ${p.name}. Habla con Elina la Guía si es tu primera vez.`, 'good');
  save();
}

// ------------------------------------------------------------
//  Entrada
// ------------------------------------------------------------
cv.addEventListener('mousedown', e => {
  Sfx.init();
  if (G.state !== 'play') return;
  if (e.button === 2) { castSkill(); return; }
  if (e.button !== 0) return;
  if (G.selGem) { G.selGem = null; UI.msg('Selección de gema cancelada.', 'info'); }
  G.mouse.down = true;
  const h = pickAt(e.clientX, e.clientY), p = G.p;
  p.target = null; p.pick = null; G.npcTarget = null; G.hold = false;
  if (h) {
    if (h.type === 'drop') p.pick = h.obj;
    else if (h.type === 'mon') p.target = h.obj;
    else if (h.type === 'npc') G.npcTarget = h.obj;
  } else {
    G.hold = true; const w = s2w(e.clientX, e.clientY); p.mx = w.x; p.my = w.y;
  }
});
addEventListener('mouseup', () => { G.mouse.down = false; G.hold = false; });
addEventListener('mousemove', e => { G.mouse.x = e.clientX; G.mouse.y = e.clientY; UI.moveFloat(e); });
cv.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (G.state === 'menu' || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'q') usePotion('hp');
  else if (k === 'w') usePotion('mp');
  else if (k === '1' || k === 'e') castSkill();
  else if (k === 'c') UI.toggle('char');
  else if (k === 'i' || k === 'v') UI.toggle('inv');
  else if (k === 'h') UI.toggle('guide');
  else if (k === 'm') { Sfx.muted = !Sfx.muted; UI.msg(Sfx.muted ? 'Sonido desactivado.' : 'Sonido activado.', 'info'); }
  else if (k === ' ') { pickNearest(); e.preventDefault(); }
  else if (k === 'escape') { G.selGem = null; UI.closeAll(); }
});

// ------------------------------------------------------------
//  Bucle principal
// ------------------------------------------------------------
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G.state === 'play' || G.state === 'dead') { update(dt); UI.tick(); }
  render();
  requestAnimationFrame(loop);
}
addEventListener('beforeunload', save);
UI.initMenu();
requestAnimationFrame(loop);
